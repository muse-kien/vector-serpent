/* vector-serpent — pure logic. Shared by the browser UI (classic script, exposes window.VectorSerpent) and the Node tests (CommonJS require). No dependencies. */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.VectorSerpent = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

// vector-serpent — pure game logic (no DOM, no storage).
// Shared by the browser UI (app.js) and the Node test suite (test.mjs).

const GRID_SIZE = 24;
const APPLES_PER_LEVEL = 5;
const MAX_QUEUE = 2;

const DIRS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };

function rect(x0, y0, w, h) {
  const cells = [];
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) cells.push({ x, y });
  }
  return cells;
}

// Symmetric obstacle layouts, one per level. The centre spawn lane
// (row 12) is never fully blocked: stepGame re-finds a free lane anyway.
function levelObstacles(level) {
  switch (level) {
    case 1:
      return [];
    case 2: {
      // Four 2x2 corner blocks.
      const blocks = [[5, 5], [17, 5], [5, 17], [17, 17]];
      return blocks.flatMap(([x, y]) => rect(x, y, 2, 2));
    }
    case 3: {
      // Top/bottom bars + left/right bars (a broken frame).
      return [
        ...rect(9, 4, 6, 1), ...rect(9, 19, 6, 1),
        ...rect(4, 9, 1, 6), ...rect(19, 9, 1, 6),
      ];
    }
    case 4: {
      // Plus shape with a clear centre 2x2.
      return [
        ...rect(11, 3, 2, 5), ...rect(11, 16, 2, 5),
        ...rect(3, 11, 5, 2), ...rect(16, 11, 5, 2),
      ];
    }
    case 5: {
      // Four corner blocks + four mid-edge bars.
      return [
        ...rect(4, 4, 2, 2), ...rect(18, 4, 2, 2),
        ...rect(4, 18, 2, 2), ...rect(18, 18, 2, 2),
        ...rect(11, 2, 2, 2), ...rect(11, 20, 2, 2),
        ...rect(2, 11, 2, 2), ...rect(20, 11, 2, 2),
      ];
    }
    default:
      return levelObstacles(((level - 1) % 5) + 1);
  }
}

const BASE_TICK_MS = { 1: 160, 2: 140, 3: 120, 4: 105, 5: 90 };

function getLevelConfig(levelNumber) {
  const level = Math.max(1, Math.floor(levelNumber));
  const base = ((level - 1) % 5) + 1;
  const tickMs = level <= 5
    ? BASE_TICK_MS[level]
    : Math.max(55, BASE_TICK_MS[5] - (level - 5) * 6);
  return {
    level,
    tickMs,
    applesRequired: APPLES_PER_LEVEL,
    obstacles: levelObstacles(base),
  };
}

// Validate a new direction against 180° reversal (relative to the last
// queued direction, or the current direction when the queue is empty)
// and cap the queue at MAX_QUEUE. Returns a NEW queue array.
function queueDirection(currentDir, queue, nextDir) {
  if (!DIRS[nextDir]) return [...queue];
  const last = queue.length > 0 ? queue[queue.length - 1] : currentDir;
  if (OPPOSITE[last] === nextDir) return [...queue];
  if (nextDir === last) return [...queue];
  if (queue.length >= MAX_QUEUE) return [...queue];
  return [...queue, nextDir];
}

function cellKey(x, y) {
  return `${x},${y}`;
}

// Find a guaranteed collision-free spawn lane: the first row (preferring
// the centre row) with a horizontal run of >= 4 free cells. Returns the
// snake (head first) moving right, or null if no such lane exists.
function findSpawnLane(gridSize, obstacleSet) {
  const rows = [];
  const centre = Math.floor(gridSize / 2);
  for (let i = 0; i < gridSize; i++) rows.push((centre + i) % gridSize);
  for (const y of rows) {
    let run = 0;
    let runStart = 0;
    for (let x = 0; x < gridSize; x++) {
      if (obstacleSet.has(cellKey(x, y))) {
        run = 0;
        runStart = x + 1;
      } else {
        if (run === 0) runStart = x;
        run++;
        if (run >= 4) {
          return [
            { x: runStart + 2, y },
            { x: runStart + 1, y },
            { x: runStart, y },
          ];
        }
      }
    }
  }
  return null;
}

