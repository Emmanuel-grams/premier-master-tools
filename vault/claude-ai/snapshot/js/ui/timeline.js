/* Review timeline: waveform (from the analysis features), planned cuts and other regions,
 * markers, an optional threshold line that can be dragged, lanes (multicam), zoom and pan.
 * Click a region to keep or cut it; click elsewhere to move Premiere's playhead there.
 * Keyboard: [ and ] go through regions, Space keeps/cuts, Enter moves the playhead, + - 0 zoom. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const h = U.h;
  const tx = (s, v) => PMT.tx(s, v);

  const FLOOR = -66;
  const RULER = 16;

  PMT.timeline = function (opts = {}) {
    const height = opts.height || 132;
    const wrap = h('div.preview');
    const canvas = h('canvas', { tabindex: '0', role: 'img', 'aria-label': tx('Waveform preview') });
    canvas.style.height = height + 'px';
    const tip = h('div.tip');
    const info = h('span.grow');
    const legend = h('span.legend');
    const zoomOut = PMT.ui.iconButton('minus', 'Zoom out (-)', () => zoomBy(1.6), { small: true });
    const zoomIn = PMT.ui.iconButton('plus', 'Zoom in (+)', () => zoomBy(1 / 1.6), { small: true });
    const fit = PMT.ui.iconButton('reframe', 'Show everything (0)', () => { view = [d.from, d.to]; draw(); }, { small: true });
    const bar = h('div.pv-bar', info, legend, zoomOut, zoomIn, fit);
    wrap.append(canvas, tip, bar);

    let d = { feat: null, from: 0, to: 1, regions: [], marks: [], threshold: null, lanes: null, laneNames: null, envelope: null };
    let view = [0, 1];
    let colors = {};
    let raf = 0, focusIdx = -1, hoverIdx = -1, dragging = null;
    const api = { el: wrap, canvas };

    function readColors() {
      const cs = getComputedStyle(document.documentElement);
      const g = (n) => cs.getPropertyValue(n).trim();
      colors = {
        bg: g('--editor'), wave: g('--text2'), waveDim: g('--text3'), line: g('--line'), text: g('--text3'), accent: g('--accent'),
        cut: g('--cut'), cutLine: g('--cut-line'), keep: g('--keep'), good: g('--good'), warn: g('--warn'), info: g('--info'), text1: g('--text'),
        lanes: [g('--accent'), g('--info'), g('--good'), g('--warn'), g('--bad'), g('--text2')]
      };
    }
    readColors();
    const offTheme = PMT.on('theme:applied', () => { readColors(); draw(); });

    api.set = function (data) {
      const prevSpan = [d.from, d.to];
      d = Object.assign({ feat: null, from: 0, to: 1, regions: [], marks: [], threshold: null, lanes: null }, data);
      if (!(d.to > d.from)) d.to = d.from + 1;
      if (prevSpan[0] !== d.from || prevSpan[1] !== d.to || view[1] <= view[0]) view = [d.from, d.to];
      view = [U.clamp(view[0], d.from, d.to), U.clamp(view[1], d.from, d.to)];
      if (view[1] - view[0] < 0.5) view = [d.from, d.to];
      if (focusIdx >= d.regions.length) focusIdx = -1;
      const n = d.regions.filter(r => !r.off && r.kind !== 'mark').length;
      canvas.setAttribute('aria-label', data.aria || tx('Waveform preview') + (d.regions.length ? ', ' + n + ' ' + tx('regions') : ''));
      info.textContent = data.info || '';
      U.clear(legend);
      for (const l of (data.legend || [])) legend.appendChild(h('span', h('i', { style: { background: l.color } }), tx(l.label)));
      draw();
    };
    api.destroy = function () { offTheme(); ro.disconnect(); cancelAnimationFrame(raf); };

    /* ------------------------------------------------------------ geometry */
    const W = () => canvas.clientWidth;
    const xOf = (t) => (t - view[0]) / (view[1] - view[0]) * W();
    const tOf = (x) => view[0] + x / W() * (view[1] - view[0]);
    function localXY(e) {
      const r = canvas.getBoundingClientRect();
      const kx = canvas.clientWidth / (r.width || 1), ky = canvas.clientHeight / (r.height || 1);
      return [(e.clientX - r.left) * kx, (e.clientY - r.top) * ky];
    }
    const ampOf = (db) => U.clamp((db - FLOOR) / -FLOOR, 0, 1);

    /* --------------------------------------------------------------- draw */
    function draw() { if (!raf) raf = requestAnimationFrame(paint); }
    function paint() {
      raf = 0;
      const dpr = root.devicePixelRatio || 1;
      const w = W(), hh = height;
      if (!w) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hh * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(hh * dpr); }
      const g = canvas.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, hh);
      g.fillStyle = colors.bg; g.fillRect(0, 0, w, hh);
      const top = RULER, bot = hh - (d.lanes ? 18 : 2), mid = (top + bot) / 2, half = (bot - top) / 2 - 2;

      /* ruler */
      g.fillStyle = colors.text; g.font = '10px ' + getComputedStyle(document.body).fontFamily;
      g.strokeStyle = colors.line; g.lineWidth = 1;
      const span = view[1] - view[0];
      const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
      const step = steps.find(s => w / (span / s) >= 70) || 3600;
      g.beginPath();
      for (let t = Math.ceil(view[0] / step) * step; t <= view[1]; t += step) {
        const x = Math.round(xOf(t)) + 0.5;
        g.moveTo(x, 0); g.lineTo(x, 5);
        g.fillText(U.fmtTime(t, step < 1), x + 3, 10);
      }
      g.stroke();
      g.beginPath(); g.moveTo(0, RULER - 0.5); g.lineTo(w, RULER - 0.5); g.stroke();

      /* regions behind the waveform */
      d.regions.forEach((r, i) => {
        if (r.e < view[0] || r.s > view[1] || r.kind === 'mark') return;
        const x0 = Math.max(0, xOf(r.s)), x1 = Math.min(w, xOf(r.e));
        const wd = Math.max(1, x1 - x0);
        if (r.kind === 'cut' && !r.off) { g.fillStyle = colors.cut; g.fillRect(x0, top, wd, bot - top); }
        else if (r.kind === 'cut' && r.off) {
          g.save(); g.strokeStyle = colors.waveDim; g.setLineDash([3, 3]); g.strokeRect(x0 + 0.5, top + 0.5, wd - 1, bot - top - 1); g.restore();
        } else if (r.kind === 'keep') { g.fillStyle = colors.keep; g.fillRect(x0, top, wd, bot - top); }
        else if (r.kind === 'span') { g.globalAlpha = r.off ? 0.12 : 0.22; g.fillStyle = r.color || colors.accent; g.fillRect(x0, top, wd, bot - top); g.globalAlpha = 1; }
        if (i === hoverIdx || i === focusIdx) {
          g.save(); g.strokeStyle = colors.text1; g.lineWidth = i === focusIdx ? 2 : 1; g.strokeRect(x0 + 1, top + 1, Math.max(1, wd - 2), bot - top - 2); g.restore();
        }
      });

      /* waveform */
      if (d.feat && d.feat.db) {
        const db = d.feat.db, fps = d.feat.fps, off = d.feat.offset || 0;
        g.fillStyle = colors.wave;
        g.globalAlpha = 0.85;
        g.beginPath();
        const cols = Math.ceil(w);
        const tops = new Float32Array(cols);
        for (let x = 0; x < cols; x++) {
          const t0 = tOf(x), t1 = tOf(x + 1);
          const i0 = Math.max(0, Math.floor((t0 - off) * fps)), i1 = Math.min(db.length, Math.max(i0 + 1, Math.ceil((t1 - off) * fps)));
          let mx = -120;
          for (let i = i0; i < i1; i++) if (db[i] > mx) mx = db[i];
          tops[x] = i0 >= db.length ? 0 : ampOf(mx) * half;
        }
        g.moveTo(0, mid);
        for (let x = 0; x < cols; x++) g.lineTo(x, mid - tops[x]);
        for (let x = cols - 1; x >= 0; x--) g.lineTo(x, mid + tops[x]);
        g.closePath(); g.fill();
        g.globalAlpha = 1;
      } else if (d.envelope) {
        /* generic 0..1 envelope [{t, v}] (e.g. a ducking curve) */
      }

      /* cut edges on top */
      g.strokeStyle = colors.cutLine; g.lineWidth = 1;
      g.beginPath();
      for (const r of d.regions) {
        if (r.kind !== 'cut' || r.off || r.e < view[0] || r.s > view[1]) continue;
        const x0 = Math.round(xOf(r.s)) + 0.5, x1 = Math.round(xOf(r.e)) - 0.5;
        g.moveTo(x0, top); g.lineTo(x0, bot);
        if (x1 - x0 > 2) { g.moveTo(x1, top); g.lineTo(x1, bot); }
      }
      g.stroke();

      /* curve overlay (ducking) */
      if (d.curve && d.curve.length) {
        g.strokeStyle = colors.accent; g.lineWidth = 1.5; g.beginPath();
        const yOfDb = (v) => top + 4 + (U.clamp(-v, 0, 40) / 40) * (bot - top - 8);
        d.curve.forEach((p, i) => { const x = xOf(p[0]), y = yOfDb(p[1]); if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); });
        g.stroke();
      }

      /* markers and beat ticks */
      for (const m of d.marks) {
        if (m.t < view[0] || m.t > view[1]) continue;
        const x = Math.round(xOf(m.t)) + 0.5;
        g.strokeStyle = m.color || colors.accent; g.lineWidth = m.strong ? 1.5 : 1; g.globalAlpha = m.strong ? 1 : 0.6;
        g.beginPath(); g.moveTo(x, top); g.lineTo(x, m.short ? top + 10 : bot); g.stroke();
        g.globalAlpha = 1;
        if (m.label && w / ((view[1] - view[0]) / 10) > 30) { g.fillStyle = colors.text1; g.fillText(m.label, x + 3, top + 11); }
      }

      /* threshold */
      if (d.threshold != null) {
        const a = ampOf(d.threshold) * half;
        g.strokeStyle = colors.accent; g.lineWidth = 1; g.setLineDash([4, 3]);
        g.beginPath(); g.moveTo(0, Math.round(mid - a) + 0.5); g.lineTo(w, Math.round(mid - a) + 0.5); g.moveTo(0, Math.round(mid + a) + 0.5); g.lineTo(w, Math.round(mid + a) + 0.5); g.stroke();
        g.setLineDash([]);
        const label = Math.round(d.threshold) + ' dB';
        const tw = g.measureText(label).width + 8;
        g.fillStyle = colors.accent; g.fillRect(w - tw - 4, Math.round(mid - a) - 14, tw, 13);
        g.fillStyle = colors.bg; g.fillText(label, w - tw, Math.round(mid - a) - 4);
      }

      /* lanes (multicam angles) */
      if (d.lanes) {
        const y = hh - 14;
        for (let i = 0; i < d.lanes.length; i++) {
          const ln = d.lanes[i];
          const x0 = Math.max(0, xOf(ln.s)), x1 = Math.min(w, xOf(ln.e));
          if (x1 < 0 || x0 > w) continue;
          g.fillStyle = ln.angle < 0 ? colors.text1 : colors.lanes[ln.angle % colors.lanes.length];
          g.globalAlpha = 0.85;
          g.fillRect(x0, y, Math.max(1, x1 - x0 - 1), 10);
          g.globalAlpha = 1;
        }
      }
      /* view position when zoomed */
      if (view[0] > d.from + 1e-6 || view[1] < d.to - 1e-6) {
        const total = d.to - d.from;
        const vx0 = (view[0] - d.from) / total * w, vx1 = (view[1] - d.from) / total * w;
        g.fillStyle = colors.accent; g.globalAlpha = 0.7; g.fillRect(vx0, RULER - 3, Math.max(4, vx1 - vx0), 2); g.globalAlpha = 1;
      }
    }

    /* -------------------------------------------------------------- input */
    function regionAt(x) {
      const t = tOf(x), tol = (view[1] - view[0]) / W() * 2;
      let best = -1, bestLen = Infinity;
      d.regions.forEach((r, i) => {
        if (r.kind === 'mark' || r.static) return;
        if (t >= r.s - tol && t <= r.e + tol && r.e - r.s < bestLen) { best = i; bestLen = r.e - r.s; }
      });
      return best;
    }
    function nearThreshold(y) {
      if (d.threshold == null || !opts.onThreshold) return false;
      const top = RULER, bot = height - (d.lanes ? 18 : 2), mid = (top + bot) / 2, half = (bot - top) / 2 - 2;
      const a = ampOf(d.threshold) * half;
      return Math.abs(y - (mid - a)) < 6 || Math.abs(y - (mid + a)) < 6;
    }
    function showTip(x, y, text) {
      tip.textContent = text;
      tip.classList.add('on');
      const tw = tip.offsetWidth;
      tip.style.left = U.clamp(x + 10, 2, W() - tw - 2) + 'px';
      tip.style.top = Math.max(2, y - 30) + 'px';
    }
    function regionText(r) {
      const len = r.e - r.s;
      let s = U.fmtTime(r.s, true) + '–' + U.fmtTime(r.e, true) + ' (' + U.fmtDuration(len) + ')';
      if (r.reason) s += ' · ' + r.reason;
      if (r.kind === 'cut') s += ' · ' + (r.off ? tx('kept: click to cut') : tx('click to keep'));
      return s;
    }

    canvas.addEventListener('mousemove', (e) => {
      const [x, y] = localXY(e);
      if (dragging) {
        if (dragging.kind === 'thr') {
          const top = RULER, bot = height - (d.lanes ? 18 : 2), mid = (top + bot) / 2, half = (bot - top) / 2 - 2;
          const a = U.clamp(Math.abs(y - mid) / half, 0, 1);
          const db = Math.round(FLOOR + a * -FLOOR);
          d.threshold = U.clamp(db, -80, -6);
          opts.onThreshold(d.threshold, false);
          draw();
          showTip(x, y, Math.round(d.threshold) + ' dB');
        } else if (dragging.kind === 'pan') {
          const dt = (dragging.x - x) / W() * (view[1] - view[0]);
          if (Math.abs(dragging.x0 - x) > 3) dragging.moved = true;
          dragging.x = x;
          pan(dt);
        }
        return;
      }
      if (nearThreshold(y)) { canvas.style.cursor = 'ns-resize'; showTip(x, y, tx('Drag to change the threshold') + ' (' + Math.round(d.threshold) + ' dB)'); if (hoverIdx !== -1) { hoverIdx = -1; draw(); } return; }
      const i = regionAt(x);
      canvas.style.cursor = i >= 0 ? 'pointer' : 'crosshair';
      if (i !== hoverIdx) { hoverIdx = i; draw(); }
      if (i >= 0) showTip(x, y, regionText(d.regions[i]));
      else showTip(x, y, U.fmtTime(tOf(x), true) + ' · ' + tx('click to move the playhead here'));
    });
    canvas.addEventListener('mouseleave', () => { tip.classList.remove('on'); if (hoverIdx !== -1) { hoverIdx = -1; draw(); } });
    canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const [x, y] = localXY(e);
      if (nearThreshold(y)) { dragging = { kind: 'thr' }; e.preventDefault(); }
      else dragging = { kind: 'pan', x, x0: x, moved: false };
      const up = (ev) => {
        document.removeEventListener('mouseup', up, true);
        const was = dragging; dragging = null;
        if (!was) return;
        if (was.kind === 'thr') { opts.onThreshold(d.threshold, true); return; }
        if (was.moved) return;
        const [ux] = localXY(ev);
        const i = regionAt(ux);
        if (i >= 0 && opts.onToggle && d.regions[i].kind === 'cut') { focusIdx = i; opts.onToggle(d.regions[i], i); }
        else if (opts.onSeek) opts.onSeek(tOf(ux));
      };
      document.addEventListener('mouseup', up, true);
    });
    canvas.addEventListener('dblclick', (e) => {
      const [x] = localXY(e);
      const i = regionAt(x);
      if (i >= 0 && opts.onSeek) opts.onSeek(Math.max(d.from, d.regions[i].s - 1));
    });
    canvas.addEventListener('wheel', (e) => {
      if (!(e.ctrlKey || e.altKey || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) return; /* plain wheel scrolls the page */
      e.preventDefault();
      const [x] = localXY(e);
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) pan((e.shiftKey ? e.deltaY : e.deltaX) / W() * (view[1] - view[0]));
      else zoomBy(e.deltaY > 0 ? 1.25 : 0.8, tOf(x));
    }, { passive: false });

    function pan(dt) {
      const len = view[1] - view[0];
      let a = view[0] + dt;
      a = U.clamp(a, d.from, d.to - len);
      view = [a, a + len];
      draw();
    }
    function zoomBy(k, at) {
      const len = view[1] - view[0];
      const total = d.to - d.from;
      const nl = U.clamp(len * k, Math.min(total, 1), total);
      const c = at == null ? (view[0] + view[1]) / 2 : at;
      const ratio = (c - view[0]) / len;
      let a = c - ratio * nl;
      a = U.clamp(a, d.from, d.to - nl);
      view = [a, a + nl];
      draw();
    }
    api.zoomTo = function (s, e) { const pad = (e - s) * 0.3 + 0.5; view = [Math.max(d.from, s - pad), Math.min(d.to, e + pad)]; draw(); };

    canvas.addEventListener('keydown', (e) => {
      const regs = d.regions.map((r, i) => i).filter(i => d.regions[i].kind !== 'mark' && !d.regions[i].static);
      if (e.key === ']' || e.key === '[') {
        e.preventDefault();
        if (!regs.length) return;
        const pos = regs.indexOf(focusIdx);
        focusIdx = e.key === ']' ? regs[(pos + 1) % regs.length] : regs[(pos - 1 + regs.length) % regs.length];
        const r = d.regions[focusIdx];
        if (r.s < view[0] || r.e > view[1]) api.zoomTo(r.s, r.e);
        draw();
        PMT.ui.announce && PMT.ui.announce(regionText(r));
      } else if (e.key === ' ' && focusIdx >= 0 && opts.onToggle && d.regions[focusIdx].kind === 'cut') { e.preventDefault(); opts.onToggle(d.regions[focusIdx], focusIdx); }
      else if (e.key === 'Enter' && focusIdx >= 0 && opts.onSeek) { e.preventDefault(); opts.onSeek(d.regions[focusIdx].s); }
      else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(0.66); }
      else if (e.key === '-') { e.preventDefault(); zoomBy(1.5); }
      else if (e.key === '0') { e.preventDefault(); view = [d.from, d.to]; draw(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); pan(-(view[1] - view[0]) * 0.2); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); pan((view[1] - view[0]) * 0.2); }
    });

    const ro = new ResizeObserver(() => draw());
    ro.observe(canvas);
    return api;
  };
})(window);
