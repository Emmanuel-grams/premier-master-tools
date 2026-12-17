/* Controls: buttons, sliders with numbers, switches, segmented controls, chips, track pickers,
 * collapsible "More options", notices, empty states, menus, dialogs and tooltips.
 * Every control has a visible label, keyboard access and all its states. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const h = U.h;

  /* Translation hook: every visible string passes through here (English built in). */
  PMT.strings = PMT.strings || {};
  PMT.tx = function (s, vars) {
    let out = (PMT.strings[s] !== undefined ? PMT.strings[s] : s);
    if (vars) out = String(out).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
    return out;
  };
  const tx = PMT.tx;

  const C = PMT.ui = {};
  let uid = 0;
  const nextId = (p) => (p || 'c') + (++uid);

  /* ------------------------------------------------------------ buttons */
  C.button = function ({ label, icon, kind = '', onClick, tip, disabled, small, id, type = 'button', aria } = {}) {
    const b = h('button.btn', { type, class: [kind, small ? 'small' : ''].join(' '), disabled: !!disabled, id });
    if (icon) b.appendChild(PMT.icon(icon, small ? 14 : 16));
    if (label) b.appendChild(h('span', tx(label)));
    if (tip) b.dataset.tip = tx(tip);
    if (aria) b.setAttribute('aria-label', tx(aria));
    if (onClick) b.addEventListener('click', (e) => { if (!b.disabled) onClick(e); });
    return b;
  };
  C.iconButton = function (icon, tip, onClick, { pressed, small, cls, id } = {}) {
    const b = h('button.tbtn', { type: 'button', class: [small ? 'small' : '', cls || ''].join(' '), 'aria-label': tx(tip), id });
    b.dataset.tip = tx(tip);
    b.appendChild(PMT.icon(icon, small ? 14 : 16));
    if (pressed !== undefined) b.setAttribute('aria-pressed', String(!!pressed));
    if (onClick) b.addEventListener('click', onClick);
    return b;
  };

  /* --------------------------------------------------------- number fmt */
  const digitsFor = (step) => { const s = String(step || 1); const i = s.indexOf('.'); return i < 0 ? 0 : Math.min(3, s.length - i - 1); };
  const fmtVal = (v, d) => (d ? Number(v).toFixed(d) : String(Math.round(v)));

  /*
   * Slider with a number box. def: { label, min, max, step, unit, help, def, digits, log }
   * onChange(value, final)
   */
  C.slider = function (def, value, onChange) {
    const id = nextId('sl');
    const d = def.digits != null ? def.digits : digitsFor(def.step);
    const wrap = h('div.param');
    const lbl = h('label.lbl', { for: id + 'n' }, tx(def.label));
    const num = h('input.input.num.small', { id: id + 'n', type: 'text', inputmode: 'decimal', 'aria-label': tx(def.label) + (def.unit ? ' (' + def.unit + ')' : ''), spellcheck: false });
    const unit = def.unit ? h('span.unit', def.unit) : null;
    const range = h('input.range', { id, type: 'range', min: def.min, max: def.max, step: def.step || 1, 'aria-label': tx(def.label) });
    const row = h('div.plabel', lbl, num, unit);
    wrap.append(row, range);
    if (def.help) wrap.appendChild(h('div.help', tx(def.help)));
    let cur = value;
    function show(v) {
      cur = v;
      num.value = fmtVal(v, d);
      range.value = v;
      const p = (v - def.min) / ((def.max - def.min) || 1);
      range.style.setProperty('--fill', (U.clamp(p, 0, 1) * 100).toFixed(2) + '%');
      if (def.def !== undefined) wrap.classList.toggle('changed', Math.abs(v - def.def) > 1e-9);
    }
    function set(v, final) {
      v = Number(v);
      if (!isFinite(v)) { show(cur); return; }
      v = U.clamp(v, def.hardMin != null ? def.hardMin : def.min, def.hardMax != null ? def.hardMax : def.max);
      const st = def.step || 1;
      v = Math.round(v / st) * st;
      v = Number(v.toFixed(6));
      show(v);
      onChange(v, final);
    }
    range.addEventListener('input', () => set(range.value, false));
    range.addEventListener('change', () => set(range.value, true));
    num.addEventListener('change', () => set(num.value.replace(',', '.'), true));
    num.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const st = (def.step || 1) * (e.shiftKey ? 10 : 1);
        set(cur + (e.key === 'ArrowUp' ? st : -st), true);
      } else if (e.key === 'Enter') { set(num.value.replace(',', '.'), true); num.select(); }
      else if (e.key === 'Escape') { show(cur); num.blur(); }
    });
    num.addEventListener('wheel', (e) => {
      if (document.activeElement !== num) return;
      e.preventDefault();
      set(cur + (e.deltaY < 0 ? 1 : -1) * (def.step || 1) * (e.shiftKey ? 10 : 1), true);
    }, { passive: false });
    num.addEventListener('focus', () => setTimeout(() => num.select(), 0));
    if (def.def !== undefined) {
      lbl.dataset.default = '1';
      lbl.dataset.tip = tx('Double-click to reset to {v}', { v: fmtVal(def.def, d) + (def.unit ? ' ' + def.unit : '') });
      lbl.addEventListener('dblclick', () => set(def.def, true));
    }
    show(value);
    wrap.setValue = show;
    wrap.extra = row;
    return wrap;
  };

  C.switchEl = function (checked, onChange, aria) {
    const input = h('input', { type: 'checkbox', role: 'switch', 'aria-label': aria ? tx(aria) : null });
    input.checked = !!checked;
    input.addEventListener('change', () => onChange(input.checked));
    const sw = h('span.switch', input, h('span.trk'), h('span.knb'));
    sw.input = input;
    return sw;
  };
  C.toggle = function (def, value, onChange) {
    const wrap = h('div.param');
    const id = nextId('tg');
    const mark = (v) => { if (def.def !== undefined) wrap.classList.toggle('changed', v !== def.def); };
    const sw = C.switchEl(value, (v) => { onChange(v, true); mark(v); }, def.label);
    sw.input.id = id;
    const lbl = h('label.lbl', { for: id }, tx(def.label));
    wrap.appendChild(h('div.prow', h('div.plabel', lbl), sw));
    if (def.help) wrap.appendChild(h('div.help', tx(def.help)));
    mark(value);
    return wrap;
  };
  C.checkbox = function (label, checked, onChange) {
    const input = h('input', { type: 'checkbox' });
    input.checked = !!checked;
    input.addEventListener('change', () => onChange(input.checked));
    return h('label.check', input, h('span', tx(label)));
  };

  /* Segmented control: radio group with arrow-key movement. */
  C.segmented = function (options, value, onChange, { label, full } = {}) {
    const seg = h('div.seg', { role: 'radiogroup', 'aria-label': label ? tx(label) : null, class: full ? 'full' : '' });
    const btns = options.map(o => {
      const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(o.v === value), tabindex: o.v === value ? '0' : '-1' }, tx(o.label));
      if (o.tip) b.dataset.tip = tx(o.tip);
      b.addEventListener('click', () => pick(o.v, true));
      b.addEventListener('keydown', (e) => {
        const i = options.findIndex(x => x.v === value);
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); const n = options[(i + 1) % options.length]; pick(n.v, true); btns[options.indexOf(n)].focus(); }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); const n = options[(i - 1 + options.length) % options.length]; pick(n.v, true); btns[options.indexOf(n)].focus(); }
      });
      seg.appendChild(b);
      return b;
    });
    function pick(v, fire) {
      value = v;
      btns.forEach((b, i) => { const on = options[i].v === v; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
      if (fire) onChange(v);
    }
    seg.setValue = (v) => pick(v, false);
    return seg;
  };

  C.select = function (options, value, onChange, { aria, id } = {}) {
    const sel = h('select.select', { 'aria-label': aria ? tx(aria) : null, id });
    for (const o of options) {
      if (o.group) { const g = h('optgroup', { label: tx(o.group) }); for (const x of o.items) g.appendChild(h('option', { value: String(x.v) }, tx(x.label))); sel.appendChild(g); }
      else sel.appendChild(h('option', { value: String(o.v), disabled: o.disabled || null }, tx(o.label)));
    }
    sel.value = String(value);
    sel.addEventListener('change', () => {
      const o = options.flatMap(x => x.group ? x.items : [x]).find(x => String(x.v) === sel.value);
      onChange(o ? o.v : sel.value);
    });
    return sel;
  };

  /* Chips: single or multi choice. values: array (multi) or value. */
  C.chips = function (options, values, onChange, { multi = true, label } = {}) {
    const box = h('div.chips', { role: multi ? 'group' : 'radiogroup', 'aria-label': label ? tx(label) : null });
    let cur = multi ? (values || []).slice() : values;
    const btns = options.map(o => {
      const on = multi ? cur.includes(o.v) : cur === o.v;
      const b = h('button.chip', { type: 'button', 'aria-pressed': String(on) }, o.icon ? PMT.icon(o.icon, 13) : null, tx(o.label));
      if (o.tip) b.dataset.tip = tx(o.tip);
      b.addEventListener('click', () => {
        if (multi) {
          cur = cur.includes(o.v) ? cur.filter(x => x !== o.v) : cur.concat([o.v]);
          if (!cur.length && o.required !== false && options.length) { /* at least one stays on when required */ }
        } else cur = o.v;
        refresh();
        onChange(multi ? cur.slice() : cur);
      });
      box.appendChild(b);
      return b;
    });
    function refresh() { btns.forEach((b, i) => b.setAttribute('aria-pressed', String(multi ? cur.includes(options[i].v) : cur === options[i].v))); }
    return box;
  };

  C.textInput = function (value, onChange, { placeholder, aria, type = 'text', live, mono } = {}) {
    const i = h('input.input', { type, placeholder: placeholder ? tx(placeholder) : null, 'aria-label': aria ? tx(aria) : null, spellcheck: false });
    if (mono) i.classList.add('mono');
    i.value = value == null ? '' : value;
    i.addEventListener(live ? 'input' : 'change', () => onChange(i.value));
    return i;
  };

  C.fileInput = function (value, onChange, { types = [], folder = false, aria, placeholder, save = false, saveName } = {}) {
    const inp = C.textInput(value, onChange, { aria, placeholder: placeholder || (folder ? 'Choose a folder' : 'Choose a file'), mono: false });
    const browse = C.button({
      label: 'Browse…', onClick: async () => {
        let p = null;
        if (save) p = await PMT.host.pickSave({ title: aria || 'Save as', name: saveName || 'file', types });
        else { const r = await PMT.host.pickFiles({ folder, types, title: aria || 'Choose' }); p = r && r[0]; }
        if (p) { inp.value = p; onChange(p); }
      }
    });
    return h('div.input-group', inp, browse);
  };

  /* Words list edited as comma-separated text. */
  C.wordList = function (value, onChange, { placeholder, aria } = {}) {
    const ta = h('textarea.input', { rows: 2, placeholder: placeholder ? tx(placeholder) : null, 'aria-label': aria ? tx(aria) : null, spellcheck: false });
    ta.value = (value || []).join(', ');
    ta.addEventListener('change', () => onChange(ta.value.split(/[,\n]/).map(s => s.trim()).filter(Boolean)));
    return ta;
  };

  /* -------------------------------------------------- parameter builder */
  /*
   * def.type: slider | toggle | seg | select | text | textarea | file | chips | words | tracks | info | color
   * ctx: { seq } for track pickers.
   */
  C.param = function (def, value, onChange, ctx = {}) {
    const t = def.type || 'slider';
    if (t === 'slider') return C.slider(def, value, onChange);
    if (t === 'toggle') return C.toggle(def, value, onChange);
    if (t === 'info') return h('div.param', h('div.help', { style: { marginTop: 0 } }, tx(typeof def.text === 'function' ? def.text(ctx) : def.text)));
    const wrap = h('div.param');
    const id = nextId('p');
    const lbl = h('label.lbl', { for: id }, tx(def.label));
    wrap.appendChild(h('div.plabel', lbl));
    let ctl;
    const mark = (v) => { if (def.def !== undefined) wrap.classList.toggle('changed', JSON.stringify(v) !== JSON.stringify(def.def)); };
    const ch = (v) => { mark(v); onChange(v, true); };
    if (t === 'seg') ctl = C.segmented(resolveOptions(def, ctx), value, ch, { label: def.label, full: true });
    else if (t === 'select') { ctl = C.select(resolveOptions(def, ctx), value, ch, { aria: def.label }); }
    else if (t === 'text') ctl = C.textInput(value, ch, { placeholder: def.placeholder, aria: def.label, type: def.inputType || 'text' });
    else if (t === 'textarea') {
      ctl = h('textarea.input', { rows: def.rows || 3, placeholder: def.placeholder ? tx(def.placeholder) : null, 'aria-label': tx(def.label), spellcheck: true });
      ctl.value = value || '';
      ctl.addEventListener('change', () => ch(ctl.value));
    }
    else if (t === 'file') ctl = C.fileInput(value, ch, { types: def.types || [], folder: !!def.folder, aria: def.label, placeholder: def.placeholder });
    else if (t === 'chips') ctl = C.chips(resolveOptions(def, ctx), value, ch, { multi: def.multi !== false, label: def.label });
    else if (t === 'words') ctl = C.wordList(value, ch, { placeholder: def.placeholder, aria: def.label });
    else if (t === 'tracks') ctl = C.trackPicker(def, value, ch, ctx);
    else if (t === 'color') { ctl = h('input.input', { type: 'color', style: { width: '56px', padding: '2px' } }); ctl.value = value || '#ffffff'; ctl.addEventListener('change', () => ch(ctl.value)); }
    else ctl = h('div', String(value));
    if (ctl.id === '' && ctl.tagName !== 'DIV') ctl.id = id; else lbl.removeAttribute('for');
    wrap.appendChild(ctl);
    if (def.help) wrap.appendChild(h('div.help', tx(def.help)));
    mark(value);
    return wrap;
  };
  function resolveOptions(def, ctx) { return typeof def.options === 'function' ? def.options(ctx) : def.options; }

  /* Track picker from the active sequence (A1 Host mic...). value: array of indices, or 'mix', or index (single). */
  C.trackPicker = function (def, value, onChange, ctx) {
    const seq = ctx.seq;
    const kind = def.kind || 'audio';
    const list = seq ? (seq[kind] || []) : [];
    const prefix = kind === 'audio' ? 'A' : 'V';
    if (!list.length) return h('div.help', { style: { marginTop: 0 } }, tx('Open a sequence to choose tracks.'));
    const opts = [];
    if (def.mix) opts.push({ v: 'mix', label: def.mixLabel || 'Whole mix', tip: 'Listen to everything you hear in the sequence' });
    for (const t of list) {
      const nm = t.name && !/^(Audio|Video) \d+$/.test(t.name) ? ' ' + t.name : '';
      opts.push({ v: t.index, label: prefix + (t.index + 1) + nm, tip: (t.locked ? tx('Locked') + ' · ' : '') + U.plural(t.clips, 'clip') });
    }
    if (def.none) opts.unshift({ v: -1, label: def.noneLabel || 'None' });
    if (def.autoOption) opts.unshift({ v: 'auto', label: def.autoLabel || 'Find it', tip: def.autoTip || 'Let the panel pick the track' });
    if (def.multi === false) {
      if (opts.length > 6) return C.select(opts, value, onChange, { aria: def.label });
      return C.chips(opts, value, onChange, { multi: false, label: def.label });
    }
    const vals = value === 'mix' || value == null ? ['mix'] : (Array.isArray(value) ? value : [value]);
    return C.chips(opts, vals, (v) => {
      /* "Whole mix" and single tracks exclude each other */
      let out = v;
      if (v.includes('mix') && v.length > 1) out = (vals.includes('mix')) ? v.filter(x => x !== 'mix') : ['mix'];
      if (!out.length) out = def.mix ? ['mix'] : [list[0].index];
      onChange(out.includes('mix') ? 'mix' : out);
      if (JSON.stringify(out) !== JSON.stringify(v)) PMT.emit('tool:rerender');
    }, { multi: true, label: def.label });
  };

  /* ---------------------------------------------------- containers etc. */
  const moreState = {};
  C.more = function (key, title, kids, { open } = {}) {
    const d = h('details.more');
    d.open = moreState[key] !== undefined ? moreState[key] : !!open;
    const sum = h('summary', PMT.icon('right', 14), h('span', tx(title)));
    sum.querySelector('.ico').classList.add('chev');
    d.append(sum, h('div.more-body', kids));
    d.addEventListener('toggle', () => { moreState[key] = d.open; });
    return d;
  };
  C.section = function (title, kids, { note, actions } = {}) {
    return h('section.section', title ? h('div.sec-title', h('span', tx(title)), h('span.grow'), actions || null) : null, note ? h('div.sec-note', tx(note)) : null, kids);
  };
  C.notice = function (kind, text, actions) {
    const icon = { info: 'info', warn: 'warn', bad: 'error', good: 'good' }[kind] || 'info';
    const body = h('div.body', typeof text === 'string' ? h('div', tx(text)) : text);
    if (actions && actions.length) body.appendChild(h('div.acts', actions));
    return h('div.notice', { class: kind, role: kind === 'bad' ? 'alert' : 'status' }, PMT.icon(icon), body);
  };
  C.empty = function (icon, title, text, action) {
    const big = h('div.big', PMT.icon(icon, 36));
    return h('div.empty', big, h('h3', tx(title)), text ? h('p', tx(text)) : null, action || null);
  };
  C.stats = function (items) {
    return h('div.stats', items.map(s => h('div.stat', { class: s.accent ? 'accent' : '', 'aria-label': tx(s.k) + ': ' + s.v }, h('div.v', String(s.v)), h('div.k', tx(s.k)))));
  };

  /* ---------------------------------------------------------- pop-ups */
  let openPopup = null;
  C.closePopup = function () { if (openPopup) { const p = openPopup; openPopup = null; p.close(); } };
  /* Place a pop-up under (or over) an anchor inside #app. */
  C.popupAt = function (el, anchor, { align = 'left', width } = {}) {
    C.closePopup();
    const app = document.getElementById('app');
    app.appendChild(el);
    const ar = anchor.getBoundingClientRect(), pr = app.getBoundingClientRect();
    const z = parseFloat(document.body.style.zoom) || 1;
    if (width) el.style.width = width + 'px';
    /* never wider than the panel */
    if (el.offsetWidth > pr.width / z - 8) el.style.width = Math.max(120, pr.width / z - 8) + 'px';
    const w = el.offsetWidth, hgt = el.offsetHeight;
    let x = (align === 'right' ? ar.right - w * z : ar.left) - pr.left;
    let y = ar.bottom + 4 - pr.top;
    x = U.clamp(x / z, 4, pr.width / z - w - 4);
    if ((y / z) + hgt > pr.height / z - 4) y = Math.max(4, (ar.top - pr.top) / z - hgt - 4) * z;
    el.style.left = x + 'px';
    el.style.top = (y / z) + 'px';
    const onDown = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) C.closePopup(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); C.closePopup(); anchor.focus && anchor.focus(); } };
    setTimeout(() => document.addEventListener('mousedown', onDown, true), 0);
    document.addEventListener('keydown', onKey, true);
    openPopup = { el, close() { document.removeEventListener('mousedown', onDown, true); document.removeEventListener('keydown', onKey, true); el.remove(); } };
    return openPopup;
  };

  /* Menu: items [{label, icon, hint, onClick, danger, disabled} | 'sep' | {head}] */
  C.menu = function (anchor, items, opts = {}) {
    const m = h('div.popup.menu', { role: 'menu' });
    const btns = [];
    for (const it of items) {
      if (it === 'sep') { m.appendChild(h('div.msep', { role: 'separator' })); continue; }
      if (it.head) { m.appendChild(h('div.mhead', tx(it.head))); continue; }
      const b = h('button.mi', { type: 'button', role: 'menuitem', class: it.danger ? 'danger' : '', disabled: !!it.disabled }, it.icon ? PMT.icon(it.icon) : h('span', { style: { width: '16px' } }), h('span.grow', tx(it.label)), it.hint ? h('span.hint', it.hint) : null);
      b.addEventListener('click', () => { C.closePopup(); it.onClick && it.onClick(); });
      m.appendChild(b);
      btns.push(b);
    }
    m.addEventListener('keydown', (e) => {
      const i = btns.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
      if (e.key === 'Home') { e.preventDefault(); btns[0].focus(); }
      if (e.key === 'End') { e.preventDefault(); btns[btns.length - 1].focus(); }
    });
    C.popupAt(m, anchor, { align: opts.align || 'right' });
    if (btns[0]) btns[0].focus();
    return m;
  };

  /* Dialog: resolves with the chosen action's value (Esc / backdrop -> null). */
  C.dialog = function ({ title, text, body, actions = [{ label: 'Close', value: null }] }) {
    return new Promise((resolve) => {
      const app = document.getElementById('app');
      const prevFocus = document.activeElement;
      const scrim = h('div.scrim');
      const titleId = nextId('dlg');
      const dlg = h('div.dialog', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId });
      const content = h('div.d-body', h('h2', { id: titleId }, tx(title)), text ? h('p', tx(text)) : null, body || null);
      const acts = h('div.d-acts');
      const close = (v) => { document.removeEventListener('keydown', onKey, true); scrim.remove(); if (prevFocus && prevFocus.focus) prevFocus.focus(); resolve(v); };
      let primary = null;
      for (const a of actions) {
        const b = C.button({ label: a.label, kind: a.kind || '', onClick: () => close(a.value) });
        if (a.kind === 'accent') primary = b;
        acts.appendChild(b);
      }
      dlg.append(content, acts);
      scrim.appendChild(dlg);
      scrim.addEventListener('mousedown', (e) => { if (e.target === scrim) close(null); });
      const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); }
        if (e.key === 'Tab') {
          const f = Array.from(dlg.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')).filter(x => !x.disabled);
          if (!f.length) return;
          const i = f.indexOf(document.activeElement);
          if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
          else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
        }
      };
      document.addEventListener('keydown', onKey, true);
      app.appendChild(scrim);
      const firstInput = dlg.querySelector('input, textarea, select');
      (firstInput || primary || acts.lastChild).focus();
    });
  };
  C.confirm = (title, text, verb, danger) => C.dialog({ title, text, actions: [{ label: 'Cancel', value: false }, { label: verb, kind: danger ? 'accent danger' : 'accent', value: true }] });
  C.prompt = async (title, label, value) => {
    const inp = h('input.input', { type: 'text', 'aria-label': tx(label) });
    inp.value = value || '';
    let result = null;
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { result = inp.value; inp.closest('.dialog').querySelector('.btn.accent').click(); } });
    const ok = await C.dialog({ title, body: h('div', h('label.dim', { style: { display: 'block', marginBottom: '6px' } }, tx(label)), inp), actions: [{ label: 'Cancel', value: false }, { label: 'Save', kind: 'accent', value: true }] });
    return ok ? (result !== null ? result : inp.value) : null;
  };

  /* ---------------------------------------------------------- tooltips */
  let tipEl = null, tipTimer = 0, tipFor = null;
  function hideTip() { clearTimeout(tipTimer); tipFor = null; if (tipEl) { tipEl.remove(); tipEl = null; } }
  C.initTooltips = function () {
    document.addEventListener('mouseover', (e) => {
      const t = e.target.closest ? e.target.closest('[data-tip]') : null;
      if (t === tipFor) return;
      hideTip();
      if (!t || PMT.store.get('appearance.tooltips') === false) return;
      tipFor = t;
      tipTimer = setTimeout(() => {
        if (!document.body.contains(t)) return;
        tipEl = h('div.tooltip', { role: 'tooltip' }, t.dataset.tip);
        document.body.appendChild(tipEl);
        const r = t.getBoundingClientRect(), z = parseFloat(document.body.style.zoom) || 1;
        const w = tipEl.offsetWidth, hh = tipEl.offsetHeight;
        let x = (r.left + r.width / 2) / z - w / 2, y = r.bottom / z + 6;
        const vw = root.innerWidth / z, vh = root.innerHeight / z;
        x = U.clamp(x, 4, vw - w - 4);
        if (y + hh > vh - 4) y = r.top / z - hh - 6;
        tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
      }, 550);
    });
    document.addEventListener('mousedown', hideTip, true);
    document.addEventListener('keydown', hideTip, true);
    document.addEventListener('wheel', hideTip, { passive: true, capture: true });
  };
})(window);
