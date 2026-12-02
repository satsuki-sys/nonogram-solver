// Nonogram solver for make.fun (nonogram-solver-01-run-20261202), written from scratch.
// Approach: exact line solving by dynamic programming (all placements of a line's
// blocks consistent with the known cells, intersected to find forced cells), run to a
// fixed point; then full probing (try both values of an unknown cell, keep what both
// branches agree on, force the survivor when one branch contradicts); then depth-first
// backtracking on the most constrained line. All budgets are counted in work (line
// solves), never in wall-clock time, so two executions write identical bytes.
// Only Node built-ins are used; nothing is read outside /input, /output, /bot, /tmp.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Cell states.
const UNKNOWN = 0;
const EMPTY = 1;
const FILLED = 2;

// ---------------------------------------------------------------------------
// Work accounting: every line solve costs one unit. The search stops spending
// when the per-instance cap or the whole-set cap is reached, so the program
// always finishes and always writes a format-valid answer for every instance.
// ---------------------------------------------------------------------------
let workUsed = 0;
let workCap = 0;

function parsePuzzle(text) {
  const raw = text.split('\n');
  let p = 0;
  while (p < raw.length && raw[p].trim() === '') p++;
  const [w, h] = raw[p++].trim().split(/\s+/).map(Number);
  const clue = (line) => {
    const t = (line || '').trim();
    if (t === '' || t === '0') return [];
    return t.split(/\s+/).map(Number);
  };
  const rows = [];
  for (let i = 0; i < h; i++) rows.push(clue(raw[p++]));
  const cols = [];
  for (let i = 0; i < w; i++) cols.push(clue(raw[p++]));
  return { width: w, height: h, rows, cols };
}

// ---------------------------------------------------------------------------
// Line solver. `arr` holds UNKNOWN / EMPTY / FILLED for one line of length n
// with clue `blocks`. Forced cells are written into lineChanges as
// [pos, value] pairs. Returns the number of forced cells, or -1 on
// contradiction (no placement fits, or some cell has no possible value).
// ---------------------------------------------------------------------------
const MAXN = 80;
const MAXM = 80;
const W = MAXN + 1;
// Scratch buffers, reused so a line solve allocates nothing.
const prefBuf = new Uint8Array((MAXM + 1) * W);
const suffBuf = new Uint8Array((MAXM + 1) * W);
const emptyPref = new Int32Array(MAXN + 1);
const filledPref = new Int32Array(MAXN + 1);
const canFillBuf = new Uint8Array(MAXN);
const lineArr = new Int8Array(MAXN);
const lineChanges = new Int32Array(2 * MAXN);

