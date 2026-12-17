/* Fast cut engine: rewrite a Final Cut Pro 7 XML (xmeml) export of the sequence.
 * Thousands of cuts take a moment instead of thousands of razor operations.
 * The result is imported as a new sequence, so the original stays untouched.
 *
 * Handles: linked clips (rebuilt per piece), speed changes (from in/out vs start/end),
 * transitions inside kept parts (others are dropped), generator items, nested
 * sequences and file references (the first use keeps the full definition),
 * sequence markers, and the three modes ripple / lift (leave gaps) / disable.
 */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const X = PMT.xmeml = {};

  const kids = (el, tag) => el ? Array.from(el.children).filter(c => !tag || c.tagName === tag) : [];
  const kid = (el, tag) => el ? Array.from(el.children).find(c => c.tagName === tag) || null : null;
  const num = (el, tag, def = NaN) => { const c = kid(el, tag); const v = c ? parseFloat(c.textContent) : NaN; return isFinite(v) ? v : def; };
  function setNum(doc, el, tag, value) {
    let c = kid(el, tag);
    if (!c) { c = doc.createElement(tag); el.appendChild(c); }
    c.textContent = String(Math.round(value));
  }
  const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16); });

  /* Segments covering [0, end): alternating keep/remove, each with an index. */
  function segments(removals, end) {
    const segs = [];
    let cur = 0, shift = 0;
    for (const r of removals) {
      if (r[0] > cur) segs.push({ s: cur, e: r[0], keep: true, shift });
      segs.push({ s: r[0], e: r[1], keep: false, shift });
      shift += r[1] - r[0];
      cur = r[1];
    }
    segs.push({ s: cur, e: Math.max(cur, end) + 1e9, keep: true, shift });
    segs.forEach((s, i) => { s.i = i; });
    return segs;
  }

  /*
   * cut(xmlText, { removals: [[startFrame, endFrame]], mode, video: [idx]|'all', audio: [idx]|'all', name })
   * returns { xml, warnings, stats }
   */
  X.cut = function (xmlText, o) {
    const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error("Premiere's XML export couldn't be read.");
    const xmeml = doc.documentElement;
    const seq = kid(xmeml, 'sequence');
    if (!seq) throw new Error('The XML has no sequence.');
    const mode = o.mode || 'ripple';
    const removals = (o.removals || []).map(r => [Math.round(r[0]), Math.round(r[1])]).filter(r => r[1] > r[0]).sort((a, b) => a[0] - b[0]);
    const warnings = new Set();
    const stats = { clips: 0, pieces: 0, removed: 0, transitionsDropped: 0, markersDropped: 0 };

    /* Remember full definitions of files and nested sequences by id. */
    const fullDefs = new Map();
    for (const tag of ['file', 'sequence']) {
      for (const el of Array.from(doc.getElementsByTagName(tag))) {
        if (el === seq) continue;
        const id = el.getAttribute('id');
        if (id && el.children.length && !fullDefs.has(tag + ':' + id)) fullDefs.set(tag + ':' + id, el.cloneNode(true));
      }
    }

    const media = kid(seq, 'media');
    const tracks = [];
    kids(kid(media, 'video'), 'track').forEach((t, i) => tracks.push({ el: t, kind: 'video', index: i }));
    kids(kid(media, 'audio'), 'track').forEach((t, i) => tracks.push({ el: t, kind: 'audio', index: i }));
    const want = (t) => {
      const list = t.kind === 'video' ? o.video : o.audio;
      if (list === 'all' || list === undefined) return true;
      return Array.isArray(list) && list.includes(t.index);
    };

    let maxEnd = 0;
    for (const t of tracks) for (const it of kids(t.el)) { const e = num(it, 'end', -1); if (e > maxEnd) maxEnd = e; }
    const segs = segments(removals, maxEnd);
    const segAt = (f) => { let lo = 0, hi = segs.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (segs[m].s <= f) lo = m; else hi = m - 1; } return segs[lo]; };

    const pieceMap = new Map(); /* original clip id -> Map(segIndex -> piece element) */
    const origLinks = new Map(); /* original clip id -> [link element clones] */
    const pieceOwner = new Map(); /* piece element -> { orig, seg, track } */

    for (const t of tracks) {
      if (!want(t)) continue;
      const items = kids(t.el).filter(c => ['clipitem', 'generatoritem', 'transitionitem'].includes(c.tagName));
      /* resolve -1 edges from in/out */
      const info = new Map();
      for (const it of items) {
        if (it.tagName === 'transitionitem') continue;
        let s = num(it, 'start', -1), e = num(it, 'end', -1);
        const inn = num(it, 'in', 0), out = num(it, 'out', 0);
        const hasS = s >= 0, hasE = e >= 0;
        let factor = (hasS && hasE && e > s) ? (out - inn) / (e - s) : 1;
        if (!isFinite(factor) || factor === 0) factor = 1;
        if (!hasS && hasE) s = e - Math.round((out - inn) / factor);
        if (hasS && !hasE) e = s + Math.round((out - inn) / factor);
        info.set(it, { s, e, inn, out, factor, openS: !hasS, openE: !hasE });
      }
      /* transitions: keep only those fully inside one kept segment */
      for (const it of items) {
        if (it.tagName !== 'transitionitem') continue;
        const s = num(it, 'start', 0), e = num(it, 'end', 0);
        const a = segAt(s), b = segAt(Math.max(s, e - 1));
        if (mode === 'ripple' || mode === 'lift') {
          if (a !== b || !a.keep) { it.parentNode.removeChild(it); stats.transitionsDropped++; continue; }
          if (mode === 'ripple') { setNum(doc, it, 'start', s - a.shift); setNum(doc, it, 'end', e - a.shift); }
        } else if (a !== b) { it.parentNode.removeChild(it); stats.transitionsDropped++; }
      }
      for (const it of items) {
        if (it.tagName === 'transitionitem') continue;
        const inf = info.get(it);
        const origId = it.getAttribute('id') || ('anon-' + Math.random().toString(36).slice(2));
        stats.clips++;
        origLinks.set(origId, kids(it, 'link').map(l => l.cloneNode(true)));
        if (inf.s < 0 || inf.e <= inf.s) continue;
        if (inf.factor < 0) { warnings.add('Some reversed clips were left whole.'); continue; }
        /* pieces of this clip */
        const parts = [];
        for (const sg of segs) {
          const ps = Math.max(inf.s, sg.s), pe = Math.min(inf.e, sg.e);
          if (pe <= ps) continue;
          if (!sg.keep && mode !== 'disable') continue;
          parts.push({ ps, pe, sg });
        }
        const whole = parts.length === 1 && parts[0].ps === inf.s && parts[0].pe === inf.e && parts[0].sg.keep;
        if (!whole && it.getElementsByTagName('keyframe').length) warnings.add('Some cut clips have keyframes; check their animation.');
        const tpIn = num(it, 'pproTicksIn', NaN), tpOut = num(it, 'pproTicksOut', NaN);
        const tpf = (isFinite(tpIn) && isFinite(tpOut) && inf.out > inf.inn) ? (tpOut - tpIn) / (inf.out - inf.inn) : NaN;
        const map = new Map();
        const parent = it.parentNode;
        for (let k = 0; k < parts.length; k++) {
          const p = parts[k];
          const el = whole ? it : it.cloneNode(true);
          const id = whole ? origId : origId + '-pmt' + p.sg.i;
          el.setAttribute('id', id);
          const shift = mode === 'ripple' ? p.sg.shift : 0;
          const newIn = inf.inn + Math.round((p.ps - inf.s) * inf.factor);
          const newOut = newIn + Math.round((p.pe - p.ps) * inf.factor);
          const keepOpenS = inf.openS && p.ps === inf.s, keepOpenE = inf.openE && p.pe === inf.e;
          setNum(doc, el, 'start', keepOpenS ? -1 : p.ps - shift);
          setNum(doc, el, 'end', keepOpenE ? -1 : p.pe - shift);
          setNum(doc, el, 'in', newIn);
          setNum(doc, el, 'out', newOut);
          if (isFinite(tpf)) {
            setNum(doc, el, 'pproTicksIn', tpIn + (newIn - inf.inn) * tpf);
            setNum(doc, el, 'pproTicksOut', tpIn + (newOut - inf.inn) * tpf);
          }
          if (mode === 'disable' && !p.sg.keep) { const en = kid(el, 'enabled') || el.insertBefore(doc.createElement('enabled'), el.firstChild); en.textContent = 'FALSE'; }
          if (!whole) parent.insertBefore(el, it);
          map.set(p.sg.i, el);
          pieceOwner.set(el, { orig: origId, seg: p.sg.i, track: t });
          stats.pieces++;
        }
        if (!whole) { parent.removeChild(it); }
        if (!parts.length) stats.removed++;
        pieceMap.set(origId, map);
      }
    }

    /* rebuild links between pieces of the same segment */
    const clipIndex = new Map();
    for (const t of tracks) {
      let n = 0;
      for (const c of kids(t.el)) if (c.tagName === 'clipitem' || c.tagName === 'generatoritem') clipIndex.set(c, { idx: ++n, track: t });
    }
    for (const [el, own] of pieceOwner) {
      const links = origLinks.get(own.orig) || [];
      if (!links.length) continue;
      for (const l of kids(el, 'link')) el.removeChild(l);
      for (const l of links) {
        const refEl = kid(l, 'linkclipref');
        const ref = refEl ? refEl.textContent : null;
        let target = null;
        if (ref === own.orig) target = el;
        else if (pieceMap.has(ref)) target = pieceMap.get(ref).get(own.seg) || null;
        if (!target) continue;
        const nl = l.cloneNode(true);
        kid(nl, 'linkclipref').textContent = target.getAttribute('id');
        const ci = clipIndex.get(target);
        if (ci && kid(nl, 'clipindex')) kid(nl, 'clipindex').textContent = String(ci.idx);
        el.appendChild(nl);
      }
    }

    /* first use of each file / nested sequence carries the full definition */
    const seen = new Set();
    for (const tag of ['file', 'sequence']) {
      for (const el of Array.from(doc.getElementsByTagName(tag))) {
        if (el === seq) continue;
        const id = el.getAttribute('id');
        if (!id) continue;
        const key = tag + ':' + id;
        if (!seen.has(key)) {
          seen.add(key);
          if (!el.children.length && fullDefs.has(key)) {
            const full = fullDefs.get(key);
            for (const c of Array.from(full.children)) el.appendChild(c.cloneNode(true));
          }
        } else {
          while (el.firstChild) el.removeChild(el.firstChild);
        }
      }
    }

    /* sequence markers */
    for (const m of kids(seq, 'marker')) {
      const mi = num(m, 'in', -1), mo = num(m, 'out', -1);
      if (mi < 0) continue;
      const sg = segAt(mi);
      if (!sg.keep && mode !== 'disable') { seq.removeChild(m); stats.markersDropped++; continue; }
      if (mode === 'ripple') {
        setNum(doc, m, 'in', mi - sg.shift);
        if (mo >= 0) setNum(doc, m, 'out', Math.max(mi - sg.shift, mo - segAt(Math.max(mi, mo - 1)).shift));
      }
    }

    /* duration, name, identity */
    let newEnd = 0;
    for (const t of tracks) for (const it of kids(t.el)) { const e = num(it, 'end', -1); if (e > newEnd) newEnd = e; }
    setNum(doc, seq, 'duration', newEnd);
    if (o.name) { const nm = kid(seq, 'name') || seq.appendChild(doc.createElement('name')); nm.textContent = o.name; }
    const u = kid(seq, 'uuid'); if (u) u.textContent = uuid();
    seq.setAttribute('id', 'sequence-pmt-' + Date.now().toString(36));

    let out = new XMLSerializer().serializeToString(doc);
    if (!/^<\?xml/.test(out)) out = '<?xml version="1.0" encoding="UTF-8"?>\n' + out;
    if (!/<!DOCTYPE xmeml>/.test(out) && /<!DOCTYPE xmeml>/.test(xmlText)) out = out.replace(/(<\?xml[^>]*\?>\s*)/, '$1<!DOCTYPE xmeml>\n');
    return { xml: out, warnings: [...warnings], stats, frames: newEnd };
  };

  /* Sequence frame rate from the XML (timebase + ntsc). */
  X.rate = function (xmlText) {
    const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
    const seq = kid(doc.documentElement, 'sequence');
    const rate = kid(seq, 'rate');
    const tb = num(rate, 'timebase', 30);
    const ntsc = (kid(rate, 'ntsc') || { textContent: 'FALSE' }).textContent.trim().toUpperCase() === 'TRUE';
    return { timebase: tb, ntsc, fps: ntsc ? tb * 1000 / 1001 : tb };
  };
})(window);
