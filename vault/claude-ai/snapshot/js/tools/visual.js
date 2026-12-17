/* Visual tools: punch-in zooms on emphasis, jump-cut scale changes, Ken Burns on stills,
 * reframing for vertical and square, and B-roll placement (in order or matched by Claude). */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const h = U.h;
  const T = PMT.tools;
  const TR = PMT.transcript;
  const S = PMT.session;
  const tx = (s, v) => PMT.tx(s, v);

  const trackExists = (kind, i) => { const s = S.seq(); return s && (s[kind] || []).some(t => t.index === i); };

  /* ================================================================== zooms */
  T.register({
    id: 'zooms', name: 'Auto zooms', category: 'visual', icon: 'zoom',
    summary: 'Punch in on emphasis, on a rhythm or on chosen words',
    keywords: ['punch in', 'zoom in', 'push in', 'scale', 'emphasis', 'dynamic', 'keyframes', 'jump zoom'],
    needs: { audio: true, transcript: 'optional' }, pipeline: 'post',
    params: [
      { id: 'track', label: 'Video track', type: 'tracks', kind: 'video', multi: false, def: 0 },
      { id: 'source', label: 'Zoom on', type: 'seg', def: 'emphasis', options: [{ v: 'emphasis', label: 'Loud moments', tip: 'Where the voice gets louder or more energetic' }, { v: 'rhythm', label: 'A steady rhythm' }, { v: 'words', label: 'Chosen words', tip: 'Needs a transcript' }] },
      { id: 'words', label: 'Words to zoom on', type: 'words', def: [], when: p => p.source === 'words', placeholder: 'for example: important, never, free' },
      { id: 'amount', label: 'Zoom', type: 'slider', min: 102, max: 160, step: 1, unit: '%', def: 112 },
      { id: 'style', label: 'Style', type: 'seg', def: 'mix', options: [{ v: 'jump', label: 'Cut in', tip: 'Instant punch-in (cuts the clip)' }, { v: 'smooth', label: 'Glide', tip: 'Keyframed push-in and out' }, { v: 'mix', label: 'Both, alternating' }] },
      { id: 'every', label: 'At most one every', type: 'slider', min: 1.5, max: 40, step: 0.5, unit: 's', def: 7 },
      { id: 'hold', label: 'Stay zoomed for', type: 'slider', min: 0.5, max: 10, step: 0.1, unit: 's', def: 2.5 },
      { id: 'sensitivity', label: 'Sensitivity', type: 'slider', min: 0, max: 100, step: 1, unit: '%', def: 55, when: p => p.source === 'emphasis', advanced: true },
      { id: 'ramp', label: 'Glide time', type: 'slider', min: 0.1, max: 2, step: 0.05, unit: 's', def: 0.4, advanced: true, when: p => p.style !== 'jump' },
      { id: 'interp', label: 'Glide feel', type: 'seg', def: 'bezier', advanced: true, when: p => p.style !== 'jump', options: [{ v: 'bezier', label: 'Eased' }, { v: 'linear', label: 'Linear' }] },
      { id: 'lead', label: 'Start before the moment by', type: 'slider', min: 0, max: 1, step: 0.05, unit: 's', def: 0.15, advanced: true }
    ],
    plan(run) {
      const p = run.p, f = run.feat, off = f.offset || 0;
      const range = S.rangeSec(run.seq);
      let times = [];
      if (p.source === 'emphasis') times = PMT.dsp.emphasis(f.db, { sensitivity: p.sensitivity, minGap: p.every, fps: f.fps }).map(e => e.t + off);
      else if (p.source === 'rhythm') { for (let t = range[0] + p.every / 2; t < range[1] - p.hold; t += p.every) times.push(t); }
      else {
        if (!run.tr) return { error: tx('Zooming on words needs a transcript. Make one in Text > Transcript.') };
        const want = new Set((p.words || []).map(TR.norm));
        let last = -1e9;
        for (const w of run.tr.words) if (want.has(TR.norm(w.w)) && w.s - last >= p.every) { times.push(w.s); last = w.s; }
      }
      times = times.filter(t => t - p.lead >= range[0] && t + p.hold <= range[1]);
      const items = times.map((t, i) => {
        const mode = p.style === 'mix' ? (i % 2 ? 'smooth' : 'jump') : p.style;
        return { s: Math.max(range[0], t - p.lead), e: t - p.lead + p.hold, mode };
      });
      return {
        items, regions: items.map(it => ({ s: it.s, e: it.e, kind: 'span', color: it.mode === 'jump' ? 'var(--accent)' : 'var(--info)', reason: it.mode === 'jump' ? tx('cut in') : tx('glide') })),
        legend: [{ label: 'Cut in', color: 'var(--accent)' }, { label: 'Glide', color: 'var(--info)' }],
        stats: [{ k: 'Zooms', v: U.fmtNum(items.length), accent: true }, { k: 'Per minute', v: (items.length / Math.max(1 / 60, (range[1] - range[0]) / 60)).toFixed(1) }, { k: 'Zoom', v: p.amount + ' %' }],
        primary: tx('Add {n} zooms', { n: items.length }), canApply: items.length > 0, previewInfo: tx('Click a zoom to leave it out.')
      };
    },
    async apply(run, plan, task) {
      const p = run.p;
      if (!trackExists('video', p.track)) throw new Error(tx('V{n} does not exist.', { n: p.track + 1 }));
      const items = plan.items.filter((it) => !run.excluded.has('z' + Math.round(it.s * 10)));
      task.onStage(tx('Adding {n} zooms…', { n: items.length }));
      let done = 0, skipped = 0;
      for (let i = 0; i < items.length; i += 25) {
        task.token.check();
        const chunk = items.slice(i, i + 25).map(it => ({ s: Math.round(it.s * PMT.TICKS), e: Math.round(it.e * PMT.TICKS), scale: p.amount, mode: it.mode, ramp: Math.round(p.ramp * PMT.TICKS) }));
        const r = await PMT.host.call('zoom', { track: p.track, items: chunk, interp: p.interp });
        done += r.done; skipped += r.skipped;
        task.onProgress((i + 25) / items.length);
      }
      await PMT.cutter.markers(items.map(it => ({ t: it.s, name: 'Zoom', color: 6 })), { group: 'zoom', replace: true }).catch(() => 0);
      const seq = S.seq();
      PMT.history.add({ tool: 'Auto zooms', kind: 'zoom', sourceId: seq.id, sourceName: seq.name, count: done, removedSec: 0 });
      T.forget('zooms');
      PMT.emit('toast', { kind: skipped ? 'warn' : 'good', text: tx('{n} zooms added on V{v}.', { n: done, v: p.track + 1 }) + (skipped ? ' ' + tx('{s} were skipped (no clip there).', { s: skipped }) : '') + ' ' + tx('Undo in Premiere with Ctrl+Z.') });
    },
    post: async (run, task) => { const plan = T.plan(run); if (plan && plan.canApply) await T.byId.zooms.apply(run, plan, task); }
  });
  /* zoom regions can be left out by clicking them */
  const zoomPlan = T.byId.zooms.plan;
  T.byId.zooms.plan = function (run) {
    const pl = zoomPlan.call(this, run);
    if (pl && pl.regions) pl.regions.forEach((r, i) => { const k = 'z' + Math.round(pl.items[i].s * 10); r.off = run.excluded.has(k); r.key = k; r.static = false; r.kind = 'span'; });
    if (pl && pl.items) pl.stats[0].v = U.fmtNum(pl.items.filter(it => !run.excluded.has('z' + Math.round(it.s * 10))).length);
    return pl;
  };

  /* ================================================================ jumpcut */
  T.register({
    id: 'jumpcut', name: 'Jump-cut scale', category: 'visual', icon: 'jumpcut',
    summary: 'Alternate the framing of clips so jump cuts feel intentional',
    keywords: ['jump cut', 'alternate scale', 'punch in', 'reframe cuts', 'hide cuts', 'scale'],
    preview: false, pipeline: 'post',
    params: [
      { id: 'track', label: 'Video track', type: 'tracks', kind: 'video', multi: false, def: 0 },
      { id: 'pattern', label: 'Scale pattern', type: 'seg', def: '100,110', options: [{ v: '100,108', label: '100 / 108' }, { v: '100,110', label: '100 / 110' }, { v: '100,115', label: '100 / 115' }, { v: '100,110,120', label: '100 / 110 / 120' }] },
      { id: 'relative', label: 'Relative to each clip', type: 'toggle', def: true, help: 'Multiplies each clip\'s own scale. Off: sets the percentages directly.' }
    ],
    plan(run) { return { primary: 'Apply to every clip', summary: U.escapeHtml(tx('Clips with scale keyframes are left alone.')) }; },
    async apply(run) {
      const p = run.p;
      if (!trackExists('video', p.track)) throw new Error(tx('V{n} does not exist.', { n: p.track + 1 }));
      const r = await PMT.host.call('alternateScale', { track: p.track, scales: String(p.pattern).split(',').map(Number), base: p.relative ? 'clip' : 100 });
      PMT.emit('toast', { kind: 'good', text: tx('Scale changed on {n} clips. Undo in Premiere with Ctrl+Z.', { n: r.done }) });
    },
    post: async (run) => T.byId.jumpcut.apply(run)
  });

  /* =============================================================== kenburns */
  T.register({
    id: 'kenburns', name: 'Ken Burns', category: 'visual', icon: 'kenburns',
    summary: 'Slow push-in or pull-out on photos and stills',
    keywords: ['photo', 'still image', 'slow zoom', 'pan and zoom', 'documentary', 'pictures'],
    preview: false,
    params: [
      { id: 'track', label: 'Video track', type: 'tracks', kind: 'video', multi: false, def: 0 },
      { id: 'direction', label: 'Direction', type: 'seg', def: 'alternate', options: [{ v: 'in', label: 'Push in' }, { v: 'out', label: 'Pull out' }, { v: 'alternate', label: 'Alternate' }] },
      { id: 'amount', label: 'Amount', type: 'slider', min: 2, max: 40, step: 1, unit: '%', def: 10 },
      { id: 'ease', label: 'Ease in and out', type: 'toggle', def: true },
      { id: 'all', label: 'Also on video clips', type: 'toggle', def: false, advanced: true }
    ],
    plan() { return { primary: 'Animate the stills' }; },
    async apply(run) {
      const p = run.p;
      if (!trackExists('video', p.track)) throw new Error(tx('V{n} does not exist.', { n: p.track + 1 }));
      const r = await PMT.host.call('kenBurns', { track: p.track, direction: p.direction, amount: p.amount, ease: p.ease, all: p.all });
      PMT.emit('toast', { kind: r.done ? 'good' : 'info', text: r.done ? tx('{n} clips animated. Undo in Premiere with Ctrl+Z.', { n: r.done }) : tx('No photos or stills on V{v}.', { v: p.track + 1 }) });
    }
  });

  /* ================================================================ reframe */
  const ASPECTS = { '9x16': [9, 16, 1080, 1920], '1x1': [1, 1, 1080, 1080], '4x5': [4, 5, 1080, 1350], '16x9': [16, 9, 1920, 1080] };
  T.register({
    id: 'reframe', name: 'Reframe', category: 'visual', icon: 'reframe',
    summary: 'Make vertical, square or 4:5 versions of the sequence',
    keywords: ['vertical', '9:16', 'tiktok', 'reels', 'shorts', 'square', 'auto reframe', 'aspect ratio', 'crop'],
    preview: false, pipeline: 'post',
    params: [
      { id: 'aspect', label: 'Shape', type: 'seg', def: '9x16', options: [{ v: '9x16', label: '9:16' }, { v: '1x1', label: '1:1' }, { v: '4x5', label: '4:5' }, { v: '16x9', label: '16:9' }] },
      { id: 'method', label: 'How', type: 'seg', def: 'auto', options: [{ v: 'auto', label: 'Follow the action', tip: "Premiere's Auto Reframe tracks the subject" }, { v: 'crop', label: 'Centre crop', tip: 'Fast; fills the frame from the centre' }] },
      { id: 'motion', label: 'Camera movement', type: 'seg', def: 'default', when: p => p.method === 'auto', options: [{ v: 'slower', label: 'Slower' }, { v: 'default', label: 'Default' }, { v: 'faster', label: 'Faster' }] },
      { id: 'offsetX', label: 'Move the picture sideways', type: 'slider', min: -800, max: 800, step: 10, unit: 'px', def: 0, when: p => p.method === 'crop', advanced: true }
    ],
    plan(run) { const a = ASPECTS[run.p.aspect]; return { primary: tx('Make a {a} version', { a: a[0] + ':' + a[1] }) }; },
    async apply(run, plan, task) {
      const p = run.p, a = ASPECTS[p.aspect];
      const seq = await S.requireSeq();
      const name = seq.name + ' ' + a[0] + 'x' + a[1];
      let made;
      if (p.method === 'auto') {
        task.onStage(tx('Premiere is reframing (this can take a while)…'));
        made = await PMT.host.call('autoReframe', { num: a[0], den: a[1], motion: p.motion, name, open: true }, { timeout: 60 * 60 * 1000 });
      } else {
        task.onStage(tx('Duplicating the sequence…'));
        made = await PMT.host.call('duplicate', { id: seq.id, name });
        await PMT.host.call('reframeFill', { width: a[2], height: a[3], offsetX: p.offsetX });
      }
      PMT.history.add({ tool: 'Reframe', kind: 'reframe', sourceId: seq.id, sourceName: seq.name, resultId: made.id, resultName: made.name, count: 1, removedSec: 0 });
      await S.refresh();
      PMT.emit('toast', { kind: 'good', text: tx('"{n}" is ready.', { n: made.name }), action: { label: 'Back to original', onClick: () => PMT.cutter.backToOriginal({ sourceId: seq.id }) } });
    },
    post: async (run, task) => T.byId.reframe.apply(run, null, task)
  });

  /* Offline B-roll matching: a clip called "Coffee_pour.mov" goes where "coffee" is said. */
  const STOPNAME = new Set(['mov', 'mp4', 'mxf', 'jpg', 'png', 'clip', 'shot', 'take', 'final', 'copy', 'broll', 'cam', 'the', 'and', 'with', 'for']);
  function matchByName(items, words, p) {
    const sents = TR.sentences(words);
    const gap = Math.max(4, p.length * 2);
    const used = new Map();
    const taken = [];
    const free = (t) => taken.every(x => Math.abs(x - t) >= gap);
    const out = [];
    for (const it of items) {
      const toks = String(it.name).replace(/\.[a-z0-9]{2,4}$/i, '').split(/[^A-Za-z\u00C0-\u024F]+/).map(TR.norm).filter(t => t.length > 2 && !STOPNAME.has(t));
      if (!toks.length) continue;
      for (const s of sents) {
        if (s.s < p.skip || (used.get(it.nodeId) || 0) >= 2) continue;
        const sw = s.text.toLowerCase().split(/\s+/).map(TR.norm);
        const hit = toks.find(t => sw.some(w => w === t || (t.length > 4 && w.startsWith(t.slice(0, -1)))));
        if (hit && free(s.s)) { out.push({ t: s.s, asset: it, reason: tx('"{w}" is said here', { w: hit }), text: s.text }); taken.push(s.s); used.set(it.nodeId, (used.get(it.nodeId) || 0) + 1); }
      }
    }
    return out.sort((a, b) => a.t - b.t);
  }

  /* ================================================================== broll */
  T.register({
    id: 'broll', name: 'B-roll', category: 'visual', icon: 'broll',
    summary: 'Lay B-roll over the talking, matched to what is said or in order',
    keywords: ['b roll', 'cutaway', 'overlay', 'stock footage', 'insert shots', 'cover cuts'],
    needs: { transcript: 'optional' }, preview: true, previewHeight: 90,
    analyzeLabel: 'Plan the B-roll',
    analyzeHint: 'Places clips from a bin over the talking parts, matched to what is said or in order.',
    params: [
      { id: 'bin', label: 'B-roll clips', type: 'select', def: '', options: (ctx) => [{ v: '', label: 'Selected in the Project panel' }].concat(((ctx.run && ctx.run.data && ctx.run.data.bins) || []).map(b => ({ v: b.nodeId, label: b.path + ' (' + b.items + ')' }))), reanalyze: true },
      { id: 'mode', label: 'Choose clips', type: 'seg', def: 'ai', reanalyze: true, options: [{ v: 'ai', label: 'Match what is said', tip: 'Claude reads the transcript and the clip names' }, { v: 'order', label: 'In order' }, { v: 'shuffle', label: 'Shuffled' }] },
      { id: 'track', label: 'Put them on', type: 'tracks', kind: 'video', multi: false, def: 1 },
      { id: 'length', label: 'Each shot', type: 'slider', min: 1, max: 10, step: 0.5, unit: 's', def: 3 },
      { id: 'every', label: 'One every', type: 'slider', min: 3, max: 60, step: 1, unit: 's', def: 12, when: p => p.mode !== 'ai' },
      { id: 'skip', label: 'Leave the first seconds free', type: 'slider', min: 0, max: 60, step: 1, unit: 's', def: 5, advanced: true },
      { id: 'part', label: 'Part of each clip', type: 'seg', def: 'middle', advanced: true, options: [{ v: 'start', label: 'Start' }, { v: 'middle', label: 'Middle' }] }
    ],
    async analyze(run, task) {
      const p = run.p;
      let bins = [];
      try { bins = await PMT.host.call('bins'); } catch (e) { bins = []; }
      const items = (await PMT.host.call('binItems', p.bin ? { nodeId: p.bin } : { selection: true })).filter(x => !x.isSequence);
      let placements = null;
      if (p.mode === 'ai' && items.length && !run.tr) throw new Error(tx('Matching needs a transcript. Make one in Text > Transcript, or choose "In order".'));
      if (p.mode === 'ai' && items.length && !PMT.claude.ready()) {
        /* Offline: match words in the clip names to words that are said. */
        task.onStage(tx('Matching clip names to the transcript…'));
        placements = matchByName(items, run.tr.words, p);
        PMT.emit('toast', { kind: 'info', text: tx('No Anthropic API key, so clips were matched by their names. Name clips after what they show for the best result.') });
      } else if (p.mode === 'ai' && items.length) {
        const ai = TR.forAI(run.tr.words);
        const names = items.map(x => x.name).join('\n');
        const res = await PMT.claude.ask({
          system: PMT.claude.SYSTEM, transcript: ai.text, schema: PMT.claude.SCHEMAS.broll, token: task.token, onStatus: task.onStage, effort: 'low',
          task: 'Place B-roll over the talking. Available clips (use the exact names):\n' + names + '\n\nPick sentences where a clip clearly illustrates what is said. Leave at least ' + Math.max(4, p.length * 2) + ' seconds between placements. Use each clip at most twice. Do not place anything in the first ' + p.skip + ' seconds.'
        });
        const byId = new Map(ai.sentences.map(s => [s.id, s]));
        const byName = new Map(items.map(x => [x.name.toLowerCase(), x]));
        placements = (res.data && res.data.placements || []).map(pl => {
          const s = byId.get(pl.from_id), a = byName.get(String(pl.asset).toLowerCase());
          return s && a ? { t: s.s, asset: a, reason: pl.reason, text: s.text } : null;
        }).filter(Boolean);
      }
      return { bins, items, placements };
    },
    plan(run) {
      const p = run.p, items = run.data.items;
      if (!items.length) return { error: tx('No B-roll clips. Select clips in the Project panel or choose a bin, then analyze again.') };
      const range = S.rangeSec(run.seq);
      let list = [];
      if (p.mode === 'ai' && run.data.placements) list = run.data.placements.map(x => Object.assign({}, x));
      else {
        let order = items.slice();
        if (p.mode === 'shuffle') { const rnd = U.rng(items.length + 5); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; } }
        let k = 0;
        for (let t = range[0] + p.skip; t + p.length <= range[1]; t += p.every) list.push({ t, asset: order[k++ % order.length] });
      }
      list = list.filter(x => x.t >= range[0] + p.skip && x.t + p.length <= range[1]);
      list.forEach((x, i) => { x.key = 'b' + Math.round(x.t * 10); x.off = run.excluded.has(x.key); });
      const used = list.filter(x => !x.off);
      return {
        list: used,
        finds: list.map(x => ({ s: x.t, e: x.t + p.length, title: x.asset.name, text: x.text || '', meta: x.reason || '', key: x.key, off: x.off })),
        regions: used.map(x => ({ s: x.t, e: x.t + p.length, kind: 'span', color: 'var(--info)', reason: x.asset.name, static: true })),
        stats: [{ k: 'Shots', v: U.fmtNum(used.length), accent: true }, { k: 'Clips available', v: items.length }],
        primary: tx('Place {n} shots', { n: used.length }), canApply: used.length > 0,
        emptyText: p.mode === 'ai' && !PMT.claude.ready() ? 'No clip name matches words that are said. Rename clips after what they show, or choose "In order".' : 'No place for B-roll with these settings.'
      };
    },
    async apply(run, plan, task) {
      const p = run.p;
      if (!trackExists('video', p.track)) throw new Error(tx('V{n} does not exist. Add a video track in Premiere or choose another.', { n: p.track + 1 }));
      const place = plan.list.map(x => {
        const avail = (x.asset.outPoint - x.asset.inPoint) / PMT.TICKS;
        const it = { nodeId: x.asset.nodeId, t: Math.round(x.t * PMT.TICKS), track: p.track, kind: 'video', videoOnly: true };
        if (avail > 0) {
          const len = Math.min(p.length, avail), start = p.part === 'middle' ? Math.max(0, (avail - len) / 2) : 0;
          it.inT = Math.round(x.asset.inPoint + start * PMT.TICKS); it.outT = Math.round(x.asset.inPoint + (start + len) * PMT.TICKS);
        }
        return it;
      });
      task.onStage(tx('Placing {n} shots…', { n: place.length }));
      const r = await PMT.host.call('placeClips', { items: place });
      const seq = S.seq();
      PMT.history.add({ tool: 'B-roll', kind: 'place', sourceId: seq.id, sourceName: seq.name, count: r.done, removedSec: 0 });
      PMT.emit('toast', { kind: r.failed ? 'warn' : 'good', text: tx('{n} B-roll shots placed on V{v}.', { n: r.done, v: p.track + 1 }) + (r.failed ? ' ' + tx('{f} failed.', { f: r.failed }) : '') });
    }
  });
})(window);