function solveLine(arr, n, blocks) {
  workUsed++;
  const m = blocks.length;
  // Prefix counts: emptyPref[i] = # EMPTY cells in arr[0..i), filledPref likewise.
  emptyPref[0] = 0;
  filledPref[0] = 0;
  for (let i = 0; i < n; i++) {
    emptyPref[i + 1] = emptyPref[i] + (arr[i] === EMPTY ? 1 : 0);
    filledPref[i + 1] = filledPref[i] + (arr[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (s, e) => emptyPref[e] - emptyPref[s] === 0; // cells [s,e) hold no EMPTY
  const noFilled = (s, e) => filledPref[e] - filledPref[s] === 0; // cells [s,e) hold no FILLED

  // pref[k][i]: first k blocks fit in cells [0,i), tail cells empty.
  // pref[0][i] is true iff cells [0,i) hold no FILLED.
  for (let i = 0; i <= n; i++) prefBuf[i] = noFilled(0, i) ? 1 : 0;
  for (let k = 1; k <= m; k++) {
    const row = k * W;
    const prev = (k - 1) * W;
    const b = blocks[k - 1];
    prefBuf[row] = 0;
    for (let i = 1; i <= n; i++) {
      let v = 0;
      if (prefBuf[row + i - 1] && arr[i - 1] !== FILLED) v = 1; // cell i-1 stays empty
      if (!v) {
        const s = i - b;
        if (s >= 0 && noEmpty(s, i)) {
          if (s === 0) v = prefBuf[prev];
          else if (prefBuf[prev + s - 1] && arr[s - 1] !== FILLED) v = 1; // separator cell s-1 empty
        }
      }
      prefBuf[row + i] = v;
    }
  }
  // suff[k][i]: last k blocks fit in cells [i,n), head cells empty.
  // suff[0][i] is true iff cells [i,n) hold no FILLED.
  for (let i = 0; i <= n; i++) suffBuf[i] = noFilled(i, n) ? 1 : 0;
  for (let k = 1; k <= m; k++) {
    const row = k * W;
    const prev = (k - 1) * W;
    const b = blocks[m - k];
    suffBuf[row + n] = 0;
    for (let i = n - 1; i >= 0; i--) {
      let v = 0;
      if (suffBuf[row + i + 1] && arr[i] !== FILLED) v = 1; // cell i stays empty
      if (!v) {
        const e = i + b;
        if (e <= n && noEmpty(i, e)) {
          if (e === n) v = suffBuf[prev + n];
          else if (suffBuf[prev + e + 1] && arr[e] !== FILLED) v = 1; // separator cell e empty
        }
      }
      suffBuf[row + i] = v;
    }
  }

  if (!prefBuf[m * W + n]) return -1; // no placement fits: contradiction

  // Which cells can be FILLED in some placement: every feasible start of a block.
  canFillBuf.fill(0, 0, n);
  for (let j = 0; j < m; j++) {
    const b = blocks[j];
    for (let s = 0; s + b <= n; s++) {
      const e = s + b;
      if (!noEmpty(s, e)) continue;
      let ok;
      if (s === 0) ok = prefBuf[j * W] === 1;
      else ok = prefBuf[j * W + s - 1] === 1 && arr[s - 1] !== FILLED;
      if (!ok) continue;
      if (e === n) ok = suffBuf[(m - j - 1) * W + n] === 1;
      else ok = suffBuf[(m - j - 1) * W + e + 1] === 1 && arr[e] !== FILLED;
      if (!ok) continue;
      for (let t = s; t < e; t++) canFillBuf[t] = 1;
    }
  }
  // Which cells can be EMPTY in some placement: split the blocks around the cell.
  let changed = 0;
  for (let p = 0; p < n; p++) {
    if (arr[p] !== UNKNOWN) continue;
    let canEmpty = 0;
    for (let j = 0; j <= m && !canEmpty; j++) {
      if (prefBuf[j * W + p] && suffBuf[(m - j) * W + p + 1]) canEmpty = 1;
    }
    const cf = canFillBuf[p] === 1;
    if (cf && !canEmpty) {
      lineChanges[changed++] = p;
      lineChanges[changed++] = FILLED;
    } else if (canEmpty && !cf) {
      lineChanges[changed++] = p;
      lineChanges[changed++] = EMPTY;
    } else if (!cf && !canEmpty) {
      return -1; // cell has no possible value: contradiction
    }
  }
  return changed;
}

// Whole-grid propagation. `grid` is an Int8Array of width*height. Lines are
// solved until no line changes anything. Returns false on contradiction.
// `seeds` is null (every line starts dirty) or a list of changed cell indices
// whose row and column start dirty; a seeded run only re-solves lines that can
// actually change, which makes single-guess probes cheap.
const propDirty = new Uint8Array(2 * MAXN);
// Queue must hold every re-queueing: each determined cell can dirty its
// crossing line, so up to ~2 entries per cell plus the initial lines.
const propQueue = new Int32Array(4 * MAXN * MAXN + 2 * MAXN);

function propagate(grid, width, height, rows, cols, seeds) {
  const total = height + width;
  const dirty = propDirty;
  const queue = propQueue;
  dirty.fill(0, 0, total);
  let qh = 0;
  let qt = 0;
  const mark = (li) => {
    if (!dirty[li]) {
      dirty[li] = 1;
      queue[qt++] = li;
    }
  };
  if (seeds === null || seeds === undefined) {
    for (let i = 0; i < total; i++) mark(i);
  } else {
    for (const idx of seeds) {
      mark((idx / width) | 0);
      mark(height + (idx % width));
    }
  }
  while (qh < qt) {
    const li = queue[qh++];
    dirty[li] = 0;
    let n, blocks, stride, base;
    if (li < height) {
      n = width;
      blocks = rows[li];
      stride = 1;
      base = li * width;
    } else {
      n = height;
      blocks = cols[li - height];
      stride = width;
      base = li - height;
    }
    for (let i = 0; i < n; i++) lineArr[i] = grid[base + i * stride];
    const count = solveLine(lineArr, n, blocks);
    if (count < 0) return false;
    for (let c = 0; c < count; c += 2) {
      const pos = lineChanges[c];
      const val = lineChanges[c + 1];
      const idx = base + pos * stride;
      if (grid[idx] === UNKNOWN) {
        grid[idx] = val;
        // The crossing line becomes dirty.
        mark(li < height ? height + pos : pos);
      }
    }
    if (workUsed >= workCap) return true; // budget spent: stop, keep partial grid
  }
  return true;
}

function countUnknown(grid) {
  let u = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) u++;
  return u;
}

// Pick the unknown cell on the line (row or column) with the fewest unknowns.
function pickCell(grid, width, height) {
  let bestIdx = -1;
  let bestScore = Infinity;
  const rowU = new Int32Array(height);
  const colU = new Int32Array(width);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (grid[y * width + x] === UNKNOWN) {
        rowU[y]++;
        colU[x]++;
      }
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (grid[y * width + x] === UNKNOWN) {
        const s = rowU[y] + colU[x];
        if (s < bestScore) {
          bestScore = s;
          bestIdx = y * width + x;
        }
      }
    }
  }
  return bestIdx;
}

