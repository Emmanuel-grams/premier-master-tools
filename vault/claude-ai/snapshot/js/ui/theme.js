/* Themes: EG Dark, Graphite, Midnight, Light, two high-contrast themes and one that
 * follows Premiere's own panel brightness. Derived colours are computed, never typed. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const U = PMT.util;
  const TH = PMT.theme = {};

  TH.THEMES = {
    dark: { name: 'Dark', window: '#151517', panel: '#1a1a1d', raised: '#242428', editor: '#111113', field: '#111113', line: '#26262a', border: '#35353b', text: '#e6e6ea', text2: '#a0a0aa', text3: '#74747e' },
    graphite: { name: 'Graphite', window: '#24252a', panel: '#292a30', raised: '#34353c', editor: '#1f2024', field: '#1f2024', line: '#36373e', border: '#45464f', text: '#e9e9ee', text2: '#adaeb8', text3: '#82838e' },
    midnight: { name: 'Midnight', window: '#000000', panel: '#08080a', raised: '#17171a', editor: '#000000', field: '#0c0c0e', line: '#1b1b1f', border: '#2b2b31', text: '#e6e6ea', text2: '#a0a0aa', text3: '#74747e' },
    light: { name: 'Light', light: true, window: '#eeeef1', panel: '#f6f6f8', raised: '#ffffff', editor: '#ffffff', field: '#ffffff', line: '#e0e0e5', border: '#d0d0d7', text: '#1d1d22', text2: '#5a5a64', text3: '#85858f' }
  };
  TH.ACCENTS = [
    { id: 'orange', name: 'Orange', hex: '#ff7a3d' }, { id: 'amber', name: 'Amber', hex: '#f5b53d' }, { id: 'green', name: 'Green', hex: '#4cc38a' },
    { id: 'teal', name: 'Teal', hex: '#35c0c4' }, { id: 'blue', name: 'Blue', hex: '#5b9dff' }, { id: 'violet', name: 'Violet', hex: '#a383ff' }, { id: 'rose', name: 'Rose', hex: '#ff6f9c' }
  ];
  TH.LIST = [
    { id: 'dark', name: 'Dark' }, { id: 'graphite', name: 'Graphite' }, { id: 'midnight', name: 'Midnight' }, { id: 'light', name: 'Light' },
    { id: 'premiere', name: 'Match Premiere' }, { id: 'contrast-dark', name: 'High contrast, dark' }, { id: 'contrast-light', name: 'High contrast, light' }
  ];
  const STATUS = {
    dark: { info: '#5b9dff', good: '#56c28a', warn: '#f0b13c', bad: '#ff6b5e' },
    light: { info: '#1a66d0', good: '#1f8a53', warn: '#b26a00', bad: '#cf3527' },
    hcDark: { info: '#7fd4ff', good: '#5cff8a', warn: '#ffe14d', bad: '#ff9a91' },
    hcLight: { info: '#003e9c', good: '#00571f', warn: '#6b3d00', bad: '#9b0000' },
    redgreen: { dark: { good: '#56b4e9', bad: '#ff8a3c', warn: '#f0e442', info: '#b9a7ff' }, light: { good: '#0072b2', bad: '#c24a00', warn: '#8a6d00', info: '#5a3fb5' } },
    blueyellow: { dark: { good: '#2fd0a5', bad: '#ff6b8a', warn: '#ffa9c6', info: '#d8d8e0' }, light: { good: '#00795c', bad: '#c2143f', warn: '#a33a6b', info: '#4a4a55' } }
  };

  const toHexByte = (n) => U.clamp(Math.round(n), 0, 255);
  function shade(hex, k) { const [r, g, b] = U.hexToRgb(hex); return U.rgbToHex(toHexByte(r * k), toHexByte(g * k), toHexByte(b * k)); }

  /* Build a palette from Premiere's panel colour so the panel sits in naturally. */
  function premierePalette() {
    const skin = PMT.host.skin;
    let bg = '#232323';
    try {
      const c = skin && skin.panelBackgroundColor && skin.panelBackgroundColor.color;
      if (c) bg = U.rgbToHex(c.red, c.green, c.blue);
    } catch (e) { /* default */ }
    const light = U.luminance(bg) > 0.4;
    if (light) return Object.assign({}, TH.THEMES.light, { name: 'Match Premiere', panel: bg, window: shade(bg, 0.95), raised: U.blend(bg, '#ffffff', 0.6), editor: U.blend(bg, '#ffffff', 0.8), field: U.blend(bg, '#ffffff', 0.85), line: shade(bg, 0.88), border: shade(bg, 0.8) });
    return {
      name: 'Match Premiere', panel: bg, window: shade(bg, 0.86), raised: U.blend(bg, '#ffffff', 0.07), editor: shade(bg, 0.78), field: shade(bg, 0.78),
      line: U.blend(bg, '#ffffff', 0.05), border: U.blend(bg, '#ffffff', 0.13), text: '#e6e6ea', text2: '#a8a8b0', text3: '#7c7c86'
    };
  }

  /* Compute every token for the chosen theme and accent. */
  TH.tokens = function (themeId, accentId, colorblind) {
    const accentBase = (TH.ACCENTS.find(a => a.id === accentId) || TH.ACCENTS[0]).hex;
    const hc = themeId === 'contrast-dark' || themeId === 'contrast-light';
    let t;
    if (hc) {
      const dark = themeId === 'contrast-dark';
      const bg = dark ? '#000000' : '#ffffff', fg = dark ? '#ffffff' : '#000000';
      t = { light: !dark, hc: true, window: bg, panel: bg, raised: bg, editor: bg, field: bg, line: dark ? '#c8c8c8' : '#303030', border: dark ? '#c8c8c8' : '#303030', text: fg, text2: fg, text3: dark ? '#d2d2d2' : '#2c2c2c' };
      Object.assign(t, dark ? STATUS.hcDark : STATUS.hcLight);
      let a = accentBase, steps = 0;
      while (U.contrast(a, bg) < 7 && steps < 30) { a = dark ? U.blend(a, '#ffffff', 0.12) : U.blend(a, '#000000', 0.12); steps++; }
      t.accent = a; t.accentHover = a; t.accentText = a;
      t.onAccent = U.contrast('#ffffff', a) >= U.contrast('#000000', a) ? '#ffffff' : '#000000';
      t.accentSoft = U.blend(bg, a, dark ? 0.34 : 0.22);
      t.hover = U.alpha(fg, 0.18); t.pressed = U.alpha(fg, 0.30); t.shadow = 'rgba(0,0,0,0)';
    } else {
      const base = themeId === 'premiere' ? premierePalette() : (TH.THEMES[themeId] || TH.THEMES.dark);
      t = Object.assign({}, base);
      t.light = !!base.light;
      Object.assign(t, t.light ? STATUS.light : STATUS.dark);
      const a = t.light ? shade(accentBase, 1 / 1.08) : accentBase;
      t.accent = a;
      t.accentHover = t.light ? shade(a, 1 / 1.08) : U.scaleValue(a, 1.12);
      t.onAccent = U.contrast('#ffffff', a) >= U.contrast('#17120f', a) ? '#ffffff' : '#17120f';
      let at = a, steps = 0;
      while (U.contrast(at, t.panel) < 4.5 && steps < 12) { at = t.light ? shade(at, 1 / 1.08) : U.scaleValue(at, 1.08); steps++; }
      t.accentText = at;
      t.accentSoft = U.alpha(a, t.light ? 0.12 : 0.16);
      t.hover = t.light ? 'rgba(0,0,0,.051)' : 'rgba(255,255,255,.059)';
      t.pressed = t.light ? 'rgba(0,0,0,.094)' : 'rgba(255,255,255,.102)';
      t.shadow = t.light ? 'rgba(20,20,30,.235)' : 'rgba(0,0,0,.667)';
    }
    if (colorblind && STATUS[colorblind] && !hc) Object.assign(t, STATUS[colorblind][t.light ? 'light' : 'dark']);
    t.selection = U.blend(t.field, t.accent, t.light ? 0.30 : 0.42);
    t.raisedHover = U.blend(t.raised, t.text, 0.07);
    t.borderHover = U.blend(t.border, t.text, 0.18);
    t.track = U.blend(t.panel, t.text, 0.16);
    t.knob = t.light ? t.accent : (hc ? t.text : '#e6e6ea');
    t.seg = U.blend(t.field, t.text, t.light ? 0.10 : 0.13);
    t.scroll = U.alpha(t.text, 0.18); t.scrollHover = U.alpha(t.text, 0.34);
    t.tabActive = t.light ? '#ffffff' : U.blend(t.window, '#ffffff', 0.085);
    t.cut = U.alpha(t.bad, t.light ? 0.22 : 0.30); t.cutLine = t.bad; t.keep = U.alpha(t.good, 0.22);
    for (const k of ['info', 'good', 'warn', 'bad']) t[k + 'Soft'] = U.alpha(t[k], t.light ? 0.10 : 0.14);
    return t;
  };

  const kebab = (s) => s.replace(/[A-Z]/g, m => '-' + m.toLowerCase());
  TH.current = null;

  TH.apply = function () {
    const ap = PMT.store.get('appearance');
    const theme = ap.theme === 'system' ? (root.matchMedia && root.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : ap.theme;
    const t = TH.tokens(theme, ap.accent, ap.colorblind);
    TH.current = t;
    const st = document.documentElement.style;
    for (const k of Object.keys(t)) if (typeof t[k] === 'string' && k !== 'name') st.setProperty('--' + kebab(k), t[k]);
    st.setProperty('color-scheme', t.light ? 'light' : 'dark');
    const de = document.documentElement;
    de.classList.toggle('hc', !!t.hc);
    de.classList.toggle('light', !!t.light);
    de.classList.toggle('less-motion', !!ap.reduceMotion);
    de.classList.toggle('strong-focus', !!ap.strongFocus);
    de.classList.toggle('large-targets', !!ap.largeTargets);
    /* density and target sizes */
    const compact = ap.density === 'compact';
    const big = !!ap.largeTargets;
    st.setProperty('--ctl-h', big ? '36px' : (compact ? '26px' : '30px'));
    st.setProperty('--row-h', compact ? '22px' : '26px');
    st.setProperty('--nav-h', big ? '40px' : (compact ? '30px' : '34px'));
    st.setProperty('--knob-size', big ? '22px' : '14px');
    st.setProperty('--scroll-w', big ? '20px' : '12px');
    st.setProperty('--focus-w', ap.strongFocus ? '3px' : '1px');
    /* typeface */
    const fonts = { eg: "'EG Tessel', 'Segoe UI', system-ui, sans-serif", system: "'Segoe UI', system-ui, -apple-system, sans-serif", readable: "Verdana, 'Segoe UI', sans-serif" };
    st.setProperty('--font', fonts[ap.font] || fonts.eg);
    /* scale of everything */
    const scale = U.clamp(Number(ap.scale) || 100, 70, 200) / 100;
    document.body.style.zoom = scale === 1 ? '' : String(scale);
    PMT.emit('theme:applied', t);
  };

  /* Cross-fade the whole window when the theme changes (restyle). */
  TH.restyle = function () {
    const ap = PMT.store.get('appearance');
    if (ap.reduceMotion) { TH.apply(); return; }
    document.body.animate ? document.body.animate([{ opacity: 0.6 }, { opacity: 1 }], { duration: 167, easing: 'linear' }) : null;
    TH.apply();
  };

  TH.init = function () {
    TH.apply();
    PMT.on('settings:changed', (c) => { if (c.path === '*' || String(c.path).startsWith('appearance')) TH.restyle(); });
    PMT.on('host:theme', () => { if (PMT.store.get('appearance.theme') === 'premiere') TH.apply(); });
    if (root.matchMedia) {
      try { root.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (PMT.store.get('appearance.theme') === 'system') TH.apply(); }); } catch (e) { /* old engines */ }
    }
  };
})(window);
