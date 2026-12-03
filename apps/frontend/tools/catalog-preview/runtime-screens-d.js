/* Behaviour of the group D reference screens (s-shell, s-welcome, s-devices, s-multiroom, s-settings).
   Own data attributes, all prefixed data-sd-*. Reuses the behaviour of the other runtime-*.js files through their data attributes
   (toasts, menus, busy buttons, dialogs, segmented control, presets, transport, carousel, inline edit, selectable cards).
   Concatenated in file-name order, this file runs after runtime-feedback.js and runtime-player.js and before runtime-states.js and runtime.js. */
function $(s, r) {
  return (r || document).querySelector(s);
}
function $$(s, r) {
  return Array.prototype.slice.call((r || document).querySelectorAll(s));
}
var SD_REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
var SD_ICONS = {
  play: '<path d="M6 3l14 9-14 9z"/>',
  pause: '<path d="M14 4h4v16h-4zM6 4h4v16H6z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
  'skip-back': '<path d="M19 20 9 12l10-8zM5 19V5"/>',
  'skip-forward': '<path d="m5 4 10 8-10 8zM19 5v14"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  volume: '<path d="M11 5 6 9H2v6h4l5 4zM15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  radio: '<circle cx="12" cy="12" r="2"/><path d="M4.93 19.07a10 10 0 0 1 0-14.14M7.76 16.24a6 6 0 0 1 0-8.48M16.24 7.76a6 6 0 0 1 0 8.48M19.07 4.93a10 10 0 0 1 0 14.14"/>',
  bluetooth: '<path d="m7 7 10 10-5 5V2l5 5L7 17"/>',
  headphones: '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  speaker: '<rect x="4" y="2" width="16" height="20" rx="2"/><circle cx="12" cy="14" r="4"/><path d="M12 6h.01"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  'circle-check': '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>'
};
function sdSvg(n, s, cls) {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"' +
    (cls ? ' class="' + cls + '"' : '') + '>' + (SD_ICONS[n] || '') + '</svg>'
  );
}
function sdEsc(s) {
  return String(s).replace(/[&<>"]/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
  });
}
function sdRoot(el) {
  return el.closest('[data-state-root]');
}
/* switch the screen state like a click on the matching chip of the state bar */
function sdGo(root, state) {
  var b = $('[data-state-btn="' + state + '"]', root);
  if (b) b.click();
}
function sdToast(type, msg, title, action, persistent) {
  var b = document.createElement('button');
  b.type = 'button';
  b.hidden = true;
  b.setAttribute('data-toast-show', type);
  b.setAttribute('data-toast-msg', msg);
  if (title) b.setAttribute('data-toast-title', title);
  if (action) b.setAttribute('data-toast-action', action);
  if (persistent) b.setAttribute('data-toast-persistent', '');
  document.body.appendChild(b);
  b.click();
  b.remove();
}
function sdBusy(btn, ms, done) {
  if (!btn || btn.getAttribute('aria-busy') === 'true') return;
  btn.setAttribute('aria-busy', 'true');
  setTimeout(function () {
    btn.removeAttribute('aria-busy');
    if (done) done();
  }, SD_REDUCED ? Math.min(ms, 600) : ms);
}
function sdSay(id, text) {
  [id, id + '-b'].forEach(function (i) {
    var el = i && document.getElementById(i);
    if (el) el.textContent = text;
  });
}
function sdRelayout() {
  window.dispatchEvent(new Event('resize')); /* re-measures truncated texts and repositions open menus */
}
/* swallow a click before the other runtime files see it (they listen in the bubble phase) */
function sdStop(e) {
  e.stopImmediatePropagation();
  e.preventDefault();
}

/* ---------- state hooks ---------- */
var SD_HOOKS = {};
$$('[data-sd-screen]').forEach(function (root) {
  var hook = function () {
    var fn = SD_HOOKS[root.dataset.sdScreen];
    if (fn) fn(root, root.dataset.state);
    $$('[data-sd-open-on]', root).forEach(function (d) {
      d.open = d.dataset.sdOpenOn.split(/\s+/).indexOf(root.dataset.state) > -1;
    });
    sdRelayout();
  };
  new MutationObserver(hook).observe(root, { attributes: true, attributeFilter: ['data-state'] });
  hook();
});

/* ================================================================== s-shell */
SD_HOOKS['s-shell'] = function () {};
document.addEventListener('click', function (e) {
  var link = e.target.closest && e.target.closest('[data-sd-route]');
  var root = link && sdRoot(link);
  if (link && root && root.dataset.sdScreen === 's-shell') {
    var label = $('.ui-nav-label', link).textContent.trim();
    var t = $('[data-sd-pagetitle]', root);
    if (t) t.textContent = label;
    sdSay('sh-route', 'Aktuelle Seite: ' + label);
    var main = $('#main-content', root);
    if (main) main.focus({ preventScroll: true });
  }
  var rc = e.target.closest && e.target.closest('[data-sd-reconnect], [data-sd-retry]');
  if (rc) {
    var r = sdRoot(rc);
    if (rc.getAttribute('aria-busy') === 'true') return;
    sdBusy(rc, 1600, function () {
      sdGo(r, 'online');
      sdToast('success', 'Verbindung zum Server wiederhergestellt.');
    });
  }
  var go = e.target.closest && e.target.closest('[data-sd-goto]');
  if (go) sdGo(sdRoot(go), go.dataset.sdGoto);
});

