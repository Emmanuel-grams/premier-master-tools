/* The page of one tool, built from its declaration:
 * header (back, name, favourite, menu) - notices - live preview - stats - findings -
 * the tool's own view - parameters (+ More options) - footer with the one main action. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const h = U.h;
  const tx = (s, v) => PMT.tx(s, v);
  let T = null; /* the registry loads after this file */
  const ui = PMT.ui;

  PMT.toolPage = function (tool, opts = {}) {
    T = PMT.tools;
    const page = h('div.page-inner', { style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: '0' } });
    const head = h('div.page-head');
    const body = h('div.page-body');
    const foot = h('div.page-foot');
    page.append(head, body, foot);

    const run = T.run(tool);
    const cleanups = [];
    let timeline = null, tview = null, destroyed = false;

    /* ------------------------------------------------------------ header */
    function renderHead() {
      U.clear(head);
      const cat = T.CATEGORIES.find(c => c.id === tool.category);
      const back = ui.iconButton('left', tx('Back to {c}', { c: cat ? tx(cat.name) : tx('tools') }) + ' (Alt+Left)', () => PMT.app.openCategory(tool.category), { cls: 'back' });
      const changed = T.changedCount(tool);
      const sub = tx(PMT.styles.current().name) + ' ' + tx('style') + (changed ? ' · ' + tx('{n} changed by you', { n: changed }) : '');
      const star = ui.iconButton(T.isFavorite(tool.id) ? 'starFill' : 'star', T.isFavorite(tool.id) ? 'Remove from favourites' : 'Add to favourites', () => {
        const on = T.toggleFavorite(tool.id);
        PMT.emit('toast', { kind: 'info', text: on ? tx('Added to favourites on Home.') : tx('Removed from favourites.') });
        renderHead();
      }, { pressed: T.isFavorite(tool.id), cls: 'star' });
      const more = ui.iconButton('more', 'More', () => {
        const presets = (PMT.store.get('presets') || []).filter(p => !p.tool || p.tool === tool.id);
        const items = [
          { label: 'Reset to the style values', icon: 'undo', disabled: !T.changedCount(tool), onClick: () => { T.resetParams(tool); PMT.emit('toast', { kind: 'info', text: tx('Back to the {s} values.', { s: PMT.styles.current().name }) }); rerenderAll(); } },
          { label: 'Save these settings as a preset…', icon: 'presets', onClick: async () => { const n = await ui.prompt('Save preset', 'Name', tool.name + ' ' + (presets.length + 1)); if (n) { T.savePreset(n, tool.id); PMT.emit('toast', { kind: 'good', text: tx('Preset "{n}" saved.', { n }) }); } } }
        ];
        if (presets.length) { items.push('sep', { head: 'Presets' }); for (const p of presets.slice(0, 8)) items.push({ label: p.name, icon: 'presets', onClick: () => { T.applyPreset(p); rerenderAll(); PMT.emit('toast', { kind: 'info', text: tx('Preset "{n}" applied.', { n: p.name }) }); } }); }
        items.push('sep', { label: 'Hide this tool', icon: 'eye', onClick: () => { const hid = (PMT.store.get('tools.hidden') || []).concat([tool.id]); PMT.store.set('tools.hidden', hid); PMT.app.openCategory(tool.category); PMT.emit('toast', { kind: 'info', text: tx('Hidden. Show it again in Settings > Tools.') }); } });
        if (run.ready) items.push({ label: 'Analyze again', icon: 'refresh', onClick: () => analyze(true) });
        ui.menu(more, items);
      });
      head.append(back, h('span.tile', { style: { display: 'flex' } }, PMT.icon(tool.icon, 18)), h('div.titles', h('h1', tx(tool.name)), h('div.sub', sub)), star, more);
    }

    /* ---------------------------------------------------------- sections */
    const notices = h('div');
    const top = h('div');
    const previewBox = h('div');
    const statsBox = h('div');
    const findsBox = h('div');
    const viewBox = h('div');
    const paramsBox = h('div');
    body.append(notices, top, previewBox, statsBox, findsBox, viewBox, paramsBox);

    async function renderNotices() {
      U.clear(notices);
      const seq = PMT.session.seq();
      if (!seq && !tool.noSequence) { notices.appendChild(ui.notice('info', 'Open a sequence in the Timeline to use this tool.', [ui.button({ label: 'Check again', small: true, onClick: () => PMT.session.refresh() })])); return; }
      const n = tool.needs;
      if (n.transcript === true && seq && !PMT.session.getTranscript(seq)) {
        const eng = PMT.store.get('engines.transcriber');
        notices.appendChild(ui.notice('info', eng === 'import' && !PMT.host.demo ? 'This tool reads what is said. Import a transcript first.' : 'This tool reads what is said. The sequence is transcribed first, once (it is kept for next time).', [ui.button({ label: 'Transcript options', small: true, onClick: () => PMT.app.openTool('transcribe') })]));
      }
      if (n.ffmpeg && PMT.node && !(run.p.engine && run.p.engine !== 'ffmpeg')) {
        const f = await PMT.ffmpeg.locate();
        if (!f && !destroyed) notices.appendChild(ui.notice('warn', 'This needs FFmpeg, which was not found. Install it (winget install Gyan.FFmpeg) or choose ffmpeg.exe in Settings > Engines.', [ui.button({ label: 'Open Engines', small: true, onClick: () => PMT.app.openSettings('engines') })]));
      }
      if (seq && PMT.session.transcriptStale(seq) && n.transcript) notices.appendChild(ui.notice('warn', 'The timeline changed after it was transcribed. Words may be out of place.', [ui.button({ label: 'Transcribe again', small: true, onClick: () => PMT.app.openTool('transcribe') })]));
      if (tool.notice) { const extra = tool.notice(run); if (extra) notices.appendChild(extra); }
    }

    /* ------------------------------------------------------------ preview */
    function renderPreview() {
      U.clear(previewBox);
      if (timeline) { timeline.destroy(); timeline = null; }
      const noPreview = tool.preview === false || !(tool.needs.audio || tool.preview);
      if (noPreview && (run.ready || !tool.analyze || !tool.analyzeLabel || PMT.tasks.current)) return;
      if (!run.ready) {
        const box = h('div.preview', { class: noPreview ? 'start' : '' });
        box.appendChild(h('div.pv-empty',
          PMT.icon(tool.icon, 22),
          h('div', tx(tool.analyzeHint || 'Find what this tool would change first, then adjust the settings and watch the result update.')),
          ui.button({ label: tool.analyzeLabel || 'Analyze the sequence', icon: 'search', onClick: () => analyze(false), disabled: !PMT.session.seq() })
        ));
        previewBox.appendChild(box);
        return;
      }
      timeline = PMT.timeline({
        height: tool.previewHeight || 132,
        onToggle: (r) => { if (run.excluded.has(r.key)) run.excluded.delete(r.key); else run.excluded.add(r.key); replan(); },
        onSeek: (t) => seek(t),
        onThreshold: tool.thresholdParam ? (db, final) => {
          const p = tool.params.find(x => x.id === tool.thresholdParam);
          if (run.p.thresholdMode === 'auto') { T.setParam(tool, 'thresholdMode', 'manual'); }
          T.setParam(tool, p.id, Math.round(db));
          if (final) renderParams();
          replan();
        } : null
      });
      previewBox.appendChild(timeline.el);
      updatePreview();
    }
    function updatePreview() {
      if (!timeline || !run.plan) return;
      const plan = run.plan;
      const range = PMT.session.rangeSec(run.seq);
      const regions = (plan.all || []).map(r => ({ s: r[0], e: r[1], kind: 'cut', off: r.off, reason: (r.reasons || []).join(', '), key: r.key }));
      if (plan.regions) regions.push(...plan.regions);
      const legend = plan.legend || (plan.all ? [{ label: 'Cut', color: 'var(--cut-line)' }] : []);
      timeline.set({
        feat: plan.feat || run.feat || (run.feats ? Object.values(run.feats)[0] : null), from: range[0], to: range[1], regions,
        marks: plan.marks || [], threshold: plan.threshold != null ? plan.threshold : null, lanes: plan.lanes || null, curve: plan.curve || null,
        legend, info: plan.previewInfo || (plan.all ? tx('Click a red part to keep it. Ctrl+wheel zooms.') : ''), aria: plan.aria
      });
    }

    function renderStats() {
      U.clear(statsBox);
      if (run.plan && run.plan.error) { statsBox.appendChild(ui.notice('bad', run.plan.error)); return; }
      if (run.plan && run.plan.stats && run.plan.stats.length) statsBox.appendChild(ui.stats(run.plan.stats));
    }
    function renderFinds() {
      U.clear(findsBox);
      const plan = run.plan;
      if (!plan || !plan.finds) return;
      if (!plan.finds.length) { findsBox.appendChild(h('div.dim', { style: { margin: '0 0 12px' } }, tx(plan.emptyText || 'Nothing found with these settings.'))); return; }
      const list = h('div.finds');
      const max = 300;
      plan.finds.slice(0, max).forEach((f) => {
        const on = !f.off;
        const cb = h('input', { type: 'checkbox', 'aria-label': tx('Use this') });
        cb.checked = on;
        cb.addEventListener('change', () => { if (f.key) { if (cb.checked) run.excluded.delete(f.key); else run.excluded.add(f.key); } if (f.onToggle) f.onToggle(cb.checked); replan(); });
        const meta = h('div.fmeta', f.s != null ? h('span.num', (f.when || '') + U.fmtTime(f.s) + (f.e ? '–' + U.fmtTime(f.e) : '')) : null, f.kind ? h('span', f.kind) : null, f.meta ? h('span', f.meta) : null);
        const body = h('div.fbody', f.title ? h('div.ftitle', f.title) : null, meta, f.text ? h('div.ftext', f.text) : null);
        if (f.edit) { const inp = ui.textInput(f.title || '', (v) => f.edit(v), { aria: 'Title', live: true }); body.replaceChild(inp, body.firstChild); }
        const go = f.noSeek || f.s == null ? null : ui.iconButton('play', 'Move the playhead here', () => { seek(f.s); if (timeline) timeline.zoomTo(f.s, f.e || f.s + 2); }, { small: true });
        const row = h('label.find', { class: on ? '' : 'off' }, h('span.check', cb), f.score != null ? h('span.score', String(f.score)) : null, body, go);
        list.appendChild(row);
      });
      if (plan.finds.length > max) list.appendChild(h('div.dim', tx('{n} more not shown.', { n: plan.finds.length - max })));
      findsBox.appendChild(list);
    }

    /* ---------------------------------------------------------- parameters */
    function renderParams() {
      const focusedParam = document.activeElement && document.activeElement.closest ? (document.activeElement.closest('[data-param]') || {}).dataset : null;
      U.clear(paramsBox);
      run.p = T.params(tool);
      const ctx = { seq: PMT.session.seq(), run };
      const basic = [], adv = [];
      for (const raw of tool.params) {
        if (raw.when && !raw.when(run.p, ctx)) continue;
        const def = T.paramDef(tool, raw);
        const el = ui.param(def, run.p[raw.id], (v, final) => onParam(raw, v, final), ctx);
        el.dataset.param = raw.id;
        (raw.advanced ? adv : basic).push(el);
      }
      if (basic.length) paramsBox.appendChild(ui.section(tool.paramsTitle || 'Settings', basic));
      if (adv.length) paramsBox.appendChild(ui.more(tool.id, 'More options', adv));
      if (focusedParam && focusedParam.param) {
        const el = paramsBox.querySelector('[data-param="' + focusedParam.param + '"]');
        const f = el && el.querySelector('input, select, textarea, button[aria-checked="true"], button');
        if (f) f.focus();
      }
    }
    const structural = (raw) => ['seg', 'select', 'toggle', 'chips', 'tracks'].includes(raw.type);
    function onParam(raw, v, final) {
      T.setParam(tool, raw.id, v);
      run.p = T.params(tool);
      renderHead();
      if (raw.reanalyze && run.ready) { run.ready = false; analyze(true); return; }
      if (structural(raw) && tool.params.some(x => x.when)) renderParams();
      replanSoon();
    }

    /* --------------------------------------------------------- footer */
    const summary = h('div.summary', { 'aria-live': 'polite' });
    const acts = h('div.acts');
    foot.append(summary, acts);
    let primaryBtn = null;
    function renderFoot() {
      U.clear(acts);
      const plan = run.plan;
      summary.innerHTML = '';
      if (plan && plan.summary) summary.innerHTML = plan.summary;
      else if (!run.ready && tool.idleSummary) summary.textContent = tx(tool.idleSummary);
      for (const s of (tool.secondary ? tool.secondary(run, ctxApi) : [])) acts.appendChild(ui.button(Object.assign({ kind: 'ghost' }, s)));
      const label = (plan && plan.primary) || (tool.primaryLabel ? tool.primaryLabel(run) : defaultPrimary(run));
      const busy = !!PMT.tasks.current;
      const disabled = busy || (!PMT.session.seq() && !tool.noSequence) || (plan && plan.canApply === false);
      primaryBtn = ui.button({ label: busy ? 'Working…' : label, kind: 'accent', onClick: primary, disabled });
      if (tool.primary !== false) acts.appendChild(primaryBtn);
    }
    function defaultPrimary(r) {
      const n = r.plan && r.plan.removals ? r.plan.removals.length : null;
      const a = r.p.action || 'ripple';
      if (n === null && tool.reviewFirst) return tool.analyzeLabel || 'Analyze the sequence';
      if (n === null) return a === 'markers' ? 'Find and mark' : 'Find and cut';
      if (a === 'markers') return tx('Mark {n}', { n: U.fmtNum(n) });
      if (a === 'disable') return tx('Disable {n}', { n: U.fmtNum(n) });
      if (a === 'lift') return tx('Remove {n}', { n: U.fmtNum(n) });
      return tx('Cut {n}', { n: U.fmtNum(n) });
    }

    /* --------------------------------------------------------- actions */
    const ctxApi = {
      rerender: () => rerenderAll(), replan: () => replan(), seek: (t) => seek(t), analyze: (force) => analyze(force),
      run, tool, page: () => page, viewBox,
      primary: () => { if (!PMT.tasks.current && primaryBtn && !primaryBtn.disabled) primary(); }
    };
    async function seek(t) {
      try { await PMT.host.call('setPlayer', { ticks: Math.round(t * PMT.TICKS) }); } catch (e) { PMT.emit('toast', { kind: 'bad', text: e.message }); }
    }
    function analyze(force) {
      if (force) run.data = null;
      return PMT.tasks.run(tx(tool.name), async (task) => {
        await T.prepare(run, task);
        replan();
        renderPreview();
        renderNotices();
        if (tool.afterAnalyze) tool.afterAnalyze(run, ctxApi);
        else if (tool.view) { U.clear(viewBox); const v = tool.view(run, ctxApi); if (v) viewBox.appendChild(v); }
        return true;
      });
    }
    async function primary() {
      if (PMT.store.get('editing.confirmApply') && run.plan && run.plan.removals) {
        const ok = await ui.confirm(tool.name, tx('Apply {n} changes to the sequence?', { n: run.plan.removals.length }), 'Apply');
        if (!ok) return;
      }
      /* reviewFirst: the first press shows what was found; the next one applies it */
      if (!run.ready && tool.analyze && tool.reviewFirst) { await analyze(); return; }
      await PMT.tasks.run(tx(tool.name), async (task) => {
        if (!run.ready || (tool.needs.audio && !run.feat && !run.feats)) await T.prepare(run, task);
        const plan = T.plan(run);
        if (!plan) throw new Error(tx('Nothing to do yet.'));
        if (plan.error) throw new Error(plan.error);
        task.onProgress(null);
        if (tool.apply) await tool.apply(run, plan, task, ctxApi);
        else await T.applyCuts(run, plan, task);
      });
      if (!destroyed) rerenderAll();
    }

    let replanTimer = 0;
    function replanSoon() { clearTimeout(replanTimer); replanTimer = setTimeout(replan, 30); }
    function replan() {
      if (destroyed) return;
      T.plan(run);
      updatePreview(); renderStats(); renderFinds(); renderFoot();
      if (tool.update) tool.update(run, ctxApi);
    }
    function rerenderAll() {
      if (destroyed) return;
      T.run(tool);
      renderHead(); renderNotices();
      U.clear(top); if (tool.top) { const t = tool.top(run, ctxApi); if (t) top.appendChild(t); }
      if (run.ready) T.plan(run);
      renderPreview(); renderStats(); renderFinds();
      U.clear(viewBox); if (tool.view) { const v = tool.view(run, ctxApi); if (v) viewBox.appendChild(v); }
      renderParams(); renderFoot();
    }

    cleanups.push(PMT.on('task:start', renderFoot), PMT.on('task:end', renderFoot));
    cleanups.push(PMT.on('context', (c) => { if (c.changedSequence || c.changedContent) rerenderAll(); }));
    cleanups.push(PMT.on('transcript:changed', () => { renderNotices(); if (tool.needs.transcript) { run.tr = PMT.session.getTranscript(); if (tool.view) { U.clear(viewBox); const v = tool.view(run, ctxApi); if (v) viewBox.appendChild(v); } if (run.ready) replan(); } }));
    cleanups.push(PMT.on('tool:rerender', () => renderParams()));
    cleanups.push(PMT.on('settings:changed', (c) => { if (String(c.path).startsWith('params.' + tool.id) || c.path === 'style' || c.path === '*') { run.p = T.params(tool); renderHead(); } if (c.path === 'style' || c.path === '*') { renderParams(); replan(); } if (String(c.path).startsWith('engines')) renderNotices(); }));

    rerenderAll();
    if (opts.focusParam) setTimeout(() => {
      const el = paramsBox.querySelector('[data-param="' + opts.focusParam + '"]');
      if (el) { const det = el.closest('details'); if (det) det.open = true; el.scrollIntoView({ block: 'center' }); const f = el.querySelector('input, select, textarea, button'); if (f) f.focus(); }
    }, 50);
    /* opening a page never starts a transcription by itself */
    if ((opts.autoAnalyze || tool.autoAnalyze) && !run.ready && (PMT.session.seq() || tool.noSequence) && !PMT.tasks.current && !(tool.needs.transcript === true && !PMT.session.getTranscript())) analyze(false);

    return {
      el: page,
      analyze, primary,
      destroy() { destroyed = true; clearTimeout(replanTimer); cleanups.forEach(f => f()); if (timeline) timeline.destroy(); if (tool.leave) tool.leave(run); }
    };
  };
})(window);
