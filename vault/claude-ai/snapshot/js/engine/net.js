/* HTTP for services (Node https inside Premiere, so no browser CORS limits).
 * Supports cancel, timeouts, multipart uploads and Server-Sent Events. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const N = PMT.net = {};

  N.request = function ({ url, method = 'GET', headers = {}, body = null, timeout = 120000, token = null, onChunk = null }) {
    if (!PMT.node) return N.fetchRequest({ url, method, headers, body, timeout, onChunk });
    return new Promise((resolve, reject) => {
      const u = new URL(url);
      const lib = u.protocol === 'http:' ? PMT.node.http : PMT.node.https;
      const h = Object.assign({}, headers);
      if (body && !h['content-length'] && !h['Content-Length']) h['content-length'] = Buffer.byteLength(body);
      const req = lib.request({ method, hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, headers: h }, (res) => {
        const chunks = [];
        res.on('data', (d) => { if (onChunk) onChunk(d.toString('utf8'), res.statusCode); else chunks.push(d); });
        res.on('end', () => { clearInterval(iv); resolve({ status: res.statusCode, headers: res.headers, body: onChunk ? null : Buffer.concat(chunks) }); });
        res.on('error', (e) => { clearInterval(iv); reject(e); });
      });
      req.setTimeout(timeout, () => { req.destroy(new Error('The request timed out.')); });
      req.on('error', (e) => { clearInterval(iv); reject(friendly(e)); });
      const iv = setInterval(() => { if (token && token.cancelled) { req.destroy(); const e = new Error('Stopped'); e.cancelled = true; clearInterval(iv); reject(e); } }, 200);
      if (body) req.write(body);
      req.end();
    });
  };

  function friendly(e) {
    if (e && /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH/.test(e.code || e.message)) {
      const x = new Error("Couldn't reach the service. Check the internet connection and try again.");
      x.cause = e; return x;
    }
    return e;
  }

  /* Browser fallback (demo mode). */
  N.fetchRequest = async function ({ url, method, headers, body, timeout, onChunk }) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeout || 120000);
    try {
      const res = await fetch(url, { method, headers, body, signal: ctl.signal });
      if (onChunk && res.body) {
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        for (;;) { const { value, done } = await reader.read(); if (done) break; onChunk(dec.decode(value, { stream: true }), res.status); }
        return { status: res.status, headers: {}, body: null };
      }
      const buf = await res.arrayBuffer();
      return { status: res.status, headers: {}, body: { toString: () => new TextDecoder().decode(buf) } };
    } finally { clearTimeout(t); }
  };

  N.json = async function (opts) {
    const r = await N.request(opts);
    const text = r.body ? r.body.toString('utf8') : '';
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = { raw: text }; }
    return { status: r.status, data };
  };

  /* multipart/form-data body. fields: [{name, value}] or [{name, filename, data (Buffer), type}] */
  N.multipart = function (fields) {
    const boundary = '----PMT' + Math.random().toString(16).slice(2) + Date.now().toString(16);
    const parts = [];
    for (const f of fields) {
      if (f.filename) {
        parts.push(Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="' + f.name + '"; filename="' + f.filename + '"\r\nContent-Type: ' + (f.type || 'application/octet-stream') + '\r\n\r\n'));
        parts.push(f.data);
        parts.push(Buffer.from('\r\n'));
      } else {
        parts.push(Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="' + f.name + '"\r\n\r\n' + f.value + '\r\n'));
      }
    }
    parts.push(Buffer.from('--' + boundary + '--\r\n'));
    return { body: Buffer.concat(parts), contentType: 'multipart/form-data; boundary=' + boundary };
  };

  /* Server-Sent Events: calls onEvent(eventName, dataObject) for each event. */
  N.sse = async function (opts, onEvent) {
    let buf = '', status = 0, errText = '';
    await N.request(Object.assign({}, opts, {
      onChunk: (text, st) => {
        status = st;
        if (st >= 400) { errText += text; return; }
        buf += text;
        let idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, idx); buf = buf.slice(idx + 2);
          let ev = 'message', data = '';
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) ev = line.slice(6).trim();
            else if (line.startsWith('data:')) data += line.slice(5).trim();
          }
          if (!data) continue;
          let obj = null;
          try { obj = JSON.parse(data); } catch (e) { obj = { raw: data }; }
          onEvent(ev, obj);
        }
      }
    }));
    if (status >= 400) {
      let data = null;
      try { data = JSON.parse(errText); } catch (e) { data = { raw: errText }; }
      const err = new Error((data && data.error && data.error.message) || ('HTTP ' + status));
      err.status = status; err.data = data;
      throw err;
    }
    return status;
  };
})(window);
