/* Behaviour of the group A demos (toast, menu/listbox, search field, result list, navigation, busy buttons, dialogs, banners).
   Event delegation on document. Own data attributes: data-toast-*, data-menu*, data-search*, data-result*, data-nav*, data-busy*, data-dlg-*, data-banner-*.
   Does not use: .ui-chip, [data-open], [data-close], [data-loading], [role=tab], [data-state-btn] (those belong to runtime.js and runtime-states.js). */
function q(s, r) {
  return (r || document).querySelector(s);
}
function qa(s, r) {
  return Array.prototype.slice.call((r || document).querySelectorAll(s));
}
var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
var ICONS = {
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  success: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  error: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/>',
  warning:
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  radio:
    '<circle cx="12" cy="12" r="2"/><path d="M4.93 19.07a10 10 0 0 1 0-14.14M7.76 16.24a6 6 0 0 1 0-8.48M16.24 7.76a6 6 0 0 1 0 8.48M19.07 4.93a10 10 0 0 1 0 14.14"/>',
};
function svg(name, size) {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    ICONS[name] +
    "</svg>"
  );
}
function esc(t) {
  return String(t).replace(/[&<>"]/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
  });
}
function say(id, text) {
  var el = id && document.getElementById(id);
  if (el) el.textContent = text;
}

/* ---------- links that only demonstrate ---------- */
document.addEventListener("click", function (e) {
  var a = e.target.closest && e.target.closest('a[href="#"]');
  if (a) e.preventDefault();
});

/* ---------- busy demo: any element with data-busy toggles aria-busy for a while ---------- */
document.addEventListener("click", function (e) {
  var b = e.target.closest && e.target.closest("[data-busy]");
  if (!b || b.getAttribute("aria-busy") === "true" || b.disabled) return;
  var w0 = b.offsetWidth;
  b.setAttribute("aria-busy", "true");
  if (b.dataset.busyMeasure) {
    var w1 = b.offsetWidth;
    say(b.dataset.busyMeasure, "Breite " + (b.textContent.trim() || "Button") + ": " + w0 + " px vorher, " + w1 + " px beschäftigt (" + (w0 === w1 ? "identisch" : "Abweichung!") + ")");
  }
  say(b.dataset.busyStatus, b.dataset.busyText || "Wird gespeichert …");
  setTimeout(function () {
    b.removeAttribute("aria-busy");
    say(b.dataset.busyStatus, b.dataset.busyDone || "Gespeichert.");
  }, +b.dataset.busy || 1800);
});
/* a busy element ignores further clicks (aria-busy keeps the focus, it is not disabled) */
document.addEventListener(
  "click",
  function (e) {
    var b = e.target.closest && e.target.closest('[aria-busy="true"][data-busy-ignore]');
    if (b) {
      e.stopImmediatePropagation();
      e.preventDefault();
    }
  },
  true
);

