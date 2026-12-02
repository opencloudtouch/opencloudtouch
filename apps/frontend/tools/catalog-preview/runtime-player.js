/* Behaviour of the group B demos (segmented, icon toggle, transport, volume, avatar, now playing, truncated text, preset, device card,
   carousel, inline edit, selectable card). Event delegation; own data attributes (data-seg*, data-itoggle*, data-transport*, data-vol*,
   data-trunc*, data-preset*, data-dev*, data-carousel*, data-edit*, data-selcard*, data-act*) so nothing clashes with runtime.js.
   The files are concatenated in file-name order, this one runs BEFORE runtime.js: it converts its own icons first. */
function $(s, r) {
  return (r || document).querySelector(s);
}
function $$(s, r) {
  return Array.prototype.slice.call((r || document).querySelectorAll(s));
}
var PI = {
  power: '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>',
  mute: '<path d="M11 5 6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6"/>',
  volume: '<path d="M11 5 6 9H2v6h4l5 4zM15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"/>',
  'skip-back': '<path d="M19 20 9 12l10-8zM5 19V5"/>',
  'skip-forward': '<path d="m5 4 10 8-10 8zM19 5v14"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
  play: '<path d="M6 3l14 9-14 9z"/>',
  pause: '<path d="M14 4h4v16h-4zM6 4h4v16H6z"/>',
  pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5zM15 5l4 4"/>',
  'wifi-off': '<path d="M12 20h.01M8.5 16.43a5 5 0 0 1 7 0M2 8.82a15 15 0 0 1 4.17-2.65M10.66 5c4.01-.36 8.14.9 11.34 3.76M16.85 11.25a10 10 0 0 1 2.22 1.68M5 12.86a10 10 0 0 1 5.17-2.69M2 2l20 20"/>',
  wifi: '<path d="M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01"/>',
  tv: '<rect x="2" y="7" width="20" height="15" rx="2"/><path d="m17 2-5 5-5-5"/>',
  headphones:
    '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  'chevron-left': '<path d="m15 18-6-6 6-6"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  bluetooth: '<path d="m7 7 10 10-5 5V2l5 5L7 17"/>',
  radio:
    '<circle cx="12" cy="12" r="2"/><path d="M4.93 19.07a10 10 0 0 1 0-14.14M7.76 16.24a6 6 0 0 1 0-8.48M16.24 7.76a6 6 0 0 1 0 8.48M19.07 4.93a10 10 0 0 1 0 14.14"/>',
  speaker: '<rect x="4" y="2" width="16" height="20" rx="2"/><circle cx="12" cy="14" r="4"/><path d="M12 6h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  'circle-check': '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  'circle-x': '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/>',
  alert:
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  hourglass:
    '<path d="M5 22h14M5 2h14M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2"/>',
  'refresh': '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  usb: '<circle cx="10" cy="7" r="1"/><circle cx="4" cy="20" r="1"/><circle cx="18" cy="12" r="1"/><path d="M10 8v4M10 12l-5.5 7M10 14l7-2M4 19.2V16"/>',
  airplay: '<path d="M5 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1"/><path d="m12 15 5 6H7z"/>',
  ext: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'
};
function svg(n, s, cls) {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"' +
    (cls ? ' class="' + cls + '"' : '') + '>' + (PI[n] || '') + '</svg>'
  );
}
function icons(r) {
  $$('i[data-icon]', r).forEach(function (i) {
    if (!PI[i.dataset.icon]) return; // left for runtime.js
    var t = document.createElement('span');
    t.innerHTML = svg(i.dataset.icon, +i.dataset.s || 18, i.dataset.cls || '');
    i.replaceWith(t.firstChild);
  });
}
icons();

