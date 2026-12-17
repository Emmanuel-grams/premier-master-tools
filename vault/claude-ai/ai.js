/* AI tools (Claude): rough cut from the transcript, chat editing, highlights and short clips,
 * and titles / description / tags. Each one also works without a key where an offline
 * method makes sense, and in demo mode answers come from the offline methods. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const h = U.h;
  const T = PMT.tools;
  const TR = PMT.transcript;
  const S = PMT.session;
  const tx = (s, v) => PMT.tx(s, v);
  const ui = PMT.ui;

  const styleNote = () => { const st = PMT.styles.current(); return (PMT.claude.STYLE_NOTES[st.id] || '') + (PMT.store.get('ai.notes') ? '\nStanding notes from the editor: ' + PMT.store.get('ai.notes') : ''); };
  const system = () => PMT.claude.SYSTEM + '\n' + styleNote();
  const offline = () => !PMT.claude.ready() && PMT.host.demo;
  const range = (sents, a, b) => { const x = sents[Math.max(0, Math.min(a, b))], y = sents[Math.min(sents.length - 1, Math.max(a, b))]; return x && y ? [x.s, y.e] : null; };
  const rangeWords = (words, s, e) => words.filter(w => w.s >= s - 0.01 && w.e <= e + 0.01).map(w => w.w).join(' ');
  const KIND = { false_start: 'False start', repeated_take: 'Retake', mistake: 'Mistake', filler: 'Filler', tangent: 'Tangent', off_topic: 'Off topic', slow: 'Slow part', redundant: 'Said before', other: 'Other' };

  /* ================================================================ roughcut */
  T.register({
    id: 'roughcut', name: 'AI rough cut', category: 'ai', icon: 'wand',
    summary: 'Claude reads the transcript and cuts retakes, mistakes and slow parts',
    keywords: ['ai edit', 'auto edit', 'rough cut', 'assembly', 'claude', 'smart cut', 'story', 'first cut', 'paper edit'],
    needs: { transcript: true, audio: true, ai: true }, pipeline: 'cut',
    analyzeLabel: 'Ask Claude for a rough cut',
    analyzeHint: 'Claude suggests cuts with a reason for each. Nothing changes until you apply them.',
    params: [
      { id: 'strength', label: 'How much to cut', type: 'seg', def: 'medium', reanalyze: true, options: [{ v: 'light', label: 'Only mistakes' }, { v: 'medium', label: 'Tighten' }, { v: 'strong', label: 'Cut hard' }] },
      { id: 'target', label: 'Aim for a length of', type: 'slider', min: 0, max: 60, step: 0.5, unit: 'min', def: 0, reanalyze: true, help: '0 = no target.' },
      { id: 'notes', label: 'Notes for Claude', type: 'textarea', def: '', reanalyze: true, placeholder: 'for example: keep the joke about the cat; the intro must stay under 20 seconds' },
      T.ACTION_PARAM,
      { id: 'snap', label: 'Cut at the quietest point', type: 'toggle', def: true, advanced: true }
    ],
    async analyze(run, task) {
      const p = run.p, words = run.tr.words;
      const ai = TR.forAI(words);
      if (offline()) {
        task.onStage(tx('Demo: suggesting cuts offline…'));
        await U.sleep(500);
        const bad = TR.findBadTakes(words, { threshold: 0.6, within: 25, keep: 'last' }).map((r) => ({ s: r[0], e: r[1], kind: /false/.test(r.reasons[0]) ? 'false_start' : 'repeated_take', reason: r.reasons[0] }));
        const fill = TR.findFillers(words, { level: p.strength === 'strong' ? 'aggressive' : 'balanced' }).map(r => ({ s: r[0], e: r[1], kind: 'filler', reason: tx('filler word') }));
        const st = TR.findStutters(words).map(r => ({ s: r[0], e: r[1], kind: 'mistake', reason: tx('repeated word') }));
        const items = bad.concat(p.strength === 'light' ? [] : fill).concat(st).sort((a, b) => a.s - b.s);
        return { summary: tx('Demo answer made offline: retakes, false starts, repeated words and filler words. Add an Anthropic API key in Settings > AI for a real rough cut.'), items };
      }
      const dur = (words[words.length - 1].e - words[0].s) / 60;
      const strength = { light: 'Cut only clear mistakes: false starts, retakes, stumbles the speaker corrects.', medium: 'Tighten: also cut repetition, rambling and slow parts that add nothing.', strong: 'Cut hard: keep only what the video needs; remove tangents, weak lines and everything said twice.' }[p.strength];
      const task2 = 'Make a rough cut. ' + strength + (p.target ? ' The video is ' + dur.toFixed(1) + ' minutes; aim for about ' + p.target + ' minutes.' : '') + (p.notes ? '\nEditor notes for this cut: ' + p.notes : '') + '\nReturn the sentence ranges to remove.';
      const res = await PMT.claude.ask({ system: system(), transcript: ai.text, task: task2, schema: PMT.claude.SCHEMAS.roughCut, token: task.token, onStatus: task.onStage });
      const items = (res.data.removals || []).map(r => { const rg = range(ai.sentences, r.from_id, r.to_id); return rg ? { s: rg[0], e: rg[1], kind: r.kind, reason: r.reason } : null; }).filter(Boolean);
      return { summary: res.data.summary, items, model: res.model };
    },
    plan(run) {
      const words = run.tr.words;
      let rem = run.data.items.map((it, i) => { const r = [it.s, it.e]; r.key = 'ai' + i; r.reasons = [tx(KIND[it.kind] || 'Other')]; return r; });
      if (run.p.snap && run.feat) rem = TR.snapToQuiet(rem, run.feat, 0.05).map((r, i) => { r.key = 'ai' + i; return r; });
      const finds = run.data.items.map((it, i) => ({ s: it.s, e: it.e, kind: tx(KIND[it.kind] || 'Other'), text: rangeWords(words, it.s, it.e), meta: it.reason, key: 'ai' + i, off: run.excluded.has('ai' + i) }));
      return { removals: rem, finds, previewInfo: run.data.summary, emptyText: 'Claude found nothing to cut.' };
    },
    top(run) { return run.ready && run.data && run.data.summary ? ui.notice('info', h('div', h('b', tx('Claude')), ' ', run.data.summary)) : null; },
    afterAnalyze(run, ctx) { ctx.rerender(); },
    collect: (run) => T.plan(run).removals
  });

  /* ==================================================================== chat */
  T.register({
    id: 'chat', name: 'Edit with chat', category: 'ai', icon: 'chat',
    summary: 'Tell Claude what to change: "cut the intro", "mark every product mention"',
    keywords: ['ai chat', 'ask', 'prompt', 'instructions', 'claude', 'natural language', 'assistant', 'copilot'],
    needs: { transcript: true, ai: true }, preview: false, autoAnalyze: true, primary: false,
    analyzeLabel: 'Start a chat',
    analyzeHint: 'Claude reads the transcript, answers, and proposes edits you tick before anything changes.',
    params: [],
    analyze(run) { return (run.data && run.data.msgs) ? run.data : { msgs: [], history: [] }; },
    plan() { return {}; },
    view(run, ctx) {
      if (!run.ready) return null;
      const d = run.data;
      const list = h('div.chat', { role: 'log', 'aria-live': 'polite' });
      const input = h('textarea.input', { rows: 2, placeholder: tx('What should change? Shift+Enter for a new line'), 'aria-label': tx('Message to Claude') });
      const send = ui.button({ label: 'Send', kind: 'accent', small: true, onClick: () => go() });
      const sentences = TR.forAI(run.tr.words).sentences;
      const render = () => {
        U.clear(list);
        if (!d.msgs.length) {
          const ideas = ['Cut the intro until I start talking about the product', 'Mark every time I mention a price', 'Which parts are boring? Remove them', 'Add chapters', 'Make a 30-second highlight'];
          list.appendChild(h('div.empty', h('h3', tx('Ask for any edit')), h('p', tx('Claude reads the transcript and answers with edits you can check before applying.')), h('div.chips', ideas.map(i => h('button.chip', { type: 'button', onclick: () => { input.value = tx(i); input.focus(); } }, tx(i))))));
        }
        for (const m of d.msgs) {
          const el = h('div.cmsg', { class: m.role === 'user' ? 'me' : 'ai' }, h('div.who', m.role === 'user' ? tx('You') : 'Claude'), h('div.txt', m.text));
          if (m.ops && m.ops.length) {
            const opList = h('div.ops');
            m.ops.forEach((op) => {
              const cb = h('input', { type: 'checkbox', checked: op.on !== false, onchange: () => { op.on = cb.checked; } });
              opList.appendChild(h('label.op', cb, h('span.k', tx(OPS[op.type] || op.type)), h('span.num.dim', U.fmtTime(op.s) + '–' + U.fmtTime(op.e)), h('span.grow', op.label || '')));
            });
            const apply = ui.button({ label: m.applied ? 'Applied' : 'Apply these', small: true, kind: m.applied ? '' : 'accent', disabled: !!m.applied || !!PMT.tasks.current, onClick: () => applyOps(m) });
            const look = ui.button({ label: 'Show first', small: true, kind: 'ghost', onClick: () => ctx.seek(m.ops[0].s) });
            el.append(opList, h('div.acts', look, apply));
          }
          list.appendChild(el);
        }
        list.scrollTop = list.scrollHeight;
      };
      async function go() {
        const text = input.value.trim();
        if (!text || PMT.tasks.current) return;
        input.value = '';
        d.msgs.push({ role: 'user', text });
        render();
        await PMT.tasks.run(tx('Asking Claude'), async (task) => {
          let reply, ops;
          if (offline()) {
            await U.sleep(400);
            ops = offlineOps(text, run.tr.words);
            reply = tx('Demo answer made offline from simple word matching. Add an Anthropic API key in Settings > AI to chat with Claude.') + (ops.length ? '' : ' ' + tx('Nothing matched; try naming a word that is said.'));
          } else {
            const ai = TR.forAI(run.tr.words);
            const res = await PMT.claude.ask({ system: system() + '\nYou can answer questions and propose operations. Use "remove" for cuts, "keep_only" to keep just a part, "marker" to mark, "chapter" for chapter starts, "zoom" for punch-ins, "highlight" for a clip to export. Propose nothing if the editor only asks a question.', transcript: ai.text, task: text, history: d.history, schema: PMT.claude.SCHEMAS.chat, token: task.token, onStatus: task.onStage });
            d.history = res.history;
            reply = res.data.reply;
            ops = (res.data.operations || []).map(o => { const rg = range(sentences, o.from_id, o.to_id); return rg ? { type: o.type, s: rg[0], e: rg[1], label: o.label } : null; }).filter(Boolean);
          }
          d.msgs.push({ role: 'assistant', text: reply, ops });
        }).catch(() => {});
        render();
        input.focus();
      }
      async function applyOps(m) {
        const ops = m.ops.filter(o => o.on !== false);
        if (!ops.length) return;
        await PMT.tasks.run(tx('Applying the edits'), async (task) => {
          const rem = ops.filter(o => o.type === 'remove').map(o => [o.s, o.e]);
          const keep = ops.filter(o => o.type === 'keep_only').map(o => [o.s, o.e]);
          const marks = ops.filter(o => o.type === 'marker').map(o => ({ t: o.s, dur: o.e - o.s, name: o.label, color: 1 }));
          const chaps = ops.filter(o => o.type === 'chapter').map(o => ({ t: o.s, name: o.label, type: 'chapter', color: 0 }));
          const hl = ops.filter(o => o.type === 'highlight');
          const zooms = ops.filter(o => o.type === 'zoom');
          if (marks.length) await PMT.cutter.markers(marks, { group: 'chat' });
          if (chaps.length) await PMT.cutter.markers(chaps, { group: 'chapter' });
          for (const o of hl) await PMT.host.call('subsequence', { inTicks: Math.round(o.s * PMT.TICKS), outTicks: Math.round(o.e * PMT.TICKS), name: (S.seq().name + ' - ' + (o.label || 'Highlight')).slice(0, 120) });
          if (zooms.length) await PMT.host.call('zoom', { track: 0, items: zooms.map(o => ({ s: Math.round(o.s * PMT.TICKS), e: Math.round(Math.max(o.e, o.s + 1.5) * PMT.TICKS), scale: 115, mode: 'smooth', ramp: Math.round(0.35 * PMT.TICKS) })), interp: 'bezier' });
          let cuts = rem;
          if (keep.length) { const r = S.rangeSec(S.seq()); cuts = cuts.concat(PMT.ranges.invert(PMT.ranges.normalize(keep), r[0], r[1])); }
          if (cuts.length) {
            const fs = S.frameSec();
            cuts = PMT.ranges.snap(PMT.ranges.normalize(cuts), fs, 'shrink');
            const res = await PMT.cutter.apply({ removals: cuts, mode: 'ripple', label: 'Chat edit', task });
            if (res) PMT.emit('toast', { kind: 'good', text: tx('{n} cuts, {d} shorter. Now editing "{name}".', { n: res.count, d: U.fmtDuration(res.removedSec), name: res.seq.name }) });
          } else PMT.emit('toast', { kind: 'good', text: tx('Edits applied.') });
          m.applied = true;
        }).catch(() => {});
        render();
      }
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } });
      const clear = ui.button({ label: 'New chat', small: true, kind: 'ghost', onClick: () => { d.msgs = []; d.history = []; render(); } });
      render();
      setTimeout(() => input.focus(), 0);
      return h('div.chatbox', list, h('div.composer', input, h('div.acts', clear, send)));
    },
    afterAnalyze(run, ctx) { U.clear(ctx.viewBox); const v = this.view(run, ctx); if (v) ctx.viewBox.appendChild(v); }
  });
  const OPS = { remove: 'Cut', keep_only: 'Keep only', marker: 'Marker', chapter: 'Chapter', zoom: 'Zoom', highlight: 'Clip' };

  /* Demo-mode stand-in for Claude in the chat: plain word matching, so the checklist can be tried. */
  const CHAT_STOP = new Set(['which', 'parts', 'part', 'remove', 'them', 'every', 'time', 'mention', 'until', 'start', 'talking', 'about', 'make', 'second', 'cut', 'the', 'and', 'add', 'mark', 'where', 'when', 'what', 'this', 'that', 'with', 'from', 'delete', 'please', 'all', 'chapters', 'highlight']);
  function offlineOps(text, words) {
    const low = text.toLowerCase();
    const sents = TR.sentences(words);
    const dur = words.length ? words[words.length - 1].e : 0;
    const label = (st) => st.text.split(/\s+/).slice(0, 8).join(' ');
    if (/chapter/.test(low)) {
      const n = Math.max(3, Math.min(8, Math.round(dur / 120))); const ops = [];
      for (let i = 0; i < n; i++) { const t = (dur / n) * i; const st = sents.find(x => x.s >= t) || sents[0]; if (st && !ops.some(o => o.s === st.s)) ops.push({ type: 'chapter', s: i ? st.s : 0, e: st.e, label: label(st) }); }
      return ops;
    }
    if (/highlight|short|clip|reel/.test(low)) {
      const st = sents.find(x => /magic|insane|hours|best|secret/i.test(x.text)) || sents[0];
      return st ? [{ type: 'highlight', s: st.s, e: Math.min(dur, st.s + 30), label: label(st) }] : [];
    }
    const cut = /\b(remove|cut|delete|drop|trim|boring)\b/.test(low);
    let hits;
    if (/boring|dead|slow|ramble|filler/.test(low)) hits = sents.filter(x => /\b(um|uh|hmm|let me think|you know|i mean|okay so)\b/i.test(x.text));
    else { const kw = (low.match(/[a-z']{4,}/g) || []).filter(w => !CHAT_STOP.has(w)); hits = kw.length ? sents.filter(x => kw.some(k => TR.norm(x.text).includes(TR.norm(k).slice(0, Math.max(4, k.length - 1))))) : []; }
    return hits.slice(0, 8).map(st => ({ type: cut ? 'remove' : 'marker', s: st.s, e: st.e, label: label(st) }));
  }

  /* ============================================================== highlights */
  const ASPECTS = { '9x16': [9, 16], '1x1': [1, 1], '4x5': [4, 5] };
  T.register({
    id: 'highlights', name: 'Highlights and shorts', category: 'ai', icon: 'shorts',
    summary: 'Find the best moments and turn them into vertical clips',
    keywords: ['shorts', 'tiktok', 'reels', 'clips', 'viral', 'best moments', 'teaser', 'trailer', 'repurpose', 'opus clip'],
    needs: { audio: true, transcript: 'optional' }, previewHeight: 96,
    analyzeLabel: 'Find highlights',
    analyzeHint: 'Finds the strongest moments and turns each into its own clip, ready for Shorts and Reels.',
    params: [
      { id: 'engine', label: 'Find them with', type: 'seg', def: 'ai', reanalyze: true, options: [{ v: 'ai', label: 'Claude', tip: 'Reads what is said: hooks, stories, punchlines' }, { v: 'audio', label: 'Energy', tip: 'Offline: the loudest, liveliest parts' }] },
      { id: 'count', label: 'How many', type: 'slider', min: 1, max: 20, step: 1, def: 5, reanalyze: true },
      { id: 'minLen', label: 'Shortest', type: 'slider', min: 5, max: 120, step: 1, unit: 's', def: 20, reanalyze: true },
      { id: 'maxLen', label: 'Longest', type: 'slider', min: 10, max: 180, step: 1, unit: 's', def: 60, reanalyze: true },
      { id: 'result', label: 'Then', type: 'seg', def: 'sequences', options: [{ v: 'sequences', label: 'A sequence each' }, { v: 'markers', label: 'Markers' }] },
      { id: 'reframe', label: 'Make them vertical', type: 'toggle', def: true, when: p => p.result === 'sequences' },
      { id: 'aspect', label: 'Shape', type: 'seg', def: '9x16', when: p => p.result === 'sequences' && p.reframe, options: [{ v: '9x16', label: '9:16' }, { v: '1x1', label: '1:1' }, { v: '4x5', label: '4:5' }] },
      { id: 'notes', label: 'What to look for', type: 'textarea', def: '', advanced: true, reanalyze: true, when: p => p.engine === 'ai', placeholder: 'for example: funny moments; practical tips; strong opinions' }
    ],
    async analyze(run, task) {
      const p = run.p;
      const minLen = Math.min(p.minLen, p.maxLen), maxLen = Math.max(p.minLen, p.maxLen);
      if (p.engine === 'ai' && run.tr && !offline()) {
        if (!PMT.claude.ready()) throw new Error(tx('Add your Anthropic API key in Settings > AI, or choose "Energy".'));
        const ai = TR.forAI(run.tr.words);
        const res = await PMT.claude.ask({
          system: system(), transcript: ai.text, schema: PMT.claude.SCHEMAS.highlights, token: task.token, onStatus: task.onStage,
          task: 'Find the ' + p.count + ' best self-contained moments for short-form video (TikTok, Reels, Shorts). Each one ' + minLen + ' to ' + maxLen + ' seconds, starts with a strong hook, makes sense without context and ends on a complete thought. No overlaps. Score each 0-100 for how likely it is to hold attention.' + (p.notes ? '\nLook especially for: ' + p.notes : '')
        });
        const clips = (res.data.clips || []).map(c => { const rg = range(ai.sentences, c.from_id, c.to_id); return rg ? { s: rg[0], e: rg[1], title: c.title, hook: c.hook, score: c.score, reason: c.reason } : null; }).filter(Boolean);
        return { clips, source: 'Claude' };
      }
      if (p.engine === 'ai' && !run.tr) PMT.emit('toast', { kind: 'info', text: tx('No transcript, so highlights were found by energy.') });
      const f = run.feat, off = f.offset || 0;
      const win = PMT.dsp.highlightWindows(f, { length: (minLen + maxLen) / 2, count: p.count, minGap: 5 });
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
      return { clips, source: 'energy' };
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

  /* ================================================================ metadata */
  T.register({
    id: 'metadata', name: 'Titles and description', category: 'ai', icon: 'tag',
    summary: 'Titles, description, tags, hashtags and thumbnail text from the transcript',
    keywords: ['youtube title', 'description', 'seo', 'tags', 'hashtags', 'thumbnail', 'caption text', 'social post', 'metadata'],
    needs: { transcript: true, ai: true }, preview: false, primary: false,
    analyzeLabel: 'Write them',
    analyzeHint: 'Titles, a description with chapters, tags and thumbnail text, written from what is said.',
    params: [
      { id: 'platform', label: 'For', type: 'seg', def: 'youtube', reanalyze: true, options: [{ v: 'youtube', label: 'YouTube' }, { v: 'shorts', label: 'Shorts and TikTok' }, { v: 'instagram', label: 'Instagram' }, { v: 'linkedin', label: 'LinkedIn' }] },
      { id: 'tone', label: 'Tone', type: 'seg', def: 'clear', reanalyze: true, options: [{ v: 'clear', label: 'Clear' }, { v: 'bold', label: 'Bold' }, { v: 'fun', label: 'Playful' }, { v: 'formal', label: 'Formal' }] },
      { id: 'chapters', label: 'Put chapters in the description', type: 'toggle', def: true, advanced: true }
    ],
    async analyze(run, task) {
      const p = run.p, words = run.tr.words;
      if (offline()) {
        await U.sleep(400);
        const kw = TR.keywords ? TR.keywords(words, 12) : [];
        return { titles: kw.slice(0, 3).map(k => k[0].toUpperCase() + k.slice(1) + ': ' + tx('what you need to know')), description: tx('Demo text made offline. Add an Anthropic API key in Settings > AI for real titles and descriptions.'), tags: kw, hashtags: kw.slice(0, 5).map(k => '#' + k.replace(/\s+/g, '')), thumbnail_text: kw.slice(0, 3).map(k => k.toUpperCase()) };
      }
      const ai = TR.forAI(words);
      const chaps = p.chapters && p.platform === 'youtube' ? (T.runs.chapters && T.runs.chapters.data && T.runs.chapters.data.chapters) : null;
      const res = await PMT.claude.ask({
        system: system(), transcript: ai.text, schema: PMT.claude.SCHEMAS.metadata, token: task.token, onStatus: task.onStage, effort: 'low',
        task: 'Write publishing text for ' + { youtube: 'YouTube', shorts: 'YouTube Shorts and TikTok', instagram: 'Instagram Reels', linkedin: 'LinkedIn' }[p.platform] + ' in the language of the transcript, tone: ' + p.tone + '. Give 5 title options (honest, specific, under 70 characters, no clickbait lies), one description (first two lines work as a hook; ' + (p.platform === 'youtube' ? 'then a short summary' : 'short') + '), 10-20 tags, 3-8 hashtags and 3 thumbnail texts of at most 4 words.' + (chaps && chaps.length ? '\nEnd the description with these chapters, one per line, unchanged:\n' + chaps.map(c => U.fmtYouTube(c.t) + ' ' + c.title).join('\n') : '')
      });
      return res.data;
    },
    plan() { return {}; },
    view(run) {
      if (!run.ready) return null;
      const d = run.data;
      const copy = (text) => async () => { await PMT.host.copy(text); PMT.emit('toast', { kind: 'good', text: tx('Copied.') }); };
      const block = (title, text, list) => ui.section(title, list || h('div.copytext', text), { actions: ui.button({ label: 'Copy', icon: 'copy', small: true, kind: 'ghost', onClick: copy(Array.isArray(text) ? text.join(title === 'Tags' ? ', ' : ' ') : text) }) });
      return h('div',
        ui.section('Titles', h('div.list', (d.titles || []).map(t => h('div.row', h('span.grow', t), ui.iconButton('copy', 'Copy this title', copy(t), { small: true }))))),
        block('Description', d.description),
        block('Tags', d.tags || [], h('div.chips', (d.tags || []).map(t => h('span.chip.static', t)))),
        block('Hashtags', d.hashtags || [], h('div.chips', (d.hashtags || []).map(t => h('span.chip.static', t)))),
        ui.section('Thumbnail text', h('div.list', (d.thumbnail_text || []).map(t => h('div.row', h('span.grow.t-subtitle', t), ui.iconButton('copy', 'Copy', copy(t), { small: true }))))));
    },
    afterAnalyze(run, ctx) { U.clear(ctx.viewBox); const v = this.view(run, ctx); if (v) ctx.viewBox.appendChild(v); }
  });
})(window);
