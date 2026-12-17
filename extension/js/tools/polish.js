/* Finishing tools: crossfades at cuts, bleeping or muting swear words, voice clean-up with
 * Premiere's own audio effects, fitting a song to the video length on its bars, and smoothing
 * every keyframe. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const T = PMT.tools;
  const S = PMT.session;
  const TR = PMT.transcript;
  const tx = (s, v) => PMT.tx(s, v);
  const ticks = (s) => Math.round(s * PMT.TICKS);

  const AUDIO_XF = ['Constant Power', 'Konstante Leistung', 'Puissance constante', 'Potencia constante', 'Potenza costante', 'Potência constante'];
  const VIDEO_XF = ['Cross Dissolve', 'Weiche Blende', 'Fondu enchaîné', 'Disolvencia cruzada', 'Dissolvenza incrociata', 'Dissolvência cruzada'];
  PMT.transitionNames = { audio: AUDIO_XF, video: VIDEO_XF, white: ['Dip to White', 'Abblende auf Weiß', 'Fondu en blanc', 'Fundido a blanco', 'Dissolvenza al bianco'] };

  /* Track list from a tracks parameter: 'mix' means every unlocked track with clips (music left out when asked). */
  function resolveTracks(v, seq, kind = 'audio', { noMusic = false } = {}) {
    if (v !== 'mix' && v != null) return (Array.isArray(v) ? v : [v]).filter(i => typeof i === 'number' && i >= 0);
    const list = ((seq && seq[kind]) || []).filter(t => !t.locked && t.clips > 0).map(t => t.index);
    if (noMusic && kind === 'audio' && list.length > 1) { const m = PMT.audioHelp.guessMusic(seq); return list.filter(i => i !== m); }
    return list;
  }
  PMT.resolveTracks = resolveTracks;

  /* Times (s) where one clip ends and the next begins, on the given tracks. */
  async function cutPoints(kind, tracks) {
    const eps = (S.frameSec() / 2) * PMT.TICKS, seen = new Map();
    for (const t of tracks) {
      const clips = await PMT.host.call('clips', { kind, index: t });
      for (let i = 1; i < clips.length; i++) if (Math.abs(clips[i].start - clips[i - 1].end) <= eps) seen.set(Math.round(clips[i].start / eps), clips[i].start / PMT.TICKS);
    }
    return [...seen.values()].sort((a, b) => a - b);
  }
  PMT.cutPoints = cutPoints;

  /* Transitions at cut points, or short volume fades when Premiere has no transition for scripts. */
  async function crossfade(kind, tracks, times, seconds, task) {
    const fps = 1 / S.frameSec();
    const frames = Math.max(1, Math.round(seconds * fps));
    try {
      const r = await PMT.host.call('addTransitions', { kind, tracks, times: times.map(ticks), names: kind === 'audio' ? AUDIO_XF : VIDEO_XF, frames, align: 0.5 }, { timeout: 10 * 60 * 1000 });
      if (r.done || kind === 'video') return { method: 'transition', done: r.done, failed: r.failed };
    } catch (e) {
      if (kind === 'video') throw e;
      PMT.log('audio transitions failed, using fades', e.message);
    }
    if (task) task.onStage(tx('Adding short fades…'));
    const r = await PMT.host.call('edgeFades', { tracks, d: ticks(Math.min(0.08, seconds / 2)), onlyCuts: true });
    return { method: 'fades', done: r.done, failed: 0, keyframed: r.keyframed };
  }
  PMT.crossfade = crossfade;

  /* ============================================================= crossfades */
  T.register({
    id: 'crossfades', name: 'Crossfades', category: 'audio', icon: 'fade',
    reviewFirst: true,
    summary: 'Short fades at every cut so the sound never clicks or jumps',
    keywords: ['crossfade', 'audio transition', 'constant power', 'click', 'pop', 'fade', 'smooth cuts', 'dissolve', 'cross dissolve', 'transition'],
    needs: {}, preview: false, pipeline: 'post',
    analyzeLabel: 'Find the cuts',
    analyzeHint: 'Finds every place where one clip meets the next, then smooths the sound there (and the picture if you like).',
    params: [
      { id: 'tracks', label: 'Sound on', type: 'tracks', kind: 'audio', mix: true, mixLabel: 'Every track with clips', def: 'mix', reanalyze: true },
      { id: 'length', label: 'Sound fade', type: 'slider', min: 0.02, max: 1, step: 0.01, unit: 's', def: 0.1 },
      { id: 'video', label: 'Also dissolve the picture', type: 'toggle', def: false },
      { id: 'vlength', label: 'Picture dissolve', type: 'slider', min: 2, max: 60, step: 1, unit: 'frames', def: 8, when: p => p.video },
      { id: 'vtrack', label: 'Picture on', type: 'tracks', kind: 'video', multi: false, def: 0, when: p => p.video }
    ],
    async analyze(run, task) {
      task.onStage(tx('Finding the cuts…'));
      const tracks = resolveTracks(run.p.tracks, run.seq);
      return { tracks, times: await cutPoints('audio', tracks), vtimes: await cutPoints('video', [run.p.vtrack || 0]) };
    },
    plan(run) {
      const d = run.data, p = run.p;
      const n = d.times.length, nv = p.video ? d.vtimes.length : 0;
      return {
        stats: [{ k: 'Sound cuts', v: U.fmtNum(n), accent: true }, { k: 'Tracks', v: d.tracks.map(i => 'A' + (i + 1)).join(' ') || '–' }].concat(p.video ? [{ k: 'Picture cuts', v: U.fmtNum(nv) }] : []),
        primary: tx('Smooth {n} cuts', { n: n + nv }), canApply: n + nv > 0,
        summary: n + nv ? '' : U.escapeHtml(tx('No cuts where two clips meet. Cut the sequence first.'))
      };
    },
    async apply(run, plan, task) {
      const p = run.p, d = run.data;
      const parts = [];
      if (d.times.length) {
        task.onStage(tx('Crossfading the sound…'));
        const r = await crossfade('audio', d.tracks, d.times, p.length, task);
        parts.push(r.method === 'fades' ? tx('{n} clips got short fades', { n: r.done }) : tx('{n} sound crossfades', { n: r.done }));
      }
      if (p.video && d.vtimes.length) {
        task.onStage(tx('Dissolving the picture…'));
        const r = await crossfade('video', [p.vtrack || 0], d.vtimes, p.vlength * S.frameSec(), task);
        parts.push(tx('{n} dissolves', { n: r.done }) + (r.failed ? ' (' + tx('{f} need more media at the clip ends', { f: r.failed }) + ')' : ''));
      }
      const seq = S.seq();
      PMT.history.add({ tool: 'Crossfades', kind: 'audio', sourceId: seq.id, sourceName: seq.name, count: d.times.length, removedSec: 0 });
      PMT.emit('toast', { kind: 'good', text: tx('Done: {p}.', { p: parts.join(', ') }) });
    },
    post: async (run, task) => { const plan = T.plan(run); if (plan && plan.canApply) await T.byId.crossfades.apply(run, plan, task); }
  });

  /* ================================================================== bleep */
  const SWEARS = ['fuck*', 'motherfuck*', 'shit*', 'bullshit', 'bitch*', 'asshole*', 'bastard*', 'dickhead*', 'cunt*', 'cocksucker*', 'twat*', 'wanker*', 'goddamn*', 'piss*', 'slut*', 'whore*', 'prick', 'damn', 'crap'];
  const matcher = (list) => {
    const exact = new Set(), pre = [];
    for (const raw of list || []) { const w = TR.norm(String(raw).replace(/\*+$/, '')); if (!w) continue; if (/\*$/.test(raw)) pre.push(w); else exact.add(w); }
    return (word) => { const n = TR.norm(word); return !!n && (exact.has(n) || pre.some(x => n.startsWith(x))); };
  };
  const mask = (w) => { const s = String(w).replace(/[^\w']/g, ''); return s.length <= 1 ? s : s[0] + '*'.repeat(s.length - 1); };

  T.register({
    id: 'bleep', name: 'Bleep swear words', category: 'audio', icon: 'bleep',
    reviewFirst: true,
    summary: 'Bleep or mute swearing, found in the transcript',
    keywords: ['bleep', 'censor', 'swear', 'swearing', 'profanity', 'curse', 'mute words', 'family friendly', 'beep', 'explicit', 'clean version'],
    needs: { transcript: true }, preview: false, pipeline: 'post',
    analyzeLabel: 'Find the words',
    analyzeHint: 'Reads the transcript and finds every word on your list. Add or remove words below.',
    params: [
      { id: 'words', label: 'Words (end with * for every form)', type: 'words', def: SWEARS },
      { id: 'method', label: 'Do', type: 'seg', def: 'bleep', options: [{ v: 'bleep', label: 'Bleep' }, { v: 'mute', label: 'Mute' }, { v: 'markers', label: 'Markers' }] },
      { id: 'tracks', label: 'Voices on', type: 'tracks', kind: 'audio', mix: true, mixLabel: 'Every voice track', def: 'mix', when: p => p.method !== 'markers' },
      { id: 'freq', label: 'Bleep pitch', type: 'slider', min: 400, max: 2000, step: 50, unit: 'Hz', def: 1000, when: p => p.method === 'bleep' },
      { id: 'level', label: 'Bleep level', type: 'slider', min: -30, max: -3, step: 1, unit: 'dB', def: -14, when: p => p.method === 'bleep', advanced: true },
      { id: 'track', label: 'Bleeps on', type: 'tracks', kind: 'audio', multi: false, autoOption: true, autoLabel: 'First empty track', def: 'auto', when: p => p.method === 'bleep', advanced: true },
      { id: 'pad', label: 'Extra around each word', type: 'slider', min: 0, max: 200, step: 5, unit: 'ms', def: 40, advanced: true }
    ],
    analyze() { return {}; },
    plan(run) {
      const p = run.p, isSwear = matcher(p.words);
      const range = S.rangeSec(run.seq);
      const hits = run.tr.words.filter(w => w.s >= range[0] && w.e <= range[1] && isSwear(w.w));
      const finds = hits.map((w, i) => ({ s: w.s, e: w.e, title: mask(w.w), key: 'w' + Math.round(w.s * 100), off: run.excluded.has('w' + Math.round(w.s * 100)) }));
      const used = hits.filter(w => !run.excluded.has('w' + Math.round(w.s * 100)));
      const verb = { bleep: 'Bleep {n} words', mute: 'Mute {n} words', markers: 'Mark {n} words' }[p.method];
      return { hits: used, finds, stats: [{ k: 'Words found', v: U.fmtNum(used.length), accent: true }], primary: tx(verb, { n: used.length }), canApply: used.length > 0, emptyText: 'No words from the list are said.' };
    },
    secondary(run) {
      return [{ label: 'Hide them in captions too', icon: 'captions', onClick: () => { T.setParam(T.byId.captions, 'censor', run.p.words.map(w => String(w).replace(/\*+$/, ''))); PMT.emit('toast', { kind: 'good', text: tx('Captions will show these words as s***.') }); } }];
    },
    async apply(run, plan, task) {
      const p = run.p, seq = S.seq(), pad = p.pad / 1000;
      const ranges = PMT.ranges.normalize(plan.hits.map(w => [Math.max(0, w.s - pad), w.e + pad]), 0.05);
      if (p.method === 'markers') {
        const n = await PMT.cutter.markers(plan.hits.map(w => ({ t: w.s, dur: w.e - w.s, name: mask(w.w), color: 1 })), { group: 'bleep', replace: true });
        PMT.emit('toast', { kind: 'good', text: tx('{n} markers added.', { n }) });
        return;
      }
      const voices = resolveTracks(p.tracks, seq, 'audio', { noMusic: true });
      if (!voices.length) throw new Error(tx('No voice track with clips. Choose the tracks to mute.'));
      for (const t of voices) {
        task.onStage(tx('Muting on A{n}…', { n: t + 1 }));
        await PMT.host.call('muteRanges', { track: t, ranges: ranges.map(r => [ticks(r[0]), ticks(r[1])]), fade: ticks(0.008) });
      }
      if (p.method === 'bleep') {
        task.onStage(tx('Placing the bleeps…'));
        const wav = await PMT.media.toneWav({ freq: p.freq, seconds: 10, db: p.level });
        const imp = await PMT.host.call('importFiles', { paths: [wav], bin: 'PMT Sounds' });
        if (!imp.length || !imp[0].nodeId) throw new Error(tx("Premiere couldn't import the bleep sound."));
        let track = p.track;
        if (track === 'auto') { const empty = (seq.audio || []).find(t => t.clips === 0 && !t.locked); track = empty ? empty.index : -1; }
        if (track < 0 || track >= (seq.audio || []).length) throw new Error(tx('There is no empty audio track for the bleeps. Add one in Premiere (Sequence > Add Tracks) or choose a track.'));
        const items = ranges.map(r => ({ nodeId: imp[0].nodeId, t: ticks(r[0]), inT: 0, outT: ticks(Math.min(10, r[1] - r[0])), track, kind: 'audio' }));
        await PMT.host.call('placeClips', { items });
      }
      PMT.history.add({ tool: 'Bleep', kind: 'audio', sourceId: seq.id, sourceName: seq.name, count: ranges.length, removedSec: 0 });
      PMT.emit('toast', { kind: 'good', text: p.method === 'bleep' ? tx('{n} words bleeped.', { n: ranges.length }) : tx('{n} words muted.', { n: ranges.length }) });
    },
    post: async (run, task) => { const plan = T.plan(run); if (plan && plan.canApply) await T.byId.bleep.apply(run, plan, task); }
  });

  /* ========================================================= voice clean-up */
  const FX = {
    noise: { label: 'Remove background noise', names: ['DeNoise', 'Adaptive Noise Reduction', 'Rauschentfernung'] },
    hum: { label: 'Remove hum', names: ['DeHummer', 'Brummentfernung'] },
    clicks: { label: 'Remove clicks', names: ['Automatic Click Remover', 'Automatische Klickentfernung'] },
    rumble: { label: 'Cut low rumble', names: ['Highpass', 'Hochpass', 'Passe-haut', 'Paso alto', 'Passa alto'] },
    harsh: { label: 'Soften harsh S sounds', names: ['DeEsser'] },
    even: { label: 'Even out the level', names: ['Single-band Compressor', 'Dynamics', 'Tube-modeled Compressor', 'Einband-Kompressor'] },
    presence: { label: 'Add presence', names: ['Vocal Enhancer', 'Stimmoptimierung'] },
    peaks: { label: 'Stop peaks', names: ['Hard Limiter', 'Harter Limiter', 'Limiteur dur', 'Limitador duro'] }
  };
  const FX_ORDER = ['hum', 'rumble', 'clicks', 'noise', 'harsh', 'even', 'presence', 'peaks'];
  T.register({
    id: 'voice', name: 'Voice clean-up', category: 'audio', icon: 'voice',
    summary: 'Noise reduction, de-essing, compression and a limiter on the dialogue',
    primaryLabel: () => 'Add the effects',
    keywords: ['denoise', 'noise reduction', 'clean audio', 'enhance speech', 'deesser', 'compressor', 'limiter', 'hum', 'eq', 'dialogue', 'voice', 'podcast sound'],
    needs: {}, preview: false, pipeline: 'post',
    params: [
      { id: 'tracks', label: 'Voices on', type: 'tracks', kind: 'audio', mix: true, mixLabel: 'Every voice track', def: 'mix' },
      { id: 'noise', label: FX.noise.label, type: 'toggle', def: true },
      { id: 'harsh', label: FX.harsh.label, type: 'toggle', def: true },
      { id: 'even', label: FX.even.label, type: 'toggle', def: true },
      { id: 'peaks', label: FX.peaks.label, type: 'toggle', def: true },
      { id: 'hum', label: FX.hum.label, type: 'toggle', def: false, advanced: true },
      { id: 'rumble', label: FX.rumble.label, type: 'toggle', def: false, advanced: true },
      { id: 'clicks', label: FX.clicks.label, type: 'toggle', def: false, advanced: true },
      { id: 'presence', label: FX.presence.label, type: 'toggle', def: false, advanced: true },
      { id: 'info', type: 'info', text: 'Premiere\'s own effects are added to every clip with their default settings; fine-tune them in Effect Controls. Clips that already have an effect don\'t get it twice.' }
    ],
    plan(run) {
      const on = FX_ORDER.filter(k => run.p[k]);
      return { on, canApply: on.length > 0, primary: tx('Add {n} effects', { n: on.length }) };
    },
    secondary: () => [{ label: 'Level the loudness', icon: 'loud', onClick: () => PMT.app.openTool('loudness') }],
    async apply(run, plan, task) {
      const seq = S.seq();
      const tracks = resolveTracks(run.p.tracks, seq, 'audio', { noMusic: true });
      if (!tracks.length) throw new Error(tx('No voice track with clips.'));
      task.onStage(tx('Adding effects to {n} tracks…', { n: tracks.length }));
      const r = await PMT.host.call('audioEffects', { tracks, effects: plan.on.map(k => FX[k].names) }, { timeout: 10 * 60 * 1000 });
      PMT.history.add({ tool: 'Voice clean-up', kind: 'audio', sourceId: seq.id, sourceName: seq.name, count: r.clips, removedSec: 0 });
      const miss = r.missing && r.missing.length ? ' ' + tx('Not found in this Premiere: {m}.', { m: r.missing.join(', ') }) : '';
      PMT.emit('toast', { kind: r.missing && r.missing.length ? 'warn' : 'good', text: tx('{n} effects added to {c} clips.', { n: r.added, c: r.clips }) + miss });
    },
    post: async (run, task) => { const plan = T.byId.voice.plan(run); if (plan.canApply) await T.byId.voice.apply(run, plan, task); }
  });

  /* ============================================================== fit music */
  const avgDb = (f, a, b) => { const i0 = Math.max(0, Math.floor(a * f.fps)), i1 = Math.min(f.db.length, Math.ceil(b * f.fps)); let s = 0, n = 0; for (let i = i0; i < i1; i++) { s += f.db[i]; n++; } return n ? s / n : -90; };
  /*
   * Build the song again from parts so it lasts `need` seconds, joining only on matching bar lines.
   * Returns { segs: [{t, m0, m1}] (timeline start, media from/to, seconds), joins: [t], removed, loops }.
   */
  function fitSong(o) {
    const { cs, L, need, J, feat, off, align } = o;
    const rel = J.map(t => t - cs).filter(t => t > 0.5 && t < L - 0.5);
    const near = (a, b) => Math.abs(avgDb(feat, a + cs - off - 0.4, a + cs - off) - avgDb(feat, b + cs - off - 0.4, b + cs - off)) + Math.abs(avgDb(feat, a + cs - off, a + cs - off + 0.4) - avgDb(feat, b + cs - off, b + cs - off + 0.4));
    const lo = L * 0.12, tail = Math.min(L * 0.25, Math.max(8, L * 0.1));
    if (need < L) {
      const excess = L - need;
      let best = null;
      for (const a of rel) {
        if (a < lo) continue;
        const b = rel.find(x => x >= a + excess - 0.02);
        if (b == null || b > L - tail) continue;
        const res = b - a - excess;
        const score = res * 2 + near(a, b) * 0.3;
        if (!best || score < best.score) best = { a, b, res, score };
      }
      if (!best) return null;
      const shift = align === 'end' ? best.res : 0;
      return { segs: [{ t: cs + shift, m0: 0, m1: best.a }, { t: cs + shift + best.a, m0: best.b, m1: L }], joins: [cs + shift + best.a], removed: [[cs + best.a, cs + best.b]], loops: 0, late: shift, early: align === 'end' ? 0 : best.res };
    }
    const deficit = need - L;
    let best = null;
    for (let i = 0; i < rel.length; i++) {
      const a = rel[i];
      if (a < lo || a > L * 0.7) continue;
      for (let j = i + 1; j < rel.length; j++) {
        const b = rel[j];
        if (b > L - tail) break;
        const span = b - a;
        if (span < 2) continue;
        const n = Math.ceil(deficit / span);
        if (n > 12) continue;
        const res = n * span - deficit;
        const score = res * 2 + near(a, b) * 0.3 + n * 0.6;
        if (!best || score < best.score) best = { a, b, n, res, score };
      }
    }
    if (!best) return null;
    const segs = [];
    let t = cs, trim = 0;
    if (align === 'end') { if (cs - best.res >= 0) t = cs - best.res; else trim = best.res; }
    segs.push({ t, m0: trim, m1: best.b }); t += best.b - trim;
    const joins = [];
    for (let k = 0; k < best.n; k++) { joins.push(t); const last = k === best.n - 1; segs.push({ t, m0: best.a, m1: last ? L : best.b }); t += (last ? L : best.b) - best.a; }
    if (align !== 'end') { const lastSeg = segs[segs.length - 1]; const over = t - (cs + need); if (over > 0) lastSeg.m1 -= over; }
    return { segs, joins, removed: [], loops: best.n, loopSpan: [cs + best.a, cs + best.b], late: 0, early: 0 };
  }

  T.register({
    id: 'fitmusic', name: 'Fit music to length', category: 'audio', icon: 'music',
    reviewFirst: true,
    summary: 'Shorten or loop the song on its bars so it ends with the video',
    keywords: ['music length', 'fit music', 'remix', 'shorten song', 'extend song', 'loop music', 'end on beat', 'music edit', 'retime music', 'beat'],
    needs: { audio: 'spectral' }, previewHeight: 96, pipeline: 'post',
    listen: (p, seq) => [p.music === 'auto' ? PMT.audioHelp.guessMusic(seq) : p.music],
    analyzeLabel: 'Find the bars',
    analyzeHint: 'Finds the beat and bars of the song, then removes or repeats whole bars in the middle so it ends exactly with the video.',
    params: [
      { id: 'music', label: 'Music is on', type: 'tracks', kind: 'audio', multi: false, autoOption: true, def: 'auto', reanalyze: true },
      { id: 'endAt', label: 'End with', type: 'seg', def: 'video', reanalyze: true, options: [{ v: 'video', label: 'The last video clip' }, { v: 'out', label: 'The Out point' }] },
      { id: 'align', label: 'Keep', type: 'seg', def: 'end', options: [{ v: 'end', label: 'The song ending' }, { v: 'start', label: 'Where it starts' }] },
      { id: 'unit', label: 'Join on', type: 'seg', def: 4, options: [{ v: 16, label: 'Phrases' }, { v: 4, label: 'Bars' }, { v: 1, label: 'Beats' }] },
      { id: 'fade', label: 'Crossfade at joins', type: 'slider', min: 0.02, max: 2, step: 0.02, unit: 's', def: 0.3 }
    ],
    async analyze(run, task) {
      const p = run.p, seq = run.seq;
      const music = p.music === 'auto' ? PMT.audioHelp.guessMusic(seq) : p.music;
      const clips = await PMT.host.call('clips', { kind: 'audio', index: music });
      if (!clips.length) throw new Error(tx('A{n} has no music on it. Place a song first (Library > Music library).', { n: music + 1 }));
      const clip = clips[0];
      if (!clip.nodeId) throw new Error(tx("The song on A{n} can't be rebuilt (it is not a plain media file).", { n: music + 1 }));
      const ends = await PMT.host.call('trackEnds');
      let target;
      if (p.endAt === 'out' && seq.outPoint && seq.outPoint < seq.end) target = seq.outPoint / PMT.TICKS;
      else target = Math.max(0, ...ends.video) / PMT.TICKS;
      if (!(target > 0)) throw new Error(tx('There is no video to fit the music to.'));
      task.onStage(tx('Finding the beat…'));
      const f = run.feat, off = f.offset || 0;
      const cs = clip.start / PMT.TICKS, ce = clip.end / PMT.TICKS;
      const b = await PMT.analysis.dsp('beats', { fps: f.fps, flux: f.flux, low: f.low, duration: f.duration }, { from: Math.max(0, cs - off), to: ce - off });
      return { music, clip, clips: clips.length, target, beats: b, cs, ce };
    },
    plan(run) {
      const d = run.data, p = run.p, b = d.beats, off = run.feat.offset || 0;
      const per = Number(p.unit) || 4;
      const J = b.times.map((t, i) => ({ t: t + off, i })).filter(x => (((x.i - b.downbeatPhase) % per) + per) % per === 0).map(x => x.t);
      const L = d.ce - d.cs, need = d.target - d.cs;
      const stats = [{ k: 'Song', v: U.fmtDuration(L) }, { k: 'Video', v: U.fmtDuration(need) }, { k: 'Tempo', v: Math.round(b.bpm) + ' BPM' }];
      const marks = J.map(t => ({ t, color: 'var(--info)' }));
      marks.push({ t: d.target, color: 'var(--accent)', strong: true, label: tx('Video ends') });
      if (Math.abs(L - need) < 0.08) return { stats, marks, canApply: false, primary: tx('It already fits'), summary: U.escapeHtml(tx('The song already ends with the video.')) };
      if (need < 4) return { stats, marks, canApply: false, error: tx('The video is too short for this song.') };
      const fit = fitSong({ cs: d.cs, L, need, J, feat: run.feat, off, align: p.align });
      if (!fit) return { stats, marks, canApply: false, error: tx('No good place to join the song. Try "Beats" or a shorter fade.') };
      const regions = fit.removed.map(r => ({ s: r[0], e: r[1], kind: 'cut', reason: tx('Left out') }));
      if (fit.loopSpan) regions.push({ s: fit.loopSpan[0], e: fit.loopSpan[1], kind: 'span', color: 'var(--good)', reason: tx('Played {n} more times', { n: fit.loops }) });
      fit.joins.forEach(t => marks.push({ t, color: 'var(--good)', strong: true }));
      const what = need < L ? tx('{d} left out', { d: U.fmtDuration(L - need) }) : tx('{n} repeats', { n: fit.loops });
      const note = fit.late > 0.05 ? ' ' + tx('The song starts {d} later so its ending lands on the last frame.', { d: U.fmtDuration(fit.late) }) : (fit.early > 0.05 ? ' ' + tx('It ends {d} before the video, on a bar.', { d: U.fmtDuration(fit.early) }) : '');
      return {
        fit, stats: stats.concat([{ k: 'Change', v: what, accent: true }]), marks, regions,
        legend: [{ label: 'Bar', color: 'var(--info)' }, { label: 'Join', color: 'var(--good)' }],
        summary: U.escapeHtml(note.trim()) + (d.clips > 1 ? ' ' + U.escapeHtml(tx('Only the first music clip is used.')) : ''),
        primary: need < L ? tx('Shorten the song') : tx('Extend the song'), canApply: true
      };
    },
    async apply(run, plan, task) {
      const d = run.data, p = run.p, clip = d.clip;
      const m0 = clip.inPoint / PMT.TICKS;
      task.onStage(tx('Rebuilding the song…'));
      await PMT.host.call('removeClips', { items: [{ kind: 'audio', index: d.music, start: clip.start }] });
      const items = plan.fit.segs.map(s => ({ nodeId: clip.nodeId, t: ticks(s.t), inT: ticks(m0 + s.m0), outT: ticks(m0 + s.m1), track: d.music, kind: 'audio' }));
      const r = await PMT.host.call('placeClips', { items });
      if (plan.fit.joins.length) { task.onStage(tx('Crossfading the joins…')); await crossfade('audio', [d.music], plan.fit.joins, p.fade, task); }
      const seq = S.seq();
      PMT.history.add({ tool: 'Fit music', kind: 'audio', sourceId: seq.id, sourceName: seq.name, count: r.done, removedSec: 0 });
      const starts = items.map(i => i.t);
      PMT.emit('toast', {
        kind: r.failed ? 'warn' : 'good', text: tx('The song now ends with the video ({n} parts on A{t}).', { n: r.done, t: d.music + 1 }),
        action: { label: 'Put the original back', onClick: async () => { await PMT.host.call('removeClips', { items: starts.map(s => ({ kind: 'audio', index: d.music, start: s })) }); await PMT.host.call('placeClips', { items: [{ nodeId: clip.nodeId, t: clip.start, inT: clip.inPoint, outT: clip.outPoint, track: d.music, kind: 'audio' }] }); PMT.emit('toast', { kind: 'info', text: tx('The original song is back.') }); } }
      });
    },
    post: async (run, task) => { const plan = T.plan(run); if (plan && plan.canApply) await T.byId.fitmusic.apply(run, plan, task); }
  });

  /* ======================================================= smooth keyframes */
  T.register({
    id: 'easing', name: 'Smooth keyframes', category: 'visual', icon: 'ease',
    summary: 'Ease every keyframe in and out so moves start and stop gently',
    primaryLabel: () => 'Change the keyframes',
    keywords: ['ease', 'easing', 'bezier', 'smooth', 'keyframes', 'ease in', 'ease out', 'linear', 'interpolation', 'motion'],
    needs: {}, preview: false, pipeline: 'post',
    params: [
      { id: 'mode', label: 'Make them', type: 'seg', def: 5, options: [{ v: 5, label: 'Smooth (Bezier)' }, { v: 0, label: 'Linear' }, { v: 4, label: 'Hold' }] },
      { id: 'motionOnly', label: 'Only Motion and Opacity', type: 'toggle', def: false, help: 'Leave other effects as they are.' },
      { id: 'audio', label: 'Also volume keyframes', type: 'toggle', def: false }
    ],
    plan: (run) => ({ canApply: true, primary: tx({ 5: 'Smooth every keyframe', 0: 'Make keyframes linear', 4: 'Make keyframes hold' }[run.p.mode] || 'Smooth every keyframe') }),
    async apply(run, plan, task) {
      task.onStage(tx('Changing keyframes…'));
      const r = await PMT.host.call('easeKeys', { mode: Number(run.p.mode), video: true, audio: !!run.p.audio, motionOnly: !!run.p.motionOnly }, { timeout: 10 * 60 * 1000 });
      const seq = S.seq();
      PMT.history.add({ tool: 'Smooth keyframes', kind: 'visual', sourceId: seq.id, sourceName: seq.name, count: r.keys, removedSec: 0 });
      PMT.emit('toast', { kind: r.keys ? 'good' : 'info', text: r.keys ? tx('{k} keyframes changed on {c} clips.', { k: r.keys, c: r.clips }) : tx('No keyframes to change.') });
    },
    post: async (run, task) => { await T.byId.easing.apply(run, T.byId.easing.plan(run), task); }
  });
})(window);