/* ---------- demo-only layout helpers (not part of the library) ---------- */
(function () {
  var st = document.createElement('style');
  st.textContent =
    '.pl-matrix{display:grid;gap:var(--space-sm);min-width:0}' +
    '.pl-row{display:grid;grid-template-columns:minmax(96px,128px) minmax(0,1fr);gap:var(--space-12);align-items:center;padding:var(--space-12);background:var(--color-bg-card);border:1px solid var(--color-border);border-radius:var(--border-radius-md);min-width:0}' +
    '.pl-row--top{align-items:start}' +
    '@media (max-width:480px){.pl-row{grid-template-columns:minmax(0,1fr);gap:var(--space-sm)}}' +
    '.pl-lbl{font:var(--fs-xs) var(--font-mono);color:var(--color-text-secondary);overflow-wrap:anywhere}' +
    '.pl-stage{padding:var(--space-md);background:var(--color-bg-card);border:1px solid var(--color-border);border-radius:var(--border-radius-lg);min-width:0}' +
    '.pl-keys{margin:0;font:var(--fs-xs)/1.6 var(--font-mono);color:var(--color-text-secondary)}' +
    '.pl-keys kbd{font:inherit;padding:0 var(--space-xs);border:1px solid var(--color-control-border);border-radius:var(--border-radius-xs);color:var(--color-text-primary)}' +
    '.pl-out{margin:0;font-size:var(--fs-small);color:var(--color-text-secondary);min-height:21px}' +
    '.pl-out b{color:var(--color-text-primary)}' +
    '.pl-cols{display:grid;gap:var(--space-md);grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));min-width:0}' +
    '.pl-resize{display:flex;align-items:center;gap:var(--space-12);font-size:var(--fs-small);color:var(--color-text-secondary)}' +
    '.pl-resize input{flex:1;min-width:0;min-height:44px;accent-color:var(--color-primary)}' +
    '.pl-tall{height:340px}' +
    '.pl-sw{display:flex;flex-wrap:wrap;gap:var(--space-sm);align-items:center}' +
    '.pl-box{min-width:0;max-width:100%}';
  document.head.appendChild(st);
})();

/* ---------- Segmented control ---------- */
function segBtns(g) {
  return $$('.ui-seg-btn', g);
}
function segRove(g, active) {
  segBtns(g).forEach(function (b) {
    b.tabIndex = b === active ? 0 : -1;
  });
}
function segNote(g, text, tone) {
  var n = g.dataset.segNote && document.getElementById(g.dataset.segNote);
  if (!n) return;
  var t = $('.pl-note-text', n) || n;
  t.textContent = text || '';
  if (tone) n.dataset.tone = tone;
  else delete n.dataset.tone;
}
function segApply(g, b) {
  segBtns(g).forEach(function (x) {
    x.setAttribute('aria-checked', x === b ? 'true' : 'false');
    x.removeAttribute('aria-busy');
    x.removeAttribute('data-state');
  });
  g.removeAttribute('aria-busy');
  segRove(g, b);
  var out = g.dataset.segOut && document.getElementById(g.dataset.segOut);
  if (out) out.innerHTML = 'Gewählt: <b>' + ($('.ui-seg-label', b) || b).textContent.trim() + '</b>';
  segNote(g, b.dataset.segOk || '', '');
}
function segChoose(g, b) {
  if (b.getAttribute('aria-disabled') === 'true' || b.disabled) return;
  if (g.getAttribute('aria-busy') === 'true') return;
  if (b.getAttribute('aria-checked') === 'true' && b.dataset.state !== 'failed') return;
  var delay = +(g.dataset.segDelay || 0);
  if (!delay && !b.dataset.segSim) return segApply(g, b);
  delay = delay || 1100;
  b.removeAttribute('data-state');
  b.setAttribute('aria-busy', 'true');
  g.setAttribute('aria-busy', 'true');
  segNote(g, 'Wechsle zu ' + ($('.ui-seg-label', b) || b).textContent.trim() + ' …', '');
  setTimeout(function () {
    if (b.dataset.segSim === 'fail' && !b._seen) {
      b._seen = true;
      b.removeAttribute('aria-busy');
      g.removeAttribute('aria-busy');
      b.setAttribute('data-state', 'failed');
      segNote(g, b.dataset.segFail || 'Umschalten fehlgeschlagen. Erneut wählen, um es noch einmal zu versuchen.', 'danger');
    } else segApply(g, b);
  }, delay);
}
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('.ui-seg-btn');
  var g = b && b.closest('[data-seg]');
  if (g) segChoose(g, b);
});
document.addEventListener('keydown', function (e) {
  var b = e.target.closest && e.target.closest('.ui-seg-btn');
  var g = b && b.closest('[data-seg]');
  if (!g) return;
  var all = segBtns(g);
  var i = all.indexOf(b);
  var n = null;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = all[(i + 1) % all.length];
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = all[(i - 1 + all.length) % all.length];
  else if (e.key === 'Home') n = all[0];
  else if (e.key === 'End') n = all[all.length - 1];
  if (!n) return;
  e.preventDefault();
  segRove(g, n);
  n.focus();
  if (g.dataset.activation !== 'manual') segChoose(g, n);
});

