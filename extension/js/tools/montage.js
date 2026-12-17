/* Visual tools: stacked vertical reframe (two speakers, or a facecam over gameplay), event
 * recap montages cut to the beat with flashes and shakes, and music videos built from
 * performance takes synced to the song. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const T = PMT.tools;
  const S = PMT.session;
  const h = U.h;
  const tx = (s, v) => PMT.tx(s, v);
  const ticks = (s) => Math.round(s * PMT.TICKS);
  const binOptions = (ctx) => [{ v: '', label: tx('Selected in the Project panel') }].concat(((ctx.run && ctx.run.data && ctx.run.data.bins) || []).map(b => ({ v: b.nodeId, label: b.path + ' (' + b.items + ')' })));
  const musicTrack = (p, seq) => (p.music === 'auto' ? PMT.audioHelp.guessMusic(seq) : p.music);

  /* ======================================================= stacked vertical */
  const CORNERS = { tl: [0, 0], tr: [1, 0], bl: [0, 1], br: [1, 1] };
  /* Bands (output pixels) and the part of the source each shows (0..1 of the old frame). */
  function layout(p, W0, H0) {
    const H = Math.max(W0, H0), W = Math.round(H * 9 / 16 / 2) * 2;
    const split = p.layout === 'facecam' ? p.camShare / 100 : p.split / 100;
    const yCut = Math.round(H * split);
    const region = (bw, bh, cx, cy, zoom) => {
      const ba = bw / bh;
      let rh = Math.min(H0, W0 / ba) / zoom, rw = rh * ba;
      const fw = rw / W0, fh = rh / H0;
      const x0 = Math.max(0, Math.min(1 - fw, cx - fw / 2)), y0 = Math.max(0, Math.min(1 - fh, cy - fh / 2));
      return { fx0: x0, fy0: y0, fx1: x0 + fw, fy1: y0 + fh };
    };
    const top = { x0: 0, y0: 0, x1: W, y1: yCut }, bottom = { x0: 0, y0: yCut, x1: W, y1: H };
    let a, b;
    if (p.layout === 'speakers') {
      a = Object.assign({ track: p.topTrack, label: 'V' + (p.topTrack + 1) }, top, region(W, yCut, 0.5, 0.45, p.zoom));
      b = Object.assign({ track: p.bottomTrack, label: 'V' + (p.bottomTrack + 1) }, bottom, region(W, H - yCut, 0.5, 0.45, p.zoom));
    } else if (p.layout === 'split') {
      a = Object.assign({ track: -1, label: tx('Left person') }, top, region(W, yCut, p.leftX / 100, 0.45, Math.max(p.zoom, 1.6)));
      b = Object.assign({ track: 0, label: tx('Right person') }, bottom, region(W, H - yCut, p.rightX / 100, 0.45, Math.max(p.zoom, 1.6)));
    } else {
      let cam;
      if (p.camSource === 'track') cam = region(W, yCut, 0.5, 0.45, p.zoom);
      else {
        const c = CORNERS[p.corner] || CORNERS.br, ba = W / yCut;
        const fw = p.camSize / 100, fh = Math.min(1, fw * W0 / ba / H0);
        const x0 = c[0] ? 1 - fw : 0, y0 = c[1] ? 1 - fh : 0;
        cam = { fx0: x0, fy0: y0, fx1: x0 + fw, fy1: y0 + fh };
      }
      a = Object.assign({ track: p.camSource === 'track' ? p.camTrack : -1, label: tx('Facecam') }, top, cam);
      b = Object.assign({ track: 0, label: tx('Gameplay') }, bottom, region(W, H - yCut, 0.5, 0.5, p.zoom));
    }
    return { W, H, bands: [a, b] };
  }

  function drawStack(run, box) {
    const seq = S.seq();
    const W0 = (seq && seq.width) || 1920, H0 = (seq && seq.height) || 1080;
    const L = layout(run.p, W0, H0);
    const sc = 150 / Math.max(W0, H0) * 1.4, ow = 150 * 9 / 16, oh = 150;
    const colors = ['var(--accent)', 'var(--info)'];
    const src = h('div.stack-src', { style: { width: Math.round(W0 * sc) + 'px', height: Math.round(H0 * sc) + 'px' } });
    const out = h('div.stack-out', { style: { width: Math.round(ow) + 'px', height: oh + 'px' } });
    L.bands.forEach((b, i) => {
      src.appendChild(h('div.stack-region', { style: { left: (b.fx0 * 100) + '%', top: (b.fy0 * 100) + '%', width: ((b.fx1 - b.fx0) * 100) + '%', height: ((b.fy1 - b.fy0) * 100) + '%', borderColor: colors[i] } }, h('span', {}, b.label)));
      out.appendChild(h('div.stack-band', { style: { top: (b.y0 / L.H * 100) + '%', height: ((b.y1 - b.y0) / L.H * 100) + '%', background: colors[i] } }, h('span', {}, b.label)));
    });
    U.clear(box);
    box.append(
      h('div.stack-col', {}, src, h('div.dim', {}, tx('Source') + ' ' + W0 + '×' + H0)),
      h('div.stack-arrow', { 'aria-hidden': 'true' }, '→'),
      h('div.stack-col', {}, out, h('div.dim', {}, tx('Vertical') + ' ' + L.W + '×' + L.H))
    );
  }

  T.register({
    id: 'stacked', name: 'Stacked vertical', category: 'visual', icon: 'stack',
    summary: 'Two speakers stacked, or a facecam above the gameplay, in a 9:16 frame',
    keywords: ['stacked', 'split screen', 'vertical', 'facecam', 'webcam', 'gameplay', 'tiktok', 'shorts', 'reels', 'two speakers', 'podcast clip', '9:16', 'stack'],
    needs: {}, preview: false,
    primaryLabel: () => 'Make it vertical',
    params: [
      { id: 'layout', label: 'Layout', type: 'seg', def: 'facecam', options: [{ v: 'facecam', label: 'Facecam + gameplay' }, { v: 'speakers', label: 'Two cameras' }, { v: 'split', label: 'Two people, one shot' }] },
      { id: 'camSource', label: 'Facecam is', type: 'seg', def: 'corner', when: p => p.layout === 'facecam', options: [{ v: 'corner', label: 'In a corner of the video' }, { v: 'track', label: 'On its own track' }] },
      { id: 'corner', label: 'Corner', type: 'seg', def: 'br', when: p => p.layout === 'facecam' && p.camSource === 'corner', options: [{ v: 'tl', label: 'Top left' }, { v: 'tr', label: 'Top right' }, { v: 'bl', label: 'Bottom left' }, { v: 'br', label: 'Bottom right' }] },
      { id: 'camSize', label: 'Facecam width in the video', type: 'slider', min: 10, max: 60, step: 1, unit: '%', def: 26, when: p => p.layout === 'facecam' && p.camSource === 'corner' },
      { id: 'camTrack', label: 'Facecam track', type: 'tracks', kind: 'video', multi: false, def: 1, when: p => p.layout === 'facecam' && p.camSource === 'track' },
      { id: 'camShare', label: 'Facecam height', type: 'slider', min: 20, max: 60, step: 1, unit: '%', def: 38, when: p => p.layout === 'facecam' },
      { id: 'topTrack', label: 'Top camera', type: 'tracks', kind: 'video', multi: false, def: 0, when: p => p.layout === 'speakers' },
      { id: 'bottomTrack', label: 'Bottom camera', type: 'tracks', kind: 'video', multi: false, def: 1, when: p => p.layout === 'speakers' },
      { id: 'split', label: 'Top part', type: 'slider', min: 25, max: 75, step: 1, unit: '%', def: 50, when: p => p.layout !== 'facecam' },
      { id: 'leftX', label: 'Left person at', type: 'slider', min: 5, max: 50, step: 1, unit: '%', def: 28, when: p => p.layout === 'split' },
      { id: 'rightX', label: 'Right person at', type: 'slider', min: 50, max: 95, step: 1, unit: '%', def: 72, when: p => p.layout === 'split' },
      { id: 'zoom', label: 'Zoom', type: 'slider', min: 1, max: 3, step: 0.05, unit: '×', def: 1 }
    ],
    view(run) { const box = h('div.stack-view'); drawStack(run, box); return box; },
    update(run, ctx) { const box = ctx.viewBox.querySelector('.stack-view'); if (box) drawStack(run, box); },
    plan: () => ({ canApply: true, primary: tx('Make it vertical') }),
    async apply(run, plan, task) {
      const p = run.p;
      let seq = await S.requireSeq();
      const W0 = seq.width, H0 = seq.height;
      if (H0 > W0) throw new Error(tx('This sequence is already vertical. Run this on the wide original.'));
      if (PMT.store.get('editing.workOnCopy') !== false) {
        task.onStage(tx('Duplicating the sequence…'));
        await PMT.host.call('duplicate', { id: seq.id, name: seq.name + ' ' + tx('vertical') });
        seq = (await S.refresh()).sequence || seq;
      }
      const L = layout(p, W0, H0);
      /* one video shown twice: copy V1 to the first empty track above it */
      const needsCopy = L.bands.some(b => b.track === -1);
      if (needsCopy) {
        const empty = (seq.video || []).find(t => t.index > 0 && t.clips === 0 && !t.locked);
        if (!empty) throw new Error(tx('Add an empty video track (Sequence > Add Tracks), then try again. The second part of the frame goes there.'));
        task.onStage(tx('Copying V1 to V{n}…', { n: empty.index + 1 }));
        const clips = await PMT.host.call('clips', { kind: 'video', index: 0 });
        if (!clips.length) throw new Error(tx('V1 has no clips.'));
        const items = clips.filter(c => c.nodeId).map(c => ({ nodeId: c.nodeId, t: c.start, inT: c.inPoint, outT: c.outPoint, track: empty.index, kind: 'video', videoOnly: true }));
        await PMT.host.call('placeClips', { items });
        L.bands.forEach(b => { if (b.track === -1) b.track = empty.index; });
      }
      task.onStage(tx('Placing the two parts…'));
      const r = await PMT.host.call('stackBands', { width: L.W, height: L.H, oldW: W0, oldH: H0, bands: L.bands }, { timeout: 10 * 60 * 1000 });
      await S.refresh();
      PMT.history.add({ tool: 'Stacked vertical', kind: 'visual', sourceId: seq.id, sourceName: seq.name, count: r.done, removedSec: 0 });
      PMT.emit('toast', { kind: r.noCrop ? 'warn' : 'good', text: tx('"{name}" is now {w}×{h} with {n} clips placed.', { name: seq.name, w: L.W, h: L.H, n: r.done }) + (r.noCrop ? ' ' + tx('{n} clips could not be cropped; add Crop from the Effects panel if parts overlap.', { n: r.noCrop }) : '') });
    }
  });

  /* ============================================================ event recap */
  async function mediaFrom(p) {
    const items = await PMT.host.call('binItems', p.bin ? { nodeId: p.bin } : { selection: true });
    const media = items.filter(x => !x.isSequence && x.nodeId);
    if (!media.length) throw new Error(tx('No clips found. Select clips in the Project panel, or choose a bin.'));
    return media;
  }
  function shuffle(list, seed) { const r = U.rng(seed), a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const energyAt = (f, t) => { const off = f.offset || 0, i = Math.round((t - off) * f.fps); let s = 0, n = 0; for (let k = Math.max(0, i - 25); k < Math.min(f.db.length, i + 25); k++) { s += f.db[k]; n++; } return n ? s / n : -90; };

  T.register({
    id: 'recap', name: 'Event recap', category: 'visual', icon: 'shake',
    reviewFirst: true,
    summary: 'A montage of your clips cut to the music, with flashes and shakes on the beat',
    keywords: ['recap', 'event', 'aftermovie', 'highlight reel', 'montage', 'wedding', 'party', 'festival', 'travel', 'sports', 'flash', 'shake', 'beat', 'hype'],
    needs: { audio: 'spectral' }, previewHeight: 96,
    listen: (p, seq) => [musicTrack(p, seq)],
    analyzeLabel: 'Find the beat',
    analyzeHint: 'Finds the beat of the song, then places your clips so every cut lands on a beat. Rate the clips first in B-roll selector to use only their best moments.',
    params: [
      { id: 'music', label: 'Music is on', type: 'tracks', kind: 'audio', multi: false, autoOption: true, def: 'auto', reanalyze: true },
      { id: 'bin', label: 'Clips', type: 'select', def: '', options: binOptions },
      { id: 'track', label: 'Put the montage on', type: 'tracks', kind: 'video', multi: false, autoOption: true, autoLabel: 'First empty track', def: 'auto' },
      { id: 'every', label: 'Cut every', type: 'seg', def: 2, options: [{ v: 1, label: 'Beat' }, { v: 2, label: '2 beats' }, { v: 4, label: 'Bar' }, { v: 8, label: '2 bars' }] },
      { id: 'faster', label: 'Cut faster when the music is loud', type: 'toggle', def: true },
      { id: 'flash', label: 'White flash on', type: 'seg', def: 'drops', options: [{ v: 'none', label: 'Never' }, { v: 'drops', label: 'Big moments' }, { v: 'bars', label: 'Every bar' }] },
      { id: 'shake', label: 'Shake on strong beats', type: 'toggle', def: true },
      { id: 'pulse', label: 'Zoom pulse on beats', type: 'toggle', def: false },
      { id: 'amount', label: 'Effect strength', type: 'slider', min: 1, max: 10, step: 1, def: 5 },
      { id: 'order', label: 'Order', type: 'seg', def: 'shuffle', options: [{ v: 'order', label: 'As in the bin' }, { v: 'shuffle', label: 'Shuffled' }] },
      { id: 'length', label: 'Length', type: 'seg', def: 'song', options: [{ v: 'song', label: 'The whole song' }, { v: 'range', label: 'In to Out' }], advanced: true }
    ],
    async analyze(run, task) {
      const p = run.p, seq = run.seq, music = musicTrack(p, seq);
      const clips = await PMT.host.call('clips', { kind: 'audio', index: music });
      if (!clips.length) throw new Error(tx('A{n} has no music on it. Place a song first (Library > Music library).', { n: music + 1 }));
      task.onStage(tx('Finding the beat…'));
      const f = run.feat;
      const b = await PMT.analysis.dsp('beats', { fps: f.fps, flux: f.flux, low: f.low, duration: f.duration }, {});
      const bins = await PMT.host.call('bins');
      return { music, song: [clips[0].start / PMT.TICKS, clips[clips.length - 1].end / PMT.TICKS], beats: b, bins };
    },
    plan(run) {
      const p = run.p, d = run.data, f = run.feat, off = f.offset || 0, b = d.beats;
      let from = d.song[0], to = d.song[1];
      if (p.length === 'range') { const r = S.rangeSec(run.seq); from = Math.max(from, r[0]); to = Math.min(to, r[1]); }
      const beats = b.times.map((t, i) => ({ t: t + off, i, bar: ((i - b.downbeatPhase) % b.beatsPerBar + b.beatsPerBar) % b.beatsPerBar === 0, strength: b.strength ? b.strength[i] : 1 })).filter(x => x.t >= from - 0.01 && x.t < to);
      if (beats.length < 4) return { canApply: false, error: tx('No steady beat found in the music.') };
      const loudLine = PMT.dsp.percentile ? PMT.dsp.percentile(f.db, 75, 0, f.db.length, -40) : -18;
      const cuts = [beats[0].t];
      let last = 0;
      for (let k = 1; k < beats.length; k++) {
        const step = Number(p.every) || 2, fast = p.faster && energyAt(f, beats[k].t) > loudLine;
        if (k - last >= (fast ? Math.max(1, step / 2) : step)) { cuts.push(beats[k].t); last = k; }
      }
      if (to - cuts[cuts.length - 1] > 0.2) cuts.push(to);
      const strong = beats.filter(x => x.strength >= 0.6);
      let flashes = [];
      if (p.flash === 'bars') flashes = beats.filter(x => x.bar).map(x => x.t);
      else if (p.flash === 'drops') {
        /* where the music gets much louder than the bar before */
        const bars = beats.filter(x => x.bar);
        for (let k = 1; k < bars.length; k++) if (energyAt(f, bars[k].t + 0.5) - energyAt(f, bars[k - 1].t + 0.5) > 5) flashes.push(bars[k].t);
      }
      const near = (t) => cuts.some(c => Math.abs(c - t) < 0.05);
      flashes = flashes.filter(near);
      const marks = cuts.map(t => ({ t, color: 'var(--accent)' })).concat(flashes.map(t => ({ t, color: 'var(--text)', strong: true })));
      return {
        cuts, flashes, shakes: p.shake ? strong.filter(x => x.bar).map(x => x.t) : [], pulses: p.pulse ? beats.map(x => x.t) : [], marks,
        legend: [{ label: 'Cut', color: 'var(--accent)' }, { label: 'Flash', color: 'var(--text)' }],
        stats: [{ k: 'Shots', v: U.fmtNum(cuts.length - 1), accent: true }, { k: 'Tempo', v: Math.round(b.bpm) + ' BPM' }, { k: 'Flashes', v: U.fmtNum(flashes.length) }],
        primary: tx('Build the recap ({n} shots)', { n: cuts.length - 1 }), canApply: cuts.length > 2
      };
    },
    async apply(run, plan, task) {
      const p = Object.assign({}, run.p);
      if (p.track === 'auto') {
        const empty = (S.seq().video || []).find(t => t.clips === 0 && !t.locked);
        if (!empty) throw new Error(tx('There is no empty video track for the montage. Add one (Sequence > Add Tracks) or choose a track.'));
        p.track = empty.index;
      }
      task.onStage(tx('Collecting clips…'));
      let media = await mediaFrom(p);
      if (p.order === 'shuffle') media = shuffle(media, media.length * 13 + plan.cuts.length);
      const rated = PMT.media.ratings;
      const good = media.filter(m => !rated.has(m.path) || rated.get(m.path).score >= 35);
      if (good.length >= 3) media = good;
      const used = new Map(), place = [];
      for (let i = 0; i < plan.cuts.length - 1; i++) {
        const c = media[i % media.length], len = plan.cuts[i + 1] - plan.cuts[i];
        const avail = Math.max(0, (c.outPoint - c.inPoint) / PMT.TICKS);
        const r = rated.get(c.path);
        /* walk through each clip's best part, then the rest, so repeats show something new */
        const turn = used.get(c.nodeId) || 0; used.set(c.nodeId, turn + 1);
        let start = r && r.best ? r.best.s - c.inPoint / PMT.TICKS : avail * 0.25;
        start += turn * len;
        if (start + len > avail) start = Math.max(0, (start + len) % Math.max(len, avail) - len);
        start = Math.max(0, Math.min(Math.max(0, avail - len), start));
        const item = { nodeId: c.nodeId, t: ticks(plan.cuts[i]), track: p.track, kind: 'video', videoOnly: true };
        if (avail > 0) { item.inT = Math.round(c.inPoint + start * PMT.TICKS); item.outT = Math.round(c.inPoint + (start + Math.min(len, avail)) * PMT.TICKS); }
        else item.dur = ticks(len);
        place.push(item);
      }
      task.onStage(tx('Placing {n} shots…', { n: place.length }));
      const res = await PMT.host.call('placeClips', { items: place });
      const extra = [];
      const amt = Number(p.amount) || 5;
      if (plan.flashes.length) {
        task.onStage(tx('Adding flashes…'));
        try { const r = await PMT.host.call('addTransitions', { kind: 'video', tracks: [p.track], times: plan.flashes.map(ticks), names: PMT.transitionNames.white, frames: Math.max(2, Math.round(amt * 0.8)), align: 0.5 }); extra.push(tx('{n} flashes', { n: r.done })); }
        catch (e) { extra.push(tx('no flashes ({m})', { m: e.message })); }
      }
      if (plan.shakes.length) { task.onStage(tx('Adding shakes…')); const r = await PMT.host.call('beatFx', { track: p.track, times: plan.shakes.map(ticks), kind: 'shake', amount: amt * 6, frames: 6 }); extra.push(tx('{n} shakes', { n: r.done })); }
      if (plan.pulses.length) { task.onStage(tx('Adding zoom pulses…')); const r = await PMT.host.call('beatFx', { track: p.track, times: plan.pulses.map(ticks), kind: 'pulse', amount: amt * 1.5, frames: 5 }); extra.push(tx('{n} pulses', { n: r.done })); }
      const seq = S.seq();
      PMT.history.add({ tool: 'Event recap', kind: 'place', sourceId: seq.id, sourceName: seq.name, count: res.done, removedSec: 0 });
      PMT.emit('toast', { kind: res.failed ? 'warn' : 'good', text: tx('{n} shots placed on V{v}', { n: res.done, v: p.track + 1 }) + (extra.length ? ', ' + extra.join(', ') : '') + '.' + (res.failed ? ' ' + tx('{f} could not be placed.', { f: res.failed }) : '') });
    }
  });

  /* ============================================================ music video */
  T.register({
    id: 'musicvideo', name: 'Music video', category: 'visual', icon: 'music',
    reviewFirst: true,
    summary: 'Sync every performance take to the song and switch between them on the beat',
    keywords: ['music video', 'performance', 'lip sync', 'takes', 'band', 'singer', 'playback', 'sync takes', 'switch on beat', 'multicam'],
    needs: { audio: 'spectral', ffmpeg: true }, previewHeight: 96,
    listen: (p, seq) => [musicTrack(p, seq)],
    analyzeLabel: 'Find the beat',
    analyzeHint: 'Each take is lined up with the song by its sound (the playback heard on set), stacked on its own track, then the picture switches between takes on the beat.',
    params: [
      { id: 'music', label: 'The song is on', type: 'tracks', kind: 'audio', multi: false, autoOption: true, def: 'auto', reanalyze: true },
      { id: 'bin', label: 'Takes', type: 'select', def: '', options: binOptions },
      { id: 'first', label: 'Takes go on empty tracks from', type: 'tracks', kind: 'video', multi: false, def: 0 },
      { id: 'then', label: 'Then', type: 'seg', def: 'switch', options: [{ v: 'switch', label: 'Switch on the beat' }, { v: 'stack', label: 'Only sync and stack' }] },
      { id: 'every', label: 'Switch every', type: 'seg', def: 2, when: p => p.then === 'switch', options: [{ v: 1, label: 'Bar' }, { v: 2, label: '2 bars' }, { v: 4, label: '4 bars' }] },
      { id: 'result', label: 'Unused parts', type: 'seg', def: 'disable', when: p => p.then === 'switch', options: [{ v: 'disable', label: 'Disable' }, { v: 'remove', label: 'Delete' }] },
      { id: 'minConf', label: 'Only use takes matched at least', type: 'slider', min: 0, max: 100, step: 5, unit: '%', def: 25, advanced: true }
    ],
    async analyze(run, task) {
      const p = run.p, seq = run.seq, music = musicTrack(p, seq);
      const clips = await PMT.host.call('clips', { kind: 'audio', index: music });
      if (!clips.length) throw new Error(tx('A{n} has no song on it. Place the song first.', { n: music + 1 }));
      task.onStage(tx('Finding the beat…'));
      const f = run.feat;
      const b = await PMT.analysis.dsp('beats', { fps: f.fps, flux: f.flux, low: f.low, duration: f.duration }, {});
      const bins = await PMT.host.call('bins');
      return { music, song: [clips[0].start / PMT.TICKS, clips[clips.length - 1].end / PMT.TICKS], beats: b, bins, takes: null };
    },
    plan(run) {
      const p = run.p, d = run.data, b = d.beats, off = run.feat.offset || 0;
      const per = b.beatsPerBar * (Number(p.every) || 2);
      const switches = b.times.map((t, i) => ({ t: t + off, i })).filter(x => (((x.i - b.downbeatPhase) % per) + per) % per === 0 && x.t >= d.song[0] && x.t < d.song[1]).map(x => x.t);
      if (!switches.length || switches[0] > d.song[0] + 0.05) switches.unshift(d.song[0]);
      return {
        switches, marks: switches.map(t => ({ t, color: 'var(--accent)', strong: true })),
        stats: [{ k: 'Tempo', v: Math.round(b.bpm) + ' BPM' }, { k: 'Switches', v: p.then === 'switch' ? U.fmtNum(switches.length) : '–', accent: true }],
        primary: p.then === 'switch' ? tx('Sync takes and switch') : tx('Sync and stack the takes'), canApply: true
      };
    },
    async apply(run, plan, task) {
      const p = run.p, d = run.data;
      task.onStage(tx('Collecting takes…'));
      const media = (await mediaFrom(p)).filter(m => m.path);
      const seq0 = S.seq();
      const free = (seq0.video || []).filter(t => t.index >= p.first && !t.locked && t.clips === 0).map(t => t.index);
      if (!free.length) throw new Error(tx('No empty video track from V{n} up. Add one track per take (Sequence > Add Tracks).', { n: p.first + 1 }));
      const song = run.feat, fps = song.fps, off = song.offset || 0;
      const placed = [], skipped = [];
      for (let i = 0; i < media.length; i++) {
        task.token.check();
        const m = media[i];
        if (placed.length >= free.length) { skipped.push(m.name + ' (' + tx('no track left') + ')'); continue; }
        task.onStage(tx('Listening to take {i} of {n}: {name}…', { i: i + 1, n: media.length, name: m.name }));
        task.onProgress(i / media.length);
        let lag, conf;
        if (PMT.host.demo) { lag = (d.song[0] + 1.5 + i * 0.7 - off) * fps; conf = 0.8; }
        else {
          const feat = await PMT.media.fileFeatures(m.path, { token: task.token });
          const r = await PMT.analysis.dsp('align', song.db, feat.db, { maxLag: Math.max(song.db.length, feat.db.length) });
          lag = r.lag; conf = r.confidence;
        }
        if (conf * 100 < p.minConf) { skipped.push(m.name + ' (' + tx('no match') + ')'); continue; }
        /* take frame j sounds like song frame j + lag: its media start belongs at off + lag / fps */
        let t0 = off + lag / fps, trim = 0;
        if (t0 < 0) { trim = -t0; t0 = 0; }
        const len = Math.max(0, (m.outPoint - m.inPoint) / PMT.TICKS - trim);
        if (len < 0.5) { skipped.push(m.name); continue; }
        placed.push({ m, track: free[placed.length], t0, t1: t0 + len, conf, item: { nodeId: m.nodeId, t: ticks(t0), inT: Math.round(m.inPoint + trim * PMT.TICKS), outT: m.outPoint, track: free[placed.length], kind: 'video', videoOnly: true } });
      }
      task.onProgress(null);
      if (!placed.length) throw new Error(tx('No take matched the song. Takes need the playback audible in their sound.'));
      task.onStage(tx('Placing {n} takes…', { n: placed.length }));
      await PMT.host.call('placeClips', { items: placed.map(x => x.item) });
      let switched = 0;
      if (p.then === 'switch' && placed.length > 1) {
        const tracks = placed.map(x => x.track);
        const r = await PMT.cutter.razorAt(plan.switches.concat(placed.flatMap(x => [x.t0, x.t1])), { task, label: 'Music video', tracks: { video: tracks, audio: [] }, name: S.copyName(seq0.name) });
        if (r) {
          /* rotate through takes, only choosing ones that cover the whole section */
          const sw = [];
          let k = 0;
          plan.switches.forEach((t, i) => {
            const end = plan.switches[i + 1] != null ? plan.switches[i + 1] : d.song[1];
            for (let n = 0; n < placed.length; n++) {
              const c = placed[(k + n) % placed.length];
              if (c.t0 <= t + 0.05 && c.t1 >= end - 0.05) { sw.push([ticks(t), c.track]); k = (k + n + 1) % placed.length; return; }
            }
            const any = placed.find(c => c.t0 <= t + 0.05 && c.t1 > t);
            if (any) sw.push([ticks(t), any.track]);
          });
          task.onStage(tx('Choosing the takes…'));
          await PMT.host.call('applyAngles', { switches: sw, cameras: tracks, mode: p.result === 'remove' ? 'remove' : 'disable' });
          switched = sw.length;
        }
      }
      await S.refresh();
      const seq = S.seq();
      PMT.history.add({ tool: 'Music video', kind: 'place', sourceId: seq0.id, sourceName: seq0.name, resultId: seq.id, resultName: seq.name, count: placed.length, removedSec: 0 });
      PMT.emit('toast', {
        kind: skipped.length ? 'warn' : 'good',
        text: tx('{n} takes synced to the song', { n: placed.length }) + (switched ? ', ' + tx('{s} switches', { s: switched }) : '') + '.' + (skipped.length ? ' ' + tx('Left out: {l}.', { l: skipped.slice(0, 4).join(', ') + (skipped.length > 4 ? '…' : '') }) : '')
      });
    }
  });
})(window);
