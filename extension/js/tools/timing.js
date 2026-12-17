/* Timing tools: J and L cuts, speeding up slow parts instead of cutting them, editing to a
 * script (best take of every line), and syncing cameras and recorders by their sound. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const T = PMT.tools;
  const R = PMT.ranges;
  const S = PMT.session;
  const TR = PMT.transcript;
  const tx = (s, v) => PMT.tx(s, v);
  const ticks = (s) => Math.round(s * PMT.TICKS);
  const voices = (v, seq) => PMT.resolveTracks(v, seq, 'audio', { noMusic: true });
  const meanDb = (f, a, b) => { const off = f.offset || 0, i0 = Math.max(0, Math.floor((a - off) * f.fps)), i1 = Math.min(f.db.length, Math.ceil((b - off) * f.fps)); let s = 0, n = 0; for (let i = i0; i < i1; i++) { s += Math.pow(10, f.db[i] / 10); n++; } return n ? 10 * Math.log10(s / n + 1e-12) : -100; };

  /* =============================================================== J/L cuts */
  T.register({
    id: 'jlcuts', name: 'J and L cuts', category: 'cut', icon: 'link',
    reviewFirst: true,
    summary: 'Let the sound lead or trail the picture at cuts, like a film edit',
    keywords: ['j cut', 'l cut', 'split edit', 'audio lead', 'audio overlap', 'dialogue edit', 'interview', 'podcast', 'overlap', 'pre-lap'],
    needs: { audio: (p) => p.which === 'speaker', perTrack: (p, seq) => (p.which === 'speaker' ? voices(p.tracks, seq) : null) }, preview: false, pipeline: 'post',
    analyzeLabel: 'Find the cuts',
    analyzeHint: 'Finds the cuts in the picture. At each one the sound of the next shot can start early (J) or the last one can run on (L).',
    params: [
      { id: 'kind', label: 'Make', type: 'seg', def: 'J', options: [{ v: 'J', label: 'J cuts', tip: 'Hear the next shot before you see it' }, { v: 'L', label: 'L cuts', tip: 'Keep hearing the last shot after the cut' }, { v: 'mix', label: 'Both, in turn' }] },
      { id: 'frames', label: 'Overlap', type: 'slider', min: 2, max: 60, step: 1, unit: 'frames', def: 12 },
      { id: 'which', label: 'At', type: 'seg', def: 'all', reanalyze: true, options: [{ v: 'all', label: 'Every cut' }, { v: 'speaker', label: 'Where the speaker changes', tip: 'Needs a microphone per person on its own track' }] },
      { id: 'tracks', label: 'Sound on', type: 'tracks', kind: 'audio', mix: true, mixLabel: 'Every voice track', def: 'mix', reanalyze: true },
      { id: 'vtrack', label: 'Cuts of', type: 'tracks', kind: 'video', multi: false, def: 0, reanalyze: true, advanced: true },
      { id: 'info', type: 'info', text: 'Each change needs spare media past the clip ends (handles). Cuts without it are left as they are.' }
    ],
    async analyze(run, task) {
      task.onStage(tx('Finding the cuts…'));
      const cuts = await PMT.cutPoints('video', [run.p.vtrack || 0]);
      let changes = null;
      if (run.p.which === 'speaker' && run.feats) {
        const mics = Object.keys(run.feats).map(Number);
        if (mics.length < 2) throw new Error(tx('Speaker changes need two or more voice tracks. Choose them in "Sound on".'));
        const loudest = (a, b) => { let best = -1, bv = -Infinity; for (const m of mics) { const v = meanDb(run.feats[m], a, b); if (v > bv) { bv = v; best = m; } } return best; };
        changes = cuts.map(t => { const before = loudest(t - 1.5, t), after = loudest(t, t + 1.5); return { t, from: before, to: after, change: before !== after }; });
      }
      return { cuts, changes };
    },
    plan(run) {
      const p = run.p, d = run.data;
      let list = d.changes ? d.changes.filter(x => x.change) : d.cuts.map(t => ({ t }));
      list = list.map((x, i) => Object.assign({}, x, { kind: p.kind === 'mix' ? (i % 2 ? 'L' : 'J') : p.kind, key: 'c' + Math.round(x.t * 10) }));
      const used = list.filter(x => !run.excluded.has(x.key));
      const fs = S.frameSec();
      return {
        items: used,
        finds: list.map(x => ({ s: x.t, title: x.kind === 'J' ? tx('J cut: next sound starts {d} early', { d: U.fmtDuration(p.frames * fs) }) : tx('L cut: sound runs on {d}', { d: U.fmtDuration(p.frames * fs) }), meta: x.from != null ? 'A' + (x.from + 1) + ' → A' + (x.to + 1) : '', key: x.key, off: run.excluded.has(x.key) })),
        stats: [{ k: 'Cuts', v: U.fmtNum(used.length), accent: true }, { k: 'Overlap', v: p.frames + ' f' }],
        primary: tx('Make {n} split edits', { n: used.length }), canApply: used.length > 0,
        emptyText: d.changes ? 'The speaker does not change at any cut.' : 'No cuts in the picture. Cut the sequence first.'
      };
    },
    async apply(run, plan, task) {
      const seq = S.seq(), d = Math.round(run.p.frames * S.frameSec() * PMT.TICKS);
      const tracks = voices(run.p.tracks, seq);
      if (!tracks.length) throw new Error(tx('No voice track with clips.'));
      task.onStage(tx('Moving the sound edits…'));
      const r = await PMT.host.call('jlCuts', { items: plan.items.map(x => ({ t: ticks(x.t), d, kind: x.kind })), tracks }, { timeout: 10 * 60 * 1000 });
      PMT.history.add({ tool: 'J and L cuts', kind: 'edit', sourceId: seq.id, sourceName: seq.name, count: r.done, removedSec: 0 });
      PMT.emit('toast', { kind: r.failed ? 'warn' : 'good', text: tx('{n} split edits made.', { n: r.done }) + (r.failed ? ' ' + tx('{f} were left as they were (no spare media past the clip end).', { f: r.failed }) : '') });
    },
    post: async (run, task) => { const plan = T.plan(run); if (plan && plan.canApply) await T.byId.jlcuts.apply(run, plan, task); }
  });

  /* =============================================================== speed up */
  T.register({
    id: 'speedup', name: 'Speed up slow parts', category: 'cut', icon: 'speed',
    summary: 'Fast-forward quiet, slow parts instead of cutting them out (great for gameplay)',
    keywords: ['speed up', 'fast forward', 'timelapse', 'speed ramp', 'gaming', 'gameplay', 'boring parts', 'dull', 'skip', 'faster', 'speed', 'montage'],
    needs: { audio: true }, previewHeight: 96, pipeline: 'post',
    analyzeLabel: 'Find slow parts',
    analyzeHint: 'Finds the quiet stretches (no talking, little happening) and plays them faster, so the viewer still sees what happened.',
    params: [
      { id: 'speed', label: 'Speed', type: 'slider', min: 1.5, max: 8, step: 0.5, unit: '×', def: 4 },
      { id: 'minLen', label: 'Parts at least', type: 'slider', min: 2, max: 60, step: 0.5, unit: 's', def: 5 },
      { id: 'sensitivity', label: 'Counts as quiet', type: 'slider', min: 0, max: 100, step: 1, def: 50, help: 'Higher finds more quiet parts.' },
      { id: 'keep', label: 'Normal speed around talking', type: 'slider', min: 0, max: 2, step: 0.05, unit: 's', def: 0.4 },
      { id: 'audio', label: 'Sound in fast parts', type: 'seg', def: 'remove', options: [{ v: 'remove', label: 'Silent' }, { v: 'speed', label: 'Sped up' }] },
      { id: 'keepMusic', label: 'Leave the music track as it is', type: 'toggle', def: true },
      { id: 'tracks', label: 'Listen to', type: 'tracks', kind: 'audio', mix: true, def: 'mix', reanalyze: true, advanced: true }
    ],
    plan(run) {
      const p = run.p, f = run.feat, off = f.offset || 0;
      const thr = PMT.dsp.autoThreshold(f.db, p.sensitivity).threshold;
      const range = S.rangeSec(run.seq);
      const quiet = PMT.dsp.findSilences(f.db, { threshold: thr, minSilence: p.minLen, minSound: 0.4, smooth: 0.1, fps: f.fps })
        .map(r => [r[0] + off + p.keep, r[1] + off - p.keep]).filter(r => r[1] - r[0] >= p.minLen && r[0] >= range[0] && r[1] <= range[1]);
      quiet.forEach(r => { r.key = T.key(r); });
      const used = quiet.filter(r => !run.excluded.has(r.key));
      const saved = used.reduce((s, r) => s + (r[1] - r[0]) * (1 - 1 / p.speed), 0);
      return {
        ranges: used, threshold: thr,
        regions: quiet.map(r => ({ s: r[0], e: r[1], kind: 'span', color: 'var(--info)', key: r.key, off: run.excluded.has(r.key), reason: tx('{x}× faster', { x: p.speed }) })),
        legend: [{ label: tx('Faster'), color: 'var(--info)' }], previewInfo: tx('Click a blue part to keep it at normal speed.'),
        stats: [{ k: 'Parts', v: U.fmtNum(used.length), accent: true }, { k: 'Saved', v: U.fmtDuration(saved) }, { k: 'New length', v: U.fmtDuration(range[1] - range[0] - saved) }],
        primary: tx('Speed up {n} parts', { n: used.length }), canApply: used.length > 0
      };
    },
    async apply(run, plan, task) {
      const p = run.p, src = S.seq(), tr0 = S.getTranscript(src);
      const res = await PMT.cutter.razorAt(plan.ranges.flatMap(r => [r[0], r[1]]), { task, label: 'Speed up', name: S.copyName(src.name), copy: run.inCopy ? false : undefined });
      if (!res) return;
      const seq = S.seq(), ft = seq.frameTicks;
      const tr = S.editTracks(seq);
      if (p.keepMusic && tr.audio.length > 1) { const m = PMT.audioHelp.guessMusic(seq); tr.audio = tr.audio.filter(i => i !== m); }
      const snap = (t) => Math.round(t * PMT.TICKS / ft) * ft;
      task.onStage(tx('Changing the speed of {n} parts…', { n: plan.ranges.length }));
      const r = await PMT.host.call('speedRanges', { ranges: plan.ranges.map(x => [snap(x[0]), snap(x[1])]), speed: p.speed, video: tr.video, audio: tr.audio, audioMode: p.audio, keepPitch: false }, { timeout: 30 * 60 * 1000 });
      T.forget();
      await S.refresh();
      /* the words move with the picture: sped-up parts shrink, everything after moves earlier */
      if (tr0) {
        const rs = plan.ranges.map(x => [snap(x[0]) / PMT.TICKS, snap(x[1]) / PMT.TICKS]).sort((a, b) => a[0] - b[0]);
        const map = (t) => { let shift = 0; for (const r of rs) { if (t <= r[0]) break; if (t < r[1]) return t - shift - (t - r[0]) * (1 - 1 / p.speed); shift += (r[1] - r[0]) * (1 - 1 / p.speed); } return t - shift; };
        S.setTranscript(S.seq(), Object.assign({}, tr0, { words: tr0.words.map(w => Object.assign({}, w, { s: map(w.s), e: map(w.e) })) }));
      }
      PMT.history.add({ tool: 'Speed up', kind: 'speed', sourceId: src.id, sourceName: src.name, resultId: seq.id, resultName: seq.name, count: plan.ranges.length, removedSec: r.saved / PMT.TICKS });
      PMT.emit('toast', {
        kind: r.failed ? 'warn' : 'good', text: tx('{n} parts play {x}× faster, {d} shorter. Now editing "{name}".', { n: plan.ranges.length, x: p.speed, d: U.fmtDuration(r.saved / PMT.TICKS), name: seq.name }) + (r.failed ? ' ' + tx('{f} clips kept their speed.', { f: r.failed }) : ''),
        action: src.id !== seq.id ? { label: 'Back to original', onClick: () => PMT.cutter.backToOriginal({ sourceId: src.id }) } : null
      });
    },
    post: async (run, task) => { const plan = T.plan(run); if (plan && plan.canApply) await T.byId.speedup.apply(run, plan, task); }
  });

  /* ========================================================= edit to script */
  const tokens = (s) => String(s).split(/\s+/).map(TR.norm).filter(Boolean);
  function bag(list) { const m = new Map(); for (const w of list) m.set(w, (m.get(w) || 0) + 1); return m; }
  function f1(a, b, na, nb) { let inter = 0; for (const [w, c] of a) { const d = b.get(w); if (d) inter += Math.min(c, d); } if (!inter) return 0; const p = inter / nb, r = inter / na; return 2 * p * r / (p + r); }
  function splitScript(text) {
    return String(text || '').replace(/\r/g, '').split(/\n+|(?<=[.!?…])\s+(?=[^\s])/).map(s => s.trim()).filter(s => tokens(s).length >= 2);
  }
  /* Every place a script line was said: spans of 1-3 transcript sentences scoring at least `min`. */
  function findTakes(lines, words, min) {
    const sents = TR.sentences(words, { pause: 0.6, maxWords: 45 });
    const spans = [];
    for (let i = 0; i < sents.length; i++) {
      for (let k = 0; k < 3 && i + k < sents.length; k++) {
        const a = sents[i], b = sents[i + k];
        if (k && b.s - sents[i + k - 1].e > 2.5) break;
        const toks = words.slice(a.i0, b.i1 + 1).map(w => TR.norm(w.w)).filter(Boolean);
        spans.push({ s: a.s, e: b.e, n: toks.length, bag: bag(toks) });
      }
    }
    return lines.map((line) => {
      const lt = tokens(line), lb = bag(lt);
      const hits = [];
      for (const sp of spans) {
        if (sp.n < lt.length * 0.5 || sp.n > lt.length * 2.2 + 2) continue;
        const sc = f1(lb, sp.bag, lt.length, sp.n);
        if (sc >= min) hits.push({ s: sp.s, e: sp.e, score: sc });
      }
      /* one take per place: keep the best of overlapping spans */
      hits.sort((x, y) => y.score - x.score);
      const takes = [];
      for (const hh of hits) if (!takes.some(t => hh.s < t.e && hh.e > t.s)) takes.push(hh);
      takes.sort((x, y) => x.s - y.s);
      return { line, takes };
    });
  }

  T.register({
    id: 'script', name: 'Edit to script', category: 'cut', icon: 'script',
    summary: 'Paste your script and keep the best take of every line',
    keywords: ['script', 'edit to script', 'paper edit', 'text based editing', 'best take', 'teleprompter', 'lines', 'retakes', 'read', 'voice over'],
    needs: { transcript: true }, preview: true, previewHeight: 90,
    analyzeLabel: 'Match the script',
    analyzeHint: 'Finds where each line of your script was said, keeps one take of every line and cuts the rest.',
    params: [
      { id: 'script', label: 'Script', type: 'textarea', def: '', placeholder: 'Paste the script here. Each sentence or line is matched to what was said.' },
      { id: 'keep', label: 'For each line keep', type: 'seg', def: 'last', options: [{ v: 'last', label: 'The last take' }, { v: 'best', label: 'The closest take' }, { v: 'first', label: 'The first take' }] },
      { id: 'match', label: 'A take must match at least', type: 'slider', min: 30, max: 95, step: 1, unit: '%', def: 60 },
      { id: 'pad', label: 'Room around each line', type: 'slider', min: 0, max: 1, step: 0.05, unit: 's', def: 0.15 },
      { id: 'offScript', label: 'Keep what is not in the script', type: 'toggle', def: false, help: 'Only the extra takes of script lines are cut.' },
      T.ACTION_PARAM
    ],
    analyze() { return {}; },
    plan(run) {
      const p = run.p;
      const lines = splitScript(p.script);
      if (!lines.length) return { canApply: false, finds: [], emptyText: 'Paste the script to start.', primary: tx('Paste the script first'), removals: [] };
      const range = S.rangeSec(run.seq);
      const words = run.tr.words.filter(w => w.s >= range[0] && w.e <= range[1]);
      if (!run._cache || run._cache.key !== p.script + '|' + p.match) run._cache = { key: p.script + '|' + p.match, res: findTakes(lines, words, p.match / 100) };
      const res = run._cache.res;
      const keep = [], drop = [], finds = [];
      let last = -Infinity, outOfOrder = 0, missing = 0;
      res.forEach((r, i) => {
        const key = 'l' + i;
        if (!r.takes.length) { missing++; finds.push({ title: r.line, meta: tx('not found'), kind: '—', key, off: true, noSeek: true }); return; }
        const pick = p.keep === 'first' ? r.takes[0] : (p.keep === 'best' ? r.takes.reduce((a, b) => (b.score >= a.score ? b : a)) : r.takes[r.takes.length - 1]);
        const off = run.excluded.has(key);
        if (!off) keep.push([pick.s - p.pad, pick.e + p.pad]);
        r.takes.forEach(t => { if (t !== pick || off) drop.push([t.s, t.e]); });
        const late = pick.s < last; if (late) outOfOrder++;
        last = Math.max(last, pick.s);
        finds.push({ s: pick.s, e: pick.e, title: r.line, kind: Math.round(pick.score * 100) + ' %', meta: tx('take {i} of {n}', { i: r.takes.indexOf(pick) + 1, n: r.takes.length }) + (late ? ' · ' + tx('said earlier than the line before') : ''), key, off });
      });
      const kept = R.normalize(keep);
      let removals;
      if (p.offScript) removals = R.normalize(drop).map(x => [Math.max(range[0], x[0]), Math.min(range[1], x[1])]).filter(x => !kept.some(k => x[0] < k[1] && x[1] > k[0]) && x[1] > x[0]);
      else {
        removals = [];
        let cur = range[0];
        for (const k of kept) { if (k[0] > cur + 0.05) removals.push([cur, Math.max(cur, k[0])]); cur = Math.max(cur, k[1]); }
        if (range[1] > cur + 0.05) removals.push([cur, range[1]]);
      }
      removals.forEach(r => { r.reasons = [tx('not in the script')]; });
      const summary = [missing ? tx('{n} lines were not found.', { n: missing }) : '', outOfOrder ? tx('{n} lines were said out of order and play where they were said.', { n: outOfOrder }) : ''].filter(Boolean).join(' ');
      return { removals, finds, summary: U.escapeHtml(summary), emptyText: 'No script lines.' };
    }
  });

  /* ========================================================== sync by sound */
  T.register({
    id: 'sync', name: 'Sync by sound', category: 'cut', icon: 'sync',
    reviewFirst: true,
    summary: 'Line up cameras and recorders by matching their sound, like PluralEyes',
    keywords: ['sync', 'synchronize', 'synchronise', 'pluraleyes', 'waveform', 'align audio', 'multicam', 'external audio', 'recorder', 'dual system', 'clap'],
    needs: { audio: true, perTrack: (p) => [p.ref].concat((Array.isArray(p.others) ? p.others : [p.others]).filter(i => typeof i === 'number' && i !== p.ref)) }, preview: false,
    analyzeLabel: 'Match the sound',
    analyzeHint: 'Listens to the main track and each other track, finds where their sound matches and moves the clips (and their video) into place.',
    params: [
      { id: 'ref', label: 'Main sound', type: 'tracks', kind: 'audio', multi: false, def: 0, reanalyze: true, help: 'This track stays where it is.' },
      { id: 'others', label: 'Line these up with it', type: 'tracks', kind: 'audio', def: [1], reanalyze: true },
      { id: 'mode', label: 'Move', type: 'seg', def: 'clips', reanalyze: true, options: [{ v: 'clips', label: 'Each clip' }, { v: 'track', label: 'The whole track' }] },
      { id: 'video', label: 'Move the video with its sound', type: 'toggle', def: true },
      { id: 'maxShift', label: 'Search up to', type: 'slider', min: 1, max: 600, step: 1, unit: 's', def: 60, reanalyze: true },
      { id: 'minConf', label: 'Only move when sure at least', type: 'slider', min: 0, max: 100, step: 5, unit: '%', def: 40, advanced: true }
    ],
    async analyze(run, task) {
      const p = run.p, ref = run.feats[p.ref];
      const others = Object.keys(run.feats).map(Number).filter(i => i !== p.ref);
      if (!others.length) throw new Error(tx('Choose at least one track to line up.'));
      const fps = ref.fps, off = ref.offset || 0, W = p.maxShift;
      const results = [];
      for (const o of others) {
        task.token.check();
        task.onStage(tx('Matching A{n} to A{r}…', { n: o + 1, r: p.ref + 1 }));
        const clips = await PMT.host.call('clips', { kind: 'audio', index: o });
        const units = p.mode === 'track' ? [{ s: clips.length ? clips[0].start / PMT.TICKS : 0, e: clips.length ? clips[clips.length - 1].end / PMT.TICKS : 0, clips }] : clips.map(c => ({ s: c.start / PMT.TICKS, e: c.end / PMT.TICKS, clips: [c] }));
        for (const u of units) {
          if (u.e - u.s < 2) continue;
          let lag, conf;
          if (PMT.host.demo) { const k = results.length; lag = [1.23, -0.48, 2.07, -3.4][k % 4]; conf = [0.92, 0.81, 0.67, 0.35][k % 4]; }
          else {
            const a0 = Math.max(0, Math.floor((u.s - W - off) * fps)), a1 = Math.min(ref.db.length, Math.ceil((u.e + W - off) * fps));
            const b0 = Math.max(0, Math.floor((u.s - off) * fps)), b1 = Math.min(run.feats[o].db.length, Math.ceil((u.e - off) * fps));
            const r = await PMT.analysis.dsp('align', ref.db.slice(a0, a1), run.feats[o].db.slice(b0, b1), { maxLag: (a1 - a0) });
            lag = (a0 + r.lag) / fps - b0 / fps;
            conf = r.confidence;
          }
          results.push({ track: o, s: u.s, e: u.e, clips: u.clips, lag, conf });
        }
      }
      let videoClips = [];
      if (p.video) for (const t of (run.seq.video || [])) videoClips.push({ index: t.index, clips: await PMT.host.call('clips', { kind: 'video', index: t.index }) });
      return { results, videoClips };
    },
    plan(run) {
      const p = run.p, d = run.data, fs = S.frameSec();
      const finds = d.results.map((r, i) => {
        const key = 's' + i, sure = r.conf * 100 >= p.minConf, still = Math.abs(r.lag) < fs / 2;
        return { s: r.s, e: r.e, key, off: !sure || still || run.excluded.has(key), title: 'A' + (r.track + 1) + (r.clips.length === 1 ? ' · ' + r.clips[0].name : ''), kind: Math.round(r.conf * 100) + ' %', meta: still ? tx('already in sync') : tx('move {d} {dir}', { d: U.fmtDuration(Math.abs(r.lag)), dir: r.lag > 0 ? tx('later') : tx('earlier') }) + (sure ? '' : ' · ' + tx('not sure')) };
      });
      const used = d.results.filter((r, i) => !finds[i].off);
      return {
        used, finds,
        stats: [{ k: 'To move', v: used.length + ' / ' + d.results.length, accent: true }, { k: 'Largest move', v: used.length ? U.fmtDuration(Math.max(...used.map(r => Math.abs(r.lag)))) : '–' }],
        primary: tx('Move {n} clips into sync', { n: used.reduce((s, r) => s + r.clips.length, 0) }), canApply: used.length > 0,
        emptyText: 'Nothing to line up.'
      };
    },
    async apply(run, plan, task) {
      const p = run.p, d = run.data, eps = S.frameSec() * PMT.TICKS / 2, ft = S.seq().frameTicks;
      const moves = [];
      for (const r of plan.used) {
        const delta = Math.round(r.lag * PMT.TICKS / ft) * ft;
        if (!delta) continue;
        for (const c of r.clips) {
          moves.push({ kind: 'audio', index: r.track, start: c.start, delta });
          if (p.video) for (const v of d.videoClips) for (const vc of v.clips) if (Math.abs(vc.start - c.start) <= eps && Math.abs(vc.end - c.end) <= eps * 4) moves.push({ kind: 'video', index: v.index, start: vc.start, delta });
        }
      }
      task.onStage(tx('Moving {n} clips…', { n: moves.length }));
      const res = await PMT.host.call('moveClips', { moves }, { timeout: 10 * 60 * 1000 });
      T.forget();
      const seq = S.seq();
      PMT.history.add({ tool: 'Sync by sound', kind: 'edit', sourceId: seq.id, sourceName: seq.name, count: res.done, removedSec: 0 });
      PMT.emit('toast', { kind: res.failed ? 'warn' : 'good', text: tx('{n} clips moved into sync.', { n: res.done }) + (res.failed ? ' ' + tx('{f} could not be moved (locked track or another clip in the way).', { f: res.failed }) : '') + ' ' + tx('Make a multicam with Cut > Multicam next.') });
    }
  });
})(window);
