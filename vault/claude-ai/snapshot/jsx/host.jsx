/*
 * Premier Master Tools - ExtendScript host (runs inside Premiere Pro).
 *
 * ExtendScript is ES3: no let/const, no arrow functions, no Array.indexOf,
 * no String.trim, no JSON (a small JSON implementation is included below),
 * and no trailing commas. Every public function lives in PMT.api and is
 * called through PMT.dispatch(name, jsonArgs), which always returns a JSON
 * string { ok, data } or { ok:false, error } so the panel never gets a raw
 * "EvalScript error".
 *
 * Long edits (razor, remove, ripple) run as a resumable job: jobStart builds
 * the work list, jobStep does as much as fits in a time budget and returns
 * progress, so the panel can show progress and stop between steps.
 */

/* ---------------------------------------------------------------- JSON -- */
if (typeof JSON !== 'object') { JSON = {}; }
(function () {
    var esc = /[\\\"\u0000-\u001f\u007f-\u009f\u00ad\u0600-\u0604\u070f\u17b4\u17b5\u200c-\u200f\u2028-\u202f\u2060-\u206f\ufeff\ufff0-\uffff]/g;
    var meta = { '\b': '\\b', '\t': '\\t', '\n': '\\n', '\f': '\\f', '\r': '\\r', '"': '\\"', '\\': '\\\\' };
    function quote(s) {
        esc.lastIndex = 0;
        return esc.test(s) ? '"' + s.replace(esc, function (a) {
            var c = meta[a];
            return typeof c === 'string' ? c : '\\u' + ('0000' + a.charCodeAt(0).toString(16)).slice(-4);
        }) + '"' : '"' + s + '"';
    }
    function str(v) {
        var i, k, parts, t = typeof v;
        if (v === null || t === 'undefined') { return 'null'; }
        if (t === 'number') { return isFinite(v) ? String(v) : 'null'; }
        if (t === 'boolean') { return String(v); }
        if (t === 'string') { return quote(v); }
        if (t === 'function') { return 'null'; }
        if (v instanceof Array) {
            parts = [];
            for (i = 0; i < v.length; i++) { parts.push(str(v[i])); }
            return '[' + parts.join(',') + ']';
        }
        parts = [];
        for (k in v) {
            if (v.hasOwnProperty(k) && typeof v[k] !== 'function' && typeof v[k] !== 'undefined') {
                parts.push(quote(k) + ':' + str(v[k]));
            }
        }
        return '{' + parts.join(',') + '}';
    }
    if (typeof JSON.stringify !== 'function') { JSON.stringify = function (v) { return str(v); }; }
    if (typeof JSON.parse !== 'function') {
        JSON.parse = function (text) {
            text = String(text);
            if (/^[\],:{}\s]*$/.test(text.replace(/\\(?:["\\\/bfnrt]|u[0-9a-fA-F]{4})/g, '@')
                .replace(/"[^"\\\n\r]*"|true|false|null|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?/g, ']')
                .replace(/(?:^|:|,)(?:\s*\[)+/g, ''))) {
                return eval('(' + text + ')');
            }
            throw new SyntaxError('Bad JSON');
        };
    }
}());

/* ---------------------------------------------------------------- core -- */
var PMT = (typeof PMT === 'object' && PMT) ? PMT : {};
PMT.VERSION = '1.0.0';
PMT.TICKS = 254016000000;
PMT.api = {};
PMT._job = null;

PMT.dispatch = function (name, argsJson) {
    var res;
    try {
        var fn = PMT.api[name];
        if (typeof fn !== 'function') { throw new Error('Unknown command: ' + name); }
        var args = (argsJson && argsJson.length) ? JSON.parse(argsJson) : {};
        var data = fn(args || {});
        res = { ok: true, data: (typeof data === 'undefined') ? null : data };
    } catch (e) {
        res = { ok: false, error: (e && e.message) ? e.message : String(e), line: (e && e.line) ? e.line : null, command: name };
    }
    return JSON.stringify(res);
};

/* ------------------------------------------------------------- helpers -- */
function _now() { return new Date().getTime(); }
function _has(arr, v) { if (!arr) { return false; } for (var i = 0; i < arr.length; i++) { if (arr[i] === v) { return true; } } return false; }
function _num(t) { return Number(t); }

function _seq() {
    if (!app.project) { throw new Error('No project is open.'); }
    var s = app.project.activeSequence;
    if (!s) { throw new Error('No sequence is open. Open a sequence in the Timeline first.'); }
    return s;
}
function _seqById(id) {
    var seqs = app.project.sequences;
    for (var i = 0; i < seqs.numSequences; i++) {
        if (seqs[i].sequenceID === id) { return seqs[i]; }
    }
    return null;
}
function _time(ticks) {
    var t = new Time();
    t.ticks = String(Math.round(Number(ticks)));
    return t;
}
function _ticks(timeObj) {
    if (timeObj === null || typeof timeObj === 'undefined') { return 0; }
    if (typeof timeObj === 'number') { return Math.round(timeObj * PMT.TICKS); }
    return Number(timeObj.ticks);
}
function _ft(seq) { return Number(seq.timebase); }
function _tracks(seq, kind) { return kind === 'video' ? seq.videoTracks : seq.audioTracks; }
function _isLocked(track) { try { return track.isLocked ? !!track.isLocked() : false; } catch (e) { return false; } }
function _isMuted(track) { try { return track.isMuted ? !!track.isMuted() : false; } catch (e) { return false; } }
function _isTargeted(track) { try { return track.isTargeted ? !!track.isTargeted() : true; } catch (e) { return true; } }

function _mediaPath(pi) {
    try { if (pi && pi.getMediaPath) { return pi.getMediaPath() || ''; } } catch (e) { }
    return '';
}
function _clipInfo(clip, index) {
    var pi = null;
    try { pi = clip.projectItem; } catch (e) { pi = null; }
    var speed = 1;
    try { if (clip.getSpeed) { speed = clip.getSpeed(); } } catch (e2) { speed = 1; }
    var disabled = false;
    try { disabled = !!clip.disabled; } catch (e3) { disabled = false; }
    return {
        i: index,
        name: clip.name,
        start: _ticks(clip.start),
        end: _ticks(clip.end),
        inPoint: _ticks(clip.inPoint),
        outPoint: _ticks(clip.outPoint),
        nodeId: pi ? pi.nodeId : null,
        mediaPath: _mediaPath(pi),
        speed: speed,
        disabled: disabled
    };
}
function _clipList(track) {
    var out = [];
    var clips = track.clips;
    for (var i = 0; i < clips.numItems; i++) {
        var c = clips[i];
        out.push({ i: i, start: _ticks(c.start), end: _ticks(c.end) });
    }
    return out;
}
function _trackSummary(seq, kind) {
    var tr = _tracks(seq, kind), out = [];
    for (var i = 0; i < tr.numTracks; i++) {
        var t = tr[i];
        out.push({ index: i, name: t.name, clips: t.clips.numItems, muted: _isMuted(t), locked: _isLocked(t), targeted: _isTargeted(t) });
    }
    return out;
}
function _pad(n, w) { var s = String(n); while (s.length < (w || 2)) { s = '0' + s; } return s; }

function _seqInfo(seq, withTracks) {
    var ft = _ft(seq);
    var settings = null;
    try { settings = seq.getSettings(); } catch (e) { settings = null; }
    var inT = 0, outT = 0, end = _num(seq.end);
    try { inT = _ticks(seq.getInPointAsTime()); outT = _ticks(seq.getOutPointAsTime()); } catch (e2) { inT = 0; outT = end; }
    var wa = null;
    try { if (seq.isWorkAreaEnabled && seq.isWorkAreaEnabled()) { wa = [_ticks(seq.getWorkAreaInPointAsTime()), _ticks(seq.getWorkAreaOutPointAsTime())]; } } catch (e3) { wa = null; }
    var info = {
        id: seq.sequenceID,
        name: seq.name,
        frameTicks: ft,
        fps: PMT.TICKS / ft,
        width: seq.frameSizeHorizontal,
        height: seq.frameSizeVertical,
        end: end,
        inPoint: inT,
        outPoint: outT,
        workArea: wa,
        zeroPoint: _num(seq.zeroPoint || 0),
        player: _ticks(seq.getPlayerPosition()),
        displayFormat: settings ? settings.videoDisplayFormat : null,
        audioRate: settings ? Number(settings.audioSampleRate ? (settings.audioSampleRate.seconds ? (1 / settings.audioSampleRate.seconds) : settings.audioSampleRate) : 48000) : 48000
    };
    if (withTracks) {
        info.video = _trackSummary(seq, 'video');
        info.audio = _trackSummary(seq, 'audio');
        var sel = [];
        try { sel = seq.getSelection(); } catch (e4) { sel = []; }
        info.selected = sel ? sel.length : 0;
    }
    return info;
}

function _fingerprint(seq) {
    var n = 0, i, tr;
    tr = seq.videoTracks; for (i = 0; i < tr.numTracks; i++) { n += tr[i].clips.numItems * (i + 1); }
    tr = seq.audioTracks; for (i = 0; i < tr.numTracks; i++) { n += tr[i].clips.numItems * (i + 101); }
    return seq.sequenceID + '|' + seq.end + '|' + n;
}

/* Project item lookup by nodeId (depth-first). */
function _findItem(nodeId, root) {
    root = root || app.project.rootItem;
    if (root.nodeId === nodeId) { return root; }
    if (!root.children) { return null; }
    for (var i = 0; i < root.children.numItems; i++) {
        var c = root.children[i];
        if (c.nodeId === nodeId) { return c; }
        if (c.type === ProjectItemType.BIN) {
            var f = _findItem(nodeId, c);
            if (f) { return f; }
        }
    }
    return null;
}
function _findItemByPath(path, root) {
    root = root || app.project.rootItem;
    if (!root.children) { return null; }
    var want = String(path).replace(/\\/g, '/').toLowerCase();
    for (var i = 0; i < root.children.numItems; i++) {
        var c = root.children[i];
        if (c.type === ProjectItemType.BIN) {
            var f = _findItemByPath(path, c);
            if (f) { return f; }
        } else {
            var p = _mediaPath(c).replace(/\\/g, '/').toLowerCase();
            if (p && p === want) { return c; }
        }
    }
    return null;
}
function _findOrMakeBin(name, parent) {
    parent = parent || app.project.rootItem;
    for (var i = 0; i < parent.children.numItems; i++) {
        var c = parent.children[i];
        if (c.type === ProjectItemType.BIN && c.name === name) { return c; }
    }
    parent.createBin(name);
    for (var j = 0; j < parent.children.numItems; j++) {
        var d = parent.children[j];
        if (d.type === ProjectItemType.BIN && d.name === name) { return d; }
    }
    return parent;
}

/* Call fn with each argument variant until one does not throw. */
function _tryVariants(fn, variants) {
    var lastErr = null;
    for (var i = 0; i < variants.length; i++) {
        try { return { ok: true, value: fn(variants[i]), variant: i }; } catch (e) { lastErr = e; }
    }
    return { ok: false, error: lastErr };
}

/* Progress events to the panel (optional; the job API reports progress anyway). */
PMT._send = function (type, data) {
    try {
        if (!PMT._plug) { PMT._plug = new ExternalObject('lib:PlugPlugExternalObject'); }
        var ev = new CSXSEvent();
        ev.type = type;
        ev.data = (typeof data === 'string') ? data : JSON.stringify(data);
        ev.dispatch();
    } catch (e) { }
};

/* ----------------------------------------------------------- timecode -- */
/* Display formats that use drop-frame timecode (29.97 DF and 59.94 DF). */
function _isDropFrame(fmt) { return fmt === 102 || fmt === 106; }

function _framesToTC(frames, fps, dropFrame) {
    var nominal = Math.round(fps);
    if (dropFrame) {
        var drop = Math.round(fps * 0.066666);
        var per10 = Math.round(fps * 600);
        var perMin = nominal * 60 - drop;
        var d = Math.floor(frames / per10);
        var m = frames % per10;
        if (m > drop) { frames += drop * 9 * d + drop * Math.floor((m - drop) / perMin); } else { frames += drop * 9 * d; }
    }
    var ff = frames % nominal;
    var ss = Math.floor(frames / nominal) % 60;
    var mm = Math.floor(frames / (nominal * 60)) % 60;
    var hh = Math.floor(frames / (nominal * 3600));
    return _pad(hh) + ':' + _pad(mm) + ':' + _pad(ss) + (dropFrame ? ';' : ':') + _pad(ff);
}

/* Timecode string for QE razor. Variants are tried once and the working one is remembered. */
PMT._tc = function (seq, ticks, variant) {
    var ft = _ft(seq);
    var fps = PMT.TICKS / ft;
    var fmt = null;
    try { fmt = seq.getSettings().videoDisplayFormat; } catch (e) { fmt = null; }
    var df = _isDropFrame(fmt);
    var zero = _num(seq.zeroPoint || 0);
    var frames = Math.round(ticks / ft);
    if (variant === 'manualZero') { frames = Math.round((ticks + zero) / ft); }
    if (variant === 'formatted' || variant === 'formattedZero') {
        var t = _time(variant === 'formattedZero' ? ticks + zero : ticks);
        var st = seq.getSettings();
        return t.getFormatted(st.videoFrameRate, st.videoDisplayFormat);
    }
    return _framesToTC(frames, fps, df);
};

function _qeSeq() {
    app.enableQE();
    var q = qe.project.getActiveSequence();
    if (!q) { throw new Error('Premiere did not give access to the timeline (QE). Click the Timeline once and try again.'); }
    return q;
}
function _qeTrack(q, kind, idx) { return kind === 'video' ? q.getVideoTrackAt(idx) : q.getAudioTrackAt(idx); }

function _clipStartsNear(track, ticks, eps) {
    var clips = track.clips;
    for (var i = 0; i < clips.numItems; i++) {
        if (Math.abs(_ticks(clips[i].start) - ticks) <= eps) { return true; }
    }
    return false;
}

/* Razor one track at one time; calibrates the timecode variant on first use. */
PMT._razorVariant = null;
PMT._razor = function (seq, q, kind, idx, ticks) {
    var eps = _ft(seq) / 2;
    var track = _tracks(seq, kind)[idx];
    var qt = _qeTrack(q, kind, idx);
    if (PMT._razorVariant) {
        qt.razor(PMT._tc(seq, ticks, PMT._razorVariant));
        return true;
    }
    var variants = ['manual'];
    if (_num(seq.zeroPoint || 0) > 0) { variants.push('manualZero'); }
    variants.push('formatted');
    if (_num(seq.zeroPoint || 0) > 0) { variants.push('formattedZero'); }
    for (var v = 0; v < variants.length; v++) {
        try { qt.razor(PMT._tc(seq, ticks, variants[v])); } catch (e) { continue; }
        if (_clipStartsNear(track, ticks, eps)) { PMT._razorVariant = variants[v]; return true; }
    }
    throw new Error("Premiere didn't cut the timeline where expected. Try the XML cut method in Settings > Editing.");
};

/* ------------------------------------------------------------------ API -- */
PMT.api.ping = function () {
    var ap = '', docs = '';
    try { ap = String(app.path); } catch (e) { }
    try { docs = Folder.myDocuments.fsName; } catch (e2) { }
    return { version: PMT.VERSION, app: app.version, build: app.build, os: $.os, qe: (typeof qe !== 'undefined'), appPath: ap, documents: docs };
};

PMT.api.context = function () {
    var out = { app: { version: app.version, os: $.os }, project: null, sequence: null };
    if (!app.project) { return out; }
    out.project = { name: app.project.name, path: app.project.path, sequences: app.project.sequences.numSequences };
    var seq = app.project.activeSequence;
    if (seq) { out.sequence = _seqInfo(seq, true); out.sequence.fingerprint = _fingerprint(seq); }
    return out;
};

PMT.api.fingerprint = function () {
    var seq = app.project ? app.project.activeSequence : null;
    return seq ? _fingerprint(seq) : '';
};

PMT.api.sequences = function () {
    var out = [], seqs = app.project.sequences;
    for (var i = 0; i < seqs.numSequences; i++) { out.push({ id: seqs[i].sequenceID, name: seqs[i].name }); }
    return out;
};

PMT.api.openSequence = function (a) {
    var s = _seqById(a.id);
    if (!s) { throw new Error("That sequence isn't in the project any more."); }
    app.project.openSequence(s.sequenceID);
    return _seqInfo(s, false);
};

PMT.api.duplicate = function (a) {
    var seq = a.id ? _seqById(a.id) : _seq();
    if (!seq) { throw new Error("That sequence isn't in the project any more."); }
    var before = {}, seqs = app.project.sequences, i;
    for (i = 0; i < seqs.numSequences; i++) { before[seqs[i].sequenceID] = true; }
    seq.clone();
    var copy = null;
    seqs = app.project.sequences;
    for (i = 0; i < seqs.numSequences; i++) { if (!before[seqs[i].sequenceID]) { copy = seqs[i]; } }
    if (!copy) { throw new Error("Premiere couldn't duplicate the sequence."); }
    if (a.name) { try { copy.name = a.name; } catch (e) { } }
    app.project.openSequence(copy.sequenceID);
    return _seqInfo(copy, false);
};

PMT.api.deleteSequence = function (a) {
    var s = _seqById(a.id);
    if (!s) { return false; }
    return app.project.deleteSequence(s);
};

PMT.api.setPlayer = function (a) {
    var seq = _seq();
    seq.setPlayerPosition(String(Math.round(a.ticks)));
    return true;
};

PMT.api.setInOut = function (a) {
    var seq = _seq();
    var r1 = _tryVariants(function (v) { seq.setInPoint(v); return true; }, [String(Math.round(a.inTicks)), a.inTicks / PMT.TICKS]);
    var r2 = _tryVariants(function (v) { seq.setOutPoint(v); return true; }, [String(Math.round(a.outTicks)), a.outTicks / PMT.TICKS]);
    return r1.ok && r2.ok;
};

PMT.api.clips = function (a) {
    var seq = _seq();
    var track = _tracks(seq, a.kind || 'video')[a.index || 0];
    if (!track) { throw new Error('That track does not exist.'); }
    var out = [], clips = track.clips;
    for (var i = 0; i < clips.numItems; i++) { out.push(_clipInfo(clips[i], i)); }
    return out;
};

PMT.api.selection = function () {
    var seq = _seq();
    var sel = seq.getSelection(), out = [];
    for (var i = 0; i < sel.length; i++) {
        var c = sel[i];
        var info = _clipInfo(c, i);
        info.kind = (c.mediaType === 'Audio') ? 'audio' : 'video';
        out.push(info);
    }
    return out;
};

/* ---------------------------------------------------------- audio render -- */
PMT._findWavPreset = function () {
    var bases = [];
    try { if (app.path) { bases.push(String(app.path)); } } catch (e) { }
    try { bases.push(Folder.startup.fsName); } catch (e2) { }
    var rel = [
        'Settings/EncoderPresets/WAV_Mono_16bit_16kHz.epr',
        'Settings/EncoderPresets/Wave48mono16.epr',
        'MediaIO/systempresets/3F3F3F3F_57415645/Waveform Audio 48kHz 16-bit.epr'
    ];
    var b, r, f;
    for (b = 0; b < bases.length; b++) {
        for (r = 0; r < rel.length; r++) {
            f = new File(bases[b] + '/' + rel[r]);
            if (f.exists) { return f.fsName; }
            f = new File(bases[b] + '/../' + rel[r]);
            if (f.exists) { return f.fsName; }
        }
    }
    /* Last resort: look through the presets folders for any WAV preset. */
    function scan(folder, depth) {
        if (!folder.exists || depth > 4) { return null; }
        var list = folder.getFiles();
        for (var i = 0; i < list.length; i++) {
            var it = list[i];
            if (it instanceof Folder) { var x = scan(it, depth + 1); if (x) { return x; } }
            else if (/\.epr$/i.test(it.name) && /(wav|wave)/i.test(it.name)) { return it.fsName; }
        }
        return null;
    }
    for (b = 0; b < bases.length; b++) {
        var hit = scan(new Folder(bases[b] + '/Settings'), 0) || scan(new Folder(bases[b] + '/MediaIO'), 0);
        if (hit) { return hit; }
    }
    return null;
};

PMT.api.findWavPreset = function () { return PMT._findWavPreset(); };

/*
 * Render the sequence mix to a WAV file for analysis.
 * a.path: output file; a.range: 'entire' | 'inout' | 'workarea';
 * a.tracks: audio track indices to hear (others muted during the render) or null for the normal mix.
 */
PMT.api.renderAudio = function (a) {
    var seq = _seq();
    var preset = a.preset || PMT._findWavPreset();
    if (!preset || !(new File(preset)).exists) {
        throw new Error("Couldn't find a WAV export preset in Premiere's folder. Choose one in Settings > Engines.");
    }
    var range = a.range === 'inout' ? 1 : (a.range === 'workarea' ? 2 : 0);
    var restore = [];
    var at = seq.audioTracks, i;
    if (a.tracks && a.tracks.length) {
        for (i = 0; i < at.numTracks; i++) {
            restore.push([i, _isMuted(at[i]) ? 1 : 0]);
            try { at[i].setMute(_has(a.tracks, i) ? 0 : 1); } catch (e) { }
        }
    }
    var out = new File(a.path);
    if (out.exists) { out.remove(); }
    var result = null;
    try {
        result = seq.exportAsMediaDirect(out.fsName, preset, range);
    } finally {
        for (i = 0; i < restore.length; i++) { try { at[restore[i][0]].setMute(restore[i][1]); } catch (e2) { } }
    }
    out = new File(a.path);
    if (!out.exists || out.length < 44) {
        throw new Error("Premiere didn't write the audio for analysis. " + (result ? String(result) : 'Check that the sequence has audio.'));
    }
    var offset = 0;
    if (range === 1) { offset = _ticks(seq.getInPointAsTime()); }
    if (range === 2) { try { offset = _ticks(seq.getWorkAreaInPointAsTime()); } catch (e3) { offset = 0; } }
    return { path: out.fsName, offsetTicks: offset, preset: preset, end: _num(seq.end) };
};

/* ------------------------------------------------------------ cut jobs -- */
/*
 * a.type: 'cut' | 'razor'
 * a.ranges: [[startTicks, endTicks], ...] sorted, merged, frame aligned (cut jobs)
 * a.times:  [ticks, ...] (razor jobs)
 * a.mode:   'ripple' | 'lift' | 'disable' | 'label'
 * a.video / a.audio: track indices to edit (locked tracks are always skipped)
 */
PMT.api.jobStart = function (a) {
    var seq = _seq();
    var ft = _ft(seq), eps = ft / 2;
    var job = {
        type: a.type || 'cut', seqId: seq.sequenceID, mode: a.mode || 'ripple', label: (typeof a.label === 'number') ? a.label : 1,
        ranges: a.ranges || [], video: a.video || [], audio: a.audio || [],
        phase: 'razor', razor: [], ri: 0, removals: [], mi: 0, moves: [], vi: 0, moveMode: null,
        stats: { razors: 0, removed: 0, moved: 0, skipped: 0 }, eps: eps, started: _now()
    };
    var times = [], i, k;
    if (job.type === 'razor') {
        times = (a.times || []).slice(0);
    } else {
        for (i = 0; i < job.ranges.length; i++) { times.push(job.ranges[i][0]); times.push(job.ranges[i][1]); }
    }
    times.sort(function (x, y) { return x - y; });
    var uniq = [];
    for (i = 0; i < times.length; i++) { if (!uniq.length || times[i] - uniq[uniq.length - 1] > eps) { uniq.push(times[i]); } }

    var kinds = ['video', 'audio'];
    for (k = 0; k < 2; k++) {
        var kind = kinds[k], list = kind === 'video' ? job.video : job.audio, tr = _tracks(seq, kind);
        for (var t = 0; t < list.length; t++) {
            var idx = list[t];
            if (idx >= tr.numTracks || _isLocked(tr[idx])) { continue; }
            var spans = _clipList(tr[idx]), p = 0;
            for (i = 0; i < uniq.length; i++) {
                var b = uniq[i];
                while (p < spans.length && spans[p].end <= b + eps) { p++; }
                if (p < spans.length && spans[p].start < b - eps && spans[p].end > b + eps) { job.razor.push([kind, idx, b]); }
            }
        }
    }
    job.total = job.razor.length;
    PMT._job = job;
    return { razors: job.razor.length, boundaries: uniq.length };
};

function _rangeIndexContaining(ranges, s, e, eps) {
    /* binary search for a range that fully contains [s, e] */
    var lo = 0, hi = ranges.length - 1;
    while (lo <= hi) {
        var mid = (lo + hi) >> 1, r = ranges[mid];
        if (r[1] < e - eps) { lo = mid + 1; } else if (r[0] > s + eps) { hi = mid - 1; } else {
            return (s >= r[0] - eps && e <= r[1] + eps) ? mid : -1;
        }
    }
    return -1;
}
function _shiftBefore(ranges, t, eps) {
    var total = 0;
    for (var i = 0; i < ranges.length; i++) {
        if (ranges[i][1] <= t + eps) { total += ranges[i][1] - ranges[i][0]; } else { break; }
    }
    return total;
}
function _clipAt(track, hintIndex, startTicks, eps) {
    var clips = track.clips;
    if (hintIndex < clips.numItems && Math.abs(_ticks(clips[hintIndex].start) - startTicks) <= eps) { return clips[hintIndex]; }
    for (var i = 0; i < clips.numItems; i++) { if (Math.abs(_ticks(clips[i].start) - startTicks) <= eps) { return clips[i]; } }
    return null;
}

PMT.api.jobStep = function (a) {
    var job = PMT._job;
    if (!job) { throw new Error('No edit is running.'); }
    var seq = _seq();
    if (seq.sequenceID !== job.seqId) {
        var s2 = _seqById(job.seqId);
        if (!s2) { PMT._job = null; throw new Error('The sequence being edited was closed or deleted.'); }
        app.project.openSequence(job.seqId);
        seq = _seq();
    }
    var deadline = _now() + (a.budget || 1200);
    var eps = job.eps, item, track, clip, i;

    if (job.phase === 'razor') {
        if (job.ri === 0) { PMT._razorVariant = null; }
        var q = _qeSeq();
        while (job.ri < job.razor.length && _now() < deadline) {
            item = job.razor[job.ri];
            PMT._razor(seq, q, item[0], item[1], item[2]);
            job.ri++; job.stats.razors++;
        }
        if (job.ri >= job.razor.length) { job.phase = (job.type === 'razor') ? 'done' : 'collect'; }
        return PMT._jobStatus();
    }

    if (job.phase === 'collect') {
        var kinds = ['video', 'audio'];
        for (var k = 0; k < 2; k++) {
            var list = kinds[k] === 'video' ? job.video : job.audio, tr = _tracks(seq, kinds[k]);
            for (var t = 0; t < list.length; t++) {
                var idx = list[t];
                if (idx >= tr.numTracks || _isLocked(tr[idx])) { continue; }
                var clips = tr[idx].clips;
                for (i = clips.numItems - 1; i >= 0; i--) {
                    var cs = _ticks(clips[i].start), ce = _ticks(clips[i].end);
                    if (_rangeIndexContaining(job.ranges, cs, ce, eps) >= 0) { job.removals.push([kinds[k], idx, i, cs]); }
                }
            }
        }
        job.phase = 'remove';
        job.total = job.removals.length;
        return PMT._jobStatus();
    }

    if (job.phase === 'remove') {
        while (job.mi < job.removals.length && _now() < deadline) {
            item = job.removals[job.mi];
            track = _tracks(seq, item[0])[item[1]];
            clip = _clipAt(track, item[2], item[3], eps);
            if (clip) {
                if (job.mode === 'disable') { clip.disabled = true; }
                else if (job.mode === 'label') { try { clip.setColorLabel(job.label); } catch (e) { clip.disabled = true; } }
                else { clip.remove(false, true); }
                job.stats.removed++;
            } else { job.stats.skipped++; }
            job.mi++;
        }
        if (job.mi >= job.removals.length) { job.phase = (job.mode === 'ripple') ? 'shiftCollect' : 'done'; }
        return PMT._jobStatus();
    }

    if (job.phase === 'shiftCollect') {
        var kinds2 = ['video', 'audio'];
        for (var k2 = 0; k2 < 2; k2++) {
            var list2 = kinds2[k2] === 'video' ? job.video : job.audio, tr2 = _tracks(seq, kinds2[k2]);
            for (var t2 = 0; t2 < list2.length; t2++) {
                var idx2 = list2[t2];
                if (idx2 >= tr2.numTracks || _isLocked(tr2[idx2])) { continue; }
                var clips2 = tr2[idx2].clips;
                for (i = 0; i < clips2.numItems; i++) {
                    var st = _ticks(clips2[i].start);
                    var sh = _shiftBefore(job.ranges, st, eps);
                    if (sh > 0) { job.moves.push([kinds2[k2], idx2, i, st, st - sh]); }
                }
            }
        }
        job.moves.sort(function (x, y) { return x[3] - y[3]; });
        job.phase = 'shift';
        job.total = job.moves.length;
        return PMT._jobStatus();
    }

    if (job.phase === 'shift') {
        while (job.vi < job.moves.length && _now() < deadline) {
            item = job.moves[job.vi];
            track = _tracks(seq, item[0])[item[1]];
            var target = item[4];
            clip = _clipAt(track, item[2], item[3], eps);
            if (!clip) {
                /* Already moved together with a linked clip? */
                if (_clipAt(track, item[2], target, eps)) { job.vi++; continue; }
                job.stats.skipped++; job.vi++; continue;
            }
            var before = _ticks(clip.start);
            if (Math.abs(before - target) <= eps) { job.vi++; continue; }
            if (job.moveMode === 'absolute') {
                clip.move(_time(target));
            } else {
                clip.move(_time(target - before));
                if (!job.moveMode) {
                    var after = _ticks(clip.start);
                    if (Math.abs(after - target) <= eps) { job.moveMode = 'relative'; }
                    else {
                        /* The host treats move() as absolute: put it where it belongs. */
                        clip.move(_time(target));
                        if (Math.abs(_ticks(clip.start) - target) <= eps) { job.moveMode = 'absolute'; }
                        else { throw new Error("Premiere didn't move clips as expected. The copy is cut but has gaps; use Close gaps or the XML cut method."); }
                    }
                }
            }
            job.stats.moved++;
            job.vi++;
        }
        if (job.vi >= job.moves.length) { job.phase = 'done'; }
        return PMT._jobStatus();
    }
    return PMT._jobStatus();
};

PMT._jobStatus = function () {
    var j = PMT._job;
    if (!j) { return { phase: 'none', finished: true }; }
    var done = j.phase === 'razor' ? j.ri : (j.phase === 'remove' ? j.mi : (j.phase === 'shift' ? j.vi : j.total));
    var st = { phase: j.phase, done: done, total: j.total, finished: j.phase === 'done', stats: j.stats, ms: _now() - j.started };
    if (j.phase === 'done') { PMT._job = null; }
    return st;
};

PMT.api.jobCancel = function () { PMT._job = null; return true; };

/* Multicam: after a razor job on the camera tracks, show one angle per segment. */
PMT.api.applyAngles = function (a) {
    var seq = _seq();
    var sw = a.switches || []; /* [[ticks, trackIndex], ...] sorted */
    var cams = a.cameras || [];
    var removeMode = a.mode === 'remove';
    var count = 0, eps = _ft(seq) / 2;
    function angleAt(t) {
        var lo = 0, hi = sw.length - 1, ans = sw.length ? sw[0][1] : -1;
        while (lo <= hi) { var m = (lo + hi) >> 1; if (sw[m][0] <= t + eps) { ans = sw[m][1]; lo = m + 1; } else { hi = m - 1; } }
        return ans;
    }
    for (var c = 0; c < cams.length; c++) {
        var tr = seq.videoTracks[cams[c]];
        if (!tr || _isLocked(tr)) { continue; }
        var clips = tr.clips, kill = [];
        for (var i = 0; i < clips.numItems; i++) {
            var cl = clips[i];
            var mid = (_ticks(cl.start) + _ticks(cl.end)) / 2;
            var want = angleAt(mid) === cams[c];
            if (removeMode) { if (!want) { kill.push(i); } }
            else { cl.disabled = !want; count++; }
        }
        for (var k = kill.length - 1; k >= 0; k--) { clips[kill[k]].remove(false, true); count++; }
    }
    return { changed: count };
};

/* -------------------------------------------------------- components -- */
var NAMES_SCALE = ['Scale', 'Skalierung', '\u00c9chelle', 'Escala', 'Scala', '\u041c\u0430\u0441\u0448\u0442\u0430\u0431', '\u62e1\u5927\u30fb\u7e2e\u5c0f', '\u7f29\u653e', '\ud06c\uae30 \uc870\uc815'];
var NAMES_POSITION = ['Position', 'Posici\u00f3n', 'Posizione', 'Posi\u00e7\u00e3o', '\u041f\u043e\u043b\u043e\u0436\u0435\u043d\u0438\u0435', '\u4f4d\u7f6e', '\uc704\uce58'];
var NAMES_LEVEL = ['Level', 'Pegel', 'Niveau', 'Nivel', 'Livello', 'N\u00edvel', '\u0423\u0440\u043e\u0432\u0435\u043d\u044c', '\u30ec\u30d9\u30eb', '\u7ea7\u522b', '\ub808\ubca8'];

function _component(clip, matchNames, displayNames, fallbackIndex) {
    var comps = clip.components;
    var i, c;
    for (i = 0; i < comps.numItems; i++) {
        c = comps[i];
        if (_has(matchNames, c.matchName) || _has(displayNames, c.displayName)) { return c; }
    }
    if (typeof fallbackIndex === 'number' && fallbackIndex < comps.numItems) { return comps[fallbackIndex]; }
    return null;
}
function _param(comp, names, fallbackIndex) {
    if (!comp) { return null; }
    var props = comp.properties;
    for (var i = 0; i < props.numItems; i++) { if (_has(names, props[i].displayName)) { return props[i]; } }
    if (typeof fallbackIndex === 'number' && fallbackIndex < props.numItems) { return props[fallbackIndex]; }
    return null;
}
function _motion(clip) { return _component(clip, ['AE.ADBE Motion'], ['Motion', 'Bewegung', 'Trajectoire', 'Movimiento', 'Movimento', '\u0414\u0432\u0438\u0436\u0435\u043d\u0438\u0435', '\u30e2\u30fc\u30b7\u30e7\u30f3', '\u8fd0\u52a8', '\ubaa8\uc158'], null); }
function _scaleParam(clip) { return _param(_motion(clip), NAMES_SCALE, 1); }
function _positionParam(clip) { return _param(_motion(clip), NAMES_POSITION, 0); }
function _levelParam(clip) {
    var comp = _component(clip, ['audio_volume', 'Internal Volume Stereo', 'Internal Volume Mono'], ['Volume', 'Lautst\u00e4rke', 'Volumen', 'Volume'], 0);
    return _param(comp, NAMES_LEVEL, 1);
}

/* Keyframe times are in the clip's media time. */
function _mediaTicks(clip, seqTicks) {
    var sp = 1;
    try { if (clip.getSpeed) { sp = Math.abs(clip.getSpeed()) || 1; } } catch (e) { sp = 1; }
    return _ticks(clip.inPoint) + (seqTicks - _ticks(clip.start)) * sp;
}
function _addKey(param, ticks, value) {
    var t = _time(ticks), secs = ticks / PMT.TICKS;
    var r = _tryVariants(function (v) { param.addKey(v); param.setValueAtKey(v, value, true); return v; }, [t, secs]);
    if (!r.ok) { throw r.error; }
    return r.value;
}
function _setInterp(param, keyTime, mode) {
    try { param.setInterpolationTypeAtKey(keyTime, mode, true); } catch (e) { }
}
function _clipCovering(track, ticks, eps) {
    var clips = track.clips;
    for (var i = 0; i < clips.numItems; i++) {
        var s = _ticks(clips[i].start), e = _ticks(clips[i].end);
        if (s <= ticks + eps && e > ticks + eps) { return clips[i]; }
    }
    return null;
}
function _dbToLevel(db) { return Math.pow(10, (db - 15) / 20); }

/*
 * Punch-in zooms.
 * a.track: video track index; a.items: [{s, e, scale (percent of current), mode:'jump'|'smooth', ramp (ticks)}]
 * a.interp: 'bezier' | 'linear' | 'hold'
 */
PMT.api.zoom = function (a) {
    var seq = _seq();
    var track = seq.videoTracks[a.track || 0];
    if (!track) { throw new Error('That video track does not exist.'); }
    if (_isLocked(track)) { throw new Error('V' + ((a.track || 0) + 1) + ' is locked. Unlock it to add zooms.'); }
    var eps = _ft(seq) / 2;
    var items = a.items || [];
    var interp = a.interp === 'linear' ? 0 : (a.interp === 'hold' ? 4 : 5);
    var done = 0, skipped = 0, q = null, i;

    for (i = 0; i < items.length; i++) {
        var it = items[i];
        if ((it.mode || 'jump') === 'jump') {
            if (!q) { q = _qeSeq(); PMT._razorVariant = PMT._razorVariant || null; }
            var c0 = _clipCovering(track, it.s, eps);
            if (c0 && _ticks(c0.start) < it.s - eps) { PMT._razor(seq, q, 'video', a.track || 0, it.s); }
            var c1 = _clipCovering(track, it.e - eps * 2, eps);
            if (c1 && _ticks(c1.end) > it.e + eps) { PMT._razor(seq, q, 'video', a.track || 0, it.e); }
            var clips = track.clips;
            var hit = false;
            for (var k = 0; k < clips.numItems; k++) {
                var cl = clips[k];
                var cs = _ticks(cl.start), ce = _ticks(cl.end);
                if (cs >= it.s - eps && ce <= it.e + eps) {
                    var sp = _scaleParam(cl);
                    if (!sp) { continue; }
                    if (sp.isTimeVarying && sp.isTimeVarying()) {
                        var mt = _mediaTicks(cl, cs);
                        var base = 100;
                        try { base = sp.getValueAtTime(_time(mt)); } catch (e) { base = 100; }
                        _addKey(sp, mt, base * it.scale / 100);
                    } else {
                        var cur = 100;
                        try { cur = sp.getValue(); } catch (e2) { cur = 100; }
                        sp.setValue(cur * it.scale / 100, true);
                    }
                    hit = true;
                }
            }
            if (hit) { done++; } else { skipped++; }
        } else {
            var clip = _clipCovering(track, it.s, eps);
            if (!clip) { skipped++; continue; }
            var p = _scaleParam(clip);
            if (!p) { skipped++; continue; }
            var baseVal = 100;
            try { baseVal = (p.isTimeVarying && p.isTimeVarying()) ? p.getValueAtTime(_time(_mediaTicks(clip, it.s))) : p.getValue(); } catch (e3) { baseVal = 100; }
            var end = Math.min(it.e, _ticks(clip.end) - eps * 2);
            var ramp = Math.min(it.ramp || 0, (end - it.s) / 2);
            if (!(p.isTimeVarying && p.isTimeVarying())) { p.setTimeVarying(true); }
            var keys = [[it.s, baseVal], [it.s + ramp, baseVal * it.scale / 100], [end - ramp, baseVal * it.scale / 100], [end, baseVal]];
            for (var n = 0; n < keys.length; n++) {
                var kt = _addKey(p, _mediaTicks(clip, keys[n][0]), keys[n][1]);
                _setInterp(p, kt, interp);
            }
            done++;
        }
    }
    return { done: done, skipped: skipped };
};

/* Alternate the scale of consecutive clips to hide jump cuts. */
PMT.api.alternateScale = function (a) {
    var seq = _seq();
    var track = seq.videoTracks[a.track || 0];
    if (!track) { throw new Error('That video track does not exist.'); }
    var scales = a.scales || [100, 110];
    var base = a.base || 'clip'; /* 'clip': relative to each clip's own scale; number: fixed */
    var clips = track.clips, n = 0;
    for (var i = 0; i < clips.numItems; i++) {
        var cl = clips[i];
        var s = _ticks(cl.start);
        if (a.from && s < a.from) { continue; }
        if (a.to && s >= a.to) { continue; }
        var p = _scaleParam(cl);
        if (!p) { continue; }
        if (p.isTimeVarying && p.isTimeVarying()) { continue; }
        var cur = 100;
        if (base === 'clip') { try { cur = p.getValue(); } catch (e) { cur = 100; } } else { cur = Number(base) || 100; }
        var f = scales[n % scales.length] / 100;
        p.setValue(cur * f, true);
        n++;
    }
    return { done: n };
};

/* Slow push-in or pull-out on still images (Ken Burns). */
PMT.api.kenBurns = function (a) {
    var seq = _seq();
    var track = seq.videoTracks[a.track || 0];
    if (!track) { throw new Error('That video track does not exist.'); }
    var clips = track.clips, done = 0;
    var exts = /\.(jpe?g|png|tiff?|psd|bmp|gif|webp|heic|ai|exr|dpx)$/i;
    for (var i = 0; i < clips.numItems; i++) {
        var cl = clips[i];
        var pi = null;
        try { pi = cl.projectItem; } catch (e) { pi = null; }
        if (!a.all && !exts.test(_mediaPath(pi))) { continue; }
        var p = _scaleParam(cl);
        if (!p) { continue; }
        var cur = 100;
        try { cur = p.isTimeVarying() ? 100 : p.getValue(); } catch (e2) { cur = 100; }
        var s = _ticks(cl.start), e = _ticks(cl.end) - _ft(seq);
        var zoomIn = (a.direction === 'in') || (a.direction === 'alternate' && done % 2 === 0);
        var from = zoomIn ? cur : cur * (1 + a.amount / 100), to = zoomIn ? cur * (1 + a.amount / 100) : cur;
        p.setTimeVarying(false);
        p.setTimeVarying(true);
        var k1 = _addKey(p, _mediaTicks(cl, s), from);
        var k2 = _addKey(p, _mediaTicks(cl, e), to);
        _setInterp(p, k1, a.ease ? 5 : 0);
        _setInterp(p, k2, a.ease ? 5 : 0);
        done++;
    }
    return { done: done };
};

/* --------------------------------------------------------------- audio -- */
/* Volume keyframes for ducking. a.track; a.keys: [[ticks, dB], ...] sorted; a.clear: remove old keys first. */
PMT.api.volumeKeys = function (a) {
    var seq = _seq();
    var track = seq.audioTracks[a.track || 0];
    if (!track) { throw new Error('That audio track does not exist.'); }
    if (_isLocked(track)) { throw new Error('A' + ((a.track || 0) + 1) + ' is locked. Unlock it first.'); }
    var keys = a.keys || [], eps = _ft(seq) / 2, clips = track.clips, done = 0;
    for (var i = 0; i < clips.numItems; i++) {
        var cl = clips[i], s = _ticks(cl.start), e = _ticks(cl.end);
        var p = _levelParam(cl);
        if (!p) { continue; }
        var mine = [];
        for (var k = 0; k < keys.length; k++) { if (keys[k][0] >= s - eps && keys[k][0] <= e + eps) { mine.push(keys[k]); } }
        if (!mine.length) { continue; }
        if (a.clear) { try { p.setTimeVarying(false); } catch (e1) { } }
        if (!(p.isTimeVarying && p.isTimeVarying())) { p.setTimeVarying(true); }
        for (var m = 0; m < mine.length; m++) {
            var kt = _addKey(p, _mediaTicks(cl, Math.max(s, Math.min(e, mine[m][0]))), _dbToLevel(mine[m][1]));
            _setInterp(p, kt, 0);
            done++;
        }
    }
    return { keys: done };
};

/* Set each clip's static volume. a.track; a.items: [[startTicks, dB], ...] */
PMT.api.clipLevels = function (a) {
    var seq = _seq();
    var track = seq.audioTracks[a.track || 0];
    if (!track) { throw new Error('That audio track does not exist.'); }
    var eps = _ft(seq) / 2, done = 0;
    for (var i = 0; i < a.items.length; i++) {
        var cl = _clipCovering(track, a.items[i][0], eps);
        if (!cl) { continue; }
        var p = _levelParam(cl);
        if (!p || (p.isTimeVarying && p.isTimeVarying())) { continue; }
        p.setValue(_dbToLevel(a.items[i][1]), true);
        done++;
    }
    return { done: done };
};

/* Change clip volume relative to its current level.
 * a.track; a.all: dB for every clip; or a.items: [[startTicks, dB], ...] per clip. */
PMT.api.gainClips = function (a) {
    var seq = _seq();
    var track = seq.audioTracks[a.track || 0];
    if (!track) { throw new Error('That audio track does not exist.'); }
    if (_isLocked(track)) { throw new Error('A' + ((a.track || 0) + 1) + ' is locked. Unlock it first.'); }
    var eps = _ft(seq) / 2, clips = track.clips, done = 0, keyed = 0, i;
    function bump(cl, db) {
        var p = _levelParam(cl);
        if (!p) { return; }
        if (p.isTimeVarying && p.isTimeVarying()) { keyed++; return; }
        var cur = 1;
        try { cur = Number(p.getValue()); } catch (e) { cur = _dbToLevel(0); }
        if (!(cur > 0)) { cur = _dbToLevel(0); }
        var curDb = 20 * Math.log(cur) / Math.LN10 + 15;
        var next = Math.max(-96, Math.min(15, curDb + db));
        p.setValue(_dbToLevel(next), true);
        done++;
    }
    if (typeof a.all === 'number') {
        for (i = 0; i < clips.numItems; i++) { bump(clips[i], a.all); }
    } else {
        var items = a.items || [];
        for (i = 0; i < items.length; i++) {
            var cl = _clipCovering(track, items[i][0] + eps, eps);
            if (cl) { bump(cl, items[i][1]); }
        }
    }
    return { done: done, keyframed: keyed };
};

/* ------------------------------------------------------------- markers -- */
PMT.api.addMarkers = function (a) {
    var seq = _seq();
    var list = a.markers || [], done = 0;
    for (var i = 0; i < list.length; i++) {
        var mk = list[i];
        var m = seq.markers.createMarker(mk.t / PMT.TICKS);
        if (!m) { continue; }
        if (mk.name) { m.name = mk.name; }
        if (mk.comment) { m.comments = mk.comment; }
        if (mk.dur && mk.dur > 0) {
            _tryVariants(function (v) { m.end = v; return true; }, [_time(mk.t + mk.dur), (mk.t + mk.dur) / PMT.TICKS]);
        }
        if (typeof mk.color === 'number') { try { m.setColorByIndex(mk.color); } catch (e) { } }
        if (mk.type === 'chapter') { try { m.setTypeAsChapter(); } catch (e2) { } }
        else if (mk.type === 'segmentation') { try { m.setTypeAsSegmentation(); } catch (e3) { } }
        done++;
    }
    return { done: done };
};

PMT.api.getMarkers = function () {
    var seq = _seq(), out = [];
    var m = seq.markers.getFirstMarker();
    var guard = 0;
    while (m && guard < 100000) {
        var color = null;
        try { color = m.getColorByIndex(); } catch (e) { color = null; }
        out.push({ t: _ticks(m.start), end: _ticks(m.end), name: m.name, comment: m.comments, type: m.type, color: color });
        m = seq.markers.getNextMarker(m);
        guard++;
    }
    return out;
};

/* a.prefix: only markers whose comment starts with this tag; a.all: every marker. */
PMT.api.clearMarkers = function (a) {
    var seq = _seq(), kill = [];
    var m = seq.markers.getFirstMarker(), guard = 0;
    while (m && guard < 100000) {
        var c = String(m.comments || '');
        if (a.all || (a.prefix && c.indexOf(a.prefix) === 0)) { kill.push(m); }
        m = seq.markers.getNextMarker(m);
        guard++;
    }
    for (var i = 0; i < kill.length; i++) { seq.markers.deleteMarker(kill[i]); }
    return { removed: kill.length };
};

/* ---------------------------------------------------------- import/place -- */
PMT.api.importFiles = function (a) {
    var bin = a.bin ? _findOrMakeBin(a.bin) : app.project.getInsertionBin();
    var paths = a.paths || [], need = [], out = [], i;
    for (i = 0; i < paths.length; i++) { if (!_findItemByPath(paths[i])) { need.push(paths[i]); } }
    if (need.length) { app.project.importFiles(need, true, bin, false); }
    for (i = 0; i < paths.length; i++) {
        var it = _findItemByPath(paths[i]);
        out.push(it ? { path: paths[i], nodeId: it.nodeId, name: it.name } : { path: paths[i], nodeId: null });
    }
    return out;
};

PMT.api.binItems = function (a) {
    var root = null;
    if (a.selection) {
        var sel = null;
        try { sel = app.getCurrentProjectViewSelection(); } catch (e) { sel = null; }
        var out0 = [];
        if (sel) { for (var s = 0; s < sel.length; s++) { out0.push(PMT._itemInfo(sel[s])); } }
        return out0;
    }
    if (a.nodeId) { root = _findItem(a.nodeId); } else if (a.name) { root = _findOrMakeBin(a.name); } else { root = app.project.getInsertionBin(); }
    if (!root || !root.children) { return []; }
    var out = [];
    for (var i = 0; i < root.children.numItems; i++) {
        var c = root.children[i];
        if (c.type !== ProjectItemType.BIN) { out.push(PMT._itemInfo(c)); }
    }
    return out;
};

PMT._itemInfo = function (c) {
    var isSeq = false, inT = 0, outT = 0;
    try { isSeq = c.isSequence(); } catch (e) { isSeq = false; }
    try { inT = _ticks(c.getInPoint()); outT = _ticks(c.getOutPoint()); } catch (e2) { inT = 0; outT = 0; }
    return { nodeId: c.nodeId, name: c.name, path: _mediaPath(c), isSequence: isSeq, inPoint: inT, outPoint: outT, type: c.type };
};

PMT.api.bins = function () {
    var out = [];
    function walk(item, path, depth) {
        if (depth > 6 || !item.children) { return; }
        for (var i = 0; i < item.children.numItems; i++) {
            var c = item.children[i];
            if (c.type === ProjectItemType.BIN) {
                var p = path ? path + ' / ' + c.name : c.name;
                out.push({ nodeId: c.nodeId, name: c.name, path: p, items: c.children ? c.children.numItems : 0 });
                walk(c, p, depth + 1);
            }
        }
    }
    walk(app.project.rootItem, '', 0);
    return out;
};

/*
 * Place project items on the timeline.
 * a.items: [{nodeId, t (ticks), inT, outT (ticks, optional), track, kind:'video'|'audio', videoOnly}]
 */
PMT.api.placeClips = function (a) {
    var seq = _seq();
    var items = a.items || [], done = 0, failed = 0, eps = _ft(seq) / 2;
    var cache = {};
    for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var pi = cache[it.nodeId] || _findItem(it.nodeId);
        if (!pi) { failed++; continue; }
        cache[it.nodeId] = pi;
        var track = (it.kind === 'audio') ? seq.audioTracks[it.track] : seq.videoTracks[it.track];
        if (!track) { failed++; continue; }
        var hasRange = typeof it.inT === 'number' && typeof it.outT === 'number';
        if (hasRange) {
            _tryVariants(function (v) { pi.setInPoint(v[0], 4); pi.setOutPoint(v[1], 4); return true; },
                [[_time(it.inT), _time(it.outT)], [it.inT / PMT.TICKS, it.outT / PMT.TICKS], [String(it.inT), String(it.outT)]]);
        }
        var before = track.clips.numItems;
        var r = _tryVariants(function (v) { track.overwriteClip(pi, v); return true; }, [_time(it.t), String(Math.round(it.t)), it.t / PMT.TICKS]);
        if (hasRange) { try { pi.clearInPoint(); pi.clearOutPoint(); } catch (e) { } }
        if (!r.ok) { failed++; continue; }
        if (it.videoOnly && it.kind !== 'audio') {
            /* Remove the audio Premiere brought along with a video clip. */
            var at = seq.audioTracks;
            for (var k = 0; k < at.numTracks; k++) {
                var cl = at[k].clips;
                for (var j = cl.numItems - 1; j >= 0; j--) {
                    var c = cl[j];
                    var cpi = null;
                    try { cpi = c.projectItem; } catch (e2) { cpi = null; }
                    if (cpi && cpi.nodeId === pi.nodeId && Math.abs(_ticks(c.start) - it.t) <= eps) { c.remove(false, true); }
                }
            }
        }
        if (track.clips.numItems >= before) { done++; }
        if (it.scale || it.opacity) {
            var placed = _clipCovering(track, it.t + eps, eps);
            if (placed && it.scale) { var sp = _scaleParam(placed); if (sp) { try { sp.setValue(it.scale, true); } catch (e3) { } } }
        }
    }
    return { done: done, failed: failed };
};

/* ------------------------------------------------------------ captions -- */
PMT.api.captionsFromSrt = function (a) {
    var seq = _seq();
    var imported = PMT.api.importFiles({ paths: [a.path], bin: a.bin || 'PMT Captions' });
    if (!imported.length || !imported[0].nodeId) { throw new Error("Premiere couldn't import the caption file."); }
    var pi = _findItem(imported[0].nodeId);
    var start = (a.startTicks || 0) / PMT.TICKS;
    var fmt = null;
    try { fmt = Sequence.CAPTION_FORMAT_SUBTITLE; } catch (e) { fmt = null; }
    var r = _tryVariants(function (v) { return seq.createCaptionTrack(pi, v[0], v[1]); }, [[start, fmt], [_time(a.startTicks || 0), fmt], [start]]);
    if (!r.ok) {
        return { track: false, nodeId: imported[0].nodeId, note: 'The captions were imported into the PMT Captions bin. Drag them onto the timeline.' };
    }
    return { track: true, nodeId: imported[0].nodeId };
};

/* Animated captions with a Motion Graphics template. a.items: [{s, e, text}] */
PMT.api.placeMogrt = function (a) {
    var seq = _seq();
    var f = new File(a.mogrt);
    if (!f.exists) { throw new Error("The caption template file can't be found: " + a.mogrt); }
    var items = a.items || [], done = 0, failed = 0, paramName = a.param || '';
    for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var ti = null;
        try { ti = seq.importMGT(f.fsName, String(Math.round(it.s)), a.track || 1, a.audioTrack || 0); } catch (e) { ti = null; }
        if (!ti) { failed++; continue; }
        _tryVariants(function (v) { ti.end = v; return true; }, [_time(it.e), it.e / PMT.TICKS]);
        var comp = null;
        try { comp = ti.getMGTComponent(); } catch (e2) { comp = null; }
        if (comp) {
            var props = comp.properties, target = null, k;
            for (k = 0; k < props.numItems; k++) {
                var dn = String(props[k].displayName || '');
                if (paramName && dn === paramName) { target = props[k]; break; }
            }
            if (!target) {
                for (k = 0; k < props.numItems; k++) {
                    var v0 = null;
                    try { v0 = props[k].getValue(); } catch (e3) { v0 = null; }
                    if (typeof v0 === 'string') { target = props[k]; break; }
                }
            }
            if (target) {
                var cur = '';
                try { cur = target.getValue(); } catch (e4) { cur = ''; }
                var setTo = it.text;
                if (typeof cur === 'string' && cur.charAt(0) === '{') {
                    try { var obj = JSON.parse(cur); if (obj && typeof obj.textEditValue !== 'undefined') { obj.textEditValue = it.text; setTo = JSON.stringify(obj); } } catch (e5) { }
                }
                try { target.setValue(setTo, true); } catch (e6) { }
            }
        }
        done++;
    }
    return { done: done, failed: failed };
};

/* --------------------------------------------------------- XML rebuild -- */
PMT.api.exportXML = function (a) {
    var seq = a.id ? _seqById(a.id) : _seq();
    if (!seq) { throw new Error("That sequence isn't in the project any more."); }
    var f = new File(a.path);
    if (f.exists) { f.remove(); }
    seq.exportAsFinalCutProXML(f.fsName, 1);
    f = new File(a.path);
    if (!f.exists) { throw new Error("Premiere couldn't export the sequence as XML."); }
    return { path: f.fsName, id: seq.sequenceID, name: seq.name };
};

PMT.api.importXML = function (a) {
    var before = {}, seqs = app.project.sequences, i;
    for (i = 0; i < seqs.numSequences; i++) { before[seqs[i].sequenceID] = true; }
    var bin = app.project.getInsertionBin();
    app.project.importFiles([a.path], true, bin, false);
    var made = null;
    seqs = app.project.sequences;
    for (i = 0; i < seqs.numSequences; i++) { if (!before[seqs[i].sequenceID]) { made = seqs[i]; } }
    if (!made) { throw new Error("Premiere didn't create the new sequence from the XML."); }
    if (a.name) { try { made.name = a.name; } catch (e) { } }
    /* Name the bin Premiere created for the XML's media. */
    if (a.binName) {
        var base = String(new File(a.path).name).replace(/\.xml$/i, '');
        var root = app.project.rootItem;
        var holders = [bin, root];
        for (var h = 0; h < holders.length; h++) {
            var kids = holders[h].children;
            if (!kids) { continue; }
            for (var k = 0; k < kids.numItems; k++) {
                if (kids[k].type === ProjectItemType.BIN && kids[k].name === base) { try { kids[k].name = a.binName; } catch (e2) { } }
            }
        }
    }
    if (a.open !== false) { app.project.openSequence(made.sequenceID); }
    return _seqInfo(made, false);
};

/* ------------------------------------------------- sequences, reframing -- */
PMT.api.subsequence = function (a) {
    var seq = _seq();
    var oldIn = _ticks(seq.getInPointAsTime()), oldOut = _ticks(seq.getOutPointAsTime());
    PMT.api.setInOut({ inTicks: a.inTicks, outTicks: a.outTicks });
    var made = null;
    try { made = seq.createSubsequence(true); } finally { PMT.api.setInOut({ inTicks: oldIn, outTicks: oldOut }); }
    if (!made) { throw new Error("Premiere couldn't make a sequence from that range."); }
    if (a.name) { try { made.name = a.name; } catch (e) { } }
    if (a.open) { app.project.openSequence(made.sequenceID); }
    return _seqInfo(made, false);
};

PMT.api.autoReframe = function (a) {
    var seq = a.id ? _seqById(a.id) : _seq();
    if (!seq) { throw new Error("That sequence isn't in the project any more."); }
    if (typeof seq.autoReframeSequence !== 'function') { throw new Error('This version of Premiere has no Auto Reframe for scripts. Use Sequence > Auto Reframe Sequence.'); }
    var made = seq.autoReframeSequence(a.num, a.den, a.motion || 'default', a.name || (seq.name + ' ' + a.num + 'x' + a.den), !!a.nested);
    if (!made) { throw new Error("Premiere couldn't reframe the sequence."); }
    if (a.open) { app.project.openSequence(made.sequenceID); }
    return _seqInfo(made, false);
};

/* Manual reframe: change the frame size and scale every clip to fill. */
PMT.api.reframeFill = function (a) {
    var seq = _seq();
    var st = seq.getSettings();
    var oldW = st.videoFrameWidth, oldH = st.videoFrameHeight;
    st.videoFrameWidth = a.width;
    st.videoFrameHeight = a.height;
    seq.setSettings(st);
    var f = Math.max(a.width / oldW, a.height / oldH);
    var vt = seq.videoTracks, done = 0;
    for (var t = 0; t < vt.numTracks; t++) {
        if (_isLocked(vt[t])) { continue; }
        var clips = vt[t].clips;
        for (var i = 0; i < clips.numItems; i++) {
            var p = _scaleParam(clips[i]);
            if (!p || (p.isTimeVarying && p.isTimeVarying())) { continue; }
            var cur = 100;
            try { cur = p.getValue(); } catch (e) { cur = 100; }
            p.setValue(cur * f, true);
            if (typeof a.offsetX === 'number' && a.offsetX !== 0) {
                var pp = _positionParam(clips[i]);
                if (pp && !(pp.isTimeVarying && pp.isTimeVarying())) {
                    try { var pos = pp.getValue(); pp.setValue([pos[0] + a.offsetX, pos[1]], true); } catch (e2) { }
                }
            }
            done++;
        }
    }
    return { done: done };
};

PMT.api.sceneDetect = function (a) {
    var seq = _seq();
    if (typeof seq.performSceneEditDetectionOnSelection !== 'function') {
        throw new Error('This Premiere has no scene detection for scripts. Use FFmpeg in Settings > Engines.');
    }
    var track = seq.videoTracks[a.track || 0];
    if (!track) { throw new Error('That video track does not exist.'); }
    var vt = seq.videoTracks, at = seq.audioTracks, i, j;
    if (!a.useSelection) {
        for (i = 0; i < vt.numTracks; i++) { for (j = 0; j < vt[i].clips.numItems; j++) { vt[i].clips[j].setSelected(false, false); } }
        for (i = 0; i < at.numTracks; i++) { for (j = 0; j < at[i].clips.numItems; j++) { at[i].clips[j].setSelected(false, false); } }
        for (j = 0; j < track.clips.numItems; j++) { track.clips[j].setSelected(true, j === track.clips.numItems - 1); }
    }
    var sens = a.sensitivity === 'low' ? 'LowSensitivity' : (a.sensitivity === 'high' ? 'HighSensitivity' : 'MediumSensitivity');
    seq.performSceneEditDetectionOnSelection(a.action === 'markers' ? 'CreateMarkers' : 'ApplyCuts', a.linkedAudio !== false, sens);
    return true;
};

/* --------------------------------------------------------- organizing -- */
PMT.api.removeEmptyTracks = function () {
    var q = _qeSeq();
    try { q.removeEmptyVideoTracks(); } catch (e) { }
    try { q.removeEmptyAudioTracks(); } catch (e2) { }
    return true;
};

PMT.api.deleteDisabled = function () {
    var seq = _seq(), n = 0, kinds = ['video', 'audio'];
    for (var k = 0; k < 2; k++) {
        var tr = _tracks(seq, kinds[k]);
        for (var t = 0; t < tr.numTracks; t++) {
            if (_isLocked(tr[t])) { continue; }
            var clips = tr[t].clips;
            for (var i = clips.numItems - 1; i >= 0; i--) {
                var dis = false;
                try { dis = !!clips[i].disabled; } catch (e) { dis = false; }
                if (dis) { clips[i].remove(false, true); n++; }
            }
        }
    }
    return { removed: n };
};

/* Ranges of the timeline where every given track is empty (for "close gaps" that keeps sync). */
PMT.api.commonGaps = function (a) {
    var seq = _seq(), spans = [], kinds = ['video', 'audio'], k, t, i;
    for (k = 0; k < 2; k++) {
        var list = kinds[k] === 'video' ? (a.video || []) : (a.audio || []), tr = _tracks(seq, kinds[k]);
        for (t = 0; t < list.length; t++) {
            if (list[t] >= tr.numTracks) { continue; }
            var cl = _clipList(tr[list[t]]);
            for (i = 0; i < cl.length; i++) { spans.push([cl[i].start, cl[i].end]); }
        }
    }
    spans.sort(function (x, y) { return x[0] - y[0]; });
    var gaps = [], cursor = 0, eps = _ft(seq) / 2;
    for (i = 0; i < spans.length; i++) {
        if (spans[i][0] > cursor + eps) { gaps.push([cursor, spans[i][0]]); }
        if (spans[i][1] > cursor) { cursor = spans[i][1]; }
    }
    return { gaps: gaps, end: cursor };
};

PMT.api.organizeProject = function () {
    var root = app.project.rootItem, moves = [];
    var groups = {
        Footage: /\.(mov|mp4|m4v|mxf|avi|mkv|r3d|braw|mts|m2ts|webm|wmv|mpg|mpeg|crm|ari)$/i,
        Audio: /\.(wav|mp3|aac|m4a|aif|aiff|flac|ogg|wma|bwf)$/i,
        Images: /\.(jpe?g|png|tiff?|psd|bmp|gif|webp|heic|exr|dpx|ai|svg)$/i,
        Graphics: /\.(mogrt|aep|prtl)$/i
    };
    for (var i = 0; i < root.children.numItems; i++) {
        var c = root.children[i];
        if (c.type === ProjectItemType.BIN) { continue; }
        var isSeq = false;
        try { isSeq = c.isSequence(); } catch (e) { isSeq = false; }
        var dest = isSeq ? 'Sequences' : null;
        if (!dest) {
            var p = _mediaPath(c);
            for (var g in groups) { if (groups.hasOwnProperty(g) && groups[g].test(p)) { dest = g; break; } }
        }
        moves.push([c, dest || 'Other']);
    }
    var counts = {};
    for (var m = 0; m < moves.length; m++) {
        var bin = _findOrMakeBin(moves[m][1]);
        moves[m][0].moveBin(bin);
        counts[moves[m][1]] = (counts[moves[m][1]] || 0) + 1;
    }
    return { moved: moves.length, counts: counts };
};

PMT.api.renameClips = function (a) {
    var seq = _seq();
    var track = _tracks(seq, a.kind || 'video')[a.track || 0];
    if (!track) { throw new Error('That track does not exist.'); }
    var clips = track.clips, n = 0;
    for (var i = 0; i < clips.numItems; i++) {
        var name = String(a.pattern || '{n}').replace('{n}', _pad(i + 1, 3)).replace('{name}', clips[i].name);
        try { clips[i].name = name; n++; } catch (e) { }
    }
    return { renamed: n };
};

PMT.api.queueExport = function (a) {
    var seq = a.id ? _seqById(a.id) : _seq();
    if (!seq) { throw new Error("That sequence isn't in the project any more."); }
    if (!(new File(a.preset)).exists) { throw new Error("The export preset can't be found: " + a.preset); }
    app.encoder.launchEncoder();
    var range = a.range === 'inout' ? 1 : (a.range === 'workarea' ? 2 : 0);
    var id = app.encoder.encodeSequence(seq, a.path, a.preset, range, a.remove ? 1 : 0);
    if (a.start) { app.encoder.startBatch(); }
    return { job: id };
};

PMT.api.exportFrame = function (a) {
    var seq = _seq();
    var q = _qeSeq();
    var t = (a.ticks === undefined || a.ticks === null) ? _ticks(seq.getPlayerPosition()) : a.ticks;
    var tc = PMT._tc(seq, t, PMT._razorVariant || 'manual');
    q.exportFramePNG(tc, a.path);
    return { path: a.path };
};

/* ------------------------------------------------------- Premiere events -- */
PMT._bound = PMT._bound || false;
PMT.api.bindEvents = function () {
    if (PMT._bound) { return true; }
    try { app.bind('onActiveSequenceChanged', function () { PMT._send('com.eg.pmt.sequenceChanged', ''); }); } catch (e) { }
    try { app.bind('onActiveSequenceStructureChanged', function () { PMT._send('com.eg.pmt.structureChanged', ''); }); } catch (e2) { }
    try { app.bind('onProjectChanged', function () { PMT._send('com.eg.pmt.projectChanged', ''); }); } catch (e3) { }
    PMT._bound = true;
    return true;
};

'PMT ready';
