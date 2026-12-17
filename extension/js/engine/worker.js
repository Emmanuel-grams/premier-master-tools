/* Analysis worker: feature extraction and heavy DSP off the interface thread. */
/* eslint-env worker */
importScripts('dsp.js');
const D = self.PMTDSP;
const jobs = new Map();

function transferables(obj) {
  const list = [];
  for (const k of Object.keys(obj)) if (obj[k] && obj[k].buffer instanceof ArrayBuffer) list.push(obj[k].buffer);
  return list;
}

self.onmessage = (ev) => {
  const m = ev.data;
  try {
    if (m.cmd === 'begin') {
      jobs.set(m.id, D.createExtractor(m.sampleRate, { spectral: m.spectral, expectedSeconds: m.expectedSeconds }));
      self.postMessage({ id: m.id, ok: true });
    } else if (m.cmd === 'push') {
      const ex = jobs.get(m.id);
      if (ex) ex.push(m.samples);
      self.postMessage({ id: m.id, ok: true, ack: m.seq });
    } else if (m.cmd === 'finish') {
      const ex = jobs.get(m.id);
      jobs.delete(m.id);
      const feat = ex ? ex.finish() : null;
      self.postMessage({ id: m.id, ok: true, result: feat }, feat ? transferables(feat) : []);
    } else if (m.cmd === 'call') {
      const fn = D[m.fn];
      if (typeof fn !== 'function') throw new Error('No DSP function ' + m.fn);
      const result = fn.apply(null, m.args || []);
      self.postMessage({ id: m.id, ok: true, result });
    }
  } catch (e) {
    self.postMessage({ id: m.id, ok: false, error: e && e.message ? e.message : String(e) });
  }
};