/* ================================================================ s-welcome */
var WL = { timers: [], found: [
  { n: 'Wohnzimmer', m: 'SoundTouch 30', ip: '192.168.1.20' },
  { n: 'Küche', m: 'SoundTouch 10', ip: '192.168.1.21' },
  { n: 'Büro', m: 'SoundTouch 20', ip: '192.168.1.22' }
] };
function wlClear() {
  WL.timers.forEach(function (t) {
    if (t && t.clear) t.clear();
    else clearTimeout(t);
  });
  WL.timers = [];
}
function wlScan(root) {
  wlClear();
  var list = $('[data-sd-found-list]', root);
  var bar = $('[data-sd-pbar]', root);
  var pv = $('[data-sd-pval]', root);
  var hint = $('[data-sd-phint]', root);
  var track = bar.parentElement;
  var counts = $$('[data-sd-n]', root);
  list.innerHTML = '';
  var set = function (p, found) {
    bar.style.width = p + '%';
    track.setAttribute('aria-valuenow', String(p));
    track.setAttribute('aria-valuetext', p + ' Prozent');
    pv.textContent = p + ' %';
    counts.forEach(function (c) { c.textContent = String(found); });
    hint.textContent = found + ' von ' + found + ' Geräten gespeichert …';
  };
  set(0, 0);
  hint.textContent = 'Netzwerk 192.168.1.0/24 wird durchsucht …';
  var step = SD_REDUCED ? 0.35 : 1;
  var total = 5200 * step;
  var tick = 100;
  var found = 0;
  var t0 = Date.now();
  var iv = setInterval(function () {
    var p = Math.min(100, Math.round(((Date.now() - t0) / total) * 100));
    set(p, found);
    if (p >= 100) clearInterval(iv);
  }, tick);
  WL.timers.push({ clear: function () { clearInterval(iv); } });
  WL.found.forEach(function (d, i) {
    WL.timers.push(setTimeout(function () {
      found++;
      var li = document.createElement('li');
      li.className = 'sdw-found-item';
      li.innerHTML = '<span class="sdw-found-icon" role="img" aria-label="Gespeichert">' + sdSvg('check', 18) + '</span><div class="sdw-found-info"><span class="sdw-found-name">' + sdEsc(d.n) +
        '</span><span class="sdw-found-meta">' + sdEsc(d.m) + ' · <span class="ui-mono">' + d.ip + '</span></span></div>';
      list.appendChild(li);
      set(Math.min(99, parseInt(track.getAttribute('aria-valuenow'), 10) || 0), found);
    }, (1100 + i * 1300) * step));
  });
  WL.timers.push(setTimeout(function () {
    set(100, found);
    sdGo(root, 'found');
  }, (total + 700)));
}
SD_HOOKS['s-welcome'] = function (root, st) {
  wlClear();
  $$('[data-sd-busy-in]', root).forEach(function (b) {
    var on = b.dataset.sdBusyIn.split(/\s+/).indexOf(st) > -1;
    if (on) b.setAttribute('aria-busy', 'true');
    else b.removeAttribute('aria-busy');
    var idle = $('[data-sd-label-idle]', b);
    var busy = $('[data-sd-label-busy]', b);
    if (idle) idle.hidden = on;
    if (busy) busy.hidden = !on;
  });
  if (st === 'scanning') wlScan(root);
  var status = $('[data-sd-status]', root);
  if (status) status.textContent = st === 'found' ? 'Suche abgeschlossen: 3 Geräte gefunden.' : st === 'empty' ? 'Suche abgeschlossen: keine Geräte gefunden.' : '';
};
document.addEventListener('click', function (e) {
  var s = e.target.closest && e.target.closest('[data-sd-scan]');
  var root = s && sdRoot(s);
  if (s && root && root.dataset.sdScreen === 's-welcome') {
    if (root.dataset.state === 'scanning') return;
    sdGo(root, 'scanning');
    return;
  }
  var c = e.target.closest && e.target.closest('[data-sd-continue]');
  if (c) {
    if (c.getAttribute('aria-disabled') === 'true') return;
    sdToast('info', 'Weiter zur Geräteübersicht …');
  }
});
document.addEventListener('change', function (e) {
  var cb = e.target.closest && e.target.closest('[data-sd-found]');
  if (!cb) return;
  var root = sdRoot(cb);
  var n = $$('[data-sd-found]:checked', root).length;
  $$('[data-sd-found-n]', root).forEach(function (s) { s.textContent = String(n); });
  $$('[data-sd-found-count]', root).forEach(function (s) { s.textContent = String(n); });
  var c = $('[data-sd-continue]', root);
  if (c) {
    if (n === 0) c.setAttribute('aria-disabled', 'true');
    else c.removeAttribute('aria-disabled');
  }
});
/* manual IP dialog: validate before the shared confirm handler starts its busy phase */
function ipCheck(text) {
  var parts = text.split(/[\s,;]+/).filter(Boolean);
  if (!parts.length) return 'Bitte gib mindestens eine IP-Adresse ein.';
  var re = /^((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)$/;
  var bad = parts.filter(function (p) { return !re.test(p); });
  return bad.length ? 'Ungültiges Format: ' + bad.join(', ') : '';
}
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('[data-sd-ips-save]');
  if (!b) return;
  var dlg = b.closest('dialog');
  var ta = $('[data-sd-ips]', dlg);
  var msg = ipCheck(ta.value);
  var err = $('#wl-ip-e', dlg);
  if (msg) {
    sdStop(e);
    $('[data-sd-ips-err]', dlg).textContent = msg;
    err.hidden = false;
    ta.setAttribute('aria-invalid', 'true');
    ta.focus();
  } else {
    err.hidden = true;
    ta.removeAttribute('aria-invalid');
    dlg._sdSaved = true;
  }
}, true);
document.addEventListener('input', function (e) {
  var ta = e.target.closest && e.target.closest('[data-sd-ips]');
  if (!ta) return;
  ta.removeAttribute('aria-invalid');
  var err = $('#wl-ip-e');
  if (err) err.hidden = true;
});
document.addEventListener('close', function (e) {
  var d = e.target;
  if (d && d._sdSaved) {
    d._sdSaved = false;
    sdToast('success', 'IP-Adressen gespeichert!');
    var root = sdRoot(d) || document;
    $$('[data-sd-manual-note]', root).forEach(function (n) { n.hidden = false; });
  }
}, true);