/* ---------- toast ---------- */
var TOAST_MAX = 3;
var DURATION = { info: 5000, success: 5000, warning: 8000, error: 8000 };
var tQueue = [];
var tActive = [];
var lastOutside = null;
document.addEventListener("focusin", function (e) {
  if (!e.target.closest || !e.target.closest(".ui-toast-region")) lastOutside = e.target;
});
function toastRegion() {
  return q("[data-toast-region]");
}
function toastPump() {
  var region = toastRegion();
  if (!region) return;
  while (tActive.length < TOAST_MAX && tQueue.length) toastMount(tQueue.shift(), region);
  say("toast-queue", tQueue.length ? tQueue.length + " weitere in der Warteschlange" : "Warteschlange leer");
}
function toastMount(o, region) {
  var type = o.type || "info";
  var el = document.createElement("div");
  el.className = "wz-status ui-toast" + (type === "info" ? "" : " wz-status--" + type);
  el.setAttribute("role", type === "error" ? "alert" : "status");
  var action = o.action
    ? '<div class="ui-toast-actions"><button type="button" class="ui-linkbtn" data-toast-act>' + esc(o.action) + "</button></div>"
    : "";
  el.innerHTML =
    '<span class="wz-icon">' +
    svg(type, 22) +
    '</span><div class="wz-status-body">' +
    (o.title ? '<span class="wz-status-title">' + esc(o.title) + "</span>" : "") +
    '<p class="ui-toast-msg">' +
    esc(o.msg) +
    "</p>" +
    action +
    '</div><button type="button" class="btn btn-ghost btn-icon ui-toast-close" aria-label="Schließen" data-toast-close>' +
    svg("x", 18) +
    "</button>";
  var t = { el: el, o: o, remaining: o.persistent ? 0 : DURATION[type], hover: false, focus: false, timer: null, started: 0 };
  el._t = t;
  region.appendChild(el);
  tActive.push(t);
  toastStart(t);
}
function toastStart(t) {
  if (t.o.persistent || t.timer || t.hover || t.focus || t.closing) return;
  t.started = Date.now();
  t.timer = setTimeout(function () {
    toastClose(t);
  }, t.remaining);
}
function toastPause(t) {
  if (!t.timer) return;
  clearTimeout(t.timer);
  t.timer = null;
  t.remaining = Math.max(1200, t.remaining - (Date.now() - t.started));
}
function toastClose(t, restoreFocus) {
  if (t.closing) return;
  t.closing = true;
  clearTimeout(t.timer);
  var hadFocus = t.el.contains(document.activeElement);
  if (hadFocus || restoreFocus) {
    var back = lastOutside && document.contains(lastOutside) ? lastOutside : null;
    if (back) back.focus();
    else if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }
  t.el.classList.add("ui-toast--leaving");
  setTimeout(
    function () {
      t.el.remove();
      tActive = tActive.filter(function (x) {
        return x !== t;
      });
      toastPump();
    },
    reduced ? 0 : 220
  );
}
function toastShow(o) {
  tQueue.push(o);
  toastPump();
}
document.addEventListener("click", function (e) {
  var b = e.target.closest && e.target.closest("[data-toast-show]");
  if (b) {
    toastShow({
      type: b.dataset.toastShow,
      title: b.dataset.toastTitle || "",
      msg: (b.dataset.toastMsg || "").replace(/\\n/g, "\n"),
      action: b.dataset.toastAction || "",
      persistent: b.hasAttribute("data-toast-persistent"),
    });
    return;
  }
  var burst = e.target.closest && e.target.closest("[data-toast-burst]");
  if (burst) {
    var types = ["success", "info", "warning", "error", "success"];
    var msgs = [
      "Preset 3 gespeichert.",
      "Gerätesuche läuft bereits. Bitte warten …",
      "Es ist noch kein Preset gespeichert.",
      "Fehler bei der Gerätesuche. Bitte versuche es erneut.",
      "Wohnzimmer (192.168.1.10) hinzugefügt",
    ];
    types.forEach(function (ty, i) {
      toastShow({ type: ty, msg: msgs[i] });
    });
    return;
  }
  var tel = e.target.closest && e.target.closest(".ui-toast");
  if (!tel || !tel._t) return;
  if (e.target.closest("[data-toast-close]")) toastClose(tel._t, true);
  else if (e.target.closest("[data-toast-act]")) {
    toastClose(tel._t, true);
    toastShow({ type: "success", msg: "Bluetooth ist wieder erreichbar." });
  }
});
function toastOf(e) {
  var el = e.target.closest && e.target.closest(".ui-toast");
  return el && el._t;
}
document.addEventListener("mouseover", function (e) {
  var t = toastOf(e);
  if (t && !t.hover) {
    t.hover = true;
    toastPause(t);
  }
});
document.addEventListener("mouseout", function (e) {
  var t = toastOf(e);
  if (t && t.hover && !t.el.contains(e.relatedTarget)) {
    t.hover = false;
    toastStart(t);
  }
});
document.addEventListener("focusin", function (e) {
  var t = toastOf(e);
  if (t) {
    t.focus = true;
    toastPause(t);
  }
});
document.addEventListener("focusout", function (e) {
  var t = toastOf(e);
  if (t && !t.el.contains(e.relatedTarget)) {
    t.focus = false;
    toastStart(t);
  }
});
document.addEventListener("keydown", function (e) {
  if (e.key !== "Escape") return;
  var t = toastOf(e);
  if (t) {
    e.preventDefault();
    toastClose(t, true);
  }
});

