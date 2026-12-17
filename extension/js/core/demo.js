/* Demo host: answers like Premiere so the panel can be explored in a plain browser.
 * Nothing here touches real media; edits are simulated on an in-memory sequence. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const T = 254016000000;
  const FT = 8475667200; /* 29.97 fps */

  const state = {
    seqs: [
      { id: 'demo-seq-1', name: 'Interview - Main edit', end: Math.round(872.4 * T), markers: [], clips: 1 },
      { id: 'demo-seq-2', name: 'B-roll selects', end: Math.round(301 * T), markers: [], clips: 18 }
    ],
    active: 'demo-seq-1',
    job: null
  };
  const seq = () => state.seqs.find(s => s.id === state.active);
  const mulberry = (x) => () => { x |= 0; x = x + 0x6D2B79F5 | 0; let t = Math.imul(x ^ x >>> 15, 1 | x); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const wait = (ms) => new Promise(r => setTimeout(r, ms));

  function info(s, tracks) {
    const o = {
      id: s.id, name: s.name, frameTicks: FT, fps: T / FT, width: 1920, height: 1080,
      end: s.end, inPoint: 0, outPoint: s.end, workArea: null, zeroPoint: 0, player: Math.round(42 * T),
      displayFormat: 103, audioRate: 48000
    };
    if (tracks) {
      o.video = [
        { index: 0, name: 'Video 1', clips: s.clips, muted: false, locked: false, targeted: true },
        { index: 1, name: 'Video 2', clips: 6, muted: false, locked: false, targeted: false },
        { index: 2, name: 'Video 3', clips: 0, muted: false, locked: false, targeted: false }
      ];
      o.audio = [
        { index: 0, name: 'Host mic', clips: s.clips, muted: false, locked: false, targeted: true },
        { index: 1, name: 'Guest mic', clips: s.clips, muted: false, locked: false, targeted: false },
        { index: 2, name: 'Music', clips: 2, muted: false, locked: false, targeted: false },
        { index: 3, name: 'Audio 4', clips: 0, muted: false, locked: false, targeted: false }
      ];
      o.selected = 0;
      o.fingerprint = s.id + '|' + s.end + '|' + s.clips;
    }
    return o;
  }

  const api = {
    ping: () => ({ version: PMT.version, app: 'demo', os: navigator.platform, qe: true }),
    context: () => ({ app: { version: 'demo' }, project: { name: 'Demo project.prproj', path: '', sequences: state.seqs.length }, sequence: info(seq(), true) }),
    fingerprint: () => { const s = seq(); return s.id + '|' + s.end + '|' + s.clips; },
    sequences: () => state.seqs.map(s => ({ id: s.id, name: s.name })),
    openSequence: (a) => { state.active = a.id; PMT.emit('host:sequenceChanged'); return info(seq()); },
    duplicate: (a) => {
      const s = seq();
      const c = Object.assign({}, s, { id: 'demo-seq-' + (state.seqs.length + 1) + '-' + Date.now().toString(36), name: a.name || s.name + ' Copy', markers: s.markers.slice() });
      state.seqs.push(c); state.active = c.id;
      PMT.emit('host:sequenceChanged');
      return info(c);
    },
    deleteSequence: (a) => { state.seqs = state.seqs.filter(s => s.id !== a.id); if (!seq()) state.active = state.seqs[0].id; return true; },
    setPlayer: () => true,
    setInOut: () => true,
    clips: (a) => {
      const kind = a.kind || 'video', idx = a.index || 0, s = seq();
      if ((kind === 'video' && idx === 0) || (kind === 'audio' && idx < 2)) {
        /* the sequence's clips, cut into s.clips parts */
        const n = Math.max(1, s.clips), rnd = mulberry(n * 13 + idx), cuts = [0];
        for (let i = 1; i < n; i++) cuts.push(Math.round((i + (rnd() - 0.5) * 0.6) * s.end / n / FT) * FT);
        cuts.push(s.end);
        const name = kind === 'video' ? 'A-cam_0042.mp4' : (idx ? 'Guest_mic.wav' : 'Host_mic.wav');
        return cuts.slice(0, -1).map((c, i) => ({ i, name, start: c, end: cuts[i + 1], inPoint: c + i * 40 * FT, outPoint: cuts[i + 1] + i * 40 * FT, nodeId: 'n' + kind + idx, mediaPath: 'demo://' + name, speed: 1, disabled: false }));
      }
      if (kind === 'audio' && idx === 2) return [{ i: 0, name: 'Bright morning.mp3', start: 0, end: Math.min(s.end, Math.round(214 * T)), inPoint: 0, outPoint: Math.min(s.end, Math.round(214 * T)), nodeId: 'nmusic', mediaPath: 'demo://Bright morning.mp3', speed: 1, disabled: false }];
      return [];
    },
    selection: () => [],
    findWavPreset: () => 'demo://WAV_Mono_16bit_16kHz.epr',
    renderAudio: async (a) => { await wait(600); return { path: 'demo://' + (a.tracks ? 'tracks-' + a.tracks.join('-') : 'mix') + '.wav', offsetTicks: 0, end: seq().end, preset: 'demo' }; },
    jobStart: (a) => {
      const razors = (a.ranges ? a.ranges.length * 2 : (a.times || []).length) * Math.max(1, (a.video || []).length + (a.audio || []).length);
      state.job = { a, total: razors, done: 0, phase: 'razor', stats: { razors: 0, removed: 0, moved: 0, skipped: 0 } };
      return { razors, boundaries: razors };
    },
    jobStep: async () => {
      const j = state.job;
      await wait(120);
      if (!j) return { phase: 'none', finished: true };
      if (j.phase === 'razor') {
        j.done = Math.min(j.total, j.done + Math.max(8, Math.ceil(j.total / 6)));
        j.stats.razors = j.done;
        if (j.done >= j.total) {
          if (j.a.type === 'razor') { j.phase = 'done'; seq().clips += (j.a.times || []).length; }
          else { j.phase = 'remove'; j.total = (j.a.ranges || []).length * 2; j.done = 0; }
        }
      } else if (j.phase === 'remove') {
        j.done = Math.min(j.total, j.done + Math.max(8, Math.ceil(j.total / 4)));
        j.stats.removed = j.done;
        if (j.done >= j.total) { j.phase = (j.a.mode === 'ripple') ? 'shift' : 'done'; j.done = 0; }
      } else if (j.phase === 'shift') {
        j.done = Math.min(j.total, j.done + Math.max(8, Math.ceil(j.total / 4)));
        j.stats.moved = j.done;
        if (j.done >= j.total) {
          j.phase = 'done';
          const removed = (j.a.ranges || []).reduce((s, r) => s + (r[1] - r[0]), 0);
          seq().end = Math.max(FT, seq().end - removed);
          seq().clips += (j.a.ranges || []).length;
        }
      }
      const st = { phase: j.phase, done: j.done, total: j.total, finished: j.phase === 'done', stats: j.stats, ms: 0 };
      if (j.phase === 'done') state.job = null;
      return st;
    },
    jobCancel: () => { state.job = null; return true; },
    applyAngles: (a) => ({ changed: (a.switches || []).length * (a.cameras || []).length }),
    zoom: async (a) => { await wait(200); return { done: (a.items || []).length, skipped: 0 }; },
    alternateScale: () => ({ done: 40 }),
    kenBurns: () => ({ done: 0 }),
    volumeKeys: (a) => ({ keys: (a.keys || []).length }),
    clipLevels: (a) => ({ done: (a.items || []).length }),
    gainClips: (a) => ({ done: a.all != null ? 6 : (a.items || []).length, keyframed: 0 }),
    addMarkers: (a) => { seq().markers.push(...(a.markers || [])); return { done: (a.markers || []).length }; },
    getMarkers: () => seq().markers.map(m => ({ t: m.t, end: m.t + (m.dur || 0), name: m.name || '', comment: m.comment || '', type: m.type || 'Comment', color: m.color || 0 })),
    clearMarkers: (a) => { const before = seq().markers.length; seq().markers = seq().markers.filter(m => !(a.all || (a.prefix && String(m.comment || '').startsWith(a.prefix)))); return { removed: before - seq().markers.length }; },
    importFiles: (a) => (a.paths || []).map((p, i) => ({ path: p, nodeId: 'imp-' + i, name: String(p).split(/[\\/]/).pop() })),
    binItems: () => ['City_dusk.mp4', 'Coffee_pour.mov', 'Laptop_typing.mp4', 'Crowd_cheer.mp4', 'Drone_coast.mp4', 'Hands_closeup.mov', 'Sunrise_timelapse.mp4', 'Team_meeting.mp4']
      .map((n, i) => ({ nodeId: 'bin-' + i, name: n, path: 'demo://' + n, isSequence: false, inPoint: 0, outPoint: Math.round((8 + i * 3) * T), type: 1 })),
    bins: () => [{ nodeId: 'b1', name: 'B-roll', path: 'B-roll', items: 8 }, { nodeId: 'b2', name: 'SFX', path: 'SFX', items: 12 }, { nodeId: 'b3', name: 'Music', path: 'Music', items: 3 }],
    placeClips: async (a) => { await wait(150); return { done: (a.items || []).length, failed: 0 }; },
    captionsFromSrt: () => ({ track: true, nodeId: 'cap-1' }),
    placeMogrt: async (a) => { await wait(200); return { done: (a.items || []).length, failed: 0 }; },
    exportXML: (a) => ({ path: a.path, id: seq().id, name: seq().name }),
    /* the demo can't read the XML: the copy just counts as cut, so later tools see a cut timeline */
    importXML: (a) => { const r = api.duplicate({ name: a.name }); const c = state.seqs.find(x => x.id === r.id); c.clips = Math.max(c.clips || 1, a.cuts || 40); return info(c); },
    subsequence: (a) => { const s = seq(); const c = Object.assign({}, s, { id: 'demo-sub-' + Date.now().toString(36), name: a.name || 'Subsequence', end: a.outTicks - a.inTicks, markers: [] }); state.seqs.push(c); return info(c); },
    autoReframe: (a) => { const s = seq(); const c = Object.assign({}, s, { id: 'demo-rf-' + Date.now().toString(36), name: a.name || s.name + ' 9x16', markers: [] }); state.seqs.push(c); return info(c); },
    reframeFill: () => ({ done: 3 }),
    sceneDetect: () => true,
    removeEmptyTracks: () => true,
    deleteDisabled: () => ({ removed: 0 }),
    commonGaps: () => ({ gaps: [], end: seq().end }),
    organizeProject: () => ({ moved: 14, counts: { Footage: 8, Audio: 4, Sequences: 2 } }),
    renameClips: () => ({ renamed: 12 }),
    queueExport: () => ({ job: 'demo-job' }),
    exportFrame: (a) => ({ path: a.path }),
    bindEvents: () => true,
    /* editing helpers */
    moveClips: async (a) => { await wait(120); return { done: (a.moves || []).length, failed: 0 }; },
    removeClips: (a) => ({ done: (a.items || []).length }),
    speedRanges: async (a) => {
      await wait(300);
      const k = a.speed || 2, saved = (a.ranges || []).reduce((t, r) => t + (r[1] - r[0]) * (1 - 1 / k), 0);
      seq().end = Math.max(FT, Math.round(seq().end - saved));
      return { changed: (a.ranges || []).length * ((a.video || []).length + (a.audio || []).length), failed: 0, removed: 0, moved: 20, saved, unit: 1 };
    },
    jlCuts: async (a) => { await wait(150); return { done: (a.items || []).length * Math.max(1, (a.tracks || []).length), failed: 0 }; },
    addTransitions: async (a) => { await wait(150); return { done: (a.times && a.times.length ? a.times.length : Math.max(0, seq().clips - 1)) * Math.max(1, (a.tracks || []).length), failed: 0, transition: (a.names || [])[0] || '' }; },
    edgeFades: (a) => ({ done: Math.max(1, seq().clips) * Math.max(1, (a.tracks || []).length), keyframed: 0 }),
    muteRanges: (a) => ({ done: (a.ranges || []).length }),
    audioEffects: async (a) => { await wait(200); const n = Math.max(1, seq().clips) * Math.max(1, (a.tracks || []).length); return { added: n * (a.effects || []).length, clips: n, missing: [] }; },
    easeKeys: async () => { await wait(150); return { keys: 64, params: 18, clips: 12 }; },
    styleStats: () => {
      const s = seq(), rnd = mulberry(7), v1 = [], v2 = [], a3 = [];
      let t = 0;
      while (t < s.end) { const len = Math.round((1.5 + rnd() * 5) * T); v1.push([t, Math.min(s.end, t + len), rnd() < 0.35 ? 2 : 0]); t += len; }
      for (let b = 6 * T; b < s.end - 4 * T; b += Math.round((14 + rnd() * 10) * T)) v2.push([b, b + Math.round(3 * T), 0]);
      a3.push([0, s.end]);
      return { info: info(s), video: [{ index: 0, name: 'Video 1', clips: v1 }, { index: 1, name: 'Video 2', clips: v2 }, { index: 2, name: 'Video 3', clips: [] }], audio: [{ index: 0, name: 'Host mic', clips: v1.map(c => [c[0], c[1]]) }, { index: 1, name: 'Guest mic', clips: [] }, { index: 2, name: 'Music', clips: a3 }], markers: s.markers.length };
    },
    stackBands: async (a) => { await wait(250); return { done: (a.bands || []).length * Math.max(1, seq().clips), noCrop: 0 }; },
    beatFx: async (a) => { await wait(150); return { done: (a.times || []).length }; },
    itemRange: () => true,
    subclip: (a) => ({ nodeId: 'sub-' + Date.now().toString(36), name: a.name, path: '', isSequence: false, inPoint: a.inT, outPoint: a.outT, type: 1 }),
    labelItems: (a) => ({ done: (a.nodeIds || []).length }),
    listMedia: () => ['A-cam_0042.mp4', 'B-cam_0042.mp4', 'City_dusk.mp4', 'Drone_coast.mp4'].map((n, i) => ({ nodeId: 'm' + i, name: n, path: 'demo://' + n, canProxy: true, hasProxy: i === 3 })),
    proxyPresets: () => [{ path: 'demo://H.264 Low Resolution Proxy.epr', name: 'H.264 Low Resolution Proxy' }, { path: 'demo://ProRes Low Resolution Proxy.epr', name: 'ProRes Low Resolution Proxy' }],
    makeProxies: (a) => ({ jobs: (a.items || []).length, failed: 0 }),
    attachProxy: () => true,
    trackEnds: () => { const e = seq().end; return { video: [e, Math.round(e * 0.9), 0], audio: [e, e, Math.min(e, Math.round(214 * T))] }; },
    enableProxies: (a) => { if (typeof a.on === 'boolean') state.proxies = a.on; return { on: !!state.proxies }; }
  };

  PMT.demoHost = {
    call: async (name, args) => {
      await wait(30);
      const fn = api[name];
      if (!fn) throw new Error('Demo host has no "' + name + '".');
      return fn(args);
    }
  };
})(window);
