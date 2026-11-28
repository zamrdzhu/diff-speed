// Fast drop-in for makefun-diff 1.0.0 (make.fun's own line diff, MIT, derived
// from jsdiff 9.0.0's Myers line diff).
//
// Returns exactly what makefun-diff 1.0.0's diffPatch({ old, new }) returns,
// for every input: lines split only on "\n", common prefix then common suffix
// kept, Myers's greedy search with deletion preferred on a tie, no edge
// diagonal pruned, every equal run followed as far as it goes, the first path
// to reach both ends being the script; then the patch format of its header.
//
// Speed comes from doing the same search without the reference's per-step
// object allocations: lines are interned once to small integer ids (so line
// equality is one integer compare), the search keeps its furthest-x table in
// a single flat Int32Array (row d starts at index d*d, diagonal k at k+d,
// -1 meaning "no path"), and the script is rebuilt by walking that table
// backwards instead of carrying a linked path per diagonal. Nothing about
// the search order, the tie-break, the candidate guards or the snake is
// changed, so the script it finds is the reference's script.
//
// The search itself is Myers's greedy algorithm, exactly as the reference
// states it: for d = 0, 1, 2, ... edits and each diagonal k = x - y from -d
// to d in steps of 2, the furthest point a path of d edits reaches on k is
// one old line past the furthest (d-1)-point on diagonal k - 1 (a deletion)
// or one new line past the furthest (d-1)-point on diagonal k + 1 (an
// insertion), whichever lies further into the old text, and the deletion when
// both reach the same point; a move past the end of either text is no
// candidate; from that point the path keeps every line equal in both texts
// as far as it can; the first path to reach both ends is the script.

/** Run kinds, as the patch writes them. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/**
 * A text's lines, interned to integer ids: ids maps a line's text without
 * its "\n" to the base id of its two forms, strs holds both forms per part
 * (base: the line with its "\n", base + 1: the line bare, for a last line
 * with no newline), and bare marks the bare form. A line is its part plus
 * whether it ends its text, so the two forms are different lines. Returns
 * the ids as an Int32Array.
 */
function tokenize(text, ids, strs, bare) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const out = new Int32Array(parts.length);
  let n = 0;
  for (let i = 0; i < last; i++) {
    const part = parts[i];
    let base = ids.get(part);
    if (base === undefined) {
      base = strs.length;
      ids.set(part, base);
      strs.push(part + '\n', part);
      bare.push(0, 1);
    }
    out[n++] = base;
  }
  if (parts[last] !== '') {
    const part = parts[last];
    let base = ids.get(part);
    if (base === undefined) {
      base = strs.length;
      ids.set(part, base);
      strs.push(part + '\n', part);
      bare.push(0, 1);
    }
    out[n++] = base + 1;
  }
  return out.subarray(0, n);
}

/** The furthest-x table's buffer, kept between cases and grown only on need. */
let vBuf = null;
let vBufCap = 0;
function allocV(need) {
  if (vBuf !== null && vBufCap * vBufCap >= need) return vBuf;
  let nc = 8192;
  while (nc * nc < need) nc *= 2;
  const NV = new Int32Array(nc * nc);
  if (vBuf !== null) NV.set(vBuf.subarray(0, vBufCap * vBufCap));
  vBuf = NV;
  vBufCap = nc;
  return vBuf;
}

/**
 * The runs of the edit script of the lines A[a0..a1) into B[b0..b1), as
 * [kind, count] pairs in order, by the reference's rule. The caller strips
 * the common prefix and suffix first, so the middle slices start with lines
 * that differ (or one of them is empty).
 */
