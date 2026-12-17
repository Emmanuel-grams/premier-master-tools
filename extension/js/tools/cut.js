/* Cut tools: silences, filler words, retakes and stutters, text-based editing,
 * scene detection, beat sync, podcast multicam and timeline clean-up. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const h = U.h;
  const T = PMT.tools;
  const R = PMT.ranges;
  const TR = PMT.transcript;
  const S = PMT.session;
  const tx = (s, v) => PMT.tx(s, v);
  const ui = PMT.ui;

  /* Transcript view shared by the word-based tools. */
  function wordView(run, ctx, { cutSet, marks, onDelete, tall } = {}) {
    const box = h('div.section');
    if (!run.tr || !run.tr.words || !run.tr.words.length) return null;
    const v = PMT.transcriptView({ onSeek: (t) => ctx.seek(t), onDelete, tall });
    run._view && run._view.destroy && run._view.destroy();
    run._view = v;
    v.setWords(run.tr.words);
    if (cutSet) v.setCut(cutSet);
    if (marks) v.setMarks(marks);
    box.append(h('div.sec-title', h('span', tx('Transcript')), h('span.grow'), h('span.dimmer.t-caption', tx('Click a word to jump there'))), v.el);
    return box;
  }

  /* ================================================================ silence */
  T.register({
    id: 'silence', name: 'Silence remover', category: 'cut', icon: 'silence',
    summary: 'Cut pauses and dead air, keep natural breathing room',
    keywords: ['dead air', 'pause', 'gap', 'jump cut', 'quiet', 'auto cut', 'tighten'],
    needs: { audio: true }, thresholdParam: 'threshold', pipeline: 'cut',
    analyzeHint: 'Premiere renders the audio once. After that every setting updates the cuts instantly.',
    params: [
      { id: 'tracks', label: 'Listen to', type: 'tracks', kind: 'audio', mix: true, def: 'mix', reanalyze: true, help: 'Pick the voice track if music or game sound plays under the speech.' },
      { id: 'thresholdMode', label: 'Threshold', type: 'seg', def: 'auto', options: [{ v: 'auto', label: 'Automatic' }, { v: 'manual', label: 'Set by hand' }] },
      { id: 'sensitivity', label: 'Sensitivity', type: 'slider', min: 0, max: 100, step: 1, unit: '%', def: 50, when: p => p.thresholdMode === 'auto', help: 'Higher finds quieter pauses (breaths, room tone) too.' },
      { id: 'threshold', label: 'Quieter than', type: 'slider', min: -80, max: -10, step: 1, unit: 'dB', def: -42, when: p => p.thresholdMode === 'manual', help: 'Anything quieter than this counts as silence. You can also drag the line in the preview.' },
      { id: 'minSilence', label: 'Shortest pause to cut', type: 'slider', min: 0.1, max: 5, step: 0.05, unit: 's', def: 0.5 },
      { id: 'padBefore', label: 'Keep before speech', type: 'slider', min: 0, max: 1, step: 0.01, unit: 's', def: 0.12, help: 'Room left before each word starts, so nothing sounds clipped.' },
      { id: 'padAfter', label: 'Keep after speech', type: 'slider', min: 0, max: 1.5, step: 0.01, unit: 's', def: 0.15 },
      T.ACTION_PARAM,
      { id: 'minSound', label: 'Ignore sounds shorter than', type: 'slider', min: 0, max: 0.6, step: 0.01, unit: 's', def: 0.12, advanced: true, help: 'Clicks, taps and short noises inside a pause are cut with it.' },
      { id: 'minKeep', label: 'Shortest piece to keep', type: 'slider', min: 0, max: 2, step: 0.05, unit: 's', def: 0.3, advanced: true, help: 'Tiny bits left between two cuts are removed too, so there are no flash frames.' },
      { id: 'keepEnds', label: 'Keep the start and end of the timeline', type: 'toggle', def: false, advanced: true, help: 'Leave the silence before the first word and after the last one.' }
    ],
    plan(run) {
      const p = run.p, f = run.feat, fps = f.fps, off = f.offset || 0;
      const range = S.rangeSec(run.seq);
      let thr = p.threshold, autoNote = '';
      if (p.thresholdMode === 'auto') {
        const a = PMT.dsp.autoThreshold(f.db, p.sensitivity);
        thr = Math.round(a.threshold);
        autoNote = tx('Automatic threshold {t} dB (noise {n} dB, speech {s} dB)', { t: thr, n: Math.round(a.floor), s: Math.round(a.speech) });
      }
      const dur = f.db.length / fps;
      const sil = PMT.dsp.findSilences(f.db, { threshold: thr, minSilence: p.minSilence, minSound: p.minSound, smooth: 0.03, hysteresis: 2, fps });
      let rem = [];
      for (const [s, e] of sil) {
        const atStart = s <= 0.02, atEnd = e >= dur - 0.02;
        if (p.keepEnds && (atStart || atEnd)) continue;
        const r = [off + s + (atStart ? 0 : p.padAfter), off + e - (atEnd ? 0 : p.padBefore)];
        if (r[1] - r[0] < 0.04) continue;
        r.reasons = [tx('pause {d} s', { d: (e - s).toFixed(1) })];
        rem.push(r);
      }
      rem = R.clamp(rem, range[0], range[1]);
      if (p.minKeep) rem = R.absorbShortKeeps(rem, p.minKeep, range[0], range[1]);
      return { removals: rem, threshold: thr, previewInfo: autoNote || tx('Drag the dashed line to change the threshold. Click a red part to keep it.') };
    },
    collect: (run) => T.plan(run).removals
  });

  /* ================================================================ fillers */
  T.register({
    id: 'fillers', name: 'Filler words', category: 'cut', icon: 'filler',
    summary: 'Remove um, uh, you know, like and your own words',
    keywords: ['um', 'uh', 'erm', 'like', 'you know', 'hesitation', 'stammer', 'verbal tics', 'filler'],
    needs: { transcript: true, audio: true }, pipeline: 'cut',
    params: [
      {
        id: 'level', label: 'How much to remove', type: 'seg', def: 'balanced', options: [
          { v: 'sounds', label: 'Um and uh', tip: 'Only hesitation sounds' },
          { v: 'balanced', label: 'Balanced', tip: 'Also "you know", "I mean", "kind of" said as fillers' },
          { v: 'aggressive', label: 'Thorough', tip: 'Also single words like "like", "so", "basically" when said as fillers' }]
      },
      { id: 'always', label: 'Always remove these words', type: 'words', def: [], placeholder: 'for example: basically, literally', help: 'Separate with commas.' },
      { id: 'never', label: 'Never remove these', type: 'words', def: [], placeholder: 'for example: like, right', advanced: true },
      T.ACTION_PARAM,
      { id: 'pad', label: 'Space kept around words', type: 'slider', min: 0, max: 0.2, step: 0.01, unit: 's', def: 0.04, advanced: true },
      { id: 'snap', label: 'Cut at the quietest point', type: 'toggle', def: true, advanced: true, help: 'Moves each cut a few milliseconds to where it is quietest, so no syllable is clipped.' }
    ],
    plan(run) {
      const p = run.p;
      const base = TR.DEFAULT_FILLERS;
      const never = new Set((p.never || []).map(TR.norm));
      const lists = {
        sounds: base.sounds.concat(p.always || []).filter(w => !never.has(TR.norm(w))),
        words: base.words.filter(w => !never.has(TR.norm(w))),
        phrases: base.phrases.filter(w => !never.has(TR.norm(w)))
      };
      let rem = TR.findFillers(run.tr.words, { level: p.level, lists, pad: p.pad });
      if (p.snap && run.feat) rem = TR.snapToQuiet(rem, run.feat, 0.06);
      const marks = new Map();
      for (const r of rem) if (r.words) for (let i = r.words[0]; i <= r.words[1]; i++) marks.set(i, 'filler');
      run._marks = marks;
      const pl = { removals: rem };
      return pl;
    },
    view(run, ctx) {
      if (!run.tr) return null;
      return wordView(run, ctx, { marks: run._marks, cutSet: run.plan ? TR.wordsInRanges(run.tr.words, run.plan.removals) : null });
    },
    update(run) {
      if (run._view && run.plan && run.plan.removals) { run._view.setMarks(run._marks); run._view.setCut(TR.wordsInRanges(run.tr.words, run.plan.removals)); }
    },
    afterAnalyze(run, ctx) { U.clear(ctx.viewBox); const v = this.view(run, ctx); if (v) ctx.viewBox.appendChild(v); },
    leave(run) { if (run._view) { run._view.destroy(); run._view = null; } },
    collect: (run) => T.plan(run).removals
  });

  /* ================================================================== takes */
  T.register({
    id: 'takes', name: 'Retakes and stutters', category: 'cut', icon: 'repeat',
    summary: 'Find lines said twice, false starts and repeated words',
    keywords: ['bad take', 'repeat', 'retake', 'false start', 'mistake', 'stutter', 'duplicate', 'flub'],
    needs: { transcript: true, audio: true }, pipeline: 'cut',
    params: [
      {
        id: 'detect', label: 'Look for', type: 'chips', def: ['takes', 'starts', 'stutters'], options: [
          { v: 'takes', label: 'Lines said again' }, { v: 'starts', label: 'False starts' }, { v: 'stutters', label: 'Repeated words' }]
      },
      { id: 'keep', label: 'Which take to keep', type: 'seg', def: 'last', options: [{ v: 'last', label: 'The last' }, { v: 'first', label: 'The first' }, { v: 'longest', label: 'The longest' }] },
      { id: 'similarity', label: 'How alike lines must be', type: 'slider', min: 40, max: 95, step: 1, unit: '%', def: 60 },
      T.ACTION_PARAM,
      { id: 'within', label: 'Look for a retake within', type: 'slider', min: 5, max: 120, step: 1, unit: 's', def: 25, advanced: true }
    ],
    plan(run) {
      const p = run.p, words = run.tr.words;
      const det = p.detect || [];
      let rem = [];
      if (det.includes('takes') || det.includes('starts')) {
        const bad = TR.findBadTakes(words, { threshold: p.similarity / 100, within: p.within, keep: p.keep });
        rem = rem.concat(bad.filter(r => (r.reasons[0].startsWith('false start') ? det.includes('starts') : det.includes('takes'))));
      }
      if (det.includes('stutters')) rem = rem.concat(TR.findStutters(words));
      if (run.feat) rem = TR.snapToQuiet(rem, run.feat, 0.05);
      rem.sort((a, b) => a[0] - b[0]);
      const finds = rem.map(r => {
        r.key = T.key(r);
        const txt = r.text || (r.words ? words.slice(r.words[0], r.words[1] + 1).map(w => w.w).join(' ') : '');
        return { s: r[0], e: r[1], kind: r.reasons[0], text: txt, key: r.key, off: run.excluded.has(r.key) };
      });
      return { removals: rem, finds, emptyText: 'No retakes or repeated words found.' };
    },
    collect: (run) => T.plan(run).removals
  });

  /* =============================================================== textedit */
  T.register({
    id: 'textedit', name: 'Edit by text', category: 'cut', icon: 'textedit',
    summary: 'Delete words in the transcript to cut them from the video',
    keywords: ['text based editing', 'transcript', 'delete words', 'paper edit', 'script', 'descript'],
    needs: { transcript: true, audio: true },
    analyzeLabel: 'Load the transcript',
    analyzeHint: 'Select words in the transcript and press Delete to cut them. Click a word to jump there in Premiere.',
    params: [T.ACTION_PARAM, { id: 'snap', label: 'Cut at the quietest point', type: 'toggle', def: true, advanced: true }],
    analyze(run) { return { deleted: (run.data && run.data.deleted) || new Set() }; },
    plan(run) {
      const del = run.data.deleted;
      let rem = del.size ? TR.rangesForWords(run.tr.words, del) : [];
      if (run.p.snap && run.feat) rem = TR.snapToQuiet(rem, run.feat, 0.05);
      return { removals: rem };
    },
    view(run, ctx) {
      if (!run.ready || !run.tr) return null;
      const box = h('div');
      const del = run.data.deleted;
      const search = h('div.searchbox', PMT.icon('search'), h('input', { type: 'search', placeholder: tx('Find in transcript'), 'aria-label': tx('Find in transcript') }));
      const input = search.querySelector('input');
      const count = h('span.dim.t-caption');
      const strikeAll = ui.button({ label: 'Strike out all found', small: true, onClick: () => { const hits = TR.search(run.tr.words, input.value); for (const hh of hits) for (let i = hh.i0; i <= hh.i1; i++) del.add(i); ctx.replan(); } });
      input.addEventListener('input', U.debounce(() => { const n = run._view.search(input.value); count.textContent = input.value ? tx('{n} found', { n }) : ''; }, 120));
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run._view.nextHit(e.shiftKey ? -1 : 1); } });
      const strike = ui.button({ label: 'Strike out', icon: 'cut', small: true, tip: 'Delete', onClick: () => toggle(run._view.selection()) });
      const restore = ui.button({ label: 'Restore all', small: true, onClick: () => { del.clear(); ctx.replan(); } });
      function toggle(sel) {
        if (!sel) { PMT.emit('toast', { kind: 'info', text: tx('Select words first: drag over them, or Shift+click.') }); return; }
        let all = true;
        for (let i = sel[0]; i <= sel[1]; i++) if (!del.has(i)) { all = false; break; }
        for (let i = sel[0]; i <= sel[1]; i++) { if (all) del.delete(i); else del.add(i); }
        ctx.replan();
      }
      const v = wordView(run, ctx, { onDelete: toggle, tall: true, cutSet: del });
      box.append(h('div.tx-tools', search, count, strikeAll), h('div.tx-tools', strike, restore, h('span.dimmer.t-caption', tx('Select words and press Delete to cut or restore them.'))), v);
      return box;
    },
    update(run) { if (run._view) run._view.setCut(new Set(run.data.deleted)); },
    afterAnalyze(run, ctx) { U.clear(ctx.viewBox); const v = this.view(run, ctx); if (v) ctx.viewBox.appendChild(v); },
    leave(run) { if (run._view) { run._view.destroy(); run._view = null; } }
  });

  /* ================================================================= scenes */
  T.register({
    id: 'scenes', name: 'Scene detection', category: 'cut', icon: 'scene',
    summary: 'Find every shot change in long clips and cut or mark it',
    keywords: ['shot', 'scene edit detection', 'cut detection', 'split clip', 'camera change'],
    needs: { ffmpeg: true }, preview: true, previewHeight: 96,
    analyzeHint: 'Finds shot changes in the clips of one video track.',
    params: [
      { id: 'engine', label: 'Detect with', type: 'seg', def: 'premiere', options: [{ v: 'premiere', label: 'Premiere', tip: "Premiere's own Scene Edit Detection" }, { v: 'ffmpeg', label: 'FFmpeg', tip: 'Shows the shot changes here first, so you can check them' }] },
      { id: 'track', label: 'Video track', type: 'tracks', kind: 'video', multi: false, def: 0 },
      { id: 'sensitivity', label: 'Sensitivity', type: 'seg', def: 'medium', when: p => p.engine === 'premiere', options: [{ v: 'low', label: 'Low' }, { v: 'medium', label: 'Medium' }, { v: 'high', label: 'High' }] },
      { id: 'threshold', label: 'Change needed', type: 'slider', min: 0.05, max: 0.8, step: 0.01, def: 0.3, when: p => p.engine === 'ffmpeg', help: 'Lower finds softer changes (and more false ones).' },
      { id: 'result', label: 'Then', type: 'seg', def: 'cuts', options: [{ v: 'cuts', label: 'Cut there' }, { v: 'markers', label: 'Add markers' }] }
    ],
    async analyze(run, task) {
      if (run.p.engine !== 'ffmpeg') return { times: null };
      const clips = await PMT.host.call('clips', { kind: 'video', index: run.p.track });
      const times = [];
      if (PMT.host.demo) { for (let t = 7; t < run.seq.end / PMT.TICKS; t += 4 + (t * 7 % 9)) times.push(t); return { times }; }
      for (let i = 0; i < clips.length; i++) {
        const c = clips[i];
        if (!c.mediaPath || c.disabled) continue;
        task.onStage(tx('Looking at clip {i} of {n}…', { i: i + 1, n: clips.length }));
        const from = c.inPoint / PMT.TICKS, to = c.outPoint / PMT.TICKS, sp = Math.abs(c.speed) || 1;
        const t = await PMT.ffmpeg.sceneChanges(c.mediaPath, { threshold: run.p.threshold, from, to, token: task.token, onProgress: (q) => task.onProgress((i + q) / clips.length) });
        for (const x of t) times.push(c.start / PMT.TICKS + (x - from) / sp);
      }
      return { times: times.sort((a, b) => a - b) };
    },
    plan(run) {
      if (run.p.engine !== 'ffmpeg') return { summary: U.escapeHtml(tx('Premiere detects the changes and applies them directly.')), primary: run.p.result === 'cuts' ? 'Cut at shot changes' : 'Mark shot changes' };
      const fs = S.frameSec();
      const times = (run.data.times || []).filter((t, i, a) => !i || t - a[i - 1] > fs * 2);
      return {
        marks: times.map(t => ({ t, color: 'var(--accent)', strong: true })), times,
        stats: [{ k: 'Shot changes', v: U.fmtNum(times.length), accent: true }],
        primary: run.p.result === 'cuts' ? tx('Cut at {n} changes', { n: times.length }) : tx('Mark {n} changes', { n: times.length }),
        canApply: times.length > 0
      };
    },
    async apply(run, plan, task) {
      const p = run.p;
      if (p.engine === 'premiere') {
        const seq = await S.requireSeq();
        if (p.result === 'cuts' && PMT.store.get('editing.workOnCopy') !== false) { task.onStage(tx('Duplicating the sequence…')); await PMT.host.call('duplicate', { id: seq.id, name: S.copyName(seq.name) }); }
        task.onStage(tx('Premiere is detecting scenes…'));
        await PMT.host.call('sceneDetect', { track: p.track, action: p.result === 'markers' ? 'markers' : 'cuts', sensitivity: p.sensitivity });
        PMT.history.add({ tool: 'Scene detection', kind: 'scenes', sourceId: seq.id, sourceName: seq.name, count: 0, removedSec: 0 });
        await S.refresh();
        PMT.emit('toast', { kind: 'good', text: tx('Premiere finished scene detection.') });
        return;
      }
      if (p.result === 'markers') {
        const n = await PMT.cutter.markers(plan.times.map(t => ({ t, name: tx('Shot change'), color: 4 })), { group: 'scene' });
        PMT.emit('toast', { kind: 'good', text: tx('{n} markers added.', { n }) });
      } else {
        const seq = S.seq();
        const ed = S.editTracks(seq);
        const r = await PMT.cutter.razorAt(plan.times, { task, label: 'Scene detection', tracks: ed });
        if (r) PMT.emit('toast', { kind: 'good', text: tx('Cut at {n} shot changes in "{name}".', { n: r.count, name: r.seq.name }) });
      }
      T.forget('scenes');
    }
  });

  /* ================================================================== beats */
  const guessMusic = (seq) => {
    const list = (seq && seq.audio) || [];
    const named = list.find(t => /music|song|beat|bgm|score|soundtrack|musik|musique/i.test(t.name || ''));
    if (named) return named.index;
    const withClips = list.filter(t => t.clips > 0);
    return withClips.length ? withClips[withClips.length - 1].index : 0;
  };
  T.register({
    id: 'beats', name: 'Beat sync', category: 'cut', icon: 'beat',
    summary: 'Find the beat of the music; mark it, cut on it or build a montage',
    keywords: ['music', 'rhythm', 'bpm', 'tempo', 'montage', 'cut to the beat', 'markers', 'music video', 'edit to music'],
    needs: { audio: 'spectral' }, pipeline: 'post',
    listen: (p, seq) => [p.track === 'auto' || p.track == null ? guessMusic(seq) : p.track],
    params: [
      { id: 'track', label: 'Music track', type: 'tracks', kind: 'audio', multi: false, autoOption: true, def: 'auto', reanalyze: true },
      { id: 'every', label: 'Use every', type: 'seg', def: 1, options: [{ v: 1, label: 'Beat' }, { v: 2, label: '2nd beat' }, { v: 4, label: '4th beat' }, { v: 'bar', label: 'Bar start' }] },
      { id: 'result', label: 'Then', type: 'seg', def: 'markers', options: [{ v: 'markers', label: 'Add markers' }, { v: 'cuts', label: 'Cut video' }, { v: 'montage', label: 'Montage' }] },
      { id: 'bin', label: 'Clips for the montage', type: 'select', def: '', when: p => p.result === 'montage', options: (ctx) => [{ v: '', label: 'Selected in the Project panel' }].concat(((ctx.run && ctx.run.data && ctx.run.data.bins) || []).map(b => ({ v: b.nodeId, label: b.path + ' (' + b.items + ')' }))) },
      { id: 'videoTrack', label: 'Put the montage on', type: 'tracks', kind: 'video', multi: false, def: 1, when: p => p.result === 'montage' },
      { id: 'order', label: 'Order', type: 'seg', def: 'order', when: p => p.result === 'montage', options: [{ v: 'order', label: 'As in the bin' }, { v: 'shuffle', label: 'Shuffled' }] },
      { id: 'part', label: 'Part of each clip', type: 'seg', def: 'middle', when: p => p.result === 'montage', options: [{ v: 'start', label: 'Start' }, { v: 'middle', label: 'Middle' }, { v: 'random', label: 'Random' }] },
      { id: 'offset', label: 'Shift', type: 'slider', min: -200, max: 200, step: 5, unit: 'ms', def: 0, advanced: true, help: 'Cuts a little before the beat often feel tighter (try -40 ms).' },
      { id: 'minBpm', label: 'Slowest tempo', type: 'slider', min: 50, max: 120, step: 1, unit: 'BPM', def: 70, advanced: true, reanalyze: true },
      { id: 'maxBpm', label: 'Fastest tempo', type: 'slider', min: 100, max: 220, step: 1, unit: 'BPM', def: 180, advanced: true, reanalyze: true }
    ],
    async analyze(run, task) {
      task.onStage(tx('Finding the beat…'));
      const f = run.feat;
      const b = await PMT.analysis.dsp('beats', { fps: f.fps, flux: f.flux, low: f.low, duration: f.duration }, { minBpm: run.p.minBpm, maxBpm: run.p.maxBpm });
      let bins = [];
      try { bins = await PMT.host.call('bins'); } catch (e) { bins = []; }
      return { beats: b, bins };
    },
    plan(run) {
      const p = run.p, b = run.data.beats, off = (run.feat.offset || 0) + p.offset / 1000;
      const per = b.beatsPerBar || 4;
      const pick = b.times.map((t, i) => ({ t: t + off, i, down: ((i - b.downbeatPhase) % per + per) % per === 0 })).filter(x => p.every === 'bar' ? x.down : x.i % p.every === 0);
      const range = S.rangeSec(run.seq);
      const times = pick.filter(x => x.t > range[0] && x.t < range[1]);
      const marks = times.map(x => ({ t: x.t, color: x.down ? 'var(--accent)' : 'var(--info)', strong: x.down }));
      const verb = p.result === 'markers' ? 'Mark {n} beats' : (p.result === 'cuts' ? 'Cut on {n} beats' : 'Build montage ({n} shots)');
      return {
        marks, times: times.map(x => x.t),
        stats: [{ k: 'Tempo', v: Math.round(b.bpm) + ' BPM', accent: true }, { k: 'Beats used', v: U.fmtNum(times.length) }, { k: 'Every', v: (60 / b.bpm * (p.every === 'bar' ? per : p.every)).toFixed(2) + ' s' }],
        legend: [{ label: 'Bar start', color: 'var(--accent)' }, { label: 'Beat', color: 'var(--info)' }],
        primary: tx(verb, { n: times.length }), canApply: times.length > 0
      };
    },
    async apply(run, plan, task) {
      const p = run.p;
      if (p.result === 'markers') {
        const n = await PMT.cutter.markers(plan.times.map((t, i) => ({ t, name: tx('Beat {i}', { i: i + 1 }), color: 3 })), { group: 'beat', replace: true });
        PMT.emit('toast', { kind: 'good', text: tx('{n} beat markers added. Old beat markers were replaced.', { n }) });
      } else if (p.result === 'cuts') {
        const seq = S.seq();
        const r = await PMT.cutter.razorAt(plan.times, { task, label: 'Beat cuts', tracks: { video: S.editTracks(seq).video, audio: [] } });
        if (r) PMT.emit('toast', { kind: 'good', text: tx('Video cut on {n} beats in "{name}".', { n: r.count, name: r.seq.name }) });
      } else {
        if (p.videoTrack >= ((S.seq() && S.seq().video) || []).length) throw new Error(tx('V{n} does not exist. Add a video track in Premiere or choose another.', { n: p.videoTrack + 1 }));
        task.onStage(tx('Collecting clips…'));
        const items = await PMT.host.call('binItems', p.bin ? { nodeId: p.bin } : { selection: true });
        const media = items.filter(x => !x.isSequence);
        if (!media.length) throw new Error(tx('No clips found. Select clips in the Project panel, or choose a bin.'));
        let order = media.slice();
        if (p.order === 'shuffle') { const rnd = U.rng(order.length * 7 + plan.times.length); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; } }
        const rnd = U.rng(11);
        const place = [];
        for (let i = 0; i < plan.times.length - 1; i++) {
          const c = order[i % order.length];
          const len = plan.times[i + 1] - plan.times[i];
          const avail = Math.max(0, (c.outPoint - c.inPoint) / PMT.TICKS);
          let start = 0;
          if (avail > len) start = p.part === 'start' ? 0 : (p.part === 'middle' ? (avail - len) / 2 : rnd() * (avail - len));
          const item = { nodeId: c.nodeId, t: Math.round(plan.times[i] * PMT.TICKS), track: p.videoTrack, kind: 'video', videoOnly: true };
          if (avail > 0) { item.inT = Math.round(c.inPoint + start * PMT.TICKS); item.outT = Math.round(c.inPoint + (start + Math.min(len, avail)) * PMT.TICKS); }
          place.push(item);
        }
        task.onStage(tx('Placing {n} shots…', { n: place.length }));
        const res = await PMT.host.call('placeClips', { items: place });
        PMT.history.add({ tool: 'Beat montage', kind: 'place', sourceId: S.seq().id, sourceName: S.seq().name, count: res.done, removedSec: 0 });
        PMT.emit('toast', { kind: res.failed ? 'warn' : 'good', text: tx('{n} shots placed on V{v}.', { n: res.done, v: p.videoTrack + 1 }) + (res.failed ? ' ' + tx('{f} could not be placed.', { f: res.failed }) : '') });
      }
    },
    post: async (run, task) => {
      const plan = T.plan(run);
      if (plan && plan.times && plan.times.length) await PMT.cutter.markers(plan.times.map((t, i) => ({ t, name: 'Beat ' + (i + 1), color: 3 })), { group: 'beat', replace: true });
    }
  });

  /* =============================================================== multicam */
  const micList = (p) => [p.s1mic, p.s2mic, p.s3mic, p.s4mic].filter(v => typeof v === 'number' && v >= 0);
  T.register({
    id: 'multicam', name: 'Podcast multicam', category: 'cut', icon: 'layers',
    summary: 'Switch cameras to whoever is speaking, with wide shots on cross-talk',
    keywords: ['podcast', 'interview', 'camera switching', 'speaker', 'auto switch', 'angles', 'two shot'],
    needs: { audio: true, perTrack: (p) => micList(p) }, previewHeight: 140,
    analyzeHint: 'Each microphone is listened to separately. Put each camera on its own video track, stacked and in sync.',
    params: [
      { id: 's1mic', label: 'Speaker 1 microphone', type: 'tracks', kind: 'audio', multi: false, def: 0, reanalyze: true },
      { id: 's1cam', label: 'Speaker 1 camera', type: 'tracks', kind: 'video', multi: false, def: 0 },
      { id: 's2mic', label: 'Speaker 2 microphone', type: 'tracks', kind: 'audio', multi: false, def: 1, reanalyze: true },
      { id: 's2cam', label: 'Speaker 2 camera', type: 'tracks', kind: 'video', multi: false, def: 1 },
      { id: 'wide', label: 'Wide shot camera', type: 'tracks', kind: 'video', multi: false, none: true, noneLabel: 'None', def: -1, help: 'Shown when people talk over each other.' },
      { id: 'minShot', label: 'Shortest shot', type: 'slider', min: 0.5, max: 8, step: 0.1, unit: 's', def: 2 },
      { id: 'result', label: 'Then', type: 'seg', def: 'disable', options: [{ v: 'disable', label: 'Disable unused', tip: 'Unused angles stay on the timeline, switched off' }, { v: 'remove', label: 'Delete unused' }, { v: 'markers', label: 'Markers only' }] },
      { id: 's3mic', label: 'Speaker 3 microphone', type: 'tracks', kind: 'audio', multi: false, none: true, def: -1, advanced: true, reanalyze: true },
      { id: 's3cam', label: 'Speaker 3 camera', type: 'tracks', kind: 'video', multi: false, def: 2, advanced: true },
      { id: 's4mic', label: 'Speaker 4 microphone', type: 'tracks', kind: 'audio', multi: false, none: true, def: -1, advanced: true, reanalyze: true },
      { id: 's4cam', label: 'Speaker 4 camera', type: 'tracks', kind: 'video', multi: false, def: 3, advanced: true },
      { id: 'hold', label: 'Wait before switching', type: 'slider', min: 0.1, max: 2, step: 0.05, unit: 's', def: 0.4, advanced: true },
      { id: 'lead', label: 'Switch early by', type: 'slider', min: 0, max: 0.6, step: 0.01, unit: 's', def: 0.15, advanced: true, help: 'Cutting just before someone speaks feels natural.' },
      { id: 'margin', label: 'Louder by at least', type: 'slider', min: 1, max: 15, step: 0.5, unit: 'dB', def: 4, advanced: true, help: 'How much louder one microphone must be to count as the speaker (mic bleed).' },
      { id: 'cutaway', label: 'Cut away from long shots after', type: 'slider', min: 0, max: 60, step: 1, unit: 's', def: 0, advanced: true, help: '0 = never. Otherwise a short reaction or wide shot breaks up long monologues.' }
    ],
    plan(run) {
      const p = run.p;
      const pairs = [[p.s1mic, p.s1cam], [p.s2mic, p.s2cam], [p.s3mic, p.s3cam], [p.s4mic, p.s4cam]].filter(x => typeof x[0] === 'number' && x[0] >= 0 && run.feats[x[0]]);
      if (pairs.length < 1) return { error: tx('Choose at least one speaker microphone.') };
      const feats = pairs.map(x => run.feats[x[0]]);
      const off = feats[0].offset || 0;
      const hasWide = p.wide >= 0;
      const plan = PMT.dsp.cameraPlan(feats.map(f => f.db), { minShot: p.minShot, hold: p.hold, lead: p.lead, margin: p.margin, wide: hasWide, crossTalk: 1.2, maxShot: p.cutaway || 0, reactionLen: 2, fps: feats[0].fps });
      const end = S.rangeSec(run.seq)[1];
      const camOf = (a) => a < 0 ? p.wide : pairs[a][1];
      const lanes = plan.map((s, i) => ({ s: s.t + off, e: i + 1 < plan.length ? plan[i + 1].t + off : end, angle: s.angle }));
      const share = pairs.map(() => 0); let wideT = 0;
      for (const l of lanes) { if (l.angle < 0) wideT += l.e - l.s; else share[l.angle] += l.e - l.s; }
      const total = Math.max(1e-6, lanes.reduce((s, l) => s + l.e - l.s, 0));
      const stats = [{ k: 'Switches', v: U.fmtNum(Math.max(0, plan.length - 1)), accent: true }].concat(pairs.map((x, i) => ({ k: tx('Speaker {n}', { n: i + 1 }) + ' (V' + (x[1] + 1) + ')', v: Math.round(100 * share[i] / total) + ' %' })));
      if (hasWide) stats.push({ k: 'Wide (V' + (p.wide + 1) + ')', v: Math.round(100 * wideT / total) + ' %' });
      return {
        feat: feats[0], lanes, switches: lanes.map(l => ({ t: l.s, cam: camOf(l.angle) })), cams: [...new Set(pairs.map(x => x[1]).concat(hasWide ? [p.wide] : []))],
        stats, legend: pairs.map((x, i) => ({ label: tx('Speaker {n}', { n: i + 1 }), color: ['var(--accent)', 'var(--info)', 'var(--good)', 'var(--warn)'][i] })).concat(hasWide ? [{ label: 'Wide', color: 'var(--text)' }] : []),
        primary: p.result === 'markers' ? tx('Mark {n} switches', { n: lanes.length }) : tx('Switch cameras ({n})', { n: lanes.length }), canApply: lanes.length > 0,
        previewInfo: tx('Coloured bar: which camera is shown.')
      };
    },
    async apply(run, plan, task) {
      const p = run.p;
      if (p.result === 'markers') {
        const n = await PMT.cutter.markers(plan.switches.map(s => ({ t: s.t, name: 'V' + (s.cam + 1), color: 5 })), { group: 'cam', replace: true });
        PMT.emit('toast', { kind: 'good', text: tx('{n} camera markers added.', { n }) });
        return;
      }
      const times = plan.switches.slice(1).map(s => s.t);
      const r = await PMT.cutter.razorAt(times, { task, label: 'Podcast multicam', tracks: { video: plan.cams, audio: [] } });
      const seq = (r && r.seq) || S.seq();
      task.onStage(tx('Choosing the angles…'));
      const res = await PMT.host.call('applyAngles', { switches: plan.switches.map(s => [Math.round(s.t * PMT.TICKS), s.cam]), cameras: plan.cams, mode: p.result === 'remove' ? 'remove' : 'disable' });
      await S.refresh();
      PMT.emit('toast', { kind: 'good', text: tx('Cameras switched {n} times in "{name}".', { n: plan.switches.length - 1, name: seq.name }) });
      T.forget('multicam');
      return res;
    }
  });

  /* ================================================================ cleanup */
  T.register({
    id: 'cleanup', name: 'Timeline clean-up', category: 'cut', icon: 'gaps',
    summary: 'Close gaps, delete disabled clips, remove empty tracks',
    keywords: ['close gaps', 'ripple delete', 'empty tracks', 'disabled clips', 'tidy', 'remove gaps'],
    preview: false, primary: false,
    params: [{ id: 'gapsAll', label: 'Close gaps only where every track is empty', type: 'toggle', def: true, help: 'Keeps everything in sync. Turn off to close gaps on unlocked tracks even if a locked track has something there.' }],
    plan: () => ({}),
    view(run, ctx) {
      const rowAct = (icon, title, text, label, fn) => h('div.step', h('span.tile', { style: { display: 'flex' } }, PMT.icon(icon)), h('div.grow', h('div.sname', tx(title)), h('div.sdet', tx(text))), ui.button({ label, small: true, onClick: () => PMT.tasks.run(tx(title), fn) }));
      return h('div.steps',
        rowAct('gaps', 'Close gaps', 'Remove the empty space between clips', 'Close gaps', async (task) => {
          const seq = await S.requireSeq();
          const all = { video: (seq.video || []).map(t => t.index), audio: (seq.audio || []).map(t => t.index) };
          const g = await PMT.host.call('commonGaps', run.p.gapsAll ? all : S.editTracks(seq));
          const gaps = g.gaps.map(x => [x[0] / PMT.TICKS, x[1] / PMT.TICKS]).filter(x => x[1] - x[0] > S.frameSec() / 2);
          if (!gaps.length) { PMT.emit('toast', { kind: 'info', text: tx('There are no gaps.') }); return; }
          const res = await PMT.cutter.apply({ removals: gaps, mode: 'ripple', label: 'Close gaps', task });
          if (res) PMT.emit('toast', { kind: 'good', text: tx('{n} gaps closed in "{name}".', { n: res.count, name: res.seq.name }) });
        }),
        rowAct('trash', 'Delete disabled clips', 'Clips switched off on unlocked tracks', 'Delete', async () => {
          const r = await PMT.host.call('deleteDisabled');
          PMT.emit('toast', { kind: r.removed ? 'good' : 'info', text: r.removed ? tx('{n} disabled clips deleted. Undo in Premiere with Ctrl+Z.', { n: r.removed }) : tx('There are no disabled clips.') });
          await S.refresh();
        }),
        rowAct('layers', 'Remove empty tracks', 'Tracks with nothing on them', 'Remove', async () => { await PMT.host.call('removeEmptyTracks'); await S.refresh(); PMT.emit('toast', { kind: 'good', text: tx('Empty tracks removed.') }); }),
        rowAct('marker', 'Clear markers from this panel', 'Markers this panel added, nothing else', 'Clear', async () => {
          const r = await PMT.host.call('clearMarkers', { prefix: PMT.store.get('editing.markerTag') || '[PMT]' });
          PMT.emit('toast', { kind: 'info', text: tx('{n} markers removed.', { n: r.removed }) });
        })
      );
    }
  });
})(window);
