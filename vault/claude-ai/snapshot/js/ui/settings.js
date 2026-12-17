/* Settings: Appearance, Editing, Engines, AI, Shortcuts, Tools and presets, Data, About.
 * Every row is in the search index; changes apply at once and are saved. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const h = U.h;
  const ui = PMT.ui;
  const tx = (s, v) => PMT.tx(s, v);
  const st = PMT.store;

  const SECTIONS = [
    { id: 'appearance', name: 'Appearance', icon: 'palette' },
    { id: 'editing', name: 'Editing', icon: 'cut' },
    { id: 'engines', name: 'Engines', icon: 'engine' },
    { id: 'ai', name: 'AI', icon: 'ai' },
    { id: 'shortcuts', name: 'Shortcuts', icon: 'keyboard' },
    { id: 'tools', name: 'Tools and presets', icon: 'sliders' },
    { id: 'data', name: 'Data and privacy', icon: 'data' },
    { id: 'about', name: 'About', icon: 'info' }
  ];

  /* One row: name, description, control. `id` makes it findable and focusable. */
  function row(id, name, desc, ctl, { stack, when } = {}) {
    const r = h('div.setting', { class: stack ? 'stack' : '', 'data-sid': id }, h('div.s-text', h('div.s-name', tx(name)), desc ? h('div.s-desc', typeof desc === 'string' ? tx(desc) : desc) : null), h('div.s-ctl', ctl));
    if (when === false) r.hidden = true;
    return r;
  }
  const group = (title, rows) => h('section.sgroup', title ? h('h3', tx(title)) : null, rows);
  const sw = (path, label) => ui.switchEl(!!st.get(path), (v) => st.set(path, v), label);
  const seg = (path, options, label) => ui.segmented(options, st.get(path), (v) => st.set(path, v), { label });
  const sel = (path, options, label) => ui.select(options, st.get(path), (v) => st.set(path, v), { aria: label });
  const text = (path, label, opts = {}) => ui.textInput(st.get(path) || '', (v) => st.set(path, v), Object.assign({ aria: label }, opts));
  function secret(path, label, { onTest } = {}) {
    const inp = h('input.input', { type: 'password', 'aria-label': tx(label), placeholder: tx('Not set'), autocomplete: 'off', spellcheck: false });
    inp.value = st.get(path) || '';
    inp.addEventListener('change', () => st.set(path, inp.value.trim()));
    const show = ui.iconButton('eye', 'Show or hide', () => { inp.type = inp.type === 'password' ? 'text' : 'password'; show.setAttribute('aria-pressed', String(inp.type === 'text')); }, { small: true, pressed: false });
    const kids = [inp, show];
    if (onTest) kids.push(ui.button({ label: 'Test', small: true, onClick: () => onTest(inp.value.trim()) }));
    return h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', width: '100%' } }, kids);
  }
  function filePick(path, label, { types = [], folder = false } = {}) {
    return ui.fileInput(st.get(path) || '', (v) => st.set(path, v), { types, folder, aria: label });
  }
  function area(path, label, placeholder) {
    const ta = h('textarea.input', { rows: 3, 'aria-label': tx(label), placeholder: placeholder ? tx(placeholder) : null, spellcheck: true });
    ta.value = st.get(path) || '';
    ta.addEventListener('change', () => st.set(path, ta.value));
    return ta;
  }
  const fmtBytes = (b) => (U.fmtBytes ? U.fmtBytes(b) : Math.round(b / 1024) + ' KB');

  /* ------------------------------------------------------------ sections */
  const BUILD = {
    appearance() {
      const themes = [{ v: 'system', label: tx('Same as the system') }].concat(PMT.theme.LIST.map(t => ({ v: t.id, label: tx(t.name) })));
      const sw2 = h('div.swatches', { role: 'radiogroup', 'aria-label': tx('Accent colour') });
      const paint = () => sw2.querySelectorAll('.swatch').forEach(b => { const on = b.dataset.v === st.get('appearance.accent'); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
      for (const a of PMT.theme.ACCENTS) {
        const b = h('button.swatch', { type: 'button', role: 'radio', 'data-v': a.id, 'aria-label': tx(a.name), style: { background: a.hex } });
        b.dataset.tip = tx(a.name);
        b.addEventListener('click', () => { st.set('appearance.accent', a.id); paint(); });
        b.addEventListener('keydown', (e) => { const list = PMT.theme.ACCENTS; const i = list.findIndex(x => x.id === st.get('appearance.accent')); const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); const n = list[(i + d + list.length) % list.length]; st.set('appearance.accent', n.id); paint(); sw2.querySelector('[data-v="' + n.id + '"]').focus(); } });
        sw2.appendChild(b);
      }
      paint();
      return [
        group('Look', [
          row('theme', 'Theme', 'Match Premiere follows the brightness you set in Premiere.', sel('appearance.theme', themes, 'Theme')),
          row('accent', 'Accent colour', 'Used for the main button, selections and the busy line.', sw2),
          row('colorblind', 'Colour-blind friendly colours', 'Changes the colours for cuts, kept parts and messages.', seg('appearance.colorblind', [{ v: 'none', label: 'Off' }, { v: 'redgreen', label: 'Red-green' }, { v: 'blueyellow', label: 'Blue-yellow' }], 'Colour-blind friendly colours'))
        ]),
        group('Size', [
          row('scale', 'Size of everything', null, seg('appearance.scale', [90, 100, 110, 125, 150].map(v => ({ v, label: v + ' %' })), 'Size of everything')),
          row('density', 'Spacing', null, seg('appearance.density', [{ v: 'compact', label: 'Compact' }, { v: 'comfortable', label: 'Comfortable' }], 'Spacing')),
          row('font', 'Font', 'EG Tessel is built in. The reading font has wider letters.', seg('appearance.font', [{ v: 'eg', label: 'EG Tessel' }, { v: 'system', label: 'System' }, { v: 'readable', label: 'For reading' }], 'Font')),
          row('largeTargets', 'Larger buttons and controls', 'Easier to hit with a pen or touch screen.', sw('appearance.largeTargets', 'Larger buttons and controls'))
        ]),
        group('Behaviour', [
          row('reduceMotion', 'Reduce motion', 'Pages and messages appear without moving.', sw('appearance.reduceMotion', 'Reduce motion')),
          row('strongFocus', 'Strong keyboard focus', 'A thicker outline shows where the keyboard is.', sw('appearance.strongFocus', 'Strong keyboard focus')),
          row('tooltips', 'Show tooltips', null, sw('appearance.tooltips', 'Show tooltips')),
          row('toastSeconds', 'Keep messages on screen for', null, ui.slider({ label: 'Seconds', min: 2, max: 15, step: 1, unit: 's', def: 4 }, st.get('appearance.toastSeconds'), (v, fin) => { if (fin) st.set('appearance.toastSeconds', v); }))
        ])
      ];
    },
    editing() {
      const method = st.get('editing.cutMethod');
      return [
        group('Safety', [
          row('workOnCopy', 'Work on a copy', 'Cuts go into a copy of the sequence, so the original is never changed. Strongly recommended.', sw('editing.workOnCopy', 'Work on a copy')),
          row('copySuffix', 'Name of the copy', 'Added to the sequence name.', text('editing.copySuffix', 'Name of the copy')),
          row('openResult', 'Open the result', 'Show the edited copy in the Timeline when a tool is done.', sw('editing.openResult', 'Open the result')),
          row('confirmApply', 'Ask before applying', 'Every tool already shows its changes before you apply them, and Premiere can undo them.', sw('editing.confirmApply', 'Ask before applying'))
        ]),
        group('What tools work on', [
          row('range', 'Part of the sequence', 'In to Out and Work area use the marks in Premiere.', seg('editing.range', [{ v: 'entire', label: 'All' }, { v: 'inout', label: 'In to Out' }, { v: 'workarea', label: 'Work area' }], 'Part of the sequence')),
          row('cutTracks', 'Tracks to cut', 'Locked tracks are never cut.', seg('editing.cutTracks', [{ v: 'unlocked', label: 'Every unlocked track' }, { v: 'targeted', label: 'Targeted tracks' }], 'Tracks to cut')),
          row('markerTag', 'Tag on markers', 'Markers from this panel start with this, so they can be found and cleared.', text('editing.markerTag', 'Tag on markers'))
        ]),
        group('Cutting engine', [
          row('cutMethod', 'How cuts are made', h('span', tx('Automatic uses the fast rebuild for many cuts. Razor cuts in place, one by one. Rebuild writes a new timeline through Final Cut XML and imports it: much faster for hundreds of cuts.')), seg('editing.cutMethod', [{ v: 'auto', label: 'Automatic' }, { v: 'native', label: 'Razor' }, { v: 'xml', label: 'Rebuild' }], 'How cuts are made')),
          row('xmlThreshold', 'Rebuild from', 'Number of cut edges (cuts × 2 × tracks) from which Automatic rebuilds.', ui.slider({ label: 'Edges', min: 20, max: 2000, step: 10, def: 150 }, st.get('editing.xmlThreshold'), (v, fin) => { if (fin) st.set('editing.xmlThreshold', v); }), { when: method === 'auto' })
        ])
      ];
    },
    engines() {
      const eng = st.get('engines.transcriber');
      const status = h('div.checklist');
      const check = async () => {
        U.clear(status);
        status.appendChild(h('div.dim', tx('Checking…')));
        const rows = [];
        try { const s = await PMT.transcribe.status(); rows.push([s.ok, tx('Speech to text'), tx(s.text)]); } catch (e) { rows.push([false, tx('Speech to text'), e.message]); }
        if (PMT.node) { const f = await PMT.ffmpeg.locate(true); rows.push([!!f, 'FFmpeg', f ? f : tx('Not found. Install it with: winget install Gyan.FFmpeg')]); }
        else rows.push([true, 'FFmpeg', tx('Checked inside Premiere')]);
        try { const w = await PMT.host.call('findWavPreset'); rows.push([!!w, tx('WAV preset for listening'), w || tx('Not found. Choose one below.')]); } catch (e) { rows.push([false, tx('WAV preset for listening'), e.message]); }
        U.clear(status);
        for (const [ok, name, det] of rows) status.appendChild(h('div.row', h('span', { class: ok ? 'ok' : 'no' }, PMT.icon(ok ? 'good' : 'warn', 16)), h('span.two.grow', h('span.title', name), h('span.detail', { title: det }, det))));
      };
      setTimeout(check, 0);
      const models = [{ v: 'tiny', label: 'Tiny: fastest' }, { v: 'base', label: 'Base' }, { v: 'small', label: 'Small: good balance' }, { v: 'medium', label: 'Medium' }, { v: 'large-v3', label: 'Large: most accurate' }, { v: 'large-v3-turbo', label: 'Large turbo: accurate and quicker' }];
      return [
        group('Status', [status, h('div', { style: { marginTop: '6px' } }, ui.button({ label: 'Check again', icon: 'refresh', small: true, onClick: check }))]),
        group('Speech to text', [
          row('transcriber', 'Engine', 'Whisper on this computer is free and private. The online service needs a key and sends the audio there.', sel('engines.transcriber', [{ v: 'python', label: 'Whisper (Python)' }, { v: 'whispercpp', label: 'whisper.cpp' }, { v: 'api', label: 'Online (OpenAI-compatible)' }, { v: 'import', label: 'Import files only' }], 'Engine')),
          row('whisperLang', 'Language', null, sel('engines.whisperLang', PMT.LANGS.map(l => ({ v: l[0], label: l[1] })), 'Language')),
          row('whisperModel', 'Accuracy', 'Bigger is more accurate but slower. Downloaded once.', sel('engines.whisperModel', models, 'Accuracy'), { when: eng === 'python' }),
          row('whisperDevice', 'Run on', 'The graphics card is many times faster when it supports CUDA.', seg('engines.whisperDevice', [{ v: 'auto', label: 'Automatic' }, { v: 'cpu', label: 'Processor' }, { v: 'cuda', label: 'Graphics card' }], 'Run on'), { when: eng === 'python' }),
          row('python', 'Python', 'Leave empty to find it automatically. Needs: pip install faster-whisper', filePick('engines.python', 'Python', { types: ['exe', ''] }), { stack: true, when: eng === 'python' }),
          row('whisperCpp', 'whisper.cpp program', 'whisper-cli or main', filePick('engines.whisperCpp', 'whisper.cpp program', { types: ['exe', ''] }), { stack: true, when: eng === 'whispercpp' }),
          row('whisperCppModel', 'whisper.cpp model', 'A ggml model file (.bin)', filePick('engines.whisperCppModel', 'whisper.cpp model', { types: ['bin'] }), { stack: true, when: eng === 'whispercpp' }),
          row('apiBase', 'Service address', 'OpenAI, Groq or any compatible service.', text('engines.apiBase', 'Service address'), { stack: true, when: eng === 'api' }),
          row('apiModel', 'Model', null, text('engines.apiModel', 'Model'), { when: eng === 'api' }),
          row('apiKey', 'Key', 'Kept on this computer only.', secret('engines.apiKey', 'Key'), { stack: true, when: eng === 'api' }),
          row('fillerPrompt', 'Keep um and uh in the transcript', 'Whisper leaves them out unless asked. Needed for the filler word tool.', sw('engines.fillerPrompt', 'Keep um and uh in the transcript'))
        ]),
        group('Other programs', [
          row('ffmpeg', 'FFmpeg', 'For scene detection. Leave empty to find it automatically.', filePick('engines.ffmpeg', 'FFmpeg', { types: ['exe', ''] }), { stack: true }),
          row('wavPreset', 'WAV export preset', 'Premiere renders the sound with this to listen to it. Found automatically.', filePick('engines.wavPreset', 'WAV export preset', { types: ['epr'] }), { stack: true })
        ])
      ];
    },
    ai() {
      const test = async (key) => {
        if (!key) { PMT.emit('toast', { kind: 'info', text: tx('Paste a key first.') }); return; }
        if (key !== st.get('ai.anthropicKey')) st.set('ai.anthropicKey', key);
        await PMT.tasks.run(tx('Testing the key'), async (task) => {
          const r = await PMT.claude.ask({ system: 'Reply with the single word OK.', task: 'Say OK.', effort: 'low', maxTokens: 400, token: task.token, onStatus: task.onStage });
          PMT.emit('toast', { kind: 'good', text: tx('The key works ({m}).', { m: r.model }) });
        });
      };
      return [
        group('Claude', [
          row('anthropicKey', 'Anthropic API key', h('span', tx('From the Claude Console (console.anthropic.com) under API keys. Kept on this computer only. Can also come from the ANTHROPIC_API_KEY variable.')), secret('ai.anthropicKey', 'Anthropic API key', { onTest: test }), { stack: true }),
          row('model', 'Model', null, sel('ai.model', PMT.claude.MODELS.map(m => ({ v: m.id, label: m.name + ': ' + tx(m.note) })), 'Model'), { stack: true }),
          row('effort', 'Effort', 'More effort gives better edits on long or hard material and takes longer.', seg('ai.effort', [{ v: 'low', label: 'Low' }, { v: 'medium', label: 'Medium' }, { v: 'high', label: 'High' }, { v: 'xhigh', label: 'Very high' }, { v: 'max', label: 'Max' }], 'Effort')),
          row('fallbacks', 'Use another model if a request is declined', 'Lets the service answer with a fallback model instead of failing.', sw('ai.fallbacks', 'Use another model if a request is declined')),
          row('notes', 'Standing notes for Claude', 'Sent with every AI request, e.g. your channel, audience or things never to cut.', area('ai.notes', 'Standing notes for Claude', 'for example: gaming channel for teens; never cut the sponsor read'), { stack: true })
        ]),
        group(null, [ui.notice('info', 'AI tools send the transcript text (not audio or video) to Anthropic. Nothing is sent until you press a button in an AI tool.')])
      ];
    },
    shortcuts(ctx) {
      const list = h('div');
      const render = () => {
        U.clear(list);
        const own = st.get('shortcuts') || {};
        const all = PMT.app.allActions();
        const groups = [['Panel', all.filter(a => !a.tool)], ['Open a tool', all.filter(a => a.tool)]];
        for (const [title, acts] of groups) {
          const rows = acts.map(a => {
            const combo = PMT.app.keysFor(a.id);
            const btn = h('button.btn.small.keycap-rec', { type: 'button', 'aria-label': tx('Shortcut for {a}: {k}. Press to change.', { a: a.name, k: combo || tx('none') }) }, combo ? h('kbd', PMT.app.showKeys(combo)) : h('span.dimmer', tx('None')));
            btn.addEventListener('click', () => record(a, btn));
            const reset = Object.prototype.hasOwnProperty.call(own, a.id) ? ui.iconButton('undo', 'Back to the default', () => { const o = Object.assign({}, st.get('shortcuts')); delete o[a.id]; st.set('shortcuts', o); render(); }, { small: true }) : null;
            return row('key:' + a.id, a.name, null, [btn, reset]);
          });
          list.appendChild(group(title, rows));
        }
      };
      function record(a, btn) {
        PMT.app.recordingKeys = true;
        btn.classList.add('rec');
        U.clear(btn); btn.appendChild(h('span', tx('Press keys…')));
        const done = () => { PMT.app.recordingKeys = false; document.removeEventListener('keydown', onK, true); btn.removeEventListener('blur', cancel); render(); };
        const cancel = () => done();
        const onK = (e) => {
          e.preventDefault(); e.stopPropagation();
          if (e.key === 'Escape') { done(); return; }
          if (e.key === 'Backspace' || e.key === 'Delete') { st.set('shortcuts', Object.assign({}, st.get('shortcuts'), { [a.id]: '' })); done(); return; }
          const combo = PMT.app.comboOf(e);
          if (!combo || /^(Shift\+)?[A-Z0-9]$/.test(combo) && !/^F\d/.test(combo)) return; /* needs Ctrl or Alt, or a function key */
          const clash = PMT.app.allActions().find(x => x.id !== a.id && PMT.app.keysFor(x.id) === combo);
          const o = Object.assign({}, st.get('shortcuts'), { [a.id]: combo });
          if (clash) { o[clash.id] = ''; PMT.emit('toast', { kind: 'info', text: tx('{k} was used by "{a}"; that one has no shortcut now.', { k: PMT.app.showKeys(combo), a: clash.name }) }); }
          st.set('shortcuts', o);
          done();
        };
        document.addEventListener('keydown', onK, true);
        btn.addEventListener('blur', cancel);
      }
      render();
      return [
        h('p.dim', { style: { marginBottom: '12px' } }, tx('Click a shortcut and press the new keys. Backspace removes it, Esc keeps it. Shortcuts work while the panel has focus.')),
        list,
        h('div', ui.button({ label: 'Reset every shortcut', kind: 'ghost', onClick: () => { st.set('shortcuts', {}); render(); } }))
      ];
    },
    tools(ctx) {
      const T = PMT.tools;
      const hidden = () => new Set(st.get('tools.hidden') || []);
      const rows = [];
      for (const c of T.CATEGORIES) {
        const list = T.list.filter(t => t.category === c.id);
        if (!list.length) continue;
        rows.push(group(c.name, list.map(t => {
          const n = T.changedCount(t);
          const reset = n ? ui.button({ label: tx('Reset ({n})', { n }), small: true, kind: 'ghost', onClick: () => { T.resetParams(t); ctx.rerender(); } }) : null;
          return row('tool:' + t.id, t.name, t.summary, [reset, ui.switchEl(!hidden().has(t.id), (v) => { const s = hidden(); if (v) s.delete(t.id); else s.add(t.id); st.set('tools.hidden', [...s]); }, tx('Show {t}', { t: t.name }))]);
        })));
      }
      const presets = st.get('presets') || [];
      const plist = presets.length ? h('div.list', presets.map(p => h('div.row', h('span.tile', PMT.icon('presets', 16)), h('span.two.grow', h('span.title', p.name), h('span.detail', p.tool && T.byId[p.tool] ? tx('For {t}', { t: T.byId[p.tool].name }) : tx('Every tool'))),
        ui.button({ label: 'Apply', small: true, onClick: () => { T.applyPreset(p); PMT.emit('toast', { kind: 'info', text: tx('Preset "{n}" applied.', { n: p.name }) }); } }),
        ui.iconButton('trash', 'Delete preset', async () => { if (await ui.confirm(tx('Delete "{n}"?', { n: p.name }), 'The preset is removed. Tool settings stay as they are.', 'Delete', true)) { T.deletePreset(p.id); ctx.rerender(); } }, { small: true }))))
        : ui.empty('presets', 'No presets yet', 'Save one from the More menu of any tool, or save every tool at once here.');
      const saveAll = ui.button({ label: 'Save every tool as a preset…', small: true, onClick: async () => { const name = await ui.prompt('Save a preset', 'Name', tx('My settings')); if (name) { T.savePreset(name, null); ctx.rerender(); } } });
      const exp = ui.button({ label: 'Export settings…', icon: 'save', small: true, onClick: async () => {
        const withKeys = false;
        const p = await PMT.host.saveText(st.exportJSON(withKeys), 'Premier Master Tools settings.json', ['json']);
        if (p) PMT.emit('toast', { kind: 'good', text: tx('Settings saved. API keys were left out.') });
      } });
      const imp = ui.button({ label: 'Import settings…', icon: 'open', small: true, onClick: async () => {
        const files = await PMT.host.pickFiles({ types: ['json'], title: tx('Import settings') });
        if (!files.length || !PMT.node) return;
        try { st.importJSON(await U.readText(files[0])); PMT.emit('toast', { kind: 'good', text: tx('Settings imported.') }); ctx.rerender(); }
        catch (e) { PMT.emit('toast', { kind: 'bad', text: tx("That file couldn't be read: {m}", { m: e.message }) }); }
      } });
      const resetAll = ui.button({ label: 'Reset every tool to the style values', kind: 'ghost', small: true, onClick: async () => { if (await ui.confirm('Reset every tool?', 'Your own changes to tool settings are removed. Presets stay.', 'Reset')) { st.clearToolParams(); ctx.rerender(); } } });
      return [
        group('Presets', [plist, h('div.acts-row', saveAll)]),
        group('Settings file', [h('div.acts-row', exp, imp, resetAll)]),
        h('p.dim', { style: { margin: '0 0 8px' } }, tx('Show or hide tools. Hidden tools stay out of the lists and the search.')),
        rows
      ];
    },
    data(ctx) {
      const ai = PMT.analysis.cacheInfo();
      const tr = PMT.session.transcriptsInfo();
      const log = h('pre.log', PMT.logText() || tx('Nothing logged yet.'));
      const dir = U.dataDir();
      return [
        group('Stored on this computer', [
          row('cache', 'Sound analysis in memory', tx('{n} timelines, {s}. Cleared when Premiere closes.', { n: ai.entries, s: fmtBytes(ai.bytes) }), ui.button({ label: 'Clear', small: true, onClick: () => { PMT.analysis.clearCache(); PMT.tools.forget(); ctx.rerender(); } })),
          row('transcripts', 'Transcripts', tx('{n} saved, {s}. Kept so a sequence is transcribed only once.', { n: tr.count, s: fmtBytes(tr.bytes) }), ui.button({ label: 'Delete all', small: true, onClick: async () => { if (await ui.confirm('Delete every transcript?', 'Sequences are transcribed again when a tool needs words.', 'Delete', true)) { PMT.session.clearAllTranscripts(); ctx.rerender(); } } })),
          row('history', 'History', tx('{n} edits listed', { n: PMT.history.items.length }), ui.button({ label: 'Clear', small: true, onClick: () => { PMT.history.clear(); ctx.rerender(); } })),
          dir ? row('folder', 'Data folder', dir, ui.button({ label: 'Show', small: true, onClick: () => PMT.host.reveal(PMT.node.path.join(dir, 'settings.json')) }), { stack: false }) : null
        ]),
        group('Privacy', [ui.notice('info', 'Nothing leaves this computer unless you use an online service: AI tools send the transcript to Anthropic, and the online speech-to-text engine sends the audio to the service you set. No usage data is collected.')]),
        group('Log', [log, h('div.acts-row', ui.button({ label: 'Copy the log', icon: 'copy', small: true, onClick: async () => { await PMT.host.copy(PMT.logText()); PMT.emit('toast', { kind: 'good', text: tx('Copied.') }); } }))]),
        group('Start over', [row('resetAll', 'Reset every setting', 'Appearance, editing, engines, shortcuts and tool settings go back to how they were at the start. API keys are kept.', ui.button({ label: 'Reset…', kind: 'danger', small: true, onClick: async () => {
          if (!(await ui.confirm('Reset every setting?', 'Everything goes back to the start values. API keys, presets and transcripts are kept.', 'Reset', true))) return;
          const keep = { a: st.get('ai.anthropicKey'), b: st.get('engines.apiKey'), p: st.get('presets') };
          st.reset();
          st.set('ai.anthropicKey', keep.a); st.set('engines.apiKey', keep.b); st.set('presets', keep.p); st.set('firstRun', false);
          ctx.rerender();
        } }))])
      ];
    },
    about() {
      const info = PMT.host.info || {};
      const ctx = PMT.session.ctx || {};
      const diag = { panel: PMT.version, premiere: (ctx.app && ctx.app.version) || info.app || (PMT.host.demo ? 'demo' : '?'), os: info.os || navigator.platform, qe: info.qe, chromium: (navigator.userAgent.match(/Chrome\/([\d.]+)/) || [])[1], node: PMT.node ? process.versions.node : null, style: PMT.styles.current().id, theme: st.get('appearance.theme'), transcriber: st.get('engines.transcriber'), aiModel: st.get('ai.model'), aiKey: !!PMT.store.anthropicKey() };
      return [
        h('div.hero', h('div', { style: { display: 'flex', gap: '12px', alignItems: 'center' } }, PMT.logo(40), h('div', h('h2', 'Premier Master Tools'), h('p', tx('Version {v}. Fast, careful editing for Premiere Pro.', { v: PMT.version }))))),
        group('This computer', [h('pre.log', JSON.stringify(diag, null, 2)), h('div.acts-row', ui.button({ label: 'Copy details', icon: 'copy', small: true, onClick: async () => { await PMT.host.copy(JSON.stringify(diag, null, 2) + '\n\n' + PMT.logText()); PMT.emit('toast', { kind: 'good', text: tx('Copied. Paste it into a bug report.') }); } }))]),
        group('Made with', [
          h('p.dim', tx('EG Tessel typeface, under the SIL Open Font License 1.1 (fonts/OFL.txt).')),
          h('p.dim', tx('Speech to text by Whisper (OpenAI, MIT licence), faster-whisper (SYSTRAN, MIT) or whisper.cpp (MIT), when installed. FFmpeg (LGPL/GPL) when installed.')),
          h('p.dim', tx('AI editing by Claude (Anthropic), with your own API key.'))
        ])
      ];
    }
  };

  /* Search index: every row of every section. */
  const INDEX = [
    ['appearance', 'theme', 'Theme', 'dark light graphite midnight high contrast colour mode match premiere'],
    ['appearance', 'accent', 'Accent colour', 'color orange blue green highlight'],
    ['appearance', 'colorblind', 'Colour-blind friendly colours', 'color blind deuteranopia protanopia tritanopia accessibility'],
    ['appearance', 'scale', 'Size of everything', 'zoom scale bigger smaller text size ui scale'],
    ['appearance', 'density', 'Spacing', 'compact density'],
    ['appearance', 'font', 'Font', 'typeface eg tessel readable'],
    ['appearance', 'largeTargets', 'Larger buttons and controls', 'touch pen accessibility big'],
    ['appearance', 'reduceMotion', 'Reduce motion', 'animation accessibility'],
    ['appearance', 'strongFocus', 'Strong keyboard focus', 'focus outline accessibility keyboard'],
    ['appearance', 'tooltips', 'Show tooltips', 'hints hover'],
    ['appearance', 'toastSeconds', 'Keep messages on screen for', 'notifications toast'],
    ['editing', 'workOnCopy', 'Work on a copy', 'duplicate safe original backup non destructive'],
    ['editing', 'copySuffix', 'Name of the copy', 'suffix rename'],
    ['editing', 'openResult', 'Open the result', 'switch sequence'],
    ['editing', 'confirmApply', 'Ask before applying', 'confirm dialog'],
    ['editing', 'range', 'Part of the sequence', 'in out work area range'],
    ['editing', 'cutTracks', 'Tracks to cut', 'locked targeted tracks'],
    ['editing', 'markerTag', 'Tag on markers', 'markers prefix'],
    ['editing', 'cutMethod', 'How cuts are made', 'razor xml rebuild fast engine speed'],
    ['engines', 'transcriber', 'Speech-to-text engine', 'whisper transcription python api groq openai'],
    ['engines', 'whisperLang', 'Language', 'language transcription'],
    ['engines', 'whisperModel', 'Transcription accuracy', 'whisper model large small'],
    ['engines', 'whisperDevice', 'Run transcription on', 'gpu cuda cpu graphics card'],
    ['engines', 'python', 'Python', 'python path faster-whisper'],
    ['engines', 'ffmpeg', 'FFmpeg', 'ffmpeg scene detection path'],
    ['engines', 'wavPreset', 'WAV export preset', 'audio render preset'],
    ['ai', 'anthropicKey', 'Anthropic API key', 'claude key ai api token'],
    ['ai', 'model', 'Claude model', 'opus sonnet haiku fable model'],
    ['ai', 'effort', 'AI effort', 'thinking quality speed'],
    ['ai', 'notes', 'Standing notes for Claude', 'instructions prompt channel'],
    ['shortcuts', '', 'Keyboard shortcuts', 'keys hotkeys keyboard bindings'],
    ['tools', '', 'Show or hide tools', 'hide tools hidden'],
    ['tools', '', 'Presets', 'preset save load'],
    ['tools', '', 'Export or import settings', 'backup json export import transfer'],
    ['data', 'cache', 'Clear sound analysis', 'cache memory'],
    ['data', 'transcripts', 'Delete transcripts', 'transcripts storage privacy'],
    ['data', '', 'Log', 'debug log errors problems'],
    ['data', 'resetAll', 'Reset every setting', 'reset defaults start over'],
    ['about', '', 'About and diagnostics', 'version licence license help bug report']
  ];
  PMT.settingsIndex = () => INDEX.map(([section, id, title, keywords]) => ({ id: section + '.' + (id || title), section, focus: id, title: tx(title), keywords, sectionName: tx(SECTIONS.find(s => s.id === section).name) }));

  /* ---------------------------------------------------------------- page */
  PMT.settingsPage = function (sectionId, focusId, pageFrame) {
    const f = pageFrame({ title: 'Settings', sub: 'Changes apply at once and are saved', back: () => PMT.app.back() });
    f.body.style.padding = '0';
    f.body.style.overflow = 'hidden';
    f.body.style.display = 'flex';
    const nav = h('nav.snav', { 'aria-label': tx('Settings sections') });
    const body = h('div.sbody');
    const wrap = h('div.settings', nav, body);
    f.body.appendChild(wrap);
    let current = SECTIONS.find(s => s.id === sectionId) ? sectionId : 'appearance';
    const cleanups = [];
    const ctx = { rerender: () => show(current, null, true) };
    function show(id, focus, keepScroll) {
      current = id;
      const top = body.scrollTop;
      U.clear(nav);
      for (const s of SECTIONS) {
        const b = h('button.row', { type: 'button', 'aria-current': s.id === id ? 'page' : null }, h('span.tile', PMT.icon(s.icon, 16)), h('span.title', tx(s.name)));
        b.addEventListener('click', () => show(s.id));
        nav.appendChild(b);
      }
      U.clear(body);
      const sec = SECTIONS.find(s => s.id === id);
      body.appendChild(h('h2.t-title', { style: { marginBottom: '12px' } }, tx(sec.name)));
      body.append(...[].concat(BUILD[id](ctx)).flat().filter(Boolean));
      if (PMT.app.route) PMT.app.route.id = id;
      if (keepScroll) body.scrollTop = top;
      if (focus) {
        const el = body.querySelector('[data-sid="' + focus + '"]');
        if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); const c = el.querySelector('input, select, textarea, button'); if (c) c.focus(); }
      }
    }
    /* rows that depend on other settings (engine fields, cut method) */
    cleanups.push(PMT.on('settings:changed', (c) => {
      const p = String(c.path || '');
      if (p === 'engines.transcriber' || p === 'editing.cutMethod' || p === '*') show(current, null, true);
    }));
    show(current, focusId);
    return { el: f.el, destroy() { cleanups.forEach(x => x()); PMT.app.recordingKeys = false; } };
  };
})(window);