function editRuns(A, B, a0, a1, b0, b1) {
  const n = a1 - a0;
  const m = b1 - b0;
  if (n === 0) return m === 0 ? [] : [[INSERT, m]];
  if (m === 0) return [[DELETE, n]];
  const a = A.subarray(a0, a1);
  const b = B.subarray(b0, b1);

  // The furthest-x table, one flat Int32Array: row d starts at index d*d
  // and holds 2d+1 entries, diagonal k at index d*d + (k + d); -1 means no
  // path reached that diagonal. The buffer is kept between cases (its rows
  // are all rewritten by every search before they are read), preallocated
  // for the edit distances these cases reach, so the search never grows it;
  // the grow below is only a fallback for a longer script than that.
  let cap = 8192;
  let V = allocV(cap * cap);

  // d = 0: the initial run of equal lines from the first lines.
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[x] === b[y]) {
    x++;
    y++;
  }
  V[0] = x;
  if (x === n && y === m) return [[KEEP, n]];

  let D = -1;
  let K = 0;
  for (let d = 1; ; d++) {
    if ((d + 1) * (d + 1) > cap * cap) {
      V = allocV((d + 1) * (d + 1));
      cap = vBufCap;
    }
    const base = d * d;
    const pbase = (d - 1) * (d - 1);
    const lastJ = 2 * d;
    let k = -d;
    for (let j = 0; j <= lastJ; j += 2, k += 2) {
      // The (d-1)-points: diagonal k - 1 sits at index j - 2 of the
      // previous row, diagonal k + 1 at index j.
      const xDel = j >= 2 ? V[pbase + j - 2] : -1;
      const xIns = j <= lastJ - 2 ? V[pbase + j] : -1;
      const canDel = xDel >= 0 && xDel < n;
      const canIns = xIns >= 0 && xIns - k - 1 < m;
      if (!canDel && !canIns) {
        V[base + j] = -1;
        continue;
      }
      // The candidate further into the old text; the deletion on a tie.
      let xx;
      if (canDel && (!canIns || xDel + 1 >= xIns)) xx = xDel + 1;
      else xx = xIns;
      const lim = n < m + k ? n : m + k;
      while (xx < lim && a[xx] === b[xx - k]) xx++;
      V[base + j] = xx;
      if (xx === n && xx - k === m) {
        D = d;
        K = k;
        break;
      }
    }
    if (D >= 0) break;
  }

  // Walk the table backwards from (D, K): each step replays the move the
  // forward search chose (the same comparison, the same guards) and the run
  // of equal lines that followed it, which spans from the point just after
  // the move to the point the row holds.
  const ops = [];
  let d = D;
  let k = K;
  let cx = n;
  while (d > 0) {
    const pbase = (d - 1) * (d - 1);
    const j = k + d;
    const xDel = j >= 2 ? V[pbase + j - 2] : -1;
    const xIns = j <= 2 * d - 2 ? V[pbase + j] : -1;
    const canDel = xDel >= 0 && xDel < n;
    const canIns = xIns >= 0 && xIns - k - 1 < m;
    const del = canDel && (!canIns || xDel + 1 >= xIns);
    const xStart = del ? xDel + 1 : xIns;
    const keeps = cx - xStart;
    if (keeps > 0) ops.push([KEEP, keeps]);
    ops.push([del ? DELETE : INSERT, 1]);
    cx = del ? xDel : xIns;
    k = del ? k - 1 : k + 1;
    d--;
  }
  if (cx > 0) ops.push([KEEP, cx]);

  const runs = [];
  for (let i = ops.length - 1; i >= 0; i--) {
    const op = ops[i];
    const last = runs.length > 0 ? runs[runs.length - 1] : undefined;
    if (last !== undefined && last[0] === op[0]) last[1] += op[1];
    else runs.push([op[0], op[1]]);
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line, isBare) {
  return isBare ? op + line + '\n%\n' : op + line;
}

/** make.fun's own patch of input.old into input.new (the reference's rule). */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const ids = new Map();
  const strs = [];
  const bare = [];
  const a = tokenize(input.old, ids, strs, bare);
  const b = tokenize(input.new, ids, strs, bare);
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  const mid = editRuns(a, b, prefix, n - suffix, prefix, m - suffix);
  for (let i = 0; i < mid.length; i++) runs.push(mid[i]);
  if (suffix > 0) runs.push([KEEP, suffix]);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i++) {
    const kind = runs[i][0];
    const count = runs[i][1];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * 3 kept lines apart share one.
  const hunks = [];
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i];
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = 0; ci < h.length; ci++) {
      const c = h[ci];
      for (; at < c.o; at++) out.push(written('=', strs[a[at]], bare[a[at]] === 1));
      for (let i = 0; i < c.dels; i++) out.push(written('-', strs[a[c.o + i]], bare[a[c.o + i]] === 1));
      for (let i = 0; i < c.ins; i++) out.push(written('+', strs[b[c.p + i]], bare[b[c.p + i]] === 1));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', strs[a[at]], bare[a[at]] === 1));
  }
  return out.join('');
}
