/* WAV reading and writing (Node). Streams large files in chunks and
 * converts to mono Float32 so memory stays small. Handles PCM 8/16/24/32,
 * float 32/64, WAVE_FORMAT_EXTENSIBLE and RF64. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const W = PMT.wav = {};

  W.readHeader = async function (path) {
    const fs = PMT.node.fs;
    const fh = await fs.promises.open(path, 'r');
    try {
      const head = Buffer.alloc(65536);
      const { bytesRead } = await fh.read(head, 0, head.length, 0);
      const riff = head.toString('ascii', 0, 4);
      if (riff !== 'RIFF' && riff !== 'RF64') throw new Error('Not a WAV file.');
      if (head.toString('ascii', 8, 12) !== 'WAVE') throw new Error('Not a WAV file.');
      let pos = 12, fmt = null, dataOffset = -1, dataSize = 0, ds64Data = 0;
      while (pos + 8 <= bytesRead) {
        const id = head.toString('ascii', pos, pos + 4);
        let size = head.readUInt32LE(pos + 4);
        if (id === 'ds64') { ds64Data = Number(head.readBigUInt64LE(pos + 16)); }
        if (id === 'fmt ') {
          const tag = head.readUInt16LE(pos + 8);
          fmt = {
            tag, channels: head.readUInt16LE(pos + 10), sampleRate: head.readUInt32LE(pos + 12),
            bits: head.readUInt16LE(pos + 22)
          };
          if (tag === 0xfffe && size >= 40) fmt.tag = head.readUInt16LE(pos + 32); /* sub-format GUID starts with the real tag */
        }
        if (id === 'data') {
          dataOffset = pos + 8;
          if ((size === 0xffffffff || size === 0) && ds64Data) size = ds64Data;
          dataSize = size;
          break;
        }
        pos += 8 + size + (size & 1);
      }
      if (!fmt) throw new Error('The WAV file has no format chunk.');
      if (dataOffset < 0) throw new Error('The WAV file has no audio data.');
      const stat = await fh.stat();
      dataSize = Math.min(dataSize || (stat.size - dataOffset), stat.size - dataOffset);
      const bytesPer = fmt.bits / 8;
      const frames = Math.floor(dataSize / (bytesPer * fmt.channels));
      return Object.assign(fmt, { dataOffset, dataSize, frames, duration: frames / fmt.sampleRate });
    } finally { await fh.close(); }
  };

  function decoder(h) {
    const ch = h.channels, bits = h.bits, isFloat = h.tag === 3;
    const bps = bits / 8, frameBytes = bps * ch;
    return function (buf, len) {
      const frames = Math.floor(len / frameBytes);
      const out = new Float32Array(frames);
      const inv = 1 / ch;
      /* Fast paths through typed-array views (the common 16-bit and float cases). */
      if (!isFloat && bits === 16 && buf.byteOffset % 2 === 0) {
        const v = new Int16Array(buf.buffer, buf.byteOffset, frames * ch);
        const k = inv / 32768;
        if (ch === 1) { for (let f = 0; f < frames; f++) out[f] = v[f] * k; }
        else for (let f = 0, p = 0; f < frames; f++) { let s = 0; for (let c = 0; c < ch; c++) s += v[p++]; out[f] = s * k; }
        return out;
      }
      if (isFloat && bits === 32 && buf.byteOffset % 4 === 0) {
        const v = new Float32Array(buf.buffer, buf.byteOffset, frames * ch);
        if (ch === 1) { out.set(v); return out; }
        for (let f = 0, p = 0; f < frames; f++) { let s = 0; for (let c = 0; c < ch; c++) s += v[p++]; out[f] = s * inv; }
        return out;
      }
      let o = 0;
      for (let f = 0; f < frames; f++) {
        let sum = 0;
        const base = f * frameBytes;
        for (let c = 0; c < ch; c++) {
          const p = base + c * bps;
          let v;
          if (isFloat) v = bits === 64 ? buf.readDoubleLE(p) : buf.readFloatLE(p);
          else if (bits === 16) v = buf.readInt16LE(p) / 32768;
          else if (bits === 24) v = buf.readIntLE(p, 3) / 8388608;
          else if (bits === 32) v = buf.readInt32LE(p) / 2147483648;
          else v = (buf[p] - 128) / 128;
          sum += v;
        }
        out[o++] = sum * inv;
      }
      return out;
    };
  }

  /* Read in chunks; onChunk(Float32Array mono, framesSoFar, totalFrames). Returns header. */
  W.stream = async function (path, onChunk, opts = {}) {
    const h = await W.readHeader(path);
    if (![8, 16, 24, 32, 64].includes(h.bits)) throw new Error('Unsupported WAV bit depth: ' + h.bits);
    const fs = PMT.node.fs;
    const fh = await fs.promises.open(path, 'r');
    const frameBytes = (h.bits / 8) * h.channels;
    const chunkFrames = Math.max(4096, Math.floor((opts.chunkBytes || 4 * 1024 * 1024) / frameBytes));
    const buf = Buffer.alloc(chunkFrames * frameBytes);
    const dec = decoder(h);
    let pos = 0, done = 0;
    try {
      while (pos < h.dataSize) {
        if (opts.token) opts.token.check();
        const want = Math.min(buf.length, h.dataSize - pos);
        const { bytesRead } = await fh.read(buf, 0, want, h.dataOffset + pos);
        if (!bytesRead) break;
        const mono = dec(buf, bytesRead - (bytesRead % frameBytes));
        done += mono.length;
        await onChunk(mono, done, h.frames);
        pos += bytesRead;
      }
    } finally { await fh.close(); }
    return h;
  };

  /* Read [from, to) seconds as mono Float32 (used to cut transcription chunks). */
  W.readRange = async function (path, fromSec, toSec, header) {
    const h = header || await W.readHeader(path);
    const frameBytes = (h.bits / 8) * h.channels;
    const f0 = Math.max(0, Math.floor(fromSec * h.sampleRate)), f1 = Math.min(h.frames, Math.ceil(toSec * h.sampleRate));
    const len = Math.max(0, (f1 - f0) * frameBytes);
    const fh = await PMT.node.fs.promises.open(path, 'r');
    try {
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, h.dataOffset + f0 * frameBytes);
      return { samples: decoder(h)(buf, len), sampleRate: h.sampleRate };
    } finally { await fh.close(); }
  };

  /* Write mono 16-bit PCM WAV. Resamples linearly when rate differs. */
  W.writeMono16 = async function (path, samples, inRate, outRate) {
    outRate = outRate || inRate;
    let data = samples;
    if (outRate !== inRate) {
      const n = Math.floor(samples.length * outRate / inRate);
      data = new Float32Array(n);
      const r = inRate / outRate;
      for (let i = 0; i < n; i++) {
        const x = i * r, i0 = Math.floor(x), t = x - i0;
        const a = samples[i0] || 0, b = samples[i0 + 1] || a;
        data[i] = a + (b - a) * t;
      }
    }
    const buf = Buffer.alloc(44 + data.length * 2);
    buf.write('RIFF', 0); buf.writeUInt32LE(36 + data.length * 2, 4); buf.write('WAVE', 8);
    buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
    buf.writeUInt32LE(outRate, 24); buf.writeUInt32LE(outRate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
    buf.write('data', 36); buf.writeUInt32LE(data.length * 2, 40);
    for (let i = 0; i < data.length; i++) {
      const v = Math.max(-1, Math.min(1, data[i]));
      buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
    }
    await PMT.node.fs.promises.writeFile(path, buf);
    return path;
  };
})(window);