/* ---------- Icon toggle (+ device power) ---------- */
function devApply(dev, on) {
  dev.dataset.state = on ? 'online' : 'standby';
  var np = $('.ui-np', dev);
  var ph = dev.dataset.devNpOn;
  if (np && ph) np.dataset.state = on ? ph : 'standby';
  var live = $('.pl-dev-live', dev);
  if (live) live.textContent = (on ? 'Eingeschaltet: ' : 'Standby: ') + (dev.dataset.name || '');
}
document.addEventListener('click', function (e) {
  var t = e.target.closest && e.target.closest('.ui-itoggle[data-itoggle]');
  if (!t) return;
  if (t.disabled || t.getAttribute('aria-disabled') === 'true' || t.getAttribute('aria-busy') === 'true') return;
  var apply = function () {
    var on = t.getAttribute('aria-pressed') !== 'true';
    t.setAttribute('aria-pressed', on ? 'true' : 'false');
    t.removeAttribute('aria-busy');
    var out = t.dataset.itoggleOut && document.getElementById(t.dataset.itoggleOut);
    if (out) out.innerHTML = (t.dataset.itoggleName || 'Zustand') + ': <b>' + (on ? t.dataset.onText || 'an' : t.dataset.offText || 'aus') + '</b>';
    var dev = t.closest('.ui-dev');
    if (dev && t.hasAttribute('data-dev-power')) devApply(dev, on);
  };
  var ms = +(t.dataset.itoggleBusy || 0);
  if (!ms) return apply();
  t.setAttribute('aria-busy', 'true');
  setTimeout(apply, ms);
});

/* ---------- Transport ---------- */
function tpSync(root) {
  var st = root.dataset.state;
  var play = $('[data-tkey="play"]', root);
  if (play) {
    var playing = st === 'playing';
    play.innerHTML = svg(playing ? 'pause' : 'play', 32);
    play.setAttribute('aria-label', playing ? 'Pause' : 'Wiedergabe starten');
    if (st === 'buffering') play.setAttribute('aria-busy', 'true');
    else play.removeAttribute('aria-busy');
  }
  var out = root.dataset.transportOut && document.getElementById(root.dataset.transportOut);
  if (out) out.innerHTML = 'Zustand: <b>' + ({ playing: 'Spielt', paused: 'Pausiert', buffering: 'Puffert …', idle: 'Gestoppt' }[st] || st) + '</b>' + (root._track ? ' · ' + root._track : '');
}
$$('[data-transport]').forEach(tpSync);
document.addEventListener('click', function (e) {
  var k = e.target.closest && e.target.closest('[data-tkey]');
  var root = k && k.closest('[data-transport]');
  if (!root || k.disabled || k.getAttribute('aria-disabled') === 'true' || k.getAttribute('aria-busy') === 'true') return;
  var key = k.dataset.tkey;
  if (key === 'play') {
    if (root.dataset.state === 'playing') root.dataset.state = 'paused';
    else {
      root.dataset.state = 'buffering';
      tpSync(root);
      setTimeout(function () {
        root.dataset.state = 'playing';
        tpSync(root);
      }, 900);
      return;
    }
  } else if (key === 'stop') root.dataset.state = 'idle';
  else {
    k.setAttribute('aria-busy', 'true');
    root._n = (root._n || 3) + (key === 'next' ? 1 : -1);
    setTimeout(function () {
      k.removeAttribute('aria-busy');
      root._track = 'Titel ' + root._n;
      tpSync(root);
    }, 600);
    return;
  }
  tpSync(root);
});

