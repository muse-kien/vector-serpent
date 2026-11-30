// vector-serpent — Node test suite (no dependencies).
// Run: node test.mjs
import { strict as assert } from 'node:assert';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { GRID_SIZE, getLevelConfig, queueDirection, stepGame, spawnFood, recordHighScore, findSpawnLane, initialState, cellKey } = require('./logic.js');

// Deterministic RNG helpers.
const rngZero = () => 0;
const rngHalf = () => 0.5;
function seededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`FAIL - ${name}\n  ${err.message}`);
    process.exitCode = 1;
  }
}

function stateWith(overrides = {}) {
  const base = initialState(1, rngZero);
  return { ...base, ...overrides };
}

// --- getLevelConfig -------------------------------------------------------
test('level configs: 5 levels, faster tick each level', () => {
  const ticks = [1, 2, 3, 4, 5].map((n) => getLevelConfig(n).tickMs);
  assert.deepEqual(ticks, [160, 140, 120, 105, 90]);
  for (let n = 1; n <= 5; n++) {
    const c = getLevelConfig(n);
    assert.equal(c.level, n);
    assert.equal(c.applesRequired, 5);
    assert.ok(Array.isArray(c.obstacles));
  }
});

test('level configs: obstacles are symmetric and distinct per level', () => {
  const layouts = [1, 2, 3, 4, 5].map((n) =>
    getLevelConfig(n).obstacles.map((c) => cellKey(c.x, c.y)).sort().join('|'));
  assert.equal(new Set(layouts).size, 5);
  for (let n = 2; n <= 5; n++) {
    const obs = getLevelConfig(n).obstacles;
    assert.ok(obs.length > 0);
    // Symmetry: mirror across the vertical centre line exists for every cell.
    const set = new Set(obs.map((c) => cellKey(c.x, c.y)));
    for (const c of obs) {
      assert.ok(set.has(cellKey(GRID_SIZE - 1 - c.x, c.y)), `not symmetric: ${c.x},${c.y}`);
    }
  }
});

test('level configs: endless scaling above 5 keeps speeding up', () => {
  assert.equal(getLevelConfig(6).tickMs, 84);
  assert.equal(getLevelConfig(10).tickMs, 60);
  assert.equal(getLevelConfig(99).tickMs, 55);
  assert.equal(getLevelConfig(6).obstacles.length,
    getLevelConfig(1).obstacles.length);
});

// --- queueDirection -------------------------------------------------------
test('queueDirection: rejects 180-degree reversal', () => {
  assert.deepEqual(queueDirection('right', [], 'left'), []);
  assert.deepEqual(queueDirection('up', ['down'], 'up'), ['down']);
  assert.deepEqual(queueDirection('right', ['up'], 'down'), ['up']);
});

test('queueDirection: caps queue at 2 and drops duplicates', () => {
  assert.deepEqual(queueDirection('right', ['up'], 'up'), ['up']);
  assert.deepEqual(queueDirection('right', ['up', 'left'], 'down'), ['up', 'left']);
  assert.deepEqual(queueDirection('right', [], 'down'), ['down']);
  assert.deepEqual(queueDirection('right', [], 'bogus'), []);
});

// --- Acceptance 1: buffered double turn within one tick -------------------
test('ACCEPTANCE 1: Up then Left while moving Right queues both turns', () => {
  const s = stateWith({
    snake: [{ x: 8, y: 12 }, { x: 7, y: 12 }, { x: 6, y: 12 }],
    dir: 'right',
    queue: [],
  });
  let q = queueDirection(s.dir, s.queue, 'up');
  q = queueDirection(s.dir, q, 'left');
  assert.deepEqual(q, ['up', 'left']);

  // Tick N applies Up (head moves up, no reversal into the neck).
  const afterN = stepGame({ ...s, queue: q }, rngZero);
  assert.equal(afterN.dir, 'up');
  assert.deepEqual(afterN.snake[0], { x: 8, y: 11 });
  assert.equal(afterN.status, 'playing');

  // Tick N+1 applies Left.
  const afterN1 = stepGame(afterN, rngZero);
  assert.equal(afterN1.dir, 'left');
  assert.deepEqual(afterN1.snake[0], { x: 7, y: 11 });
  assert.equal(afterN1.status, 'playing');
});

