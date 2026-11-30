// vector-serpent — browser UI: canvas renderer, input, loop, sound, scores.
import {
  GRID_SIZE,
  initialState,
  queueDirection,
  stepGame,
  recordHighScore,
} from './logic.js';

const SCORES_KEY = 'vector-serpent:high-scores';
const SOUND_KEY = 'vector-serpent:sound';
const GRACE_MS = 1500;

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const banner = document.getElementById('banner');
const hudScore = document.getElementById('hudScore');
const hudBest = document.getElementById('hudBest');
const hudLevel = document.getElementById('hudLevel');
const hudApples = document.getElementById('hudApples');
const levelProgressFill = document.getElementById('levelProgressFill');
const scoresBody = document.getElementById('scoresBody');
const sessionStats = document.getElementById('sessionStats');
const levelSelect = document.getElementById('levelSelect');
const soundToggle = document.getElementById('soundToggle');
const newGameBtn = document.getElementById('newGameBtn');

// Crisp DPR-scaled canvas: logical board is 480x480 CSS px.
const CSS_SIZE = 480;
const dpr = Math.max(1, window.devicePixelRatio || 1);
canvas.width = CSS_SIZE * dpr;
canvas.height = CSS_SIZE * dpr;
ctx.scale(dpr, dpr);
const CELL = CSS_SIZE / GRID_SIZE;

let state = initialState(Number(levelSelect.value));
let timerId = null;
let graceTimerId = null;
let soundOn = localStorage.getItem(SOUND_KEY) !== 'off';
let audioCtx = null;
let session = { games: 0, apples: 0, best: 0 };

