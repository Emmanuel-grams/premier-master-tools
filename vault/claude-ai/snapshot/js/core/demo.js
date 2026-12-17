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
        { index: 2, name: 'Music', clips: 2, muted: false, locked: false, targeted: false }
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
      if ((a.kind || 'video') === 'video' && (a.index || 0) === 0) {
        return [{ i: 0, name: 'A-cam_0042.mp4', start: 0, end: seq().end, inPoint: 0, outPoint: seq().end, nodeId: 'n1', mediaPath: 'demo://A-cam_0042.mp4', speed: 1, disabled: false }];
      }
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
          if (j.a.type === 'razor') { j.phase = 'done'; }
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
    importXML: (a) => api.duplicate({ name: a.name }),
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
    bindEvents: () => true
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
