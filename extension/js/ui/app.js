/* The panel shell: title bar with the name, search and settings; the sequence and style bar;
 * category rail; pages (home, categories, tools, settings, history); status bar; toasts;
 * keyboard shortcuts; width classes. Starts on Home. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const h = U.h;
  const ui = PMT.ui;
  const T = PMT.tools;
  const S = PMT.session;
  const tx = (s, v) => PMT.tx(s, v);
  const isMac = /mac/i.test(navigator.platform || '');

  const app = PMT.app = { route: null, page: null, history: [] };
  let els = {};

  /* =============================================================== shortcuts */
  const ACTIONS = [
    { id: 'search', name: 'Search', keys: 'Ctrl+K', icon: 'search', run: () => focusSearch() },
    { id: 'settings', name: 'Open settings', keys: 'Ctrl+,', icon: 'settings', run: () => app.openSettings() },
    { id: 'autoedit', name: 'Open auto edit', keys: 'Ctrl+Shift+A', icon: 'flash', run: () => app.openTool('autoedit') },
    { id: 'apply', name: 'Press the main button of the page', keys: 'Ctrl+Enter', icon: 'check', run: () => app.page && app.page.primary && app.page.primary() },
    { id: 'analyze', name: 'Analyze again', keys: 'F5', icon: 'refresh', run: () => app.page && app.page.analyze && app.page.analyze(true) },
    { id: 'stop', name: 'Stop what is running', keys: 'Ctrl+.', icon: 'stop', run: () => PMT.tasks.stop() },
    { id: 'back', name: 'Back', keys: 'Alt+Left', icon: 'left', run: () => app.back() },
    { id: 'history', name: 'Open history', keys: 'Ctrl+Shift+H', icon: 'history', run: () => app.openHistory() },
    { id: 'refresh', name: 'Read the timeline again', keys: 'Ctrl+Shift+R', icon: 'refresh', run: () => S.refresh().catch(() => {}) },
    { id: 'theme', name: 'Switch between light and dark', keys: 'Ctrl+Shift+L', icon: 'palette', run: () => toggleTheme() }
  ];
  T.CATEGORIES.forEach((c, i) => ACTIONS.push({ id: 'cat:' + c.id, name: tx('Go to {c}', { c: tx(c.name) }), keys: 'Alt+' + (i + 1), icon: c.icon, run: () => app.openCategory(c.id) }));
  app.ACTIONS = ACTIONS;
  app.allActions = () => ACTIONS.concat(T.list.filter(t => !t.hidden).map(t => ({ id: 'tool:' + t.id, name: tx('Open {t}', { t: tx(t.name) }), keys: '', icon: t.icon, tool: true, run: () => app.openTool(t.id) })));
  app.keysFor = (id) => { const own = PMT.store.get('shortcuts') || {}; if (Object.prototype.hasOwnProperty.call(own, id)) return own[id] || ''; const a = ACTIONS.find(x => x.id === id); return a ? a.keys : ''; };
  app.showKeys = (combo) => !combo ? '' : (isMac ? combo.replace(/Ctrl\+/g, '⌘').replace(/Alt\+/g, '⌥').replace(/Shift\+/g, '⇧') : combo);

  const CODE_NAMES = { Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Enter: 'Enter', NumpadEnter: 'Enter', Escape: 'Esc', Space: 'Space', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert' };
  /* Ctrl means Cmd on a Mac, so one set of shortcuts works on both. */
  app.comboOf = function (e) {
    let k = '';
    const c = e.code || '';
    if (/^Key[A-Z]$/.test(c)) k = c.slice(3);
    else if (/^Digit\d$/.test(c)) k = c.slice(5);
    else if (/^Numpad\d$/.test(c)) k = c.slice(6);
    else if (/^F\d{1,2}$/.test(c)) k = c;
    else if (CODE_NAMES[c]) k = CODE_NAMES[c];
    else return '';
    const mods = [];
    if (isMac ? e.metaKey : e.ctrlKey) mods.push('Ctrl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    return mods.concat(k).join('+');
  };
  const KEYCODES = { Enter: 13, Esc: 27, Space: 32, Left: 37, Up: 38, Right: 39, Down: 40, ',': 188, '.': 190, '/': 191, ';': 186, "'": 222, '[': 219, ']': 221, '-': 189, '=': 187, '`': 192, '\\': 220, Tab: 9, Backspace: 8, Delete: 46, Home: 36, End: 35, PageUp: 33, PageDown: 34, Insert: 45 };
  function keyCodeOf(k) {
    if (/^[A-Z]$/.test(k)) return k.charCodeAt(0);
    if (/^\d$/.test(k)) return 48 + Number(k);
    if (/^F\d{1,2}$/.test(k)) return 111 + Number(k.slice(1));
    return KEYCODES[k] || 0;
  }
  /* Premiere keeps most keys for itself; ask it to pass ours to the panel. */
  app.registerKeys = function () {
    const combos = [];
    for (const a of app.allActions()) {
      const c = app.keysFor(a.id);
      if (!c) continue;
      const parts = c.split('+'), key = parts.pop();
      const code = keyCodeOf(key);
      if (code) combos.push({ keyCode: code, ctrl: parts.includes('Ctrl'), alt: parts.includes('Alt'), shift: parts.includes('Shift') });
    }
    [13, 27, 37, 38, 39, 40, 46, 8, 32, 9].forEach(k => combos.push({ keyCode: k }));
    PMT.host.registerKeys(combos);
  };
  function onKey(e) {
    if (e.defaultPrevented || app.recordingKeys) return;
    const combo = app.comboOf(e);
    if (!combo) return;
    const t = e.target;
    const typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if (combo === '/' && !typing) { e.preventDefault(); focusSearch(); return; }
    if (typing && !/^(Ctrl|Alt)\+|^F\d/.test(combo)) return;
    if (document.querySelector('.scrim')) return; /* dialogs own the keyboard */
    for (const a of app.allActions()) {
      if (app.keysFor(a.id) === combo) { e.preventDefault(); e.stopPropagation(); a.run(); return; }
    }
  }

  /* ================================================================== shell */
  function build() {
    const rootEl = document.getElementById('app');
    U.clear(rootEl);
    const input = h('input', { type: 'search', id: 'pmt-search', placeholder: tx('Search tools, settings and actions'), 'aria-label': tx('Search'), autocomplete: 'off', spellcheck: false, role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'pmt-results', 'aria-autocomplete': 'list' });
    const clear = ui.iconButton('close', 'Clear the search', () => { input.value = ''; onSearchInput(); input.focus(); }, { small: true, cls: 'clear' });
    const searchbox = h('div.searchbox', PMT.icon('search', 16), input, h('kbd', app.showKeys(app.keysFor('search')) || '/'), clear);
    els.search = input; els.searchbox = searchbox;

    const histBtn = ui.iconButton('history', tx('History') + ' (' + app.showKeys(app.keysFor('history')) + ')', () => app.openHistory());
    const setBtn = ui.iconButton('settings', tx('Settings') + ' (' + app.showKeys(app.keysFor('settings')) + ')', () => app.openSettings());
    els.histBtn = histBtn; els.setBtn = setBtn;
    const brand = h('div.brand', { title: 'Premier Master Tools ' + PMT.version }, PMT.logo(20), h('span.wordmark', 'Premier ', h('b', 'Master'), ' Tools'));
    const titlebar = h('header.titlebar', { role: 'banner' }, brand, h('span.spacer'), searchbox, histBtn, setBtn);

    /* sequence and style */
    const seqbtn = h('button.seqbtn', { type: 'button', 'aria-haspopup': 'menu' }, h('span.dot.off'), h('span.name', tx('Looking for Premiere…')), h('span.meta'));
    seqbtn.addEventListener('click', openSequenceMenu);
    const styleSel = ui.select(PMT.styles.list.map(s => ({ v: s.id, label: s.name })), PMT.store.get('style'), (v) => { PMT.store.set('style', v); ui.announce(tx('Style: {s}', { s: PMT.styles.byId[v].name })); }, { aria: 'Editing style', id: 'pmt-style' });
    styleSel.dataset.tip = tx('Editing style: sets how every tool cuts');
    const stylePick = h('div.style-pick', h('label', { for: 'pmt-style' }, tx('Style')), styleSel);
    const contextbar = h('div.contextbar', seqbtn, stylePick);
    els.seqbtn = seqbtn; els.styleSel = styleSel;

    /* rail + page */
    const rail = h('nav.rail', { 'aria-label': tx('Tool categories') });
    for (const c of T.CATEGORIES) {
      const b = h('button.rbtn', { type: 'button', 'data-cat': c.id, 'aria-label': tx(c.name) }, PMT.icon(c.icon, 18), h('span.lbl', tx(c.name)));
      b.dataset.tip = tx(c.name) + ' (' + app.showKeys(app.keysFor('cat:' + c.id)) + ')';
      b.addEventListener('click', () => app.openCategory(c.id));
      rail.appendChild(b);
    }
    rail.append(h('span.grow'));
    const busy = h('div.busyline', { 'aria-hidden': 'true' });
    const pageHost = h('div.page', { id: 'pmt-page', role: 'main', tabindex: '-1' });
    const main = h('div.main', busy, rail, pageHost);
    els.rail = rail; els.page = pageHost; els.busy = busy;

    /* status bar */
    const led = h('span.led.off');
    const msg = h('span.msg', led, h('span.mtext', tx('Starting…')));
    const meter = h('span.meter', { hidden: true }, h('i'));
    const stop = h('button.sbtn.stop', { type: 'button', hidden: true }, PMT.icon('stop', 12), tx('Stop'));
    stop.addEventListener('click', () => PMT.tasks.stop());
    stop.dataset.tip = tx('Stop') + ' (' + app.showKeys(app.keysFor('stop')) + ')';
    const ver = h('button.sbtn', { type: 'button' }, 'v' + PMT.version);
    ver.addEventListener('click', () => app.openSettings('about'));
    const status = h('footer.statusbar', { role: 'contentinfo' }, msg, meter, stop, ver);
    els.led = led; els.mtext = msg.querySelector('.mtext'); els.meter = meter; els.stop = stop;

    const toasts = h('div.toasts', { role: 'status', 'aria-live': 'polite' });
    const live = h('div.sr-only', { 'aria-live': 'polite', id: 'pmt-live' });
    els.toasts = toasts; els.live = live;
    rootEl.append(titlebar, contextbar, main, status, toasts, live);

    input.addEventListener('input', onSearchInput);
    input.addEventListener('focus', () => onSearchInput());
    input.addEventListener('keydown', onSearchKey);

    /* width classes: narrow < 380 px, wide >= 640 px */
    const ro = new ResizeObserver(() => {
      const w = rootEl.clientWidth;
      rootEl.classList.toggle('w-narrow', w < 380);
      rootEl.classList.toggle('w-mid', w >= 380 && w < 640);
      rootEl.classList.toggle('w-wide', w >= 640);
    });
    ro.observe(rootEl);
  }

  ui.announce = function (text) { if (!els.live) return; els.live.textContent = ''; setTimeout(() => { els.live.textContent = text; }, 30); };

  /* ---------------------------------------------------------- sequence bar */
  function renderContext() {
    const seq = S.seq();
    const dot = els.seqbtn.querySelector('.dot'), name = els.seqbtn.querySelector('.name'), meta = els.seqbtn.querySelector('.meta');
    if (!PMT.host.ready && !PMT.host.demo) { dot.className = 'dot off'; name.textContent = tx('Not connected to Premiere'); meta.textContent = ''; return; }
    if (!seq) { dot.className = 'dot off'; name.textContent = tx('No sequence open'); meta.textContent = tx('Open one in the Timeline'); els.seqbtn.dataset.tip = ''; return; }
    dot.className = 'dot' + (S.getTranscript(seq) ? '' : ' warn');
    name.textContent = seq.name;
    meta.textContent = U.fmtTime(seq.end / PMT.TICKS) + ' · ' + (Math.round(seq.fps * 100) / 100) + ' fps';
    els.seqbtn.dataset.tip = tx('{w}×{h} · {v} video and {a} audio tracks · {t}', { w: seq.width, h: seq.height, v: (seq.video || []).length, a: (seq.audio || []).length, t: S.getTranscript(seq) ? tx('transcribed') : tx('not transcribed yet') });
  }
  async function openSequenceMenu() {
    let list = [];
    try { list = await PMT.host.call('sequences'); } catch (e) { list = []; }
    const cur = S.seq();
    const items = [{ head: 'Sequences in the project' }];
    for (const s of list.slice(0, 40)) items.push({ label: s.name, icon: cur && s.id === cur.id ? 'check' : null, onClick: async () => { await PMT.host.call('openSequence', { id: s.id }); await S.refresh(); } });
    if (!list.length) items.push({ label: tx('There are no sequences'), disabled: true });
    items.push('sep', { label: 'Read the timeline again', icon: 'refresh', hint: app.showKeys(app.keysFor('refresh')), onClick: () => S.refresh() });
    ui.menu(els.seqbtn, items, { align: 'left' });
  }

  /* ------------------------------------------------------------ status bar */
  function idleStatus() {
    if (PMT.tasks.current) return;
    els.meter.hidden = true; els.stop.hidden = true;
    if (PMT.host.demo) { els.led.className = 'led demo'; els.mtext.textContent = tx('Demo mode: try everything here, then open the panel in Premiere to edit.'); return; }
    if (!PMT.host.ready) { els.led.className = 'led off'; els.mtext.textContent = tx('Not connected to Premiere. Close and open the panel again.'); return; }
    const ctx = S.ctx || {};
    els.led.className = 'led';
    els.mtext.textContent = tx('Premiere {v}', { v: (ctx.app && ctx.app.version) || (PMT.host.info && PMT.host.info.app) || '' }) + (ctx.project && ctx.project.name ? ' · ' + ctx.project.name : '');
  }
  function onTask(task, ended) {
    const running = !!PMT.tasks.current && !ended;
    els.busy.classList.toggle('on', running);
    document.getElementById('app').classList.toggle('busy', running);
    if (!running) { els.busy.classList.remove('determinate'); idleStatus(); return; }
    if (task !== PMT.tasks.current) return;
    els.led.className = 'led';
    els.mtext.textContent = (task.stage || task.label);
    els.stop.hidden = false;
    const p = task.progress;
    els.meter.hidden = p == null;
    els.busy.classList.toggle('determinate', p != null);
    if (p != null) { els.meter.firstChild.style.width = Math.round(p * 100) + '%'; els.busy.style.setProperty('--p', Math.round(p * 100) + '%'); }
  }

  /* ---------------------------------------------------------------- toasts */
  function toast(o) {
    if (!o || !o.text) return;
    /* a multi-step job (auto edit) reports once at the end; problems still show */
    if (PMT.quietToasts && !o.force && o.kind !== 'bad') { PMT.log('toast (quiet)', o.text); return; }
    const kind = o.kind || 'info';
    const icon = { info: 'info', good: 'good', warn: 'warn', bad: 'error' }[kind] || 'info';
    const close = ui.iconButton('close', 'Close', () => dismiss(), { small: true });
    const kids = [PMT.icon(icon, 16), h('div.text', o.text)];
    if (o.action) kids.push(ui.button({ label: o.action.label, small: true, onClick: () => { dismiss(); o.action.onClick(); } }));
    kids.push(close);
    const t = h('div.toast', { class: kind, role: kind === 'bad' ? 'alert' : null }, kids);
    els.toasts.appendChild(t);
    while (els.toasts.children.length > 3) els.toasts.firstChild.remove();
    let timer = 0, gone = false;
    const secs = (PMT.store.get('appearance.toastSeconds') || 4) + Math.min(6, o.text.length / 40);
    const arm = () => { if (!o.sticky) timer = setTimeout(dismiss, secs * 1000); };
    function dismiss() {
      if (gone) return; gone = true; clearTimeout(timer);
      if (document.documentElement.classList.contains('less-motion')) { t.remove(); return; }
      t.classList.add('out');
      setTimeout(() => t.remove(), 260);
    }
    t.addEventListener('mouseenter', () => clearTimeout(timer));
    t.addEventListener('mouseleave', arm);
    arm();
  }

  /* ================================================================ pages */
  function setPage(route, make) {
    if (app.page && app.page.destroy) { try { app.page.destroy(); } catch (e) { PMT.log('page destroy failed', e.message); } }
    ui.closePopup();
    const prev = app.route;
    if (prev && JSON.stringify(prev) !== JSON.stringify(route)) { app.history.push(prev); if (app.history.length > 30) app.history.shift(); }
    app.route = route;
    const pg = make();
    app.page = pg;
    /* the page element itself becomes the page area, so its own references stay valid */
    let next = pg.el;
    if (!next.classList.contains('page')) next = h('div.page', pg.el);
    next.id = 'pmt-page';
    next.setAttribute('role', 'main');
    next.tabIndex = -1;
    if (!document.documentElement.classList.contains('less-motion')) next.classList.add('page-anim');
    els.page.replaceWith(next);
    els.page = next;
    const cat = route.kind === 'category' ? route.id : (route.kind === 'tool' ? (T.byId[route.id] || {}).category : null);
    els.rail.querySelectorAll('.rbtn').forEach(b => { if (b.dataset.cat === cat) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    els.histBtn.setAttribute('aria-pressed', String(route.kind === 'history'));
    els.setBtn.setAttribute('aria-pressed', String(route.kind === 'settings'));
    const heading = els.page.querySelector('h1');
    if (heading) ui.announce(heading.textContent);
  }
  function pageFrame({ title, sub, icon, back, actions }) {
    const head = h('div.page-head');
    if (back) head.appendChild(ui.iconButton('left', tx('Back') + ' (' + app.showKeys(app.keysFor('back')) + ')', back, { cls: 'back' }));
    if (icon) head.appendChild(h('span.tile', { style: { display: 'flex' } }, PMT.icon(icon, 18)));
    head.appendChild(h('div.titles', h('h1', tx(title)), sub ? h('div.sub', tx(sub)) : null));
    if (actions) head.append(...[].concat(actions));
    const body = h('div.page-body');
    const el = h('div.page', head, body);
    return { el, head, body };
  }
  function toolRow(tool, { showCat } = {}) {
    const cat = T.CATEGORIES.find(c => c.id === tool.category);
    const main = h('button.rowmain', { type: 'button' }, h('span.tile', { class: tool.id === 'autoedit' ? 'accent' : '' }, PMT.icon(tool.icon, 18)), h('span.two', h('span.title', tx(tool.name)), h('span.detail', (showCat && cat ? tx(cat.name) + ' · ' : '') + tx(tool.summary))));
    main.addEventListener('click', () => app.openTool(tool.id));
    const fav = T.isFavorite(tool.id);
    const star = ui.iconButton(fav ? 'starFill' : 'star', 'Favourite', () => { T.toggleFavorite(tool.id); const f = T.isFavorite(tool.id); U.clear(star); star.appendChild(PMT.icon(f ? 'starFill' : 'star', 14)); star.setAttribute('aria-pressed', String(f)); star.dataset.tip = tx(f ? 'Remove from favourites' : 'Add to favourites'); }, { small: true, cls: 'star', pressed: fav });
    star.setAttribute('aria-label', tx('Favourite') + ': ' + tx(tool.name));
    star.dataset.tip = tx(fav ? 'Remove from favourites' : 'Add to favourites');
    return h('div.row.toolrow', main, star);
  }

  app.openCategory = function (id) {
    const cat = T.CATEGORIES.find(c => c.id === id) || T.CATEGORIES[0];
    if (cat.id === 'home') return app.openHome();
    setPage({ kind: 'category', id: cat.id }, () => {
      const f = pageFrame({ title: cat.name, sub: cat.summary });
      const tools = T.inCategory(cat.id);
      if (!tools.length) f.body.appendChild(ui.empty(cat.icon, 'No tools shown here', 'You hid every tool in this group. Show them again in Settings > Tools.', ui.button({ label: 'Open tool settings', onClick: () => app.openSettings('tools') })));
      else f.body.appendChild(h('div.tool-grid', { role: 'list' }, tools.map(t => toolRow(t))));
      return { el: f.el };
    });
  };

  app.openHome = function () {
    setPage({ kind: 'category', id: 'home' }, () => {
      const f = pageFrame({ title: 'Home', sub: 'Auto edit, favourites and every tool' });
      const style = PMT.styles.current();
      const seq = S.seq();
      if (PMT.store.get('firstRun')) {
        f.body.appendChild(ui.notice('info', h('div', h('b', tx('Welcome to Premier Master Tools.')), ' ', tx('Pick your style at the top, then run Auto edit, or open any tool on the left. Every tool shows what it will change before it changes anything, and works on a copy of your sequence.')), [ui.button({ label: 'Got it', small: true, onClick: (e) => { PMT.store.set('firstRun', false); e.target.closest('.notice').remove(); } })]));
      }
      if (!seq && !PMT.host.demo) f.body.appendChild(ui.notice('info', 'Open a sequence in the Timeline to start.', [ui.button({ label: 'Check again', small: true, onClick: () => S.refresh() })]));
      const auto = T.byId.autoedit;
      const steps = (Array.isArray(PMT.store.get('autoedit.steps.' + style.id)) ? PMT.store.get('autoedit.steps.' + style.id) : style.steps).filter(id => T.byId[id]);
      f.body.appendChild(h('div.card.herocard',
        h('div.card-title', h('span.tile.accent', PMT.icon('flash', 18)), h('span.grow', h('span.t-subtitle', tx('Auto edit'))), h('span.chip.static', tx(style.name))),
        h('p.dim', tx('Cut, tighten and finish the whole video in one go: {steps}.', { steps: steps.map(id => tx(T.byId[id].name).toLowerCase()).join(', ') || tx('no steps chosen') })),
        h('div.acts', ui.button({ label: 'Choose steps', kind: 'ghost', onClick: () => app.openTool('autoedit') }), ui.button({ label: 'Open auto edit', kind: 'accent', icon: 'flash', onClick: () => app.openTool('autoedit') }))));
      const favs = (PMT.store.get('tools.favorites') || []).map(id => T.byId[id]).filter(t => t && !t.hidden);
      if (favs.length) f.body.appendChild(ui.section('Favourites', h('div.tool-grid', favs.map(t => toolRow(t, { showCat: true })))));
      const recent = (PMT.store.get('tools.recent') || []).map(id => T.byId[id]).filter(t => t && !t.hidden && !favs.includes(t) && t.id !== 'autoedit').slice(0, 4);
      if (recent.length) f.body.appendChild(ui.section('Recently used', h('div.tool-grid', recent.map(t => toolRow(t, { showCat: true })))));
      for (const c of T.CATEGORIES) {
        if (c.id === 'home') continue;
        const tools = T.inCategory(c.id);
        if (!tools.length) continue;
        f.body.appendChild(ui.section(c.name, h('div.tool-grid', tools.map(t => toolRow(t))), { actions: h('span.dimmer.t-caption', tx(c.summary)) }));
      }
      return { el: f.el };
    });
  };

  app.openTool = function (id, opts = {}) {
    const tool = T.byId[id];
    if (!tool) return app.openHome();
    setPage({ kind: 'tool', id }, () => {
      const pg = PMT.toolPage(tool, opts);
      return pg;
    });
    const rec = (PMT.store.get('tools.recent') || []).filter(x => x !== id);
    rec.unshift(id);
    PMT.store.set('tools.recent', rec.slice(0, 8));
    PMT.store.set('tools.lastTool', id);
  };

  app.openSettings = function (section, focusId) {
    setPage({ kind: 'settings', id: section || 'appearance' }, () => PMT.settingsPage(section || 'appearance', focusId, pageFrame));
  };

  app.openHistory = function () {
    setPage({ kind: 'history' }, () => {
      const f = pageFrame({ title: 'History', sub: 'Edits made with this panel, newest first', back: () => app.back() });
      const render = () => {
        U.clear(f.body);
        const items = PMT.history.items.slice().reverse();
        if (!items.length) { f.body.appendChild(ui.empty('history', 'Nothing yet', 'Edits you make with the panel are listed here, with a way back to the original sequence.')); return; }
        const list = h('div.list');
        for (const e of items) {
          const when = new Date(e.time || Date.now());
          const what = [];
          if (e.count) what.push(tx('{n} changes', { n: U.fmtNum(e.count) }));
          if (e.removedSec) what.push(tx('{d} shorter', { d: U.fmtDuration(e.removedSec) }));
          const detail = (e.resultName && e.resultName !== e.sourceName ? e.sourceName + ' → ' + e.resultName : (e.sourceName || '')) + (what.length ? ' · ' + what.join(', ') : '');
          const more = ui.iconButton('more', 'More', (ev) => {
            const its = [];
            if (e.resultId) its.push({ label: 'Open the result', icon: 'open', onClick: async () => { try { await PMT.host.call('openSequence', { id: e.resultId }); await S.refresh(); } catch (err) { PMT.emit('toast', { kind: 'bad', text: err.message }); } } });
            if (e.sourceId) its.push({ label: 'Back to the original', icon: 'undo', onClick: async () => { try { await PMT.cutter.backToOriginal(e); } catch (err) { PMT.emit('toast', { kind: 'bad', text: err.message }); } } });
            if (e.resultId && e.resultId !== e.sourceId) its.push('sep', { label: 'Delete the result sequence…', icon: 'trash', danger: true, onClick: async () => { if (await ui.confirm('Delete "' + e.resultName + '"?', 'The sequence is removed from the project. The original is not touched. Undo in Premiere with Ctrl+Z.', 'Delete', true)) { try { await PMT.cutter.deleteResult(e); PMT.emit('toast', { kind: 'info', text: tx('Sequence deleted.') }); } catch (err) { PMT.emit('toast', { kind: 'bad', text: err.message }); } } } });
            if (!its.length) its.push({ label: tx('Nothing to open'), disabled: true });
            ui.menu(ev.currentTarget, its);
          }, { small: true });
          list.appendChild(h('div.row', h('span.tile', PMT.icon(e.kind === 'cut' ? 'cut' : (e.kind === 'audio' ? 'audio' : (e.kind === 'zoom' ? 'zoom' : 'check')), 16)), h('span.two.grow', h('span.title', tx(e.tool || 'Edit')), h('span.detail', detail)), h('span.trail', when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + (when.toDateString() !== new Date().toDateString() ? ' ' + when.toLocaleDateString() : '')), more));
        }
        f.body.appendChild(list);
        f.body.appendChild(h('div', { style: { marginTop: '16px' } }, ui.button({ label: 'Clear the history', kind: 'ghost', small: true, onClick: async () => { if (await ui.confirm('Clear the history?', 'Only this list is cleared. Sequences in Premiere stay as they are.', 'Clear')) PMT.history.clear(); } })));
      };
      render();
      const off = PMT.on('history:changed', render);
      return { el: f.el, destroy: off };
    });
  };

  app.back = function () {
    const r = app.history.pop();
    if (!r) { if (app.route && app.route.kind === 'tool') return app.openCategory(T.byId[app.route.id].category); return app.openHome(); }
    const go = () => {
      if (r.kind === 'category') app.openCategory(r.id);
      else if (r.kind === 'tool') app.openTool(r.id);
      else if (r.kind === 'settings') app.openSettings(r.id);
      else if (r.kind === 'history') app.openHistory();
      else app.openHome();
    };
    go();
    app.history.pop(); /* going back is not a new step */
  };
  app.rerender = function () {
    const r = app.route;
    if (!r) return app.openHome();
    const hist = app.history.slice();
    if (r.kind === 'category') app.openCategory(r.id);
    else if (r.kind === 'tool') app.openTool(r.id);
    else if (r.kind === 'settings') app.openSettings(r.id);
    else if (r.kind === 'history') app.openHistory();
    app.history = hist;
  };

  function toggleTheme() {
    const cur = PMT.store.get('appearance.theme');
    const light = cur === 'light' || cur === 'contrast-light';
    PMT.store.set('appearance.theme', light ? (cur === 'contrast-light' ? 'contrast-dark' : 'dark') : (cur === 'contrast-dark' ? 'contrast-light' : 'light'));
  }

  /* ================================================================ search */
  let results = [], sel = 0, popup = null, seqCache = [];
  function entries() {
    const out = [];
    for (const e of T.searchEntries()) out.push(e);
    for (const c of T.CATEGORIES) out.push({ kind: 'place', id: 'cat:' + c.id, title: c.name, detail: c.summary, icon: c.icon, keywords: 'category group page', run: () => app.openCategory(c.id) });
    out.push({ kind: 'place', id: 'history', title: 'History', detail: 'Edits made with this panel', icon: 'history', keywords: 'undo back original log', run: () => app.openHistory() });
    for (const a of ACTIONS) if (!a.id.startsWith('cat:')) out.push({ kind: 'action', id: 'act:' + a.id, title: a.name, detail: app.showKeys(app.keysFor(a.id)), icon: a.icon, keywords: 'command shortcut', run: a.run });
    for (const s of PMT.settingsIndex ? PMT.settingsIndex() : []) out.push({ kind: 'setting', id: 'set:' + s.id, title: s.title, detail: tx('Settings') + ' · ' + s.sectionName, icon: 'settings', keywords: s.keywords || '', run: () => app.openSettings(s.section, s.focus) });
    for (const st of PMT.styles.list) out.push({ kind: 'style', id: 'style:' + st.id, title: tx('{s} style', { s: st.name }), detail: st.desc, icon: st.icon, keywords: 'style preset look genre ' + st.id, run: () => { PMT.store.set('style', st.id); PMT.emit('toast', { kind: 'info', text: tx('Style: {s}. Every tool now cuts this way.', { s: st.name }) }); } });
    for (const w of PMT.autoedit ? PMT.autoedit.workflows.list() : []) out.push({ kind: 'action', id: 'wf:' + w.id, title: tx('Run workflow: {n}', { n: w.name }), detail: w.steps.map(id => T.byId[id] ? tx(T.byId[id].name) : '').filter(Boolean).join(' → '), icon: 'workflow', keywords: 'workflow run steps saved ' + w.name, run: () => PMT.autoedit.workflows.run(w.id) });
    for (const p of PMT.store.get('presets') || []) out.push({ kind: 'preset', id: 'preset:' + p.id, title: p.name, detail: p.tool && T.byId[p.tool] ? tx('Preset for {t}', { t: T.byId[p.tool].name }) : tx('Preset for every tool'), icon: 'presets', keywords: 'preset saved', run: () => { T.applyPreset(p); PMT.emit('toast', { kind: 'info', text: tx('Preset "{n}" applied.', { n: p.name }) }); app.rerender(); } });
    for (const s of seqCache) out.push({ kind: 'sequence', id: 'seq:' + s.id, title: s.name, detail: tx('Open this sequence'), icon: 'video', keywords: 'sequence timeline', run: async () => { await PMT.host.call('openSequence', { id: s.id }); await S.refresh(); } });
    return out;
  }
  const GROUPS = [['tool', 'Tools'], ['action', 'Actions'], ['setting', 'Settings'], ['param', 'Tool settings'], ['style', 'Styles'], ['preset', 'Presets'], ['place', 'Places'], ['sequence', 'Sequences']];
  const WEIGHT = { tool: 26, action: 8, setting: 10, style: 4, preset: 6, place: 3, param: -6, sequence: 2 };
  function score(tokens, e) {
    const title = tx(e.title).toLowerCase(), kw = (String(e.keywords || '') + ' ' + e.title).toLowerCase(), det = String(e.detail || '').toLowerCase();
    let total = 0;
    for (const tok of tokens) {
      let s = 0;
      if (title.startsWith(tok)) s = 100;
      else if (new RegExp('(^|[\\s\\-(/])' + tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(title)) s = 80;
      else if (title.includes(tok)) s = 58;
      else if (new RegExp('(^|[\\s\\-(/])' + tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(kw)) s = 44;
      else if (det.includes(tok)) s = 24;
      else if (tok.length > 1 && subseq(tok, title)) s = 12;
      else return 0;
      total += s;
    }
    return total + (WEIGHT[e.kind] || 0) + ((PMT.store.get('recentCommands') || []).includes(e.id) ? 18 : 0);
  }
  /* Loose match for typos and short forms: inside one word ("slnce" finds "silence"),
     or the first letters of the words ("sr" finds "Silence remover"). Never across words, which matched nearly anything. */
  function subseq(q, t) {
    const words = t.split(/[^a-z0-9\u00c0-\u024f]+/).filter(Boolean);
    if (words.map(w => w[0]).join('').startsWith(q)) return true;
    return words.some(w => { if (w.length < q.length || w[0] !== q[0]) return false; let i = 0; for (const ch of w) { if (ch === q[i]) i++; if (i === q.length) return true; } return false; });
  }
  function highlight(title, tokens) {
    const t = tx(title);
    const low = t.toLowerCase();
    const marks = [];
    for (const tok of tokens) { const i = low.indexOf(tok); if (i >= 0) marks.push([i, i + tok.length]); }
    marks.sort((a, b) => a[0] - b[0]);
    const out = []; let at = 0;
    for (const [a, b] of marks) { if (a < at) continue; out.push(t.slice(at, a), h('mark', t.slice(a, b))); at = b; }
    out.push(t.slice(at));
    return out;
  }
  function runSearch(q) {
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    const all = entries();
    if (!tokens.length) {
      const rec = (PMT.store.get('recentCommands') || []).map(id => all.find(e => e.id === id)).filter(Boolean).slice(0, 6);
      const tools = (PMT.store.get('tools.recent') || []).map(id => all.find(e => e.kind === 'tool' && e.id === id)).filter(Boolean);
      const seen = new Set();
      return rec.concat(tools).concat(all.filter(e => e.kind === 'tool').slice(0, 6)).filter(e => { if (seen.has(e.id)) return false; seen.add(e.id); return true; }).slice(0, 9).map(e => Object.assign({}, e, { group: 'Suggestions' }));
    }
    const scored = all.map(e => ({ e, s: score(tokens, e) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s);
    const byGroup = {};
    for (const x of scored) { const g = x.e.kind; (byGroup[g] = byGroup[g] || []); if (byGroup[g].length < (g === 'tool' ? 8 : 5)) byGroup[g].push(x.e); }
    const ordered = [];
    /* the group of the best hit comes first */
    const firstKind = scored.length ? scored[0].e.kind : null;
    const groupsOrder = GROUPS.slice().sort((a, b) => (a[0] === firstKind ? -1 : b[0] === firstKind ? 1 : 0));
    for (const [k, name] of groupsOrder) for (const e of byGroup[k] || []) ordered.push(Object.assign({}, e, { group: name }));
    return ordered.slice(0, 30);
  }
  function onSearchInput() {
    const q = els.search.value;
    els.searchbox.classList.toggle('has-text', !!q);
    if (!seqCache.length && (PMT.host.ready || PMT.host.demo)) PMT.host.call('sequences').then(l => { seqCache = l || []; }).catch(() => {});
    results = runSearch(q.trim());
    sel = 0;
    renderResults(q.trim());
  }
  function renderResults(q) {
    if (!popup || !popup.el.isConnected) {
      const el = h('div.popup.results', { id: 'pmt-results', role: 'listbox', 'aria-label': tx('Search results') });
      el.addEventListener('mousedown', (e) => e.preventDefault()); /* keep focus in the search box */
      popup = ui.popupAt(el, els.searchbox, { align: 'left', width: Math.max(300, Math.min(520, els.searchbox.offsetWidth + 60)) });
      els.search.setAttribute('aria-expanded', 'true');
      const close = popup.close;
      popup.close = () => { close(); popup = null; els.search.setAttribute('aria-expanded', 'false'); els.search.removeAttribute('aria-activedescendant'); };
    }
    const el = popup.el;
    U.clear(el);
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!results.length) {
      el.appendChild(h('div.none', h('div', tx('Nothing found for "{q}".', { q })), h('div.dimmer.t-caption', tx('Try another word, like "silence", "captions" or "theme".'))));
    }
    let lastGroup = null;
    results.forEach((r, i) => {
      if (r.group !== lastGroup) { el.appendChild(h('div.group', { role: 'presentation' }, tx(r.group))); lastGroup = r.group; }
      const row = h('div.row', { role: 'option', id: 'pmt-res-' + i, 'aria-selected': String(i === sel) },
        h('span.tile', PMT.icon(r.icon || 'search', 15)),
        h('span.two.grow', h('span.title', highlight(r.title, tokens)), r.detail ? h('span.detail', tx(r.detail)) : null));
      row.addEventListener('click', () => choose(i));
      row.addEventListener('mousemove', () => { if (sel !== i) { sel = i; mark(); } });
      el.appendChild(row);
    });
    el.appendChild(h('div.foot', h('span', h('kbd', '↑↓'), ' ', tx('move')), h('span', h('kbd', 'Enter'), ' ', tx('open')), h('span', h('kbd', 'Esc'), ' ', tx('close'))));
    mark();
  }
  function mark() {
    if (!popup) return;
    popup.el.querySelectorAll('[role="option"]').forEach((r, i) => r.setAttribute('aria-selected', String(i === sel)));
    const cur = popup.el.querySelector('#pmt-res-' + sel);
    if (cur) { cur.scrollIntoView({ block: 'nearest' }); els.search.setAttribute('aria-activedescendant', cur.id); }
  }
  function onSearchKey(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!popup) { onSearchInput(); return; }
      if (results.length) { sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length; mark(); }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (results.length) choose(sel);
    } else if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      if (els.search.value) { els.search.value = ''; els.searchbox.classList.remove('has-text'); }
      ui.closePopup();
      els.search.blur();
    } else if (e.key === 'Tab') ui.closePopup();
  }
  function choose(i) {
    const r = results[i];
    if (!r) return;
    const rec = (PMT.store.get('recentCommands') || []).filter(x => x !== r.id);
    rec.unshift(r.id);
    PMT.store.set('recentCommands', rec.slice(0, 12));
    els.search.value = '';
    els.searchbox.classList.remove('has-text');
    ui.closePopup();
    els.search.blur();
    Promise.resolve().then(() => r.run()).catch(e => PMT.emit('toast', { kind: 'bad', text: e.message }));
  }
  function focusSearch() { els.search.focus(); els.search.select(); }
  app.focusSearch = focusSearch;

  /* ================================================================== init */
  let refreshTimer = 0;
  function refreshSoon(ms) { clearTimeout(refreshTimer); refreshTimer = setTimeout(() => S.refresh().catch(e => PMT.log('refresh failed', e.message)), ms || 300); }

  async function init() {
    PMT.store.load();
    PMT.theme.init();
    ui.initTooltips();
    build();
    PMT.on('toast', toast);
    PMT.on('task:start', (t) => onTask(t));
    PMT.on('task:update', (t) => onTask(t));
    PMT.on('task:end', (t) => { onTask(t, true); refreshSoon(100); });
    PMT.on('context', () => { renderContext(); idleStatus(); });
    PMT.on('transcript:changed', renderContext);
    PMT.on('host:sequenceChanged', () => refreshSoon(150));
    PMT.on('host:structureChanged', () => refreshSoon(600));
    PMT.on('host:projectChanged', () => { seqCache = []; refreshSoon(400); });
    PMT.on('settings:changed', (c) => {
      const p = String(c.path || '');
      if (p === '*' || p.startsWith('customStyles')) {
        const sel = els.styleSel;
        U.clear(sel);
        for (const st of PMT.styles.list) sel.appendChild(h('option', { value: st.id }, tx(st.name)));
      }
      if (p === 'style' || p === '*' || p.startsWith('customStyles')) els.styleSel.value = PMT.styles.current().id;
      if (p.startsWith('shortcuts') || p === '*') app.registerKeys();
      if (p === '*' || p.startsWith('tools.hidden')) { if (app.route && app.route.kind !== 'settings') app.rerender(); }
      if ((p === 'style' || p.startsWith('autoedit')) && app.route && app.route.kind === 'category' && app.route.id === 'home') app.openHome();
    });
    PMT.on('settings:writeError', () => toast({ kind: 'warn', text: tx("Settings couldn't be saved to disk. Changes last until Premiere closes."), sticky: true }));
    document.addEventListener('keydown', onKey);
    root.addEventListener('focus', () => { if (!PMT.tasks.current) refreshSoon(200); });

    idleStatus();
    app.openHome();
    try {
      await PMT.host.init();
    } catch (e) {
      PMT.log('host init failed', e.message);
      toast({ kind: 'bad', text: e.message + ' ' + tx('Close the panel and open it again from Window > Extensions.'), sticky: true });
    }
    idleStatus();
    PMT.history.load();
    app.registerKeys();
    try { await S.refresh(); } catch (e) { PMT.log('first refresh failed', e.message); }
    renderContext();
    idleStatus();
    if (app.route && app.route.kind === 'category' && app.route.id === 'home') app.openHome();
    app.history = [];
  }
  app.init = init;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else setTimeout(init, 0);
})(window);
