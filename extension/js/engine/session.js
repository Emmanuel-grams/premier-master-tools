/* Session: the active sequence, one-at-a-time tasks with progress and Stop,
 * transcripts kept per sequence, the history of edits, and the cut engine that
 * turns removal ranges into a real edit (native razor jobs or the XML rebuild). */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const R = PMT.ranges;

  /* ------------------------------------------------------------ context */
  const S = PMT.session = { ctx: null, refreshing: null };

  S.refresh = async function () {
    if (S.refreshing) return S.refreshing;
    S.refreshing = (async () => {
      try {
        const ctx = await PMT.host.call('context', {}, { timeout: 20000 });
        const prevId = S.ctx && S.ctx.sequence ? S.ctx.sequence.id : null;
        const prevFp = S.ctx && S.ctx.sequence ? S.ctx.sequence.fingerprint : null;
        S.ctx = ctx;
        const seq = ctx.sequence;
        PMT.emit('context', { ctx, changedSequence: (seq ? seq.id : null) !== prevId, changedContent: seq && seq.fingerprint !== prevFp });
        return ctx;
      } finally { S.refreshing = null; }
    })();
    return S.refreshing;
  };
  S.seq = () => (S.ctx && S.ctx.sequence) || null;
  S.requireSeq = async function () {
    const ctx = await S.refresh();
    if (!ctx.sequence) throw new Error('Open a sequence in the Timeline first.');
    return ctx.sequence;
  };
  S.frameSec = () => { const s = S.seq(); return s ? s.frameTicks / PMT.TICKS : 1 / 30; };
  S.duration = () => { const s = S.seq(); return s ? s.end / PMT.TICKS : 0; };

  /* Analysis range in seconds: [from, to] on the sequence. */
  S.rangeSec = function (seq, range) {
    seq = seq || S.seq();
    const end = seq.end / PMT.TICKS;
    range = range || PMT.store.get('editing.range');
    if (range === 'inout' && seq.outPoint > seq.inPoint) return [seq.inPoint / PMT.TICKS, Math.min(end, seq.outPoint / PMT.TICKS)];
    if (range === 'workarea' && seq.workArea) return [seq.workArea[0] / PMT.TICKS, seq.workArea[1] / PMT.TICKS];
    return [0, end];
  };

  /* Tracks the edit should touch, as { video: [i], audio: [i] }. */
  S.editTracks = function (seq, which) {
    seq = seq || S.seq();
    which = which || PMT.store.get('editing.cutTracks');
    const pick = (list) => (list || []).filter(t => !t.locked && (which !== 'targeted' || t.targeted)).map(t => t.index);
    let v = pick(seq.video), a = pick(seq.audio);
    if (which === 'targeted' && !v.length && !a.length) { v = (seq.video || []).filter(t => !t.locked).map(t => t.index); a = (seq.audio || []).filter(t => !t.locked).map(t => t.index); }
    return { video: v, audio: a };
  };

  /* -------------------------------------------------------------- tasks */
  /* One long task at a time. The status bar shows its stage and progress and offers Stop. */
  const T = PMT.tasks = { current: null };
  T.run = async function (label, fn, opts = {}) {
    if (T.current) {
      if (opts.queue === false) throw new Error(T.current.label + ' is still running. Wait for it or press Stop.');
      PMT.emit('toast', { kind: 'warn', text: T.current.label + ' is still running. Wait for it or press Stop.' });
      return null;
    }
    const token = U.cancelToken();
    const task = {
      label, token, stage: '', progress: null, started: Date.now(),
      stage$(text) { task.stage = text; PMT.emit('task:update', task); },
      progress$(p) { task.progress = p == null ? null : U.clamp(p, 0, 1); PMT.emit('task:update', task); }
    };
    task.onStage = task.stage$; task.onProgress = U.throttle(task.progress$, 60);
    T.current = task;
    PMT.emit('task:start', task);
    try {
      const res = await fn(task);
      return res;
    } catch (e) {
      if (e && e.cancelled) { PMT.emit('toast', { kind: 'info', text: (opts.stoppedText || label + ' stopped.') }); return null; }
      PMT.log('task failed', label, e && e.stack ? e.stack : e);
      PMT.emit('toast', { kind: 'bad', text: (e && e.message) || String(e), sticky: true });
      if (opts.rethrow) throw e;
      return null;
    } finally {
      T.current = null;
      PMT.emit('task:end', task);
    }
  };
  T.stop = function () {
    if (!T.current) return;
    T.current.token.cancel('user');
    T.current.stage$('Stopping…');
  };

  /* -------------------------------------------------------- transcripts */
  /* Kept in memory and saved per sequence, so a transcript is made once. */
  const transcripts = new Map();
  const trDir = () => { const d = U.dataDir(); if (!d) return null; const p = PMT.node.path.join(d, 'transcripts'); try { PMT.node.fs.mkdirSync(p, { recursive: true }); } catch (e) { /* ignore */ } return p; };
  const trFile = (seqId) => { const d = trDir(); return d ? PMT.node.path.join(d, U.safeName(seqId) + '.json') : null; };

  S.getTranscript = function (seq) {
    seq = seq || S.seq();
    if (!seq) return null;
    if (transcripts.has(seq.id)) return transcripts.get(seq.id);
    const f = trFile(seq.id);
    if (f && U.exists(f)) {
      try {
        const obj = JSON.parse(PMT.node.fs.readFileSync(f, 'utf8'));
        transcripts.set(seq.id, obj);
        return obj;
      } catch (e) { PMT.log('transcript read failed', e.message); }
    }
    return null;
  };
  S.setTranscript = function (seq, tr) {
    seq = seq || S.seq();
    if (!seq) return;
    const obj = Object.assign({}, tr, { seqId: seq.id, seqName: seq.name, fingerprint: seq.fingerprint || null, saved: Date.now() });
    transcripts.set(seq.id, obj);
    const f = trFile(seq.id);
    if (f) { try { PMT.node.fs.writeFileSync(f, JSON.stringify(obj), 'utf8'); } catch (e) { PMT.log('transcript write failed', e.message); } }
    PMT.emit('transcript:changed', { seqId: seq.id });
  };
  S.clearTranscript = function (seq) {
    seq = seq || S.seq();
    if (!seq) return;
    transcripts.delete(seq.id);
    const f = trFile(seq.id);
    if (f) { try { PMT.node.fs.unlinkSync(f); } catch (e) { /* ignore */ } }
    PMT.emit('transcript:changed', { seqId: seq.id });
  };
  /* Name for a copy: "Talk - PMT", then "Talk - PMT 2", "Talk - PMT 3" (never "Talk - PMT - PMT"). */
  S.copyName = function (name) {
    const suffix = PMT.store.get('editing.copySuffix') || ' - PMT';
    const esc = suffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp('^(.*?)' + esc + '(?: (\\d+))?$').exec(name || '');
    return m ? m[1] + suffix + ' ' + ((Number(m[2]) || 1) + 1) : (name || 'Sequence') + suffix;
  };
  /* Saved transcripts on disk: count and size, and forgetting them all. */
  S.transcriptsInfo = function () {
    const d = trDir();
    if (!d) return { count: transcripts.size, bytes: 0 };
    let count = 0, bytes = 0;
    try { for (const f of PMT.node.fs.readdirSync(d)) if (/\.json$/i.test(f)) { count++; try { bytes += PMT.node.fs.statSync(PMT.node.path.join(d, f)).size; } catch (e) { /* ignore */ } } } catch (e) { /* ignore */ }
    return { count, bytes, dir: d };
  };
  S.clearAllTranscripts = function () {
    const ids = [...transcripts.keys()];
    transcripts.clear();
    const d = trDir();
    if (d) { try { for (const f of PMT.node.fs.readdirSync(d)) if (/\.json$/i.test(f)) { try { PMT.node.fs.unlinkSync(PMT.node.path.join(d, f)); } catch (e) { /* ignore */ } } } catch (e) { /* ignore */ } }
    ids.forEach(id => PMT.emit('transcript:changed', { seqId: id }));
    if (!ids.length) PMT.emit('transcript:changed', {});
  };
  /* True when the timeline changed after the transcript was made. */
  S.transcriptStale = function (seq) {
    seq = seq || S.seq();
    const tr = S.getTranscript(seq);
    return !!(tr && tr.fingerprint && seq && seq.fingerprint && tr.fingerprint !== seq.fingerprint);
  };
  /* Get the transcript, making it if needed. */
  /* Get the transcript, making it if needed. */
  S.ensureTranscript = async function (task, opts = {}) {
    const seq = await S.requireSeq();
    let tr = S.getTranscript(seq);
    if (tr && !opts.force) return tr;
    if (PMT.store.get('engines.transcriber') === 'import' && !PMT.host.demo) {
      throw new Error('This needs a transcript. Import one in Text > Transcribe, or pick a speech-to-text engine in Settings > Engines.');
    }
    task.onStage('Transcribing…');
    tr = await PMT.transcribe.run(seq, { token: task.token, onStage: task.onStage, onProgress: task.onProgress, tracks: opts.tracks || null });
    S.setTranscript(seq, tr);
    return S.getTranscript(seq);
  };

  /* ------------------------------------------------------------ history */
  const H = PMT.history = { items: [] };
  const histFile = () => { const d = U.dataDir(); return d ? PMT.node.path.join(d, 'history.json') : null; };
  H.load = function () {
    const f = histFile();
    try {
      if (f && U.exists(f)) H.items = JSON.parse(PMT.node.fs.readFileSync(f, 'utf8')) || [];
      else if (!PMT.node) H.items = JSON.parse(root.localStorage.getItem('pmt.history') || '[]');
    } catch (e) { H.items = []; }
  };
  const saveHist = U.debounce(() => {
    const text = JSON.stringify(H.items.slice(0, 60));
    try { const f = histFile(); if (f) PMT.node.fs.writeFileSync(f, text, 'utf8'); else if (!PMT.node) root.localStorage.setItem('pmt.history', text); } catch (e) { /* ignore */ }
  }, 300);
  H.add = function (entry) {
    entry.id = U.uid('h');
    entry.time = Date.now();
    H.items.unshift(entry);
    if (H.items.length > 60) H.items.length = 60;
    saveHist();
    PMT.emit('history:changed');
    return entry;
  };
  H.clear = function () { H.items = []; saveHist(); PMT.emit('history:changed'); };

  /* ---------------------------------------------------------------- cut */
  const C = PMT.cutter = {};

  /*
   * Apply removal ranges (seconds on the sequence) to the active sequence.
   * o: { removals, mode: 'ripple'|'lift'|'disable'|'label'|'markers', label (tool name for history),
   *      tracks: {video, audio} (default from settings), method: 'auto'|'native'|'xml', task }
   * Returns { seq (result), source, removedSec, count, method } or null when nothing to do.
   */
  C.apply = async function (o) {
    const task = o.task;
    const seq = await S.requireSeq();
    const mode = o.mode || 'ripple';
    const tag = PMT.store.get('editing.markerTag') || '[PMT]';
    const removals = R.normalize(R.clamp(o.removals || [], 0, seq.end / PMT.TICKS));
    if (!removals.length) { PMT.emit('toast', { kind: 'info', text: 'Nothing to cut with these settings.' }); return null; }
    const ticks = R.toTicks(removals, seq.frameTicks, 0);
    if (!ticks.length) { PMT.emit('toast', { kind: 'info', text: 'Every cut is shorter than one frame. Nothing changed.' }); return null; }
    const removedSec = ticks.reduce((s, r) => s + (r[1] - r[0]), 0) / PMT.TICKS;

    if (mode === 'markers') {
      task.onStage('Adding markers…');
      const markers = ticks.map((r, i) => ({ t: r[0], dur: r[1] - r[0], name: o.label || 'Cut', comment: tag + ' ' + ((removals[i] && removals[i].reasons) ? removals[i].reasons.join(', ') : 'cut'), color: 1 }));
      await PMT.host.call('addMarkers', { markers });
      H.add({ tool: o.label || 'Cut', kind: 'markers', sourceId: seq.id, sourceName: seq.name, count: markers.length, removedSec: 0 });
      return { seq, source: seq, removedSec: 0, count: markers.length, method: 'markers' };
    }

    const tracks = o.tracks || S.editTracks(seq);
    if (!tracks.video.length && !tracks.audio.length) throw new Error('Every track is locked. Unlock the tracks to cut.');
    const nTracks = tracks.video.length + tracks.audio.length;
    let method = o.method || PMT.store.get('editing.cutMethod') || 'auto';
    if (mode === 'label') method = 'native';
    if (method === 'auto') method = (ticks.length * 2 * nTracks > (PMT.store.get('editing.xmlThreshold') || 150)) ? 'xml' : 'native';
    const copyName = (o.name || S.copyName(seq.name));

    let result;
    if (method === 'xml') result = await viaXml(seq, ticks, mode, tracks, copyName, task);
    else result = await viaNative(seq, ticks, mode, tracks, copyName, task);

    /* carry the transcript over to the new timeline */
    /* (also when the cut happened in place: same id, new content) */
    const tr = S.getTranscript(seq);
    await S.refresh();
    const now = S.seq();
    if (tr && result && result.id) {
      const moved = mode === 'ripple' ? PMT.transcript.remap(tr, ticks.map(r => [r[0] / PMT.TICKS, r[1] / PMT.TICKS])) : tr;
      S.setTranscript(now && now.id === result.id ? now : { id: result.id, name: result.name, fingerprint: null }, moved);
    }
    const openResult = o.open != null ? o.open : PMT.store.get('editing.openResult') !== false;
    if (!openResult && now && now.id !== seq.id) { await PMT.host.call('openSequence', { id: seq.id }); await S.refresh(); }

    const entry = H.add({
      tool: o.label || 'Cut', kind: 'cut', mode, method, sourceId: seq.id, sourceName: seq.name,
      resultId: result.id, resultName: result.name, count: ticks.length, removedSec: mode === 'ripple' ? removedSec : 0
    });
    PMT.emit('edit:applied', { entry });
    return { seq: result, source: seq, removedSec, count: ticks.length, method, entry };
  };

  async function viaNative(seq, ticks, mode, tracks, copyName, task) {
    let target = seq;
    if (PMT.store.get('editing.workOnCopy') !== false) {
      task.onStage('Duplicating the sequence…');
      target = await PMT.host.call('duplicate', { id: seq.id, name: copyName });
    }
    task.token.check();
    const start = await PMT.host.call('jobStart', { type: 'cut', ranges: ticks, mode, video: tracks.video, audio: tracks.audio });
    PMT.log('job', start);
    const phaseText = { razor: 'Cutting', collect: 'Finding pieces', remove: mode === 'disable' ? 'Disabling pieces' : 'Removing pieces', shiftCollect: 'Closing gaps', shift: 'Closing gaps', done: 'Done' };
    let st;
    try {
      for (; ;) {
        if (task.token.cancelled) { await PMT.host.call('jobCancel'); task.token.check(); }
        st = await PMT.host.call('jobStep', { budget: 900 });
        task.onStage((phaseText[st.phase] || st.phase) + (st.total ? ' ' + U.fmtNum(st.done) + ' of ' + U.fmtNum(st.total) : '') + '…');
        const order = ['razor', 'collect', 'remove', 'shiftCollect', 'shift', 'done'];
        const base = order.indexOf(st.phase) / (order.length - 1);
        task.onProgress(Math.min(1, base + (st.total ? (st.done / st.total) / (order.length - 1) : 0)));
        if (st.finished) break;
      }
    } catch (e) {
      if (e.cancelled && target.id !== seq.id) e.message = 'Stopped. "' + target.name + '" is only partly edited; the original is unchanged.';
      throw e;
    }
    if (st && st.stats && st.stats.skipped) PMT.log('job skipped', st.stats.skipped);
    return target;
  }

  async function viaXml(seq, ticks, mode, tracks, copyName, task) {
    if (!PMT.node && !PMT.host.demo) throw new Error('The XML method needs the panel to run inside Premiere.');
    if (PMT.host.demo) {
      task.onStage('Rebuilding the sequence (demo)…');
      for (let i = 1; i <= 5; i++) { await U.sleep(90); task.onProgress(i / 5); task.token.check(); }
      return PMT.host.call('importXML', { name: copyName, cuts: ticks.length + 1 });
    }
    const fs = PMT.node.fs;
    const src = U.tempFile('pmt-src-' + Date.now().toString(36) + '.xml');
    task.onStage('Premiere is exporting the sequence…');
    task.onProgress(0.1);
    await PMT.host.call('exportXML', { id: seq.id, path: src });
    task.token.check();
    task.onStage('Rebuilding the cut…');
    task.onProgress(0.35);
    const xml = await U.readText(src);
    const frames = ticks.map(r => [Math.round(r[0] / seq.frameTicks), Math.round(r[1] / seq.frameTicks)]);
    const out = PMT.xmeml.cut(xml, { removals: frames, mode: mode === 'lift' ? 'lift' : (mode === 'disable' ? 'disable' : 'ripple'), video: tracks.video, audio: tracks.audio, name: copyName });
    if (out.warnings.length) PMT.emit('toast', { kind: 'warn', text: out.warnings.join(' ') });
    const dst = U.tempFile(U.safeName(copyName) + '.xml');
    fs.writeFileSync(dst, out.xml, 'utf8');
    task.token.check();
    task.onStage('Premiere is importing the new sequence…');
    task.onProgress(0.7);
    let made;
    try {
      made = await PMT.host.call('importXML', { path: dst, name: copyName, binName: 'PMT sequences', open: true });
    } finally {
      try { fs.unlinkSync(src); } catch (e) { /* ignore */ }
      try { fs.unlinkSync(dst); } catch (e) { /* ignore */ }
    }
    task.onProgress(1);
    return made;
  }

  /* Razor every unlocked (or given) track at these times (seconds). */
  C.razorAt = async function (times, o) {
    const task = o.task;
    const seq = await S.requireSeq();
    const ft = seq.frameTicks;
    const list = [...new Set(times.map(t => Math.round(t * PMT.TICKS / ft) * ft))].filter(t => t > 0 && t < seq.end).sort((a, b) => a - b);
    if (!list.length) { PMT.emit('toast', { kind: 'info', text: 'No cut points in range.' }); return null; }
    let target = seq;
    if (o.copy !== false && PMT.store.get('editing.workOnCopy') !== false) {
      task.onStage('Duplicating the sequence…');
      target = await PMT.host.call('duplicate', { id: seq.id, name: o.name || S.copyName(seq.name) });
    }
    const tracks = o.tracks || S.editTracks(seq);
    await PMT.host.call('jobStart', { type: 'razor', times: list, video: tracks.video, audio: tracks.audio });
    for (; ;) {
      if (task.token.cancelled) { await PMT.host.call('jobCancel'); task.token.check(); }
      const st = await PMT.host.call('jobStep', { budget: 900 });
      task.onStage('Cutting ' + U.fmtNum(st.done || 0) + ' of ' + U.fmtNum(st.total || list.length) + '…');
      task.onProgress(st.total ? st.done / st.total : null);
      if (st.finished) break;
    }
    H.add({ tool: o.label || 'Razor', kind: 'razor', sourceId: seq.id, sourceName: seq.name, resultId: target.id, resultName: target.name, count: list.length, removedSec: 0 });
    await S.refresh();
    return { seq: target, count: list.length };
  };

  /* Markers helper with the PMT tag so they can be cleared later. */
  C.markers = async function (list, o = {}) {
    const tag = PMT.store.get('editing.markerTag') || '[PMT]';
    if (o.replace) await PMT.host.call('clearMarkers', { prefix: tag + (o.group ? ' ' + o.group : '') });
    const markers = list.map(m => Object.assign({}, m, { t: Math.round(m.t * PMT.TICKS), dur: m.dur ? Math.round(m.dur * PMT.TICKS) : 0, comment: tag + (o.group ? ' ' + o.group : '') + (m.comment ? ' ' + m.comment : '') }));
    const r = await PMT.host.call('addMarkers', { markers });
    return r.done;
  };

  /* Go back to the sequence an edit came from. */
  C.backToOriginal = async function (entry) {
    await PMT.host.call('openSequence', { id: entry.sourceId });
    await S.refresh();
  };
  C.deleteResult = async function (entry) {
    if (!entry.resultId || entry.resultId === entry.sourceId) return false;
    const ok = await PMT.host.call('deleteSequence', { id: entry.resultId });
    await S.refresh();
    return ok;
  };
})(window);
