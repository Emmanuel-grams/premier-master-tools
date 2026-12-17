/* Audio tools: music ducking under speech, loudness to a target (whole mix or clip by clip),
 * and sound effects on cuts or markers. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const h = U.h;
  const T = PMT.tools;
  const R = PMT.ranges;
  const S = PMT.session;
  const tx = (s, v) => PMT.tx(s, v);

  const guessMusic = (seq) => {
    const list = (seq && seq.audio) || [];
    const named = list.find(t => /music|song|beat|bgm|score|soundtrack|musik|musique/i.test(t.name || ''));
    if (named) return named.index;
    const withClips = list.filter(t => t.clips > 0);
    return withClips.length ? withClips[withClips.length - 1].index : Math.max(0, list.length - 1);
  };
  const asList = (v, def) => (v === 'mix' || v == null ? def : (Array.isArray(v) ? v : [v]));
  PMT.audioHelp = { guessMusic, asList };

  /* ================================================================ ducking */
  T.register({
    id: 'ducking', name: 'Music ducking', category: 'audio', icon: 'duck',
    summary: 'Lower the music whenever someone speaks, smoothly',
    keywords: ['duck', 'sidechain', 'background music', 'music volume', 'auto volume', 'voice over'],
    needs: { audio: true }, pipeline: 'post',
    listen: (p) => asList(p.voice, [0]),
    params: [
      { id: 'voice', label: 'Speech is on', type: 'tracks', kind: 'audio', def: [0], reanalyze: true },
      { id: 'music', label: 'Music is on', type: 'tracks', kind: 'audio', multi: false, autoOption: true, def: 'auto' },
      { id: 'amount', label: 'Lower the music by', type: 'slider', min: -40, max: -3, step: 0.5, unit: 'dB', def: -14 },
      { id: 'base', label: 'Music level otherwise', type: 'slider', min: -30, max: 6, step: 0.5, unit: 'dB', def: 0, help: 'The level between sentences (0 dB = unchanged).' },
      { id: 'attack', label: 'Fade down in', type: 'slider', min: 0.02, max: 2, step: 0.01, unit: 's', def: 0.3, advanced: true },
      { id: 'release', label: 'Fade back up in', type: 'slider', min: 0.05, max: 4, step: 0.05, unit: 's', def: 0.8, advanced: true },
      { id: 'hold', label: 'Stay down through pauses shorter than', type: 'slider', min: 0, max: 5, step: 0.1, unit: 's', def: 1.2, advanced: true },
      { id: 'sensitivity', label: 'Speech sensitivity', type: 'slider', min: 0, max: 100, step: 1, unit: '%', def: 50, advanced: true }
    ],
    plan(run) {
      const p = run.p, f = run.feat, off = f.offset || 0;
      const thr = PMT.dsp.autoThreshold(f.db, p.sensitivity).threshold;
      let act = PMT.dsp.activity(f.db, { threshold: thr, release: 0.3, minSound: 0.08, minActive: 0.25, fps: f.fps }).map(r => [r[0] + off, r[1] + off]);
      act = R.normalize(act, Math.max(p.hold, p.attack + p.release + 0.05));
      const keys = [];
      for (const [s, e] of act) {
        keys.push([Math.max(0, s - p.attack), p.base], [s, p.base + p.amount], [e, p.base + p.amount], [e + p.release, p.base]);
      }
      const music = p.music === 'auto' ? guessMusic(run.seq) : p.music;
      const range = S.rangeSec(run.seq);
      const curve = [[range[0], p.base]].concat(keys).concat([[range[1], p.base]]);
      return {
        keys, music, curve: curve.map(k => [k[0], k[1]]),
        regions: act.map(r => ({ s: r[0], e: r[1], kind: 'span', color: 'var(--info)', static: true })),
        stats: [{ k: 'Speech parts', v: U.fmtNum(act.length), accent: true }, { k: 'Keyframes', v: U.fmtNum(keys.length) }, { k: 'Music track', v: 'A' + (music + 1) }],
        legend: [{ label: 'Speech', color: 'var(--info)' }, { label: 'Music level', color: 'var(--accent)' }],
        primary: tx('Duck A{n}', { n: music + 1 }), canApply: keys.length > 0, previewInfo: tx('The orange line is the music level.')
      };
    },
    async apply(run, plan, task) {
      task.onStage(tx('Writing volume keyframes…'));
      const r = await PMT.host.call('volumeKeys', { track: plan.music, keys: plan.keys.map(k => [Math.round(k[0] * PMT.TICKS), k[1]]), clear: true });
      const seq = S.seq();
      PMT.history.add({ tool: 'Music ducking', kind: 'audio', sourceId: seq.id, sourceName: seq.name, count: r.keys, removedSec: 0 });
      PMT.emit('toast', { kind: 'good', text: tx('{n} volume keyframes written on A{t}. Old ones on those clips were replaced.', { n: r.keys, t: plan.music + 1 }) });
    },
    post: async (run, task) => { const plan = T.plan(run); if (plan && plan.keys && plan.keys.length) await T.byId.ducking.apply(run, plan, task); }
  });

  /* =============================================================== loudness */
  T.register({
    id: 'loudness', name: 'Loudness', category: 'audio', icon: 'loud',
    summary: 'Bring speech to a loudness target, or even out every clip',
    keywords: ['lufs', 'normalize', 'volume', 'level', 'loudness', 'ebu r128', 'gain', 'match volume'],
    needs: { audio: true, perTrack: (p) => p.mode === 'each' ? asList(p.tracks, [0]) : null }, pipeline: 'post',
    listen: (p) => asList(p.tracks, [0]),
    params: [
      { id: 'tracks', label: 'Tracks', type: 'tracks', kind: 'audio', def: [0], reanalyze: true },
      {
        id: 'target', label: 'Target', type: 'select', def: -14, options: [
          { v: -14, label: '-14 LUFS: YouTube, Spotify, TikTok' }, { v: -16, label: '-16 LUFS: podcasts, Apple' },
          { v: -18, label: '-18 LUFS: quiet streaming' }, { v: -23, label: '-23 LUFS: broadcast (EBU R128)' }, { v: -24, label: '-24 LKFS: broadcast (ATSC)' }]
      },
      { id: 'mode', label: 'How', type: 'seg', def: 'whole', reanalyze: true, options: [{ v: 'whole', label: 'Same gain for all', tip: 'Keeps the balance between clips' }, { v: 'each', label: 'Even out clips', tip: 'Each clip reaches the target on its own' }] },
      { id: 'ceiling', label: 'Peak limit', type: 'slider', min: -6, max: 0, step: 0.5, unit: 'dB', def: -1, advanced: true, help: 'Gain is held back if peaks would go above this.' },
      { id: 'correction', label: 'Correction', type: 'slider', min: -6, max: 6, step: 0.5, unit: 'dB', def: 0, advanced: true, help: 'If your loudness meter reads differently, enter the difference here.' }
    ],
    plan(run) {
      const p = run.p;
      if (p.mode === 'each') {
        if (!run.data || !run.data.clips) return { error: tx('Analyze again to read the clips.') };
        const items = [];
        for (const tr of Object.keys(run.feats)) {
          const f = run.feats[tr], off = f.offset || 0;
          for (const c of (run.data.clips[tr] || [])) {
            const a = Math.max(0, Math.floor((c.start / PMT.TICKS - off) * f.fps)), b = Math.min(f.kms.length, Math.ceil((c.end / PMT.TICKS - off) * f.fps));
            if (b - a < f.fps * 0.5) continue;
            const l = PMT.dsp.lufs(f.kms, a, b) + p.correction;
            if (!isFinite(l) || l < -60) continue;
            const pk = PMT.dsp.truePeakDb(f.peak, a, b);
            let g = p.target - l;
            if (pk + g > p.ceiling) g = p.ceiling - pk;
            items.push({ track: Number(tr), start: c.start, name: c.name, lufs: l, gain: Math.round(g * 10) / 10 });
          }
        }
        const finds = items.map(it => ({ s: it.start / PMT.TICKS, kind: 'A' + (it.track + 1), title: it.name, meta: Math.round(it.lufs) + ' LUFS → ' + (it.gain >= 0 ? '+' : '') + it.gain + ' dB', key: 'g' + it.track + ':' + it.start, off: run.excluded.has('g' + it.track + ':' + it.start) }));
        const used = items.filter(it => !run.excluded.has('g' + it.track + ':' + it.start));
        return { items: used, finds, stats: [{ k: 'Clips', v: U.fmtNum(used.length), accent: true }, { k: 'Target', v: p.target + ' LUFS' }], primary: tx('Adjust {n} clips', { n: used.length }), canApply: used.length > 0 };
      }
      const f = run.feat;
      const l = PMT.dsp.lufs(f.kms) + p.correction;
      const pk = PMT.dsp.truePeakDb(f.peak);
      let g = p.target - l, limited = false;
      if (pk + g > p.ceiling) { g = p.ceiling - pk; limited = true; }
      g = Math.round(g * 10) / 10;
      return {
        gain: g, stats: [{ k: 'Now', v: (isFinite(l) ? l.toFixed(1) : '–') + ' LUFS' }, { k: 'Peak', v: (isFinite(pk) ? pk.toFixed(1) : '–') + ' dB' }, { k: 'Change', v: (g >= 0 ? '+' : '') + g + ' dB', accent: true }, { k: 'Result', v: (isFinite(l) ? (l + g).toFixed(1) : '–') + ' LUFS' }],
        summary: limited ? U.escapeHtml(tx('Peaks limit the gain. Add a limiter (Hard Limiter effect) to reach the target.')) : '',
        primary: tx('Apply {g} dB', { g: (g >= 0 ? '+' : '') + g }), canApply: isFinite(g) && Math.abs(g) >= 0.1
      };
    },
    async analyze(run, task) {
      if (run.p.mode !== 'each') return {};
      const clips = {};
      for (const t of asList(run.p.tracks, [0])) clips[t] = await PMT.host.call('clips', { kind: 'audio', index: t });
      return { clips };
    },
    async apply(run, plan, task) {
      const p = run.p;
      let n = 0, keyed = 0;
      if (p.mode === 'each') {
        const by = {};
        for (const it of plan.items) (by[it.track] = by[it.track] || []).push([it.start, it.gain]);
        for (const tr of Object.keys(by)) { const r = await PMT.host.call('gainClips', { track: Number(tr), items: by[tr] }); n += r.done; keyed += r.keyframed; }
      } else {
        for (const t of asList(p.tracks, [0])) { const r = await PMT.host.call('gainClips', { track: t, all: plan.gain }); n += r.done; keyed += r.keyframed; }
      }
      const seq = S.seq();
      PMT.history.add({ tool: 'Loudness', kind: 'audio', sourceId: seq.id, sourceName: seq.name, count: n, removedSec: 0 });
      T.forget('loudness');
      PMT.emit('toast', { kind: keyed ? 'warn' : 'good', text: tx('Volume changed on {n} clips.', { n }) + (keyed ? ' ' + tx('{k} clips have volume keyframes and were left alone.', { k: keyed }) : '') });
    },
    post: async (run, task) => { const plan = T.plan(run); if (plan && plan.canApply) await T.byId.loudness.apply(run, plan, task); }
  });

  /* ==================================================================== sfx */
  T.register({
    id: 'sfx', name: 'Sound effects', category: 'audio', icon: 'sfx',
    summary: 'Put a whoosh, pop or hit on every cut, zoom or marker',
    keywords: ['whoosh', 'swoosh', 'pop', 'transition sound', 'sfx', 'sound design', 'riser'],
    preview: true, previewHeight: 90,
    params: [
      { id: 'source', label: 'Sound', type: 'seg', def: 'file', options: [{ v: 'file', label: 'One file' }, { v: 'bin', label: 'Random from a bin' }] },
      { id: 'file', label: 'Sound file', type: 'file', def: '', types: ['wav', 'mp3', 'aif', 'aiff', 'm4a', 'ogg', 'flac'], when: p => p.source === 'file' },
      { id: 'bin', label: 'Bin with sounds', type: 'select', def: '', when: p => p.source === 'bin', options: (ctx) => ((ctx.run && ctx.run.data && ctx.run.data.bins) || []).map(b => ({ v: b.nodeId, label: b.path + ' (' + b.items + ')' })).concat([{ v: '', label: 'Choose after analyzing' }]) },
      { id: 'at', label: 'Put them on', type: 'seg', def: 'cuts', options: [{ v: 'cuts', label: 'Cuts' }, { v: 'zooms', label: 'Zooms' }, { v: 'markers', label: 'All markers' }] },
      { id: 'videoTrack', label: 'Cuts of', type: 'tracks', kind: 'video', multi: false, def: 0, when: p => p.at === 'cuts' },
      { id: 'track', label: 'Put the sounds on', type: 'tracks', kind: 'audio', multi: false, autoOption: true, autoLabel: 'First empty track', def: 'auto' },
      { id: 'minGap', label: 'At most one every', type: 'slider', min: 0, max: 30, step: 0.5, unit: 's', def: 2 },
      { id: 'offset', label: 'Start before the point by', type: 'slider', min: 0, max: 1000, step: 10, unit: 'ms', def: 80, advanced: true, help: 'Whooshes usually start a little before the cut.' }
    ],
    async analyze(run) {
      const p = run.p;
      let bins = [];
      try { bins = await PMT.host.call('bins'); } catch (e) { bins = []; }
      let times = [];
      if (p.at === 'cuts') {
        const clips = await PMT.host.call('clips', { kind: 'video', index: p.videoTrack });
        times = clips.map(c => c.start / PMT.TICKS).filter(t => t > 0.05);
        if (PMT.host.demo) for (let t = 6; t < run.seq.end / PMT.TICKS; t += 3 + (t * 13 % 7)) times.push(t);
      } else {
        const ms = await PMT.host.call('getMarkers');
        const tag = PMT.store.get('editing.markerTag') || '[PMT]';
        times = ms.filter(m => p.at === 'markers' || String(m.comment || '').indexOf(tag + ' zoom') === 0).map(m => m.t / PMT.TICKS);
      }
      return { bins, times: times.sort((a, b) => a - b) };
    },
    plan(run) {
      const p = run.p;
      const out = [];
      for (const t of run.data.times) if (!out.length || t - out[out.length - 1] >= p.minGap) out.push(t);
      return {
        times: out, marks: out.map(t => ({ t, color: 'var(--accent)', strong: true })),
        stats: [{ k: 'Sounds', v: U.fmtNum(out.length), accent: true }],
        primary: tx('Place {n} sounds', { n: out.length }), canApply: out.length > 0 && (p.source === 'bin' ? !!p.bin : !!p.file),
        summary: (p.source === 'file' && !p.file) ? U.escapeHtml(tx('Choose a sound file first.')) : ''
      };
    },
    async apply(run, plan, task) {
      const p = run.p;
      let sounds = [];
      if (p.source === 'file') {
        const imp = await PMT.host.call('importFiles', { paths: [p.file], bin: 'PMT Sound effects' });
        if (!imp[0] || !imp[0].nodeId) throw new Error(tx("Premiere couldn't import the sound file."));
        sounds = [imp[0]];
      } else {
        sounds = (await PMT.host.call('binItems', { nodeId: p.bin })).filter(x => /\.(wav|mp3|aif|aiff|m4a|ogg|flac|bwf)$/i.test(x.path || x.name));
        if (!sounds.length) throw new Error(tx('That bin has no sound files.'));
      }
      const seqNow = S.seq();
      let track = p.track;
      if (track === 'auto') { const empty = (seqNow.audio || []).find(t => t.clips === 0 && !t.locked); track = empty ? empty.index : -1; }
      if (track < 0 || track >= (seqNow.audio || []).length) throw new Error(tx('There is no empty audio track. Add one in Premiere (Sequence > Add Tracks) or choose a track.'));
      const rnd = U.rng(plan.times.length + 3);
      const items = plan.times.map(t => ({ nodeId: sounds[Math.floor(rnd() * sounds.length)].nodeId, t: Math.max(0, Math.round((t - p.offset / 1000) * PMT.TICKS)), track, kind: 'audio' }));
      task.onStage(tx('Placing {n} sounds…', { n: items.length }));
      const r = await PMT.host.call('placeClips', { items });
      const seq = S.seq();
      PMT.history.add({ tool: 'Sound effects', kind: 'place', sourceId: seq.id, sourceName: seq.name, count: r.done, removedSec: 0 });
      PMT.emit('toast', { kind: r.failed ? 'warn' : 'good', text: tx('{n} sounds placed on A{t}.', { n: r.done, t: track + 1 }) + (r.failed ? ' ' + tx('{f} could not be placed. Is the track there?', { f: r.failed }) : '') });
    }
  });
})(window);
