/* FFmpeg (optional): scene detection with an adjustable threshold, and audio
 * extraction from source files. Found automatically on PATH and in common folders. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const F = PMT.ffmpeg = { path: null, version: null };

  function candidates() {
    if (!PMT.node) return [];
    const { path, os } = PMT.node;
    const home = os.homedir();
    if (process.platform === 'win32') {
      const la = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
      return [
        'C:\\ffmpeg\\bin\\ffmpeg.exe', 'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe', 'C:\\Program Files (x86)\\ffmpeg\\bin\\ffmpeg.exe',
        path.join(la, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe'),
        path.join(home, 'scoop', 'shims', 'ffmpeg.exe'),
        'C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe',
        path.join(home, 'ffmpeg', 'bin', 'ffmpeg.exe')
      ];
    }
    return ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg', path.join(home, 'bin', 'ffmpeg')];
  }

  F.locate = async function (force) {
    if (F.path && !force) return F.path;
    if (!PMT.node) return null;
    const set = PMT.store.get('engines.ffmpeg');
    const tryList = [];
    if (set) tryList.push(set);
    const onPath = await U.which(process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
    if (onPath) tryList.push(onPath);
    tryList.push(...candidates());
    if (process.platform === 'win32' && PMT.node) {
      /* WinGet keeps full builds under Packages\Gyan.FFmpeg* */
      try {
        const base = PMT.node.path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
        for (const d of PMT.node.fs.readdirSync(base)) {
          if (!/ffmpeg/i.test(d)) continue;
          const sub = PMT.node.path.join(base, d);
          for (const e of PMT.node.fs.readdirSync(sub)) tryList.push(PMT.node.path.join(sub, e, 'bin', 'ffmpeg.exe'));
        }
      } catch (e) { /* no winget packages */ }
    }
    for (const p of tryList) {
      if (!U.exists(p)) continue;
      try {
        const r = await U.run(p, ['-hide_banner', '-version'], { allowFail: true });
        const m = /ffmpeg version (\S+)/.exec(r.out || r.err || '');
        if (m) { F.path = p; F.version = m[1]; return p; }
      } catch (e) { /* try next */ }
    }
    F.path = null;
    return null;
  };

  F.require = async function () {
    const p = await F.locate();
    if (!p) throw new Error("FFmpeg isn't installed or can't be found. Install it (for example: winget install Gyan.FFmpeg) or choose ffmpeg in Settings > Engines.");
    return p;
  };

  /* Scene changes in a media file between from/to seconds (source time). */
  F.sceneChanges = async function (file, { threshold = 0.3, from = 0, to = null, token, onProgress } = {}) {
    const exe = await F.require();
    const args = ['-hide_banner', '-nostats', '-hwaccel', 'auto'];
    if (from > 0) args.push('-ss', String(from));
    if (to != null) args.push('-to', String(to));
    args.push('-i', file, '-an', '-sn', '-dn', '-vf', "scale=320:-2,select='gt(scene," + threshold + ")',showinfo", '-f', 'null', '-progress', 'pipe:1', '-');
    const span = to != null ? to - from : null;
    const times = [];
    let errBuf = '';
    await U.run(exe, args, {
      token,
      onStderr: (s) => {
        errBuf += s;
        let i;
        while ((i = errBuf.indexOf('\n')) >= 0) {
          const line = errBuf.slice(0, i); errBuf = errBuf.slice(i + 1);
          const m = /pts_time:\s*([\d.]+)/.exec(line);
          if (m && /Parsed_showinfo/.test(line)) times.push(parseFloat(m[1]) + from);
        }
      },
      onStdout: (s) => {
        const m = /out_time_ms=(\d+)/.exec(s);
        if (m && span && onProgress) onProgress(Math.min(1, (+m[1] / 1e6) / span));
      }
    });
    return times;
  };

  /* Extract mono 16 kHz audio from a file (seconds range optional). */
  F.extractAudio = async function (file, out, { from = 0, to = null, token } = {}) {
    const exe = await F.require();
    const args = ['-hide_banner', '-nostats', '-y'];
    if (from > 0) args.push('-ss', String(from));
    if (to != null) args.push('-to', String(to));
    args.push('-i', file, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', out);
    await U.run(exe, args, { token });
    return out;
  };
})(window);