/* ---------- menu and listbox popover ---------- */
var openMenu = null;
var MENU_ITEMS = '[role="option"],[role="menuitem"],[role="menuitemradio"]';
function menuItems(menu) {
  return qa(MENU_ITEMS, q(".ui-menu-popover", menu));
}
function menuPlace(menu) {
  var trig = q(".ui-menu-trigger", menu);
  var pop = q(".ui-menu-popover", menu);
  var M = 8;
  var vw = document.documentElement.clientWidth;
  var vh = window.innerHeight;
  pop.setAttribute("data-placed", "");
  pop.style.setProperty("--ui-menu-maxh", "none");
  pop.style.setProperty("--ui-menu-x", "0px");
  pop.style.setProperty("--ui-menu-y", "0px");
  var r = trig.getBoundingClientRect();
  var w = Math.min(pop.offsetWidth, vw - 2 * M);
  var natural = pop.scrollHeight + 2;
  var x = r.right - w;
  if (x < M) x = r.left;
  if (x + w > vw - M) x = vw - M - w;
  if (x < M) x = M;
  var below = vh - r.bottom - M - 4;
  var above = r.top - M - 4;
  var y, maxh;
  if (natural <= below || below >= above) {
    maxh = Math.min(natural, below);
    y = r.bottom + 4;
  } else {
    maxh = Math.min(natural, above);
    y = r.top - 4 - maxh;
  }
  pop.style.setProperty("--ui-menu-x", Math.round(x) + "px");
  pop.style.setProperty("--ui-menu-y", Math.round(y) + "px");
  pop.style.setProperty("--ui-menu-maxh", Math.max(88, Math.floor(maxh)) + "px");
}
function menuFocus(menu, item) {
  menuItems(menu).forEach(function (i) {
    i.tabIndex = i === item ? 0 : -1;
  });
  if (item) item.focus();
}
function menuOpen(menu, where) {
  if (openMenu && openMenu !== menu) menuClose(openMenu, false);
  var trig = q(".ui-menu-trigger", menu);
  var pop = q(".ui-menu-popover", menu);
  pop.hidden = false;
  trig.setAttribute("aria-expanded", "true");
  menuPlace(menu);
  openMenu = menu;
  var items = menuItems(menu);
  var cur = items.filter(function (i) {
    return i.getAttribute("aria-selected") === "true" || i.getAttribute("aria-checked") === "true";
  })[0];
  var target = where === "last" ? items[items.length - 1] : cur || items[0];
  menuFocus(menu, target);
  if (target && target.scrollIntoView) target.scrollIntoView({ block: "nearest" });
}
function menuClose(menu, restore) {
  var trig = q(".ui-menu-trigger", menu);
  var pop = q(".ui-menu-popover", menu);
  pop.hidden = true;
  pop.removeAttribute("data-placed");
  trig.setAttribute("aria-expanded", "false");
  if (openMenu === menu) openMenu = null;
  if (restore) trig.focus();
}
function menuChoose(menu, item) {
  if (item.getAttribute("aria-disabled") === "true") return;
  var role = item.getAttribute("role");
  var label = (q(".ui-menu-label", item) || item).textContent.trim();
  if (role === "option") {
    menuItems(menu).forEach(function (i) {
      i.setAttribute("aria-selected", String(i === item));
    });
    var code = q("[data-menu-code]", menu);
    if (code && item.dataset.code) code.textContent = item.dataset.code;
    var trig = q(".ui-menu-trigger", menu);
    if (item.dataset.code) trig.setAttribute("aria-label", "Sprache auswählen: " + label + " (" + item.dataset.code + ")");
    say(menu.dataset.menuEcho, "Gewählt: " + label);
  } else {
    say(menu.dataset.menuEcho, "Aktion: " + label);
  }
  menuClose(menu, true);
}
var typed = "";
var typedTimer = null;
document.addEventListener("click", function (e) {
  var menu = e.target.closest && e.target.closest("[data-menu]");
  if (menu) {
    var trig = e.target.closest(".ui-menu-trigger");
    if (trig && menu.contains(trig)) {
      if (trig.disabled || trig.getAttribute("aria-busy") === "true") return;
      if (openMenu === menu) menuClose(menu, true);
      else menuOpen(menu);
      return;
    }
    var item = e.target.closest(MENU_ITEMS);
    if (item && menu.contains(item)) {
      menuChoose(menu, item);
      return;
    }
  }
  if (openMenu && !openMenu.contains(e.target)) menuClose(openMenu, false);
});
document.addEventListener("keydown", function (e) {
  var menu = e.target.closest && e.target.closest("[data-menu]");
  if (!menu) return;
  var trig = e.target.closest(".ui-menu-trigger");
  if (trig && menu.contains(trig) && openMenu !== menu) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      menuOpen(menu);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      menuOpen(menu, "last");
    }
    return;
  }
  if (openMenu !== menu) return;
  var items = menuItems(menu);
  var i = items.indexOf(document.activeElement);
  var k = e.key;
  if (k === "Escape") {
    e.preventDefault();
    menuClose(menu, true);
  } else if (k === "Tab") {
    menuClose(menu, false);
  } else if (k === "ArrowDown") {
    e.preventDefault();
    menuFocus(menu, items[(i + 1) % items.length]);
  } else if (k === "ArrowUp") {
    e.preventDefault();
    menuFocus(menu, items[(i - 1 + items.length) % items.length]);
  } else if (k === "Home") {
    e.preventDefault();
    menuFocus(menu, items[0]);
  } else if (k === "End") {
    e.preventDefault();
    menuFocus(menu, items[items.length - 1]);
  } else if ((k === "Enter" || k === " ") && i > -1) {
    e.preventDefault();
    menuChoose(menu, items[i]);
  } else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && k !== " ") {
    typed += k.toLowerCase();
    clearTimeout(typedTimer);
    typedTimer = setTimeout(function () {
      typed = "";
    }, 700);
    var start = typed.length > 1 ? i : i + 1;
    for (var n = 0; n < items.length; n++) {
      var it = items[(start + n) % items.length];
      if ((q(".ui-menu-label", it) || it).textContent.trim().toLowerCase().indexOf(typed) === 0) {
        menuFocus(menu, it);
        break;
      }
    }
  }
});
function menuReposition() {
  if (openMenu) menuPlace(openMenu);
}
window.addEventListener("resize", menuReposition);
window.addEventListener("scroll", menuReposition, true);