/* ---------- Volume ---------- */
function volSync(root) {
  var inp = $('.ui-vol-input', root);
  if (!inp) return;
  var v = +inp.value;
  var muted = root.classList.contains('ui-vol--muted');
  inp.style.setProperty('--pct', 'calc(11px + (100% - 22px) * ' + v / 100 + ')');
  var out = $('.ui-vol-value', root);
  if (out && !inp.disabled && !root.classList.contains('ui-vol--inert')) out.textContent = muted ? 'Stumm' : String(v);
  inp.setAttribute('aria-valuetext', muted ? 'Stumm, ' + v + ' Prozent' : v + ' Prozent');
}
function volMute(root, on) {
  root.classList.toggle('ui-vol--muted', on);
  var m = $('.ui-vol-mute', root);
  if (m) m.setAttribute('aria-pressed', on ? 'true' : 'false');
  volSync(root);
}
$$('.ui-vol').forEach(volSync);
document.addEventListener('input', function (e) {
  var inp = e.target;
  var root = inp.closest && inp.closest('[data-vol]');
  if (!root || !inp.classList.contains('ui-vol-input')) return;
  if (root.classList.contains('ui-vol--muted')) volMute(root, false);
  else volSync(root);
});
document.addEventListener('click', function (e) {
  var m = e.target.closest && e.target.closest('.ui-vol-mute');
  var root = m && m.closest('[data-vol]');
  if (!root || m.disabled || m.getAttribute('aria-disabled') === 'true') return;
  volMute(root, m.getAttribute('aria-pressed') !== 'true');
});

/* ---------- Avatar: broken image falls back to the initials layer ---------- */
document.addEventListener(
  'error',
  function (e) {
    var t = e.target;
    if (t && t.classList && t.classList.contains('ui-avatar-img')) {
      var a = t.closest('.ui-avatar');
      if (a) a.setAttribute('data-failed', '');
    }
  },
  true
);
$$('.ui-avatar-img').forEach(function (img) {
  if (img.complete && img.naturalWidth === 0) {
    var a = img.closest('.ui-avatar');
    if (a) a.setAttribute('data-failed', '');
  }
});

/* ---------- Truncated text ---------- */
function truncMeasure(t) {
  var inn = $('.ui-trunc-inner', t);
  if (!inn) return;
  var clamp = t.classList.contains('ui-trunc--clamp2');
  var over = clamp ? inn.scrollHeight > inn.clientHeight + 1 : inn.scrollWidth > t.clientWidth + 1;
  var wrap = t.closest('.ui-trunc-wrap');
  var btn = wrap && $('[data-trunc-pause]', wrap);
  if (over) {
    t.setAttribute('data-overflow', '');
    if (!t.hasAttribute('tabindex') && !t.closest('button,a')) t.tabIndex = 0;
    if (!clamp) {
      var d = inn.scrollWidth - t.clientWidth;
      t.style.setProperty('--ui-trunc-shift', -d + 'px');
      t.style.setProperty('--ui-trunc-dur', Math.max(6, Math.round(d / 20) + 4) + 's');
    }
  } else {
    t.removeAttribute('data-overflow');
    if (t.getAttribute('tabindex') === '0' && !t.hasAttribute('data-keep-tab')) t.removeAttribute('tabindex');
  }
  if (btn) btn.hidden = !(over && t.classList.contains('ui-trunc--marquee'));
}
function truncAll() {
  $$('.ui-trunc').forEach(truncMeasure);
}
truncAll();
if (window.ResizeObserver) {
  var ro = new ResizeObserver(function () {
    truncAll();
  });
  $$('.ui-trunc').forEach(function (t) {
    ro.observe(t);
  });
}
window.addEventListener('resize', truncAll);
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('[data-trunc-pause]');
  if (!b) return;
  var t = $('.ui-trunc', b.closest('.ui-trunc-wrap'));
  var on = b.getAttribute('aria-pressed') !== 'true';
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
  b.innerHTML = svg(on ? 'play' : 'pause', 16);
  if (on) t.setAttribute('data-paused', '');
  else t.removeAttribute('data-paused');
});
document.addEventListener('keydown', function (e) {
  if (e.key !== 'Escape') return;
  var w = e.target.closest && e.target.closest('.ui-trunc-wrap');
  if (w) w.setAttribute('data-tip-off', '');
});
['mouseleave', 'focusout'].forEach(function (ev) {
  document.addEventListener(
    ev,
    function (e) {
      var w = e.target.closest && e.target.closest('.ui-trunc-wrap');
      if (w) w.removeAttribute('data-tip-off');
    },
    true
  );
});
document.addEventListener('input', function (e) {
  var r = e.target;
  if (!r.dataset || !r.dataset.truncWidth) return;
  var box = document.getElementById(r.dataset.truncWidth);
  if (box) box.style.width = r.value + 'px';
  var o = document.getElementById(r.dataset.truncOut);
  if (o) o.textContent = r.value + ' px';
  truncAll();
});

