/* Tool registry. A tool is declared once (its parameters, what it needs, how it plans and
 * applies) and the panel builds its page, its search entries and its place in auto edit.
 * Parameter values are layered: tool default <- style preset <- the user's own changes. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;

  const T = PMT.tools = { list: [], byId: {}, runs: {} };

  T.CATEGORIES = [
    { id: 'home', name: 'Home', icon: 'home', summary: 'Auto edit in one go, favourites and recent tools' },
    { id: 'cut', name: 'Cut', icon: 'cut', summary: 'Silences, filler words, retakes, highlights, scenes, beats, sync, multicam' },
    { id: 'audio', name: 'Audio', icon: 'audio', summary: 'Ducking, loudness and sound effects' },
    { id: 'text', name: 'Text', icon: 'captions', summary: 'Transcripts, captions and chapters' },
    { id: 'visual', name: 'Visual', icon: 'visual', summary: 'Zooms, reframing, B-roll and motion' },
    { id: 'library', name: 'Library', icon: 'library', summary: 'Music, sound effects, graphics, images and the best B-roll' },
    { id: 'project', name: 'Project', icon: 'project', summary: 'Markers, clean-up, organizing and export' }
  ];

  /* Shared parameter for what a cut tool does with what it finds. */
  T.ACTION_PARAM = {
    id: 'action', label: 'What to do with them', type: 'seg', def: 'ripple',
    options: [
      { v: 'ripple', label: 'Cut', tip: 'Remove them and close the gaps' },
      { v: 'lift', label: 'Leave gaps', tip: 'Remove them but keep everything else where it is' },
      { v: 'disable', label: 'Disable', tip: 'Keep the clips but switch them off' },
      { v: 'markers', label: 'Markers', tip: 'Only put markers on them, change nothing' }
    ]
  };

  T.register = function (def) {
    def.params = def.params || [];
    def.keywords = def.keywords || [];
    def.needs = def.needs || {};
    T.list.push(def);
    T.byId[def.id] = def;
    return def;
  };

  T.visible = () => {
    const hidden = new Set(PMT.store.get('tools.hidden') || []);
    return T.list.filter(t => !hidden.has(t.id));
  };
  T.inCategory = (cat) => T.visible().filter(t => t.category === cat);
  T.isFavorite = (id) => (PMT.store.get('tools.favorites') || []).includes(id);
  T.toggleFavorite = (id) => {
    const f = (PMT.store.get('tools.favorites') || []).slice();
    const i = f.indexOf(id);
    if (i >= 0) f.splice(i, 1); else f.push(id);
    PMT.store.set('tools.favorites', f);
    return i < 0;
  };

  /* --------------------------------------------------------- parameters */
  T.styleValues = (toolId, styleId) => {
    const st = PMT.styles.byId[styleId || PMT.styles.override || PMT.store.get('style')] || PMT.styles.byId.youtube;
    return (st && st.params && st.params[toolId]) || {};
  };
  /* Defaults for a tool under the current style (without the user's changes). */
  T.baseParams = function (tool, styleId) {
    const out = {};
    for (const p of tool.params) if (p.id) out[p.id] = U.deepClone(p.def);
    return Object.assign(out, U.deepClone(T.styleValues(tool.id, styleId)));
  };
  T.params = function (tool) {
    if (typeof tool === 'string') tool = T.byId[tool];
    return Object.assign(T.baseParams(tool), U.deepClone(PMT.store.toolParams(tool.id)));
  };
  /* The parameter definition with its effective default (style aware). */
  T.paramDef = function (tool, p) {
    const sv = T.styleValues(tool.id);
    return sv[p.id] !== undefined ? Object.assign({}, p, { def: sv[p.id] }) : p;
  };
  T.setParam = function (tool, id, value) {
    const base = T.baseParams(tool);
    const cur = U.deepClone(PMT.store.toolParams(tool.id));
    if (JSON.stringify(base[id]) === JSON.stringify(value)) delete cur[id]; else cur[id] = value;
    PMT.store.set('params.' + tool.id, cur);
  };
  T.resetParams = function (tool) { PMT.store.clearToolParams(tool.id); };
  T.changedCount = (tool) => Object.keys(PMT.store.toolParams(tool.id) || {}).length;

  /* -------------------------------------------------- user presets */
  /* A preset keeps the user's values for one tool, or for all tools at once. */
  T.savePreset = function (name, toolId) {
    const presets = (PMT.store.get('presets') || []).slice();
    const values = {};
    if (toolId) { if (T.byId[toolId]) values[toolId] = T.params(T.byId[toolId]); }
    else for (const t of T.list) values[t.id] = T.params(t);
    const p = { id: U.uid('pre'), name, tool: toolId || null, style: PMT.store.get('style'), values, created: Date.now() };
    presets.push(p);
    PMT.store.set('presets', presets);
    return p;
  };
  T.applyPreset = function (preset) {
    const all = U.deepClone(PMT.store.get('params') || {});
    for (const id of Object.keys(preset.values || {})) {
      const tool = T.byId[id];
      if (!tool) continue;
      const base = T.baseParams(tool);
      const diff = {};
      for (const k of Object.keys(preset.values[id])) if (JSON.stringify(base[k]) !== JSON.stringify(preset.values[id][k])) diff[k] = preset.values[id][k];
      all[id] = diff;
    }
    PMT.store.set('params', all);
  };
  T.deletePreset = function (id) { PMT.store.set('presets', (PMT.store.get('presets') || []).filter(p => p.id !== id)); };

  /* -------------------------------------------------------- tool runs */
  /*
   * A run holds what a tool found for the current sequence (features, transcript, analysis)
   * so the plan can be redone instantly when a setting changes.
   */
  T.run = function (tool) {
    const seq = PMT.session.seq();
    let r = T.runs[tool.id];
    if (!r) r = T.runs[tool.id] = { tool, excluded: new Set(), init: false };
    /* tools that work without a sequence (batch, proxies) keep what they found when the timeline changes */
    const stale = !r.init || (!tool.noSequence && (seq ? (r.seqId !== seq.id || r.fingerprint !== seq.fingerprint) : !!r.seqId));
    if (stale) {
      Object.assign(r, { init: true, seqId: seq ? seq.id : null, fingerprint: seq ? seq.fingerprint : null, data: null, feat: null, feats: null, tr: null, plan: null, ready: false });
      r.excluded = new Set();
    }
    r.p = T.params(tool);
    r.seq = seq;
    return r;
  };
  /* Forget what was found (the same run object is reused, so open pages stay in step). */
  T.forget = function (toolId) {
    if (toolId) { if (T.runs[toolId]) T.runs[toolId].init = false; }
    else for (const k of Object.keys(T.runs)) T.runs[k].init = false;
  };

  /* Audio tracks a tool listens to: the 'tracks' parameter or the tool's own choice. */
  T.listenTracks = function (tool, p, seq) {
    if (tool.listen) return tool.listen(p, seq);
    const v = p.tracks;
    if (v === undefined || v === 'mix' || v == null) return null;
    return (Array.isArray(v) ? v : [v]).filter(i => typeof i === 'number' && i >= 0);
  };

  /* Load what the tool needs: features, transcript. Heavy, so it reports progress. */
  T.prepare = async function (run, task, opts = {}) {
    const tool = run.tool;
    const seq = tool.noSequence ? ((await PMT.session.refresh()).sequence || null) : await PMT.session.requireSeq();
    run.seq = seq;
    if (seq && !tool.noSequence && (run.seqId !== seq.id || run.fingerprint !== seq.fingerprint)) { run.seqId = seq.id; run.fingerprint = seq.fingerprint; run.data = null; run.excluded = new Set(); }
    const n = tool.needs;
    if (n.transcript) {
      if (n.transcript === 'optional') run.tr = PMT.session.getTranscript(seq);
      else run.tr = await PMT.session.ensureTranscript(task);
      if (run.tr && PMT.session.transcriptStale(seq) && !opts.quiet) PMT.emit('toast', { kind: 'warn', text: PMT.tx('The timeline changed after it was transcribed. Transcribe again if words look out of place.') });
    }
    const wantAudio = typeof n.audio === 'function' ? n.audio(run.p) : n.audio;
    if (wantAudio) {
      const range = PMT.store.get('editing.range');
      const spectral = wantAudio === 'spectral';
      const list = n.perTrack ? n.perTrack(run.p, seq) : null;
      if (list) {
        run.feats = {};
        for (let k = 0; k < list.length; k++) {
          task.onStage(PMT.tx('Listening to A{n}…', { n: list[k] + 1 }) + (list.length > 1 ? ' (' + (k + 1) + '/' + list.length + ')' : ''));
          run.feats[list[k]] = await PMT.analysis.sequenceFeatures(seq, { range, tracks: [list[k]], spectral, token: task.token, onStage: task.onStage, onProgress: (q) => task.onProgress((k + q) / list.length) });
        }
      } else {
        run.feat = await PMT.analysis.sequenceFeatures(seq, { range, tracks: T.listenTracks(tool, run.p, seq), spectral, token: task.token, onStage: task.onStage, onProgress: task.onProgress });
      }
    }
    if (tool.analyze) {
      task.onProgress(null);
      run.data = await tool.analyze(run, task);
    }
    run.ready = true;
    return run;
  };

  /* Removal keys for excluded (kept by the user) regions. */
  T.key = (r) => Math.round(r[0] * 20) + ':' + Math.round(r[1] * 20);

  /* Plan without side effects; adds generic stats for cut tools. */
  T.plan = function (run) {
    const tool = run.tool;
    run.p = T.params(tool);
    if (!run.ready || !tool.plan) return null;
    let plan;
    try { plan = tool.plan(run) || {}; } catch (e) { PMT.log('plan failed', tool.id, e.stack || e.message); plan = { error: e.message }; }
    if (plan.removals) {
      const fs = PMT.session.frameSec();
      plan.removals.forEach(r => { if (!r.key) r.key = T.key(r); });
      let rem = PMT.ranges.snap(plan.removals, fs, 'shrink');
      rem.forEach(r => { r.off = run.excluded.has(r.key); });
      plan.all = rem;
      plan.removals = rem.filter(r => !r.off);
      const range = PMT.session.rangeSec(run.seq);
      const total = PMT.ranges.total(PMT.ranges.normalize(plan.removals));
      const len = range[1] - range[0];
      plan.removedSec = total;
      plan.stats = plan.stats || [
        { k: 'Cuts', v: U.fmtNum(plan.removals.length), accent: true },
        { k: 'Removed', v: U.fmtDuration(total) },
        { k: 'Of the range', v: (len ? Math.round(100 * total / len) : 0) + ' %' },
        { k: 'New length', v: U.fmtTime(Math.max(0, (run.seq.end / PMT.TICKS) - total)) }
      ];
      if (plan.summary == null) {
        const n = plan.removals.length;
        plan.summary = n ? '<b>' + U.fmtNum(n) + '</b> ' + U.escapeHtml(PMT.tx(n === 1 ? 'part' : 'parts')) + ' · <b>' + U.escapeHtml(U.fmtDuration(total)) + '</b> ' + U.escapeHtml(PMT.tx('shorter'))
          : U.escapeHtml(PMT.tx(plan.all.length ? 'Every part is kept. Click red parts to cut them again.' : 'Nothing to cut with these settings.'));
      }
    }
    run.plan = plan;
    return plan;
  };

  /* Default apply for tools that remove ranges. */
  T.applyCuts = async function (run, plan, task, extra = {}) {
    const p = run.p;
    const res = await PMT.cutter.apply(Object.assign({ removals: plan.removals, mode: p.action || 'ripple', label: run.tool.name, task }, extra));
    if (!res) return null;
    T.forget(run.tool.id);
    let text;
    if (res.method === 'markers') text = PMT.tx('{n} markers added.', { n: res.count });
    else if (p.action === 'disable') text = PMT.tx('{n} parts disabled in "{name}".', { n: res.count, name: res.seq.name });
    else if (p.action === 'lift') text = PMT.tx('{n} parts removed in "{name}". Gaps were left in place.', { n: res.count, name: res.seq.name });
    else text = PMT.tx('{n} cuts, {d} shorter. Now editing "{name}".', { n: res.count, d: U.fmtDuration(res.removedSec), name: res.seq.name });
    PMT.emit('toast', {
      kind: 'good', text,
      action: res.source && res.seq && res.source.id !== res.seq.id ? { label: 'Back to original', onClick: () => PMT.cutter.backToOriginal(res.entry) } : null
    });
    return res;
  };

  /* Search entries for tools and their parameters (for the search bar). */
  T.searchEntries = function () {
    const out = [];
    for (const t of T.visible()) {
      const cat = T.CATEGORIES.find(c => c.id === t.category);
      out.push({ kind: 'tool', id: t.id, title: t.name, detail: (cat ? cat.name + ' · ' : '') + t.summary, icon: t.icon, keywords: t.keywords.join(' '), run: () => PMT.app.openTool(t.id) });
      for (const p of t.params) {
        if (!p.label || p.type === 'info') continue;
        out.push({ kind: 'param', id: t.id + '.' + p.id, title: p.label, detail: t.name, icon: t.icon, keywords: (p.keywords || '') + ' ' + t.name, run: () => PMT.app.openTool(t.id, { focusParam: p.id }) });
      }
    }
    return out;
  };
})(window);
