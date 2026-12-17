/* Premier Master Tools - shared helpers. Plain browser JS (Chromium 88+), no build step. */
(function (root) {
  'use strict';
  const PMT = root.PMT = root.PMT || {};
  PMT.version = '1.0.0';

  /* Node is available inside Premiere (CEP mixed context); not in a plain browser. */
  let nodeReq = null;
  try { if (typeof root.require === 'function') nodeReq = root.require; } catch (e) { nodeReq = null; }
  PMT.node = nodeReq ? {
    fs: nodeReq('fs'), path: nodeReq('path'), os: nodeReq('os'),
    cp: nodeReq('child_process'), https: nodeReq('https'), http: nodeReq('http'),
    url: nodeReq('url'), crypto: nodeReq('crypto'), Buffer: nodeReq('buffer').Buffer
  } : null;
  PMT.inCEP = !!(root.__adobe_cep__);

  const U = PMT.util = {};

  U.clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  U.lerp = (a, b, t) => a + (b - a) * t;
  U.uid = (p = 'id') => p + '-' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  U.sleep = (ms) => new Promise(r => setTimeout(r, ms));
  U.nextFrame = () => new Promise(r => requestAnimationFrame(() => r()));
  U.deepClone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
  U.isObj = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
  U.deepMerge = (base, over) => {
    if (!U.isObj(base) || !U.isObj(over)) return over === undefined ? U.deepClone(base) : U.deepClone(over);
    const out = U.deepClone(base);
    for (const k of Object.keys(over)) out[k] = (U.isObj(base[k]) && U.isObj(over[k])) ? U.deepMerge(base[k], over[k]) : U.deepClone(over[k]);
    return out;
  };
  U.get = (obj, path, def) => {
    const parts = String(path).split('.');
    let cur = obj;
    for (const p of parts) { if (cur == null) return def; cur = cur[p]; }
    return cur === undefined ? def : cur;
  };
  U.set = (obj, path, value) => {
    const parts = String(path).split('.');
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) { if (!U.isObj(cur[parts[i]])) cur[parts[i]] = {}; cur = cur[parts[i]]; }
    cur[parts[parts.length - 1]] = value;
  };

  U.debounce = (fn, ms) => {
    let t = 0;
    const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
    d.cancel = () => clearTimeout(t);
    return d;
  };
  U.throttle = (fn, ms) => {
    let last = 0, t = 0, pending = null;
    return (...a) => {
      const now = Date.now();
      pending = a;
      if (now - last >= ms) { last = now; fn(...a); pending = null; }
      else if (!t) t = setTimeout(() => { t = 0; last = Date.now(); if (pending) fn(...pending); pending = null; }, ms - (now - last));
    };
  };

  /* Time formatting. */
  U.fmtTime = (sec, withMs = false) => {
    if (!isFinite(sec)) return '--:--';
    const neg = sec < 0; sec = Math.abs(sec);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
    const ms = Math.floor((sec % 1) * 100);
    const base = (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(s).padStart(2, '0');
    return (neg ? '-' : '') + base + (withMs ? '.' + String(ms).padStart(2, '0') : '');
  };
  U.fmtDuration = (sec) => {
    if (!isFinite(sec) || sec < 0) return '0 s';
    if (sec < 60) return (Math.round(sec * 10) / 10) + ' s';
    const m = Math.floor(sec / 60), s = Math.round(sec % 60);
    if (m < 60) return m + ' min ' + (s ? s + ' s' : '');
    return Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
  };
  U.fmtYouTube = (sec) => {
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') : m + ':' + String(s).padStart(2, '0');
  };
  U.fmtNum = (n, digits = 0) => Number(n).toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });
  U.fmtBytes = (b) => {
    if (b < 1024) return b + ' B';
    const u = ['KB', 'MB', 'GB', 'TB']; let i = -1;
    do { b /= 1024; i++; } while (b >= 1024 && i < u.length - 1);
    return (Math.round(b * 10) / 10) + ' ' + u[i];
  };
  U.plural = (n, one, many) => n + ' ' + (n === 1 ? one : (many || one + 's'));

  U.escapeHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* Tiny element builder: h('div.card#id', {attrs/on...}, children). */
  U.h = (sel, props, ...kids) => {
    if (props == null || typeof props !== 'object' || Array.isArray(props) || props instanceof Node) { kids.unshift(props); props = {}; }
    const m = /^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i.exec(sel) || [];
    const el = document.createElement(m[1] || 'div');
    (m[2] || '').replace(/([.#])([\w-]+)/g, (_, t, v) => { if (t === '.') el.classList.add(v); else el.id = v; return ''; });
    for (const k of Object.keys(props)) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === 'class' || k === 'className') { String(v).split(/\s+/).filter(Boolean).forEach(c => el.classList.add(c)); }
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'text') el.textContent = v;
      else if (k in el && k !== 'list' && k !== 'form' && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    const add = (c) => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) { c.forEach(add); return; }
      el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    };
    kids.forEach(add);
    return el;
  };
  U.clear = (el) => { while (el && el.firstChild) el.removeChild(el.firstChild); return el; };

  /* Event bus. */
  const handlers = {};
  PMT.on = (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); return () => PMT.off(ev, fn); };
  PMT.off = (ev, fn) => { if (handlers[ev]) handlers[ev] = handlers[ev].filter(f => f !== fn); };
  PMT.emit = (ev, data) => { (handlers[ev] || []).slice().forEach(f => { try { f(data); } catch (e) { console.error('[PMT] handler error', ev, e); } }); };

  /* Logging kept in memory for Settings > About > Diagnostics. */
  const logBuf = [];
  PMT.log = (...a) => {
    const line = new Date().toISOString().slice(11, 23) + ' ' + a.map(x => (typeof x === 'string' ? x : (x instanceof Error ? x.message : JSON.stringify(x)))).join(' ');
    logBuf.push(line);
    if (logBuf.length > 800) logBuf.splice(0, logBuf.length - 800);
    if (PMT.debug) console.log('[PMT]', ...a);
  };
  PMT.logText = () => logBuf.join('\n');

  /* Ticks (Premiere's time unit): 254016000000 per second. */
  PMT.TICKS = 254016000000;
  U.secToTicks = (s) => Math.round(s * PMT.TICKS);
  U.ticksToSec = (t) => Number(t) / PMT.TICKS;

  /* Cancellation token shared by long tasks. */
  U.cancelToken = () => {
    const t = { cancelled: false, reasons: [] };
    t.cancel = (why) => { t.cancelled = true; if (why) t.reasons.push(why); };
    t.check = () => { if (t.cancelled) { const e = new Error('Stopped'); e.cancelled = true; throw e; } };
    return t;
  };

  /* File helpers (Node only). */
  U.dataDir = () => {
    if (!PMT.node) return null;
    const { path, os, fs } = PMT.node;
    let base;
    try {
      const sys = root.__adobe_cep__ && root.__adobe_cep__.getSystemPath ? root.__adobe_cep__.getSystemPath('userData') : null;
      if (sys) {
        base = decodeURIComponent(String(sys).replace(/^file:\/\//, ''));
        if (/^\/[A-Za-z]:/.test(base)) base = base.slice(1); /* "/C:/Users/..." on Windows */
      } else base = null;
    } catch (e) { base = null; }
    if (!base) base = process.platform === 'win32' ? (process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')) : path.join(os.homedir(), 'Library', 'Application Support');
    if (process.platform !== 'win32' && /^[A-Za-z]:/.test(base)) base = path.join(os.homedir(), 'Library', 'Application Support');
    const dir = path.join(base, 'EG', 'PremierMasterTools');
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* reported when used */ }
    return dir;
  };
  U.tempDir = () => {
    if (!PMT.node) return null;
    const { path, os, fs } = PMT.node;
    const dir = path.join(os.tmpdir(), 'PremierMasterTools');
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* ignore */ }
    return dir;
  };
  U.tempFile = (name) => PMT.node ? PMT.node.path.join(U.tempDir(), name) : name;
  U.writeText = async (p, text) => { await PMT.node.fs.promises.writeFile(p, text, 'utf8'); return p; };
  U.readText = async (p) => PMT.node.fs.promises.readFile(p, 'utf8');
  U.exists = (p) => { try { return !!p && PMT.node && PMT.node.fs.existsSync(p); } catch (e) { return false; } };
  U.safeName = (s) => String(s || 'untitled').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'untitled';

  /* Run a process and collect output, with optional progress parsing and cancel. */
  U.run = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
    if (!PMT.node) { reject(new Error('This needs Premiere (Node is not available in a browser).')); return; }
    let child;
    try {
      child = PMT.node.cp.spawn(cmd, args, { windowsHide: true, cwd: opts.cwd, env: Object.assign({}, process.env, opts.env || {}) });
    } catch (e) { reject(e); return; }
    let out = '', err = '';
    const cap = opts.maxBuffer || 64 * 1024 * 1024;
    child.stdout.on('data', d => { const s = d.toString(); if (out.length < cap) out += s; if (opts.onStdout) opts.onStdout(s); });
    child.stderr.on('data', d => { const s = d.toString(); if (err.length < cap) err += s; if (opts.onStderr) opts.onStderr(s); });
    child.on('error', e => reject(e));
    child.on('close', code => {
      if (opts.token && opts.token.cancelled) { const e = new Error('Stopped'); e.cancelled = true; reject(e); return; }
      if (code === 0 || opts.allowFail) resolve({ code, out, err });
      else { const e = new Error((err || out || ('exit code ' + code)).trim().split('\n').slice(-6).join('\n')); e.code = code; reject(e); }
    });
    if (opts.token) {
      const iv = setInterval(() => {
        if (opts.token.cancelled) { try { child.kill(); } catch (e) { /* ignore */ } clearInterval(iv); }
      }, 200);
      child.on('close', () => clearInterval(iv));
    }
  });

  /* Which executable on PATH (Node only). */
  U.which = async (name) => {
    if (!PMT.node) return null;
    try {
      const r = await U.run(process.platform === 'win32' ? 'where' : 'which', [name], { allowFail: true });
      const line = (r.out || '').split(/\r?\n/).map(s => s.trim()).find(Boolean);
      return line && U.exists(line) ? line : null;
    } catch (e) { return null; }
  };

  /* Sorting helper. */
  U.byNum = (k) => (a, b) => a[k] - b[k];

  /* Seeded random (for repeatable "random" choices like SFX order). */
  U.rng = (seed = 1) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  /* Contrast helpers (WCAG relative luminance). */
  U.hexToRgb = (hex) => {
    const h = String(hex).replace('#', '');
    const v = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
    return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
  };
  U.rgbToHex = (r, g, b) => '#' + [r, g, b].map(x => U.clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0')).join('');
  U.luminance = (hex) => {
    const c = U.hexToRgb(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  U.contrast = (a, b) => { const la = U.luminance(a), lb = U.luminance(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
  U.blend = (a, b, k) => { const x = U.hexToRgb(a), y = U.hexToRgb(b); return U.rgbToHex(x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k); };
  /* Qt-style lighter/darker on HSV value. */
  U.scaleValue = (hex, factor) => {
    let [r, g, b] = U.hexToRgb(hex);
    const max = Math.max(r, g, b);
    if (factor > 1 && max * factor > 255) {
      /* Qt lighter(): when value overflows, desaturate toward white */
      const over = max * factor - 255;
      r = Math.min(255, r * factor + over * 0.5); g = Math.min(255, g * factor + over * 0.5); b = Math.min(255, b * factor + over * 0.5);
      return U.rgbToHex(r, g, b);
    }
    return U.rgbToHex(r * factor, g * factor, b * factor);
  };
  U.alpha = (hex, a) => { const [r, g, b] = U.hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; };
})(window);