/* ---------- station data (example data) for search and result list ---------- */
var STATIONS = [
  ["Radio Paradise", "Eclectic · USA", "RP"],
  ["Radio Paradise Mellow Mix", "Chillout · USA", "RM"],
  ["SWR3", "Pop · Baden-Baden, Deutschland", "S3"],
  ["SWR1 Baden-Württemberg", "Oldies · Stuttgart, Deutschland", "S1"],
  ["Deutschlandfunk Kultur", "Kultur und Information · Deutschland", "DK"],
  ["Antenne Bayern", "Pop · Ismaning, Deutschland", "AB"],
  ["Bayern 3", "Pop · München, Deutschland", "B3"],
  ["1LIVE", "Pop · Köln, Deutschland", "1L"],
  ["Radio Swiss Jazz", "Jazz · Schweiz", "RJ"],
  ["FM4 Radio Österreich", "Alternative · Wien, Österreich", "F4"],
  ["Radio Eins", "Pop · Potsdam, Deutschland", "R1"],
  ["WDR 2 Rheinland", "Pop · Köln, Deutschland", "W2"],
  ["Klassik Radio", "Klassik · Hamburg, Deutschland", "KR"],
  ["Radio Bremen Nordwestradio", "Information · Bremen, Deutschland", "NW"],
];
function rowHTML(s, extra) {
  return (
    '<li><button type="button" class="ui-hit" tabindex="-1"' +
    (extra || "") +
    '><span class="ui-hit-avatar" aria-hidden="true">' +
    esc(s[2]) +
    '</span><span class="ui-hit-main"><span class="ui-hit-title">' +
    esc(s[0]) +
    '</span><span class="ui-hit-sub">' +
    esc(s[1]) +
    '</span></span><span class="ui-hit-chevron">' +
    svg("down", 18) +
    '<span class="ui-spinner ui-spinner--sm" aria-hidden="true"></span></span></button></li>'
  );
}
function skeletonHTML(n) {
  var h = "";
  for (var i = 0; i < n; i++)
    h +=
      '<li aria-hidden="true"><div class="ui-hit ui-hit--skeleton"><span class="ui-hit-avatar"><span class="ui-skeleton" style="width:44px;height:44px;border-radius:var(--border-radius-sm)"></span></span><span class="ui-hit-main"><span class="ui-skeleton ui-hit-bar" style="width:' +
      (55 + ((i * 17) % 30)) +
      '%"></span><span class="ui-skeleton ui-hit-bar" style="width:' +
      (30 + ((i * 11) % 25)) +
      '%"></span></span></div></li>';
  return h;
}
function stateHTML(kind, title, text, actionLabel, action) {
  var icon = kind === "error" ? "error" : "radio";
  return (
    '<div class="ui-state ui-state--inline ui-state--' +
    kind +
    '"' +
    (kind === "error" ? ' role="alert"' : "") +
    '><div class="ui-state-icon">' +
    svg(icon, 32) +
    '</div><h3 class="ui-state-title">' +
    esc(title) +
    '</h3><p class="ui-state-text">' +
    esc(text) +
    "</p>" +
    (actionLabel
      ? '<div class="ui-state-actions"><button type="button" class="btn btn-outline" ' +
        action +
        ">" +
        esc(actionLabel) +
        "</button></div>"
      : "") +
    "</div>"
  );
}

