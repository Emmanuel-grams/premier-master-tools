/* Project tools: markers (list, export as chapters or CSV, clear), project organising and
 * clip renaming, and batch export through Adobe Media Encoder plus frame grabs. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const h = U.h;
  const T = PMT.tools;
  const S = PMT.session;
  const tx = (s, v) => PMT.tx(s, v);
  const ui = PMT.ui;

  const COLORS = ['#38c75a', '#e0473d', '#a462e0', '#f29d38', '#e8d23a', '#ffffff', '#3b8be8', '#36c2d6'];
  const COLOR_NAMES = ['Green', 'Red', 'Purple', 'Orange', 'Yellow', 'White', 'Blue', 'Cyan'];

  /* ================================================================ markers */
  T.register({
    id: 'markers', name: 'Markers', category: 'project', icon: 'marker',
    summary: 'See every marker, jump to it, export chapters or a list',
    keywords: ['markers', 'chapters', 'youtube timestamps', 'csv', 'notes', 'review', 'comments', 'export markers'],
    preview: true, previewHeight: 80, primary: false,
    analyzeLabel: 'Read the markers',
    analyzeHint: 'Lists every marker in the sequence so you can filter, export or clear them.',
    params: [
      { id: 'filter', label: 'Show', type: 'seg', def: 'all', options: [{ v: 'all', label: 'All' }, { v: 'pmt', label: 'From this panel' }, { v: 'chapter', label: 'Chapters' }] }
    ],
    async analyze() { return { markers: await PMT.host.call('getMarkers') }; },
    plan(run) {
      const tag = PMT.store.get('editing.markerTag') || '[PMT]';
      let list = run.data.markers.map(m => Object.assign({}, m, { t: m.t / PMT.TICKS, end: m.end / PMT.TICKS }));
      if (run.p.filter === 'pmt') list = list.filter(m => String(m.comment || '').indexOf(tag) === 0);
      if (run.p.filter === 'chapter') list = list.filter(m => /chapter/i.test(m.type));
      return {
        list,
        marks: list.map(m => ({ t: m.t, color: COLORS[m.color] || 'var(--accent)', strong: true, label: m.name })),
        finds: list.map(m => ({ s: m.t, e: m.end > m.t ? m.end : null, title: m.name || tx('(no name)'), kind: tx(COLOR_NAMES[m.color] || ''), meta: String(m.comment || '').replace(tag, '').trim() })),
        stats: [{ k: 'Markers', v: U.fmtNum(list.length), accent: true }, { k: 'Chapters', v: list.filter(m => /chapter/i.test(m.type)).length }],
        emptyText: 'There are no markers here.'
      };
    },
    secondary(run, ctx) {
      const has = run.plan && run.plan.list && run.plan.list.length;
      return [
        { label: 'Export…', icon: 'save', disabled: !has, onClick: (e) => {
          const list = run.plan.list;
          const name = U.safeName((S.seq() || {}).name || 'markers');
          ui.menu(e.currentTarget, [
            { label: 'Copy as YouTube chapters', icon: 'copy', onClick: async () => { await PMT.host.copy(list.map((m, i) => U.fmtYouTube(i ? m.t : 0) + ' ' + (m.name || tx('Chapter {n}', { n: i + 1 }))).join('\n')); PMT.emit('toast', { kind: 'good', text: tx('Copied.') }); } },
            { label: 'Save as CSV', onClick: async () => {
              const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
              const rows = [['Start', 'End', 'Name', 'Comment', 'Type', 'Colour']].concat(list.map(m => [U.fmtTime(m.t, true), U.fmtTime(m.end, true), m.name, m.comment, m.type, COLOR_NAMES[m.color] || '']));
              const p = await PMT.host.saveText('﻿' + rows.map(r => r.map(q).join(',')).join('\r\n'), name + ' markers.csv', ['csv']);
              if (p) PMT.emit('toast', { kind: 'good', text: tx('Saved {f}.', { f: String(p).split(/[\\/]/).pop() }) });
            } },
            { label: 'Save as text', onClick: async () => { const p = await PMT.host.saveText(list.map(m => U.fmtTime(m.t) + '  ' + (m.name || '') + (m.comment ? '  ' + m.comment : '')).join('\n'), name + ' markers.txt', ['txt']); if (p) PMT.emit('toast', { kind: 'good', text: tx('Saved.') }); } }
          ]);
        } },
        { label: 'Clear…', icon: 'trash', disabled: !has, onClick: (e) => {
          const tag = PMT.store.get('editing.markerTag') || '[PMT]';
          ui.menu(e.currentTarget, [
            { label: 'Markers from this panel', onClick: async () => { const r = await PMT.host.call('clearMarkers', { prefix: tag }); PMT.emit('toast', { kind: 'info', text: tx('{n} markers removed.', { n: r.removed }) }); ctx.analyze(true); } },
            { label: 'Every marker in the sequence', danger: true, onClick: async () => { if (!(await ui.confirm('Remove every marker?', 'This removes all markers in the sequence, also ones you placed by hand. Undo in Premiere with Ctrl+Z.', 'Remove all', true))) return; const r = await PMT.host.call('clearMarkers', { all: true }); PMT.emit('toast', { kind: 'info', text: tx('{n} markers removed.', { n: r.removed }) }); ctx.analyze(true); } }
          ]);
        } }
      ];
    }
  });

  /* =============================================================== organize */
  T.register({
    id: 'organize', name: 'Organize project', category: 'project', icon: 'organize',
    summary: 'Sort loose items into bins and rename clips in order',
    keywords: ['bins', 'tidy project', 'folders', 'sort media', 'rename', 'numbering', 'clean project'],
    preview: false, primary: false,
    params: [
      { id: 'pattern', label: 'Rename clips to', type: 'text', def: 'Shot {n}', help: '{n} is the number (001, 002…), {name} the current name.' },
      { id: 'track', label: 'Clips on', type: 'tracks', kind: 'video', multi: false, def: 0 }
    ],
    plan: () => ({}),
    view(run) {
      const act = (icon, title, text, label, fn) => h('div.step', h('span.tile', { style: { display: 'flex' } }, PMT.icon(icon)), h('div.grow', h('div.sname', tx(title)), h('div.sdet', tx(text))), ui.button({ label, small: true, onClick: () => PMT.tasks.run(tx(title), fn) }));
      return h('div.steps',
        act('organize', 'Sort into bins', 'Loose items at the top of the project go into Footage, Audio, Images, Graphics and Sequences bins', 'Sort', async () => {
          const r = await PMT.host.call('organizeProject');
          const parts = Object.keys(r.counts || {}).map(k => k + ' ' + r.counts[k]).join(', ');
          PMT.emit('toast', { kind: r.moved ? 'good' : 'info', text: r.moved ? tx('{n} items sorted: {p}.', { n: r.moved, p: parts }) : tx('Everything is already in bins.') });
        }),
        act('textedit', 'Rename clips in order', tx('Clips on V{v} become "{p}"', { v: run.p.track + 1, p: run.p.pattern.replace('{n}', '001').replace('{name}', 'A-cam') }), 'Rename', async () => {
          const r = await PMT.host.call('renameClips', { track: run.p.track, kind: 'video', pattern: run.p.pattern });
          PMT.emit('toast', { kind: 'good', text: tx('{n} clips renamed. Undo in Premiere with Ctrl+Z.', { n: r.renamed }) });
        })
      );
    }
  });

  /* ================================================================= export */
  const FOURCC = { H264: ['H.264', 'mp4'], HEVC: ['HEVC (H.265)', 'mp4'], MooV: ['QuickTime', 'mov'], WAVE: ['WAV', 'wav'], 'MP3 ': ['MP3', 'mp3'], AIFF: ['AIFF', 'aif'], 'AAC ': ['AAC audio', 'm4a'], H26B: ['H.264 Blu-ray', 'm4v'], 'PNG ': ['PNG', 'png'] };
  const fourcc = (hex) => { let s = ''; for (let i = 0; i < 8; i += 2) s += String.fromCharCode(parseInt(hex.substr(i, 2), 16)); return s; };
  let presetCache = null;
  async function exportPresets() {
    if (presetCache) return presetCache;
    if (PMT.host.demo || !PMT.node) {
      presetCache = [{ group: 'H.264', items: [{ v: 'demo://h264-high.epr', label: 'Match Source - High bitrate', ext: 'mp4' }, { v: 'demo://yt.epr', label: 'High Quality 1080 HD', ext: 'mp4' }, { v: 'demo://4k.epr', label: 'High Quality 2160 4K', ext: 'mp4' }] }, { group: 'QuickTime', items: [{ v: 'demo://prores.epr', label: 'Apple ProRes 422 HQ', ext: 'mov' }] }, { group: 'WAV', items: [{ v: 'demo://wav.epr', label: 'Waveform Audio 48kHz 16-bit', ext: 'wav' }] }];
      return presetCache;
    }
    const fs = PMT.node.fs.promises, path = PMT.node.path;
    const info = PMT.host.info || {};
    const groups = [];
    const base = info.appPath ? path.join(info.appPath, 'MediaIO', 'systempresets') : null;
    if (base) {
      let dirs = [];
      try { dirs = await fs.readdir(base); } catch (e) { dirs = []; }
      for (const d of dirs) {
        const m = /^[0-9A-Fa-f]{8}_([0-9A-Fa-f]{8})$/.exec(d);
        const fmt = m && FOURCC[fourcc(m[1].toUpperCase())];
        if (!fmt) continue;
        let files = [];
        try { files = (await fs.readdir(path.join(base, d))).filter(f => /\.epr$/i.test(f)); } catch (e) { files = []; }
        if (!files.length) continue;
        let g = groups.find(x => x.group === fmt[0]);
        if (!g) groups.push(g = { group: fmt[0], items: [] });
        for (const f of files.sort()) g.items.push({ v: path.join(base, d, f), label: f.replace(/\.epr$/i, '').replace(/^\d\d - /, ''), ext: fmt[1] });
      }
    }
    /* the user's own presets from Media Encoder */
    if (info.documents) {
      const ame = path.join(info.documents, 'Adobe', 'Adobe Media Encoder');
      let vers = [];
      try { vers = (await fs.readdir(ame)).sort().reverse(); } catch (e) { vers = []; }
      for (const v of vers) {
        const dir = path.join(ame, v, 'Presets');
        let files = [];
        try { files = (await fs.readdir(dir)).filter(f => /\.epr$/i.test(f)); } catch (e) { continue; }
        if (!files.length) continue;
        const items = [];
        for (const f of files) {
          let ext = 'mp4';
          try { const x = await fs.readFile(path.join(dir, f), 'utf8'); const n = /<ExporterFileType>(\d+)<\/ExporterFileType>/.exec(x); if (n) { const k = fourcc(Number(n[1]).toString(16).padStart(8, '0').toUpperCase()); if (FOURCC[k]) ext = FOURCC[k][1]; } } catch (e) { /* keep mp4 */ }
          items.push({ v: path.join(dir, f), label: f.replace(/\.epr$/i, ''), ext });
        }
        groups.unshift({ group: tx('Your presets'), items });
        break;
      }
    }
    presetCache = groups;
    return groups;
  }
  const presetInfo = (v) => { for (const g of presetCache || []) for (const it of g.items) if (it.v === v) return it; return null; };

  T.register({
    id: 'export', name: 'Batch export', category: 'project', icon: 'export',
    summary: 'Send several sequences to Media Encoder at once, or save a frame',
    keywords: ['render', 'media encoder', 'ame', 'queue', 'deliver', 'h264', 'prores', 'thumbnail', 'still', 'export frame', 'batch'],
    preview: false, autoAnalyze: true,
    analyzeLabel: 'Choose what to export',
    analyzeHint: 'Pick sequences and a preset; Media Encoder exports them while you keep editing.',
    params: [
      { id: 'preset', label: 'Format', type: 'select', def: '', options: (ctx) => [{ v: '', label: 'Choose a preset' }].concat((ctx.run && ctx.run.data && ctx.run.data.presets) || []) },
      { id: 'folder', label: 'Save to', type: 'file', folder: true, def: '' },
      { id: 'range', label: 'Export', type: 'seg', def: 'entire', options: [{ v: 'entire', label: 'Whole sequence' }, { v: 'inout', label: 'In to Out' }, { v: 'workarea', label: 'Work area' }] },
      { id: 'suffix', label: 'Add to the file names', type: 'text', def: '', placeholder: 'for example: _v1' },
      { id: 'start', label: 'Start Media Encoder right away', type: 'toggle', def: false }
    ],
    async analyze(run) {
      const [seqs, presets] = await Promise.all([PMT.host.call('sequences'), exportPresets()]);
      const cur = S.seq();
      const pick = new Set((run.data && run.data.pick) || (cur ? [cur.id] : []));
      return { seqs, presets, pick };
    },
    plan(run) {
      const n = run.data.pick.size, p = run.p;
      const ready = n > 0 && p.preset && (p.folder || PMT.host.demo);
      return { primary: tx('Queue {n} in Media Encoder', { n }), canApply: !!ready, summary: !p.preset ? U.escapeHtml(tx('Choose a format.')) : (!p.folder && !PMT.host.demo ? U.escapeHtml(tx('Choose a folder.')) : '') };
    },
    view(run, ctx) {
      if (!run.ready) return null;
      const d = run.data;
      const list = h('div.list', { role: 'group', 'aria-label': tx('Sequences to export') });
      for (const s of d.seqs) {
        const cb = ui.checkbox(s.name, d.pick.has(s.id), (v) => { if (v) d.pick.add(s.id); else d.pick.delete(s.id); ctx.replan(); });
        list.appendChild(h('div.row', cb));
      }
      const all = ui.button({ label: 'All', small: true, kind: 'ghost', onClick: () => { d.seqs.forEach(s => d.pick.add(s.id)); ctx.rerender(); } });
      const none = ui.button({ label: 'None', small: true, kind: 'ghost', onClick: () => { d.pick.clear(); ctx.rerender(); } });
      const frame = ui.button({ label: 'Save the frame at the playhead…', icon: 'frame', small: true, onClick: () => PMT.tasks.run(tx('Saving the frame'), async () => {
        const seq = await S.requireSeq();
        const p = await PMT.host.pickSave({ name: U.safeName(seq.name) + ' frame.png', types: ['png'] });
        if (!p) return;
        await PMT.host.call('exportFrame', { path: /\.png$/i.test(p) ? p : p + '.png' });
        PMT.emit('toast', { kind: 'good', text: tx('Frame saved.'), action: PMT.node ? { label: 'Show', onClick: () => PMT.host.reveal(p) } : null });
      }) });
      return h('div', ui.section('Sequences', list, { actions: h('span', all, none) }), ui.section('Still frame', h('div', frame)));
    },
    async apply(run, plan, task) {
      const p = run.p, d = run.data;
      const info = presetInfo(p.preset) || { ext: 'mp4' };
      const path = PMT.node ? PMT.node.path : null;
      let n = 0;
      const picked = d.seqs.filter(s => d.pick.has(s.id));
      for (let i = 0; i < picked.length; i++) {
        const s = picked[i];
        task.onStage(tx('Queueing "{n}"…', { n: s.name }));
        const file = (U.safeName(s.name) + (p.suffix || '') + '.' + info.ext);
        await PMT.host.call('queueExport', { id: s.id, path: path ? path.join(p.folder, file) : file, preset: p.preset, range: p.range, start: p.start && i === picked.length - 1 });
        n++;
      }
      PMT.emit('toast', { kind: 'good', text: p.start ? tx('{n} exports started in Media Encoder.', { n }) : tx('{n} exports queued in Media Encoder. Press the green Start button there.', { n }) });
    }
  });
})(window);
