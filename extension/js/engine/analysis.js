/* Audio analysis orchestration:
 * Premiere renders the sequence audio (16 kHz mono WAV) -> streamed into the worker ->
 * compact features (100 per second) -> cached per sequence, range and tracks.
 * Changing a threshold afterwards re-plans instantly from the cached features. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const A = PMT.analysis = {};

  /* ------------------------------------------------------------ worker */
  let worker = null, workerBroken = false, nextId = 1;
  const pending = new Map();
  function getWorker() {
    if (workerBroken) return null;
    if (worker) return worker;
    try {
      worker = new Worker('js/engine/worker.js');
      worker.onmessage = (ev) => {
        const m = ev.data;
        const p = pending.get(m.id);
        if (!p) return;
        if (m.ack !== undefined) { if (p.onAck) p.onAck(m.ack); return; }
        if (m.result === undefined && m.ok && !p.wantsResult) { p.resolve(true); pending.delete(m.id); return; }
        pending.delete(m.id);
        if (m.ok) p.resolve(m.result); else p.reject(new Error(m.error));
      };
      worker.onerror = (e) => {
        PMT.log('worker failed; analysing on the main thread', e.message || '');
        workerBroken = true;
        try { worker.terminate(); } catch (x) { /* ignore */ }
        worker = null;
        for (const p of pending.values()) p.reject(new Error('worker-failed'));
        pending.clear();
      };
    } catch (e) { workerBroken = true; worker = null; }
    return worker;
  }
  function post(msg, transfer, wantsResult) {
    const w = getWorker();
    if (!w) return Promise.reject(new Error('worker-failed'));
    const id = msg.id || nextId++;
    msg.id = id;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject, wantsResult });
      w.postMessage(msg, transfer || []);
    });
  }

  /* Call a DSP function in the worker, or inline if workers are unavailable. */
  A.dsp = async function (fn, ...args) {
    if (!workerBroken) {
      try { return await post({ cmd: 'call', fn, args }, [], true); }
      catch (e) { if (e.message !== 'worker-failed') throw e; }
    }
    return PMT.dsp[fn](...args);
  };

  /* Extract features from a WAV file. */
  A.extractFile = async function (path, { spectral = false, token, onProgress } = {}) {
    const header = await PMT.wav.readHeader(path);
    const useWorker = !workerBroken && getWorker();
    let ex = null, id = 0;
    if (useWorker) {
      id = nextId++;
      await post({ cmd: 'begin', id, sampleRate: header.sampleRate, spectral, expectedSeconds: header.duration });
    } else {
      ex = PMT.dsp.createExtractor(header.sampleRate, { spectral, expectedSeconds: header.duration });
    }
    let lastUi = 0, inflight = 0, wake = null;
    if (useWorker) {
      /* Back-pressure: keep at most a few chunks queued in the worker so memory stays low. */
      pending.set(id, { onAck: () => { inflight--; if (wake) { const w = wake; wake = null; w(); } }, resolve() { }, reject() { } });
    }
    await PMT.wav.stream(path, async (mono, done, total) => {
      if (token) token.check();
      if (useWorker) {
        while (inflight >= 4 && !workerBroken) await new Promise(r => { wake = r; setTimeout(r, 500); });
        if (workerBroken) throw new Error('The analysis worker stopped. Try again.');
        inflight++;
        worker.postMessage({ cmd: 'push', id, samples: mono, seq: done }, [mono.buffer]);
      } else { ex.push(mono); await U.sleep(0); }
      const now = Date.now();
      if (onProgress && now - lastUi > 120) { lastUi = now; onProgress(done / total); }
    }, { token });
    let feat;
    if (useWorker) feat = await post({ cmd: 'finish', id }, [], true);
    else feat = ex.finish();
    if (onProgress) onProgress(1);
    return feat;
  };

  /* ------------------------------------------------------------- cache */
  const cache = new Map(); /* key -> features */
  const MAX_CACHE = 8;
  function remember(key, feat) {
    cache.delete(key);
    cache.set(key, feat);
    while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
  }
  A.clearCache = () => cache.clear();
  A.cacheInfo = () => {
    let bytes = 0;
    for (const f of cache.values()) for (const k of ['db', 'peak', 'kms', 'flux', 'low', 'voice']) if (f[k]) bytes += f[k].byteLength;
    return { entries: cache.size, bytes };
  };

  /*
   * Features for the active sequence.
   * opts: { range: 'entire'|'inout'|'workarea', tracks: [audio track indices] | null, spectral, token, onProgress, onStage, force }
   */
  A.sequenceFeatures = async function (ctxSeq, opts = {}) {
    if (!ctxSeq) throw new Error('No sequence is open. Open a sequence in the Timeline first.');
    const range = opts.range || 'entire';
    const tracks = opts.tracks && opts.tracks.length ? opts.tracks.slice().sort((a, b) => a - b) : null;
    const base = [ctxSeq.id, ctxSeq.fingerprint || ctxSeq.end, range, range === 'inout' ? ctxSeq.inPoint + '-' + ctxSeq.outPoint : '', tracks ? tracks.join('.') : 'mix'].join('|');
    if (!opts.force) {
      const hit = cache.get(base + '|S') || (!opts.spectral ? cache.get(base + '|N') : null);
      if (hit) return hit;
    }
    const key = base + (opts.spectral ? '|S' : '|N');
    let feat;
    if (PMT.host.demo) {
      if (opts.onStage) opts.onStage('Rendering audio (demo)…');
      await U.sleep(300);
      feat = A.demoFeatures(ctxSeq, tracks, opts.spectral);
      feat.offset = 0;
    } else {
      const file = U.tempFile('pmt-' + U.safeName(ctxSeq.id).slice(0, 24) + '-' + (tracks ? tracks.join('-') : 'mix') + '-' + Date.now().toString(36) + '.wav');
      if (opts.onStage) opts.onStage(tracks ? 'Premiere is rendering ' + tracks.map(t => 'A' + (t + 1)).join(', ') + '…' : 'Premiere is rendering the sequence audio…');
      const preset = PMT.store.get('engines.wavPreset') || undefined;
      const r = await PMT.host.call('renderAudio', { path: file, range, tracks, preset });
      if (opts.token) opts.token.check();
      if (opts.onStage) opts.onStage('Reading the audio…');
      try {
        feat = await A.extractFile(r.path, { spectral: opts.spectral, token: opts.token, onProgress: opts.onProgress });
      } finally {
        if (!opts.keepWav) { try { PMT.node.fs.unlinkSync(r.path); } catch (e) { /* ignore */ } }
      }
      feat.offset = r.offsetTicks / PMT.TICKS;
      if (opts.keepWav) feat.wavPath = r.path;
    }
    feat.seqId = ctxSeq.id;
    feat.range = range;
    feat.tracks = tracks;
    feat.key = key;
    remember(key, feat);
    return feat;
  };

  /* Render the sequence (or tracks) to a WAV file and keep it (for transcription). */
  A.renderWav = async function (ctxSeq, { range = 'entire', tracks = null } = {}) {
    if (PMT.host.demo) return { path: 'demo://audio.wav', offset: 0 };
    const file = U.tempFile('pmt-transcribe-' + Date.now().toString(36) + '.wav');
    const preset = PMT.store.get('engines.wavPreset') || undefined;
    const r = await PMT.host.call('renderAudio', { path: file, range, tracks, preset });
    return { path: r.path, offset: r.offsetTicks / PMT.TICKS };
  };

  /* --------------------------------------------------------- demo data */
  A.demoFeatures = function (ctxSeq, tracks, spectral) {
    const dur = ctxSeq.end / PMT.TICKS;
    const fps = 100, n = Math.floor(dur * fps);
    const seed = (tracks ? tracks.reduce((a, b) => a * 31 + b + 7, 17) : 3) + Math.floor(dur);
    const rnd = U.rng(seed);
    const db = new Float32Array(n), peak = new Float32Array(n), kms = new Float32Array(n);
    const flux = spectral ? new Float32Array(n) : null, low = spectral ? new Float32Array(n) : null, voice = spectral ? new Float32Array(n) : null;
    const isMusic = tracks && tracks.length === 1 && tracks[0] === 2;
    const speaker = tracks && tracks.length === 1 ? tracks[0] : -1;
    let i = 0, talking = true, turn = 0;
    while (i < n) {
      const len = Math.floor((talking ? 1 + rnd() * 6 : 0.15 + rnd() * (rnd() < 0.25 ? 2.6 : 0.9)) * fps);
      const level = isMusic ? -18 : (talking ? -22 + rnd() * 6 : -58 + rnd() * 6);
      let active = talking;
      if (speaker >= 0 && !isMusic) { active = talking && (turn % 2 === speaker); }
      for (let k = 0; k < len && i < n; k++, i++) {
        const syl = isMusic ? 0 : Math.sin(i / fps * 2 * Math.PI * (4 + rnd() * 2)) * 6;
        let v = isMusic ? level + Math.sin(i / fps * Math.PI * 4) * 3 : (active ? level + syl - 3 * rnd() : -60 + rnd() * 4);
        if (!isMusic && rnd() < 0.002 && active) v += 9; /* shouts and laughs */
        db[i] = v; peak[i] = Math.pow(10, (v + 6) / 20); kms[i] = Math.pow(10, (v + 0.691) / 10);
        if (spectral) {
          const beatPhase = (i / fps) % 0.5;
          flux[i] = isMusic ? (beatPhase < 0.03 ? 40 + rnd() * 10 : 4 + rnd() * 3) : (active ? 8 + rnd() * 8 : rnd() * 2);
          low[i] = isMusic && (i / fps) % 2 < 0.03 ? -10 : -40;
          voice[i] = active && !isMusic ? 0.7 : 0.2;
        }
      }
      talking = !talking;
      if (talking) turn += rnd() < 0.35 ? 1 : 0;
    }
    return { fps, frames: n, duration: n / fps, sampleRate: 16000, db, peak, kms, flux, low, voice, demo: true };
  };
})(window);
