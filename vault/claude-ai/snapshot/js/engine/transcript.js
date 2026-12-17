/* Transcripts: parsing, sentences, filler words, stutters, repeated takes,
 * captions (SRT/VTT), remapping after cuts, and formatting for AI. Times are seconds
 * on the sequence timeline. A transcript is { words: [{w, s, e, p}], language, source }. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const TR = PMT.transcript = {};

  /* ------------------------------------------------------------ parsing */
  function parseTimestamp(t) {
    const m = /(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?/.exec(String(t).trim());
    if (!m) return NaN;
    return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + (m[4] ? +('0.' + m[4].padEnd(3, '0')) : 0);
  }
  TR.parseTimestamp = parseTimestamp;

  /* Spread a segment's words over its time by character length. */
  function wordsFromSegment(text, s, e) {
    const toks = String(text).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    if (!toks.length) return [];
    const weights = toks.map(t => Math.max(1, t.replace(/[^\p{L}\p{N}]/gu, '').length) + 1);
    const total = weights.reduce((a, b) => a + b, 0);
    const out = [];
    let cur = s;
    for (let i = 0; i < toks.length; i++) {
      const d = (e - s) * weights[i] / total;
      out.push({ w: toks[i], s: cur, e: cur + d * 0.92, p: null, est: true });
      cur += d;
    }
    return out;
  }

  TR.parseSRT = function (text) {
    const words = [];
    const blocks = String(text).replace(/\r/g, '').split(/\n\s*\n/);
    for (const b of blocks) {
      const lines = b.split('\n').filter(l => l.trim() !== '');
      const ti = lines.findIndex(l => l.includes('-->'));
      if (ti < 0) continue;
      const [a, z] = lines[ti].split('-->');
      const s = parseTimestamp(a), e = parseTimestamp(z);
      if (!isFinite(s) || !isFinite(e)) continue;
      const body = lines.slice(ti + 1).join(' ').replace(/<[^>]+>/g, '').replace(/\{[^}]+\}/g, '');
      words.push(...wordsFromSegment(body, s, e));
    }
    return { words, source: 'srt', estimated: true };
  };
  TR.parseVTT = function (text) { return Object.assign(TR.parseSRT(String(text).replace(/^WEBVTT[^\n]*\n/, '')), { source: 'vtt' }); };

  TR.parseJSON = function (text) {
    const j = typeof text === 'string' ? JSON.parse(text) : text;
    const words = [];
    const pushW = (w, s, e, p) => { const t = String(w || '').trim(); if (t && isFinite(s) && isFinite(e)) words.push({ w: t, s: +s, e: Math.max(+s, +e), p: p == null ? null : +p }); };
    if (Array.isArray(j.words) && j.words.length && (j.words[0].w !== undefined || j.words[0].word !== undefined || j.words[0].text !== undefined)) {
      for (const w of j.words) pushW(w.w !== undefined ? w.w : (w.word !== undefined ? w.word : w.text), w.s !== undefined ? w.s : (w.start !== undefined ? w.start : w.start_time), w.e !== undefined ? w.e : (w.end !== undefined ? w.end : w.end_time), w.p !== undefined ? w.p : (w.probability !== undefined ? w.probability : w.confidence));
    } else if (Array.isArray(j.segments)) {
      for (const seg of j.segments) {
        if (Array.isArray(seg.words) && seg.words.length) for (const w of seg.words) pushW(w.word !== undefined ? w.word : w.text, w.start, w.end, w.probability);
        else words.push(...wordsFromSegment(seg.text, +seg.start, +seg.end));
      }
    } else if (Array.isArray(j.transcription)) {
      /* whisper.cpp -oj */
      for (const seg of j.transcription) {
        const s = seg.offsets ? seg.offsets.from / 1000 : parseTimestamp(seg.timestamps.from);
        const e = seg.offsets ? seg.offsets.to / 1000 : parseTimestamp(seg.timestamps.to);
        const t = String(seg.text || '').trim();
        if (!t) continue;
        if (t.split(/\s+/).length === 1) pushW(t, s, e, null); else words.push(...wordsFromSegment(t, s, e));
      }
    } else if (j.results && j.results.channels) {
      /* Deepgram */
      const alt = j.results.channels[0].alternatives[0];
      for (const w of alt.words || []) pushW(w.punctuated_word || w.word, w.start, w.end, w.confidence);
    } else throw new Error("This JSON file doesn't look like a transcript.");
    words.sort((a, b) => a.s - b.s);
    return { words, language: j.language || null, source: 'json', estimated: words.some(w => w.est) };
  };

  TR.parse = function (text, filename = '') {
    const ext = String(filename).split('.').pop().toLowerCase();
    const t = String(text).trim();
    if (ext === 'json' || t.startsWith('{') || t.startsWith('[')) return TR.parseJSON(t);
    if (ext === 'vtt' || t.startsWith('WEBVTT')) return TR.parseVTT(t);
    if (ext === 'srt' || /-->/.test(t)) return TR.parseSRT(t);
    throw new Error('Use an SRT, VTT or JSON transcript.');
  };

  /* Clean whisper quirks: leading spaces, empty tokens, overlapping times. */
  TR.clean = function (tr) {
    const words = [];
    for (const w of tr.words) {
      const t = String(w.w).replace(/\s+/g, ' ').trim();
      if (!t) continue;
      const prev = words[words.length - 1];
      let s = w.s, e = w.e;
      if (prev && s < prev.e) { if (s < prev.s + 0.01) s = prev.e; else prev.e = s; }
      if (e < s + 0.02) e = s + 0.02;
      words.push(Object.assign({}, w, { w: t, s, e }));
    }
    return Object.assign({}, tr, { words });
  };

  TR.offset = function (tr, sec) {
    if (!sec) return tr;
    return Object.assign({}, tr, { words: tr.words.map(w => Object.assign({}, w, { s: w.s + sec, e: w.e + sec })) });
  };

  /* ---------------------------------------------------------- sentences */
  const END_PUNCT = /[.!?。！？…]["'”’)\]]*$/;
  TR.norm = (w) => String(w).toLowerCase().replace(/[’']/g, "'").replace(/[^\p{L}\p{N}']+/gu, '');

  TR.sentences = function (words, { pause = 0.7, maxWords = 40 } = {}) {
    const out = [];
    let start = 0;
    for (let i = 0; i < words.length; i++) {
      const w = words[i], next = words[i + 1];
      const gap = next ? next.s - w.e : Infinity;
      const len = i - start + 1;
      if (END_PUNCT.test(w.w) || gap >= pause || len >= maxWords || !next) {
        const ws = words.slice(start, i + 1);
        out.push({ id: out.length, i0: start, i1: i, s: ws[0].s, e: ws[ws.length - 1].e, text: ws.map(x => x.w).join(' ') });
        start = i + 1;
      }
    }
    return out;
  };

  /* ------------------------------------------------------------ fillers */
  TR.DEFAULT_FILLERS = {
    sounds: ['um', 'umm', 'ummm', 'uh', 'uhh', 'uhm', 'uhmm', 'er', 'err', 'erm', 'ah', 'ahh', 'eh', 'hmm', 'hm', 'mm', 'mmm', 'mhm', 'äh', 'ähm', 'öhm', 'euh', 'eeh', 'ehm', 'emm', 'eee', 'mmh'],
    words: ['like', 'so', 'basically', 'actually', 'literally', 'right', 'okay', 'well', 'anyway', 'just'],
    phrases: ['you know', 'i mean', 'kind of', 'sort of', 'you see', 'or something', 'and stuff', 'you know what i mean']
  };

  /*
   * Find filler words. level: 'sounds' (um/uh only), 'balanced' (+ phrases at pauses), 'aggressive' (+ words at pauses).
   * Returns removal ranges [s, e] with .reasons and .words (indices).
   */
  TR.findFillers = function (words, o = {}) {
    const lists = o.lists || TR.DEFAULT_FILLERS;
    const level = o.level || 'balanced';
    const sounds = new Set(lists.sounds.map(TR.norm));
    const fwords = new Set(lists.words.map(TR.norm));
    const phrases = lists.phrases.map(p => p.toLowerCase().split(/\s+/).map(TR.norm)).sort((a, b) => b.length - a.length);
    const pad = o.pad == null ? 0.04 : o.pad;
    const isolated = (i0, i1) => {
      const before = i0 > 0 ? words[i0].s - words[i0 - 1].e : 1;
      const after = i1 < words.length - 1 ? words[i1 + 1].s - words[i1].e : 1;
      const punct = /[,.;:!?]$/.test(words[i1].w) || (i0 > 0 && /[,.;:!?]$/.test(words[i0 - 1].w));
      return before > 0.12 || after > 0.12 || punct;
    };
    const out = [];
    for (let i = 0; i < words.length; i++) {
      const n = TR.norm(words[i].w);
      if (!n) continue;
      if (sounds.has(n)) { out.push(mk(i, i, 'filler: ' + n)); continue; }
      if (level !== 'sounds') {
        let matched = false;
        for (const ph of phrases) {
          if (i + ph.length > words.length) continue;
          let ok = true;
          for (let k = 0; k < ph.length; k++) if (TR.norm(words[i + k].w) !== ph[k]) { ok = false; break; }
          if (ok && isolated(i, i + ph.length - 1)) { out.push(mk(i, i + ph.length - 1, 'filler: ' + ph.join(' '))); i += ph.length - 1; matched = true; break; }
        }
        if (matched) continue;
        if (level === 'aggressive' && fwords.has(n) && isolated(i, i)) out.push(mk(i, i, 'filler: ' + n));
      }
    }
    function mk(i0, i1, reason) {
      const prevEnd = i0 > 0 ? words[i0 - 1].e : words[i0].s - 0.3;
      const nextStart = i1 < words.length - 1 ? words[i1 + 1].s : words[i1].e + 0.3;
      /* take the pause around the filler with it, but never touch neighbouring words */
      const s = Math.max(prevEnd + pad, Math.min(words[i0].s - pad, (prevEnd + words[i0].s) / 2));
      const e = Math.min(nextStart - pad, Math.max(words[i1].e + pad, (words[i1].e + nextStart) / 2));
      const r = [Math.min(s, words[i0].s), Math.max(e, words[i1].e)];
      r.reasons = [reason]; r.words = [i0, i1];
      return r;
    }
    return out;
  };

  /* "the the", "I I I": keep the last repetition. */
  TR.findStutters = function (words, o = {}) {
    const out = [];
    const maxN = o.maxN || 4;
    const filler = new Set(TR.DEFAULT_FILLERS.sounds.map(TR.norm));
    const toks = words.map(w => TR.norm(w.w));
    for (let i = 0; i < toks.length; i++) {
      if (!toks[i] || filler.has(toks[i])) continue;
      for (let n = maxN; n >= 1; n--) {
        if (i + 2 * n > toks.length) continue;
        let same = true;
        for (let k = 0; k < n; k++) if (!toks[i + k] || toks[i + k] !== toks[i + n + k]) { same = false; break; }
        if (!same) continue;
        if (n === 1 && ['that', 'had', 'is', 'very', 'really', 'no', 'yeah', 'bye', 'ha', 'go', 'well'].includes(toks[i])) continue;
        /* only when spoken close together (a restart), not a deliberate repeat after a long pause */
        if (words[i + n].s - words[i + n - 1].e > 1.2) continue;
        const r = [words[i].s - 0.02, words[i + n].s - 0.02];
        r.reasons = ['repeat: ' + toks.slice(i, i + n).join(' ')]; r.words = [i, i + n - 1];
        out.push(r);
        i += n - 1;
        break;
      }
    }
    return out;
  };

  function bigrams(t) { const s = new Map(); for (let i = 0; i < t.length - 1; i++) { const k = t[i] + ' ' + t[i + 1]; s.set(k, (s.get(k) || 0) + 1); } return s; }
  TR.similarity = function (a, b) {
    if (!a.length || !b.length) return 0;
    if (a.length < 3 || b.length < 3) {
      const A = new Set(a), B = new Set(b);
      let inter = 0; for (const x of A) if (B.has(x)) inter++;
      return inter / (A.size + B.size - inter);
    }
    const A = bigrams(a), B = bigrams(b);
    let inter = 0, na = 0, nb = 0;
    for (const [k, v] of A) { na += v; if (B.has(k)) inter += Math.min(v, B.get(k)); }
    for (const v of B.values()) nb += v;
    return 2 * inter / (na + nb);
  };

  /*
   * Repeated takes: a sentence said again shortly after (keep the last by default),
   * and false starts (a short sentence that is the beginning of the next one).
   */
  TR.findBadTakes = function (words, o = {}) {
    const sents = TR.sentences(words, { pause: o.pause || 0.6 });
    const filler = new Set(TR.DEFAULT_FILLERS.sounds.map(TR.norm));
    const toks = sents.map(s => words.slice(s.i0, s.i1 + 1).map(w => TR.norm(w.w)).filter(t => t && !filler.has(t)));
    const thr = o.threshold == null ? 0.6 : o.threshold;
    const within = o.within || 25;
    const keep = o.keep || 'last';
    const bad = new Map();
    for (let i = 0; i < sents.length; i++) {
      for (let j = i + 1; j < sents.length && sents[j].s - sents[i].e <= within && j <= i + 4; j++) {
        const a = toks[i], b = toks[j];
        if (a.length < 2 || b.length < 2) continue;
        let prefix = false;
        if (a.length < b.length) {
          let k = 0; while (k < a.length && a[k] === b[k]) k++;
          prefix = k >= Math.max(2, Math.ceil(a.length * 0.6));
        }
        const sim = TR.similarity(a, b);
        if (prefix || sim >= thr) {
          let loser = i;
          if (!prefix) {
            if (keep === 'first') loser = j;
            else if (keep === 'longest') loser = b.length >= a.length ? i : j;
          }
          if (!bad.has(loser)) bad.set(loser, { kind: prefix ? 'false start' : 'repeated take', other: loser === i ? j : i, sim });
        }
      }
    }
    const out = [];
    for (const [idx, info] of [...bad.entries()].sort((x, y) => x[0] - y[0])) {
      const s = sents[idx];
      const next = sents[idx + 1];
      const end = next ? Math.max(s.e, next.s - 0.04) : s.e + 0.1;
      const r = [Math.max(0, s.s - 0.03), end];
      r.reasons = [info.kind + ' (' + Math.round(info.sim * 100) + '% alike)'];
      r.words = [s.i0, s.i1];
      r.text = s.text;
      out.push(r);
    }
    return out;
  };

  /* Words whose span falls inside the removals (for strike-through in the transcript view). */
  TR.wordsInRanges = function (words, ranges) {
    const out = new Set();
    const rs = PMT.ranges.normalize(ranges);
    let j = 0;
    for (let i = 0; i < words.length; i++) {
      const mid = (words[i].s + words[i].e) / 2;
      while (j < rs.length && rs[j][1] < mid) j++;
      if (j < rs.length && rs[j][0] <= mid && mid <= rs[j][1]) out.add(i);
    }
    return out;
  };

  /* Removal ranges for a set of deleted word indices (text-based editing). */
  TR.rangesForWords = function (words, indices, pad = 0.03) {
    const sorted = [...indices].sort((a, b) => a - b);
    const out = [];
    let i = 0;
    while (i < sorted.length) {
      let j = i;
      while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
      const a = sorted[i], b = sorted[j];
      const prevEnd = a > 0 ? words[a - 1].e : words[a].s - 0.2;
      const nextStart = b < words.length - 1 ? words[b + 1].s : words[b].e + 0.2;
      const s = Math.max(prevEnd + pad, (prevEnd + words[a].s) / 2);
      const e = Math.min(nextStart - pad, (words[b].e + nextStart) / 2);
      const r = [Math.min(s, words[a].s), Math.max(e, words[b].e)];
      r.reasons = ['deleted text'];
      out.push(r);
      i = j + 1;
    }
    return out;
  };

  /* Move cut edges to the quietest point nearby so no syllable is clipped. */
  TR.snapToQuiet = function (ranges, feat, win = 0.12) {
    if (!feat || !feat.db) return ranges;
    const fps = feat.fps, db = feat.db, off = feat.offset || 0;
    const best = (t) => {
      const c = Math.round((t - off) * fps), w = Math.round(win * fps);
      let bi = c, bv = Infinity;
      for (let i = Math.max(0, c - w); i <= Math.min(db.length - 1, c + w); i++) {
        const v = db[i] + Math.abs(i - c) * 0.08; /* prefer staying close */
        if (v < bv) { bv = v; bi = i; }
      }
      return bi / fps + off;
    };
    return ranges.map(r => { const c = [best(r[0]), best(r[1])]; Object.assign(c, { reasons: r.reasons, words: r.words, text: r.text }); return c; }).filter(r => r[1] > r[0]);
  };

  /* After cuts, shift the transcript so it matches the new timeline. */
  TR.remap = function (tr, removals) {
    const map = PMT.ranges.remapper(removals);
    const words = [];
    for (const w of tr.words) {
      const s = map((w.s + w.e) / 2);
      if (s === null) continue;
      const d = (w.s + w.e) / 2 - s;
      words.push(Object.assign({}, w, { s: w.s - d, e: w.e - d }));
    }
    return Object.assign({}, tr, { words });
  };

  /* ------------------------------------------------------------ captions */
  TR.applyCase = function (t, mode) {
    if (mode === 'upper') return t.toUpperCase();
    if (mode === 'lower') return t.toLowerCase();
    if (mode === 'title') return t.replace(/\p{L}[\p{L}']*/gu, m => m.charAt(0).toUpperCase() + m.slice(1).toLowerCase());
    return t;
  };
  TR.censor = function (t, list) {
    if (!list || !list.length) return t;
    const set = new Set(list.map(x => x.toLowerCase().trim()).filter(Boolean));
    return t.replace(/[\p{L}']+/gu, m => set.has(m.toLowerCase()) ? m.charAt(0) + '*'.repeat(Math.max(1, m.length - 1)) : m);
  };

  /*
   * Group words into caption cards.
   * o: { mode: 'phrase'|'word'|'sentence', wordsPerCard, maxChars (per line), maxLines, maxDur, minDur, gapBreak,
   *      caseMode, stripPunct, censor: [], linger }
   */
  TR.captions = function (words, o = {}) {
    const maxChars = o.maxChars || 32, maxLines = o.maxLines || 2, maxDur = o.maxDur || 5, minDur = o.minDur || 0.6;
    const gapBreak = o.gapBreak == null ? 0.6 : o.gapBreak;
    const cards = [];
    let cur = [];
    const flush = () => { if (cur.length) cards.push(cur); cur = []; };
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (cur.length) {
        const prev = cur[cur.length - 1];
        const text = cur.map(x => x.w).join(' ') + ' ' + w.w;
        const dur = w.e - cur[0].s;
        let brk = false;
        if (o.mode === 'word') brk = cur.length >= (o.wordsPerCard || 1);
        else if (o.mode === 'sentence') brk = END_PUNCT.test(prev.w) || dur > maxDur * 2 || text.length > maxChars * maxLines * 1.6;
        else brk = text.length > maxChars * maxLines || dur > maxDur || (END_PUNCT.test(prev.w) && cur.length >= 2) || (/[,;:]$/.test(prev.w) && text.length > maxChars * 0.8);
        if (w.s - prev.e > gapBreak) brk = true;
        if (brk) flush();
      }
      cur.push(w);
    }
    flush();
    const out = [];
    for (let k = 0; k < cards.length; k++) {
      const ws = cards[k];
      let text = ws.map(x => x.w).join(' ');
      if (o.stripPunct) text = text.replace(/[.,!?;:…"“”]+/g, '').replace(/\s+/g, ' ').trim();
      text = TR.censor(text, o.censor);
      text = TR.applyCase(text, o.caseMode);
      if (o.mode !== 'word' && maxLines > 1 && text.length > maxChars) text = wrapBalanced(text, maxChars, maxLines);
      const next = cards[k + 1];
      let s = ws[0].s, e = ws[ws.length - 1].e + (o.linger == null ? 0.15 : o.linger);
      if (e - s < minDur) e = s + minDur;
      if (next && e > next[0].s - 0.02) e = Math.max(s + 0.1, next[0].s - 0.02);
      out.push({ s, e, text, words: ws });
    }
    return out;
  };

  function wrapBalanced(text, maxChars, maxLines) {
    const toks = text.split(' ');
    if (maxLines < 2) return text;
    /* best single break near the middle that keeps both lines under the limit */
    let best = -1, bestScore = Infinity;
    for (let i = 1; i < toks.length; i++) {
      const a = toks.slice(0, i).join(' '), b = toks.slice(i).join(' ');
      const over = Math.max(0, a.length - maxChars) + Math.max(0, b.length - maxChars);
      const score = over * 10 + Math.abs(a.length - b.length) - (/[,.;:]$/.test(toks[i - 1]) ? 4 : 0);
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return best > 0 ? toks.slice(0, best).join(' ') + '\n' + toks.slice(best).join(' ') : text;
  }

  const srtTime = (t) => {
    t = Math.max(0, t);
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60), ms = Math.round((t % 1) * 1000) % 1000;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + ',' + String(ms).padStart(3, '0');
  };
  TR.toSRT = (cards, offset = 0) => cards.map((c, i) => (i + 1) + '\n' + srtTime(c.s - offset) + ' --> ' + srtTime(c.e - offset) + '\n' + c.text + '\n').join('\n');
  TR.toVTT = (cards, offset = 0) => 'WEBVTT\n\n' + cards.map(c => srtTime(c.s - offset).replace(',', '.') + ' --> ' + srtTime(c.e - offset).replace(',', '.') + '\n' + c.text + '\n').join('\n');
  TR.toText = (words, { timestamps = false, pause = 0.9 } = {}) => {
    const sents = TR.sentences(words, { pause });
    return sents.map(s => (timestamps ? '[' + U.fmtTime(s.s) + '] ' : '') + s.text).join(timestamps ? '\n' : ' ').replace(/ +/g, ' ');
  };

  /* ---------------------------------------------------------- AI format */
  TR.forAI = function (words, o = {}) {
    const sents = TR.sentences(words, { pause: o.pause || 0.8, maxWords: o.maxWords || 45 });
    const lines = sents.map(s => '[' + s.id + '] ' + U.fmtTime(s.s) + ' ' + s.text);
    return { sentences: sents, text: lines.join('\n') };
  };

  TR.search = function (words, q) {
    const qs = String(q).toLowerCase().split(/\s+/).map(TR.norm).filter(Boolean);
    if (!qs.length) return [];
    const hits = [];
    for (let i = 0; i + qs.length <= words.length; i++) {
      let ok = true;
      for (let k = 0; k < qs.length; k++) if (!TR.norm(words[i + k].w).startsWith(qs[k])) { ok = false; break; }
      if (ok) hits.push({ i0: i, i1: i + qs.length - 1, s: words[i].s, e: words[i + qs.length - 1].e });
    }
    return hits;
  };

  TR.stats = function (tr) {
    const w = tr.words;
    if (!w.length) return { words: 0, minutes: 0, wpm: 0 };
    const dur = w[w.length - 1].e - w[0].s;
    return { words: w.length, minutes: dur / 60, wpm: Math.round(w.length / Math.max(1e-6, dur / 60)) };
  };

  /* Keywords for chapter titles (no AI): frequent content words of a span. */
  const STOP = new Set('the a an and or but if then so to of in on at for with from by as is are was were be been being it its this that these those i you he she we they me him her us them my your our their not no yes do does did done have has had will would can could should just like really very about into over than too also there here what which who whom when where why how all any some more most other such only own same up down out off again once um uh okay right well know think get got going go one two'.split(' '));
  TR.keywords = function (words, n = 3) {
    const freq = new Map();
    for (const w of words) { const t = TR.norm(w.w); if (t.length > 3 && !STOP.has(t)) freq.set(t, (freq.get(t) || 0) + 1); }
    return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(x => x[0]);
  };

  /* Chapters without AI: topic shifts between windows (bag-of-words cosine). */
  TR.chaptersHeuristic = function (words, { minLen = 60, maxChapters = 12 } = {}) {
    if (!words.length) return [];
    const sents = TR.sentences(words, { pause: 0.8 });
    const vec = (ws) => { const m = new Map(); for (const w of ws) { const t = TR.norm(w.w); if (t.length > 3 && !STOP.has(t)) m.set(t, (m.get(t) || 0) + 1); } return m; };
    const cos = (a, b) => { let d = 0, na = 0, nb = 0; for (const [k, v] of a) { na += v * v; if (b.has(k)) d += v * b.get(k); } for (const v of b.values()) nb += v * v; return d / (Math.sqrt(na * nb) || 1); };
    const scores = [];
    for (let i = 2; i < sents.length - 2; i++) {
      const left = vec(words.slice(sents[Math.max(0, i - 6)].i0, sents[i - 1].i1 + 1));
      const right = vec(words.slice(sents[i].i0, sents[Math.min(sents.length - 1, i + 5)].i1 + 1));
      const pauseBonus = Math.min(1, (sents[i].s - sents[i - 1].e) / 2) * 0.15;
      scores.push({ i, score: 1 - cos(left, right) + pauseBonus });
    }
    scores.sort((a, b) => b.score - a.score);
    const chosen = [0];
    for (const c of scores) {
      const t = sents[c.i].s;
      if (chosen.every(k => Math.abs(sents[k].s - t) >= minLen)) chosen.push(c.i);
      if (chosen.length >= maxChapters) break;
    }
    chosen.sort((a, b) => a - b);
    return chosen.map((k, idx) => {
      const until = chosen[idx + 1] !== undefined ? sents[chosen[idx + 1]].i0 : words.length;
      const kw = TR.keywords(words.slice(sents[k].i0, until), 3);
      const title = idx === 0 ? 'Intro' : (kw.length ? kw.map(x => x.charAt(0).toUpperCase() + x.slice(1)).join(', ') : 'Part ' + (idx + 1));
      return { t: idx === 0 ? 0 : sents[k].s, title };
    });
  };
})(window);
