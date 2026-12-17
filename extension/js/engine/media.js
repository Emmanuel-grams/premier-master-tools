/* Media helpers that run on this computer: library folders, the clipboard image, generated
 * sounds (bleep tone), picture quality of clips through FFmpeg, and sound of media files. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const M = PMT.media = {};

  M.AUDIO = ['wav', 'mp3', 'aif', 'aiff', 'm4a', 'ogg', 'flac', 'aac', 'wma', 'bwf'];
  M.IMAGES = ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'psd', 'gif', 'bmp', 'webp', 'ai', 'svg'];
  M.VIDEO = ['mp4', 'mov', 'mxf', 'avi', 'mkv', 'm4v', 'mts', 'm2ts', 'wmv', 'webm', 'r3d', 'braw'];
  const extOf = (p) => (String(p).split('.').pop() || '').toLowerCase();

  /* ------------------------------------------------------------ folders */
  /* Files under a folder (subfolders too), newest scan cached for a minute. */
  const scanCache = new Map();
  M.scan = async function (dir, exts, { maxDepth = 5, max = 4000, force = false } = {}) {
    if (PMT.host.demo) return demoFiles(exts, dir);
    if (!dir || !PMT.node) return [];
    const key = dir + '|' + exts.join(',');
    const hit = scanCache.get(key);
    if (!force && hit && Date.now() - hit.at < 60000) return hit.list;
    const { fs, path } = PMT.node;
    const out = [];
    const want = new Set(exts);
    async function walk(d, depth, group) {
      if (depth > maxDepth || out.length >= max) return;
      let names;
      try { names = await fs.promises.readdir(d, { withFileTypes: true }); } catch (e) { return; }
      for (const ent of names) {
        if (out.length >= max) return;
        if (ent.name.startsWith('.')) continue;
        const full = path.join(d, ent.name);
        if (ent.isDirectory()) await walk(full, depth + 1, group ? group + ' / ' + ent.name : ent.name);
        else if (want.has(extOf(ent.name))) out.push({ path: full, name: ent.name.replace(/\.[^.]+$/, ''), ext: extOf(ent.name), group: group || '' });
      }
    }
    if (!U.exists(dir)) throw new Error(PMT.tx("The folder can't be found: {d}", { d: dir }));
    await walk(dir, 0, '');
    out.sort((a, b) => (a.group + '/' + a.name).localeCompare(b.group + '/' + b.name, undefined, { numeric: true }));
    scanCache.set(key, { at: Date.now(), list: out });
    return out;
  };
  function demoFiles(exts, dir) {
    if (exts.includes('mogrt')) return ['Lower third - clean', 'Lower third - bold', 'Subscribe button', 'Title - big', 'Call out arrow', 'Progress bar'].map((n, i) => ({ path: 'demo://' + n + '.mogrt', name: n, ext: 'mogrt', group: i < 2 ? 'Lower thirds' : (i < 3 ? 'Social' : 'Titles') }));
    if (exts.includes('png')) return ['Logo white', 'Logo dark', 'Arrow', 'Frame overlay', 'Grain texture'].map((n, i) => ({ path: 'demo://' + n + '.png', name: n, ext: 'png', group: i < 2 ? 'Logos' : 'Overlays' }));
    const sfx = ['Whoosh soft', 'Whoosh fast', 'Swoosh up', 'Pop', 'Click', 'Hit deep', 'Riser 2s', 'Impact', 'Camera shutter', 'Ding'];
    const music = ['Bright morning (loop)', 'Lo-fi study', 'Epic build', 'Corporate uplift', 'Chill bed', 'Trap beat 140'];
    /* the demo has one list of each: the music library gets songs, the sound effects library gets effects */
    if (/music/i.test(dir || '')) return music.map((n, i) => ({ path: 'demo://music/' + n + '.mp3', name: n, ext: 'mp3', group: i < 3 ? 'Upbeat' : 'Calm', music: true }));
    return sfx.map((n, i) => ({ path: 'demo://' + n + '.wav', name: n, ext: 'wav', group: i < 3 ? 'Transitions' : (i < 6 ? 'Hits' : 'Other') }));
  }

  /* A URL the panel can play (preview). */
  M.fileUrl = (p) => /^demo:/.test(p) ? '' : 'file:///' + String(p).replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/').replace(/^([A-Za-z])%3A/, '$1:');

  /* Pixel size of a PNG or JPEG (enough to fit stills to the frame). */
  M.imageSize = function (p) {
    if (PMT.host.demo || !PMT.node) return { w: 1600, h: 900 };
    let fd = null;
    try {
      fd = PMT.node.fs.openSync(p, 'r');
      const buf = PMT.node.Buffer.alloc(65536);
      const n = PMT.node.fs.readSync(fd, buf, 0, buf.length, 0);
      if (n > 24 && buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
      if (n > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
        let i = 2;
        while (i + 9 < n) {
          if (buf[i] !== 0xff) { i++; continue; }
          const m = buf[i + 1], len = buf.readUInt16BE(i + 2);
          if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
          i += 2 + len;
        }
      }
    } catch (e) { /* unknown size */ }
    finally { if (fd !== null) try { PMT.node.fs.closeSync(fd); } catch (e) { /* ignore */ } }
    return null;
  };
  /* Motion scale (%) that fits or fills the frame with a picture of w x h pixels. */
  M.fitScale = (size, W, H, mode) => {
    if (!size || !size.w || !size.h || mode === 'native') return null;
    const f = mode === 'fill' ? Math.max(W / size.w, H / size.h) : Math.min(W / size.w, H / size.h);
    return Math.round(f * 1000) / 10;
  };

  /* ------------------------------------------------------------ clipboard */
  /* Save the image on the clipboard as PNG (or return image files copied in Explorer / Finder). */
  M.clipboardImage = async function () {
    if (PMT.host.demo) return { paths: ['demo://clipboard.png'], made: true };
    if (!PMT.node) throw new Error(PMT.tx('Pasting needs the panel to run inside Premiere.'));
    const dir = PMT.node.path.join(U.dataDir() || U.tempDir(), 'pasted');
    try { PMT.node.fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* reported below */ }
    const file = PMT.node.path.join(dir, 'Pasted ' + new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19) + '.png');
    if (process.platform === 'win32') {
      const ps = "Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; " +
        "$f = [Windows.Forms.Clipboard]::GetFileDropList(); if ($f -and $f.Count) { $f | ForEach-Object { 'FILE ' + $_ }; exit 0 }; " +
        "$i = [Windows.Forms.Clipboard]::GetImage(); if ($i) { $i.Save($env:PMT_OUT, [Drawing.Imaging.ImageFormat]::Png); 'SAVED' } else { 'NONE' }";
      const r = await U.run('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', ps], { env: { PMT_OUT: file } });
      return parseClip(r.out, file);
    }
    const as = 'set f to POSIX file (system attribute "PMT_OUT")\ntry\n set d to the clipboard as «class PNGf»\n set h to open for access f with write permission\n write d to h\n close access h\n return "SAVED"\non error\n try\n  return "FILE " & POSIX path of (the clipboard as alias)\n on error\n  return "NONE"\n end try\nend try';
    const r = await U.run('osascript', ['-e', as], { env: { PMT_OUT: file } });
    return parseClip(r.out, file);
  };
  function parseClip(out, file) {
    const lines = String(out || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (lines.includes('SAVED')) return { paths: [file], made: true };
    const files = lines.filter(l => l.startsWith('FILE ')).map(l => l.slice(5)).filter(p => M.IMAGES.concat(M.VIDEO).includes(extOf(p)));
    if (files.length) return { paths: files, made: false };
    throw new Error(PMT.tx('There is no picture on the clipboard. Copy an image or a screenshot first (Win+Shift+S).'));
  }

  /* ----------------------------------------------------------- generated */
  /* A sine tone WAV (the classic bleep), written once and reused. */
  M.toneWav = async function ({ freq = 1000, seconds = 4, rate = 48000, db = -14 } = {}) {
    if (PMT.host.demo) return 'demo://bleep-' + freq + '.wav';
    const p = PMT.node.path.join(U.dataDir() || U.tempDir(), 'bleep-' + freq + 'hz.wav');
    if (U.exists(p)) return p;
    const n = Math.round(seconds * rate), amp = Math.pow(10, db / 20) * 32767;
    const buf = PMT.node.Buffer.alloc(44 + n * 2);
    buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
    buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
    const fade = Math.round(rate * 0.004);
    for (let i = 0; i < n; i++) {
      const env = Math.min(1, i / fade, (n - 1 - i) / fade);
      buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * freq * i / rate) * amp * env), 44 + i * 2);
    }
    await PMT.node.fs.promises.writeFile(p, buf);
    return p;
  };

  /* ------------------------------------------------------- sound of files */
  /* Loudness features of a media file's sound (needs FFmpeg). */
  M.fileFeatures = async function (file, { token, onProgress } = {}) {
    if (PMT.host.demo) { await U.sleep(120); return PMT.analysis.demoFeatures({ id: file, end: 200 * PMT.TICKS }, null, false); }
    const wav = U.tempFile('pmt-file-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6) + '.wav');
    await PMT.ffmpeg.extractAudio(file, wav, { token });
    try { return await PMT.analysis.extractFile(wav, { token, onProgress }); }
    finally { try { PMT.node.fs.unlinkSync(wav); } catch (e) { /* ignore */ } }
  };

  /* ------------------------------------------------------ picture quality */
  /*
   * Small grey frames from FFmpeg, measured per frame:
   *   bright  mean brightness 0..255
   *   sharp   mean absolute Laplacian (detail; low = blurry or out of focus)
   *   motion  mean absolute change from the previous frame
   *   shake   how much the motion jumps around (camera shake), from the frame-to-frame change of motion
   */
  M.pictureStats = async function (file, { fps = 4, from = 0, to = null, token } = {}) {
    if (PMT.host.demo) return demoStats(file, fps);
    const exe = await PMT.ffmpeg.require();
    const W = 96, H = 54, FS = W * H;
    const args = ['-hide_banner', '-nostats', '-loglevel', 'error'];
    if (from > 0) args.push('-ss', String(from));
    if (to != null) args.push('-to', String(to));
    args.push('-i', file, '-an', '-sn', '-dn', '-vf', 'fps=' + fps + ',scale=' + W + ':' + H + ':flags=area,format=gray', '-f', 'rawvideo', '-');
    const bright = [], sharp = [], motion = [];
    const Buf = PMT.node.Buffer;
    let prev = null, pending = Buf.alloc(0);
    await new Promise((resolve, reject) => {
      const child = PMT.node.cp.spawn(exe, args, { windowsHide: true });
      let err = '';
      const iv = token ? setInterval(() => { if (token.cancelled) { try { child.kill(); } catch (e) { /* ignore */ } } }, 200) : null;
      child.stdout.on('data', (d) => {
        pending = pending.length ? Buf.concat([pending, d]) : d;
        while (pending.length >= FS) {
          const f = pending.subarray(0, FS);
          let sum = 0, lap = 0, mot = 0;
          for (let i = 0; i < FS; i++) sum += f[i];
          for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; lap += Math.abs(4 * f[i] - f[i - 1] - f[i + 1] - f[i - W] - f[i + W]); }
          if (prev) for (let i = 0; i < FS; i += 2) mot += Math.abs(f[i] - prev[i]);
          bright.push(sum / FS); sharp.push(lap / ((W - 2) * (H - 2))); motion.push(prev ? mot / (FS / 2) : 0);
          prev = Buf.from(f);
          pending = pending.subarray(FS);
        }
      });
      child.stderr.on('data', (d) => { err += d.toString(); });
      child.on('error', reject);
      child.on('close', (code) => {
        if (iv) clearInterval(iv);
        if (token && token.cancelled) { const e = new Error('Stopped'); e.cancelled = true; reject(e); return; }
        if (code !== 0 && !bright.length) reject(new Error(err.trim().split('\n').slice(-3).join(' ') || 'FFmpeg could not read ' + file));
        else resolve();
      });
    });
    return finishStats({ fps, bright, sharp, motion });
  };
  function finishStats(st) {
    const n = st.motion.length, shake = new Array(n).fill(0);
    for (let i = 2; i < n; i++) shake[i] = Math.abs(st.motion[i] - st.motion[i - 1]) + Math.abs(st.motion[i - 1] - st.motion[i - 2]);
    st.shake = shake;
    return st;
  }
  function demoStats(file, fps) {
    const rnd = U.rng(String(file).length * 7 + 3), n = Math.round((10 + rnd() * 20) * fps);
    const st = { fps, bright: [], sharp: [], motion: [] };
    let shakyFrom = rnd() < 0.5 ? Math.floor(n * rnd()) : -1;
    for (let i = 0; i < n; i++) {
      const shaky = shakyFrom >= 0 && i >= shakyFrom && i < shakyFrom + fps * 3;
      st.bright.push(60 + rnd() * 90 - (i < fps ? 40 : 0));
      st.sharp.push((shaky ? 4 : 9) + rnd() * 6);
      st.motion.push((shaky ? 18 : 3) + rnd() * (shaky ? 20 : 4));
    }
    return finishStats(st);
  }

  /*
   * Score each moment 0..100 (sharp, steady, well exposed) and find the best stretch of `len` seconds.
   * Returns { score (whole clip), samples: [score per frame], best: {s, e, score}, problems: [...] }.
   */
  M.rateStats = function (st, { len = 4, minBright = 35, maxBright = 225 } = {}) {
    const n = st.bright.length;
    if (!n) return { score: 0, samples: [], best: null, problems: [PMT.tx('No picture')] };
    const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length / 2)] || 0; };
    const sharpRef = Math.max(4, med(st.sharp) * 1.25);
    const samples = new Array(n);
    let dark = 0, blur = 0, shaky = 0;
    for (let i = 0; i < n; i++) {
      const b = st.bright[i];
      const expo = b < minBright ? b / minBright : (b > maxBright ? Math.max(0, 1 - (b - maxBright) / 30) : 1);
      const sh = Math.min(1, st.sharp[i] / sharpRef);
      const stab = 1 - Math.min(1, st.shake[i] / 22);
      if (b < minBright) dark++;
      if (sh < 0.45) blur++;
      if (stab < 0.4) shaky++;
      samples[i] = Math.round(100 * Math.pow(expo, 0.7) * (0.35 + 0.65 * sh) * (0.3 + 0.7 * stab));
    }
    const w = Math.max(1, Math.round(len * st.fps));
    let best = null, sum = 0;
    for (let i = 0; i < n; i++) {
      sum += samples[i];
      if (i >= w) sum -= samples[i - w];
      if (i >= w - 1) { const avg = sum / w; if (!best || avg > best.score) best = { s: (i - w + 1) / st.fps, e: (i + 1) / st.fps, score: Math.round(avg) }; }
    }
    if (!best) best = { s: 0, e: n / st.fps, score: Math.round(samples.reduce((a, b) => a + b, 0) / n) };
    const problems = [];
    if (dark > n * 0.3) problems.push(PMT.tx('dark'));
    if (blur > n * 0.3) problems.push(PMT.tx('soft focus'));
    if (shaky > n * 0.2) problems.push(PMT.tx('shaky'));
    const score = Math.round(samples.reduce((a, b) => a + b, 0) / n);
    return { score, samples, best, problems, seconds: n / st.fps };
  };
})(window);
