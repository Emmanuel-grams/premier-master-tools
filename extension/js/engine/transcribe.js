/* Speech to text with word timings.
 * Engines: local Whisper through Python (faster-whisper or openai-whisper),
 * whisper.cpp, any OpenAI-compatible transcription API (OpenAI, Groq, local servers),
 * or a transcript file (SRT, VTT, JSON). */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const TR = PMT.transcript;
  const X = PMT.transcribe = {};

  /* --------------------------------------------------------- Python */
  X.findPython = async function () {
    if (!PMT.node) return null;
    const set = PMT.store.get('engines.python');
    const list = [];
    if (set) list.push([set, []]);
    if (process.platform === 'win32') {
      list.push(['py', ['-3']]);
      const w = await U.which('python.exe'); if (w && !/WindowsApps/i.test(w)) list.push([w, []]);
      const la = process.env.LOCALAPPDATA || '';
      for (const v of ['313', '312', '311', '310', '39']) list.push([PMT.node.path.join(la, 'Programs', 'Python', 'Python' + v, 'python.exe'), []]);
    } else {
      list.push(['/opt/homebrew/bin/python3', []], ['/usr/local/bin/python3', []], ['/usr/bin/python3', []], ['python3', []]);
    }
    const helper = X.helperPath();
    for (const [exe, pre] of list) {
      try {
        const r = await U.run(exe, [...pre, helper, '--check', '--audio', 'x', '--out', 'x'], { allowFail: true });
        const line = (r.out || '').trim().split('\n').pop();
        if (!line || line[0] !== '{') continue;
        const info = JSON.parse(line);
        return { exe, pre, engines: info.engines, version: info.python };
      } catch (e) { /* next */ }
    }
    return null;
  };
  X.helperPath = () => {
    const base = PMT.host.extPath || (PMT.node ? PMT.node.path.dirname(decodeURIComponent(location.pathname.replace(/^\/([A-Za-z]:)/, '$1'))) : '.');
    return PMT.node ? PMT.node.path.join(base, 'helpers', 'pmt_whisper.py') : 'helpers/pmt_whisper.py';
  };

  X.status = async function () {
    const eng = PMT.store.get('engines.transcriber');
    if (eng === 'api') return { ok: !!PMT.store.transcribeKey(), text: PMT.store.transcribeKey() ? 'Transcription service ready' : 'Add a transcription API key in Settings > Engines' };
    if (eng === 'whispercpp') {
      const ok = U.exists(PMT.store.get('engines.whisperCpp')) && U.exists(PMT.store.get('engines.whisperCppModel'));
      return { ok, text: ok ? 'whisper.cpp ready' : 'Choose whisper.cpp and a model in Settings > Engines' };
    }
    if (eng === 'import') return { ok: true, text: 'Transcripts are imported from files' };
    const py = await X.findPython();
    if (!py) return { ok: false, text: 'Python 3 was not found' };
    if (!py.engines.length) return { ok: false, text: 'Install faster-whisper: pip install faster-whisper', python: py };
    return { ok: true, text: py.engines[0] + ' on Python ' + py.version, python: py };
  };

  async function viaPython(wav, o) {
    const py = await X.findPython();
    if (!py) throw new Error('Python 3 was not found. Install Python, or pick another speech-to-text engine in Settings > Engines.');
    if (!py.engines.length) throw new Error('No Whisper engine is installed for Python. Run: pip install faster-whisper');
    const out = U.tempFile('pmt-words-' + Date.now().toString(36) + '.json');
    const args = [...py.pre, X.helperPath(), '--audio', wav, '--out', out,
      '--model', PMT.store.get('engines.whisperModel'), '--language', PMT.store.get('engines.whisperLang'), '--device', PMT.store.get('engines.whisperDevice')];
    if (PMT.store.get('engines.fillerPrompt')) args.push('--fillers');
    await U.run(py.exe, args, {
      token: o.token,
      onStdout: (s) => {
        for (const line of s.split('\n')) {
          const m = /^PROGRESS ([\d.]+)/.exec(line);
          if (m && o.onProgress) o.onProgress(parseFloat(m[1]));
          const st = /^STAGE (.+)/.exec(line);
          if (st && o.onStage) o.onStage(st[1].trim() + '…');
        }
      }
    });
    const tr = TR.parseJSON(await U.readText(out));
    try { PMT.node.fs.unlinkSync(out); } catch (e) { /* ignore */ }
    tr.source = 'whisper';
    return tr;
  }

  async function viaWhisperCpp(wav, o) {
    const exe = PMT.store.get('engines.whisperCpp'), model = PMT.store.get('engines.whisperCppModel');
    if (!U.exists(exe)) throw new Error('Choose the whisper.cpp program (whisper-cli) in Settings > Engines.');
    if (!U.exists(model)) throw new Error('Choose a whisper.cpp model file (ggml-*.bin) in Settings > Engines.');
    const base = U.tempFile('pmt-wcpp-' + Date.now().toString(36));
    const lang = PMT.store.get('engines.whisperLang');
    const args = ['-m', model, '-f', wav, '-oj', '-of', base, '-ml', '1', '-sow', '-pp', '-l', lang === 'auto' ? 'auto' : lang];
    if (PMT.store.get('engines.fillerPrompt')) args.push('--prompt', 'Umm, let me think like, hmm... Okay, here is what I am, like, thinking.');
    await U.run(exe, args, {
      token: o.token,
      onStderr: (s) => { const m = /progress\s*=\s*(\d+)%/.exec(s); if (m && o.onProgress) o.onProgress(+m[1] / 100); }
    });
    const tr = TR.parseJSON(await U.readText(base + '.json'));
    try { PMT.node.fs.unlinkSync(base + '.json'); } catch (e) { /* ignore */ }
    tr.source = 'whisper.cpp';
    return tr;
  }

  /* Find a quiet moment near t (seconds) to split long audio for upload. */
  async function quietNear(wav, header, t, span = 15) {
    const from = Math.max(0, t - span), to = Math.min(header.duration, t + span);
    const { samples, sampleRate } = await PMT.wav.readRange(wav, from, to, header);
    const hop = Math.round(sampleRate * 0.05);
    let best = t, bv = Infinity;
    for (let i = 0; i + hop <= samples.length; i += hop) {
      let s = 0; for (let k = i; k < i + hop; k++) s += samples[k] * samples[k];
      const v = s / hop + Math.abs((from + i / sampleRate) - t) * 1e-7;
      if (v < bv) { bv = v; best = from + (i + hop / 2) / sampleRate; }
    }
    return best;
  }

  async function viaApi(wav, o) {
    const key = PMT.store.transcribeKey();
    if (!key) throw new Error('Add an API key for the transcription service in Settings > Engines.');
    const baseUrl = String(PMT.store.get('engines.apiBase') || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const model = PMT.store.get('engines.apiModel') || 'whisper-1';
    const header = await PMT.wav.readHeader(wav);
    const chunk = 600; /* 10 minutes of 16 kHz mono is about 19 MB, under common 25 MB limits */
    const cuts = [0];
    for (let t = chunk; t < header.duration - 30; t += chunk) cuts.push(await quietNear(wav, header, t));
    cuts.push(header.duration);
    const all = [];
    let language = null;
    for (let i = 0; i < cuts.length - 1; i++) {
      if (o.token) o.token.check();
      if (o.onStage) o.onStage('Uploading part ' + (i + 1) + ' of ' + (cuts.length - 1) + '…');
      const { samples, sampleRate } = await PMT.wav.readRange(wav, cuts[i], cuts[i + 1], header);
      const part = U.tempFile('pmt-part-' + i + '-' + Date.now().toString(36) + '.wav');
      await PMT.wav.writeMono16(part, samples, sampleRate, 16000);
      const data = PMT.node.fs.readFileSync(part);
      try { PMT.node.fs.unlinkSync(part); } catch (e) { /* ignore */ }
      const fields = [
        { name: 'file', filename: 'audio.wav', data, type: 'audio/wav' },
        { name: 'model', value: model },
        { name: 'response_format', value: 'verbose_json' },
        { name: 'timestamp_granularities[]', value: 'word' },
        { name: 'timestamp_granularities[]', value: 'segment' },
        { name: 'temperature', value: '0' }
      ];
      const lang = PMT.store.get('engines.whisperLang');
      if (lang && lang !== 'auto') fields.push({ name: 'language', value: lang });
      if (PMT.store.get('engines.fillerPrompt')) fields.push({ name: 'prompt', value: 'Umm, let me think like, hmm... Okay, here is what I am, like, thinking.' });
      const mp = PMT.net.multipart(fields);
      const res = await PMT.net.json({
        url: baseUrl + '/audio/transcriptions', method: 'POST', token: o.token, timeout: 15 * 60 * 1000,
        headers: { authorization: 'Bearer ' + key, 'content-type': mp.contentType }, body: mp.body
      });
      if (res.status === 401) throw new Error('The transcription service did not accept the API key. Check it in Settings > Engines.');
      if (res.status === 413) throw new Error('The transcription service said the audio part is too large.');
      if (res.status >= 400) throw new Error('The transcription service answered: ' + ((res.data && res.data.error && res.data.error.message) || res.status));
      const tr = TR.parseJSON(res.data);
      language = language || tr.language || res.data.language || null;
      for (const w of tr.words) all.push(Object.assign(w, { s: w.s + cuts[i], e: w.e + cuts[i] }));
      if (o.onProgress) o.onProgress((i + 1) / (cuts.length - 1));
    }
    return { words: all, language, source: 'api:' + model };
  }

  /* Demo transcript so the transcript tools can be tried in a browser. */
  X.demoTranscript = function (dur) {
    const lines = [
      'So today I want to show you how I edit a whole video in about ten minutes.', 'Um, so the first thing, the first thing you want to do is get organized.',
      'Uh, you know, I mean, most people skip this step.', 'Most people skip this step and they regret it later.', 'Let me show you my folder structure.',
      'This is where everything lives, footage, audio, graphics, all of it.', 'Okay so, uh, now we bring it into Premiere.', 'Now we bring everything into Premiere.',
      'And this is honestly where the magic happens.', 'The silence remover cuts out all the dead air automatically.', 'It is insane how much time this saves.',
      'Like, literally hours every single week.', 'I usually start with a coffee and open the laptop.', 'Then the team meeting, and after that I film around the city.', 'Then we add captions, zooms, and some music.', 'Hmm, let me think, what else.', 'Oh right, the chapters.',
      'Chapters help people find the part they care about.', 'And that is basically it.', 'If this helped, you know what to do.'
    ];
    const words = [];
    let t = 1.2;
    let li = 0;
    while (t < dur - 3) {
      const toks = lines[li % lines.length].split(' ');
      for (const tok of toks) {
        const d = 0.18 + tok.length * 0.035;
        words.push({ w: tok, s: t, e: t + d, p: 0.95 });
        t += d + 0.06;
      }
      t += 0.4 + ((li * 7) % 5) * 0.35;
      li++;
    }
    return { words, language: 'en', source: 'demo' };
  };

  /* Transcribe the sequence. Returns a cleaned transcript on the sequence timeline. */
  X.run = async function (ctxSeq, o = {}) {
    const eng = PMT.store.get('engines.transcriber');
    if (PMT.host.demo) {
      if (o.onStage) o.onStage('Transcribing (demo)…');
      for (let i = 1; i <= 10; i++) { await U.sleep(80); if (o.onProgress) o.onProgress(i / 10); if (o.token) o.token.check(); }
      return TR.clean(X.demoTranscript(ctxSeq.end / PMT.TICKS));
    }
    if (eng === 'import') throw new Error('Speech to text is set to "Import a file". Use Import transcript instead.');
    if (o.onStage) o.onStage('Premiere is rendering the audio…');
    const r = await PMT.analysis.renderWav(ctxSeq, { range: o.range || 'entire', tracks: o.tracks || null });
    try {
      if (o.onStage) o.onStage('Listening…');
      let tr;
      if (eng === 'api') tr = await viaApi(r.path, o);
      else if (eng === 'whispercpp') tr = await viaWhisperCpp(r.path, o);
      else tr = await viaPython(r.path, o);
      tr = TR.clean(TR.offset(tr, r.offset));
      if (!tr.words.length) throw new Error('No speech was found in the audio.');
      return tr;
    } finally {
      try { PMT.node.fs.unlinkSync(r.path); } catch (e) { /* ignore */ }
    }
  };
})(window);