// Probe one unknown cell: try both values with propagation on copies.
// Returns 'contra' if both branches contradict, 'none' if the probe forces
// nothing, or a flat array of [idx, value] forced cells.
function probeCell(grid, width, height, rows, cols, cell) {
  let sawA = null;
  let sawB = null;
  let contraA = false;
  let contraB = false;
  for (let t = 0; t < 2; t++) {
    const val = t === 0 ? FILLED : EMPTY;
    const copy = grid.slice();
    copy[cell] = val;
    const ok = propagate(copy, width, height, rows, cols, [cell]);
    if (!ok) {
      if (t === 0) contraA = true;
      else contraB = true;
    } else if (t === 0) sawA = copy;
    else sawB = copy;
  }
  if (contraA && contraB) return 'contra';
  if (contraA) return [cell, EMPTY];
  if (contraB) return [cell, FILLED];
  // Both branches survive: cells decided the same way in both are forced.
  const forced = [];
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] === UNKNOWN && sawA[i] !== UNKNOWN && sawA[i] === sawB[i]) {
      forced.push(i, sawA[i]);
    }
  }
  return forced.length > 0 ? forced : 'none';
}

// One probing pass: probe unknown cells (most constrained first) until one
// probe forces something. Returns 'contra', 'none', or the list of forced cell
// indices it applied to the grid.
function probePass(grid, width, height, rows, cols) {
  const rowU = new Int32Array(height);
  const colU = new Int32Array(width);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (grid[y * width + x] === UNKNOWN) {
        rowU[y]++;
        colU[x]++;
      }
    }
  }
  const cells = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (grid[y * width + x] === UNKNOWN) cells.push(y * width + x);
    }
  }
  cells.sort((a, b) => {
    const sa = rowU[(a / width) | 0] + colU[a % width];
    const sb = rowU[(b / width) | 0] + colU[b % width];
    return sa - sb || a - b;
  });
  for (const cell of cells) {
    if (grid[cell] !== UNKNOWN) continue; // decided by an earlier probe this pass
    if (workUsed >= workCap) return 'none';
    const r = probeCell(grid, width, height, rows, cols, cell);
    if (r === 'contra') return 'contra';
    if (r === 'none') continue;
    const forcedCells = [];
    for (let i = 0; i < r.length; i += 2) {
      grid[r[i]] = r[i + 1];
      forcedCells.push(r[i]);
    }
    return forcedCells;
  }
  return 'none';
}

// Depth-first search with probing at every node. Returns a solved grid or null.
// `seeds` seeds the first propagation (null = whole grid, [cell] = one guess).
function search(grid, width, height, rows, cols, nodes, seeds) {
  if (!propagate(grid, width, height, rows, cols, seeds)) return null;
  if (countUnknown(grid) === 0) return grid;
  if (workUsed >= workCap) return null;
  // Probe until a pass forces nothing more.
  for (;;) {
    const r = probePass(grid, width, height, rows, cols);
    if (r === 'contra') return null;
    if (r === 'none') break;
    if (!propagate(grid, width, height, rows, cols, r)) return null;
    if (countUnknown(grid) === 0) return grid;
    if (workUsed >= workCap) return null;
  }
  if (nodes <= 0) return null;
  const cell = pickCell(grid, width, height);
  if (cell < 0) return grid;
  // Filled first: planted density is around one half, either order works.
  for (let t = 0; t < 2; t++) {
    const val = t === 0 ? FILLED : EMPTY;
    const copy = grid.slice();
    copy[cell] = val;
    const solved = search(copy, width, height, rows, cols, nodes - 1, [cell]);
    if (solved) return solved;
    if (workUsed >= workCap) return null;
  }
  return null;
}

function solveInstance(puzzle, budget) {
  const { width, height, rows, cols } = puzzle;
  const grid = new Int8Array(width * height);
  const savedCap = workCap;
  workCap = Math.min(workCap, workUsed + budget);
  const solved = search(grid, width, height, rows, cols, 4000, null);
  workCap = savedCap;
  return solved || grid;
}

function gridText(grid, width, height) {
  const out = [];
  for (let y = 0; y < height; y++) {
    let line = '';
    for (let x = 0; x < width; x++) {
      line += grid[y * width + x] === FILLED ? '#' : '.';
    }
    out.push(line);
  }
  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Entry point: one run over the whole set. Budgets are sized by puzzle area
// so the whole set stays inside the wall with margin; the global cap is the
// backstop. No clock, no environment, no randomness anywhere.
// ---------------------------------------------------------------------------
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const ids = readdirSync(I).sort();
const puzzles = ids.map((id) => ({
  id,
  puzzle: parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8')),
}));

// Per-instance work budget by area: small puzzles need little, large ones get
// a small probing allowance only — on the practice set the 60-70 puzzles burn
// a full budget in probing without progress, so they are capped hard to keep
// the whole set well inside the wall. The global cap is the backstop.
const GLOBAL_WORK_CAP = 1200000;
workCap = GLOBAL_WORK_CAP;
for (const { id, puzzle } of puzzles) {
  const area = puzzle.width * puzzle.height;
  const budget = area <= 900 ? 120000 : area <= 2500 ? 400000 : 60000;
  const solved = solveInstance(puzzle, budget);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(solved, puzzle.width, puzzle.height));
}