/* ---------- search field ---------- */
function searchInit(root) {
  var input = q(".ui-search-input", root);
  root._s = { timer: null, run: 0 };
  input.dataset.hasValue = input.value ? "1" : "";
  searchSync(root);
}
function searchSync(root) {
  var input = q(".ui-search-input", root);
  var clear = q(".ui-search-clear", root);
  if (clear) clear.hidden = !input.value;
  var min = +root.dataset.searchMin || 3;
  var hint = q("[data-search-hint]", root);
  if (hint) {
    var short = input.value.length > 0 && input.value.length < min;
    hint.textContent = short
      ? "Noch " + (min - input.value.length) + " Zeichen: mindestens " + min + " Zeichen eingeben."
      : root.dataset.searchHint || "Sender, Genre oder Land eingeben.";
  }
}
function searchRun(root) {
  var input = q(".ui-search-input", root);
  var box = q(".ui-search-box", root);
  var min = +root.dataset.searchMin || 3;
  var v = input.value.trim();
  var target = document.getElementById(root.dataset.searchResults || "");
  var count = q(".ui-search-count", root);
  var s = root._s;
  clearTimeout(s.timer);
  var my = ++s.run;
  if (v.length < min) {
    box.removeAttribute("aria-busy");
    if (target) target.innerHTML = "";
    if (count) count.textContent = "";
    return;
  }
  box.setAttribute("aria-busy", "true");
  if (count) count.textContent = "Suche läuft …";
  if (target) target.setAttribute("aria-busy", "true");
  setTimeout(function () {
    if (my !== s.run) return;
    box.removeAttribute("aria-busy");
    if (target) target.removeAttribute("aria-busy");
    input.removeAttribute("aria-invalid");
    var err = q(".ui-field-error", root);
    if (err) err.hidden = true;
    if (/^fehler/i.test(v)) {
      input.setAttribute("aria-invalid", "true");
      if (err) err.hidden = false;
      if (count) count.textContent = "";
      if (target)
        target.innerHTML = stateHTML(
          "error",
          "Suche nicht möglich",
          "Der Sendersuchdienst antwortet nicht. Prüfe die Internetverbindung des Geräts.",
          "Erneut versuchen",
          "data-search-retry"
        );
      return;
    }
    var hits = STATIONS.filter(function (st) {
      return (st[0] + " " + st[1]).toLowerCase().indexOf(v.toLowerCase()) > -1;
    });
    if (count)
      count.textContent = hits.length
        ? hits.length + (hits.length === 1 ? " Ergebnis" : " Ergebnisse") + " für „" + v + "“"
        : "Keine Ergebnisse für „" + v + "“";
    if (target) {
      target.innerHTML = hits.length
        ? '<ul class="ui-hits" data-result-list aria-label="Sender">' + hits.map(function (h) { return rowHTML(h); }).join("") + "</ul>"
        : stateHTML("empty", "Kein Sender gefunden", "Versuche einen anderen Namen, ein Genre oder ein Land, zum Beispiel „Jazz“ oder „SWR“.");
      qa("[data-result-list]", target).forEach(resultInit);
    }
  }, reduced ? 200 : 700);
}
document.addEventListener("input", function (e) {
  var root = e.target.closest && e.target.closest("[data-search]");
  if (!root || !e.target.classList.contains("ui-search-input")) return;
  searchSync(root);
  clearTimeout(root._s.timer);
  root._s.timer = setTimeout(function () {
    searchRun(root);
  }, 300);
});
document.addEventListener("keydown", function (e) {
  var root = e.target.closest && e.target.closest("[data-search]");
  if (!root || !e.target.classList.contains("ui-search-input")) return;
  if (e.key === "Enter") {
    e.preventDefault();
    searchRun(root);
  } else if (e.key === "Escape" && e.target.value) {
    e.preventDefault();
    e.target.value = "";
    searchSync(root);
    searchRun(root);
  }
});
document.addEventListener("click", function (e) {
  var clear = e.target.closest && e.target.closest(".ui-search-clear");
  if (clear) {
    var root = clear.closest("[data-search]");
    var input = q(".ui-search-input", root);
    input.value = "";
    searchSync(root);
    searchRun(root);
    input.focus();
    return;
  }
  var retry = e.target.closest && e.target.closest("[data-search-retry]");
  if (retry) {
    var r2 = retry.closest("[data-search]") || q("[data-search]");
    var inp = q(".ui-search-input", r2);
    inp.value = "Radio";
    searchSync(r2);
    searchRun(r2);
  }
});
qa("[data-search]").forEach(searchInit);

