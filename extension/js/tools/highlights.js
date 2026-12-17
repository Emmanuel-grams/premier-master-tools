/* Highlights and shorts: the liveliest moments (loudness, pitch movement, speech density),
 * moved to sentence edges when there is a transcript, then made into their own sequences
 * (optionally reframed to vertical) or marked. Runs on this computer only. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const T = PMT.tools;
  const TR = PMT.transcript;
  const S = PMT.session;
  const tx = (s, v) => PMT.tx(s, v);
  const rangeWords = (words, s, e) => words.filter(w => w.s >= s - 0.01 && w.e <= e + 0.01).map(w => w.w).join(' ');

  /* ============================================================== highlights */
  const ASPECTS = { '9x16': [9, 16], '1x1': [1, 1], '4x5': [4, 5] };
  T.register({
    id: 'highlights', name: 'Highlights and shorts', category: 'cut', icon: 'shorts',
    summary: 'Find the best moments and turn them into vertical clips',
    keywords: ['shorts', 'tiktok', 'reels', 'clips', 'viral', 'best moments', 'teaser', 'trailer', 'repurpose', 'opus clip'],
    needs: { audio: true, transcript: 'optional' }, previewHeight: 96,
    analyzeLabel: 'Find highlights',
    analyzeHint: 'Finds the strongest moments and turns each into its own clip, ready for Shorts and Reels.',
    params: [
      { id: 'count', label: 'How many', type: 'slider', min: 1, max: 20, step: 1, def: 5, reanalyze: true },
      { id: 'minLen', label: 'Shortest', type: 'slider', min: 5, max: 120, step: 1, unit: 's', def: 20, reanalyze: true },
      { id: 'maxLen', label: 'Longest', type: 'slider', min: 10, max: 180, step: 1, unit: 's', def: 60, reanalyze: true },
      { id: 'result', label: 'Then', type: 'seg', def: 'sequences', options: [{ v: 'sequences', label: 'A sequence each' }, { v: 'markers', label: 'Markers' }] },
      { id: 'reframe', label: 'Make them vertical', type: 'toggle', def: true, when: p => p.result === 'sequences' },
      { id: 'aspect', label: 'Shape', type: 'seg', def: '9x16', when: p => p.result === 'sequences' && p.reframe, options: [{ v: '9x16', label: '9:16' }, { v: '1x1', label: '1:1' }, { v: '4x5', label: '4:5' }] },
      { id: 'gap', label: 'At least this far apart', type: 'slider', min: 0, max: 120, step: 1, unit: 's', def: 5, advanced: true, reanalyze: true }
    ],
    async analyze(run, task) {
      const p = run.p;
      const minLen = Math.min(p.minLen, p.maxLen), maxLen = Math.max(p.minLen, p.maxLen);
      const f = run.feat, off = f.offset || 0;
      const win = PMT.dsp.highlightWindows(f, { length: (minLen + maxLen) / 2, count: p.count, minGap: p.gap == null ? 5 : p.gap });
      const clips = win.map(w => {
        let s = w.s + off, e = w.e + off;
        if (run.tr) { /* move the edges to sentence boundaries */
          const sents = TR.sentences(run.tr.words);
          const a = sents.filter(x => x.s <= s + 1).pop(), b = sents.find(x => x.e >= e - 1);
          if (a && s - a.s < 6) s = a.s;
          if (b && b.e - e < 6) e = b.e;
        }
        const text = run.tr ? rangeWords(run.tr.words, s, Math.min(e, s + 8)) : '';
        return { s, e, title: text ? text.split(' ').slice(0, 6).join(' ') + '…' : tx('Moment at {t}', { t: U.fmtTime(s) }), score: w.score };
      });
      return { clips, source: tx('Energy') };
    },
    plan(run) {
      const list = run.data.clips;
      const finds = list.map((c, i) => ({ s: c.s, e: c.e, title: c.title, kind: c.score != null ? c.score + ' %' : '', text: c.hook || '', meta: (c.reason || '') + ' (' + U.fmtDuration(c.e - c.s) + ')', key: 'h' + i, off: run.excluded.has('h' + i), edit: (v) => { c.title = v; } }));
      const used = list.filter((c, i) => !run.excluded.has('h' + i));
      return {
        clips: used, finds,
        regions: list.map((c, i) => ({ s: c.s, e: c.e, kind: 'span', color: 'var(--good)', key: 'h' + i, off: run.excluded.has('h' + i), reason: c.title })),
        stats: [{ k: 'Clips', v: used.length, accent: true }, { k: 'Total', v: U.fmtDuration(used.reduce((s, c) => s + c.e - c.s, 0)) }, { k: 'Found by', v: run.data.source }],
        primary: run.p.result === 'markers' ? tx('Mark {n} highlights', { n: used.length }) : tx('Make {n} clips', { n: used.length }), canApply: used.length > 0
      };
    },
    async apply(run, plan, task) {
      const p = run.p;
      const src = S.seq();
      if (p.result === 'markers') {
        const n = await PMT.cutter.markers(plan.clips.map(c => ({ t: c.s, dur: c.e - c.s, name: c.title, comment: c.hook || '', color: 2 })), { group: 'highlight', replace: true });
        PMT.emit('toast', { kind: 'good', text: tx('{n} highlight markers added.', { n }) });
        return;
      }
      const made = [];
      for (let i = 0; i < plan.clips.length; i++) {
        task.token.check();
        const c = plan.clips[i];
        task.onStage(tx('Clip {i} of {n}: {t}', { i: i + 1, n: plan.clips.length, t: c.title }));
        task.onProgress(i / plan.clips.length);
        const name = (src.name + ' - ' + (i + 1) + ' ' + c.title).replace(/[\\/:*?"<>|]/g, '').slice(0, 120);
        let seq = await PMT.host.call('subsequence', { inTicks: Math.round(c.s * PMT.TICKS), outTicks: Math.round(c.e * PMT.TICKS), name });
        if (p.reframe) {
          const a = ASPECTS[p.aspect];
          try { seq = await PMT.host.call('autoReframe', { id: seq.id, num: a[0], den: a[1], motion: 'default', name: name + ' ' + a[0] + 'x' + a[1] }, { timeout: 30 * 60 * 1000 }); }
          catch (e) { PMT.log('reframe failed', e.message); }
        }
        made.push(seq);
        PMT.history.add({ tool: 'Highlights', kind: 'highlight', sourceId: src.id, sourceName: src.name, resultId: seq.id, resultName: seq.name, count: 1, removedSec: 0 });
      }
      await S.refresh();
      PMT.emit('toast', { kind: 'good', text: tx('{n} clips made. They are in the Project panel next to the sequence.', { n: made.length }) });
    }
  });
})(window);
