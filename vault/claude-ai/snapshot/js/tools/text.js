/* Text tools: transcribe (or import) the sequence, captions (caption track, animated
 * Motion Graphics template, SRT/VTT files) and chapters (Claude or offline). */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const h = U.h;
  const T = PMT.tools;
  const TR = PMT.transcript;
  const S = PMT.session;
  const tx = (s, v) => PMT.tx(s, v);
  const ui = PMT.ui;

  const LANGS = [['auto', 'Detect automatically'], ['en', 'English'], ['de', 'German'], ['fr', 'French'], ['es', 'Spanish'], ['it', 'Italian'], ['pt', 'Portuguese'], ['nl', 'Dutch'],
    ['pl', 'Polish'], ['sv', 'Swedish'], ['da', 'Danish'], ['no', 'Norwegian'], ['fi', 'Finnish'], ['tr', 'Turkish'], ['ru', 'Russian'], ['uk', 'Ukrainian'], ['ar', 'Arabic'],
    ['hi', 'Hindi'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese'], ['id', 'Indonesian'], ['vi', 'Vietnamese'], ['th', 'Thai'], ['he', 'Hebrew'], ['el', 'Greek'], ['cs', 'Czech'], ['ro', 'Romanian'], ['hu', 'Hungarian']];
  PMT.LANGS = LANGS;
  const ENGINES = [{ v: 'python', label: 'Whisper on this computer (Python)' }, { v: 'whispercpp', label: 'whisper.cpp on this computer' }, { v: 'api', label: 'Online service (OpenAI-compatible)' }, { v: 'import', label: 'Import a file only' }];
  const MODELS = [{ v: 'tiny', label: 'Tiny: fastest' }, { v: 'base', label: 'Base' }, { v: 'small', label: 'Small: good balance' }, { v: 'medium', label: 'Medium' }, { v: 'large-v3', label: 'Large: most accurate, slow' }, { v: 'large-v3-turbo', label: 'Large turbo' }];

  /* ============================================================= transcribe */
  T.register({
    id: 'transcribe', name: 'Transcript', category: 'text', icon: 'text',
    summary: 'Transcribe the sequence, import a transcript, export text',
    keywords: ['speech to text', 'whisper', 'transcription', 'srt', 'subtitles', 'import transcript', 'words', 'export text'],
    preview: false,
    params: [{ id: 'tracks', label: 'Listen to', type: 'tracks', kind: 'audio', mix: true, def: 'mix', help: 'Pick the voice tracks if music is loud.' }],
    plan(run) {
      const tr = S.getTranscript(run.seq);
      return { primary: tr ? 'Transcribe again' : 'Transcribe', canApply: PMT.store.get('engines.transcriber') !== 'import' || PMT.host.demo };
    },
    analyze() { return {}; },
    top(run, ctx) {
      const box = h('div');
      const seq = S.seq();
      const tr = seq ? S.getTranscript(seq) : null;
      const status = h('div.dim', tx('Checking the speech-to-text engine…'));
      PMT.transcribe.status().then(st => { status.textContent = st.text; status.style.color = st.ok ? 'var(--good)' : 'var(--warn)'; }).catch(() => { status.textContent = ''; });
      const eng = ui.select(ENGINES, PMT.store.get('engines.transcriber'), (v) => { PMT.store.set('engines.transcriber', v); ctx.rerender(); }, { aria: 'Speech-to-text engine' });
      const lang = ui.select(LANGS.map(l => ({ v: l[0], label: l[1] })), PMT.store.get('engines.whisperLang'), (v) => PMT.store.set('engines.whisperLang', v), { aria: 'Language' });
      const model = ui.select(MODELS, PMT.store.get('engines.whisperModel'), (v) => PMT.store.set('engines.whisperModel', v), { aria: 'Model' });
      const engRow = h('div.grid2',
        h('div.param', h('div.plabel', h('span.lbl', tx('Engine'))), eng),
        h('div.param', h('div.plabel', h('span.lbl', tx('Language'))), lang),
        PMT.store.get('engines.transcriber') === 'python' ? h('div.param', h('div.plabel', h('span.lbl', tx('Accuracy'))), model) : null);
      box.append(ui.section('Speech to text', [engRow, status], { actions: ui.button({ label: 'Engine settings', small: true, kind: 'ghost', onClick: () => PMT.app.openSettings('engines') }) }));
      if (tr) {
        const st = TR.stats(tr);
        box.appendChild(ui.stats([{ k: 'Words', v: U.fmtNum(st.words), accent: true }, { k: 'Spoken', v: U.fmtDuration(st.minutes * 60) }, { k: 'Words per minute', v: st.wpm }, { k: 'Language', v: (tr.language || '?').toUpperCase() }]));
        const v = PMT.transcriptView({ onSeek: (t) => ctx.seek(t) });
        v.setWords(tr.words);
        run._view && run._view.destroy();
        run._view = v;
        const search = h('div.searchbox', PMT.icon('search'), h('input', { type: 'search', placeholder: tx('Find in transcript'), 'aria-label': tx('Find in transcript') }));
        const inp = search.querySelector('input');
        const cnt = h('span.dim.t-caption');
        inp.addEventListener('input', U.debounce(() => { const n = v.search(inp.value); cnt.textContent = inp.value ? tx('{n} found', { n }) : ''; }, 120));
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); v.nextHit(e.shiftKey ? -1 : 1); const t = v.selection(); if (t) ctx.seek(tr.words[t[0]].s); } });
        const exp = (kind) => async () => {
          let text, name = U.safeName(seq.name);
          if (kind === 'srt') { text = TR.toSRT(TR.captions(tr.words, PMT.tools.params('captions'))); name += '.srt'; }
          else if (kind === 'vtt') { text = TR.toVTT(TR.captions(tr.words, PMT.tools.params('captions'))); name += '.vtt'; }
          else if (kind === 'txt') { text = TR.toText(tr.words); name += '.txt'; }
          else if (kind === 'ts') { text = TR.toText(tr.words, { timestamps: true }); name += ' (timestamps).txt'; }
          else { text = JSON.stringify({ language: tr.language, words: tr.words }, null, 1); name += '.json'; }
          const p = await PMT.host.saveText(text, name, [name.split('.').pop()]);
          if (p) PMT.emit('toast', { kind: 'good', text: tx('Saved {f}.', { f: p.split(/[\\/]/).pop() }), action: PMT.node ? { label: 'Show', onClick: () => PMT.host.reveal(p) } : null });
        };
        const expBtn = ui.button({ label: 'Export', icon: 'save', small: true });
        expBtn.addEventListener('click', () => ui.menu(expBtn, [
          { label: 'Subtitles (SRT)', onClick: exp('srt') }, { label: 'Web subtitles (VTT)', onClick: exp('vtt') },
          { label: 'Plain text', onClick: exp('txt') }, { label: 'Text with timestamps', onClick: exp('ts') }, { label: 'Words with times (JSON)', onClick: exp('json') },
          'sep', { label: 'Copy the text', icon: 'copy', onClick: async () => { await PMT.host.copy(TR.toText(tr.words)); PMT.emit('toast', { kind: 'good', text: tx('Copied.') }); } }
        ]));
        const del = ui.button({ label: 'Forget', small: true, kind: 'ghost', onClick: async () => { if (await ui.confirm('Forget this transcript?', 'It is deleted from the panel. Premiere is not changed.', 'Forget')) { S.clearTranscript(seq); ctx.rerender(); } } });
        box.appendChild(ui.section('Transcript', [h('div.tx-tools', search, cnt, expBtn, del), v.el], { note: tr.source === 'demo' ? 'Demo transcript' : tx('Made {d}', { d: new Date(tr.saved || Date.now()).toLocaleString() }) }));
      } else if (seq) {
        box.appendChild(ui.empty('text', 'No transcript yet', 'Transcribe the sequence, or import a transcript (SRT, VTT, or JSON from Whisper, Premiere or other apps).'));
      }
      return box;
    },
    secondary(run, ctx) {
      return [{
        label: 'Import…', icon: 'open', onClick: async () => {
          const seq = S.seq();
          if (!seq) return;
          const files = await PMT.host.pickFiles({ types: ['srt', 'vtt', 'json', 'txt'], title: tx('Import a transcript') });
          if (!files.length) return;
          try {
            const text = PMT.node ? await U.readText(files[0]) : null;
            if (!text) throw new Error(tx('Importing needs the panel to run inside Premiere.'));
            let tr = TR.clean(TR.parse(text, files[0]));
            if (!tr.words.length) throw new Error(tx('No words with times were found in that file.'));
            S.setTranscript(seq, tr);
            PMT.emit('toast', { kind: 'good', text: tx('{n} words imported.', { n: tr.words.length }) });
            ctx.rerender();
          } catch (e) { PMT.emit('toast', { kind: 'bad', text: e.message }); }
        }
      }];
    },
    async apply(run, plan, task, ctx) {
      const seq = await S.requireSeq();
      const tracks = run.p.tracks === 'mix' ? null : run.p.tracks;
      const tr = await PMT.transcribe.run(seq, { token: task.token, onStage: task.onStage, onProgress: task.onProgress, tracks });
      S.setTranscript(seq, tr);
      PMT.emit('toast', { kind: 'good', text: tx('{n} words transcribed.', { n: tr.words.length }) });
      ctx.rerender();
    },
    leave(run) { if (run._view) { run._view.destroy(); run._view = null; } }
  });

  /* =============================================================== captions */
  T.register({
    id: 'captions', name: 'Captions', category: 'text', icon: 'captions',
    summary: 'Captions from the transcript: caption track, animated or files',
    keywords: ['subtitles', 'cc', 'srt', 'vtt', 'mogrt', 'animated captions', 'word by word', 'karaoke', 'text on screen'],
    needs: { transcript: true }, preview: false, pipeline: 'post',
    analyzeLabel: 'Make the captions',
    analyzeHint: 'Captions are made from the transcript and placed as a caption track, graphics or a file.',
    params: [
      { id: 'mode', label: 'Split into', type: 'seg', def: 'phrase', options: [{ v: 'phrase', label: 'Phrases' }, { v: 'word', label: 'A few words' }, { v: 'sentence', label: 'Sentences' }] },
      { id: 'wordsPerCard', label: 'Words at a time', type: 'slider', min: 1, max: 6, step: 1, def: 2, when: p => p.mode === 'word' },
      { id: 'maxChars', label: 'Letters per line', type: 'slider', min: 10, max: 60, step: 1, def: 32 },
      { id: 'maxLines', label: 'Lines', type: 'seg', def: 2, options: [{ v: 1, label: 'One' }, { v: 2, label: 'Two' }] },
      { id: 'caseMode', label: 'Letters', type: 'seg', def: 'as', options: [{ v: 'as', label: 'As said' }, { v: 'upper', label: 'CAPITALS' }, { v: 'lower', label: 'lower' }, { v: 'title', label: 'Title Case' }] },
      { id: 'output', label: 'Make', type: 'seg', def: 'track', options: [{ v: 'track', label: 'Caption track' }, { v: 'mogrt', label: 'Animated' }, { v: 'srt', label: 'SRT file' }, { v: 'vtt', label: 'VTT file' }] },
      { id: 'mogrt', label: 'Motion Graphics template (.mogrt)', type: 'file', def: '', types: ['mogrt'], when: p => p.output === 'mogrt', help: 'Each caption becomes one copy of the template, with its text set.' },
      { id: 'mogrtParam', label: 'Text field name in the template', type: 'text', def: '', placeholder: 'Leave empty to use the first text field', when: p => p.output === 'mogrt' },
      { id: 'mogrtTrack', label: 'Video track for them', type: 'tracks', kind: 'video', multi: false, def: 1, when: p => p.output === 'mogrt' },
      { id: 'stripPunct', label: 'Remove punctuation', type: 'toggle', def: false, advanced: true },
      { id: 'censor', label: 'Hide these words (s***)', type: 'words', def: [], advanced: true },
      { id: 'linger', label: 'Stay on after speech', type: 'slider', min: 0, max: 1.5, step: 0.05, unit: 's', def: 0.15, advanced: true },
      { id: 'minDur', label: 'Shortest caption', type: 'slider', min: 0.2, max: 3, step: 0.05, unit: 's', def: 0.6, advanced: true },
      { id: 'gapBreak', label: 'New caption after a pause of', type: 'slider', min: 0.2, max: 3, step: 0.05, unit: 's', def: 0.6, advanced: true }
    ],
    analyze() { return {}; },
    plan(run) {
      const p = run.p;
      const range = S.rangeSec(run.seq);
      const words = run.tr.words.filter(w => w.e > range[0] && w.s < range[1]);
      const cards = TR.captions(words, { mode: p.mode, wordsPerCard: p.wordsPerCard, maxChars: p.maxChars, maxLines: p.maxLines, caseMode: p.caseMode, stripPunct: p.stripPunct, censor: p.censor, linger: p.linger, minDur: p.minDur, gapBreak: p.gapBreak });
      const avg = cards.length ? Math.round(cards.reduce((s, c) => s + c.text.length, 0) / cards.length) : 0;
      const verb = { track: 'Add {n} captions', mogrt: 'Place {n} animated captions', srt: 'Save SRT ({n})', vtt: 'Save VTT ({n})' }[p.output];
      return {
        cards, stats: [{ k: 'Captions', v: U.fmtNum(cards.length), accent: true }, { k: 'Letters each', v: avg }, { k: 'Words', v: U.fmtNum(words.length) }],
        primary: tx(verb, { n: cards.length }), canApply: cards.length > 0 && (p.output !== 'mogrt' || !!p.mogrt)
      };
    },
    view(run) {
      if (!run.plan || !run.plan.cards) return null;
      const list = h('div.finds');
      const upper = run.p.caseMode === 'upper';
      run.plan.cards.slice(0, 80).forEach(c => list.appendChild(h('div.find', h('div.fbody', h('div.fmeta', h('span.num', U.fmtTime(c.s, true) + '–' + U.fmtTime(c.e, true))), h('div.ftext', { style: { whiteSpace: 'pre-line', fontWeight: upper ? '600' : '' } }, c.text)))));
      if (run.plan.cards.length > 80) list.appendChild(h('div.dim', tx('{n} more.', { n: run.plan.cards.length - 80 })));
      return ui.section('Preview', list);
    },
    update(run, ctx) { U.clear(ctx.viewBox); const v = this.view(run, ctx); if (v) ctx.viewBox.appendChild(v); },
    async apply(run, plan, task) {
      const p = run.p;
      const seq = S.seq();
      if (p.output === 'srt' || p.output === 'vtt') {
        const text = p.output === 'srt' ? TR.toSRT(plan.cards) : TR.toVTT(plan.cards);
        const path = await PMT.host.saveText(text, U.safeName(seq.name) + '.' + p.output, [p.output]);
        if (path) PMT.emit('toast', { kind: 'good', text: tx('Saved {f}.', { f: String(path).split(/[\\/]/).pop() }) });
        return;
      }
      if (p.output === 'mogrt') {
        if (p.mogrtTrack >= (seq.video || []).length) throw new Error(tx('V{n} does not exist. Add a video track in Premiere or choose another.', { n: p.mogrtTrack + 1 }));
        task.onStage(tx('Placing {n} captions…', { n: plan.cards.length }));
        const items = plan.cards.map(c => ({ s: Math.round(c.s * PMT.TICKS), e: Math.round(c.e * PMT.TICKS), text: c.text }));
        let done = 0, failed = 0;
        for (let i = 0; i < items.length; i += 40) {
          task.token.check();
          const r = await PMT.host.call('placeMogrt', { mogrt: p.mogrt, items: items.slice(i, i + 40), track: p.mogrtTrack, param: p.mogrtParam });
          done += r.done; failed += r.failed;
          task.onProgress(Math.min(1, (i + 40) / items.length));
        }
        PMT.history.add({ tool: 'Captions', kind: 'captions', sourceId: seq.id, sourceName: seq.name, count: done, removedSec: 0 });
        PMT.emit('toast', { kind: failed ? 'warn' : 'good', text: tx('{n} animated captions placed on V{v}.', { n: done, v: p.mogrtTrack + 1 }) + (failed ? ' ' + tx('{f} failed.', { f: failed }) : '') });
        return;
      }
      if (!PMT.node && !PMT.host.demo) throw new Error(tx('Caption tracks need the panel to run inside Premiere.'));
      const file = PMT.host.demo ? 'demo.srt' : U.tempFile(U.safeName(seq.name) + ' captions ' + Date.now().toString(36) + '.srt');
      if (!PMT.host.demo) await U.writeText(file, TR.toSRT(plan.cards));
      task.onStage(tx('Premiere is adding the caption track…'));
      const r = await PMT.host.call('captionsFromSrt', { path: file, startTicks: 0 });
      PMT.history.add({ tool: 'Captions', kind: 'captions', sourceId: seq.id, sourceName: seq.name, count: plan.cards.length, removedSec: 0 });
      PMT.emit('toast', { kind: r.track ? 'good' : 'warn', text: r.track ? tx('{n} captions added as a caption track. Style them in the Essential Graphics panel.', { n: plan.cards.length }) : tx(r.note) });
    },
    post: async (run, task) => { const plan = T.plan(run); if (plan && plan.canApply && run.p.output !== 'srt' && run.p.output !== 'vtt') await T.byId.captions.apply(run, plan, task); }
  });

  /* =============================================================== chapters */
  T.register({
    id: 'chapters', name: 'Chapters', category: 'text', icon: 'chapters',
    summary: 'Find chapters, add chapter markers, copy them for YouTube',
    keywords: ['youtube chapters', 'timestamps', 'sections', 'topics', 'table of contents', 'segments'],
    needs: { transcript: true }, preview: true, previewHeight: 90, pipeline: 'post',
    analyzeLabel: 'Find chapters',
    analyzeHint: 'Finds where the topic changes and names each chapter. Copy them for YouTube or add markers.',
    params: [
      { id: 'engine', label: 'Find them with', type: 'seg', def: 'ai', reanalyze: true, options: [{ v: 'ai', label: 'Claude', tip: 'Reads the whole transcript and writes good titles' }, { v: 'local', label: 'On this computer', tip: 'Topic changes found offline; titles are keywords' }] },
      { id: 'minLen', label: 'Shortest chapter', type: 'slider', min: 10, max: 600, step: 5, unit: 's', def: 60, reanalyze: true },
      { id: 'maxCount', label: 'At most', type: 'slider', min: 3, max: 40, step: 1, def: 12, reanalyze: true }
    ],
    async analyze(run, task) {
      const p = run.p, words = run.tr.words;
      if (p.engine === 'ai' && PMT.claude.ready()) {
        const ai = TR.forAI(words);
        const style = PMT.styles.current();
        const res = await PMT.claude.ask({
          system: PMT.claude.SYSTEM + '\n' + (PMT.claude.STYLE_NOTES[style.id] || ''), transcript: ai.text, schema: PMT.claude.SCHEMAS.chapters, token: task.token, onStatus: task.onStage, effort: 'low',
          task: 'Split this video into chapters for YouTube. The first chapter starts at the first sentence. Each chapter is at least ' + p.minLen + ' seconds long; at most ' + p.maxCount + ' chapters. Titles: 2 to 6 words, specific, sentence case, no numbering.' + (PMT.store.get('ai.notes') ? '\nEditor notes: ' + PMT.store.get('ai.notes') : '')
        });
        const byId = new Map(ai.sentences.map(s => [s.id, s]));
        const ch = (res.data && res.data.chapters || []).map(c => ({ t: byId.has(c.at_id) ? byId.get(c.at_id).s : null, title: c.title })).filter(c => c.t != null).sort((a, b) => a.t - b.t);
        return { chapters: ch, source: 'Claude' };
      }
      if (p.engine === 'ai') PMT.emit('toast', { kind: 'info', text: tx('No Anthropic API key, so chapters were found on this computer.') });
      return { chapters: TR.chaptersHeuristic(words, { minLen: p.minLen, maxChapters: p.maxCount }), source: 'local' };
    },
    plan(run) {
      const ch = run.data.chapters.filter((c, i) => !run.excluded.has('c' + i));
      if (ch.length) ch[0] = Object.assign({}, ch[0], { t: 0 });
      const finds = run.data.chapters.map((c, i) => ({ s: c.t, title: c.title, key: 'c' + i, off: run.excluded.has('c' + i), edit: (v) => { c.title = v; } }));
      const short = ch.some((c, i) => i && c.t - ch[i - 1].t < 10);
      return {
        chapters: ch, finds, marks: ch.map(c => ({ t: c.t, label: c.title, color: 'var(--accent)', strong: true })),
        stats: [{ k: 'Chapters', v: ch.length, accent: true }, { k: 'Found by', v: run.data.source }],
        summary: ch.length < 3 ? U.escapeHtml(tx('YouTube needs at least 3 chapters.')) : (short ? U.escapeHtml(tx('YouTube needs chapters of 10 s or more.')) : ''),
        primary: tx('Add {n} chapter markers', { n: ch.length }), canApply: ch.length > 0
      };
    },
    secondary(run) {
      return [{ label: 'Copy for YouTube', icon: 'copy', disabled: !run.plan || !run.plan.chapters, onClick: async () => { const text = run.plan.chapters.map(c => U.fmtYouTube(c.t) + ' ' + c.title).join('\n'); await PMT.host.copy(text); PMT.emit('toast', { kind: 'good', text: tx('Chapters copied. Paste them into the description.') }); } }];
    },
    async apply(run, plan) {
      const plan2 = T.plan(run);
      const n = await PMT.cutter.markers(plan2.chapters.map(c => ({ t: c.t, name: c.title, type: 'chapter', color: 0 })), { group: 'chapter', replace: true });
      PMT.emit('toast', { kind: 'good', text: tx('{n} chapter markers added. Old chapter markers from this panel were replaced.', { n }) });
    },
    post: async (run, task) => { if (!run.data) run.data = await T.byId.chapters.analyze(run, task); await T.byId.chapters.apply(run, T.plan(run)); }
  });
})(window);
