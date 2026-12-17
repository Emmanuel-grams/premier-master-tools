/* Transcript view: words as text, paragraphs at long pauses with timestamps.
 * Click a word to move Premiere's playhead there; drag or Shift+click to select;
 * Delete strikes the selection out (text-based editing), Backspace too; Ctrl+A selects all. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const h = U.h;

  PMT.transcriptView = function (opts = {}) {
    const el = h('div.transcript', { tabindex: '0', role: 'textbox', 'aria-readonly': 'true', 'aria-multiline': 'true', 'aria-label': PMT.tx('Transcript') });
    if (opts.tall) el.classList.add('tall');
    let words = [], spans = [], cut = new Set(), marks = new Map(), sel = null, anchor = -1, caret = -1, hits = [], hitIdx = -1;

    function render() {
      U.clear(el);
      spans = new Array(words.length);
      if (!words.length) { el.appendChild(h('div.dim', PMT.tx(opts.emptyText || 'No transcript yet.'))); return; }
      const frag = document.createDocumentFragment();
      let para = null;
      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        const gap = i ? w.s - words[i - 1].e : Infinity;
        if (!para || gap > (opts.paraGap || 1.6)) {
          para = h('p.para');
          const ts = h('span.ts', { dataset: { t: String(w.s) } }, U.fmtTime(w.s));
          para.appendChild(ts);
          frag.appendChild(para);
        } else para.appendChild(document.createTextNode(' '));
        const sp = document.createElement('span');
        sp.className = 'w';
        sp.dataset.i = i;
        sp.textContent = w.w;
        if (w.p != null && w.p < 0.5) { sp.classList.add('low'); sp.dataset.tip = PMT.tx('Not sure about this word ({p} %)', { p: Math.round(w.p * 100) }); }
        spans[i] = sp;
        para.appendChild(sp);
      }
      el.appendChild(frag);
      paint();
    }
    function paint() {
      for (let i = 0; i < spans.length; i++) {
        const sp = spans[i];
        if (!sp) continue;
        sp.classList.toggle('cut', cut.has(i));
        const m = marks.get(i);
        sp.classList.toggle('filler', m === 'filler');
        sp.classList.toggle('sel', !!sel && i >= sel[0] && i <= sel[1]);
      }
      hits.forEach((hh, k) => { for (let i = hh.i0; i <= hh.i1; i++) if (spans[i]) { spans[i].classList.add('hit'); spans[i].classList.toggle('cur', k === hitIdx); } });
    }
    function clearHits() { for (const hh of hits) for (let i = hh.i0; i <= hh.i1; i++) if (spans[i]) spans[i].classList.remove('hit', 'cur'); }

    const idxOf = (t) => { const w = t && t.closest ? t.closest('.w') : null; return w ? Number(w.dataset.i) : -1; };
    let down = false, moved = false;
    el.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const ts = e.target.closest('.ts');
      if (ts) { opts.onSeek && opts.onSeek(Number(ts.dataset.t)); return; }
      const i = idxOf(e.target);
      if (i < 0) return;
      e.preventDefault();
      el.focus();
      down = true; moved = false;
      if (e.shiftKey && anchor >= 0) setSel(anchor, i);
      else { anchor = i; setSel(i, i); }
      caret = i;
    });
    el.addEventListener('mouseover', (e) => {
      if (!down) return;
      const i = idxOf(e.target);
      if (i >= 0 && anchor >= 0) { moved = true; setSel(anchor, i); caret = i; }
    });
    const onUp = () => {
      if (!down) return;
      down = false;
      if (!moved && sel && sel[0] === sel[1] && opts.onSeek) opts.onSeek(words[sel[0]].s);
      if (opts.onSelect) opts.onSelect(sel);
    };
    document.addEventListener('mouseup', onUp);
    el.addEventListener('keydown', (e) => {
      if (!words.length) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel && opts.onDelete) { e.preventDefault(); opts.onDelete(sel.slice()); return; }
      if (e.key === 'a' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); anchor = 0; setSel(0, words.length - 1); opts.onSelect && opts.onSelect(sel); return; }
      if (e.key === 'Escape') { setSel(null); return; }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const step = e.key === 'ArrowRight' ? 1 : -1;
        caret = U.clamp((caret < 0 ? 0 : caret + step), 0, words.length - 1);
        if (e.shiftKey && anchor >= 0) setSel(anchor, caret); else { anchor = caret; setSel(caret, caret); }
        spans[caret] && spans[caret].scrollIntoView({ block: 'nearest' });
        opts.onSelect && opts.onSelect(sel);
      }
      if (e.key === 'Enter' && caret >= 0 && opts.onSeek) { e.preventDefault(); opts.onSeek(words[caret].s); }
    });
    function setSel(a, b) {
      if (a == null) { sel = null; paint(); return; }
      sel = [Math.min(a, b), Math.max(a, b)];
      paint();
    }

    return {
      el,
      destroy() { document.removeEventListener('mouseup', onUp); },
      setWords(w) { words = w || []; sel = null; anchor = -1; caret = -1; hits = []; hitIdx = -1; render(); },
      setCut(set) { cut = set || new Set(); paint(); },
      setMarks(map) { marks = map || new Map(); paint(); },
      selection: () => sel,
      clearSelection() { setSel(null); },
      search(q) {
        clearHits();
        hits = q ? PMT.transcript.search(words, q) : [];
        hitIdx = hits.length ? 0 : -1;
        paint();
        if (hitIdx >= 0 && spans[hits[0].i0]) spans[hits[0].i0].scrollIntoView({ block: 'center' });
        return hits.length;
      },
      nextHit(dir = 1) {
        if (!hits.length) return -1;
        clearHits();
        hitIdx = (hitIdx + dir + hits.length) % hits.length;
        paint();
        const hh = hits[hitIdx];
        if (spans[hh.i0]) spans[hh.i0].scrollIntoView({ block: 'center' });
        anchor = hh.i0; setSel(hh.i0, hh.i1); caret = hh.i1;
        return hitIdx;
      },
      hitInfo: () => ({ count: hits.length, index: hitIdx }),
      scrollToTime(t) { const i = words.findIndex(w => w.e >= t); if (i >= 0 && spans[i]) spans[i].scrollIntoView({ block: 'center' }); }
    };
  };
})(window);