function initialState(level = 1, rngFn = Math.random) {
  const config = getLevelConfig(level);
  const obstacleSet = new Set(config.obstacles.map((c) => cellKey(c.x, c.y)));
  const snake = findSpawnLane(GRID_SIZE, obstacleSet)
    || [{ x: 6, y: 12 }, { x: 5, y: 12 }, { x: 4, y: 12 }];
  const occupied = new Set([
    ...obstacleSet,
    ...snake.map((c) => cellKey(c.x, c.y)),
  ]);
  return {
    gridSize: GRID_SIZE,
    snake,
    dir: 'right',
    queue: [],
    food: spawnFood(GRID_SIZE, occupied, rngFn),
    level: config.level,
    tickMs: config.tickMs,
    applesRequired: config.applesRequired,
    obstacles: config.obstacles,
    applesEaten: 0,
    score: 0,
    status: 'playing', // 'playing' | 'paused' | 'levelUp' | 'gameOver'
    moves: 0,
  };
}

// Deterministically pick a free cell (never on the snake or obstacles).
// occupiedSet holds "x,y" keys. Returns null only if the board is full.
function spawnFood(gridSize, occupiedSet, rngFn = Math.random) {
  const free = [];
  for (let y = 0; y < gridSize; y++) {
    for (let x = 0; x < gridSize; x++) {
      if (!occupiedSet.has(cellKey(x, y))) free.push({ x, y });
    }
  }
  if (free.length === 0) return null;
  return free[Math.floor(rngFn() * free.length)];
}

// One pure tick. Returns a NEW state (the input state is not mutated).
function stepGame(state, rngFn = Math.random) {
  if (state.status !== 'playing') return { ...state };

  const queue = [...state.queue];
  const nextDir = queue.length > 0 ? queue.shift() : state.dir;
  const d = DIRS[nextDir];
  const head = state.snake[0];
  const newHead = { x: head.x + d.x, y: head.y + d.y };

  const obstacleSet = new Set(state.obstacles.map((c) => cellKey(c.x, c.y)));
  const eating = state.food
    && newHead.x === state.food.x && newHead.y === state.food.y;

  // The tail cell frees up on a non-eating move, so it is not a collision.
  const body = eating ? state.snake : state.snake.slice(0, -1);
  const bodySet = new Set(body.map((c) => cellKey(c.x, c.y)));

  const hitWall = newHead.x < 0 || newHead.y < 0
    || newHead.x >= state.gridSize || newHead.y >= state.gridSize;
  const hitObstacle = obstacleSet.has(cellKey(newHead.x, newHead.y));
  const hitSelf = bodySet.has(cellKey(newHead.x, newHead.y));
  if (hitWall || hitObstacle || hitSelf) {
    return { ...state, queue, dir: nextDir, status: 'gameOver' };
  }

  const snake = [newHead, ...state.snake];
  let { score, applesEaten } = state;
  let food = state.food;
  let { level, tickMs, obstacles, applesRequired } = state;
  let status = 'playing';

  if (eating) {
    score += 10;
    applesEaten += 1;
    if (applesEaten >= applesRequired) {
      // Level up: faster tick, new obstacles, fresh collision-free lane.
      const next = getLevelConfig(level + 1);
      level = next.level;
      tickMs = next.tickMs;
      obstacles = next.obstacles;
      applesRequired = next.applesRequired;
      score += 50; // level-clear bonus
      const obstacleSet2 = new Set(obstacles.map((c) => cellKey(c.x, c.y)));
      const freshSnake = findSpawnLane(state.gridSize, obstacleSet2)
        || [{ x: 6, y: 12 }, { x: 5, y: 12 }, { x: 4, y: 12 }];
      const occupied = new Set([
        ...obstacleSet2,
        ...freshSnake.map((c) => cellKey(c.x, c.y)),
      ]);
      return {
        ...state,
        snake: freshSnake,
        dir: 'right',
        queue: [],
        food: spawnFood(state.gridSize, occupied, rngFn),
        level,
        tickMs,
        obstacles,
        applesRequired,
        applesEaten: 0,
        score,
        status: 'levelUp',
        moves: state.moves + 1,
      };
    }
    const occupied = new Set([
      ...obstacleSet,
      ...snake.map((c) => cellKey(c.x, c.y)),
    ]);
    food = spawnFood(state.gridSize, occupied, rngFn);
  } else {
    snake.pop();
  }

  return {
    ...state,
    snake,
    dir: nextDir,
    queue,
    food,
    level,
    tickMs,
    obstacles,
    applesRequired,
    applesEaten,
    score,
    status,
    moves: state.moves + 1,
  };
}

// Insert { score, level, dateISO } and return the top-5, best first.
// Ties keep the earlier entry first (stable sort).
function recordHighScore(scores, entry) {
  const list = [...scores, { ...entry }];
  list.sort((a, b) => b.score - a.score);
  return list.slice(0, 5);
}

  return { GRID_SIZE, APPLES_PER_LEVEL, MAX_QUEUE, DIRS, getLevelConfig, queueDirection, cellKey, findSpawnLane, initialState, spawnFood, stepGame, recordHighScore };
});