/* ---------- result list ---------- */
function resultRows(list) {
  return qa(".ui-hit:not(.ui-hit--skeleton)", list);
}
function resultInit(list) {
  var rows = resultRows(list);
  var cur =
    rows.filter(function (r) {
      return r.getAttribute("aria-current") === "true";
    })[0] || rows[0];
  rows.forEach(function (r) {
    r.tabIndex = r === cur ? 0 : -1;
  });
}
function resultFocus(list, row) {
  resultRows(list).forEach(function (r) {
    r.tabIndex = r === row ? 0 : -1;
  });
  row.focus();
}
document.addEventListener("keydown", function (e) {
  var list = e.target.closest && e.target.closest("[data-result-list]");
  if (!list || !e.target.classList.contains("ui-hit")) return;
  var rows = resultRows(list);
  var i = rows.indexOf(e.target);
  var n = null;
  if (e.key === "ArrowDown") n = rows[Math.min(rows.length - 1, i + 1)];
  else if (e.key === "ArrowUp") n = rows[Math.max(0, i - 1)];
  else if (e.key === "Home") n = rows[0];
  else if (e.key === "End") n = rows[rows.length - 1];
  if (n) {
    e.preventDefault();
    resultFocus(list, n);
  }
});
document.addEventListener("focusin", function (e) {
  var list = e.target.closest && e.target.closest("[data-result-list]");
  if (list && e.target.classList.contains("ui-hit")) {
    resultRows(list).forEach(function (r) {
      r.tabIndex = r === e.target ? 0 : -1;
    });
  }
});
document.addEventListener("click", function (e) {
  var row = e.target.closest && e.target.closest("[data-result-list] .ui-hit");
  if (row && row.getAttribute("aria-disabled") !== "true" && row.getAttribute("aria-busy") !== "true") {
    var list = row.closest("[data-result-list]");
    var name = q(".ui-hit-title", row).textContent;
    row.setAttribute("aria-busy", "true");
    setTimeout(
      function () {
        row.removeAttribute("aria-busy");
        resultRows(list).forEach(function (r) {
          r.removeAttribute("aria-current");
        });
        row.setAttribute("aria-current", "true");
        say(list.dataset.resultEcho || "result-echo", "Ausgewählt: " + name);
      },
      reduced ? 100 : 800
    );
    return;
  }
  var more = e.target.closest && e.target.closest("[data-result-more]");
  if (more && more.getAttribute("aria-busy") !== "true") {
    var ul = document.getElementById(more.dataset.resultMore);
    more.setAttribute("aria-busy", "true");
    setTimeout(
      function () {
        var have = resultRows(ul).length;
        var add = STATIONS.slice(have, have + 4);
        var host = more.closest("li");
        var firstNew = null;
        add.forEach(function (s) {
          host.insertAdjacentHTML("beforebegin", rowHTML(s));
          firstNew = firstNew || host.previousElementSibling;
        });
        more.removeAttribute("aria-busy");
        say("result-count", "Es werden " + resultRows(ul).length + " von " + STATIONS.length + " Sendern angezeigt.");
        if (resultRows(ul).length >= STATIONS.length) host.hidden = true;
      },
      reduced ? 100 : 900
    );
  }
});
qa("[data-result-list]").forEach(resultInit);

