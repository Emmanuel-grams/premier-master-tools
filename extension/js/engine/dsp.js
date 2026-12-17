/* Signal analysis. Runs in a Web Worker (and in the page as a fallback).
 * Features are computed in one streaming pass at 100 frames per second:
 *   db    loudness of each 10 ms in dBFS (RMS)
 *   peak  sample peak of each 10 ms (linear)
 *   kms   K-weighted mean square of each 10 ms (ITU-R BS.1770, for LUFS)
 *   flux  spectral flux onset strength (optional, for beats and cuts)
 *   low   energy below 200 Hz (optional, for downbeats)
 *   voice energy ratio in 300-3400 Hz (optional, speech vs music)
 */
(function (g) {
  'use strict';
  const D = {};
  const FPS = 100;
  D.FPS = FPS;

  /* ---------------------------------------------------------- FFT (radix-2) */
  function makeFFT(n) {
    const levels = Math.round(Math.log2(n));
    if (1 << levels !== n) throw new Error('FFT size must be a power of 2');
    const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
    const rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let x = i, y = 0;
      for (let b = 0; b < levels; b++) { y = (y << 1) | (x & 1); x >>>= 1; }
      rev[i] = y;
    }
    return function fft(re, im) {
      for (let i = 0; i < n; i++) {
        const j = rev[i];
        if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
      }
      for (let size = 2; size <= n; size <<= 1) {
        const half = size >>> 1, step = n / size;
        for (let i = 0; i < n; i += size) {
          for (let j = i, k = 0; j < i + half; j++, k += step) {
            const l = j + half;
            const tre = re[l] * cos[k] + im[l] * sin[k];
            const tim = -re[l] * sin[k] + im[l] * cos[k];
            re[l] = re[j] - tre; im[l] = im[j] - tim;
            re[j] += tre; im[j] += tim;
          }
        }
      }
    };
  }
  D.makeFFT = makeFFT;

  /* ------------------------------------------------- K-weighting biquads */
  function kWeighting(fs) {
    let f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
    let K = Math.tan(Math.PI * f0 / fs);
    const Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
    let a0 = 1 + K / Q + K * K;
    const s1 = {
      b0: (Vh + Vb * K / Q + K * K) / a0, b1: 2 * (K * K - Vh) / a0, b2: (Vh - Vb * K / Q + K * K) / a0,
      a1: 2 * (K * K - 1) / a0, a2: (1 - K / Q + K * K) / a0
    };
    f0 = 38.13547087602444; Q = 0.5003270373238773;
    K = Math.tan(Math.PI * f0 / fs);
    a0 = 1 + K / Q + K * K;
    const s2 = { b0: 1, b1: -2, b2: 1, a1: 2 * (K * K - 1) / a0, a2: (1 - K / Q + K * K) / a0 };
    return [s1, s2];
  }

  /* ------------------------------------------------ streaming extractor */
  D.createExtractor = function (sampleRate, opts = {}) {
    const sr = sampleRate;
    const hop = Math.max(1, Math.round(sr / FPS));
    const wantSpectral = !!opts.spectral;
    const cap0 = Math.max(1024, Math.ceil((opts.expectedSeconds || 600) * FPS) + 16);
    let cap = cap0, n = 0;
    let db = new Float32Array(cap), peak = new Float32Array(cap), kms = new Float32Array(cap);
    let flux = wantSpectral ? new Float32Array(cap) : null;
    let low = wantSpectral ? new Float32Array(cap) : null;
    let voice = wantSpectral ? new Float32Array(cap) : null;

    const [k1, k2] = kWeighting(sr);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0, w1 = 0, w2 = 0;

    let acc = 0, kacc = 0, pk = 0, filled = 0;

    /* spectral state */
    let N = 0, fft = null, win = null, ring = null, ringPos = 0, re = null, im = null, prevMag = null, binHz = 0, lowBin = 0, vLo = 0, vHi = 0, maxBin = 0;
    if (wantSpectral) {
      N = 1 << Math.round(Math.log2(sr * 0.064));
      N = Math.max(256, Math.min(4096, N));
      fft = makeFFT(N);
      win = new Float32Array(N);
      for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
      ring = new Float32Array(N); re = new Float64Array(N); im = new Float64Array(N);
      prevMag = new Float32Array(N / 2);
      binHz = sr / N;
      lowBin = Math.max(1, Math.round(200 / binHz));
      vLo = Math.round(300 / binHz); vHi = Math.round(3400 / binHz);
      maxBin = Math.min(N / 2, Math.round(Math.min(8000, sr / 2) / binHz));
    }

    function grow() {
      cap = Math.ceil(cap * 1.6);
      const g2 = (a) => { if (!a) return a; const b = new Float32Array(cap); b.set(a); return b; };
      db = g2(db); peak = g2(peak); kms = g2(kms); flux = g2(flux); low = g2(low); voice = g2(voice);
    }

    function spectralFrame(i) {
      for (let k = 0; k < N; k++) { re[k] = ring[(ringPos + k) % N] * win[k]; im[k] = 0; }
      fft(re, im);
      let f = 0, lo = 0, vs = 0, tot = 0;
      for (let b = 1; b < maxBin; b++) {
        const mag = Math.sqrt(re[b] * re[b] + im[b] * im[b]);
        const lm = Math.log(1 + 100 * mag);
        const d = lm - prevMag[b];
        if (d > 0) f += d;
        prevMag[b] = lm;
        const p = mag * mag;
        tot += p;
        if (b <= lowBin) lo += p;
        if (b >= vLo && b <= vHi) vs += p;
      }
      flux[i] = f;
      low[i] = 10 * Math.log10(lo + 1e-12);
      voice[i] = tot > 1e-12 ? vs / tot : 0;
    }

    function push(samples) {
      for (let i = 0; i < samples.length; i++) {
        const x = samples[i];
        /* K-weighting (two biquads, direct form I) */
        const y = k1.b0 * x + k1.b1 * x1 + k1.b2 * x2 - k1.a1 * y1 - k1.a2 * y2;
        x2 = x1; x1 = x; y2 = y1; y1 = y;
        const z = k2.b0 * y + k2.b1 * z1 + k2.b2 * z2 - k2.a1 * w1 - k2.a2 * w2;
        z2 = z1; z1 = y; w2 = w1; w1 = z;
        acc += x * x; kacc += z * z;
        const ax = x < 0 ? -x : x;
        if (ax > pk) pk = ax;
        if (wantSpectral) { ring[ringPos] = x; ringPos = (ringPos + 1) % N; }
        filled++;
        if (filled === hop) {
          if (n >= cap) grow();
          const ms = acc / hop;
          db[n] = 10 * Math.log10(ms + 1e-12);
          peak[n] = pk;
          kms[n] = kacc / hop;
          if (wantSpectral) spectralFrame(n);
          n++;
          acc = 0; kacc = 0; pk = 0; filled = 0;
        }
      }
    }

    function finish() {
      if (filled > hop / 2) {
        if (n >= cap) grow();
        db[n] = 10 * Math.log10(acc / filled + 1e-12); peak[n] = pk; kms[n] = kacc / filled;
        if (wantSpectral) { flux[n] = 0; low[n] = -120; voice[n] = 0; }
        n++;
      }
      const cut = (a) => a ? a.slice(0, n) : null;
      return { fps: FPS, frames: n, duration: n / FPS, sampleRate: sr, db: cut(db), peak: cut(peak), kms: cut(kms), flux: cut(flux), low: cut(low), voice: cut(voice) };
    }
    return { push, finish };
  };

  /* ------------------------------------------------------------- stats */
  D.percentile = function (arr, p, from = 0, to = arr.length, floor = -100) {
    const vals = [];
    const step = Math.max(1, Math.floor((to - from) / 20000));
    for (let i = from; i < to; i += step) if (arr[i] > floor) vals.push(arr[i]);
    if (!vals.length) return floor;
    vals.sort((a, b) => a - b);
    return vals[Math.min(vals.length - 1, Math.max(0, Math.round(p / 100 * (vals.length - 1))))];
  };

  D.movingAverage = function (arr, w) {
    const n = arr.length, out = new Float32Array(n);
    if (w <= 1) { out.set(arr); return out; }
    const half = Math.floor(w / 2);
    let sum = 0, cnt = 0;
    for (let i = 0; i < Math.min(n, half); i++) { sum += arr[i]; cnt++; }
    for (let i = 0; i < n; i++) {
      const add = i + half, rem = i - half - 1;
      if (add < n) { sum += arr[add]; cnt++; }
      if (rem >= 0) { sum -= arr[rem]; cnt--; }
      out[i] = sum / cnt;
    }
    return out;
  };

  D.movingMax = function (arr, w) {
    const n = arr.length, out = new Float32Array(n), half = Math.floor(w / 2);
    const dq = new Int32Array(n); let head = 0, tail = 0;
    for (let i = 0; i < n + half; i++) {
      if (i < n) {
        while (tail > head && arr[dq[tail - 1]] <= arr[i]) tail--;
        dq[tail++] = i;
      }
      const c = i - half;
      if (c >= 0) {
        while (dq[head] < c - half) head++;
        out[c] = arr[dq[head]];
      }
    }
    return out;
  };

  /* ---------------------------------------------------------- loudness */
  D.lufs = function (kms, from = 0, to = kms.length) {
    /* 400 ms blocks with 75 % overlap, absolute gate -70, relative gate -10 LU */
    const blocks = [];
    for (let s = from; s + 40 <= to; s += 10) {
      let m = 0; for (let i = s; i < s + 40; i++) m += kms[i];
      m /= 40;
      const l = -0.691 + 10 * Math.log10(m + 1e-15);
      if (l > -70) blocks.push(m);
    }
    if (!blocks.length) return -70;
    let mean = blocks.reduce((a, b) => a + b, 0) / blocks.length;
    const rel = -0.691 + 10 * Math.log10(mean) - 10;
    const kept = blocks.filter(m => -0.691 + 10 * Math.log10(m) > rel);
    if (!kept.length) return -70;
    mean = kept.reduce((a, b) => a + b, 0) / kept.length;
    return -0.691 + 10 * Math.log10(mean);
  };

  D.truePeakDb = function (peak, from = 0, to = peak.length) {
    let p = 0; for (let i = from; i < to; i++) if (peak[i] > p) p = peak[i];
    return 20 * Math.log10(p + 1e-12);
  };

  /* Short-term loudness (3 s) per frame, for meters and highlight scoring. */
  D.shortTerm = function (kms, win = 300) {
    const n = kms.length, out = new Float32Array(n), half = win >> 1;
    let sum = 0, cnt = 0;
    for (let i = 0; i < Math.min(n, half); i++) { sum += kms[i]; cnt++; }
    for (let i = 0; i < n; i++) {
      const add = i + half, rem = i - half - 1;
      if (add < n) { sum += kms[add]; cnt++; }
      if (rem >= 0) { sum -= kms[rem]; cnt--; }
      out[i] = -0.691 + 10 * Math.log10(sum / cnt + 1e-15);
    }
    return out;
  };

  /* ------------------------------------------------------------ silence */
  D.autoThreshold = function (db, sensitivity = 50, from = 0, to = db.length) {
    const floor = D.percentile(db, 8, from, to, -95);
    const speech = D.percentile(db, 90, from, to, -95);
    const k = 0.12 + (sensitivity / 100) * 0.38;
    const thr = floor + (speech - floor) * k;
    return { threshold: Math.max(-72, Math.min(-12, thr)), floor, speech };
  };

  /*
   * Silent stretches (seconds) in db[] at FPS.
   * threshold dB, minSilence s, minSound s (shorter sounds between silences are ignored),
   * lookAround frames of smoothing so word gaps are not split.
   */
  D.findSilences = function (db, o) {
    const fps = o.fps || FPS, n = db.length;
    const from = Math.max(0, Math.floor((o.from || 0) * fps)), to = Math.min(n, Math.ceil((o.to == null ? n / fps : o.to) * fps));
    const thr = o.threshold, hyst = o.hysteresis == null ? 2 : o.hysteresis;
    const sm = o.smooth ? D.movingMax(db, Math.max(1, Math.round(o.smooth * fps))) : db;
    const runs = [];
    let inSil = false, start = 0;
    for (let i = from; i < to; i++) {
      const v = sm[i];
      if (!inSil && v < thr) { inSil = true; start = i; }
      else if (inSil && v > thr + hyst) { inSil = false; runs.push([start, i]); }
    }
    if (inSil) runs.push([start, to]);
    /* ignore short noises between silences */
    const minSound = Math.round((o.minSound || 0) * fps);
    const merged = [];
    for (const r of runs) {
      const last = merged[merged.length - 1];
      if (last && r[0] - last[1] <= minSound) last[1] = r[1]; else merged.push([r[0], r[1]]);
    }
    const minSil = (o.minSilence || 0) * fps;
    return merged.filter(r => r[1] - r[0] >= minSil).map(r => [r[0] / fps, r[1] / fps]);
  };

  /* Speech (or any sound) activity as ranges, with attack/release hangover. */
  D.activity = function (db, o) {
    const fps = o.fps || FPS;
    const sil = D.findSilences(db, { threshold: o.threshold, minSilence: o.release || 0.4, minSound: o.minSound || 0.05, smooth: 0.03, fps });
    const out = [];
    let cur = 0;
    const end = db.length / fps;
    for (const s of sil) { if (s[0] > cur) out.push([cur, s[0]]); cur = s[1]; }
    if (cur < end) out.push([cur, end]);
    const att = o.attack || 0;
    return out.filter(r => r[1] - r[0] >= (o.minActive || 0.1)).map(r => [Math.max(0, r[0] - att), r[1]]);
  };

  /* ------------------------------------------------------------- beats */
  D.onsetEnvelope = function (flux) {
    const n = flux.length;
    const avg = D.movingAverage(flux, 50);
    const o = new Float32Array(n);
    let mean = 0;
    for (let i = 0; i < n; i++) { const v = flux[i] - avg[i]; o[i] = v > 0 ? v : 0; mean += o[i]; }
    mean /= Math.max(1, n);
    let sd = 0;
    for (let i = 0; i < n; i++) sd += (o[i] - mean) * (o[i] - mean);
    sd = Math.sqrt(sd / Math.max(1, n)) || 1;
    for (let i = 0; i < n; i++) o[i] /= sd;
    return o;
  };

  D.estimateTempo = function (o, o2 = {}) {
    const fps = o2.fps || FPS;
    const minBpm = o2.minBpm || 60, maxBpm = o2.maxBpm || 190;
    const minLag = Math.floor(fps * 60 / maxBpm), maxLag = Math.ceil(fps * 60 / minBpm);
    const n = o.length;
    /* use up to 120 s from the middle for speed */
    const span = Math.min(n, 120 * fps), a = Math.max(0, Math.floor((n - span) / 2)), b = a + span;
    const center = fps * 60 / (o2.preferBpm || 120);
    let best = minLag, bestV = -Infinity;
    const ac = new Float32Array(maxLag + 2);
    for (let lag = minLag; lag <= maxLag + 1; lag++) {
      let s = 0;
      for (let i = a + lag; i < b; i++) s += o[i] * o[i - lag];
      ac[lag] = s;
    }
    for (let lag = minLag; lag <= maxLag; lag++) {
      const w = Math.exp(-0.5 * Math.pow(Math.log2(lag / center) / 1.0, 2));
      const v = ac[lag] * w;
      if (v > bestV) { bestV = v; best = lag; }
    }
    /* parabolic refinement */
    let period = best;
    if (best > minLag && best < maxLag) {
      const y0 = ac[best - 1], y1 = ac[best], y2 = ac[best + 1];
      const den = y0 - 2 * y1 + y2;
      if (den !== 0) period = best + 0.5 * (y0 - y2) / den;
    }
    return { period, bpm: 60 * fps / period };
  };

  D.trackBeats = function (o, period, tightness = 100) {
    const n = o.length;
    const score = new Float32Array(n), back = new Int32Array(n).fill(-1);
    const lo = Math.round(period / 2), hi = Math.round(period * 2);
    const pen = new Float32Array(hi + 1);
    for (let d = lo; d <= hi; d++) pen[d] = -tightness * Math.pow(Math.log(d / period), 2);
    for (let t = 0; t < n; t++) {
      let best = 0, arg = -1;
      for (let d = lo; d <= hi && t - d >= 0; d++) {
        const v = score[t - d] + pen[d];
        if (arg < 0 || v > best) { best = v; arg = t - d; }
      }
      score[t] = o[t] + (arg >= 0 ? Math.max(0, best) : 0);
      back[t] = arg >= 0 && best > 0 ? arg : -1;
    }
    /* best end point within the last period */
    let end = n - 1, bv = -Infinity;
    for (let t = Math.max(0, n - Math.round(period)); t < n; t++) if (score[t] > bv) { bv = score[t]; end = t; }
    const beats = [];
    for (let t = end; t >= 0; t = back[t]) { beats.push(t); if (back[t] < 0) break; }
    beats.reverse();
    return beats;
  };

  D.beats = function (feat, o = {}) {
    if (!feat.flux) throw new Error('Beat analysis needs spectral features.');
    const fps = feat.fps;
    const from = Math.max(0, Math.floor((o.from || 0) * fps)), to = Math.min(feat.flux.length, Math.ceil((o.to || feat.duration) * fps));
    const env = D.onsetEnvelope(feat.flux.subarray(from, to));
    const tempo = D.estimateTempo(env, { fps, minBpm: o.minBpm, maxBpm: o.maxBpm, preferBpm: o.preferBpm });
    const idx = D.trackBeats(env, tempo.period, o.tightness || 100);
    const times = idx.map(i => (i + from) / fps);
    /* downbeat phase: strongest low-band energy on every 4th beat */
    let phase = 0;
    if (feat.low && idx.length >= 8) {
      const per = o.beatsPerBar || 4;
      let best = -Infinity;
      for (let p = 0; p < per; p++) {
        let s = 0, c = 0;
        for (let k = p; k < idx.length; k += per) { s += feat.low[idx[k] + from]; c++; }
        s /= Math.max(1, c);
        if (s > best) { best = s; phase = p; }
      }
    }
    const strength = idx.map(i => env[i]);
    return { bpm: tempo.bpm, times, strength, downbeatPhase: phase, beatsPerBar: o.beatsPerBar || 4 };
  };

  /* Strong onsets (hits) for cutting on accents rather than every beat. */
  D.onsets = function (feat, o = {}) {
    const fps = feat.fps;
    const env = D.onsetEnvelope(feat.flux);
    const thr = o.threshold == null ? 1.5 : o.threshold;
    const gap = Math.round((o.minGap || 0.15) * fps);
    const out = [];
    for (let i = 1; i < env.length - 1; i++) {
      if (env[i] > thr && env[i] >= env[i - 1] && env[i] > env[i + 1]) {
        if (out.length && i - out[out.length - 1][0] < gap) { if (env[i] > out[out.length - 1][1]) out[out.length - 1] = [i, env[i]]; }
        else out.push([i, env[i]]);
      }
    }
    return out.map(x => ({ t: x[0] / fps, s: x[1] }));
  };

  /* --------------------------------------------------- emphasis & peaks */
  D.emphasis = function (db, o = {}) {
    const fps = o.fps || FPS;
    const sm = D.movingAverage(db, Math.round((o.window || 0.35) * fps));
    const med = D.percentile(sm, 50, 0, sm.length, -80);
    const hi = D.percentile(sm, 95, 0, sm.length, -80);
    const thr = med + (hi - med) * (o.sensitivity == null ? 0.55 : 1 - o.sensitivity / 100);
    const gap = Math.round((o.minGap || 4) * fps);
    const cands = [];
    for (let i = 2; i < sm.length - 2; i++) {
      if (sm[i] > thr && sm[i] >= sm[i - 1] && sm[i] >= sm[i + 1] && sm[i] >= sm[i - 2] && sm[i] >= sm[i + 2]) cands.push([i, sm[i]]);
    }
    cands.sort((a, b) => b[1] - a[1]);
    const taken = [];
    for (const c of cands) {
      if (taken.every(t => Math.abs(t[0] - c[0]) >= gap)) taken.push(c);
      if (o.max && taken.length >= o.max) break;
    }
    taken.sort((a, b) => a[0] - b[0]);
    return taken.map(t => ({ t: t[0] / fps, level: t[1], strength: (t[1] - med) / Math.max(1, hi - med) }));
  };

  /* ---------------------------------------------- highlight windows */
  D.highlightWindows = function (feat, o = {}) {
    const fps = feat.fps, n = feat.db.length;
    const len = Math.round((o.length || 30) * fps), step = Math.round((o.step || 1) * fps);
    const st = D.shortTerm(feat.kms, 100);
    const med = D.percentile(st, 50, 0, n, -80);
    const p95 = D.percentile(st, 97, 0, n, -80);
    const actThr = med - 6;
    const res = [];
    for (let s = 0; s + len <= n; s += step) {
      let loud = 0, act = 0, peaks = 0, pmax = -120;
      for (let i = s; i < s + len; i += 5) {
        const v = st[i];
        if (v > med) loud += (v - med);
        if (v > actThr) act++;
        if (v > p95) peaks++;
        if (v > pmax) pmax = v;
      }
      const cnt = len / 5;
      const score = (loud / cnt) * 1.0 + (peaks / cnt) * 40 + (act / cnt) * 6 + Math.max(0, pmax - med) * 0.4;
      res.push({ s: s / fps, e: (s + len) / fps, score });
    }
    res.sort((a, b) => b.score - a.score);
    const out = [];
    const gap = (o.minGap || 5);
    for (const r of res) {
      if (out.every(x => r.e + gap <= x.s || r.s >= x.e + gap)) out.push(r);
      if (out.length >= (o.count || 5)) break;
    }
    const top = out.length ? out[0].score : 1;
    out.forEach(r => { r.score = Math.round(100 * r.score / (top || 1)); });
    return out.sort((a, b) => a.s - b.s);
  };

  /* -------------------------------------------- multicam angle planning */
  /*
   * tracks: array of db arrays (one per speaker mic), same length.
   * o: { minShot, hold, lead, margin, minLevel, wide (bool), crossTalk, maxShot, reactionLen, silenceToWide }
   * returns [{t, angle}] where angle is the speaker index or -1 for the wide shot.
   */
  D.cameraPlan = function (tracks, o = {}) {
    const fps = o.fps || FPS;
    const m = tracks.length, n = Math.min(...tracks.map(t => t.length));
    const levels = tracks.map(t => {
      const floor = D.percentile(t, 15, 0, n, -95);
      const sm = D.movingAverage(t, Math.round(0.25 * fps));
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = sm[i] - floor;
      return out;
    });
    const minLevel = o.minLevel == null ? 8 : o.minLevel;
    const margin = o.margin == null ? 4 : o.margin;
    const dom = new Int16Array(n);
    for (let i = 0; i < n; i++) {
      let a = -1, av = -Infinity, bv = -Infinity;
      for (let k = 0; k < m; k++) {
        const v = levels[k][i];
        if (v > av) { bv = av; av = v; a = k; } else if (v > bv) bv = v;
      }
      if (av < minLevel) dom[i] = -2;              /* nobody */
      else if (m > 1 && av - bv < margin && bv >= minLevel) dom[i] = -1; /* both talking */
      else dom[i] = a;
    }
    const minShot = Math.round((o.minShot || 2) * fps);
    const hold = Math.round((o.hold || 0.35) * fps);
    const lead = Math.round((o.lead || 0.15) * fps);
    const cross = Math.round((o.crossTalk || 1.2) * fps);
    const maxShot = o.maxShot ? Math.round(o.maxShot * fps) : 0;
    const reaction = Math.round((o.reactionLen || 2) * fps);
    const silWide = o.silenceToWide ? Math.round(o.silenceToWide * fps) : 0;
    const hasWide = !!o.wide;

    const sw = [];
    let first = 0;
    while (first < n && dom[first] < 0) first++;
    let cur = first < n ? dom[first] : (hasWide ? -1 : 0);
    if (hasWide && o.startWide) cur = -1;
    sw.push({ t: 0, angle: cur });
    let lastSwitch = 0, candidate = null, candStart = 0;
    for (let i = 0; i < n; i++) {
      let want = dom[i];
      if (want === -2) want = (silWide && hasWide) ? -3 : cur; /* -3 = maybe wide after silence */
      if (want === -1 && !hasWide) want = cur;
      if (want !== cur) {
        if (candidate !== want) { candidate = want; candStart = i; }
        const needed = want === -1 ? cross : (want === -3 ? silWide : hold);
        if (i - candStart >= needed && i - lastSwitch >= minShot) {
          const target = want === -3 ? -1 : want;
          if (target !== cur) {
            const at = Math.max(lastSwitch + minShot, candStart - lead);
            sw.push({ t: at / fps, angle: target });
            cur = target; lastSwitch = at;
          }
          candidate = null;
        }
      } else candidate = null;
      if (maxShot && i - lastSwitch >= maxShot) {
        /* a long shot: cut away for a moment (wide, or the listener), then back */
        const away = hasWide ? -1 : (m > 1 ? (cur + 1) % m : cur);
        if (away !== cur && i + reaction < n) {
          sw.push({ t: i / fps, angle: away });
          sw.push({ t: (i + reaction) / fps, angle: cur });
          lastSwitch = i + reaction;
          i += reaction;
        }
      }
    }
    /* clean: drop zero-length and repeated angles */
    const out = [];
    for (const s of sw.sort((a, b) => a.t - b.t)) {
      const last = out[out.length - 1];
      if (last && s.t - last.t < 1 / fps) { last.angle = s.angle; continue; }
      if (last && last.angle === s.angle) continue;
      out.push(s);
    }
    return out;
  };

  /* Downsampled min/max envelope for drawing waveforms quickly. */
  D.envelope = function (db, buckets) {
    const n = db.length, out = new Float32Array(buckets * 2);
    for (let b = 0; b < buckets; b++) {
      const s = Math.floor(b * n / buckets), e = Math.max(s + 1, Math.floor((b + 1) * n / buckets));
      let mn = Infinity, mx = -Infinity;
      for (let i = s; i < e && i < n; i++) { const v = db[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
      out[b * 2] = mn === Infinity ? -100 : mn; out[b * 2 + 1] = mx === -Infinity ? -100 : mx;
    }
    return out;
  };

  /*
   * Sync by sound: how far `other` must move to line up with `ref` (both dB envelopes at 100 fps).
   * Uses onsets (rises in loudness), so different microphones and levels still match.
   * Returns { lag (frames; move other later by this), confidence 0..1, peakRatio }.
   */
  function onsetSignal(db) {
    const n = db.length, out = new Float64Array(n);
    for (let i = 1; i < n; i++) { const d = db[i] - db[i - 1]; out[i] = db[i] > -60 && d > 0 ? d : 0; }
    let m = 0; for (let i = 0; i < n; i++) m += out[i]; m /= Math.max(1, n);
    let v = 0; for (let i = 0; i < n; i++) { out[i] -= m; v += out[i] * out[i]; }
    v = Math.sqrt(v) || 1;
    for (let i = 0; i < n; i++) out[i] /= v;
    return out;
  }
  D.align = function (refDb, otherDb, o = {}) {
    const a = onsetSignal(refDb), b = onsetSignal(otherDb);
    const maxLag = Math.max(1, Math.round(o.maxLag || Math.max(a.length, b.length)));
    let n = 1; while (n < a.length + b.length) n <<= 1;
    if (n > (1 << 22)) throw new Error('Too long to sync in one go. Sync a shorter part (In to Out).');
    const fft = makeFFT(n);
    const ar = new Float64Array(n), ai = new Float64Array(n), br = new Float64Array(n), bi = new Float64Array(n);
    ar.set(a); br.set(b);
    fft(ar, ai); fft(br, bi);
    /* X * conj(Y), then inverse FFT by conjugating around a forward FFT */
    for (let i = 0; i < n; i++) {
      const re = ar[i] * br[i] + ai[i] * bi[i], im = ai[i] * br[i] - ar[i] * bi[i];
      ar[i] = re; ai[i] = -im;
    }
    fft(ar, ai);
    const corr = (k) => ar[(k % n + n) % n] / n;
    let best = 0, bestV = -Infinity;
    for (let k = -maxLag; k <= maxLag; k++) { const v = corr(k); if (v > bestV) { bestV = v; best = k; } }
    /* second best peak at least half a second away: how clear the match is */
    let second = -Infinity;
    for (let k = -maxLag; k <= maxLag; k++) { if (Math.abs(k - best) < 50) continue; const v = corr(k); if (v > second) second = v; }
    const ratio = second > 0 ? bestV / second : (bestV > 0 ? 9 : 0);
    return { lag: best, score: bestV, peakRatio: ratio, confidence: Math.max(0, Math.min(1, (ratio - 1) / 1.5)) };
  };

  g.PMTDSP = D;
  if (g.PMT) g.PMT.dsp = D;
})(typeof self !== 'undefined' ? self : window);
