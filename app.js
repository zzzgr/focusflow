// FocusFlow · 番茄专注计时器
// 纯前端实现：计时、任务、统计全部在本地运行，数据只存在 localStorage。
(function () {
  'use strict';

  var STORAGE_KEY = 'focusflow.v1';
  var RING_CIRCUMFERENCE = 553; // 2 * PI * 88

  var DEFAULTS = {
    focus: 25, shortBreak: 5, longBreak: 15, cycle: 4,
    sound: true, theme: 'light',
    tasks: [], activeTaskId: null,
    stats: { pomodoros: 0, focusMinutes: 0, tasksDone: 0 },
    streak: { lastDate: null, days: 0 },
  };

  var state = load();
  var timer = {
    mode: 'focus',
    totalSeconds: state.focus * 60,
    remaining: state.focus * 60,
    running: false,
    intervalId: null,
    completedInCycle: 0,
  };

  // ---------- 元素 ----------
  var $ = function (id) { return document.getElementById(id); };
  var timeText = $('timeText'), roundText = $('roundText'), ringFg = $('ringFg');
  var startBtn = $('startBtn'), resetBtn = $('resetBtn'), skipBtn = $('skipBtn');
  var currentTaskLabel = $('currentTaskLabel');
  var taskForm = $('taskForm'), taskInput = $('taskInput'), taskList = $('taskList');
  var themeBtn = $('themeBtn'), soundBtn = $('soundBtn');

  // ---------- 存取 ----------
  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return JSON.parse(JSON.stringify(DEFAULTS));
      var data = JSON.parse(raw);
      var merged = JSON.parse(JSON.stringify(DEFAULTS));
      for (var k in data) { if (Object.prototype.hasOwnProperty.call(data, k)) merged[k] = data[k]; }
      merged.stats = Object.assign({}, DEFAULTS.stats, data.stats || {});
      merged.streak = Object.assign({}, DEFAULTS.streak, data.streak || {});
      return merged;
    } catch (e) { return JSON.parse(JSON.stringify(DEFAULTS)); }
  }

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* 存储满了就忽略 */ }
  }

  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  // ---------- 计时 ----------
  function fmt(seconds) {
    var m = Math.floor(seconds / 60), s = seconds % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  function modeLabel(mode) {
    return mode === 'focus' ? '专注模式' : mode === 'shortBreak' ? '短休息' : '长休息';
  }

  function renderTimer() {
    timeText.textContent = fmt(timer.remaining);
    var done = timer.mode === 'focus'
      ? '第 ' + (timer.completedInCycle + 1) + ' 个番茄 · 专注模式'
      : modeLabel(timer.mode);
    roundText.textContent = done;
    var progress = timer.totalSeconds > 0 ? timer.remaining / timer.totalSeconds : 0;
    ringFg.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - progress));
    startBtn.textContent = timer.running ? '暂停' : (timer.mode === 'focus' ? '开始专注' : '开始休息');
    document.title = fmt(timer.remaining) + ' · FocusFlow 番茄专注';
  }

  function setMode(mode) {
    if (timer.running) stopTicking();
    timer.mode = mode;
    timer.totalSeconds = state[mode] * 60;
    timer.remaining = timer.totalSeconds;
    document.querySelectorAll('.mode-tab').forEach(function (b) {
      b.classList.toggle('active', b.dataset.mode === mode);
    });
    renderTimer();
  }

  function tick() {
    if (timer.remaining > 0) {
      timer.remaining -= 1;
      renderTimer();
      return;
    }
    stopTicking();
    onSessionComplete();
  }

  function startTicking() {
    if (timer.intervalId) return;
    timer.running = true;
    timer.intervalId = setInterval(tick, 1000);
    renderTimer();
  }

  function stopTicking() {
    timer.running = false;
    if (timer.intervalId) { clearInterval(timer.intervalId); timer.intervalId = null; }
    renderTimer();
  }

  function onSessionComplete() {
    chime();
    notify('FocusFlow', timer.mode === 'focus' ? '一个番茄完成了，休息一下吧 🍅' : '休息结束，回来继续专注吧');
    if (timer.mode === 'focus') {
      state.stats.pomodoros += 1;
      state.stats.focusMinutes += state.focus;
      touchStreak();
      var task = state.tasks.find(function (t) { return t.id === state.activeTaskId; });
      if (task) task.pomodoros = (task.pomodoros || 0) + 1;
      timer.completedInCycle += 1;
      save(); renderStats(); renderTasks();
      if (timer.completedInCycle % state.cycle === 0) setMode('longBreak');
      else setMode('shortBreak');
    } else {
      setMode('focus');
    }
    renderTimer();
  }

  function touchStreak() {
    var today = todayKey();
    if (state.streak.lastDate === today) return;
    var yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
    var yKey = yesterday.getFullYear() + '-' + (yesterday.getMonth() + 1) + '-' + yesterday.getDate();
    state.streak.days = state.streak.lastDate === yKey ? state.streak.days + 1 : 1;
    state.streak.lastDate = today;
  }

  // ---------- 提示音与通知 ----------
  var audioCtx = null;
  function chime() {
    if (!state.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      [523.25, 659.25, 783.99].forEach(function (freq, i) {
        var osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
        osc.frequency.value = freq; osc.type = 'sine';
        gain.gain.setValueAtTime(0.0001, audioCtx.currentTime + i * 0.18);
        gain.gain.exponentialRampToValueAtTime(0.25, audioCtx.currentTime + i * 0.18 + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + i * 0.18 + 0.6);
        osc.connect(gain); gain.connect(audioCtx.destination);
        osc.start(audioCtx.currentTime + i * 0.18);
        osc.stop(audioCtx.currentTime + i * 0.18 + 0.65);
      });
    } catch (e) { /* 无音频环境时静默 */ }
  }

  function notify(title, body) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try { new Notification(title, { body: body }); } catch (e) { /* 忽略 */ }
  }

  // ---------- 任务 ----------
  function uid() { return 't' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36); }

  function renderTasks() {
    taskList.innerHTML = '';
    if (!state.tasks.length) {
      var tip = document.createElement('li');
      tip.className = 'empty-tip';
      tip.textContent = '还没有任务，先加一个今天想完成的事吧。';
      taskList.appendChild(tip);
    }
    state.tasks.forEach(function (task) {
      var li = document.createElement('li');
      if (task.done) li.classList.add('done');
      if (task.id === state.activeTaskId && !task.done) li.classList.add('active');

      var check = document.createElement('input');
      check.type = 'checkbox'; check.className = 'task-check';
      check.checked = !!task.done; check.title = '标记完成';
      check.addEventListener('change', function () {
        task.done = check.checked;
        if (task.done) {
          state.stats.tasksDone += 1;
          if (state.activeTaskId === task.id) state.activeTaskId = null;
        }
        save(); renderTasks(); renderStats(); renderCurrentTask();
      });

      var name = document.createElement('span');
      name.className = 'task-name'; name.textContent = task.name;
      name.title = '设为当前专注任务';
      name.addEventListener('click', function () {
        if (task.done) return;
        state.activeTaskId = state.activeTaskId === task.id ? null : task.id;
        save(); renderTasks(); renderCurrentTask();
      });

      var count = document.createElement('span');
      count.className = 'task-count';
      count.textContent = '🍅 ' + (task.pomodoros || 0);

      var del = document.createElement('button');
      del.type = 'button'; del.className = 'task-del'; del.textContent = '×'; del.title = '删除';
      del.addEventListener('click', function () {
        state.tasks = state.tasks.filter(function (t) { return t.id !== task.id; });
        if (state.activeTaskId === task.id) state.activeTaskId = null;
        save(); renderTasks(); renderCurrentTask();
      });

      li.appendChild(check); li.appendChild(name); li.appendChild(count); li.appendChild(del);
      taskList.appendChild(li);
    });
  }

  function renderCurrentTask() {
    var task = state.tasks.find(function (t) { return t.id === state.activeTaskId; });
    currentTaskLabel.textContent = task ? '当前任务：' + task.name : '当前任务：未选择任务';
  }

  // ---------- 统计 ----------
  function renderStats() {
    $('statPomodoros').textContent = state.stats.pomodoros;
    $('statMinutes').textContent = state.stats.focusMinutes;
    $('statTasks').textContent = state.stats.tasksDone;
    $('statStreak').textContent = state.streak.days;
  }

  // ---------- 主题与声音 ----------
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    themeBtn.textContent = state.theme === 'dark' ? '☀️ 浅色' : '🌙 深色';
  }

  function applySound() {
    soundBtn.textContent = state.sound ? '🔔 提示音开' : '🔕 提示音关';
  }

  // ---------- 事件 ----------
  document.querySelectorAll('.mode-tab').forEach(function (b) {
    b.addEventListener('click', function () { setMode(b.dataset.mode); });
  });

  startBtn.addEventListener('click', function () {
    if (timer.running) stopTicking();
    else {
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
      startTicking();
    }
  });

  resetBtn.addEventListener('click', function () {
    stopTicking();
    timer.remaining = timer.totalSeconds;
    renderTimer();
  });

  skipBtn.addEventListener('click', function () {
    stopTicking();
    if (timer.mode === 'focus') {
      timer.completedInCycle += 1;
      setMode(timer.completedInCycle % state.cycle === 0 ? 'longBreak' : 'shortBreak');
    } else setMode('focus');
  });

  taskForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var name = taskInput.value.trim();
    if (!name) return;
    state.tasks.push({ id: uid(), name: name, done: false, pomodoros: 0 });
    taskInput.value = '';
    save(); renderTasks();
  });

  $('clearDoneBtn').addEventListener('click', function () {
    state.tasks = state.tasks.filter(function (t) { return !t.done; });
    save(); renderTasks();
  });

  themeBtn.addEventListener('click', function () {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    save(); applyTheme();
  });

  soundBtn.addEventListener('click', function () {
    state.sound = !state.sound;
    save(); applySound();
    if (state.sound) chime();
  });

  [['focusLen', 'focus'], ['shortLen', 'shortBreak'], ['longLen', 'longBreak'], ['cycleLen', 'cycle']]
    .forEach(function (pair) {
      var input = $(pair[0]);
      input.value = state[pair[1]];
      input.addEventListener('change', function () {
        var v = parseInt(input.value, 10);
        if (isNaN(v) || v < 1) { input.value = state[pair[1]]; return; }
        state[pair[1]] = v; save();
        if (!timer.running && timer.mode === pair[1]) setMode(pair[1]);
      });
    });

  // ---------- 初始化 ----------
  applyTheme(); applySound();
  renderTasks(); renderStats(); renderCurrentTask();
  setMode('focus');
})();
