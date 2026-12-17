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

  const ORDER = ['silence', 'fillers', 'takes', 'roughcut', 'beats', 'zooms', 'jumpcut', 'captions', 'chapters', 'ducking', 'loudness', 'reframe'];
  const stepsFor = (style) => { const own = PMT.store.get('autoedit.steps.' + style.id); return Array.isArray(own) ? own : style.steps.slice(); };
  const setSteps = (style, list) => PMT.store.set('autoedit.steps.' + style.id, ORDER.filter(id => list.includes(id)));

  /* Step results stay on screen after the run (the page redraws when it ends). */
  function paint(run, id) {
    const s = run._stepEls && run._stepEls[id];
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
        if (tool.needs.ai) needs.push('Claude');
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
        ui.notice('info', copy ? 'Auto edit works on a copy of the sequence. The original stays as it is.' : 'Auto edit changes this sequence directly (Settings > Editing). Undo with Ctrl+Z in Premiere.'));
    },
    async apply(run, plan, task) {
      PMT.quietToasts = true;
      try { return await pipeline(run, task); } finally { PMT.quietToasts = false; }
    }
  });

  async function pipeline(run, task) {
      const style = PMT.styles.current();
      const ids = stepsFor(style).filter(id => T.byId[id]);
      run._status = {};
      run._statusStyle = style.id;
      const mark = (id, state, text) => { run._status[id] = { state, text }; paint(run, id); };
      ids.forEach(id => paint(run, id));
      const report = { done: [], failed: [] };
      const src = await S.requireSeq();
      task.onStage(tx('Auto edit ({s})…', { s: style.name }));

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
        result = await PMT.cutter.apply({ removals: merged, mode: 'ripple', label: tx('Auto edit ({s})', { s: style.name }), task, open: true });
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
      PMT.emit('toast', {
        kind: report.failed.length ? 'warn' : 'good', sticky: report.failed.length > 0,
        text: tx('Auto edit finished: {p}.', { p: parts.join(', ') }) + (report.failed.length ? ' ' + tx('Some steps were skipped; see the list.') : ''),
        force: true,
        action: result && now && now.id !== src.id ? { label: 'Back to original', onClick: () => PMT.cutter.backToOriginal({ sourceId: src.id }) } : null
      });
  }
})(window);