/* ---------- navigation ---------- */
document.addEventListener("click", function (e) {
  var link = e.target.closest && e.target.closest("[data-nav] .ui-nav-link");
  if (!link) return;
  e.preventDefault();
  var nav = link.closest("[data-nav]");
  qa(".ui-nav-link", nav).forEach(function (l) {
    l.removeAttribute("aria-current");
  });
  link.setAttribute("aria-current", "page");
  say(nav.dataset.navEcho, "Aktuelle Seite: " + (q(".ui-nav-label", link) || link).textContent.trim());
});

/* ---------- banner dismiss and restore ---------- */
document.addEventListener("click", function (e) {
  var x = e.target.closest && e.target.closest(".ui-banner .ui-alert-close");
  if (x) {
    var banner = x.closest(".ui-banner");
    var host = banner.closest("[data-banner-host]") || document;
    banner.hidden = true;
    var next = q("[data-banner-restore]", host);
    if (next) next.focus();
    return;
  }
  var rs = e.target.closest && e.target.closest("[data-banner-restore]");
  if (rs) {
    var h = rs.closest("[data-banner-host]") || document;
    qa(".ui-banner[hidden]", h).forEach(function (b) {
      b.hidden = false;
    });
  }
});

/* ---------- dialog confirm with busy state ---------- */
document.addEventListener(
  "click",
  function (e) {
    var dlg = e.target.closest && e.target.closest("dialog[data-busy-state]");
    if (dlg && dlg.dataset.busyState === "true" && (e.target.classList.contains("dlg-overlay") || e.target.closest("[data-close]"))) {
      e.stopImmediatePropagation();
      e.preventDefault();
    }
  },
  true
);
document.addEventListener(
  "cancel",
  function (e) {
    if (e.target.dataset && e.target.dataset.busyState === "true") e.preventDefault();
  },
  true
);
document.addEventListener("click", function (e) {
  var b = e.target.closest && e.target.closest("[data-dlg-confirm]");
  if (!b || b.getAttribute("aria-busy") === "true") return;
  var dlg = b.closest("dialog");
  var failing = b.hasAttribute("data-dlg-fail");
  b.setAttribute("aria-busy", "true");
  dlg.dataset.busyState = "true";
  qa("[data-dlg-lock]", dlg).forEach(function (x) {
    x.disabled = true;
  });
  setTimeout(
    function () {
      b.removeAttribute("aria-busy");
      dlg.dataset.busyState = "false";
      qa("[data-dlg-lock]", dlg).forEach(function (x) {
        x.disabled = false;
      });
      if (failing) {
        var err = q("[data-dlg-error]", dlg);
        if (err) err.hidden = false;
        b.focus();
      } else {
        var err2 = q("[data-dlg-error]", dlg);
        if (err2) err2.hidden = true;
        dlg.close();
        say(b.dataset.dlgDone, b.dataset.dlgText || "Erledigt.");
      }
    },
    reduced ? 200 : 1600
  );
});