/* ================================================================ s-devices */
var TRACKS = {
  'Radio Paradise': ['Wish You Were Here', 'Pink Floyd'],
  SWR3: ['Hotel California', 'Eagles'],
  'WDR 2 Rheinland': ['Africa', 'Toto'],
  'NDR 2 Niedersachsen': ['Bohemian Rhapsody', 'Queen'],
  'NDR 2 Niedersachsen mit sehr langem Namen für den Test': ['Bohemian Rhapsody', 'Queen'],
  'Deutschlandfunk Kultur': ['Kulturnachrichten', 'Deutschlandfunk Kultur'],
  'Deutschlandfunk Kultur Nachrichten und Hintergrund': ['Kulturnachrichten', 'Deutschlandfunk Kultur']
};
var SRC_NAME = { radio: 'Internetradio', bt: 'Bluetooth', aux: 'AUX' };
function trunc(t) {
  return '<span class="ui-trunc"><span class="ui-trunc-inner">' + sdEsc(t) + '</span></span>';
}
/* model: {kind: playing|paused|buffering|none|bluetooth|aux, name, code, tone, title, artist, label} */
function npRender(np, m) {
  var kind = m.kind;
  var src = kind === 'bluetooth' ? 'bt' : kind === 'aux' ? 'aux' : 'radio';
  var icon = { radio: 'radio', bt: 'bluetooth', aux: 'headphones' }[src];
  var st = {
    playing: ['volume', 'Spielt'], paused: ['pause', 'Pausiert'], buffering: ['refresh', 'Verbindet …'], none: ['info', 'Bereit'],
    bluetooth: ['volume', m.paused ? 'Pausiert' : 'Spielt'], aux: ['volume', 'Aktiv']
  }[kind];
  if (kind === 'bluetooth' && m.paused) st[0] = 'pause';
  var station = kind === 'bluetooth' ? 'Bluetooth · Pixel 8' : kind === 'aux' ? 'AUX' : kind === 'none' ? 'Kein Sender gewählt' : m.name;
  var art;
  if (kind === 'bluetooth') art = '<span class="ui-avatar ui-avatar--cover ui-avatar--source ui-np-art" role="img" aria-label="Kein Cover, Bluetooth">' + sdSvg('bluetooth', 56) + '</span>';
  else if (kind === 'aux') art = '<span class="ui-avatar ui-avatar--cover ui-avatar--source ui-np-art" role="img" aria-label="AUX-Eingang">' + sdSvg('headphones', 56) + '</span>';
  else if (kind === 'none') art = '<div class="ui-np-empty">' + sdSvg('music', 28) + '<strong>Keine Wiedergabe</strong><small>Wähle einen Preset-Sender.</small></div>';
  else art = '<span class="ui-avatar ui-avatar--cover ui-avatar--' + m.tone + ' ui-np-art" role="img" aria-label="Cover: ' + sdEsc(m.name) + '"><span class="ui-avatar-text" aria-hidden="true">' + m.code + '</span></span>';
  var title = kind === 'bluetooth' ? 'Dancing Queen' : kind === 'aux' ? 'Eingang AUX' : kind === 'none' ? '' : kind === 'buffering' ? m.name : m.title;
  var artist = kind === 'bluetooth' ? 'ABBA' : kind === 'aux' ? 'Steuerung am Zuspieler' : kind === 'none' || kind === 'buffering' ? '' : m.artist;
  var plain = kind === 'aux' || kind === 'none';
  np.dataset.state = kind;
  np.innerHTML = '<div class="ui-np-head"><span class="ui-avatar ui-avatar--32 ui-avatar--source" role="img" aria-label="' + SRC_NAME[src] + '">' + sdSvg(icon, 20) + '</span><span class="ui-np-station">' +
    (kind === 'none' ? station : trunc(station)) + '</span></div>' + art + '<div class="ui-np-meta"><span class="ui-np-title">' + (title && !plain && kind !== 'buffering' ? trunc(title) : sdEsc(title)) +
    '</span><span class="ui-np-artist">' + (artist && kind !== 'aux' ? trunc(artist) : sdEsc(artist)) + '</span></div><p class="ui-np-state"' + (kind === 'buffering' ? ' role="status"' : '') + '>' + sdSvg(st[0], 16) + '<span>' + st[1] + '</span></p>';
  sdRelayout();
}
function trKeys(kind, name, state) {
  var play = state === 'playing' ? ['pause', 'Pause'] : ['play', 'Wiedergabe starten'];
  var P = '<button type="button" class="ui-transport-key ui-transport-key--primary" data-tkey="play" aria-label="' + play[1] + '"' + (state === 'buffering' ? ' aria-busy="true"' : '') + '>' + sdSvg(play[0], 32) + '</button>';
  if (kind === 'aux') return '<p class="ui-transport-note">' + sdSvg('info', 18) + '<span>Die Wiedergabe wird am angeschlossenen Gerät gesteuert.</span></p>';
  if (kind === 'radio') return P + '<button type="button" class="ui-transport-key ui-transport-key--stop" data-tkey="stop" aria-label="Stopp">' + sdSvg('stop', 20) + '</button>';
  return '<button type="button" class="ui-transport-key" data-tkey="prev" aria-label="Vorheriger Titel">' + sdSvg('skip-back', 24) + '</button>' + P +
    '<button type="button" class="ui-transport-key" data-tkey="next" aria-label="Nächster Titel">' + sdSvg('skip-forward', 24) + '</button>';
}
function trSync(tr) {
  var st = tr.dataset.state;
  var play = $('[data-tkey="play"]', tr);
  if (!play) return;
  play.innerHTML = sdSvg(st === 'playing' ? 'pause' : 'play', 32);
  play.setAttribute('aria-label', st === 'playing' ? 'Pause' : 'Wiedergabe starten');
  if (st === 'buffering') play.setAttribute('aria-busy', 'true');
  else play.removeAttribute('aria-busy');
}
function panelSrc(panel) {
  var b = $('.ui-seg-btn[aria-checked="true"]', panel);
  return b ? b.dataset.src : 'radio';
}
function activePreset(panel) {
  var out = null;
  $$('.ui-preset', panel).forEach(function (p) {
    if (['starting', 'playing', 'paused'].indexOf(p.dataset.state) > -1) out = p;
  });
  return out;
}
function presetInfo(p) {
  var name = $('.ui-trunc-inner', p).textContent.trim();
  var logo = $('.ui-avatar-text', p);
  var cls = ($('.ui-avatar', p).className.match(/ui-avatar--(t\d)/) || [0, 't0'])[1];
  var t = TRACKS[name] || ['Livestream', name];
  return { name: name, code: logo ? logo.textContent : '', tone: cls, title: t[0], artist: t[1] };
}
function panelRefresh(panel) {
  if (panel._lock) return;
  var np = $('[data-sd-np]', panel);
  var tr = $('[data-sd-tr]', panel) || $('.ui-transport', panel);
  if (!np) return;
  var src = panelSrc(panel);
  var trs = tr && tr.dataset.state;
  if (src === 'aux') return npRender(np, { kind: 'aux' });
  if (src === 'bt') return npRender(np, { kind: 'bluetooth', paused: trs === 'paused' });
  var p = activePreset(panel);
  if (!p) {
    if (np.dataset.state !== 'none') npRender(np, { kind: 'none' });
    return;
  }
  var info = presetInfo(p);
  info.kind = p.dataset.state === 'starting' ? 'buffering' : p.dataset.state;
  if (np.dataset.state !== info.kind || $('.ui-np-station .ui-trunc-inner', np) && $('.ui-np-station .ui-trunc-inner', np).textContent !== info.name) npRender(np, info);
}
function setTr(panel, st) {
  var tr = $('[data-sd-tr]', panel);
  if (tr && tr.dataset.state !== st) {
    tr.dataset.state = st;
    trSync(tr);
  }
}
function presetsToTr(panel) {
  var p = activePreset(panel);
  var want = !p ? 'idle' : p.dataset.state === 'starting' ? 'buffering' : p.dataset.state;
  if (panelSrc(panel) === 'radio') setTr(panel, want);
}
function idlePreset(p) {
  p.dataset.state = 'idle';
  var m = $('.ui-preset-main', p);
  if (m) {
    m.setAttribute('aria-pressed', 'false');
    m.removeAttribute('aria-busy');
  }
  var i = $('.ui-preset-state-icon', p);
  var t = $('.ui-preset-state-text', p);
  if (i) i.innerHTML = '';
  if (t) t.textContent = '';
}
function trToPresets(panel) {
  var tr = $('[data-sd-tr]', panel);
  if (!tr || panelSrc(panel) !== 'radio') return;
  var st = tr.dataset.state;
  var p = activePreset(panel);
  panel._lock = true;
  if (p) {
    if (st === 'idle') idlePreset(p);
    else if (st === 'playing' && p.dataset.state === 'paused') $('.ui-preset-main', p).click();
    else if (st === 'paused' && p.dataset.state === 'playing') $('.ui-preset-main', p).click();
  }
  setTimeout(function () {
    panel._lock = false;
    panelRefresh(panel);
  }, 0);
}
function panelSwapTransport(panel) {
  var tr = $('.ui-transport', panel);
  if (!tr) return;
  var src = panelSrc(panel);
  var kind = src === 'aux' ? 'aux' : src === 'bt' ? 'bt' : 'radio';
  var name = (panel.dataset.name || '');
  var st = kind === 'radio' ? (activePreset(panel) ? (activePreset(panel).dataset.state === 'starting' ? 'buffering' : activePreset(panel).dataset.state) : 'idle') : 'playing';
  var n = document.createElement('div');
  n.className = 'ui-transport';
  n.setAttribute('role', 'group');
  n.setAttribute('aria-label', 'Wiedergabe ' + name);
  if (kind !== 'aux') {
    n.setAttribute('data-transport', '');
    n.setAttribute('data-sd-tr', '');
    n.dataset.state = st;
  }
  n.innerHTML = trKeys(kind, name, st);
  tr.replaceWith(n);
  if (kind !== 'aux') trSync(n);
  watchTr(panel);
}
function watchTr(panel) {
  var tr = $('[data-sd-tr]', panel);
  if (!tr || tr._sdw) return;
  tr._sdw = true;
  new MutationObserver(function () {
    trToPresets(panel);
    panelRefresh(panel);
  }).observe(tr, { attributes: true, attributeFilter: ['data-state'] });
}
function initPanel(panel) {
  var seg = $('.ui-seg[data-seg]', panel);
  if (seg) {
    new MutationObserver(function (list) {
      var failed = list.some(function (r) { return r.attributeName === 'data-state' && r.target.getAttribute('data-state') === 'failed'; });
      if (failed) {
        var h = $('[data-sd-toast-src]');
        if (h) {
          h.setAttribute('data-toast-msg', (panel.dataset.name || 'Das Gerät') + ' antwortet nicht.');
          h.click();
        }
      }
      var chk = list.some(function (r) { return r.attributeName === 'aria-checked'; });
      if (chk && !seg.getAttribute('aria-busy')) {
        var src = panelSrc(panel);
        if (src !== 'radio') $$('.ui-preset', panel).forEach(function (p) { if (['starting', 'playing', 'paused'].indexOf(p.dataset.state) > -1) idlePreset(p); });
        panelSwapTransport(panel);
        panelRefresh(panel);
      }
    }).observe(seg, { attributes: true, subtree: true, attributeFilter: ['aria-checked', 'data-state'] });
  }
  var pl = $('[data-preset-list]', panel);
  if (pl) {
    new MutationObserver(function () {
      presetsToTr(panel);
      panelRefresh(panel);
    }).observe(pl, { attributes: true, subtree: true, attributeFilter: ['data-state'] });
  }
  watchTr(panel);
  /* power: standby stops playback in the model */
  var dev = panel;
  new MutationObserver(function () {
    if (dev.dataset.state === 'online') panelRefresh(panel);
  }).observe(dev, { attributes: true, attributeFilter: ['data-state'] });
}
$$('[data-sd-panel]').forEach(initPanel);
/* radio transport without any assigned preset: warn instead of starting (device.noPresetToStart) */
document.addEventListener('click', function (e) {
  var k = e.target.closest && e.target.closest('[data-sd-tr] [data-tkey="play"]');
  var panel = k && k.closest('[data-sd-panel]');
  if (!panel) return;
  var any = $$('.ui-preset', panel).some(function (p) { return p.dataset.state !== 'empty'; });
  if (!any && panelSrc(panel) === 'radio') {
    sdStop(e);
    sdToast('warning', 'Es ist noch kein Preset gespeichert. Weise zuerst einem Preset einen Sender zu.');
  } else if (any && panelSrc(panel) === 'radio' && !activePreset(panel)) {
    /* play with nothing selected starts the first assigned preset */
    sdStop(e);
    var first = $$('.ui-preset', panel).filter(function (p) { return p.dataset.state === 'idle'; })[0];
    if (first) $('.ui-preset-main', first).click();
  }
}, true);