// --- stepGame: movement, food, growth --------------------------------------
test('stepGame: moves head forward and drops the tail when not eating', () => {
  const s = stateWith({
    snake: [{ x: 8, y: 12 }, { x: 7, y: 12 }, { x: 6, y: 12 }],
    food: { x: 20, y: 20 },
  });
  const next = stepGame(s, rngZero);
  assert.deepEqual(next.snake, [{ x: 9, y: 12 }, { x: 8, y: 12 }, { x: 7, y: 12 }]);
  assert.equal(next.score, 0);
  assert.equal(next.moves, 1);
});

test('stepGame: eating grows the snake and respawns food elsewhere', () => {
  const s = stateWith({
    snake: [{ x: 8, y: 12 }, { x: 7, y: 12 }, { x: 6, y: 12 }],
    food: { x: 9, y: 12 },
  });
  const next = stepGame(s, rngZero);
  assert.equal(next.snake.length, 4);
  assert.deepEqual(next.snake[0], { x: 9, y: 12 });
  assert.equal(next.score, 10);
  assert.equal(next.applesEaten, 1);
  assert.ok(next.food && !(next.food.x === 9 && next.food.y === 12));
});

test('stepGame: wall collision ends the game', () => {
  const s = stateWith({
    snake: [{ x: 23, y: 12 }, { x: 22, y: 12 }, { x: 21, y: 12 }],
    food: { x: 1, y: 1 },
  });
  assert.equal(stepGame(s, rngZero).status, 'gameOver');
});

test('stepGame: self collision ends the game', () => {
  // U-shaped snake turning into its own body.
  const s = stateWith({
    snake: [
      { x: 8, y: 12 }, { x: 8, y: 11 }, { x: 7, y: 11 },
      { x: 7, y: 12 }, { x: 7, y: 13 },
    ],
    dir: 'up',
    food: { x: 1, y: 1 },
  });
  assert.equal(stepGame(s, rngZero).status, 'gameOver');
});

test('stepGame: moving into the vacating tail cell is safe', () => {
  const s = stateWith({
    snake: [
      { x: 8, y: 12 }, { x: 8, y: 11 }, { x: 7, y: 11 }, { x: 7, y: 12 },
    ],
    dir: 'down',
    food: { x: 1, y: 1 },
  });
  const next = stepGame(s, rngZero);
  assert.equal(next.status, 'playing');
  assert.deepEqual(next.snake[0], { x: 8, y: 13 });
});

test('stepGame: does not mutate the input state', () => {
  const s = stateWith({ food: { x: 9, y: 12 } });
  const before = JSON.stringify(s);
  stepGame(s, rngZero);
  assert.equal(JSON.stringify(s), before);
});

test('stepGame: non-playing states are returned unchanged', () => {
  const s = stateWith({ status: 'paused' });
  assert.equal(stepGame(s, rngZero).status, 'paused');
  assert.deepEqual(stepGame(s, rngZero).snake, s.snake);
});

// --- Acceptance 2: spawnFood safety + obstacle collision -------------------
test('ACCEPTANCE 2: spawnFood never lands on snake or obstacles (100 iterations)', () => {
  for (let i = 0; i < 100; i++) {
    const rng = seededRng(1000 + i);
    const level = 1 + (i % 5);
    const config = getLevelConfig(level);
    const occupied = new Set(config.obstacles.map((c) => cellKey(c.x, c.y)));
    const snake = findSpawnLane(GRID_SIZE, occupied);
    for (const c of snake) occupied.add(cellKey(c.x, c.y));
    const food = spawnFood(GRID_SIZE, occupied, rng);
    assert.ok(food, 'food should exist on a mostly empty board');
    assert.ok(!occupied.has(cellKey(food.x, food.y)),
      `food spawned on occupied cell ${food.x},${food.y} (iter ${i})`);
  }
});

test('ACCEPTANCE 2b: colliding with an obstacle cell ends the game', () => {
  const config = getLevelConfig(2);
  const block = config.obstacles[0]; // e.g. (5,5)
  const s = stateWith({
    level: 2,
    obstacles: config.obstacles,
    tickMs: config.tickMs,
    snake: [{ x: block.x - 1, y: block.y }, { x: block.x - 2, y: block.y }, { x: block.x - 3, y: block.y }],
    dir: 'right',
    food: { x: 1, y: 1 },
  });
  assert.equal(stepGame(s, rngZero).status, 'gameOver');
});

