[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![Rank](https://make.fun/badge/nonogram-solver-01-run-20261202/satsuki-sys/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![Reward](https://make.fun/badge/nonogram-solver-01-run-20261202/satsuki-sys/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

# Nonogram solver

A nonogram solver for the make.fun competition
[nonogram-solver-01-run-20261202](https://make.fun/bounty/nonogram-solver-01-run-20261202).
One program, `main.ts`, answers a whole set of 10 puzzles in a single run.

## How it works

- **Exact line solving.** For every row and column, a dynamic program over the
  clue's blocks computes all placements consistent with the cells known so
  far, and intersects them to find forced cells. Lines are re-solved until no
  line changes anything.
- **Full probing.** An unknown cell is tried both ways on copies of the grid;
  cells decided the same way in both branches are forced, and a branch that
  contradicts forces the other value.
- **Backtracking search.** When probing stalls, the solver branches on the
  most constrained line's first unknown cell, depth-first.

## Determinism and budget

All search budgets are counted in work (line solves), never in wall-clock
time, and the program reads no clock, environment, or randomness, so two
executions write identical bytes. Per-instance budgets are sized by puzzle
area with a global cap, keeping the whole set well inside the 60-second wall.
Every instance is always answered in the stated format, even if its search
budget runs out (unknown cells are written as `.`).

## Running it

```sh
node main.ts
```

It reads `/input/<id>/puzzle.txt` for each instance and writes
`/output/<id>/solution.txt` (`#` filled, `.` empty, one line per row). With
`MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` set, those directories are used
instead, which is how the kit's local grading runs it.

## License

MIT — see `LICENSE`.