/* ---------- Preset tile ---------- */
var PRESET_STATE = {
  idle: ['', ''],
  playing: ['volume', 'Spielt'],
  paused: ['pause', 'Pausiert'],
  starting: ['', 'Startet …'],
  failed: ['circle-x', 'Konnte nicht starten'],
  empty: ['', ''],
  disabled: ['lock', 'Nur am Master änderbar']
};
function presetSet(p, st) {
  p.dataset.state = st;
  var m = $('.ui-preset-main', p);
  var s = PRESET_STATE[st];
  var ic = $('.ui-preset-state-icon', p);
  var tx = $('.ui-preset-state-text', p);
  if (ic) ic.innerHTML = s[0] ? svg(s[0], 16) : '';
  if (tx) tx.textContent = s[1];
  if (m) {
    m.setAttribute('aria-pressed', st === 'playing' ? 'true' : 'false');
    if (st === 'starting') m.setAttribute('aria-busy', 'true');
    else m.removeAttribute('aria-busy');
    if (st === 'empty' || st === 'disabled') m.removeAttribute('aria-pressed');
    if (st === 'disabled') m.setAttribute('aria-disabled', 'true');
    else m.removeAttribute('aria-disabled');
  }
}
$$('.ui-preset').forEach(function (p) {
  presetSet(p, p.dataset.state || 'idle');
});
function presetSay(list, text) {
  var o = list && document.getElementById(list.dataset.presetOut);
  if (o) o.innerHTML = text;
}
document.addEventListener('click', function (e) {
  var main = e.target.closest && e.target.closest('.ui-preset-main');
  var edit = e.target.closest && e.target.closest('.ui-preset-edit');
  var p = (main || edit) && (main || edit).closest('.ui-preset');
  var list = p && p.closest('[data-preset-list]');
  if (!p || !list) return;
  var name = ($('.ui-trunc-inner', p) || p).textContent.trim();
  var num = ($('.ui-preset-num', p) || {}).textContent;
  if (edit) return presetSay(list, 'Sender für Preset ' + num + ' ändern: <b>Suche öffnet sich</b>');
  var st = p.dataset.state;
  if (st === 'disabled') return presetSay(list, 'Preset ' + num + ' ist gesperrt: <b>nur am Master</b>');
  if (st === 'empty') return presetSay(list, 'Preset ' + num + ' zuweisen: <b>Suche öffnet sich</b>');
  if (st === 'starting') return;
  if (st === 'playing') {
    presetSet(p, 'paused');
    return presetSay(list, '<b>' + name + '</b> pausiert');
  }
  if (st === 'paused') {
    presetSet(p, 'playing');
    return presetSay(list, '<b>' + name + '</b> spielt');
  }
  $$('.ui-preset', list).forEach(function (o) {
    if (o !== p && (o.dataset.state === 'playing' || o.dataset.state === 'paused' || o.dataset.state === 'failed')) presetSet(o, 'idle');
  });
  presetSet(p, 'starting');
  presetSay(list, '<b>' + name + '</b> startet …');
  setTimeout(function () {
    if (p.dataset.presetSim === 'fail' && !p._seen) {
      p._seen = true;
      presetSet(p, 'failed');
      presetSay(list, '<b>' + name + '</b> konnte nicht starten. Tippen zum Wiederholen.');
    } else {
      presetSet(p, 'playing');
      presetSay(list, '<b>' + name + '</b> spielt');
    }
  }, 900);
});

