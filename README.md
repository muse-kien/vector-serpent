# Vector Serpent

Crisp offline Canvas snake game with progressive levels, obstacle layouts,
buffered turn controls, and high-score tracking. No build step, no
dependencies — open `index.html` in a browser and play.

## How to play

- **Steer:** Arrow keys or `W`/`A`/`S`/`D` (directional input is buffered up to
  two turns, so rapid key turns never cause an accidental 180° self-collision).
- **Pause/resume:** `Space` or `P`.
- **Instant restart:** `R` (or the New game button).
- **Mobile:** use the on-screen D-pad.
- **Sound:** toggleable retro-minimal Web Audio tones for ticks, eating, and
  level-ups (off by default until you interact; preference is remembered).

Eat **5 apples** to clear a level. Each level is faster and adds a new
symmetric obstacle layout; after the level-up banner and a 1.5 s grace
countdown, motion resumes on the next board. Walls, grey obstacle tiles,
and your own tail end the run. Your top-5 high scores (score, level reached,
date) persist in `localStorage`.

## Levels

| Level | Speed | Obstacles |
| --- | --- | --- |
| 1 — Warm-up | 160 ms/tick | none |
| 2 — Corners | 140 ms/tick | four 2×2 corner blocks |
| 3 — Frame | 120 ms/tick | broken frame bars |
| 4 — Cross | 105 ms/tick | plus shape, clear centre |
| 5 — Maze | 90 ms/tick | corner blocks + mid-edge bars |

Above level 5 the layout cycles and the tick keeps speeding up (floor 55 ms).

## Files

- `logic.js` — pure, DOM-free game rules (`getLevelConfig`, `queueDirection`,
  `stepGame`, `spawnFood`, `recordHighScore`, `findSpawnLane`, `initialState`).
- `app.js` — canvas renderer, game loop, keyboard/D-pad input, Web Audio
  tones, level-transition banner, `localStorage` high scores.
- `index.html` / `styles.css` — Astryx layout: PageHeader → HUD bar →
  480×480 canvas → controls legend → high-score card.
- `test.mjs` — Node test suite for `logic.js`.

## Run

Open `index.html` directly, or serve the folder:

```sh
python3 -m http.server 8000
# then visit http://localhost:8000
```

## Test

```sh
node test.mjs   # 20 tests, no dependencies
```

## License

MIT — see `LICENSE`.
