/* Project tools: learn a style from a finished edit, run auto edit or a workflow on many
 * sequences in a queue, and make proxies with Adobe Media Encoder. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const h = U.h;
  const T = PMT.tools;
  const S = PMT.session;
  const ui = PMT.ui;
  const tx = (s, v) => PMT.tx(s, v);
  const median = (a) => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const pct = (a, q) => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.round((q / 100) * (s.length - 1))))]; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const r2 = (v) => Math.round(v * 100) / 100;

  /* ======================================================== learn my style */
  T.register({
    id: 'learnstyle', name: 'Learn my style', category: 'project', icon: 'learn',
    reviewFirst: true,
    summary: 'Read a finished edit and set every tool to cut the same way',
    keywords: ['learn', 'my style', 'copy style', 'match edit', 'pacing', 'custom style', 'train', 'reference edit', 'analyse my edit', 'analyze my edit'],
    needs: { audio: true, transcript: 'optional' }, preview: false,
    analyzeLabel: 'Read this edit',
    analyzeHint: 'Open a sequence you finished by hand. Its shot lengths, the pauses you kept, zooms, B-roll, split edits and leftover fillers become a style of your own.',
    params: [
      { id: 'name', label: 'Name the style', type: 'text', def: '' },
      { id: 'base', label: 'Start from', type: 'select', def: '', options: () => [{ v: '', label: 'The style picked now' }].concat(PMT.styles.builtIn.map(s => ({ v: s.id, label: s.name }))) }
    ],
    top() {
      const own = PMT.store.get('customStyles') || [];
      if (!own.length) return null;
      const rows = h('div.wf-list');
      for (const st of own) {
        const del = ui.iconButton('trash', tx('Delete {n}', { n: st.name }), async () => {
          if (!(await ui.confirm('Delete style', tx('Delete the style "{n}"? This cannot be undone.', { n: st.name }), 'Delete', true))) return;
          if (PMT.store.get('style') === st.id) PMT.store.set('style', 'youtube');
          PMT.store.set('customStyles', (PMT.store.get('customStyles') || []).filter(x => x.id !== st.id));
          PMT.app.openTool('learnstyle');
        }, { small: true });
        const use = ui.button({ label: PMT.store.get('style') === st.id ? 'In use' : 'Use', small: true, onClick: () => { PMT.store.set('style', st.id); PMT.app.openTool('learnstyle'); } });
        if (PMT.store.get('style') === st.id) use.disabled = true;
        rows.appendChild(h('div.wf-row', PMT.icon('learn', 16), h('div.grow', h('div.sname', st.name), h('div.sdet', st.desc || '')), use, del));
      }
      return ui.section('Your styles', rows);
    },
    async analyze(run, task) {
      task.onStage(tx('Reading the edit…'));
      const st = await PMT.host.call('styleStats');
      const seq = run.seq, end = seq.end / PMT.TICKS, minutes = Math.max(0.1, end / 60);
      const tk = (v) => v / PMT.TICKS;
      /* main picture: the video track with the most clips */
      const vids = st.video.filter(v => v.clips.length);
      if (!vids.length) throw new Error(tx('This sequence has no video clips.'));
      const main = vids.reduce((a, b) => (b.clips.length > a.clips.length ? b : a));
      const shots = main.clips.map(c => tk(c[1] - c[0])).filter(x => x > 0.05);
      const cuts = [];
      for (let i = 1; i < main.clips.length; i++) if (Math.abs(main.clips[i][0] - main.clips[i - 1][1]) < seq.frameTicks) cuts.push(tk(main.clips[i][0]));
      const zoomClips = vids.reduce((n, v) => n + v.clips.filter(c => c[2] >= 2).length, 0);
      const broll = st.video.filter(v => v.index > main.index).reduce((n, v) => n + v.clips.length, 0);
      /* split edits: sound cuts a few frames away from picture cuts */
      const offsets = [];
      const voice = st.audio.filter(a => a.clips.length && !/music|song|beat|score|bgm/i.test(a.name)).reduce((a, b) => (!a || b.clips.length > a.clips.length ? b : a), null);
      if (voice) {
        const aCuts = [];
        for (let i = 1; i < voice.clips.length; i++) if (Math.abs(voice.clips[i][0] - voice.clips[i - 1][1]) < seq.frameTicks) aCuts.push(tk(voice.clips[i][0]));
        for (const c of cuts) { let best = Infinity; for (const a of aCuts) if (Math.abs(a - c) < Math.abs(best)) best = a - c; if (Math.abs(best) > 1.5 / seq.fps && Math.abs(best) < 1.5) offsets.push(best); }
      }
      /* pauses: silences that hold a cut are padding, the others are pauses left in */
      const f = run.feat, off = f.offset || 0;
      const thr = PMT.dsp.autoThreshold(f.db, 50).threshold;
      const sil = PMT.dsp.findSilences(f.db, { threshold: thr, minSilence: 0.12, minSound: 0.08, fps: f.fps }).map(r => [r[0] + off, r[1] + off]);
      const atCut = [], kept = [];
      for (const r of sil) (cuts.some(c => c >= r[0] - 0.02 && c <= r[1] + 0.02) ? atCut : kept).push(r[1] - r[0]);
      /* fillers left in */
      let fillers = null;
      if (run.tr && run.tr.words && run.tr.words.length > 30) {
        const sounds = new Set(PMT.transcript.DEFAULT_FILLERS.sounds);
        const n = run.tr.words.filter(w => sounds.has(PMT.transcript.norm(w.w))).length;
        fillers = n / Math.max(1, run.tr.words.length / 100);
      }
      const music = st.audio.some(a => a.clips.length && /music|song|beat|score|bgm/i.test(a.name));
      return { name: seq.name, minutes, shots, cuts: cuts.length, zoomClips, broll, offsets, atCut, kept, fillers, music, mainTrack: main.index };
    },
    plan(run) {
      const d = run.data, p = run.p;
      const items = [];
      const add = (key, tool, values, title, meta) => items.push({ key, tool, values, title, meta });
      const shotMed = median(d.shots);
      if (d.atCut.length >= 4) {
        const pad = clamp(median(d.atCut) / 2, 0.03, 0.8);
        add('pad', 'silence', { padBefore: r2(pad * 0.85), padAfter: r2(pad * 1.15) }, tx('Room left at cuts: {d}', { d: U.fmtDuration(median(d.atCut)) }), tx('Silence remover padding'));
      }
      if (d.kept.length >= 3) {
        const longest = clamp(pct(d.kept, 90) + 0.05, 0.2, 2.5);
        add('pause', 'silence', { minSilence: r2(longest), minKeep: r2(clamp(shotMed * 0.15, 0.15, 1)) }, tx('Pauses you kept: up to {d}', { d: U.fmtDuration(longest) }), tx('Silence remover cuts longer ones'));
      }
      if (d.shots.length >= 5) add('shots', 'jumpcut', {}, tx('Shot length: {m} median, {n} cuts per minute', { m: U.fmtDuration(shotMed), n: (d.cuts / d.minutes).toFixed(1) }), tx('Sets the pace of every cut'));
      if (d.zoomClips >= 2) { const every = clamp(d.minutes * 60 / d.zoomClips, 2, 30); add('zooms', 'zooms', { every: r2(every) }, tx('A zoom every {d}', { d: U.fmtDuration(every) }), tx('Zooms')); }
      else add('zooms', 'zooms', null, tx('No zooms'), tx('Zooms stay out of auto edit'));
      if (d.broll >= 2) { const every = clamp(d.minutes * 60 / d.broll, 3, 60); add('broll', 'broll', { every: r2(every) }, tx('B-roll every {d}', { d: U.fmtDuration(every) }), tx('B-roll')); }
      if (d.offsets.length >= Math.max(3, d.cuts * 0.2)) {
        const fr = Math.round(median(d.offsets.map(Math.abs)) * (run.seq.fps || 30));
        const js = d.offsets.filter(o => o < 0).length, ls = d.offsets.length - js;
        add('jl', 'jlcuts', { frames: clamp(fr, 2, 60), kind: js > ls * 2 ? 'J' : (ls > js * 2 ? 'L' : 'mix') }, tx('Split edits at {p}% of cuts, about {f} frames', { p: Math.round(100 * d.offsets.length / Math.max(1, d.cuts)), f: fr }), tx('J and L cuts'));
      }
      if (d.fillers != null) {
        const level = d.fillers < 0.3 ? 'aggressive' : (d.fillers < 1.2 ? 'balanced' : 'sounds');
        add('fill', 'fillers', { level }, tx('{n} filler sounds per 100 words left in', { n: d.fillers.toFixed(1) }), tx('Filler words: {l}', { l: tx(level) }));
      }
      if (d.music) add('duck', 'ducking', {}, tx('Music under the voice'), tx('Ducking runs in auto edit'));
      const finds = items.map(it => ({ title: it.title, meta: it.meta, key: it.key, off: run.excluded.has(it.key), noSeek: true }));
      const used = items.filter(it => !run.excluded.has(it.key));
      return {
        items: used, finds,
        stats: [{ k: 'Length', v: U.fmtDuration(d.minutes * 60) }, { k: 'Shots', v: U.fmtNum(d.shots.length), accent: true }, { k: 'Learned', v: U.fmtNum(used.length) }],
        primary: tx('Save as a style'), canApply: used.length > 0,
        summary: U.escapeHtml(tx('Click a line to leave it out.') + (p.name ? '' : ' ' + tx('The style is named after the sequence unless you name it.')))
      };
    },
    async apply(run, plan) {
      const p = run.p, d = run.data;
      const base = PMT.styles.byId[p.base] || PMT.styles.current();
      const params = U.deepClone(base.params || {});
      const steps = new Set((base.steps || []).filter(id => id !== 'zooms'));
      for (const it of plan.items) {
        if (it.values) params[it.tool] = Object.assign(params[it.tool] || {}, it.values);
        if (['silence', 'fillers', 'zooms', 'jlcuts', 'ducking'].includes(it.tool) && it.values !== null) steps.add(it.tool);
      }
      if (plan.items.some(it => it.key === 'pad' || it.key === 'pause')) steps.add('silence');
      const order = PMT.autoedit ? PMT.autoedit.ORDER : [];
      const style = {
        id: 'own-' + Date.now().toString(36), name: (p.name || '').trim() || tx('Like {n}', { n: d.name }), icon: 'learn',
        desc: tx('Learned from "{n}"', { n: d.name }), steps: order.filter(id => steps.has(id)), params
      };
      PMT.store.set('customStyles', (PMT.store.get('customStyles') || []).concat([style]));
      PMT.store.set('style', style.id);
      PMT.emit('toast', { kind: 'good', text: tx('Style "{n}" saved and in use. Every tool now cuts like this edit.', { n: style.name }) });
    }
  });

  /* ============================================================ batch queue */
  const flowOptions = () => [{ v: '', label: tx('Auto edit with the style picked now') }].concat((PMT.autoedit ? PMT.autoedit.workflows.list() : []).map(w => ({ v: w.id, label: tx('Workflow: {n}', { n: w.name }) })));
  T.register({
    id: 'batch', name: 'Batch queue', category: 'project', icon: 'queue',
    summary: 'Run auto edit or a workflow on many sequences, one after another',
    keywords: ['batch', 'queue', 'many sequences', 'bulk', 'all sequences', 'overnight', 'process', 'run on all'],
    needs: {}, preview: false, noSequence: true, autoAnalyze: true,
    analyzeLabel: 'List sequences',
    params: [
      { id: 'flow', label: 'Run', type: 'select', def: '', options: flowOptions },
      { id: 'filter', label: 'Only names containing', type: 'text', def: '', placeholder: 'e.g. Episode' },
      { id: 'skipCopies', label: 'Leave out copies made by this panel', type: 'toggle', def: true }
    ],
    async analyze() {
      const list = await PMT.host.call('sequences');
      return { list };
    },
    plan(run) {
      const p = run.p, suffix = PMT.store.get('editing.copySuffix') || ' - PMT';
      const copyRe = new RegExp(suffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '( \\d+)?$|' + tx('vertical') + '$', 'i');
      const q = (p.filter || '').trim().toLowerCase();
      const all = run.data.list.filter(s => (!q || s.name.toLowerCase().includes(q)) && !(p.skipCopies && copyRe.test(s.name)));
      const finds = all.map(s => ({ title: s.name, key: s.id, off: run.excluded.has(s.id), noSeek: true }));
      const used = all.filter(s => !run.excluded.has(s.id));
      const wf = p.flow && PMT.autoedit ? PMT.autoedit.workflows.get(p.flow) : null;
      const steps = wf ? wf.steps : (PMT.autoedit ? PMT.autoedit.stepsFor(PMT.styles.current()) : []);
      return {
        seqs: used, wf, steps, finds,
        stats: [{ k: 'Sequences', v: used.length + ' / ' + all.length, accent: true }, { k: 'Steps each', v: U.fmtNum(steps.length) }],
        primary: tx('Run on {n} sequences', { n: used.length }), canApply: used.length > 0 && steps.length > 0,
        emptyText: 'No sequences match.', summary: U.escapeHtml(tx('Click a sequence to leave it out. Each one is edited on a copy when "work on a copy" is on.'))
      };
    },
    async apply(run, plan, task) {
      const done = [], failed = [];
      const start = S.seq();
      PMT.quietToasts = true;
      try {
        for (let i = 0; i < plan.seqs.length; i++) {
          task.token.check();
          const s = plan.seqs[i];
          const head = tx('{i} of {n}: {name}', { i: i + 1, n: plan.seqs.length, name: s.name });
          task.onStage(head);
          try {
            await PMT.host.call('openSequence', { id: s.id });
            await S.refresh();
            const stage = task.onStage;
            const sub = Object.assign({}, task, { onStage: (t) => stage(head + ' · ' + t) });
            const r = await PMT.autoedit.pipeline(null, sub, { steps: plan.steps, styleId: plan.wf ? plan.wf.style : null, label: plan.wf ? plan.wf.name : tx('Batch'), quiet: true });
            done.push({ s, r });
            if (r.report.failed.length) failed.push(s.name + ': ' + r.report.failed.map(id => tx(T.byId[id].name)).join(', '));
          } catch (e) {
            if (e.cancelled) throw e;
            failed.push(s.name + ': ' + e.message);
            PMT.log('batch item failed', s.name, e.stack || e.message);
          }
        }
      } finally { PMT.quietToasts = false; }
      if (start) { try { await PMT.host.call('openSequence', { id: start.id }); await S.refresh(); } catch (e) { /* the start sequence may be gone */ } }
      run.ready = false;
      PMT.emit('toast', { kind: failed.length ? 'warn' : 'good', sticky: failed.length > 0, force: true, text: tx('Batch finished: {n} of {m} sequences edited.', { n: done.length, m: plan.seqs.length }) + (failed.length ? ' ' + tx('Problems: {f}', { f: failed.slice(0, 3).join('; ') + (failed.length > 3 ? '…' : '') }) : '') });
    }
  });

  /* ================================================================ proxies */
  const pending = new Map();   /* nodeId -> output path, for proxies Media Encoder is still making */
  let doneCount = 0, doneTimer = 0;
  PMT.on('host:proxyDone', (d) => {
    if (!d || !d.nodeId) return;
    pending.delete(d.nodeId);
    if (d.ok === false) { PMT.emit('toast', { kind: 'warn', text: tx("A proxy was made but Premiere didn't attach it: {p}", { p: d.path || '' }) }); return; }
    doneCount++;
    clearTimeout(doneTimer);
    doneTimer = setTimeout(() => { PMT.emit('toast', { kind: 'good', text: tx('{n} proxies attached.', { n: doneCount }) + (pending.size ? ' ' + tx('{m} still in Media Encoder.', { m: pending.size }) : '') }); doneCount = 0; }, 1500);
  });
  const proxyExt = (preset) => (/prores|cineform|dnx|gopro/i.test(preset || '') ? '.mov' : '.mp4');

  T.register({
    id: 'proxies', name: 'Proxies', category: 'project', icon: 'proxy',
    summary: 'Make light proxy files in Media Encoder and attach them for smooth playback',
    keywords: ['proxy', 'proxies', 'ingest', 'media encoder', 'smooth playback', 'lag', 'slow', '4k', '8k', 'offline', 'low resolution'],
    needs: {}, preview: false, noSequence: true, autoAnalyze: true,
    analyzeLabel: 'List media',
    params: [
      { id: 'scope', label: 'Make proxies for', type: 'seg', def: 'project', reanalyze: true, options: [{ v: 'project', label: 'All media in the project' }, { v: 'selection', label: 'Selected in the Project panel' }] },
      { id: 'preset', label: 'Proxy format', type: 'select', def: '', options: (ctx) => { const l = (ctx.run && ctx.run.data && ctx.run.data.presets) || []; return l.length ? l.map(x => ({ v: x.path, label: x.name })) : [{ v: '', label: 'No proxy presets found' }]; } },
      { id: 'where', label: 'Save them', type: 'seg', def: 'next', options: [{ v: 'next', label: 'In a Proxies folder next to the media' }, { v: 'folder', label: 'In one folder' }] },
      { id: 'folder', label: 'Folder', type: 'file', folder: true, def: '', when: p => p.where === 'folder' },
      { id: 'skipHave', label: 'Skip media that has a proxy', type: 'toggle', def: true }
    ],
    async analyze(run) {
      const [media, presets] = await Promise.all([PMT.host.call('listMedia', { scope: run.p.scope }), PMT.host.call('proxyPresets')]);
      return { media, presets };
    },
    plan(run) {
      const p = run.p, d = run.data;
      const list = d.media.filter(m => m.canProxy && !(p.skipHave && m.hasProxy));
      const finds = d.media.map(m => ({ title: m.name, meta: m.hasProxy ? tx('has a proxy') : (m.canProxy ? (pending.has(m.nodeId) ? tx('in Media Encoder') : '') : tx("can't have a proxy")), key: m.nodeId, off: !list.includes(m) || run.excluded.has(m.nodeId), noSeek: true }));
      const used = list.filter(m => !run.excluded.has(m.nodeId));
      const preset = p.preset || (d.presets[0] && d.presets[0].path) || '';
      const error = !preset ? tx('No proxy presets were found in Premiere (Settings/IngestPresets/Proxy).') : (p.where === 'folder' && !p.folder ? tx('Choose the folder for the proxies.') : null);
      return {
        items: used, preset, finds, error,
        stats: [{ k: 'Media', v: U.fmtNum(d.media.length) }, { k: 'To make', v: U.fmtNum(used.length), accent: true }, { k: 'Have proxies', v: U.fmtNum(d.media.filter(m => m.hasProxy).length) }],
        primary: tx('Make {n} proxies', { n: used.length }), canApply: used.length > 0 && !error, emptyText: 'No media in the project.'
      };
    },
    secondary(run, ctx) {
      return [
        { label: 'Attach finished proxies', icon: 'link', onClick: () => attachFinished(ctx) },
        { label: 'Proxies on or off', icon: 'proxy', onClick: async () => { try { const cur = await PMT.host.call('enableProxies', {}); const r = await PMT.host.call('enableProxies', { on: !cur.on }); PMT.emit('toast', { kind: 'info', text: r.on ? tx('Playback now uses proxies.') : tx('Playback now uses the full media.') }); } catch (e) { PMT.emit('toast', { kind: 'warn', text: e.message }); } } }
      ];
    },
    async apply(run, plan, task) {
      const p = run.p, fs = PMT.node && PMT.node.fs, path = PMT.node && PMT.node.path;
      const ext = proxyExt(plan.preset);
      const items = [];
      for (const m of plan.items) {
        let out;
        if (PMT.host.demo || !path) out = 'demo://Proxies/' + m.name.replace(/\.[^.]+$/, '') + '_Proxy' + ext;
        else {
          const dir = p.where === 'folder' ? p.folder : path.join(path.dirname(m.path), 'Proxies');
          try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { throw new Error(tx("Can't make the folder {d}: {m}", { d: dir, m: e.message })); }
          out = path.join(dir, path.basename(m.path).replace(/\.[^.]+$/, '') + '_Proxy' + ext);
        }
        items.push({ nodeId: m.nodeId, out });
      }
      task.onStage(tx('Sending {n} files to Media Encoder…', { n: items.length }));
      const r = await PMT.host.call('makeProxies', { items, preset: plan.preset }, { timeout: 5 * 60 * 1000 });
      items.forEach(it => pending.set(it.nodeId, it.out));
      PMT.emit('toast', { kind: r.failed ? 'warn' : 'good', text: tx('Media Encoder is making {n} proxies. They attach themselves when each one is done; keep Premiere open.', { n: r.jobs }) + (r.failed ? ' ' + tx('{f} could not be queued.', { f: r.failed }) : '') });
      if (PMT.host.demo) setTimeout(() => items.forEach(it => PMT.emit('host:proxyDone', { nodeId: it.nodeId, path: it.out, ok: true })), 2500);
    }
  });

  async function attachFinished(ctx) {
    const fs = PMT.node && PMT.node.fs;
    let n = 0, waiting = 0;
    for (const [nodeId, out] of [...pending]) {
      const ready = PMT.host.demo || (fs && fs.existsSync(out));
      if (!ready) { waiting++; continue; }
      try { if (await PMT.host.call('attachProxy', { nodeId, path: out })) { n++; pending.delete(nodeId); } } catch (e) { PMT.log('attach proxy failed', e.message); }
    }
    PMT.emit('toast', { kind: n ? 'good' : 'info', text: (n ? tx('{n} proxies attached.', { n }) : tx('No finished proxies to attach.')) + (waiting ? ' ' + tx('{m} are still being made.', { m: waiting }) : '') });
    if (ctx && ctx.analyze) ctx.analyze(true);
  }
})(window);
