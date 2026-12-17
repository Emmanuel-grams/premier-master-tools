/* Bridge between the panel and Premiere's ExtendScript host.
 * - Calls are queued (Premiere runs scripts one at a time anyway) and time out cleanly.
 * - Every call goes through PMT.dispatch, which always answers with JSON.
 * - Outside Premiere a demo host answers, so the interface can be tried in a browser.
 */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const cep = root.__adobe_cep__ || null;

  const host = PMT.host = {
    demo: !cep,
    ready: false,
    extPath: '',
    skin: null
  };

  function evalRaw(script) {
    return new Promise((resolve) => {
      if (!cep) { resolve(''); return; }
      cep.evalScript(script, (res) => resolve(res));
    });
  }

  let chain = Promise.resolve();
  host.call = function (name, args, opts = {}) {
    if (host.demo) return PMT.demoHost.call(name, args || {});
    const payload = encodeURIComponent(JSON.stringify(args || {}));
    const script = 'PMT.dispatch(' + JSON.stringify(name) + ', decodeURIComponent("' + payload + '"))';
    const p = chain.then(() => new Promise((resolve, reject) => {
      let done = false;
      const timeout = opts.timeout || 10 * 60 * 1000;
      const timer = setTimeout(() => { if (!done) { done = true; reject(new Error('Premiere did not answer in time (' + name + ').')); } }, timeout);
      cep.evalScript(script, (res) => {
        if (done) return;
        done = true; clearTimeout(timer);
        if (res === 'EvalScript error.' || res === undefined || res === null || res === '') {
          reject(new Error('Premiere could not run "' + name + '". The panel script may not be loaded; reopen the panel.'));
          return;
        }
        let parsed;
        try { parsed = JSON.parse(res); } catch (e) { reject(new Error('Unexpected answer from Premiere: ' + String(res).slice(0, 200))); return; }
        if (parsed.ok) resolve(parsed.data);
        else {
          const err = new Error(parsed.error || 'Premiere reported an error.');
          err.hostLine = parsed.line; err.command = name;
          PMT.log('host error', name, parsed.error, 'line', parsed.line);
          reject(err);
        }
      });
    }));
    chain = p.catch(() => { /* keep the queue going */ });
    return p;
  };

  host.init = async function () {
    if (host.demo) { host.ready = true; return { demo: true }; }
    try { host.extPath = decodeURIComponent(String(cep.getSystemPath('extension')).replace(/^file:\/\//, '')); }
    catch (e) { host.extPath = ''; }
    if (/^\/[A-Za-z]:/.test(host.extPath)) host.extPath = host.extPath.slice(1);
    let ok = await evalRaw('typeof PMT === "object" && typeof PMT.dispatch === "function"');
    if (ok !== 'true') {
      const jsx = (host.extPath + '/jsx/host.jsx').replace(/\\/g, '/');
      const res = await evalRaw('$.evalFile(' + JSON.stringify(jsx) + ')');
      PMT.log('host reload', res);
      ok = await evalRaw('typeof PMT === "object" && typeof PMT.dispatch === "function"');
      if (ok !== 'true') throw new Error('The Premiere side of the panel did not load (' + res + ').');
    }
    const info = await host.call('ping');
    host.ready = true;
    host.info = info;
    try { await host.call('bindEvents'); } catch (e) { PMT.log('bind events failed', e.message); }
    ['com.eg.pmt.sequenceChanged', 'com.eg.pmt.structureChanged', 'com.eg.pmt.projectChanged'].forEach(type => {
      try { cep.addEventListener(type, () => PMT.emit('host:' + type.split('.').pop())); } catch (e) { /* ignore */ }
    });
    try { cep.addEventListener('com.eg.pmt.proxyDone', (ev) => { let d = ev && ev.data; try { if (typeof d === 'string') d = JSON.parse(d); } catch (e) { /* keep text */ } PMT.emit('host:proxyDone', d || {}); }); } catch (e) { /* ignore */ }
    try {
      const env = JSON.parse(cep.getHostEnvironment());
      host.skin = env.appSkinInfo || null;
      cep.addEventListener('com.adobe.csxs.events.ThemeColorChanged', () => {
        try { host.skin = JSON.parse(cep.getHostEnvironment()).appSkinInfo; PMT.emit('host:theme'); } catch (e) { /* ignore */ }
      });
    } catch (e) { /* ignore */ }
    return info;
  };

  /* Ask Premiere to send us these keys while the panel has focus (so shortcuts work). */
  host.registerKeys = function (combos) {
    if (!cep || !cep.registerKeyEventsInterest) return;
    const isMac = (navigator.platform || '').toLowerCase().includes('mac');
    const list = combos.map(c => ({
      keyCode: c.keyCode,
      ctrlKey: !!c.ctrl && !isMac, metaKey: !!c.ctrl && isMac, altKey: !!c.alt, shiftKey: !!c.shift
    }));
    try { cep.registerKeyEventsInterest(JSON.stringify(list)); } catch (e) { /* ignore */ }
  };

  host.openURL = function (url) {
    try { if (root.cep && root.cep.util && root.cep.util.openURLInDefaultBrowser) { root.cep.util.openURLInDefaultBrowser(url); return; } } catch (e) { /* fall through */ }
    if (PMT.node) {
      const cmd = process.platform === 'win32' ? 'cmd' : 'open';
      const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
      try { PMT.node.cp.spawn(cmd, args, { detached: true, windowsHide: true }); return; } catch (e) { /* fall through */ }
    }
    root.open(url, '_blank');
  };

  host.reveal = function (path) {
    if (!PMT.node || !path) return;
    try {
      if (process.platform === 'win32') PMT.node.cp.spawn('explorer', ['/select,', path], { detached: true });
      else PMT.node.cp.spawn('open', ['-R', path], { detached: true });
    } catch (e) { /* ignore */ }
  };

  /* File dialogs: CEP's own dialogs inside Premiere, an <input type=file> in a browser. */
  host.pickFiles = function ({ multiple = false, folder = false, title = 'Choose a file', types = [], initial = '' } = {}) {
    if (root.cep && root.cep.fs && root.cep.fs.showOpenDialogEx) {
      const r = root.cep.fs.showOpenDialogEx(multiple, folder, title, initial, types.length ? types : undefined);
      if (r && r.err === 0 && r.data && r.data.length) return Promise.resolve(r.data);
      return Promise.resolve([]);
    }
    return new Promise((resolve) => {
      const input = U.h('input', { type: 'file', style: { display: 'none' } });
      if (multiple) input.multiple = true;
      if (folder) input.setAttribute('webkitdirectory', '');
      if (types.length) input.accept = types.map(t => '.' + t).join(',');
      input.addEventListener('change', () => { resolve(Array.from(input.files || []).map(f => f.path || f.name)); input.remove(); });
      document.body.appendChild(input);
      input.click();
    });
  };
  host.pickSave = function ({ title = 'Save as', name = 'file.txt', types = [], initial = '' } = {}) {
    if (root.cep && root.cep.fs && root.cep.fs.showSaveDialogEx) {
      const r = root.cep.fs.showSaveDialogEx(title, initial, types.length ? types : undefined, name);
      return Promise.resolve(r && r.err === 0 && r.data ? r.data : null);
    }
    return Promise.resolve(null);
  };

  /* Save text either to a chosen file (Premiere) or as a browser download (demo). */
  host.saveText = async function (text, name, types) {
    if (PMT.node) {
      const p = await host.pickSave({ title: 'Save ' + name, name, types });
      if (!p) return null;
      await U.writeText(p, text);
      return p;
    }
    const a = U.h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
    return name;
  };

  host.copy = async function (text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) {
      const ta = U.h('textarea', { style: { position: 'fixed', opacity: 0 } }, text);
      document.body.appendChild(ta); ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      ta.remove();
      return ok;
    }
  };
})(window);