/* carousel height follows the active slide (no empty gap below short devices) */
function carFit(car) {
  var view = $('.ui-carousel-viewport', car);
  var active = $$('.ui-carousel-slide', car).filter(function (s) { return !s.hasAttribute('inert'); })[0];
  if (!view || !active) return;
  var h = active.offsetHeight;
  if (h > 0) view.style.height = h + 'px';
}
$$('[data-sd-car]').forEach(function (car) {
  var ro = window.ResizeObserver ? new ResizeObserver(function () { carFit(car); }) : null;
  $$('.ui-carousel-slide', car).forEach(function (s) { if (ro) ro.observe(s); });
  new MutationObserver(function () { carFit(car); }).observe(car, { attributes: true, subtree: true, attributeFilter: ['inert'] });
  carFit(car);
});
/* device name in the page-level menu follows the carousel */
function devMenuSync(root) {
  var car = $('[data-sd-car]', root);
  var name = car && $('.ui-carousel-name', car);
  if (!name || !name.textContent) return;
  var t = $('[data-sd-menu-trigger]', root);
  if (t) t.setAttribute('aria-label', 'Aktionen für ' + name.textContent);
  $$('[data-sd-devname]', document).forEach(function (n) { n.textContent = name.textContent; });
}
$$('[data-sd-screen="s-devices"]').forEach(function (root) {
  $$('.ui-carousel-name', root).forEach(function (n) {
    new MutationObserver(function () { devMenuSync(root); }).observe(n, { childList: true, characterData: true, subtree: true });
  });
  devMenuSync(root);
});
SD_HOOKS['s-devices'] = function (root, st) {
  /* a state always shows the first device */
  if (['many', 'loading', 'error', 'nodevices'].indexOf(st) < 0) {
    var car = $('[data-sd-car]', root);
    var dot = car && $('.ui-carousel-dot', car);
    if (dot) dot.click();
    if (car) setTimeout(function () { carFit(car); }, 0);
  }
  if (st === 'many') $$('[data-sd-car]', root).forEach(function (c) { setTimeout(function () { carFit(c); }, 0); });
};
/* menu actions (the shared menu code closes the menu first, the item is still in the DOM) */
function devAction(item) {
  var act = item.dataset.sdAct;
  var root = sdRoot(item);
  var name = ($('.ui-carousel-name', root) || {}).textContent || 'Wohnzimmer';
  if (act === 'remove') {
    var d = document.getElementById('dv-dlg-remove');
    $$('[data-sd-devname]', d).forEach(function (n) { n.textContent = name; });
    if (d.showModal) {
      d.showModal();
      document.body.classList.add('dlg-scroll-lock');
      var af = $('[data-autofocus]', d);
      if (af) af.focus();
    }
  } else if (act === 'zone') sdToast('info', '„' + name + '“ ist für eine neue Zone vorgemerkt. Weiter in Multiroom.');
  else if (act === 'setup') sdToast('info', 'Der Setup-Assistent für „' + name + '“ öffnet sich.');
}
document.addEventListener('click', function (e) {
  var it = e.target.closest && e.target.closest('[data-sd-act]');
  if (it && it.getAttribute('aria-disabled') !== 'true') devAction(it);
});
document.addEventListener('keydown', function (e) {
  var it = e.target.closest && e.target.closest('[data-sd-act]');
  if (it && (e.key === 'Enter' || e.key === ' ') && it.getAttribute('aria-disabled') !== 'true') devAction(it);
});
document.addEventListener('close', function (e) {
  if (e.target && e.target.id === 'dv-dlg-remove' && e.target._sdOk) {
    e.target._sdOk = false;
    sdToast('success', 'Gerät entfernt.');
  }
}, true);
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('#dv-dlg-remove [data-dlg-confirm]');
  if (b) b.closest('dialog')._sdOk = true;
}, true);

