/* Settings: defaults, persistence (a JSON file in the user's data folder inside
 * Premiere; localStorage in a browser), change events, import/export. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;

  const DEFAULTS = {
    version: 1,
    appearance: {
      theme: 'dark', accent: 'orange', scale: 100, density: 'comfortable', font: 'eg',
      reduceMotion: false, strongFocus: false, colorblind: 'none', tooltips: true, toastSeconds: 4, largeTargets: false
    },
    editing: {
      workOnCopy: true, copySuffix: ' - PMT', cutMethod: 'auto', xmlThreshold: 150,
      range: 'entire', cutTracks: 'unlocked', openResult: true, snapToQuiet: true,
      markerTag: '[PMT]', confirmApply: false, keepOriginalOpen: false
    },
    engines: {
      ffmpeg: '', python: '', wavPreset: '',
      transcriber: 'python', whisperModel: 'small', whisperLang: 'auto', whisperDevice: 'auto',
      whisperCpp: '', whisperCppModel: '',
      apiBase: 'https://api.openai.com/v1', apiModel: 'whisper-1', apiKey: '',
      fillerPrompt: true
    },
    ai: { anthropicKey: '', model: 'claude-opus-5-5', effort: 'medium', fallbacks: true, notes: '' },
    shortcuts: {},
    tools: { hidden: [], favorites: [], recent: [], lastTool: 'home' },
    autoedit: { steps: {} },
    style: 'youtube',
    params: {},
    presets: [],
    automations: [],
    recentCommands: [],
    firstRun: true
  };

  const store = PMT.store = { data: U.deepClone(DEFAULTS), defaults: DEFAULTS, file: null, loaded: false };

  function filePath() {
    const dir = U.dataDir();
    return dir ? PMT.node.path.join(dir, 'settings.json') : null;
  }

  store.load = function () {
    let raw = null;
    store.file = filePath();
    try {
      if (store.file && PMT.node.fs.existsSync(store.file)) raw = PMT.node.fs.readFileSync(store.file, 'utf8');
      else if (!PMT.node) raw = root.localStorage.getItem('pmt.settings');
    } catch (e) { PMT.log('settings read failed', e.message); raw = null; }
    if (raw) {
      try { store.data = U.deepMerge(DEFAULTS, JSON.parse(raw)); }
      catch (e) {
        PMT.log('settings were damaged; starting from defaults', e.message);
        /* keep a copy of the damaged file so nothing is lost */
        try { if (store.file) PMT.node.fs.copyFileSync(store.file, store.file + '.damaged'); } catch (e2) { /* ignore */ }
        store.data = U.deepClone(DEFAULTS);
      }
    }
    store.loaded = true;
    return store.data;
  };

  const writeNow = function () {
    const text = JSON.stringify(store.data, null, 2);
    try {
      if (store.file) {
        const tmp = store.file + '.tmp';
        PMT.node.fs.writeFileSync(tmp, text, 'utf8');
        PMT.node.fs.renameSync(tmp, store.file);
      } else if (!PMT.node) root.localStorage.setItem('pmt.settings', text);
    } catch (e) { PMT.log('settings write failed', e.message); PMT.emit('settings:writeError', e); }
  };
  store.save = U.debounce(writeNow, 250);
  store.flush = () => { store.save.cancel(); writeNow(); };
  root.addEventListener('beforeunload', () => store.flush());

  store.get = (path, def) => U.get(store.data, path, def === undefined ? U.get(DEFAULTS, path) : def);
  store.set = (path, value) => {
    const prev = U.get(store.data, path);
    if (JSON.stringify(prev) === JSON.stringify(value)) return;
    U.set(store.data, path, value);
    store.save();
    PMT.emit('settings:changed', { path, value, prev });
  };
  store.reset = (section) => {
    if (section) store.data[section] = U.deepClone(DEFAULTS[section]);
    else store.data = U.deepClone(DEFAULTS);
    store.save();
    PMT.emit('settings:changed', { path: section || '*', value: null });
  };

  /* Tool parameters: style preset values overlaid with the user's own changes. */
  store.toolParams = (toolId) => U.get(store.data, 'params.' + toolId, {}) || {};
  store.setToolParam = (toolId, paramId, value) => {
    const cur = U.deepClone(store.toolParams(toolId));
    cur[paramId] = value;
    store.set('params.' + toolId, cur);
  };
  store.clearToolParams = (toolId) => {
    const all = U.deepClone(store.data.params || {});
    if (toolId) delete all[toolId]; else for (const k of Object.keys(all)) delete all[k];
    store.set('params', all);
  };

  store.exportJSON = (withKeys) => {
    const d = U.deepClone(store.data);
    if (!withKeys) { d.ai.anthropicKey = ''; d.engines.apiKey = ''; }
    d.exported = new Date().toISOString();
    d.app = 'Premier Master Tools ' + PMT.version;
    return JSON.stringify(d, null, 2);
  };
  store.importJSON = (text) => {
    const obj = JSON.parse(text);
    if (!obj || typeof obj !== 'object') throw new Error('That file has no settings in it.');
    const keepKeys = { a: store.data.ai.anthropicKey, b: store.data.engines.apiKey };
    store.data = U.deepMerge(DEFAULTS, obj);
    if (!store.data.ai.anthropicKey) store.data.ai.anthropicKey = keepKeys.a;
    if (!store.data.engines.apiKey) store.data.engines.apiKey = keepKeys.b;
    delete store.data.exported; delete store.data.app;
    store.save();
    PMT.emit('settings:changed', { path: '*', value: null });
  };

  /* Secrets may also come from the environment so they never need typing. */
  store.anthropicKey = () => store.get('ai.anthropicKey') || (PMT.node ? (process.env.ANTHROPIC_API_KEY || '') : '');
  store.transcribeKey = () => store.get('engines.apiKey') || (PMT.node ? (process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY || '') : '');
})(window);