test('spawnFood: returns null only when the board is completely full', () => {
  const occupied = new Set();
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) occupied.add(cellKey(x, y));
  }
  assert.equal(spawnFood(GRID_SIZE, occupied, rngZero), null);
  const almostFull = new Set(occupied);
  almostFull.delete(cellKey(3, 3));
  assert.deepEqual(spawnFood(GRID_SIZE, almostFull, rngZero), { x: 3, y: 3 });
});

// --- Acceptance 3: level advancement ----------------------------------------
test('ACCEPTANCE 3: 5th apple on Level 1 advances to Level 2 with fresh lane', () => {
  const s = stateWith({
    level: 1,
    applesEaten: 4,
    snake: [{ x: 8, y: 12 }, { x: 7, y: 12 }, { x: 6, y: 12 }],
    food: { x: 9, y: 12 },
  });
  const next = stepGame(s, rngHalf);
  assert.equal(next.level, 2);
  assert.equal(next.tickMs, 140);
  assert.deepEqual(next.obstacles, getLevelConfig(2).obstacles);
  assert.equal(next.applesEaten, 0);
  assert.equal(next.status, 'levelUp');
  assert.equal(next.score, 60); // 10 per apple + 50 level bonus
  // Fresh snake sits in a guaranteed collision-free lane.
  assert.equal(next.snake.length, 3);
  const obs = new Set(next.obstacles.map((c) => cellKey(c.x, c.y)));
  for (const c of next.snake) {
    assert.ok(!obs.has(cellKey(c.x, c.y)), `spawn cell on obstacle ${c.x},${c.y}`);
    assert.ok(c.x >= 0 && c.x < GRID_SIZE && c.y >= 0 && c.y < GRID_SIZE);
  }
  assert.equal(next.dir, 'right');
  assert.ok(next.food && !obs.has(cellKey(next.food.x, next.food.y)));
});

// --- findSpawnLane -----------------------------------------------------------
test('findSpawnLane: finds a free lane on every level', () => {
  for (let n = 1; n <= 5; n++) {
    const obs = new Set(getLevelConfig(n).obstacles.map((c) => cellKey(c.x, c.y)));
    const lane = findSpawnLane(GRID_SIZE, obs);
    assert.ok(lane && lane.length === 3);
    for (const c of lane) assert.ok(!obs.has(cellKey(c.x, c.y)));
    // Head-first, moving right, contiguous.
    assert.equal(lane[0].y, lane[1].y);
    assert.equal(lane[0].x, lane[1].x + 1);
  }
});

// --- initialState -------------------------------------------------------------
test('initialState: snake starts in a free lane with food placed safely', () => {
  for (let n = 1; n <= 5; n++) {
    const s = initialState(n, seededRng(n));
    assert.equal(s.status, 'playing');
    const obs = new Set(s.obstacles.map((c) => cellKey(c.x, c.y)));
    for (const c of s.snake) assert.ok(!obs.has(cellKey(c.x, c.y)));
    assert.ok(s.food && !obs.has(cellKey(s.food.x, s.food.y)));
  }
});

// --- recordHighScore ------------------------------------------------------------
test('recordHighScore: keeps top-5 sorted descending, ties keep earlier first', () => {
  const scores = [
    { score: 100, level: 2, dateISO: '2026-11-30T10:00:00.000Z' },
    { score: 50, level: 1, dateISO: '2026-11-30T09:00:00.000Z' },
  ];
  const out = recordHighScore(scores, { score: 80, level: 3, dateISO: '2026-11-30T11:00:00.000Z' });
  assert.deepEqual(out.map((e) => e.score), [100, 80, 50]);
  const full = recordHighScore(
    [10, 20, 30, 40, 50].map((s) => ({ score: s, level: 1, dateISO: '2026-11-30T00:00:00.000Z' })),
    { score: 35, level: 2, dateISO: '2026-11-30T12:00:00.000Z' });
  assert.deepEqual(full.map((e) => e.score), [50, 40, 35, 30, 20]);
  assert.equal(scores.length, 2); // input not mutated
});

console.log(`\n${passed} tests passed`);