function loadScores() {
  try {
    const raw = JSON.parse(localStorage.getItem(SCORES_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}
let scores = loadScores();

function saveScores() {
  localStorage.setItem(SCORES_KEY, JSON.stringify(scores));
}

function bestScore() {
  return scores.length > 0 ? scores[0].score : 0;
}

function renderScores() {
  hudBest.textContent = String(Math.max(bestScore(), session.best));
  if (scores.length === 0) {
    scoresBody.innerHTML = '<tr><td colspan="4" class="empty">No scores yet — eat an apple and beat the board.</td></tr>';
    return;
  }
  scoresBody.innerHTML = scores.map((s, i) => {
    const date = new Date(s.dateISO).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    return `<tr><td>${i + 1}</td><td>${s.score}</td><td>${s.level}</td><td>${date}</td></tr>`;
  }).join('');
}

function renderSessionStats() {
  if (session.games === 0) {
    sessionStats.textContent = 'No games yet this session.';
    return;
  }
  sessionStats.textContent = `This session: ${session.games} game${session.games === 1 ? '' : 's'} · `
    + `${session.apples} apples eaten · best ${session.best}`;
}

function renderHud() {
  hudScore.textContent = String(state.score);
  hudLevel.textContent = String(state.level);
  hudApples.textContent = String(state.applesRequired - state.applesEaten);
  levelProgressFill.style.width = `${(state.applesEaten / state.applesRequired) * 100}%`;
  renderScores();
  renderSessionStats();
}

function draw() {
  ctx.clearRect(0, 0, CSS_SIZE, CSS_SIZE);
  // Grid lines.
  ctx.strokeStyle = '#efefe9';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < GRID_SIZE; i++) {
    ctx.moveTo(i * CELL + 0.5, 0);
    ctx.lineTo(i * CELL + 0.5, CSS_SIZE);
    ctx.moveTo(0, i * CELL + 0.5);
    ctx.lineTo(CSS_SIZE, i * CELL + 0.5);
  }
  ctx.stroke();
  // Obstacles: rounded grey tiles.
  ctx.fillStyle = '#d6d5ce';
  for (const c of state.obstacles) {
    roundRect(c.x * CELL + 1, c.y * CELL + 1, CELL - 2, CELL - 2, 4);
    ctx.fill();
  }
  // Apple: iridescent gradient node.
  if (state.food) {
    const g = ctx.createLinearGradient(
      state.food.x * CELL, state.food.y * CELL,
      (state.food.x + 1) * CELL, (state.food.y + 1) * CELL);
    g.addColorStop(0, '#93c5fd');
    g.addColorStop(0.5, '#c4b5fd');
    g.addColorStop(1, '#f9a8d4');
    ctx.fillStyle = g;
    roundRect(state.food.x * CELL + 2, state.food.y * CELL + 2, CELL - 4, CELL - 4, 4);
    ctx.fill();
  }
  // Snake: dark rounded tiles; head gets the iridescent highlight.
  state.snake.forEach((c, i) => {
    if (i === 0) {
      const g = ctx.createLinearGradient(
        c.x * CELL, c.y * CELL, (c.x + 1) * CELL, (c.y + 1) * CELL);
      g.addColorStop(0, '#93c5fd');
      g.addColorStop(0.5, '#c4b5fd');
      g.addColorStop(1, '#f9a8d4');
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = '#1c1c1a';
    }
    roundRect(c.x * CELL + 1, c.y * CELL + 1, CELL - 2, CELL - 2, 4);
    ctx.fill();
  });
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// --- Web Audio: retro-minimal tones ---------------------------------------
function tone(freq, ms, type = 'square', gain = 0.04) {
  if (!soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const amp = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    amp.gain.value = gain;
    osc.connect(amp).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + ms / 1000);
  } catch {
    // Audio unavailable (e.g. no user gesture yet) — stay silent.
  }
}
const sfx = {
  tick: () => tone(220, 30, 'square', 0.015),
  eat: () => tone(660, 90, 'sine', 0.05),
  level: () => { tone(523, 120, 'sine', 0.05); setTimeout(() => tone(784, 160, 'sine', 0.05), 110); },
  over: () => tone(110, 300, 'sawtooth', 0.05),
};

// --- Game loop --------------------------------------------------------------
function showBanner(html) {
  banner.innerHTML = html;
  banner.hidden = false;
}
function hideBanner() { banner.hidden = true; }

function finishGame() {
  stopLoop();
  session.games += 1;
  session.best = Math.max(session.best, state.score);
  scores = recordHighScore(scores, {
    score: state.score,
    level: state.level,
    dateISO: new Date().toISOString(),
  });
  saveScores();
  sfx.over();
  showBanner(`<h2>Game over</h2><p>Score ${state.score} · reached level ${state.level}</p>`
    + `<p>Press <strong>R</strong> or New game to play again.</p>`);
  renderHud();
}

function scheduleNextTick() {
  clearTimeout(timerId);
  timerId = setTimeout(tick, state.tickMs);
}

function tick() {
  if (state.status !== 'playing') return;
  const prevApples = state.applesEaten;
  const prevLevel = state.level;
  state = stepGame(state);
  if (state.status === 'gameOver') {
    draw();
    finishGame();
    return;
  }
  if (state.status === 'levelUp') {
    session.apples += state.applesRequired;
    sfx.level();
    draw();
    renderHud();
    showLevelBanner(state.level);
    return;
  }
  if (state.applesEaten > prevApples) {
    session.apples += 1;
    sfx.eat();
  } else if (prevLevel === state.level) {
    sfx.tick();
  }
  draw();
  renderHud();
  scheduleNextTick();
}

function showLevelBanner(level) {
  const config = state;
  showBanner(`<h2>Level ${level}</h2>`
    + `<p>Speed ${config.tickMs} ms per move · ${config.obstacles.length} obstacle tiles</p>`
    + `<p class="banner__count" id="graceCount">1.5</p>`);
  let remaining = GRACE_MS;
  clearTimeout(graceTimerId);
  const step = () => {
    remaining -= 100;
    const el = document.getElementById('graceCount');
    if (el) el.textContent = (Math.max(0, remaining) / 1000).toFixed(1);
    if (remaining <= 0) {
      hideBanner();
      state = { ...state, status: 'playing' };
      scheduleNextTick();
    } else {
      graceTimerId = setTimeout(step, 100);
    }
  };
  graceTimerId = setTimeout(step, 100);
}

function stopLoop() {
  clearTimeout(timerId);
  clearTimeout(graceTimerId);
  timerId = null;
}

function startGame(level) {
  stopLoop();
  hideBanner();
  state = initialState(level);
  draw();
  renderHud();
  scheduleNextTick();
}

function togglePause() {
  if (state.status === 'playing') {
    state = { ...state, status: 'paused' };
    stopLoop();
    showBanner('<h2>Paused</h2><p>Press Space or P to resume.</p>');
  } else if (state.status === 'paused') {
    state = { ...state, status: 'playing' };
    hideBanner();
    scheduleNextTick();
  }
}

function steer(dir) {
  if (state.status !== 'playing') return;
  state = { ...state, queue: queueDirection(state.dir, state.queue, dir) };
}

// --- Input ------------------------------------------------------------------
const KEY_DIRS = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  w: 'up', s: 'down', a: 'left', d: 'right',
  W: 'up', S: 'down', A: 'left', D: 'right',
};
document.addEventListener('keydown', (e) => {
  if (KEY_DIRS[e.key]) {
    e.preventDefault();
    steer(KEY_DIRS[e.key]);
  } else if (e.key === ' ' || e.key === 'p' || e.key === 'P') {
    e.preventDefault();
    togglePause();
  } else if (e.key === 'r' || e.key === 'R') {
    startGame(Number(levelSelect.value));
  }
});

document.querySelectorAll('.dpad button').forEach((btn) => {
  btn.addEventListener('click', () => steer(btn.dataset.dir));
});

levelSelect.addEventListener('change', () => startGame(Number(levelSelect.value)));
newGameBtn.addEventListener('click', () => startGame(Number(levelSelect.value)));
soundToggle.addEventListener('click', () => {
  soundOn = !soundOn;
  localStorage.setItem(SOUND_KEY, soundOn ? 'on' : 'off');
  soundToggle.textContent = `Sound: ${soundOn ? 'On' : 'Off'}`;
  soundToggle.setAttribute('aria-pressed', String(soundOn));
  if (soundOn) tone(660, 90, 'sine', 0.05);
});

// --- Boot ---------------------------------------------------------------------
soundToggle.textContent = `Sound: ${soundOn ? 'On' : 'Off'}`;
soundToggle.setAttribute('aria-pressed', String(soundOn));
draw();
renderHud();
scheduleNextTick();
