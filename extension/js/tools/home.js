/* Auto edit: runs the chosen steps of a style in one go.
 * 1. transcribe once if any step needs words; 2. every cut step finds its parts on the original;
 * 3. all cuts are merged and applied in a single edit (one copy, one undo point);
 * 4. finishing steps (zooms, captions, chapters, audio, reframe) run on the result. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const h = U.h;
  const T = PMT.tools;
  const R = PMT.ranges;
  const S = PMT.session;
  const tx = (s, v) => PMT.tx(s, v);
  const ui = PMT.ui;

  const ORDER = ['silence', 'fillers', 'takes', 'beats', 'speedup', 'zooms', 'jumpcut', 'jlcuts', 'captions', 'chapters', 'bleep', 'voice', 'ducking', 'loudness', 'fitmusic', 'crossfades', 'easing', 'reframe'];
  const stepsFor = (style) => { const own = PMT.store.get('autoedit.steps.' + style.id); return Array.isArray(own) ? own : style.steps.slice(); };
  const setSteps = (style, list) => PMT.store.set('autoedit.steps.' + style.id, ORDER.filter(id => list.includes(id)));
  /* any tool that can run inside auto edit: the listed steps first, then the rest in category order */
  const stepTools = () => ORDER.map(id => T.byId[id]).filter(Boolean).concat(T.list.filter(t => (t.pipeline === 'cut' || t.pipeline === 'post') && !ORDER.includes(t.id)));

  /* ------------------------------------------------------------ workflows */
  const W = {
    list: () => (PMT.store.get('autoedit.workflows') || []).filter(w => w && w.id && Array.isArray(w.steps)),
    save(list) { PMT.store.set('autoedit.workflows', list); },
    get: (id) => W.list().find(w => w.id === id) || null,
    put(w) { const list = W.list(); const i = list.findIndex(x => x.id === w.id); if (i >= 0) list[i] = w; else list.push(w); W.save(list); },
    remove(id) { W.save(W.list().filter(w => w.id !== id)); },
    move(id, d) { const list = W.list(); const i = list.findIndex(x => x.id === id), j = i + d; if (i < 0 || j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; W.save(list); },
    async run(id) {
      const w = W.get(id);
      if (!w) return;
      PMT.quietToasts = true;
      try { await PMT.tasks.run(w.name, (task) => pipeline(null, task, { steps: w.steps, styleId: w.style, label: w.name })); }
      finally { PMT.quietToasts = false; }
    }
  };

  /* Edit a workflow's name, style and ordered steps. Resolves to the saved workflow or null. */
  async function editWorkflow(w) {
    const cur = { name: w.name, style: w.style || '', steps: w.steps.slice() };
    const nameIn = h('input.input', { type: 'text', 'aria-label': tx('Name') });
    nameIn.value = cur.name;
    nameIn.addEventListener('input', () => { cur.name = nameIn.value; });
    const styleSel = ui.select([{ v: '', label: 'The style picked in the panel' }].concat(PMT.styles.list.map(s => ({ v: s.id, label: s.name }))), cur.style, (v) => { cur.style = v; }, { aria: 'Style' });
    const list = h('ol.wf-steps', { 'aria-label': tx('Steps') });
    const addSel = h('select.select', { 'aria-label': tx('Add a step') });
    function draw(focusId, focusWhat) {
      U.clear(list);
      cur.steps.forEach((id, i) => {
        const tool = T.byId[id];
        if (!tool) return;
        const up = ui.iconButton('up', tx('Move up'), () => { [cur.steps[i - 1], cur.steps[i]] = [cur.steps[i], cur.steps[i - 1]]; draw(id, 'up'); }, { small: true });
        const down = ui.iconButton('down', tx('Move down'), () => { [cur.steps[i + 1], cur.steps[i]] = [cur.steps[i], cur.steps[i + 1]]; draw(id, 'down'); }, { small: true });
        const del = ui.iconButton('trash', tx('Remove {t}', { t: tx(tool.name) }), () => { cur.steps.splice(i, 1); draw(); }, { small: true });
        up.disabled = i === 0; down.disabled = i === cur.steps.length - 1;
        up.dataset.k = id + ':up'; down.dataset.k = id + ':down';
        list.appendChild(h('li.wf-step', h('span.wf-n', String(i + 1)), PMT.icon(tool.icon, 16), h('span.grow', tx(tool.name), h('span.dim', ' · ' + tx(tool.pipeline === 'cut' ? 'cuts' : 'finishes'))), up, down, del));
      });
      if (!cur.steps.length) list.appendChild(h('li.wf-empty.dim', tx('No steps yet. Add one below.')));
      U.clear(addSel);
      addSel.appendChild(h('option', { value: '' }, tx('Add a step…')));
      for (const t of stepTools()) if (!cur.steps.includes(t.id)) addSel.appendChild(h('option', { value: t.id }, tx(t.name)));
      if (focusId) { const b = list.querySelector('[data-k="' + focusId + ':' + focusWhat + '"]'); (b && !b.disabled ? b : list.querySelector('[data-k^="' + focusId + ':"]:not([disabled])') || addSel).focus(); }
    }
    addSel.addEventListener('change', () => { if (addSel.value) { cur.steps.push(addSel.value); draw(); addSel.focus(); } });
    draw();
    const body = h('div.wf-edit',
      h('label.field', h('span.dim', tx('Name')), nameIn),
      h('label.field', h('span.dim', tx('Tool settings from')), styleSel),
      h('div.field', h('span.dim', tx('Steps, in order. Cuts are found first and made in one edit; finishing steps then run from top to bottom.')), list, addSel));
    const ok = await ui.dialog({ title: w.id ? 'Edit workflow' : 'New workflow', body, actions: [{ label: 'Cancel', value: false }, { label: 'Save', kind: 'accent', value: true }] });
    if (!ok) return null;
    const out = { id: w.id || 'wf' + Date.now().toString(36), name: (cur.name || '').trim() || tx('My workflow'), style: cur.style || null, steps: cur.steps.filter(id => T.byId[id]) };
    W.put(out);
    return out;
  }

  function workflowsSection(ctx) {
    const style = PMT.styles.current();
    const rows = h('div.wf-list');
    const all = W.list();
    all.forEach((w, i) => {
      const names = w.steps.map(id => T.byId[id] ? tx(T.byId[id].name) : null).filter(Boolean);
      const st = w.style && PMT.styles.byId[w.style] ? tx(PMT.styles.byId[w.style].name) + ' · ' : '';
      const more = ui.iconButton('more', tx('More for {n}', { n: w.name }), (e) => ui.menu(e.currentTarget, [
        { label: 'Edit', icon: 'edit', onClick: async () => { if (await editWorkflow(w)) ctx.rerender(); } },
        { label: 'Duplicate', icon: 'copy', onClick: () => { W.put(Object.assign({}, w, { id: 'wf' + Date.now().toString(36), name: w.name + ' ' + tx('copy') })); ctx.rerender(); } },
        { label: 'Move up', icon: 'up', disabled: i === 0, onClick: () => { W.move(w.id, -1); ctx.rerender(); } },
        { label: 'Move down', icon: 'down', disabled: i === all.length - 1, onClick: () => { W.move(w.id, 1); ctx.rerender(); } },
        'sep',
        { label: 'Delete', icon: 'trash', danger: true, onClick: async () => { if (await ui.confirm('Delete workflow', tx('Delete "{n}"? This cannot be undone.', { n: w.name }), 'Delete', true)) { W.remove(w.id); ctx.rerender(); } } }
      ]), { small: true });
      const runB = ui.button({ label: 'Run', icon: 'play', small: true, onClick: () => W.run(w.id) });
      runB.setAttribute('aria-label', tx('Run {n}', { n: w.name }));
      rows.appendChild(h('div.wf-row', PMT.icon('workflow', 16), h('div.grow', h('div.sname', w.name), h('div.sdet', st + (names.length ? names.join(' → ') : tx('No steps')))), runB, more));
    });
    if (!all.length) rows.appendChild(h('div.dim.wf-none', tx('Save a set of steps to run it again with one click, from here or from search.')));
    const save = ui.button({ label: 'Save these steps', icon: 'add', small: true, kind: 'ghost', onClick: async () => { if (await editWorkflow({ id: null, name: tx('{s} workflow', { s: tx(style.name) }), style: style.id, steps: stepsFor(style).filter(id => T.byId[id]) })) ctx.rerender(); } });
    return ui.section('Workflows', rows, { actions: save });
  }

  /* Step results stay on screen after the run (the page redraws when it ends). */
  function paint(run, id) {
    const s = run && run._stepEls && run._stepEls[id];
    if (!s) return;
    const st = (run._status && run._statusStyle === PMT.styles.current().id && run._status[id]) || null;
    s.el.classList.remove('running', 'done', 'failed');
    if (st && st.state) s.el.classList.add(st.state);
    s.det.textContent = (st && st.text) || s.base;
    s.el.setAttribute('aria-busy', String(!!(st && st.state === 'running')));
  }

  T.register({
    id: 'autoedit', name: 'Auto edit', category: 'home', icon: 'flash',
    summary: 'Cut, tighten and finish the whole video in one go, in your style',
    keywords: ['auto edit', 'one click', 'automatic', 'autoedit', 'quick edit', 'pipeline', 'everything', 'do it all'],
    preview: false, params: [],
    primaryLabel: () => 'Run auto edit',
    plan(run) { const steps = stepsFor(PMT.styles.current()).filter(id => T.byId[id]); return { canApply: steps.length > 0, primary: tx('Run {n} steps', { n: steps.length }) }; },
    top(run, ctx) {
      const style = PMT.styles.current();
      const grid = h('div.stylegrid', { role: 'radiogroup', 'aria-label': tx('Style') });
      for (const st of PMT.styles.list) {
        const on = st.id === style.id;
        const b = h('button.stylecard', { type: 'button', role: 'radio', 'aria-checked': String(on), tabindex: on ? '0' : '-1', title: tx(st.desc) }, h('span.sn', PMT.icon(st.icon, 16), h('span', tx(st.name))), h('span.sd', tx(st.desc)));
        b.addEventListener('click', () => { PMT.store.set('style', st.id); ctx.rerender(); });
        grid.appendChild(b);
      }
      grid.addEventListener('keydown', (e) => {
        const btns = [...grid.querySelectorAll('.stylecard')];
        const i = btns.indexOf(document.activeElement);
        const cols = Math.max(1, Math.round(grid.clientWidth / (btns[0] ? btns[0].offsetWidth : 1)));
        const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
        if (step && i >= 0) { e.preventDefault(); const n = btns[Math.max(0, Math.min(btns.length - 1, i + step))]; n.focus(); n.click(); setTimeout(() => { const f = grid.querySelector('[aria-checked="true"]'); if (f) f.focus(); }, 0); }
      });
      const steps = stepsFor(style);
      const list = h('div.steps');
      run._stepEls = {};
      for (const id of ORDER) {
        const tool = T.byId[id];
        if (!tool) continue;
        const on = steps.includes(id);
        const sw = ui.switchEl(on, (v) => { const cur = stepsFor(style); setSteps(style, v ? cur.concat(id) : cur.filter(x => x !== id)); ctx.replan(); el.classList.toggle('off', !v); }, tool.name);
        const needs = [];
        if (tool.needs.transcript === true) needs.push(tx('words'));
        const det = h('div.sdet', tx(tool.summary) + (needs.length ? ' · ' + tx('uses {x}', { x: needs.join(', ') }) : ''));
        const el = h('div.step', { class: on ? '' : 'off' }, sw, h('div.grow', h('div.sname', tx(tool.name)), det), ui.iconButton('sliders', tx('Settings for {t}', { t: tx(tool.name) }), () => PMT.app.openTool(id), { small: true }));
        run._stepEls[id] = { el, det, base: det.textContent };
        paint(run, id);
        list.appendChild(el);
      }
      const changed = Array.isArray(PMT.store.get('autoedit.steps.' + style.id));
      const reset = changed ? ui.button({ label: 'Use the style steps', small: true, kind: 'ghost', onClick: () => { PMT.store.set('autoedit.steps.' + style.id, null); ctx.rerender(); } }) : null;
      const copy = PMT.store.get('editing.workOnCopy') !== false;
      return h('div',
        ui.section('Style', grid, { note: 'Each style sets how every tool cuts. Your own changes to a tool stay on top.' }),
        ui.section(tx('Steps for {s}', { s: tx(style.name) }), list, { actions: reset }),
        workflowsSection(ctx),
        ui.notice('info', copy ? 'Auto edit works on a copy of the sequence. The original stays as it is.' : 'Auto edit changes this sequence directly (Settings > Editing). Undo with Ctrl+Z in Premiere.'));
    },
    async apply(run, plan, task) {
      PMT.quietToasts = true;
      try { return await pipeline(run, task); } finally { PMT.quietToasts = false; }
    }
  });

  /*
   * Run steps as one edit. run is the Auto edit page's run (for the step list) or null.
   * o.steps: tool ids (default: the style's steps); o.styleId: tool settings from this style;
   * o.label: name in history and messages; o.quiet: no final message (batch).
   */
  async function pipeline(run, task, o = {}) {
    const prevOverride = PMT.styles.override;
    if (o.styleId) PMT.styles.override = o.styleId;
    try { return await pipelineInner(run || {}, task, o); }
    finally { PMT.styles.override = prevOverride; T.forget(); }
  }
  async function pipelineInner(run, task, o) {
      const style = PMT.styles.current();
      const ids = (o.steps || stepsFor(style)).filter(id => T.byId[id]);
      const label = o.label || tx('Auto edit ({s})', { s: tx(style.name) });
      run._status = {};
      run._statusStyle = style.id;
      const mark = (id, state, text) => { run._status[id] = { state, text }; paint(run, id); };
      ids.forEach(id => paint(run, id));
      const report = { done: [], failed: [] };
      const src = await S.requireSeq();
      task.onStage(label + '…');

      /* 1. words, once */
      const needWords = ids.some(id => T.byId[id].needs.transcript === true);
      if (needWords && !S.getTranscript(src)) {
        try { await S.ensureTranscript(task); }
        catch (e) {
          if (e.cancelled) throw e;
          for (const id of ids) if (T.byId[id].needs.transcript === true) { mark(id, 'failed', tx('Skipped: no transcript ({m})', { m: e.message })); report.failed.push(id); }
        }
      }
      const runnable = ids.filter(id => !report.failed.includes(id));

      /* 2. collect the cuts */
      let cuts = [];
      let minKeep = 0;
      for (const id of runnable.filter(x => T.byId[x].pipeline === 'cut')) {
        const tool = T.byId[id];
        mark(id, 'running', tx('Finding…'));
        task.onStage(tx('{t}: finding…', { t: tx(tool.name) }));
        try {
          const r = T.run(tool);
          r.inPipeline = true;
          await T.prepare(r, task, { quiet: true });
          const pl = T.plan(r);
          if (pl.error) throw new Error(pl.error);
          const rem = (tool.collect ? tool.collect(r) : pl.removals) || [];
          cuts = cuts.concat(rem.map(x => [x[0], x[1]]));
          if (id === 'silence') minKeep = r.p.minKeep || 0;
          mark(id, 'done', tx('{n} parts · {d}', { n: rem.length, d: U.fmtDuration(R.total(R.normalize(rem.map(x => [x[0], x[1]])))) }));
          report.done.push(id);
        } catch (e) {
          if (e.cancelled) throw e;
          mark(id, 'failed', e.message); report.failed.push(id);
          PMT.log('auto edit step failed', id, e.stack || e.message);
        }
      }

      /* 3. one edit */
      let result = null;
      if (cuts.length) {
        const range = S.rangeSec(src);
        let merged = R.normalize(cuts, S.frameSec() * 1.5);
        if (minKeep) merged = R.absorbShortKeeps(merged, minKeep, range[0], range[1]);
        merged = R.snap(merged, S.frameSec(), 'shrink');
        task.onStage(tx('Cutting {n} parts…', { n: merged.length }));
        result = await PMT.cutter.apply({ removals: merged, mode: 'ripple', label, task, open: true });
        T.forget();
      }

      /* 4. finishing steps on the result */
      for (const id of runnable.filter(x => T.byId[x].pipeline === 'post')) {
        const tool = T.byId[id];
        if (!tool.post) continue;
        mark(id, 'running', tx('Working…'));
        task.onStage(tx('{t}…', { t: tx(tool.name) }));
        try {
          await S.refresh();
          const r = T.run(tool);
          r.inPipeline = true;
          r.inCopy = !!(result && result.seq && result.seq.id !== src.id);
          await T.prepare(r, task, { quiet: true });
          await tool.post(r, task);
          mark(id, 'done', tx('Done'));
          report.done.push(id);
        } catch (e) {
          if (e.cancelled) throw e;
          mark(id, 'failed', e.message); report.failed.push(id);
          PMT.log('auto edit step failed', id, e.stack || e.message);
        }
      }
      T.forget();
      await S.refresh();
      const now = S.seq();
      const parts = [];
      if (result) parts.push(tx('{n} cuts, {d} shorter', { n: result.count, d: U.fmtDuration(result.removedSec) }));
      parts.push(tx('{n} of {m} steps done', { n: report.done.length, m: ids.length }));
      const summary = { result, report, source: src, now, parts };
      if (o.quiet) return summary;
      PMT.emit('toast', {
        kind: report.failed.length ? 'warn' : 'good', sticky: report.failed.length > 0,
        text: tx('{l} finished: {p}.', { l: label, p: parts.join(', ') }) + (report.failed.length ? ' ' + (run._stepEls ? tx('Some steps were skipped; see the list.') : tx('Skipped: {s}.', { s: report.failed.map(id => tx(T.byId[id].name)).join(', ') })) : ''),
        force: true,
        action: result && now && now.id !== src.id ? { label: 'Back to original', onClick: () => PMT.cutter.backToOriginal({ sourceId: src.id }) } : null
      });
      return summary;
  }

  PMT.autoedit = { ORDER, pipeline, workflows: W, editWorkflow, stepsFor, stepTools };
})(window);
