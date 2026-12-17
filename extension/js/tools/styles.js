/* Style presets: how each kind of video is usually cut. A style sets tool values and the
 * steps auto edit runs; anything the user changes on top is kept separately. */
(function (root) {
  'use strict';
  const PMT = root.PMT;

  const LIST = [
    {
      id: 'youtube', name: 'YouTube', icon: 'play', desc: 'Talking head, tight and natural',
      steps: ['silence', 'fillers', 'takes', 'zooms', 'chapters'],
      params: {
        silence: { sensitivity: 55, minSilence: 0.45, padBefore: 0.1, padAfter: 0.12, minKeep: 0.3 },
        fillers: { level: 'balanced' }, takes: { similarity: 60, keep: 'last' },
        zooms: { amount: 112, style: 'mix', every: 7, hold: 2.5 },
        captions: { mode: 'phrase', maxChars: 32, maxLines: 2, caseMode: 'as' }
      }
    },
    {
      id: 'shorts', name: 'Shorts and Reels', icon: 'shorts', desc: 'Very tight, punchy, vertical, big captions',
      steps: ['silence', 'fillers', 'takes', 'zooms', 'captions', 'reframe'],
      params: {
        silence: { sensitivity: 60, minSilence: 0.25, padBefore: 0.05, padAfter: 0.06, minKeep: 0.2, minSound: 0.08 },
        fillers: { level: 'aggressive' }, takes: { similarity: 55 },
        zooms: { amount: 120, style: 'jump', every: 3.5, hold: 1.6, sensitivity: 65 },
        captions: { mode: 'word', wordsPerCard: 2, maxChars: 16, maxLines: 1, caseMode: 'upper', stripPunct: true, linger: 0.05 },
        reframe: { aspect: '9x16' }, highlights: { minLen: 15, maxLen: 45, reframe: true }
      }
    },
    {
      id: 'cinematic', name: 'Cinematic', icon: 'video', desc: 'Unhurried, keeps breathing room and mood',
      steps: ['silence', 'takes', 'loudness', 'crossfades'],
      params: {
        silence: { sensitivity: 38, minSilence: 1.4, padBefore: 0.4, padAfter: 0.6, minKeep: 0.8 },
        fillers: { level: 'sounds' }, takes: { similarity: 70 },
        zooms: { amount: 106, style: 'smooth', every: 14, hold: 4, ramp: 1.2, interp: 'bezier' },
        captions: { mode: 'sentence', maxChars: 42, maxLines: 2, caseMode: 'as' },
        kenburns: { amount: 6, ease: true }, loudness: { target: -16 }
      }
    },
    {
      id: 'gaming', name: 'Gaming', icon: 'flash', desc: 'Energetic, keeps reactions, cuts downtime',
      steps: ['fillers', 'speedup', 'zooms', 'ducking'],
      params: {
        silence: { sensitivity: 50, minSilence: 0.6, padBefore: 0.12, padAfter: 0.2, minKeep: 0.4 },
        speedup: { speed: 4, minLen: 4, sensitivity: 50, keep: 0.5, audio: 'remove' },
        fillers: { level: 'sounds' },
        zooms: { amount: 118, style: 'jump', every: 5, hold: 1.8, sensitivity: 60 },
        captions: { mode: 'word', wordsPerCard: 2, maxChars: 18, maxLines: 1, caseMode: 'upper', stripPunct: true },
        ducking: { amount: -10 }
      }
    },
    {
      id: 'informative', name: 'Tutorial', icon: 'info', desc: 'Clear and tight, keeps every step',
      steps: ['silence', 'fillers', 'takes', 'zooms', 'chapters', 'captions'],
      params: {
        silence: { sensitivity: 52, minSilence: 0.5, padBefore: 0.12, padAfter: 0.15, minKeep: 0.3 },
        fillers: { level: 'balanced' }, takes: { similarity: 60 },
        zooms: { amount: 110, style: 'smooth', every: 9, hold: 3, ramp: 0.5 },
        captions: { mode: 'phrase', maxChars: 36, maxLines: 2 }, chapters: { minLen: 45 }
      }
    },
    {
      id: 'podcast', name: 'Podcast', icon: 'mic', desc: 'Conversational, natural pauses, multicam',
      steps: ['silence', 'fillers', 'loudness', 'chapters'],
      params: {
        silence: { sensitivity: 45, minSilence: 0.9, padBefore: 0.2, padAfter: 0.3, minKeep: 0.5 },
        fillers: { level: 'sounds' }, takes: { similarity: 70 },
        zooms: { amount: 110, style: 'jump', every: 10, hold: 3 },
        loudness: { target: -16 }, chapters: { minLen: 120 }
      }
    },
    {
      id: 'vlog', name: 'Vlog', icon: 'visual', desc: 'Lively and personal, quick cuts',
      steps: ['silence', 'fillers', 'takes', 'zooms', 'captions'],
      params: {
        silence: { sensitivity: 55, minSilence: 0.4, padBefore: 0.1, padAfter: 0.12, minKeep: 0.3 },
        fillers: { level: 'balanced' },
        zooms: { amount: 115, style: 'jump', every: 5, hold: 2 },
        captions: { mode: 'phrase', maxChars: 26, maxLines: 2 }
      }
    },
    {
      id: 'documentary', name: 'Documentary', icon: 'chat', desc: 'Interviews: complete thoughts, emotion kept',
      steps: ['silence', 'takes', 'loudness', 'crossfades'],
      params: {
        silence: { sensitivity: 40, minSilence: 1.1, padBefore: 0.3, padAfter: 0.45, minKeep: 0.6 },
        fillers: { level: 'sounds' }, takes: { similarity: 70 },
        zooms: { amount: 105, style: 'smooth', every: 15, hold: 5, ramp: 1.5 },
        captions: { mode: 'sentence', maxChars: 38, maxLines: 2 }, loudness: { target: -23 }
      }
    },
    {
      id: 'music', name: 'Music video', icon: 'music', desc: 'Cuts and markers on the beat',
      steps: ['beats'],
      params: { beats: { every: 2, result: 'markers' }, silence: { sensitivity: 30, minSilence: 2 } }
    },
    {
      id: 'event', name: 'Event recap', icon: 'star', desc: 'Best moments, cut to music',
      steps: ['beats'],
      params: { beats: { every: 4, result: 'markers' }, highlights: { count: 8, minLen: 8, maxLen: 20 } }
    },
    {
      id: 'corporate', name: 'Corporate', icon: 'project', desc: 'Polished and concise, clean sound',
      steps: ['silence', 'fillers', 'takes', 'loudness', 'captions'],
      params: {
        silence: { sensitivity: 50, minSilence: 0.6, padBefore: 0.15, padAfter: 0.2, minKeep: 0.4 },
        fillers: { level: 'balanced' }, takes: { similarity: 62 },
        zooms: { amount: 106, style: 'smooth', every: 12, hold: 4, ramp: 0.8 },
        captions: { mode: 'phrase', maxChars: 38, maxLines: 2 }, loudness: { target: -16 }
      }
    },
    {
      id: 'sports', name: 'Sports', icon: 'target', desc: 'Action peaks and crowd reactions',
      steps: ['loudness'],
      params: { highlights: { count: 10, minLen: 8, maxLen: 25 }, zooms: { amount: 115, style: 'jump', every: 6 } }
    }
  ];

  /* Built-in styles plus the user's own (Learn my style), rebuilt when those change. */
  let cache = null, cacheKey = null;
  function sync() {
    const own = (PMT.store && PMT.store.get('customStyles')) || [];
    const key = JSON.stringify(own);
    if (cache && key === cacheKey) return cache;
    const list = LIST.slice();
    for (const c of own) if (c && c.id && !LIST.some(x => x.id === c.id)) list.push(Object.assign({ icon: 'learn', desc: 'Learned from your edit', steps: [], params: {} }, c, { custom: true }));
    const byId = {};
    for (const x of list) byId[x.id] = x;
    cache = { list, byId }; cacheKey = key;
    return cache;
  }
  PMT.styles = {
    builtIn: LIST,
    /* a workflow can run under its own style without changing the one picked in the panel */
    override: null,
    get list() { return sync().list; },
    get byId() { return sync().byId; },
    current: () => { const c = sync(); return c.byId[PMT.styles.override || PMT.store.get('style')] || LIST[0]; }
  };
})(window);
