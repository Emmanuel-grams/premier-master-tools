/* Time-range math. Ranges are [start, end] pairs in seconds unless stated. */
(function (root) {
  'use strict';
  const R = root.PMT.ranges = {};
  const EPS = 1e-6;

  R.sort = (rs) => rs.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  /* Sort and merge overlapping or touching ranges (gap <= joinGap). Extra fields of the first range are kept. */
  R.normalize = (rs, joinGap = 0) => {
    const s = R.sort(rs.filter(r => r && r[1] - r[0] > EPS));
    const out = [];
    for (const r of s) {
      const last = out[out.length - 1];
      if (last && r[0] <= last[1] + joinGap + EPS) {
        if (r[1] > last[1]) last[1] = r[1];
        if (r.reasons && last.reasons) for (const x of r.reasons) if (!last.reasons.includes(x)) last.reasons.push(x);
      } else {
        const c = [r[0], r[1]];
        if (r.reasons) c.reasons = r.reasons.slice();
        else if (r.reason) c.reasons = [r.reason];
        out.push(c);
      }
    }
    return out;
  };

  R.clamp = (rs, lo, hi) => rs.map(r => {
    const c = [Math.max(lo, r[0]), Math.min(hi, r[1])];
    if (r.reasons) c.reasons = r.reasons;
    return c;
  }).filter(r => r[1] - r[0] > EPS);

  R.total = (rs) => rs.reduce((s, r) => s + Math.max(0, r[1] - r[0]), 0);

  /* Complement of rs inside [lo, hi]. */
  R.invert = (rs, lo, hi) => {
    const n = R.normalize(rs);
    const out = [];
    let cur = lo;
    for (const r of n) {
      if (r[0] > cur + EPS) out.push([cur, Math.min(r[0], hi)]);
      cur = Math.max(cur, r[1]);
      if (cur >= hi) break;
    }
    if (cur < hi - EPS) out.push([cur, hi]);
    return out.filter(r => r[1] - r[0] > EPS);
  };

  R.subtract = (a, b) => {
    const nb = R.normalize(b);
    const out = [];
    for (const r of R.normalize(a)) {
      let pieces = [[r[0], r[1]]];
      for (const x of nb) {
        if (x[1] <= r[0] || x[0] >= r[1]) continue;
        const next = [];
        for (const p of pieces) {
          if (x[1] <= p[0] || x[0] >= p[1]) { next.push(p); continue; }
          if (x[0] > p[0]) next.push([p[0], x[0]]);
          if (x[1] < p[1]) next.push([x[1], p[1]]);
        }
        pieces = next;
      }
      for (const p of pieces) { if (r.reasons) p.reasons = r.reasons; out.push(p); }
    }
    return out.filter(r => r[1] - r[0] > EPS);
  };

  R.intersect = (a, b) => {
    const na = R.normalize(a), nb = R.normalize(b);
    const out = [];
    let i = 0, j = 0;
    while (i < na.length && j < nb.length) {
      const s = Math.max(na[i][0], nb[j][0]), e = Math.min(na[i][1], nb[j][1]);
      if (e > s + EPS) out.push([s, e]);
      if (na[i][1] < nb[j][1]) i++; else j++;
    }
    return out;
  };

  /* Snap to the frame grid. Removals shrink inward so no wanted frame is lost. */
  R.snap = (rs, frameSec, mode = 'shrink') => {
    if (!frameSec) return rs.slice();
    return rs.map(r => {
      let s, e;
      if (mode === 'shrink') { s = Math.ceil(r[0] / frameSec - 1e-4) * frameSec; e = Math.floor(r[1] / frameSec + 1e-4) * frameSec; }
      else if (mode === 'grow') { s = Math.floor(r[0] / frameSec + 1e-4) * frameSec; e = Math.ceil(r[1] / frameSec - 1e-4) * frameSec; }
      else { s = Math.round(r[0] / frameSec) * frameSec; e = Math.round(r[1] / frameSec) * frameSec; }
      const c = [s, e];
      for (const k of Object.keys(r)) if (k !== '0' && k !== '1') c[k] = r[k]; /* keep reasons, key, words... */
      return c;
    }).filter(r => r[1] - r[0] >= frameSec - 1e-6);
  };

  /* Drop kept pieces shorter than minKeep by joining the removals around them. */
  R.absorbShortKeeps = (removals, minKeep, lo, hi) => {
    if (!minKeep) return removals;
    const n = R.normalize(removals);
    const out = [];
    for (const r of n) {
      const last = out[out.length - 1];
      if (last && r[0] - last[1] < minKeep) { last[1] = Math.max(last[1], r[1]); if (r.reasons && last.reasons) last.reasons.push(...r.reasons.filter(x => !last.reasons.includes(x))); }
      else out.push(r);
    }
    if (out.length && lo !== undefined && out[0][0] - lo < minKeep && out[0][0] - lo > 0) out[0][0] = lo;
    if (out.length && hi !== undefined && hi - out[out.length - 1][1] < minKeep && hi - out[out.length - 1][1] > 0) out[out.length - 1][1] = hi;
    return out;
  };

  /* Where does time t land after the removals? null if t was removed. */
  R.remapper = (removals) => {
    const n = R.normalize(removals);
    const starts = n.map(r => r[0]);
    const cum = [];
    let acc = 0;
    for (const r of n) { cum.push(acc); acc += r[1] - r[0]; }
    return (t) => {
      let lo = 0, hi = n.length - 1, idx = -1;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (starts[m] <= t) { idx = m; lo = m + 1; } else hi = m - 1; }
      if (idx < 0) return t;
      const r = n[idx];
      if (t < r[1] - EPS) return null;
      return t - cum[idx] - (r[1] - r[0]);
    };
  };

  /* Removals as (ticks) pairs on the sequence frame grid, ready for the host. */
  R.toTicks = (rs, frameTicks, offsetSec = 0) => {
    const T = root.PMT.TICKS;
    const out = [];
    for (const r of R.normalize(rs)) {
      const s = Math.round(((r[0] + offsetSec) * T) / frameTicks) * frameTicks;
      const e = Math.round(((r[1] + offsetSec) * T) / frameTicks) * frameTicks;
      if (e - s >= frameTicks) out.push([s, e]);
    }
    /* merging may be needed again after rounding */
    const merged = [];
    for (const r of out) {
      const last = merged[merged.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else merged.push(r);
    }
    return merged;
  };
})(window);
