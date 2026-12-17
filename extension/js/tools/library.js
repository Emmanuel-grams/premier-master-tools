/* Library: paste an image, browse folders of music, sound effects, graphics templates and
 * images (preview, then place at the playhead or at markers), and rate B-roll so only the
 * good parts get used. Everything reads files on this computer; nothing is generated. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const h = U.h;
  const T = PMT.tools;
  const S = PMT.session;
  const M = PMT.media;
  const tx = (s, v) => PMT.tx(s, v);
  const ui = PMT.ui;
  M.ratings = M.ratings || new Map();

  /* First unlocked track of a kind with nothing on it (from `from` upwards), or -1. */
  function freeTrack(kind, from = 0) {
    const seq = S.seq();
    const t = ((seq && seq[kind]) || []).find(x => x.index >= from && x.clips === 0 && !x.locked);
    return t ? t.index : -1;
  }
  function pickTrack(kind, want, from) {
    const seq = S.seq();
    const n = ((seq && seq[kind]) || []).length;
    const tr = want === 'auto' ? freeTrack(kind, from) : want;
    if (tr < 0 || tr >= n) {
      throw new Error(kind === 'video'
        ? tx('There is no empty video track. Add one in Premiere (Sequence > Add Tracks) or choose a track.')
        : tx('There is no empty audio track. Add one in Premiere (Sequence > Add Tracks) or choose a track.'));
    }
    return tr;
  }
  async function playheadSec() { await S.refresh(); const s = S.seq(); return s ? (s.player || 0) / PMT.TICKS : 0; }
  async function markerTimes(kind) {
    const list = await PMT.host.call('getMarkers');
    const tag = PMT.store.get('editing.markerTag') || '[PMT]';
    return list.filter(m => kind === 'chapters' ? (/chapter/i.test(String(m.type)) || String(m.comment || '').startsWith(tag + ' chapter')) : true)
      .map(m => ({ t: m.t / PMT.TICKS, name: m.name || '' })).sort((a, b) => a.t - b.t);
  }
  async function importOne(path, bin) {
    const r = await PMT.host.call('importFiles', { paths: [path], bin });
    if (!r.length || !r[0].nodeId) throw new Error(tx("Premiere couldn't import {f}.", { f: String(path).split(/[\\/]/).pop() }));
    return r[0];
  }

  /* --------------------------------------------------------- audio preview */
  const player = { el: null, path: null, btn: null };
  function stopPreview() {
    if (player.el) { try { player.el.pause(); } catch (e) { /* ignore */ } }
    if (player.btn) { player.btn.setAttribute('aria-pressed', 'false'); player.btn.replaceChild(PMT.icon('play', 16), player.btn.firstChild); }
    player.path = null; player.btn = null;
  }
  function togglePreview(file, btn) {
    const same = player.path === file.path;
    stopPreview();
    if (same) return;
    if (/^demo:/.test(file.path)) { PMT.emit('toast', { kind: 'info', text: tx('Previews play the real files inside Premiere.') }); return; }
    if (!player.el) { player.el = new Audio(); player.el.addEventListener('ended', stopPreview); }
    player.el.src = M.fileUrl(file.path);
    player.el.currentTime = 0;
    player.el.play().catch(e => PMT.emit('toast', { kind: 'warn', text: tx("This file can't be previewed here ({m}). It can still be placed.", { m: e.message }) }));
    player.path = file.path; player.btn = btn;
    btn.setAttribute('aria-pressed', 'true'); btn.replaceChild(PMT.icon('stop', 16), btn.firstChild);
  }

  /* ------------------------------------------------------------ browser */
  function browser(run, ctx, def) {
    if (!run.data) return null;
    if (run.data.error) return null;
    const files = run.data.files || [];
    const search = h('input.input', { type: 'search', placeholder: tx('Filter {n} files', { n: U.fmtNum(files.length) }), 'aria-label': tx('Filter the list'), spellcheck: false });
    search.value = run.filter || '';
    const listEl = h('div.lib-list', { role: 'listbox', 'aria-label': tx(def.name) });
    let rows = [];
    const select = (f, focus) => {
      run.sel = f ? f.path : null;
      for (const r of rows) { const on = r.dataset.path === run.sel; r.setAttribute('aria-selected', String(on)); r.tabIndex = on ? 0 : -1; if (on && focus) r.focus(); }
      ctx.replan();
    };
    function render() {
      U.clear(listEl);
      rows = [];
      const q = (run.filter || '').toLowerCase().trim();
      const shown = files.filter(f => !q || (f.name + ' ' + f.group + ' ' + f.ext).toLowerCase().includes(q));
      if (!shown.length) { listEl.appendChild(h('div.dim.lib-empty', tx(files.length ? 'Nothing matches the filter.' : 'No files of this kind in the folder.'))); return; }
      let group = null;
      for (const f of shown.slice(0, 600)) {
        if (f.group !== group) { group = f.group; listEl.appendChild(h('div.lib-group', { role: 'presentation' }, group || tx('In the folder itself'))); }
        const on = f.path === run.sel;
        const pre = def.audio ? ui.iconButton('play', tx('Listen to {n}', { n: f.name }), (e) => { e.stopPropagation(); togglePreview(f, pre); }, { small: true, pressed: false }) : null;
        const thumb = def.thumbs && !/^demo:/.test(f.path) ? h('img.lib-thumb', { src: M.fileUrl(f.path), alt: '', loading: 'lazy' }) : h('span.lib-ico', PMT.icon(def.icon, 16));
        const place = ui.button({ label: 'Place', small: true, onClick: (e) => { e.stopPropagation(); select(f); placeNow(); } });
        const row = h('div.lib-row', { role: 'option', 'aria-selected': String(on), tabindex: on ? 0 : -1, 'data-path': f.path, title: f.path },
          thumb, h('div.grow', h('div.lib-name', f.name), h('div.lib-meta', f.ext.toUpperCase() + (f.group ? ' · ' + f.group : ''))), pre, place);
        row.addEventListener('click', () => select(f));
        row.addEventListener('dblclick', () => { select(f); placeNow(); });
        row.addEventListener('keydown', (e) => {
          const i = rows.indexOf(row);
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) select(shown.find(x => x.path === n.dataset.path), true); }
          else if (e.key === 'Enter') { e.preventDefault(); select(f); placeNow(); }
          else if (e.key === ' ' && pre) { e.preventDefault(); togglePreview(f, pre); }
        });
        rows.push(row);
        listEl.appendChild(row);
      }
      if (shown.length > 600) listEl.appendChild(h('div.dim.lib-empty', tx('{n} more. Filter to find them.', { n: shown.length - 600 })));
      if (!rows.some(r => r.tabIndex === 0) && rows[0]) rows[0].tabIndex = 0;
    }
    function placeNow() { ctx.primary(); }
    search.addEventListener('input', () => { run.filter = search.value; render(); });
    render();
    const head = h('div.tx-tools', search, ui.iconButton('refresh', 'Scan the folder again', () => { run.rescan = true; ctx.analyze(true); }, { small: true }));
    return h('div.lib', head, listEl);
  }

  function folderNotice(def) {
    const dir = PMT.store.get('library.' + def.folderKey);
    if (dir || PMT.host.demo) return null;
    return ui.notice('info', def.noFolder, [
      ui.button({ label: 'Choose a folder', small: true, onClick: async () => { const p = await PMT.host.pickFiles({ folder: true, title: tx(def.name) }); const f = Array.isArray(p) ? p[0] : p; if (f) { PMT.store.set('library.' + def.folderKey, f); PMT.app.openTool(def.id); } } }),
      ui.button({ label: 'Library settings', small: true, kind: 'ghost', onClick: () => PMT.app.openSettings('library') })
    ]);
  }

  /* One library tool per kind of file. */
  function libraryTool(def) {
    T.register({
      id: def.id, name: def.name, category: 'library', icon: def.icon, summary: def.summary, keywords: def.keywords,
      needs: {}, preview: false, autoAnalyze: true, paramsTitle: 'Placing',
      analyzeLabel: 'Show the files', analyzeHint: def.hint,
      params: def.params,
      notice: () => folderNotice(def),
      async analyze(run, task) {
        const dir = PMT.store.get('library.' + def.folderKey);
        if (!dir && !PMT.host.demo) return { files: [], error: true };
        task.onStage(tx('Reading the folder…'));
        const force = !!run.rescan; run.rescan = false;
        return { files: await M.scan(dir || 'demo-' + def.folderKey, def.exts, { force }) };
      },
      plan(run) {
        const files = run.data.files || [];
        if (run.data.error) return { canApply: false, primary: tx('Choose a folder first') };
        const f = files.find(x => x.path === run.sel);
        const groups = new Set(files.map(x => x.group)).size;
        return {
          stats: [{ k: 'Files', v: U.fmtNum(files.length), accent: true }, { k: 'Groups', v: groups }],
          canApply: !!f, file: f, primary: f ? tx('Place "{n}"', { n: f.name.length > 26 ? f.name.slice(0, 25) + '…' : f.name }) : tx('Pick a file to place')
        };
      },
      view: (run, ctx) => browser(run, ctx, def),
      leave: () => stopPreview(),
      async apply(run, plan, task) {
        stopPreview();
        const r = await def.place(run, plan.file, task);
        const seq = S.seq();
        if (seq && r && r.done) PMT.history.add({ tool: def.name, kind: 'place', sourceId: seq.id, sourceName: seq.name, count: r.done, removedSec: 0 });
      }
    });
  }

  const WHERE = [{ v: 'playhead', label: 'At the playhead' }, { v: 'start', label: 'At the start' }, { v: 'markers', label: 'At every marker' }];
  async function wherePoints(p) {
    if (p.where === 'markers' || p.where === 'chapters') {
      const ms = await markerTimes(p.where);
      if (!ms.length) throw new Error(p.where === 'chapters' ? tx('There are no chapter markers. Make them with Text > Chapters.') : tx('There are no markers in this sequence.'));
      return ms;
    }
    if (p.where === 'start') { const seq = S.seq(); return [{ t: S.rangeSec(seq)[0], name: '' }]; }
    return [{ t: await playheadSec(), name: '' }];
  }

  async function placeAudio(run, file, task, bin) {
    const p = run.p;
    const at = await wherePoints(p);
    const track = pickTrack('audio', p.track, 0);
    task.onStage(tx('Importing {f}…', { f: file.name }));
    const item = await importOne(file.path, bin);
    const items = at.map(m => ({ nodeId: item.nodeId, t: Math.max(0, Math.round((m.t - (p.lead || 0) / 1000) * PMT.TICKS)), track, kind: 'audio' }));
    const r = await PMT.host.call('placeClips', { items });
    PMT.emit('toast', {
      kind: r.failed ? 'warn' : 'good', text: tx('"{n}" placed {k} times on A{t}.', { n: file.name, k: r.done, t: track + 1 }).replace(' 1 times', '') + (r.failed ? ' ' + tx('{f} could not be placed.', { f: r.failed }) : ''),
      action: file.music || bin === 'PMT Music' ? { label: 'Fit it to the video', onClick: () => PMT.app.openTool('fitmusic') } : null
    });
    return r;
  }

  libraryTool({
    id: 'music', name: 'Music library', icon: 'music', folderKey: 'music', audio: true,
    summary: 'Browse your music folder, listen, and place a song',
    keywords: ['music', 'songs', 'soundtrack', 'background music', 'bgm', 'library', 'tracks', 'royalty free'],
    hint: 'Lists the songs in your music folder. Listen, then place one at the playhead.',
    noFolder: 'Choose the folder where you keep music. Subfolders become groups (for example Upbeat, Calm).',
    exts: ['mp3', 'wav', 'aif', 'aiff', 'm4a', 'flac', 'ogg', 'aac'],
    params: [
      { id: 'where', label: 'Place it', type: 'seg', def: 'start', options: WHERE.slice(0, 2) },
      { id: 'track', label: 'On', type: 'tracks', kind: 'audio', multi: false, autoOption: true, autoLabel: 'First empty track', def: 'auto' }
    ],
    place: (run, file, task) => placeAudio(run, file, task, 'PMT Music')
  });

  libraryTool({
    id: 'sfxlib', name: 'Sound effects library', icon: 'sfx', folderKey: 'sfx', audio: true,
    summary: 'Browse your sound effects, listen, place at the playhead or at markers',
    keywords: ['sfx', 'sound effects', 'whoosh', 'swoosh', 'hit', 'pop', 'riser', 'impact', 'library', 'foley'],
    hint: 'Lists the sounds in your sound effects folder. Listen, then place one at the playhead or at every marker.',
    noFolder: 'Choose the folder where you keep sound effects. Subfolders become groups (Whooshes, Hits, Pops).',
    exts: ['wav', 'mp3', 'aif', 'aiff', 'm4a', 'flac', 'ogg'],
    params: [
      { id: 'where', label: 'Place it', type: 'seg', def: 'playhead', options: [WHERE[0], WHERE[2]] },
      { id: 'track', label: 'On', type: 'tracks', kind: 'audio', multi: false, autoOption: true, autoLabel: 'First empty track', def: 'auto' },
      { id: 'lead', label: 'Start before the point', type: 'slider', min: 0, max: 1000, step: 10, unit: 'ms', def: 0, advanced: true, help: 'Whooshes often sound best starting a little before the cut.' }
    ],
    place: (run, file, task) => placeAudio(run, file, task, 'PMT Sounds')
  });

  libraryTool({
    id: 'graphics', name: 'Graphics templates', icon: 'layers', folderKey: 'graphics',
    summary: 'Lower thirds, titles and subscribe buttons from your .mogrt folder',
    keywords: ['mogrt', 'motion graphics', 'lower third', 'title', 'subscribe button', 'call to action', 'template', 'essential graphics', 'overlay', 'name tag'],
    hint: 'Lists your Motion Graphics templates. Place one at the playhead, or one at every marker with the marker name as its text.',
    noFolder: 'Choose the folder where you keep Motion Graphics templates (.mogrt files).',
    exts: ['mogrt'],
    params: [
      { id: 'where', label: 'Place it', type: 'seg', def: 'playhead', options: [WHERE[0], WHERE[2], { v: 'chapters', label: 'At chapters' }] },
      { id: 'length', label: 'Length', type: 'slider', min: 1, max: 30, step: 0.5, unit: 's', def: 5 },
      { id: 'text', label: 'Its text', type: 'seg', def: 'keep', options: [{ v: 'keep', label: 'As in the template' }, { v: 'marker', label: 'Marker name' }, { v: 'own', label: 'My text' }] },
      { id: 'own', label: 'Text', type: 'text', def: '', when: p => p.text === 'own', placeholder: 'for example: Subscribe for more' },
      { id: 'param', label: 'Text field name in the template', type: 'text', def: '', advanced: true, placeholder: 'Leave empty to use the first text field' },
      { id: 'track', label: 'On', type: 'tracks', kind: 'video', multi: false, autoOption: true, autoLabel: 'First empty track above V1', def: 'auto' }
    ],
    async place(run, file, task) {
      const p = run.p;
      if (p.text === 'marker' && p.where === 'playhead') throw new Error(tx('"Marker name" needs "At every marker" or "At chapters".'));
      const at = await wherePoints(p);
      const track = pickTrack('video', p.track, 1);
      const items = at.map(m => ({ s: Math.round(m.t * PMT.TICKS), e: Math.round((m.t + p.length) * PMT.TICKS), text: p.text === 'marker' ? m.name : (p.text === 'own' ? p.own : null) }));
      task.onStage(tx('Placing {n}…', { n: file.name }));
      const r = await PMT.host.call('placeMogrt', { mogrt: file.path, items, track, param: p.param });
      PMT.emit('toast', { kind: r.failed ? 'warn' : 'good', text: tx('"{n}" placed {k} times on V{t}.', { n: file.name, k: r.done, t: track + 1 }) + (r.failed ? ' ' + tx('{f} could not be placed.', { f: r.failed }) : '') });
      return r;
    }
  });

  async function placeStill(path, p, task, name) {
    const seq = S.seq();
    const at = await wherePoints(p);
    const track = pickTrack('video', p.track, 1);
    task.onStage(tx('Importing {f}…', { f: name }));
    const item = await importOne(path, 'PMT Images');
    const scale = M.fitScale(M.imageSize(path), seq.width, seq.height, p.size);
    const dur = Math.round(p.length * PMT.TICKS);
    const items = at.map(m => ({ nodeId: item.nodeId, t: Math.round(m.t * PMT.TICKS), track, kind: 'video', videoOnly: true, dur, scale: scale || undefined }));
    const r = await PMT.host.call('placeClips', { items });
    PMT.emit('toast', { kind: r.failed ? 'warn' : 'good', text: tx('"{n}" placed on V{t} for {d}.', { n: name, t: track + 1, d: U.fmtDuration(p.length) }) + (r.failed ? ' ' + tx('{f} could not be placed.', { f: r.failed }) : '') });
    return r;
  }
  const STILL_PARAMS = (def) => [
    { id: 'where', label: 'Place it', type: 'seg', def: 'playhead', options: [WHERE[0], WHERE[2]] },
    { id: 'length', label: 'Length', type: 'slider', min: 0.5, max: 30, step: 0.5, unit: 's', def },
    { id: 'size', label: 'Size', type: 'seg', def: 'fit', options: [{ v: 'fit', label: 'Fit the frame' }, { v: 'fill', label: 'Fill the frame' }, { v: 'native', label: 'As it is' }] },
    { id: 'track', label: 'On', type: 'tracks', kind: 'video', multi: false, autoOption: true, autoLabel: 'First empty track above V1', def: 'auto' }
  ];

  libraryTool({
    id: 'images', name: 'Images', icon: 'image', folderKey: 'images', thumbs: true,
    summary: 'Logos, overlays and stills from your images folder',
    keywords: ['image', 'picture', 'logo', 'overlay', 'still', 'photo', 'png', 'watermark'],
    hint: 'Lists the pictures in your images folder. Place one at the playhead or at every marker.',
    noFolder: 'Choose the folder where you keep logos, overlays and stills.',
    exts: ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'psd', 'gif', 'bmp', 'webp'],
    params: STILL_PARAMS(4),
    place: (run, file, task) => placeStill(file.path, run.p, task, file.name)
  });

  /* ============================================================ paste image */
  let pasteHandler = null;
  T.register({
    id: 'paste', name: 'Paste image', category: 'library', icon: 'clipboard',
    summary: 'Put a screenshot or copied picture on the timeline at the playhead',
    keywords: ['paste', 'clipboard', 'screenshot', 'snip', 'image', 'picture', 'ctrl v', 'copy paste'],
    needs: {}, preview: false, params: STILL_PARAMS(4),
    primaryLabel: () => 'Paste at the playhead',
    plan: () => ({ canApply: true, primary: tx('Paste at the playhead') }),
    top(run, ctx) {
      const box = h('div.paste-zone', { tabindex: 0, role: 'button', 'aria-label': tx('Paste the picture on the clipboard') },
        PMT.icon('clipboard', 22),
        h('div', h('div.lib-name', tx('Copy a picture, then press Ctrl+V here')), h('div.dim', tx('Screenshots (Win+Shift+S), images copied in a browser, or picture files copied in Explorer.'))));
      box.addEventListener('click', () => ctx.primary());
      box.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); box.click(); } });
      if (pasteHandler) document.removeEventListener('paste', pasteHandler);
      pasteHandler = async (e) => {
        if (PMT.tasks.current) return;
        const tgt = e.target;
        if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA')) return;
        const items = [...((e.clipboardData && e.clipboardData.items) || [])];
        const img = items.find(i => i.kind === 'file' && /^image\//.test(i.type));
        e.preventDefault();
        if (img && PMT.node) {
          const blob = img.getAsFile();
          const buf = PMT.node.Buffer.from(await blob.arrayBuffer());
          const dir = PMT.node.path.join(U.dataDir() || U.tempDir(), 'pasted');
          try { PMT.node.fs.mkdirSync(dir, { recursive: true }); } catch (err) { /* reported on write */ }
          const file = PMT.node.path.join(dir, 'Pasted ' + new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19) + '.png');
          PMT.node.fs.writeFileSync(file, buf);
          run.pending = file;
        }
        ctx.primary();
      };
      document.addEventListener('paste', pasteHandler);
      return box;
    },
    leave() { if (pasteHandler) { document.removeEventListener('paste', pasteHandler); pasteHandler = null; } },
    async apply(run, plan, task) {
      let paths;
      if (run.pending) { paths = [run.pending]; run.pending = null; }
      else { task.onStage(tx('Reading the clipboard…')); paths = (await M.clipboardImage()).paths; }
      let done = 0;
      for (const p of paths) {
        const r = await placeStill(p, run.p, task, String(p).split(/[\\/]/).pop());
        done += r.done;
      }
      const seq = S.seq();
      PMT.history.add({ tool: 'Paste image', kind: 'place', sourceId: seq.id, sourceName: seq.name, count: done, removedSec: 0 });
    }
  });

  /* ========================================================= B-roll selector */
  T.register({
    id: 'brollpick', name: 'B-roll selector', category: 'library', icon: 'eye',
    summary: 'Rate B-roll for shake, blur and darkness and keep only the good parts',
    keywords: ['b roll', 'broll', 'shaky', 'blurry', 'out of focus', 'dark', 'best part', 'select', 'rate', 'quality', 'stabilise', 'selects'],
    needs: { ffmpeg: true }, preview: false,
    analyzeLabel: 'Rate the clips',
    analyzeHint: 'Looks at every clip in a bin and scores it for steadiness, focus and light, then finds the best part of each.',
    params: [
      { id: 'bin', label: 'B-roll clips', type: 'select', def: '', options: (ctx) => [{ v: '', label: 'Selected in the Project panel' }].concat(((ctx.run && ctx.run.data && ctx.run.data.bins) || []).map(b => ({ v: b.nodeId, label: b.path + ' (' + b.items + ')' }))), reanalyze: true },
      { id: 'len', label: 'Best part', type: 'slider', min: 1, max: 20, step: 0.5, unit: 's', def: 4, help: 'How long a usable part each clip needs.' },
      { id: 'min', label: 'Keep clips scoring at least', type: 'slider', min: 0, max: 100, step: 1, def: 55 },
      { id: 'action', label: 'Then', type: 'seg', def: 'inout', options: [{ v: 'inout', label: 'Mark the best part' }, { v: 'subclips', label: 'Make subclips' }, { v: 'label', label: 'Colour labels' }] },
      { id: 'fps', label: 'Frames looked at per second', type: 'slider', min: 1, max: 10, step: 1, def: 4, advanced: true, reanalyze: true }
    ],
    async analyze(run, task) {
      const p = run.p;
      let bins = [];
      try { bins = await PMT.host.call('bins'); } catch (e) { bins = []; }
      const items = (await PMT.host.call('binItems', p.bin ? { nodeId: p.bin } : { selection: true })).filter(x => !x.isSequence && x.path && (M.VIDEO.includes(String(x.path).split('.').pop().toLowerCase()) || /^demo:/.test(x.path)));
      const out = [];
      for (let i = 0; i < items.length; i++) {
        task.token.check();
        const it = items[i];
        task.onStage(tx('Looking at {n} ({i} of {k})…', { n: it.name, i: i + 1, k: items.length }));
        task.onProgress(i / items.length);
        try {
          const st = await M.pictureStats(it.path, { fps: p.fps, token: task.token });
          out.push({ item: it, stats: st });
        } catch (e) {
          if (e.cancelled) throw e;
          out.push({ item: it, error: e.message });
        }
      }
      return { bins, clips: out };
    },
    plan(run) {
      const p = run.p, clips = run.data.clips;
      if (!clips.length) return { error: tx('No video clips. Select clips in the Project panel or choose a bin, then rate again.') };
      const rated = clips.map((c, i) => {
        if (c.error) return { c, i, r: null };
        const r = M.rateStats(c.stats, { len: p.len });
        M.ratings.set(c.item.path, { score: r.score, best: r.best, problems: r.problems });
        return { c, i, r };
      });
      rated.sort((a, b) => (b.r ? b.r.score : -1) - (a.r ? a.r.score : -1));
      const good = rated.filter(x => x.r && x.r.score >= p.min && !run.excluded.has('c' + x.i));
      const finds = rated.map(x => ({
        key: 'c' + x.i, noSeek: true, s: x.r && x.r.best ? x.r.best.s : null, e: x.r && x.r.best ? x.r.best.e : null, when: x.r ? tx('best ') : '',
        title: x.c.item.name, score: x.r ? x.r.score : '–',
        meta: x.c.error ? tx("couldn't be read") : (x.r.problems.length ? x.r.problems.join(', ') : tx('steady, sharp, well lit')),
        off: !x.r || x.r.score < p.min || run.excluded.has('c' + x.i)
      }));
      const avg = rated.filter(x => x.r).reduce((s, x) => s + x.r.score, 0) / Math.max(1, rated.filter(x => x.r).length);
      const verb = { inout: 'Mark the best part of {n} clips', subclips: 'Make {n} subclips', label: 'Label {n} clips' }[p.action];
      return {
        good, finds, rated,
        stats: [{ k: 'Good', v: good.length + ' / ' + clips.length, accent: true }, { k: 'Average score', v: Math.round(avg) }],
        primary: tx(verb, { n: p.action === 'label' ? rated.length : good.length }), canApply: good.length > 0 || p.action === 'label'
      };
    },
    async apply(run, plan, task) {
      const p = run.p;
      const toTicks = (it, sec) => Math.round(it.inPoint + sec * PMT.TICKS);
      if (p.action === 'label') {
        const goodIds = plan.good.map(x => x.c.item.nodeId);
        const badIds = plan.rated.filter(x => !plan.good.includes(x)).map(x => x.c.item.nodeId);
        const a = await PMT.host.call('labelItems', { nodeIds: goodIds, color: 2 });
        const b = await PMT.host.call('labelItems', { nodeIds: badIds, color: 4 });
        PMT.emit('toast', { kind: 'good', text: tx('{a} good clips labelled green and {b} weak ones red.', { a: a.done, b: b.done }) });
        return;
      }
      let done = 0;
      for (let i = 0; i < plan.good.length; i++) {
        task.token.check();
        const x = plan.good[i], it = x.c.item, b = x.r.best;
        task.onProgress(i / plan.good.length);
        if (p.action === 'subclips') {
          await PMT.host.call('subclip', { nodeId: it.nodeId, name: it.name.replace(/\.[^.]+$/, '') + ' - best', inT: toTicks(it, b.s), outT: toTicks(it, b.e), bin: 'Best B-roll' });
        } else {
          await PMT.host.call('itemRange', { nodeId: it.nodeId, inT: toTicks(it, b.s), outT: toTicks(it, b.e) });
        }
        done++;
      }
      PMT.emit('toast', { kind: 'good', text: p.action === 'subclips' ? tx('{n} subclips made in the "Best B-roll" bin.', { n: done }) : tx('The best part of {n} clips is marked with In and Out. B-roll and Event recap use it.', { n: done }) });
    }
  });
})(window);