/* generic: a dialog confirm button can announce a toast after the dialog closed (data-sd-after-toast="type|message") */
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('[data-dlg-confirm][data-sd-after-toast]');
  if (b && b.getAttribute('aria-busy') !== 'true') b.closest('dialog')._sdT = b.dataset.sdAfterToast;
}, true);
document.addEventListener('close', function (e) {
  var d = e.target;
  if (d && d._sdT) {
    var p = d._sdT.split('|');
    d._sdT = null;
    sdToast(p[0], p[1]);
  }
}, true);

/* ============================================================== s-multiroom */
function msName(box) {
  return $('.ui-selcard-name', box.closest('.ui-selcard')).textContent.trim();
}
function msRender(form) {
  var boxes = $$('[data-sd-dev]', form);
  form._order = (form._order || []).filter(function (b) { return b.checked; });
  boxes.forEach(function (b) {
    if (b.checked && form._order.indexOf(b) < 0) form._order.push(b);
  });
  var n = form._order.length;
  if (form._master && form._order.indexOf(form._master) < 0) form._master = null;
  if (!form._master) form._master = form._order[0] || null;
  $('[data-sd-count]', form).textContent = n === 0 ? 'Kein Gerät ausgewählt' : n === 1 ? '1 Gerät ausgewählt (mindestens 2 erforderlich)' : n + ' Geräte ausgewählt';
  var sub = $('[data-sd-sub]', form);
  sub.textContent = n >= 2 ? 'Name der Zone: „' + msName(form._master) + ' Zone“ (später änderbar)' : 'Wähle mindestens 2 Geräte aus, um eine Zone zu erstellen.';
  boxes.forEach(function (b) {
    var badge = $('[data-sd-role]', b.closest('.ui-selcard'));
    if (!badge) return;
    var on = b.checked && !b.hasAttribute('data-blocked');
    badge.hidden = !on;
    if (on) {
      var m = b === form._master;
      badge.innerHTML = '<span class="ui-badge-icon">' + sdSvg(m ? 'star' : 'link', 12) + '</span>' + (m ? 'Zone · Master' : 'Zone · Mitglied');
    }
  });
  var menu = $('[data-sd-master]', form);
  menu.hidden = n < 2;
  if (n >= 2) {
    $('[data-sd-master-name]', form).textContent = msName(form._master);
    var ul = $('.ui-menu-popover', menu);
    ul.innerHTML = form._order.map(function (b) {
      return '<li class="ui-menu-item" role="option" tabindex="-1" aria-selected="' + (b === form._master) + '" data-sd-i="' + boxes.indexOf(b) + '"><span class="ui-menu-label">' + sdEsc(msName(b)) +
        '</span><span class="ui-menu-check">' + sdSvg('check', 18) + '</span></li>';
    }).join('');
  }
  var create = $('[data-sd-create]', form);
  if (create && create.getAttribute('aria-busy') !== 'true') {
    if (n < 2) create.setAttribute('aria-disabled', 'true');
    else create.removeAttribute('aria-disabled');
  }
}
$$('[data-sd-form]').forEach(function (form) {
  form._order = $$('[data-sd-dev]', form).filter(function (b) { return b.checked; });
  form._master = form._order[0] || null;
  msRender(form);
});
document.addEventListener('change', function (e) {
  var b = e.target.closest && e.target.closest('[data-sd-dev]');
  var form = b && b.closest('[data-sd-form]');
  if (!form) return;
  if (b.checked) form._order.push(b);
  msRender(form);
});
function msPickMaster(item) {
  var form = item.closest('[data-sd-form]');
  var boxes = $$('[data-sd-dev]', form);
  form._master = boxes[+item.dataset.sdI];
  setTimeout(function () { msRender(form); }, 0);
}
document.addEventListener('click', function (e) {
  var it = e.target.closest && e.target.closest('[data-sd-master] [role="option"]');
  if (it) msPickMaster(it);
});
document.addEventListener('keydown', function (e) {
  var it = e.target.closest && e.target.closest('[data-sd-master] [role="option"]');
  if (it && (e.key === 'Enter' || e.key === ' ')) msPickMaster(it);
});
/* create / update: refuse below two devices, busy, fail once in the error state */
document.addEventListener('click', function (e) {
  var c = e.target.closest && e.target.closest('[data-sd-create]');
  if (!c) return;
  var form = c.closest('[data-sd-form]');
  var root = sdRoot(c);
  if (c.getAttribute('aria-busy') === 'true') return;
  if (c.getAttribute('aria-disabled') === 'true') {
    sdToast('warning', 'Wähle mindestens 2 Geräte aus, um eine Zone zu erstellen.');
    return;
  }
  var fs = $('fieldset', form);
  var edit = form.dataset.sdMode === 'edit';
  fs.disabled = true;
  fs.setAttribute('aria-busy', 'true');
  var err = $('[data-sd-err]', form);
  sdBusy(c, 1500, function () {
    fs.disabled = false;
    fs.removeAttribute('aria-busy');
    if (c.dataset.sdCreate === 'fail' && !c._failed) {
      c._failed = true;
      if (err) err.hidden = false;
      sdToast('error', 'Zone konnte nicht erstellt werden');
      return;
    }
    if (err) err.hidden = true;
    sdToast('success', edit ? 'Zone aktualisiert' : 'Zone erstellt');
    sdGo(root, 'zone');
  });
}, true);
document.addEventListener('click', function (e) {
  var ed = e.target.closest && e.target.closest('[data-sd-edit]');
  if (ed) sdGo(sdRoot(ed), 'edit');
  var ca = e.target.closest && e.target.closest('[data-sd-cancel]');
  if (ca) sdGo(sdRoot(ca), 'zone');
  var rl = e.target.closest && e.target.closest('[data-sd-reload]');
  if (rl && rl.getAttribute('aria-busy') !== 'true') {
    var r = sdRoot(rl);
    sdBusy(rl, 1500, function () { sdGo(r, r.dataset.sdScreen === 's-settings' ? 'default' : 'none'); });
  }
  var pn = e.target.closest && e.target.closest('[data-sd-pair-next]');
  if (pn) sdToast('info', 'Schritt 2 von 3: Seiten zuweisen. Der Assistent führt dich weiter.');
});
/* make another member the master */
$$('.sdm-zone').forEach(function (card) {
  var b = $('[data-sd-setmaster]', card);
  card._setm = b ? b.outerHTML : '';
});
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('[data-sd-setmaster]');
  if (!b || b.getAttribute('aria-busy') === 'true') return;
  var card = b.closest('.sdm-zone');
  var art = b.closest('[data-sd-member]');
  var list = $('.sdm-members', card);
  $$('[data-sd-member]', card).forEach(function (a) {
    var master = a === art;
    a.dataset.zone = master ? 'master' : 'member';
    var badge = $('[data-sd-rolebadge]', a);
    badge.innerHTML = '<span class="ui-badge-icon">' + sdSvg(master ? 'star' : 'link', 14) + '</span>' + (master ? 'Zone · Master' : 'Zone · Mitglied');
    $('[data-sd-setm-slot]', a).innerHTML = master ? '' : card._setm;
  });
  list.insertBefore(art.closest('li'), list.firstChild);
  sdToast('info', '„' + $('.ui-dev-name', art).textContent + '“ ist jetzt Master der Zone.');
  var focus = $('[data-sd-member][data-zone="master"] .ui-vol-input', card);
  if (focus) focus.focus();
});
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('[data-dlg-confirm][data-sd-after]');
  if (b && b.getAttribute('aria-busy') !== 'true') b.closest('dialog')._sdAfter = b.dataset.sdAfter;
}, true);
document.addEventListener('close', function (e) {
  var d = e.target;
  if (d && d._sdAfter) {
    var k = d._sdAfter;
    d._sdAfter = null;
    var root = $('[data-sd-screen="s-multiroom"]');
    if (k === 'zone') {
      sdToast('success', 'Zone aufgelöst');
      sdGo(root, 'none');
    } else sdToast('success', 'Stereopaar aufgelöst');
  }
}, true);
SD_HOOKS['s-multiroom'] = function () {};