/* ---------- Carousel ---------- */
function carGo(root, i, focusDot) {
  var c = root._c;
  var n = c.slides.length;
  i = Math.max(0, Math.min(n - 1, i));
  c.i = i;
  c.track.style.transform = 'translateX(' + -i * 100 + '%)';
  c.slides.forEach(function (s, k) {
    if (k === i) {
      s.removeAttribute('inert');
      s.removeAttribute('aria-hidden');
    } else {
      s.setAttribute('inert', '');
      s.setAttribute('aria-hidden', 'true');
    }
  });
  var name = c.slides[i].dataset.name || '';
  c.status.textContent = 'Gerät ' + (i + 1) + ' von ' + n;
  if (c.name) c.name.textContent = name;
  [c.prev, c.next].forEach(function (b) {
    if (b) b.setAttribute('aria-disabled', 'false');
  });
  if (c.prev && i === 0) c.prev.setAttribute('aria-disabled', 'true');
  if (c.next && i === n - 1) c.next.setAttribute('aria-disabled', 'true');
  var lo = 0,
    hi = n - 1;
  if (n > 6) {
    lo = Math.max(0, Math.min(n - 5, i - 2));
    hi = lo + 4;
  }
  c.dots.forEach(function (d, k) {
    d.hidden = k < lo || k > hi;
    d.setAttribute('aria-current', k === i ? 'true' : 'false');
    if (k !== i) d.removeAttribute('aria-current');
    d.tabIndex = k === i ? 0 : -1;
    if (n > 6 && ((k === lo && lo > 0) || (k === hi && hi < n - 1))) d.setAttribute('data-edge', '');
    else d.removeAttribute('data-edge');
  });
  if (focusDot && c.dots[i]) c.dots[i].focus();
  var out = root.dataset.carouselOut && document.getElementById(root.dataset.carouselOut);
  if (out) out.innerHTML = 'Aktiv: <b>' + name + '</b>';
}
$$('[data-carousel]').forEach(function (root) {
  var c = (root._c = {
    i: 0,
    slides: $$('.ui-carousel-slide', root),
    track: $('.ui-carousel-track', root),
    view: $('.ui-carousel-viewport', root),
    status: $('.ui-carousel-status', root),
    name: $('.ui-carousel-name', root),
    prev: $('.ui-carousel-nav--prev', root),
    next: $('.ui-carousel-nav--next', root),
    dots: $$('.ui-carousel-dot', root),
    bar: $('.ui-carousel-bar', root)
  });
  c.dots.forEach(function (d, k) {
    d.setAttribute('aria-label', 'Gerät ' + (k + 1) + ': ' + (c.slides[k].dataset.name || ''));
  });
  carGo(root, +(root.dataset.carousel || 0));
  if (root.classList.contains('ui-carousel--sticky') && c.bar) {
    var sp = root.closest('.pl-tall');
    var chk = function () {
      var top = sp ? sp.getBoundingClientRect().top + sp.clientTop : 0;
      if (c.bar.getBoundingClientRect().top <= top + 0.5 && (sp ? sp.scrollTop > 0 : window.scrollY > 0)) c.bar.setAttribute('data-stuck', '');
      else c.bar.removeAttribute('data-stuck');
    };
    (sp || window).addEventListener('scroll', chk, { passive: true });
    chk();
  }
  /* swipe */
  var sx = 0, sy = 0, st = 0, lock = '', pid = null, dx = 0;
  c.view.addEventListener('pointerdown', function (e) {
    if (e.button > 0 || e.target.closest('[data-no-swipe],input,button,select,textarea,a,[role=slider]')) return;
    sx = e.clientX;
    sy = e.clientY;
    st = e.timeStamp;
    lock = '';
    pid = e.pointerId;
    dx = 0;
  });
  c.view.addEventListener('pointermove', function (e) {
    if (pid !== e.pointerId) return;
    var mx = e.clientX - sx,
      my = e.clientY - sy;
    if (!lock) {
      if (Math.abs(mx) < 10 && Math.abs(my) < 10) return;
      lock = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';
      if (lock === 'x') {
        c.track.setAttribute('data-dragging', '');
        try { c.view.setPointerCapture(e.pointerId); } catch (_) {}
      }
    }
    if (lock !== 'x') return;
    var w = c.view.clientWidth;
    var atEdge = (c.i === 0 && mx > 0) || (c.i === c.slides.length - 1 && mx < 0);
    dx = atEdge ? Math.sign(mx) * Math.min(32, Math.abs(mx) * 0.35) : mx;
    c.track.style.transform = 'translateX(calc(' + -c.i * 100 + '% + ' + dx + 'px))';
    var thr = Math.min(80, w * 0.25);
    if (!atEdge && Math.abs(dx) >= thr) c.view.setAttribute('data-armed', '');
    else c.view.removeAttribute('data-armed');
  });
  var end = function (e) {
    if (pid !== e.pointerId) return;
    pid = null;
    c.view.removeAttribute('data-armed');
    if (lock !== 'x') return;
    c.track.removeAttribute('data-dragging');
    var w = c.view.clientWidth;
    var thr = Math.min(80, w * 0.25);
    var v = Math.abs(dx) / Math.max(1, e.timeStamp - st);
    var go = Math.abs(dx) >= thr || (Math.abs(dx) >= 24 && v >= 0.4);
    var next = c.i + (go ? (dx < 0 ? 1 : -1) : 0);
    root._swiped = true;
    setTimeout(function () { root._swiped = false; }, 50);
    carGo(root, next);
  };
  c.view.addEventListener('pointerup', end);
  c.view.addEventListener('pointercancel', end);
  c.view.addEventListener('click', function (e) {
    if (root._swiped) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  root.addEventListener('click', function (e) {
    var b = e.target.closest('.ui-carousel-nav, .ui-carousel-dot');
    if (!b || b.closest('[data-carousel]') !== root) return;
    if (b.getAttribute('aria-disabled') === 'true') return;
    if (b === c.prev) carGo(root, c.i - 1);
    else if (b === c.next) carGo(root, c.i + 1);
    else carGo(root, c.dots.indexOf(b));
  });
  root.addEventListener('keydown', function (e) {
    if (!e.target.closest('.ui-carousel-bar, .ui-carousel-dots') || e.target.closest('[data-carousel]') !== root) return;
    var onDot = e.target.classList.contains('ui-carousel-dot');
    var k = e.key;
    if (k === 'ArrowLeft') carGo(root, c.i - 1, onDot);
    else if (k === 'ArrowRight') carGo(root, c.i + 1, onDot);
    else if (k === 'Home' && onDot) carGo(root, 0, true);
    else if (k === 'End' && onDot) carGo(root, c.slides.length - 1, true);
    else return;
    e.preventDefault();
  });
});

/* ---------- Inline edit ---------- */
function editParts(root) {
  return {
    disp: $('.ui-edit-display', root),
    text: $('.ui-edit-text', root),
    form: $('.ui-edit-form', root),
    field: $('.ui-edit-field', root),
    inp: $('.ui-edit-input', root),
    save: $('[data-edit-save]', root),
    cancel: $('[data-edit-cancel]', root),
    hint: $('.ui-edit-hint', root),
    err: $('.ui-field-error', root),
    cnt: $('.ui-edit-count', root),
    live: $('.pl-edit-live', root)
  };
}
function editCount(p) {
  var n = p.inp.value.length;
  var max = +p.inp.maxLength || 30;
  if (p.cnt) {
    p.cnt.textContent = n + '/' + max;
    if (n >= max - 4) p.cnt.setAttribute('data-near', '');
    else p.cnt.removeAttribute('data-near');
  }
}
function editError(p, msg) {
  if (msg) {
    p.err.hidden = false;
    $('.pl-err-text', p.err).textContent = msg;
    p.hint.hidden = true;
    p.inp.setAttribute('aria-invalid', 'true');
    p.inp.setAttribute('aria-describedby', p.err.id);
  } else {
    p.err.hidden = true;
    p.hint.hidden = false;
    p.inp.removeAttribute('aria-invalid');
    p.inp.setAttribute('aria-describedby', p.hint.id);
  }
}
function editOpen(root) {
  var p = editParts(root);
  p.inp.value = p.text.textContent.trim();
  editError(p, '');
  root.dataset.mode = 'edit';
  p.disp.hidden = true;
  p.form.hidden = false;
  editCount(p);
  p.inp.focus();
  p.inp.select();
}
function editClose(root, focus) {
  var p = editParts(root);
  editError(p, '');
  root.dataset.mode = 'display';
  p.form.hidden = true;
  p.disp.hidden = false;
  if (focus) p.disp.focus();
}
function editBusy(p, on) {
  p.inp.disabled = on;
  p.inp.setAttribute('aria-busy', on ? 'true' : 'false');
  if (!on) p.inp.removeAttribute('aria-busy');
  p.field.dataset.saving = on ? 'true' : 'false';
  [p.save, p.cancel].forEach(function (b) {
    b.setAttribute('aria-disabled', on ? 'true' : 'false');
    if (!on) b.removeAttribute('aria-disabled');
  });
}
function editSave(root) {
  var p = editParts(root);
  if (p.field.dataset.saving === 'true') return;
  var v = p.inp.value.trim();
  if (!v) return editError(p, 'Der Name darf nicht leer sein.'), p.inp.focus();
  if (v.length > 30) return editError(p, 'Der Name darf höchstens 30 Zeichen lang sein.'), p.inp.focus();
  editBusy(p, true);
  setTimeout(function () {
    editBusy(p, false);
    if (v.toLowerCase() === 'fehler') {
      editError(p, 'Speichern fehlgeschlagen: Das Gerät ist nicht erreichbar. Bitte erneut versuchen.');
      p.inp.focus();
      return;
    }
    p.text.textContent = v;
    p.disp.title = v;
    editClose(root, true);
    if (p.live) p.live.textContent = 'Name gespeichert: ' + v;
  }, 900);
}
$$('[data-edit]').forEach(function (root) {
  var p = editParts(root);
  if (root.dataset.mode === 'edit') {
    p.disp.hidden = true;
    p.form.hidden = false;
    editCount(p);
    if (root.dataset.editError) editError(p, root.dataset.editError);
    if (root.dataset.editSaving) editBusy(p, true);
  } else {
    p.form.hidden = true;
  }
});
document.addEventListener('click', function (e) {
  var root = e.target.closest && e.target.closest('[data-edit]');
  if (!root) return;
  if (e.target.closest('.ui-edit-display')) editOpen(root);
  else if (e.target.closest('[data-edit-save]')) {
    if (e.target.closest('[data-edit-save]').getAttribute('aria-disabled') !== 'true') editSave(root);
  } else if (e.target.closest('[data-edit-cancel]')) {
    if (e.target.closest('[data-edit-cancel]').getAttribute('aria-disabled') !== 'true') editClose(root, true);
  }
});
document.addEventListener('keydown', function (e) {
  var inp = e.target.classList && e.target.classList.contains('ui-edit-input') ? e.target : null;
  var root = inp && inp.closest('[data-edit]');
  if (!root || e.isComposing) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    editSave(root);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    editClose(root, true);
  }
});
document.addEventListener('input', function (e) {
  var inp = e.target;
  var root = inp.classList && inp.classList.contains('ui-edit-input') && inp.closest('[data-edit]');
  if (!root) return;
  var p = editParts(root);
  editCount(p);
  if (!p.err.hidden) editError(p, '');
});

/* ---------- Selectable card (max selection) and action card ---------- */
function selSync(g) {
  var max = +g.dataset.selcardMax || 0;
  var boxes = $$('.ui-selcard-input[type=checkbox]', g).filter(function (b) {
    return !b.hasAttribute('data-blocked');
  });
  var n = boxes.filter(function (b) {
    return b.checked;
  }).length;
  boxes.forEach(function (b) {
    var full = max && n >= max && !b.checked;
    b.disabled = full;
    var r = $('[data-when-full]', b.closest('.ui-selcard'));
    if (r) r.hidden = !full;
  });
  var o = g.dataset.selcardOut && document.getElementById(g.dataset.selcardOut);
  if (o) o.innerHTML = '<b>' + n + (max ? ' von ' + max : '') + '</b> ausgewählt';
}
$$('[data-selcard-group]').forEach(selSync);
document.addEventListener('change', function (e) {
  var g = e.target.closest && e.target.closest('[data-selcard-group]');
  if (!g) return;
  if (e.target.type === 'radio') {
    var o = g.dataset.selcardOut && document.getElementById(g.dataset.selcardOut);
    if (o) o.innerHTML = 'Gewählt: <b>' + e.target.dataset.label + '</b>';
  } else selSync(g);
});
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('.ui-actcard-btn[data-act]');
  if (!b) return;
  var card = b.closest('.ui-actcard');
  if (b.getAttribute('aria-disabled') === 'true' || card.getAttribute('aria-busy') === 'true') return;
  var grp = card.closest('[data-act-group]');
  card.setAttribute('aria-busy', 'true');
  var o = grp && document.getElementById(grp.dataset.actOut);
  if (o) o.innerHTML = 'Wird geöffnet: <b>' + b.textContent.trim() + '</b> …';
  setTimeout(function () {
    card.removeAttribute('aria-busy');
    if (grp) $$('.ui-actcard', grp).forEach(function (c) { c.removeAttribute('data-current'); });
    if (b.hasAttribute('data-act-current')) card.setAttribute('data-current', '');
    if (o) o.innerHTML = 'Geöffnet: <b>' + b.textContent.trim() + '</b>';
  }, 900);
});

/* demo links that would navigate */
document.addEventListener('click', function (e) {
  var a = e.target.closest && e.target.closest('a[href="#"]');
  if (a) e.preventDefault();
});
