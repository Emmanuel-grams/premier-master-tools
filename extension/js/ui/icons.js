/* Icons drawn on a 16 px grid: 1.4 px strokes, round caps and joins, tinted by currentColor. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const P = {
    search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.4 10.4L14 14"/>',
    settings: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.6v1.8M8 12.6v1.8M1.6 8h1.8M12.6 8h1.8M3.5 3.5l1.3 1.3M11.2 11.2l1.3 1.3M3.5 12.5l1.3-1.3M11.2 4.8l1.3-1.3"/>',
    sliders: '<path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6"/><circle cx="10" cy="4.5" r="1.5"/><circle cx="6" cy="11.5" r="1.5"/>',
    home: '<path d="M2.5 7.2L8 2.5l5.5 4.7V13a.5.5 0 0 1-.5.5H9.5V10h-3v3.5H3a.5.5 0 0 1-.5-.5z"/>',
    cut: '<circle cx="4.5" cy="11.5" r="2"/><circle cx="11.5" cy="11.5" r="2"/><path d="M6 10L12 2.5M10 10L4 2.5"/>',
    audio: '<path d="M2 8h1.2M4.6 5v6M7 3v10M9.4 6v4M11.8 4.5v7M14 8h0"/>',
    text: '<path d="M3 3.5h10M8 3.5v9.5M6 13h4"/>',
    captions: '<rect x="1.8" y="3.5" width="12.4" height="9" rx="2"/><path d="M7 7.3a1.6 1.6 0 1 0 0 1.6M11.4 7.3a1.6 1.6 0 1 0 0 1.6"/>',
    visual: '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M2.5 11l3.2-3.2 2.6 2.6 1.6-1.6 3.6 3.6"/><circle cx="10.5" cy="6" r="1"/>',
    ai: '<path d="M8 1.8l1.4 3.9 3.9 1.4-3.9 1.4L8 12.4 6.6 8.5 2.7 7.1l3.9-1.4z"/><path d="M12.6 11.2l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6z"/>',
    project: '<path d="M1.8 4.5a1 1 0 0 1 1-1h3.3l1.5 1.5h5.6a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1z"/>',
    history: '<path d="M2.6 8a5.4 5.4 0 1 0 1.6-3.8"/><path d="M2.5 2.5v2.4h2.4M8 5v3.2l2.2 1.4"/>',
    star: '<path d="M8 2l1.8 3.8 4.1.5-3 2.9.8 4.1L8 11.3l-3.7 2 .8-4.1-3-2.9 4.1-.5z"/>',
    starFill: '<path d="M8 2l1.8 3.8 4.1.5-3 2.9.8 4.1L8 11.3l-3.7 2 .8-4.1-3-2.9 4.1-.5z" fill="currentColor"/>',
    left: '<path d="M10 3L5 8l5 5"/>', right: '<path d="M6 3l5 5-5 5"/>', down: '<path d="M3 6l5 5 5-5"/>', up: '<path d="M3 10l5-5 5 5"/>',
    close: '<path d="M4 4l8 8M12 4l-8 8"/>',
    check: '<path d="M3 8.5l3.2 3L13 4.5"/>',
    info: '<circle cx="8" cy="8" r="6"/><path d="M8 7.2V11M8 5v.1"/>',
    warn: '<path d="M8 2.2l6.2 11H1.8z"/><path d="M8 6.5v3M8 11.3v.1"/>',
    error: '<circle cx="8" cy="8" r="6"/><path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4"/>',
    good: '<circle cx="8" cy="8" r="6"/><path d="M5.2 8.2l2 1.9 3.6-3.8"/>',
    play: '<path d="M5 3.2v9.6L12.6 8z"/>',
    stop: '<rect x="4" y="4" width="8" height="8" rx="1.2"/>',
    more: '<path d="M3.5 8h.1M8 8h.1M12.5 8h.1" stroke-width="2"/>',
    plus: '<path d="M8 3v10M3 8h10"/>',
    add: '<path d="M8 3v10M3 8h10"/>',
    edit: '<path d="M10.5 2.8l2.7 2.7L6 12.7l-3.3.6.6-3.3z"/><path d="M9 4.3l2.7 2.7"/>',
    minus: '<path d="M3 8h10"/>',
    trash: '<path d="M2.8 4.2h10.4M6.2 4.2V2.8h3.6v1.4M4 4.2l.7 9h6.6l.7-9M6.6 6.8v4M9.4 6.8v4"/>',
    copy: '<rect x="5.2" y="5.2" width="8.3" height="8.3" rx="1.5"/><path d="M10.8 5V3.6a1 1 0 0 0-1-1H3.6a1 1 0 0 0-1 1v6.2a1 1 0 0 0 1 1H5"/>',
    save: '<path d="M8 2.5v7.5M4.8 7l3.2 3.2L11.2 7M2.8 12.8h10.4"/>',
    open: '<path d="M8 10.5V3M4.8 6.2L8 3l3.2 3.2M2.8 12.8h10.4"/>',
    refresh: '<path d="M13 4.5V7.8H9.7"/><path d="M12.6 7.6A5 5 0 1 0 11.8 11"/>',
    undo: '<path d="M4.5 3L2 5.5 4.5 8"/><path d="M2.2 5.5h7a4 4 0 0 1 0 8H6"/>',
    zoom: '<circle cx="7" cy="7" r="4.5"/><path d="M10.4 10.4L14 14M5 7h4M7 5v4"/>',
    music: '<path d="M6 12V3.5l7-1.3V10"/><circle cx="4.3" cy="12" r="1.7"/><circle cx="11.3" cy="10" r="1.7"/>',
    mic: '<rect x="5.8" y="1.8" width="4.4" height="7.6" rx="2.2"/><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2.2"/>',
    video: '<rect x="1.8" y="4" width="9" height="8" rx="1.5"/><path d="M10.8 7l3.4-2v6l-3.4-2"/>',
    marker: '<path d="M4 14V2.5h7.5l-1.8 3 1.8 3H4"/>',
    layers: '<path d="M8 2l6 3.2L8 8.4 2 5.2z"/><path d="M2 8l6 3.2L14 8M2 10.8L8 14l6-3.2"/>',
    beat: '<path d="M2 12.5h12"/><path d="M4 12.5V7M7 12.5V4M10 12.5V8.5M13 12.5V5.5"/>',
    silence: '<path d="M1.8 8h1M3.8 6v4M5.6 4.5v7"/><path d="M7.6 8h1.2" stroke-dasharray="1 1.4"/><path d="M10.4 5v6M12.2 6.5v3M14 8h.4"/>',
    filler: '<path d="M2.5 3.5h11a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H8l-3 2.5v-2.5H2.5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z"/><path d="M5 7.5h.1M8 7.5h.1M11 7.5h.1" stroke-width="1.8"/>',
    repeat: '<path d="M3 7V6a2 2 0 0 1 2-2h8M11 2l2 2-2 2M13 9v1a2 2 0 0 1-2 2H3M5 14l-2-2 2-2"/>',
    textedit: '<path d="M2.5 4h7M2.5 7.5h5M2.5 11h4"/><path d="M12 3v10M10.6 3h2.8M10.6 13h2.8"/>',
    scene: '<rect x="1.8" y="3" width="12.4" height="10" rx="1.5"/><path d="M8 2v12" stroke-dasharray="1.5 1.5"/>',
    shorts: '<rect x="4.5" y="1.8" width="7" height="12.4" rx="1.6"/><path d="M7.2 6.2v3.6L10 8z"/>',
    chapters: '<path d="M2.5 4h1M2.5 8h1M2.5 12h1M5.5 4h8M5.5 8h8M5.5 12h5"/>',
    tag: '<path d="M2.2 2.2h5.3l6.3 6.3-5.3 5.3-6.3-6.3z"/><circle cx="5" cy="5" r="1"/>',
    duck: '<path d="M1.5 5h4l2 5h2l2-5h3"/><path d="M8 13.5v-2"/>',
    loud: '<path d="M2.5 13.5V9M5.5 13.5V6.5M8.5 13.5V4M11.5 13.5V2.5"/><path d="M1.5 5.2h13" stroke-dasharray="1.2 1.6"/>',
    sfx: '<path d="M2 6.2h2.4L7.6 3.5v9L4.4 9.8H2z"/><path d="M10.2 5.6a3.4 3.4 0 0 1 0 4.8M12.2 3.6a6.2 6.2 0 0 1 0 8.8"/>',
    broll: '<rect x="1.8" y="4.8" width="9" height="7" rx="1.2"/><path d="M4.6 4.8V3.4a1 1 0 0 1 1-1h7.6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2.4"/>',
    reframe: '<path d="M4.5 1.8v9.7h9.7M1.8 4.5h9.7v9.7"/>',
    kenburns: '<rect x="1.8" y="3" width="12.4" height="10" rx="1.5"/><rect x="5" y="5.6" width="6" height="4.8" rx=".8"/>',
    jumpcut: '<rect x="1.8" y="4" width="5.4" height="8" rx="1"/><rect x="8.8" y="2.8" width="5.4" height="10.4" rx="1"/>',
    organize: '<path d="M2 3.5h4l1.2 1.3H14V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/><path d="M5 8.6h6M5 10.8h4"/>',
    export: '<path d="M8 2v8M5 5l3-3 3 3"/><path d="M3 9v3.5a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V9"/>',
    chat: '<path d="M2.5 3.5h11a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H8l-3 2.5v-2.5H2.5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z"/>',
    wand: '<path d="M2.5 13.5l8-8M9.2 4.2l2.6 2.6"/><path d="M12 1.8v2.4M10.8 3h2.4M13.8 6.2v1.6M13 7h1.6M5.6 2.2v1.6M4.8 3h1.6"/>',
    link: '<path d="M6.7 9.3l2.6-2.6M5.4 7.4L4 8.8a2.3 2.3 0 0 0 3.2 3.2l1.4-1.4M10.6 8.6L12 7.2A2.3 2.3 0 0 0 8.8 4L7.4 5.4"/>',
    external: '<path d="M9 2.5h4.5V7M13.5 2.5L7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3"/>',
    eye: '<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>',
    keyboard: '<rect x="1.5" y="4" width="13" height="8" rx="1.5"/><path d="M4 6.6h.1M6.4 6.6h.1M8.8 6.6h.1M11.2 6.6h.1M5 9.4h6"/>',
    palette: '<path d="M8 1.8a6.2 6.2 0 1 0 0 12.4c1 0 1.4-.6 1.2-1.4-.3-1 .2-1.8 1.3-1.8h1.6a2.2 2.2 0 0 0 2.1-2.2A6.4 6.4 0 0 0 8 1.8z"/><circle cx="5" cy="7" r=".8"/><circle cx="7.6" cy="4.6" r=".8"/><circle cx="10.6" cy="5.4" r=".8"/>',
    lock: '<rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2"/>',
    engine: '<rect x="4" y="4" width="8" height="8" rx="1.2"/><path d="M6.5 1.8V4M9.5 1.8V4M6.5 12v2.2M9.5 12v2.2M1.8 6.5H4M1.8 9.5H4M12 6.5h2.2M12 9.5h2.2"/>',
    data: '<ellipse cx="8" cy="3.8" rx="5.5" ry="2"/><path d="M2.5 3.8v8.4c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2V3.8M2.5 8c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2"/>',
    accessibility: '<circle cx="8" cy="2.8" r="1.2"/><path d="M3 5.2l5 1 5-1M8 6.2v3.3l-2.2 4.3M8 9.5l2.2 4.3"/>',
    presets: '<path d="M3 2.5h10v11l-5-3-5 3z"/>',
    target: '<circle cx="8" cy="8" r="5.8"/><circle cx="8" cy="8" r="2.6"/>',
    clock: '<circle cx="8" cy="8" r="5.8"/><path d="M8 4.6V8l2.3 1.5"/>',
    flash: '<path d="M9 1.8L3.5 9H8l-1 5.2L12.5 7H8z"/>',
    gaps: '<rect x="1.8" y="5" width="4" height="6" rx="1"/><rect x="10.2" y="5" width="4" height="6" rx="1"/><path d="M7.2 8h1.6"/>',
    frame: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M2.5 10.5l3-3 2.5 2.5L10.5 7l3 3"/>',
    help: '<circle cx="8" cy="8" r="6"/><path d="M6.2 6.2a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.6-.8 1.1v.4M8 11.3v.1"/>',
    image: '<rect x="2" y="2.5" width="12" height="11" rx="2"/><circle cx="5.8" cy="6.2" r="1.2"/><path d="M2.5 12l3.6-3.6 2.4 2.4 2-2 3 3"/>',
    clipboard: '<rect x="3" y="3" width="10" height="11" rx="1.6"/><path d="M6 3V2.2h4V3M5.5 7h5M5.5 9.5h3.5"/>',
    folder: '<path d="M1.8 4.2a1 1 0 0 1 1-1h3.4l1.5 1.6h5.5a1 1 0 0 1 1 1v6.9a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1z"/><path d="M1.8 6.6h12.4"/>',
    speed: '<path d="M2.5 3.5L7.5 8l-5 4.5zM8.5 3.5L13.5 8l-5 4.5z"/>',
    sync: '<path d="M2 5.5h1.2M4.2 3.8v3.4M6.4 2.8v5.4M8.6 4.2v2.6M10.8 3.4v4.2M13 5.5h1M2 11.5h1M4 9.8v3.4M6.2 8.8v5.4M8.4 10.2v2.6M10.6 9.4v4.2M12.8 11.5h1.2"/>',
    script: '<path d="M4 2.5h6.5L13 5v8.5H4z"/><path d="M10.5 2.5V5H13M6.2 7.5h4.6M6.2 9.8h4.6M6.2 12h2.6"/>',
    stack: '<rect x="4.5" y="1.8" width="7" height="12.4" rx="1.4"/><path d="M4.5 8h7"/>',
    ease: '<path d="M2 13.5C7 13.5 9 2.5 14 2.5"/><circle cx="2" cy="13.5" r=".6" fill="currentColor"/><circle cx="14" cy="2.5" r=".6" fill="currentColor"/>',
    bleep: '<path d="M2.5 6.2h2.2L8 3.5v9L4.7 9.8H2.5z"/><path d="M10.5 5.5l3.5 5M14 5.5l-3.5 5"/>',
    voice: '<rect x="6" y="2" width="4" height="7.5" rx="2"/><path d="M3.8 8a4.2 4.2 0 0 0 8.4 0M8 12.2V14"/><path d="M12.8 3.2l.9-.9M13.2 5.6h1.2"/>',
    fade: '<path d="M1.8 12.5L7 4.5h2l5.2 8"/><path d="M5.6 12.5h4.8"/>',
    workflow: '<rect x="1.8" y="2.5" width="4.4" height="3.4" rx="1"/><rect x="9.8" y="6.3" width="4.4" height="3.4" rx="1"/><rect x="1.8" y="10.1" width="4.4" height="3.4" rx="1"/><path d="M6.2 4.2h1.6a1 1 0 0 1 1 1v6.6a1 1 0 0 1-1 1H6.2M8.8 8h1"/>',
    queue: '<path d="M2.5 4h8M2.5 8h8M2.5 12h5"/><path d="M12 10.5l2 1.5-2 1.5z"/>',
    proxy: '<rect x="1.8" y="4" width="7.5" height="6" rx="1.2"/><rect x="9.6" y="8.5" width="4.6" height="3.5" rx=".9"/><path d="M9.3 7h2.6v1.5"/>',
    learn: '<path d="M1.8 6L8 3l6.2 3L8 9z"/><path d="M4.5 7.4v3.4c1.8 1.4 5.2 1.4 7 0V7.4M14.2 6v4"/>',
    shake: '<rect x="4" y="4" width="8" height="8" rx="1.5"/><path d="M1.8 6.5v3M14.2 6.5v3M2.8 4.5v7M13.2 4.5v7"/>',
    library: '<path d="M2.5 2.5v11M5.5 2.5v11M8.4 3.2l2.9 10.3"/><path d="M12.5 2.8l1.7 10.6"/>'
  };

  PMT.icon = function (name, size) {
    const s = size || 16;
    const body = P[name] || P.help;
    const span = document.createElement('span');
    span.className = 'ico';
    span.setAttribute('aria-hidden', 'true');
    span.style.display = 'inline-flex';
    span.innerHTML = '<svg width="' + s + '" height="' + s + '" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' + body + '</svg>';
    return span;
  };
  PMT.icon.names = Object.keys(P);

  /* The panel's mark (also drawn by tools/make_icons.py for the extension icons). */
  PMT.logo = function (size) {
    const s = size || 20;
    const span = document.createElement('span');
    span.className = 'brand-mark';
    span.setAttribute('aria-hidden', 'true');
    /* the Tessel M: an orange M cut into facets on a dark tile (same drawing as branding/icon.svg) */
    span.innerHTML = '<svg width="' + s + '" height="' + s + '" viewBox="0 0 512 512"><rect width="512" height="512" rx="116" fill="#17120f"/>' +
      '<rect x="10" y="10" width="492" height="492" rx="106" fill="none" stroke="#fff" stroke-opacity=".14" stroke-width="20"/>' +
      '<path d="M112 388V124H178L256 246L334 124H400V388H340V232L256 356L172 232V388Z" fill="#ff7a3d"/>' +
      '<path d="M112 388L178 124M400 388L334 124M172 232L256 246L340 232" fill="none" stroke="#17120f" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return span;
  };
})(window);