/* ============================================================== s-settings */
var SE_IP = /^((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)$/;
function seIpMsg(root, msg) {
  var hint = $('[data-sd-ip-hint]', root);
  var err = $('[data-sd-ip-err]', root);
  var ip = $('[data-sd-ip]', root);
  if (msg) {
    $('[data-sd-ip-errtext]', root).textContent = msg;
    err.hidden = false;
    hint.hidden = true;
    ip.setAttribute('aria-invalid', 'true');
  } else {
    err.hidden = true;
    hint.hidden = false;
    ip.removeAttribute('aria-invalid');
  }
}
function seLabels(root, sel, busy) {
  $$('[data-sd-' + sel + '-idle]', root).forEach(function (x) { x.hidden = busy; });
  $$('[data-sd-' + sel + '-busy]', root).forEach(function (x) { x.hidden = !busy; });
}
function seSetLog(root, level) {
  $$('[data-sd-logseg] .ui-seg-btn', root).forEach(function (b) {
    var on = $('.ui-seg-label', b).textContent.trim() === level;
    b.setAttribute('aria-checked', on ? 'true' : 'false');
    b.tabIndex = on ? 0 : -1;
    b.removeAttribute('aria-busy');
    b.removeAttribute('data-state');
  });
  var g = $('[data-sd-logseg]', root);
  g.removeAttribute('aria-busy');
}
SD_HOOKS['s-settings'] = function (root, st) {
  var ip = $('[data-sd-ip]', root);
  var add = $('[data-sd-ip-add]', root);
  var scan = $('[data-sd-scan-btn]', root);
  var dlerr = $('[data-sd-dlerr]', root);
  if (!ip) return;
  ip.disabled = false;
  ip.value = '';
  seIpMsg(root, '');
  add.removeAttribute('aria-busy');
  seLabels(root, 'add', false);
  scan.removeAttribute('aria-busy');
  seLabels(root, 'scan', false);
  $('[data-sd-scan-st]', root).textContent = '';
  $('[data-sd-log-note]', root).textContent = '';
  seSetLog(root, 'Info');
  if (st === 'scanning') {
    scan.setAttribute('aria-busy', 'true');
    seLabels(root, 'scan', true);
    $('[data-sd-scan-st]', root).textContent = 'Netzwerksuche läuft …';
  } else if (st === 'saving') {
    ip.value = '192.168.1.50';
    ip.disabled = true;
    add.setAttribute('aria-busy', 'true');
    seLabels(root, 'add', true);
    seSetLog(root, 'Info');
    var g = $('[data-sd-logseg]', root);
    var dbg = $$('.ui-seg-btn', g)[2];
    g.setAttribute('aria-busy', 'true');
    dbg.setAttribute('aria-busy', 'true');
    $('[data-sd-log-note]', root).textContent = 'Wechsle zu Debug …';
  } else if (st === 'saved') {
    seSetLog(root, 'Debug');
    $('[data-sd-log-note]', root).textContent = 'Log-Level auf DEBUG gesetzt.';
  } else if (st === 'validation') {
    ip.value = '192.168.1.300';
    seIpMsg(root, 'Ungültige IP-Adresse (Format: 192.168.1.10)');
  } else if (st === 'long') {
    ip.value = 'wohnzimmer-lautsprecher-gross-stereopaar-links.fritz.box';
    seIpMsg(root, 'Ungültige IP-Adresse (Format: 192.168.1.10). Hostnamen werden nicht unterstützt, bitte die Zahlenadresse aus dem Router eintragen.');
  }
  if (dlerr) dlerr.hidden = st !== 'dlerror';
};
document.addEventListener('click', function (e) {
  var s = e.target.closest && e.target.closest('[data-sd-scan-btn]');
  if (s) {
    if (s.getAttribute('aria-busy') === 'true') return;
    var root = sdRoot(s);
    s.setAttribute('aria-busy', 'true');
    seLabels(root, 'scan', true);
    $('[data-sd-scan-st]', root).textContent = 'Netzwerksuche läuft …';
    setTimeout(function () {
      if (root.dataset.state === 'scanning') return;
      s.removeAttribute('aria-busy');
      seLabels(root, 'scan', false);
      $('[data-sd-scan-st]', root).textContent = 'Suche abgeschlossen: 2 neue Geräte gefunden.';
      sdToast('success', '2 neue Geräte gefunden:\nKüche (192.168.1.21)\nBüro (192.168.1.22)');
    }, SD_REDUCED ? 500 : 2400);
    return;
  }
  var d = e.target.closest && e.target.closest('[data-sd-dl], [data-sd-dl-retry]');
  if (d) {
    var r = sdRoot(d);
    var b = $('[data-sd-dl]', r);
    if (b.getAttribute('aria-busy') === 'true') return;
    b.setAttribute('aria-busy', 'true');
    seLabels(r, 'dl', true);
    sdBusy(b, 1800, function () {
      b.removeAttribute('aria-busy');
      seLabels(r, 'dl', false);
      var er = $('[data-sd-dlerr]', r);
      if (er) er.hidden = true;
      sdToast('success', 'Logs wurden heruntergeladen.');
    });
  }
});
document.addEventListener('input', function (e) {
  var ip = e.target.closest && e.target.closest('[data-sd-ip]');
  if (!ip) return;
  var root = sdRoot(ip);
  var v = ip.value.trim();
  seIpMsg(root, !v || SE_IP.test(v) ? '' : 'Ungültige IP-Adresse (Format: 192.168.1.10)');
});
document.addEventListener('submit', function (e) {
  var f = e.target.closest && e.target.closest('[data-sd-ipform]');
  if (!f) return;
  var root = sdRoot(f);
  var ip = $('[data-sd-ip]', root);
  var add = $('[data-sd-ip-add]', root);
  if (add.getAttribute('aria-busy') === 'true') return;
  var v = ip.value.trim();
  if (!v) return seIpMsg(root, 'Bitte gib eine IP-Adresse ein.'), ip.focus();
  if (!SE_IP.test(v)) return seIpMsg(root, 'Ungültige IP-Adresse (Format: 192.168.1.10)'), ip.focus();
  seIpMsg(root, '');
  ip.disabled = true;
  add.setAttribute('aria-busy', 'true');
  seLabels(root, 'add', true);
  setTimeout(function () {
    ip.disabled = false;
    add.removeAttribute('aria-busy');
    seLabels(root, 'add', false);
    if (v === '192.168.1.50') {
      seIpMsg(root, 'Kein Gerät unter ' + v + ' gefunden');
      ip.focus();
    } else {
      ip.value = '';
      sdToast('success', 'Wohnzimmer (' + v + ') hinzugefügt');
    }
  }, SD_REDUCED ? 500 : 1400);
}, true);
