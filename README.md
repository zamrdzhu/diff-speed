# diff-speed

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/zamrdzhu/diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/zamrdzhu/diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A fast drop-in for makefun-diff 1.0.0: it returns exactly makefun-diff's
patch for every pair of texts, only faster. Lines are interned once to small
integer ids, and the Myers greedy search runs on a single flat Int32Array
instead of allocating a path object per diagonal — the same search order,
the same deletion-preferred tie-break, the same snakes, so the script it
finds is the reference's script. Verified byte-identical to makefun-diff
1.0.0 on the kit's practice set, on fresh sets drawn from the kit's own
generator, and on thousands of random cases (empty texts, bare last lines,
CRLF, swaps, and heavily repeated lines).

## Run it

```sh
node main.ts
```

`main.ts` reads every case from `/input/cases.json` (or
`$MAKEFUN_INPUT_DIR/cases.json`) and writes `/output/answers.json` (or
`$MAKEFUN_OUTPUT_DIR/answers.json`), one answer per case, in order. It runs
on Node 22.

## How it works

`solve.js` exports `run(input)`, makefun-diff's `diffPatch` contract:

- Lines are cut only on `\n`; a last line with no newline is a line too,
  and two lines are equal only when they are the same code units, newline
  or its absence included.
- The common prefix of lines is kept, then the common suffix of the lines
  left. Between them, Myers's greedy search: for `d = 0, 1, 2, ...` edits
  and each diagonal `k = x - y` from `-d` to `d` in steps of 2, the furthest
  point a path of `d` edits reaches on `k` is one old line past the
  furthest `(d-1)`-point on diagonal `k - 1` (a deletion) or one new line
  past the furthest `(d-1)`-point on diagonal `k + 1` (an insertion),
  whichever lies further into the old text, and the deletion when both
  reach the same point; a move past the end of either text is no candidate,
  and no edge diagonal is pruned. From that point the path follows every
  run of lines equal in both as far as it goes. The first path to reach
  both ends is the script.
- The patch is `makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I`,
  then each hunk's `@ os ol ns nl` line and one line per line it covers
  (`=` kept, `-` deleted, `+` inserted), with up to 3 kept lines before
  and after each change run and runs at most 6 kept lines apart sharing a
  hunk. A line that ends its text with no newline is written with one and
  followed by a line `%`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=z3g1zh14&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
