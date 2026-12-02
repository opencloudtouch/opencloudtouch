/* Behaviour of the group E reference screens (demos-screens-e.html): diagnostics, about, licenses, 404, error page and the dialogs
   confirm, manual IP, remove device, stereo pair, radio search, toast in use.
   Own data attributes only: data-se-* (generic), data-slc-* (licenses), data-mip-* (manual IP), data-st-* (stereo pair), data-drs-* (radio search).
   Reuses by their data attributes: data-seg (runtime-player), data-selcard-group (runtime-player), data-edit (runtime-player),
   data-toast-* (runtime-feedback), data-copycode (runtime-wizard), data-menu (runtime-feedback).
   Order: build.mjs sorts the runtime files by name, so this file runs after runtime-feedback.js and runtime-player.js and before
   runtime-states.js, runtime-wizard.js and runtime.js. */
function q(s, r) {
  return (r || document).querySelector(s);
}
function qa(s, r) {
  return Array.prototype.slice.call((r || document).querySelectorAll(s));
}
var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
function ms(n) {
  return reduced ? Math.min(n, 250) : n;
}
var IC = {
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  "circle-check": '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  "circle-x": '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/>',
  alert:
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01"/>',
  skip: '<path d="M5 4l10 8-10 8zM19 5v14"/>',
  radio:
    '<circle cx="12" cy="12" r="2"/><path d="M4.93 19.07a10 10 0 0 1 0-14.14M7.76 16.24a6 6 0 0 1 0-8.48M16.24 7.76a6 6 0 0 1 0 8.48M19.07 4.93a10 10 0 0 1 0 14.14"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
};
function svg(n, s) {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    s +
    '" height="' +
    s +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    (IC[n] || "") +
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
function byId(id) {
  return document.getElementById(id);
}

/* ---------------------------------------------------------------- helpers: toast, dialog, state */
function toast(type, msg, o) {
  o = o || {};
  var b = document.createElement("button");
  b.type = "button";
  b.hidden = true;
  b.dataset.toastShow = type;
  b.dataset.toastMsg = String(msg).replace(/\n/g, "\\n");
  if (o.title) b.dataset.toastTitle = o.title;
  if (o.action) b.dataset.toastAction = o.action;
  if (o.persistent) b.setAttribute("data-toast-persistent", "");
  document.body.appendChild(b);
  b.click();
  b.remove();
}
function closeToasts() {
  qa(".ui-toast .ui-toast-close").forEach(function (c) {
    c.click();
  });
}
function dOpen(d, focusSel) {
  if (!d || d.open) return;
  d.showModal();
  document.body.classList.add("dlg-scroll-lock");
  var f = focusSel ? q(focusSel, d) : null;
  if (!f) {
    f = qa("[data-autofocus]", d).filter(function (x) {
      return !x.closest("[hidden]") && !x.disabled;
    })[0];
  }
  if (f) f.focus();
}
function closeAllDialogs() {
  qa("dialog[open]").forEach(function (d) {
    d.dataset.busyState = "false";
    d.close();
  });
}
function lockDialog(d, on) {
  d.dataset.busyState = on ? "true" : "false";
  qa("[data-se-lock]", d).forEach(function (x) {
    x.disabled = on;
  });
}
function busy(el, on) {
  if (on) el.setAttribute("aria-busy", "true");
  else el.removeAttribute("aria-busy");
}
function applyState(root, st) {
  root.dataset.state = st;
  qa("[data-show]", root).forEach(function (el) {
    el.hidden = el.dataset.show.split(/\s+/).indexOf(st) < 0;
  });
  qa("[data-state-btn]", root).forEach(function (b) {
    b.setAttribute("aria-pressed", b.dataset.stateBtn === st ? "true" : "false");
  });
}
function focusMain() {
  var m = q("main");
  if (m) m.focus({ preventScroll: true });
}

/* ---------------------------------------------------------------- generic state hooks */
function generic(root, st) {
  qa("[data-se-disable-in]", root).forEach(function (el) {
    var on = el.dataset.seDisableIn.split(/\s+/).indexOf(st) > -1;
    if (on) el.setAttribute("aria-disabled", "true");
    else el.removeAttribute("aria-disabled");
  });
  qa("[data-se-busy-in]", root).forEach(function (el) {
    busy(el, el.dataset.seBusyIn.split(/\s+/).indexOf(st) > -1);
  });
  qa("details[data-se-open-in]", root).forEach(function (el) {
    el.open = el.dataset.seOpenIn.split(/\s+/).indexOf(st) > -1;
  });
  qa("[data-se-long]", root).forEach(function (el) {
    if (el.dataset.seOrig === undefined) el.dataset.seOrig = el.textContent;
    el.textContent = st === "long" ? el.dataset.seLong : el.dataset.seOrig;
  });
}
var SCR = {};
var PREP = {};
function resolveDialog(root, st) {
  var id = null;
  if (root.dataset.seDlgSingle) id = root.dataset.seDlgSingle;
  else if (root.dataset.seDlgMap) id = JSON.parse(root.dataset.seDlgMap)[st] || null;
  else if (root.dataset.seDlgPrefix) id = root.dataset.seDlgPrefix + st;
  if (id && !byId(id)) id = null;
  return id;
}
function dPrepare(d, st) {
  qa("[data-se-error]", d).forEach(function (el) {
    el.hidden = !(st && el.dataset.seErrorOpen === st);
  });
  qa('[data-se-act="failonce"]', d).forEach(function (b) {
    b._failed = st === "failed";
  });
  lockDialog(d, false);
  qa("[data-se-act]", d).forEach(function (b) {
    busy(b, false);
  });
}
function stateChanged(root, chip, forced) {
  var st = forced || root.dataset.state;
  var name = root.dataset.seScreen;
  generic(root, st);
  var id = chip ? resolveDialog(root, st) : null;
  if (chip) closeToasts();
  if (SCR[name]) SCR[name](root, st, chip);
  if (id) {
    closeAllDialogs();
    var d = byId(id);
    dPrepare(d, st);
    if (SCR[name] && SCR[name].prepare) SCR[name].prepare(root, st, d);
    dOpen(d);
    if (d.hasAttribute("data-se-autorun")) {
      setTimeout(function () {
        var b = q("[data-se-act]", d);
        if (b && d.open) b.click();
      }, 700);
    }
    if (SCR[name] && SCR[name].opened) SCR[name].opened(root, st, d);
  }
}
document.addEventListener("click", function (e) {
  var b = e.target.closest && e.target.closest("[data-state-btn]");
  if (b) {
    var root = b.closest("[data-se-screen]");
    if (root) {
      setTimeout(function () {
        stateChanged(root, true);
      }, 0);
    }
    return;
  }
  var oc = e.target.closest && e.target.closest("[data-se-open-cur]");
  if (oc) {
    var r = oc.closest("[data-se-screen]");
    var st = r.dataset.state;
    var id = resolveDialog(r, st);
    var forced = null;
    if (!id && r.dataset.seDlgDefault) {
      id = r.dataset.seDlgDefault;
      forced = r.dataset.seDlgDefaultState || st;
    }
    if (!id) return;
    closeAllDialogs();
    var d = byId(id);
    var eff = forced || st;
    dPrepare(d, eff);
    var name = r.dataset.seScreen;
    if (SCR[name]) SCR[name](r, eff, true);
    if (SCR[name] && SCR[name].prepare) SCR[name].prepare(r, eff, d);
    dOpen(d);
    if (d.hasAttribute("data-se-autorun")) {
      setTimeout(function () {
        var bb = q("[data-se-act]", d);
        if (bb && d.open) bb.click();
      }, 700);
    }
    if (SCR[name] && SCR[name].opened) SCR[name].opened(r, eff, d);
  }
});
/* a page button that opens a dialog (data-open of runtime.js) starts it fresh */
document.addEventListener(
  "click",
  function (e) {
    var t = e.target.closest && e.target.closest("[data-open]");
    if (!t || t.hasAttribute("data-state-btn")) return;
    var d = byId(t.dataset.open);
    if (!d) return;
    if (t.getAttribute("aria-disabled") === "true") {
      e.stopImmediatePropagation();
      return;
    }
    var root = t.closest("[data-se-screen]");
    dPrepare(d, null);
    if (root && !t.closest("dialog") && PREP[root.dataset.seScreen])
      PREP[root.dataset.seScreen](root, d, t);
  },
  true
);

/* ---------------------------------------------------------------- page buttons: busy, status text, toast, next state */
document.addEventListener("click", function (e) {
  var b = e.target.closest && e.target.closest("[data-se-busy]");
  if (
    !b ||
    b.getAttribute("aria-busy") === "true" ||
    b.getAttribute("aria-disabled") === "true" ||
    b.disabled
  )
    return;
  var root = b.closest("[data-se-screen]");
  busy(b, true);
  say(b.dataset.seStatus, b.dataset.seBusyText || "Wird gespeichert …");
  setTimeout(
    function () {
      busy(b, false);
      say(
        b.dataset.seStatus,
        b.dataset.seDoneText !== undefined ? b.dataset.seDoneText : "Fertig."
      );
      if (b.dataset.seToast) toast(b.dataset.seToast, b.dataset.seMsg || "Erledigt.");
      if (b.dataset.seNext && root) {
        applyState(root, b.dataset.seNext);
        generic(root, b.dataset.seNext);
        if (SCR[root.dataset.seScreen]) SCR[root.dataset.seScreen](root, b.dataset.seNext, false);
      }
    },
    ms(+b.dataset.seBusy || 1500)
  );
});

/* ---------------------------------------------------------------- dialog action: busy, error, toast, close */
document.addEventListener("click", function (e) {
  var b = e.target.closest && e.target.closest("[data-se-act]");
  if (!b || b.getAttribute("aria-busy") === "true") return;
  var d = b.closest("dialog");
  var err = q("[data-se-error]", d);
  if (err) err.hidden = true;
  busy(b, true);
  lockDialog(d, true);
  var mode = b.dataset.seAct;
  setTimeout(
    function () {
      busy(b, false);
      lockDialog(d, false);
      if (mode === "failonce" && !b._failed) {
        b._failed = true;
        if (err) err.hidden = false;
        b.focus();
        return;
      }
      d.close();
      if (b.dataset.seToast) toast(b.dataset.seToast, b.dataset.seMsg || "Erledigt.");
      say(b.dataset.seLive, b.dataset.seLiveText || "");
      (b.dataset.seThen || "")
        .split(/\s+/)
        .filter(Boolean)
        .forEach(function (tok) {
          var p = tok.split(":");
          var el = byId(p[1]);
          if (p[0] === "hide" && el) {
            el.hidden = true;
            focusMain();
          } else if (p[0] === "close" && el && el.open) el.close();
        });
    },
    ms(+b.dataset.seMs || 1300)
  );
});

/* ---------------------------------------------------------------- licenses: filter by name, version or licence */
function slcFilter(root) {
  var input = q("[data-slc-input]", root);
  var v = input.value.trim().toLowerCase();
  var rows = qa("[data-slc-row]", root);
  var shown = 0;
  rows.forEach(function (r) {
    var hit = !v || r.dataset.slcRow.indexOf(v) > -1;
    r.hidden = !hit;
    if (hit) shown++;
  });
  qa("[data-slc-group]", root).forEach(function (g) {
    g.hidden = !qa("[data-slc-row]", g).some(function (r) {
      return !r.hidden;
    });
  });
  var empty = q("[data-slc-empty]", root);
  if (empty) empty.hidden = shown > 0;
  var clear = q("[data-slc-clear]", root);
  if (clear) clear.hidden = !input.value;
  var cnt = q("[data-slc-count]", root);
  if (cnt) {
    cnt.textContent = !v
      ? rows.length + " Bibliotheken"
      : shown
        ? shown + " von " + rows.length + " Bibliotheken für „" + input.value.trim() + "“"
        : "Keine Bibliothek gefunden für „" + input.value.trim() + "“";
  }
  input.removeAttribute("aria-invalid");
}
SCR.licenses = function (root, st) {
  var map = JSON.parse(root.dataset.seQuery || "{}");
  q("[data-slc-input]", root).value = map[st] || "";
  slcFilter(root);
};
document.addEventListener("input", function (e) {
  var root = e.target.closest && e.target.closest("[data-se-screen=licenses]");
  if (root && e.target.matches("[data-slc-input]")) slcFilter(root);
});
document.addEventListener("keydown", function (e) {
  var root = e.target.closest && e.target.closest("[data-se-screen=licenses]");
  if (root && e.target.matches("[data-slc-input]") && e.key === "Escape" && e.target.value) {
    e.preventDefault();
    e.target.value = "";
    slcFilter(root);
  }
});
document.addEventListener(
  "click",
  function (e) {
    var root = e.target.closest && e.target.closest("[data-se-screen=licenses]");
    if (!root) return;
    var clear = e.target.closest("[data-slc-clear]");
    var reset = e.target.closest("[data-slc-reset]");
    if (!clear && !reset) return;
    e.stopImmediatePropagation();
    var input = q("[data-slc-input]", root);
    input.value = "";
    slcFilter(root);
    input.focus();
  },
  true
);

/* ---------------------------------------------------------------- manual IP dialog */
var IPRE = /^((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)$/;
function mipTokens(v) {
  return v.split(/[\s,;]+/).filter(Boolean);
}
function mipParts(d) {
  return {
    ta: q("[data-mip-ta]", d),
    count: q("[data-mip-count]", d),
    err: q("#dmi-err", d),
    errText: q("[data-mip-err-text]", d),
    fail: q("[data-mip-fail]", d),
    save: q("[data-mip-save]", d),
    label: q("[data-mip-save-label]", d),
  };
}
function mipCount(d) {
  var p = mipParts(d);
  var t = mipTokens(p.ta.value);
  var ok = t.filter(function (x) {
    return IPRE.test(x);
  }).length;
  var bad = t.length - ok;
  p.count.textContent = !t.length
    ? "Noch keine Adresse eingegeben."
    : ok +
      (ok === 1 ? " gültige Adresse erkannt" : " gültige Adressen erkannt") +
      (bad ? ", " + bad + " ungültig." : ".");
}
function mipValidate(d, show) {
  var p = mipParts(d);
  var t = mipTokens(p.ta.value);
  var bad = t.filter(function (x) {
    return !IPRE.test(x);
  });
  var msg = "";
  if (bad.length) msg = "Ungültiges Format: " + bad.join(", ");
  else if (!t.length && show === "submit") msg = "Bitte mindestens eine IP-Adresse eingeben.";
  var on = !!msg && !!show;
  p.err.hidden = !on;
  p.errText.textContent = on ? msg : "";
  if (on) p.ta.setAttribute("aria-invalid", "true");
  else p.ta.removeAttribute("aria-invalid");
  return !msg;
}
function mipView(d, v) {
  qa("[data-mip-view]", d).forEach(function (el) {
    el.hidden = el.dataset.mipView !== v;
  });
}
function mipSave(d, dur) {
  var p = mipParts(d);
  if (p.save.getAttribute("aria-busy") === "true") return;
  var tokens = mipTokens(p.ta.value);
  p.fail.hidden = true;
  busy(p.save, true);
  p.label.textContent = "Speichere...";
  p.ta.readOnly = true;
  lockDialog(d, true);
  setTimeout(
    function () {
      busy(p.save, false);
      p.label.textContent = "Speichern";
      p.ta.readOnly = false;
      lockDialog(d, false);
      if (
        tokens.some(function (x) {
          return /\.99$/.test(x);
        })
      ) {
        p.fail.hidden = false;
        p.save.focus();
        return;
      }
      mipDone(d, tokens);
    },
    ms(dur || 1400)
  );
}
function mipDone(d, tokens) {
  var list = q("[data-mip-done-list]", d);
  list.innerHTML = tokens
    .map(function (x) {
      return "<li>" + esc(x) + "</li>";
    })
    .join("");
  var n = tokens.length;
  q("[data-mip-done-text]", d).textContent =
    n +
    (n === 1 ? " Adresse wird" : " Adressen werden") +
    " bei der nächsten Suche zusätzlich geprüft.";
  mipView(d, "done");
  var h = q("#dmi-done-t", d);
  if (h) {
    h.tabIndex = -1;
    h.focus();
  }
  d._saved = n;
}
document.addEventListener("submit", function (e) {
  var f = e.target.closest && e.target.closest("[data-mip]");
  if (!f) return;
  var d = f.closest("dialog");
  if (!mipValidate(d, "submit")) {
    mipParts(d).ta.focus();
    return;
  }
  mipSave(d);
});
document.addEventListener("click", function (e) {
  var b = e.target.closest && e.target.closest("[data-mip-save]");
  if (!b) return;
  var d = b.closest("dialog");
  e.preventDefault();
  if (b.getAttribute("aria-busy") === "true") return;
  if (!mipValidate(d, "submit")) {
    mipParts(d).ta.focus();
    return;
  }
  mipSave(d);
});
document.addEventListener("input", function (e) {
  var ta = e.target.closest && e.target.closest("[data-mip-ta]");
  if (!ta) return;
  var d = ta.closest("dialog");
  mipCount(d);
  var p = mipParts(d);
  if (!p.err.hidden) mipValidate(d, true);
  p.fail.hidden = true;
});
document.addEventListener("focusout", function (e) {
  var ta = e.target.closest && e.target.closest("[data-mip-ta]");
  if (!ta || !ta.value.trim()) return;
  mipValidate(ta.closest("dialog"), true);
});
document.addEventListener("keydown", function (e) {
  var ta = e.target.closest && e.target.closest("[data-mip-ta]");
  if (ta && e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    q("[data-mip-save]", ta.closest("dialog")).click();
  }
});
document.addEventListener("click", function (e) {
  var f = e.target.closest && e.target.closest("[data-mip-finish]");
  if (!f) return;
  var d = f.closest("dialog");
  var n = d._saved || 0;
  var box = byId("dmi-saved");
  if (box) {
    box.hidden = false;
    q("[data-mip-saved-text]", box).textContent =
      n +
      (n === 1 ? " Adresse gespeichert." : " Adressen gespeichert.") +
      " Die nächste Suche prüft sie zusätzlich.";
  }
});
var MIP_STATES = {
  idle: "",
  multi: "192.168.1.100\n192.168.1.101\n192.168.1.102",
  invalid: "192.168.1.100\n192.168.1.300\nwohnzimmer.local",
  busy: "192.168.1.100\n192.168.1.101\n192.168.1.102",
  failed: "192.168.1.100\n192.168.1.99",
  success: "192.168.1.100\n192.168.1.101\n192.168.1.102",
  long: "192.168.1.100\n192.168.1.101\n192.168.1.102\n192.168.1.103\n192.168.1.104\n192.168.1.105\n192.168.1.106\n192.168.1.107\n192.168.1.108\n192.168.1.109\n192.168.1.110\n192.168.1.256\nwohnzimmer-lautsprecher-gross-stereopaar-links.fritz.box.heimnetz.example\n192.168.1.111",
};
function mipApply(root, st) {
  var d = byId("dmi-dlg");
  var p = mipParts(d);
  mipView(d, "form");
  busy(p.save, false);
  p.label.textContent = "Speichern";
  p.ta.readOnly = false;
  p.fail.hidden = true;
  lockDialog(d, false);
  p.ta.value = MIP_STATES[st] || "";
  mipCount(d);
  mipValidate(d, st === "invalid" || st === "long");
  if (st === "failed") p.fail.hidden = false;
  if (st === "success") mipDone(d, mipTokens(p.ta.value));
}
SCR.manualip = function (root, st, chip) {
  if (chip) mipApply(root, st);
};
SCR.manualip.opened = function (root, st, d) {
  if (st === "busy") mipSave(d, 2600);
};
PREP.manualip = function (root, d) {
  mipApply(root, "idle");
};
if (byId("dmi-dlg")) mipCount(byId("dmi-dlg"));

/* ---------------------------------------------------------------- remove device: state "done" */
SCR.remove = function (root, st, chip) {
  var c1 = byId("drm-card-1");
  var c2 = byId("drm-card-2");
  if (!chip) return;
  if (c1) c1.hidden = false;
  if (c2) c2.hidden = false;
  say("drm-live", "");
  if (st === "done") {
    c1.hidden = true;
    say("drm-live", "„Wohnzimmer“ wurde entfernt.");
    toast("success", "„Wohnzimmer“ wurde entfernt.");
  }
};

/* ---------------------------------------------------------------- stepper (3 steps of the stereo dialog) */
var ST_HID = {
  completed: ", erledigt",
  current: ", aktueller Schritt",
  pending: ", offen",
  error: ", Fehler",
};
function stRender(nav, sts) {
  var lis = qa(".ui-stepper-item", nav);
  var cur = 0;
  lis.forEach(function (li, i) {
    var st = sts[i];
    if (st === "current" || st === "error") cur = i;
    li.className = "ui-stepper-item ui-stepper-item--" + st;
    if (st === "current" || st === "error") li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
    var marker =
      st === "completed" ? svg("check", 16) : st === "error" ? svg("x", 16) : String(i + 1);
    li.innerHTML =
      '<span class="ui-stepper-main"><span class="ui-stepper-marker" aria-hidden="true">' +
      marker +
      '</span><span class="ui-stepper-label">' +
      esc(li.dataset.label) +
      '<span class="visually-hidden">' +
      ST_HID[st] +
      "</span></span></span>";
  });
  if (
    sts.every(function (s) {
      return s === "completed";
    })
  )
    cur = lis.length - 1;
  var comp = q(".ui-stepper-compact", nav);
  if (comp)
    comp.innerHTML =
      "Schritt <b>" + (cur + 1) + "</b> von " + lis.length + " · " + esc(lis[cur].dataset.label);
}

/* ---------------------------------------------------------------- stereo pair: cards and create dialog */
var ST_OPS = [
  ["Lautsprecher prüfen", "Beide Lautsprecher sind erreichbar.", "1,1 s"],
  ["Auf dem linken Lautsprecher einrichten", "Das Paar ist links angelegt.", "2,4 s"],
  ["Auf dem rechten Lautsprecher einrichten", "Das Paar ist rechts angelegt.", "2,2 s"],
  ["Ergebnis prüfen", "Beide Lautsprecher melden das Paar.", "0,9 s"],
];
var ST_WORD = {
  done: "Fertig",
  running: "Läuft",
  failed: "Fehlgeschlagen",
  skipped: "Übersprungen",
  pending: "Wartet",
};
function stItem(state, op, detail) {
  var icon =
    state === "done"
      ? svg("circle-check", 22)
      : state === "failed"
        ? svg("circle-x", 22)
        : state === "skipped"
          ? svg("skip", 20)
          : state === "running"
            ? '<span class="ui-spinner ui-spinner--sm"></span>'
            : '<span class="ui-statuslist-ring"></span>';
  var msg =
    state === "done"
      ? op[1]
      : state === "running"
        ? "Wird eingerichtet …"
        : state === "failed"
          ? detail[0]
          : "";
  return (
    '<li class="ui-statuslist-item ui-statuslist-item--' +
    state +
    '"' +
    (state === "running" ? ' aria-current="step"' : "") +
    '><span class="ui-statuslist-icon" aria-hidden="true">' +
    icon +
    '</span><div class="ui-statuslist-main"><span class="ui-statuslist-label">' +
    esc(op[0]) +
    "</span>" +
    (msg ? '<span class="ui-statuslist-msg">' + esc(msg) + "</span>" : "") +
    (state === "failed" && detail[1]
      ? '<code class="ui-statuslist-detail" tabindex="0">' + esc(detail[1]) + "</code>"
      : "") +
    '</div><div class="ui-statuslist-meta"><span class="ui-statuslist-state">' +
    ST_WORD[state] +
    "</span>" +
    (state === "done" || state === "failed"
      ? '<span class="ui-statuslist-time">' + op[2] + "</span>"
      : "") +
    "</div></li>"
  );
}
function stList(d, states, detail) {
  var ul = q("[data-st-list]", d);
  ul.innerHTML = states
    .map(function (s, i) {
      return stItem(s, ST_OPS[i], detail || ["", ""]);
    })
    .join("");
  var run = states.indexOf("running");
  var fail = states.indexOf("failed");
  var n = run > -1 ? run : fail > -1 ? fail : states.length - 1;
  q("[data-st-announce]", d).textContent =
    "Schritt " + (n + 1) + " von 4: " + ST_OPS[n][0] + ", " + ST_WORD[states[n]].toLowerCase();
}
var ST_VIEW = {
  pick: "pick",
  sides: "sides",
  running: "run",
  failed: "run",
  degraded: "run",
  done: "run",
};
var ST_STEPPER = {
  pick: ["current", "pending", "pending"],
  sides: ["completed", "current", "pending"],
  running: ["completed", "completed", "current"],
  failed: ["completed", "completed", "error"],
  degraded: ["completed", "completed", "error"],
  done: ["completed", "completed", "completed"],
};
var ST_FOOT = {
  pick: "pick",
  sides: "sides",
  running: "run",
  failed: "failed",
  degraded: "degraded",
  done: "done",
};
function stStep(d, step, focus) {
  d.dataset.stStep = step;
  qa("[data-st-view]", d).forEach(function (v) {
    v.hidden = v.dataset.stView !== ST_VIEW[step];
    v.tabIndex = -1;
  });
  qa("[data-st-foot]", d).forEach(function (f) {
    f.hidden = f.dataset.stFoot !== ST_FOOT[step];
  });
  stRender(q("[data-st-stepper]", d), ST_STEPPER[step]);
  var cb = q("[data-st-closebtn]", d);
  cb.setAttribute("aria-label", step === "running" ? "Im Hintergrund fortsetzen" : "Schließen");
  qa("[data-st-res]", d).forEach(function (r) {
    r.hidden = r.dataset.stRes !== step;
  });
  q("[data-st-hint]", d).hidden = step !== "running";
  if (step === "running") stList(d, ["done", "running", "pending", "pending"]);
  if (step === "failed")
    stList(
      d,
      ["done", "failed", "skipped", "skipped"],
      ["Die Kopplung wurde nicht bestätigt.", "stereo_pair_verification_failed"]
    );
  if (step === "degraded")
    stList(
      d,
      ["done", "done", "failed", "skipped"],
      ["Der rechte Lautsprecher hat die Kopplung nicht angenommen.", "stereo_pair_degraded"]
    );
  if (step === "done") stList(d, ["done", "done", "done", "done"]);
  if (focus !== false) {
    var v = q("[data-st-view]:not([hidden])", d);
    if (step === "pick") {
      var first = q(".ui-selcard-input:not(:disabled)", d);
      if (first) first.focus();
    } else if (step === "sides") {
      var h = byId("dst-sides-t");
      if (h) {
        h.tabIndex = -1;
        h.focus();
      }
    } else if (v) v.focus({ preventScroll: true });
  }
}
function stBoxes(d) {
  return qa(".ui-selcard-input[type=checkbox]:not([data-blocked])", d);
}
function stSelect(d, names) {
  var boxes = stBoxes(d);
  boxes.forEach(function (b) {
    b.checked = names.indexOf(b.dataset.name) > -1;
  });
  if (boxes[0]) boxes[0].dispatchEvent(new Event("change", { bubbles: true }));
  stCount(d);
}
function stChosen(d) {
  return stBoxes(d).filter(function (b) {
    return b.checked;
  });
}
function stCount(d) {
  var n = stChosen(d).length;
  var out = byId("dst-pick-count");
  out.textContent =
    n +
    " von 2 ausgewählt" +
    (n < 2 ? ". Wähle noch " + (2 - n) + (n === 1 ? " Lautsprecher." : " Lautsprecher.") : ".");
  var next = q("[data-st-next]", d);
  if (n === 2) next.removeAttribute("aria-disabled");
  else next.setAttribute("aria-disabled", "true");
}
function stSetSides(d) {
  var c = stChosen(d).map(function (b) {
    return b.dataset.name;
  });
  if (c.length < 2) c = ["Office left", "Office right"];
  q("[data-st-left]", d).textContent = c[0];
  q("[data-st-right]", d).textContent = c[1];
  var def = c[0] + " + " + c[1];
  q("[data-st-default-name]", d).textContent = def;
  q("[data-st-name]", d).placeholder = def;
}
function stTimers(d) {
  (d._timers || []).forEach(clearTimeout);
  d._timers = [];
}
function stRun(d, nofail) {
  stTimers(d);
  stStep(d, "running", false);
  var name = q("[data-st-name]", d).value.toLowerCase();
  var failAt = nofail ? -1 : /fehler/.test(name) ? 1 : /teil/.test(name) ? 2 : -1;
  var i = 0;
  function tick() {
    var states = ST_OPS.map(function (o, k) {
      return k < i ? "done" : k === i ? "running" : "pending";
    });
    stList(d, states);
    d._timers.push(
      setTimeout(function () {
        if (i === failAt) {
          stStep(d, failAt === 1 ? "failed" : "degraded", false);
          stNotify(d, false);
          return;
        }
        i++;
        if (i >= ST_OPS.length) {
          stStep(d, "done", false);
          stNotify(d, true);
          return;
        }
        tick();
      }, ms(1100))
    );
  }
  tick();
  var h = q("[data-st-view]:not([hidden])", d);
  if (h) h.focus({ preventScroll: true });
}
function stNotify(d, ok) {
  if (d.open) {
    var f = q("[data-st-foot]:not([hidden]) .btn-primary", d);
    if (f) f.focus();
    return;
  }
  if (ok) toast("success", "Stereopaar erstellt");
  else
    toast("error", "Das Stereopaar konnte nicht erstellt werden", {
      action: "Details",
      persistent: true,
    });
}
SCR.stereo = function (root, st, chip) {
  if (!chip) return;
  ["dst-card-active", "dst-card-degraded", "dst-card-imported"].forEach(function (id) {
    var c = byId(id);
    if (c) c.hidden = false;
  });
  say("dst-live", "");
};
SCR.stereo.prepare = function (root, st, d) {
  if (d.id === "dst-dlg") {
    stTimers(d);
    q("[data-st-name]", d).value = "";
    d._nofail = false;
    if (st === "pick") {
      stSelect(d, ["Office left"]);
      stStep(d, "pick", false);
    } else if (st === "sides") {
      stSelect(d, ["Office left", "Office right"]);
      stSetSides(d);
      stStep(d, "sides", false);
    } else {
      stSelect(d, ["Office left", "Office right"]);
      stSetSides(d);
      stStep(d, st, false);
    }
  } else if (d.id === "dst-dissolve") {
    stDissolveText(
      d,
      "Office left + Office right",
      "Office left",
      "Office right",
      "dst-card-active"
    );
  } else if (d.id === "dst-repair") {
    stRepairText(d, "Regal links + Regal rechts", "dst-card-degraded");
  }
};
SCR.stereo.opened = function (root, st, d) {
  if (d.id === "dst-dlg") {
    var first = q("[data-st-view]:not([hidden]) .ui-selcard-input:not(:disabled)", d);
    if (st === "pick" && first) first.focus();
    else if (st === "sides") {
      var h = byId("dst-sides-t");
      if (h) h.focus();
    }
  }
};
function stDissolveText(d, name, left, right, card) {
  q("[data-st-dissolve-text]", d).textContent =
    "„" + name + "“ wird aufgelöst. " + left + " und " + right + " spielen danach wieder einzeln.";
  var ok = q("[data-st-dissolve-ok]", d);
  ok.dataset.seMsg = "Stereopaar „" + name + "“ aufgelöst";
  ok.dataset.seThen = "hide:" + card;
}
function stRepairText(d, name, card) {
  q("#dst-repair-d", d).textContent =
    "„" +
    name +
    "“ ist unterbrochen. Beim Reparieren werden beide Lautsprecher auf einen sauberen Zustand zurückgesetzt. Danach kannst du das Stereopaar neu erstellen.";
  var ok = q("[data-se-act]", d);
  ok.dataset.seThen = "hide:" + card;
}
function stOpenDlg(step) {
  var root = q("[data-se-screen=stereo]");
  var d = byId("dst-dlg");
  closeAllDialogs();
  dPrepare(d, step);
  SCR.stereo.prepare(root, step, d);
  dOpen(d);
  SCR.stereo.opened(root, step, d);
}
document.addEventListener("click", function (e) {
  var T = e.target;
  var root = T.closest && T.closest("[data-se-screen=stereo]");
  if (!root) return;
  var o = T.closest("[data-st-open]");
  if (o) {
    if (o.getAttribute("aria-disabled") === "true") {
      var ids = (o.getAttribute("aria-describedby") || "").split(" ").filter(function (id) {
        var el = byId(id);
        return el && !el.hidden;
      });
      say("dst-live", ids.length ? byId(ids[0]).textContent : "");
      return;
    }
    return stOpenDlg("pick");
  }
  if (T.closest("[data-st-open-run]")) return stOpenDlg("running");
  var dis = T.closest("[data-st-dissolve]");
  if (dis) {
    var dd = byId("dst-dissolve");
    dPrepare(dd, null);
    stDissolveText(dd, dis.dataset.name, dis.dataset.left, dis.dataset.right, dis.dataset.card);
    dOpen(dd);
    return;
  }
  var rep = T.closest("[data-st-repair-card]");
  if (rep) {
    var rd = byId("dst-repair");
    dPrepare(rd, null);
    stRepairText(rd, rep.dataset.name, rep.dataset.card);
    dOpen(rd);
    return;
  }
  var d = T.closest("dialog[data-st-dialog]");
  if (!d) return;
  if (T.closest("[data-st-next]")) {
    var nx = T.closest("[data-st-next]");
    if (nx.getAttribute("aria-disabled") === "true") return;
    stSetSides(d);
    stStep(d, "sides");
  } else if (T.closest("[data-st-back]")) {
    stTimers(d);
    stStep(d, d.dataset.stStep === "sides" ? "pick" : "sides");
  } else if (T.closest("[data-st-create]")) {
    stRun(d, d._nofail);
  } else if (T.closest("[data-st-retry]")) {
    d._nofail = true;
    stRun(d, true);
  } else if (T.closest("[data-st-swap]")) {
    var l = q("[data-st-left]", d);
    var r = q("[data-st-right]", d);
    var lm = l.nextElementSibling;
    var rm = r.nextElementSibling;
    var t = l.textContent;
    l.textContent = r.textContent;
    r.textContent = t;
    var tm = lm.textContent;
    lm.textContent = rm.textContent;
    rm.textContent = tm;
    var def = l.textContent + " + " + r.textContent;
    q("[data-st-default-name]", d).textContent = def;
    q("[data-st-name]", d).placeholder = def;
    q("[data-st-swap-live]", d).textContent =
      "Seiten getauscht: links " + l.textContent + ", rechts " + r.textContent + ".";
  } else if (T.closest("[data-st-finish]")) {
    toast("success", "Stereopaar erstellt");
    say("dst-live", "Stereopaar „" + q("[data-st-default-name]", d).textContent + "“ erstellt.");
  } else if (T.closest("[data-st-bg]")) {
    say("dst-live", "Das Stereopaar wird im Hintergrund erstellt.");
  }
});
document.addEventListener("change", function (e) {
  var d = e.target.closest && e.target.closest("dialog[data-st-dialog]");
  if (d && e.target.matches(".ui-selcard-input")) stCount(d);
});
document.addEventListener(
  "cancel",
  function (e) {
    if (
      e.target.dataset &&
      e.target.dataset.stDialog !== undefined &&
      e.target.dataset.stStep === "running"
    ) {
      say("dst-live", "Das Stereopaar wird im Hintergrund erstellt.");
    }
  },
  true
);

/* ---------------------------------------------------------------- radio search */
var STATIONS = [
  ["Radio Paradise", "USA", ["eclectic", "rock"], "MP3", 128, "radioparadise.com"],
  ["Radio Paradise Mellow Mix", "USA", ["chillout", "mellow"], "AAC", 64, "radioparadise.com"],
  [
    "Radio Bremen Nordwestradio mit einem außergewöhnlich langen Sendernamen für den Umbruchtest",
    "Deutschland",
    ["information", "kultur"],
    "AAC",
    96,
    "nordwestradio.de",
  ],
  ["SWR3", "Deutschland", ["pop", "news"], "MP3", 128, "swr3.de"],
  ["SWR1 Baden-Württemberg", "Deutschland", ["oldies", "pop"], "MP3", 128, "swr1.de"],
  [
    "Deutschlandfunk Kultur",
    "Deutschland",
    ["kultur", "news"],
    "AAC",
    128,
    "deutschlandfunkkultur.de",
  ],
  ["Antenne Bayern", "Deutschland", ["pop", "hits"], "MP3", 192, "antenne.de"],
  ["Bayern 3", "Deutschland", ["pop", "news"], "MP3", 128, "br.de"],
  ["1LIVE", "Deutschland", ["pop", "rock"], "MP3", 128, "wdr.de"],
  ["Radio Swiss Jazz", "Schweiz", ["jazz"], "MP3", 128, "radioswissjazz.ch"],
  ["FM4 Radio Österreich", "Österreich", ["alternative", "indie"], "MP3", 192, "fm4.orf.at"],
  ["Radio Eins", "Deutschland", ["pop", "rock"], "MP3", 128, "radioeins.de"],
  ["WDR 2 Rheinland", "Deutschland", ["pop", "news"], "MP3", 128, "wdr.de"],
  ["Klassik Radio", "Deutschland", ["klassik"], "MP3", 128, "klassikradio.de"],
  ["Jazz Radio Berlin", "Deutschland", ["jazz", "soul"], "MP3", 128, "jazzradio.de"],
  ["Radio X Frankfurt", "Deutschland", ["rock", "indie"], "MP3", 128, "radiox.de"],
  ["Ö3", "Österreich", ["pop", "news"], "AAC", 128, "oe3.orf.at"],
  ["Rock Antenne", "Deutschland", ["rock", "metal"], "MP3", 192, "rockantenne.de"],
  ["Radio Austria Jazz", "Österreich", ["jazz"], "MP3", 128, "radio-austria.example"],
  ["NDR 2 Niedersachsen", "Deutschland", ["pop", "news"], "MP3", 128, "ndr.de"],
  ["Radio Kiepenkerl", "Deutschland", ["country", "pop"], "MP3", 128, "kiepenkerl.example"],
  ["Rockabilly Radio Tirol", "Österreich", ["rock", "rockabilly"], "MP3", 96, "rockabilly.example"],
  ["Smooth Jazz Zürich", "Schweiz", ["jazz", "smooth"], "AAC", 64, "smoothjazz.example"],
  ["Rock FM Hamburg", "Deutschland", ["rock"], "MP3", 128, "rockfm.example"],
];
function initials(n) {
  var w = n
    .replace(/[^\wÄÖÜäöüß ]/g, "")
    .split(/\s+/)
    .filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "?").slice(0, 2)).toUpperCase();
}
function tone(n) {
  var h = 0;
  for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) % 8;
  return h;
}
function dp(d) {
  return {
    q: q("[data-drs-q]", d),
    box: q("[data-drs-box]", d),
    hint: q("[data-drs-hint]", d),
    err: q("#drs-err", d),
    count: q("[data-drs-count]", d),
    results: q("[data-drs-results]", d),
    clear: q("[data-drs-clear]", d),
  };
}
function seg(d, sel) {
  var on = q(sel + ' [aria-checked="true"]', d);
  return on ? on.dataset.v : "";
}
function segSet(d, sel, v) {
  qa(sel + " .ui-seg-btn", d).forEach(function (b) {
    var on = b.dataset.v === v;
    b.setAttribute("aria-checked", on ? "true" : "false");
    b.tabIndex = on ? 0 : -1;
  });
}
function rowHtml(i, s) {
  return (
    '<li><button type="button" class="ui-hit" tabindex="-1" data-drs-station="' +
    i +
    '"><span class="ui-hit-avatar" aria-hidden="true">' +
    esc(initials(s[0])) +
    '</span><span class="ui-hit-main"><span class="ui-hit-title">' +
    esc(s[0]) +
    '</span><span class="ui-hit-sub">' +
    esc(s[2][0] + " · " + s[1]) +
    '</span></span><span class="ui-hit-chevron">' +
    svg("down", 18) +
    '<span class="ui-spinner ui-spinner--sm" aria-hidden="true"></span></span></button></li>'
  );
}
function skeleton(n) {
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
function stateBox(kind, icon, title, text, action) {
  return (
    '<div class="ui-state ui-state--inline ui-state--compact' +
    (kind ? " ui-state--" + kind : "") +
    '"' +
    (kind === "error" ? ' role="alert"' : "") +
    '><div class="ui-state-icon">' +
    svg(icon, 28) +
    '</div><h3 class="ui-state-title">' +
    esc(title) +
    '</h3><p class="ui-state-text">' +
    esc(text) +
    "</p>" +
    (action ? '<div class="ui-state-actions">' + action + "</div>" : "") +
    "</div>"
  );
}
var DRS_PAGE = 6;
function drsRoving(d) {
  var rows = qa(".ui-hit:not(.ui-hit--skeleton)", dp(d).results);
  rows.forEach(function (r, i) {
    r.tabIndex = i === 0 ? 0 : -1;
  });
}
function drsHits(d) {
  var P = dp(d);
  var v = P.q.value.trim().toLowerCase();
  var type = seg(d, "[data-drs-type]");
  return STATIONS.map(function (s, i) {
    return [i, s];
  }).filter(function (x) {
    var s = x[1];
    var hay = type === "country" ? s[1] : type === "tag" ? s[2].join(" ") : s[0];
    return hay.toLowerCase().indexOf(v) > -1;
  });
}
function drsHint(d) {
  var P = dp(d);
  var type = seg(d, "[data-drs-type]");
  P.q.placeholder =
    type === "country"
      ? "z.B. Germany, Austria…"
      : type === "tag"
        ? "z.B. rock, jazz, pop…"
        : "z.B. SWR3, BBC Radio…";
  var len = P.q.value.trim().length;
  P.hint.textContent =
    len > 0 && len < 2
      ? "Noch 1 Zeichen: mindestens 2 Zeichen eingeben."
      : "Mindestens 2 Zeichen eingeben, um zu suchen.";
  P.clear.hidden = !P.q.value;
  P.hint.hidden = len >= 2;
}
function drsIdle(d) {
  var P = dp(d);
  P.box.removeAttribute("aria-busy");
  P.results.removeAttribute("aria-busy");
  P.q.removeAttribute("aria-invalid");
  P.err.hidden = true;
  P.count.textContent = "";
  P.results.innerHTML = stateBox(
    "",
    "search",
    "Finde deinen Sender",
    "Suche nach Name, Land oder Genre. Die Treffer erscheinen hier."
  );
}
function drsLoading(d) {
  var P = dp(d);
  P.box.setAttribute("aria-busy", "true");
  P.results.setAttribute("aria-busy", "true");
  P.count.textContent = "Suche läuft …";
  P.err.hidden = true;
  P.results.innerHTML =
    '<ul class="ui-hits" aria-busy="true" aria-label="Sender werden geladen">' +
    skeleton(5) +
    "</ul>";
}
function drsList(d, hits, shown, max) {
  var P = dp(d);
  P.box.removeAttribute("aria-busy");
  P.results.removeAttribute("aria-busy");
  P.err.hidden = true;
  P.q.removeAttribute("aria-invalid");
  var more = shown < hits.length && !max;
  P.results.innerHTML =
    '<ul class="ui-hits" aria-label="Sender" data-drs-list>' +
    hits
      .slice(0, shown)
      .map(function (x) {
        return rowHtml(x[0], x[1]);
      })
      .join("") +
    (more
      ? '<li class="ui-hits-more"><button type="button" class="btn btn-secondary ui-btn--edge" data-drs-more data-busy-ignore><span class="ui-btn-slot ui-btn-slot--edge"><span class="ui-spinner ui-spinner--sm" aria-hidden="true"></span></span>Mehr anzeigen</button></li>'
      : "") +
    "</ul>" +
    (max
      ? '<div class="wz-status ui-banner ui-banner--sm" role="status"><span class="wz-icon">' +
        svg("alert", 20) +
        '</span><div class="wz-status-body"><span class="wz-status-text">Maximum (200) erreicht. Grenze deine Suche weiter ein, um bestimmte Sender zu finden.</span></div></div>'
      : "");
  P.count.textContent = max
    ? "Es werden 200 von 200 Sendern angezeigt."
    : "Es werden " + shown + " von " + hits.length + " Sendern angezeigt.";
  d._hits = hits;
  d._shown = shown;
  drsRoving(d);
}
function drsMax(d) {
  var P = dp(d);
  var hits = [];
  for (var i = 0; i < 200; i++)
    hits.push([
      i % STATIONS.length,
      [
        STATIONS[i % STATIONS.length][0] +
          (i >= STATIONS.length ? " " + (Math.floor(i / STATIONS.length) + 1) : ""),
        STATIONS[i % STATIONS.length][1],
        STATIONS[i % STATIONS.length][2],
      ],
    ]);
  P.box.removeAttribute("aria-busy");
  P.results.removeAttribute("aria-busy");
  P.results.innerHTML =
    '<ul class="ui-hits" aria-label="Sender" data-drs-list>' +
    hits
      .map(function (x) {
        return rowHtml(x[0], x[1]);
      })
      .join("") +
    '</ul><div class="wz-status ui-banner ui-banner--sm" role="status"><span class="wz-icon">' +
    svg("alert", 20) +
    '</span><div class="wz-status-body"><span class="wz-status-text">Maximum (200) erreicht. Grenze deine Suche weiter ein, um bestimmte Sender zu finden.</span></div></div>';
  P.count.textContent = "Es werden 200 von 200 Sendern angezeigt.";
  drsRoving(d);
}
function drsSearch(d, immediate) {
  var P = dp(d);
  clearTimeout(d._qt);
  drsHint(d);
  var v = P.q.value.trim();
  var my = (d._run = (d._run || 0) + 1);
  if (v.length < 2) return drsIdle(d);
  drsLoading(d);
  d._qt = setTimeout(
    function () {
      if (my !== d._run) return;
      if (/^fehler/i.test(v)) {
        P.box.removeAttribute("aria-busy");
        P.err.hidden = true;
        P.count.textContent = "";
        P.results.removeAttribute("aria-busy");
        P.results.innerHTML = stateBox(
          "error",
          "circle-x",
          "Suche nicht möglich",
          "Der Sendersuchdienst antwortet nicht. Prüfe die Internetverbindung des Geräts.",
          '<button type="button" class="btn btn-outline" data-drs-retry>Erneut versuchen</button>'
        );
        return;
      }
      var hits = drsHits(d);
      if (!hits.length) {
        P.box.removeAttribute("aria-busy");
        P.results.removeAttribute("aria-busy");
        P.count.textContent = "Keine Sender gefunden";
        P.results.innerHTML = stateBox(
          "",
          "radio",
          "Keine Sender gefunden",
          "Versuche einen anderen Namen, ein Land oder ein Genre, zum Beispiel „Jazz“ oder „SWR“."
        );
        return;
      }
      drsList(d, hits, Math.min(DRS_PAGE, hits.length), false);
    },
    immediate ? ms(200) : ms(700)
  );
}
function drsStatic(d, mode, query) {
  var P = dp(d);
  clearTimeout(d._qt);
  d._run = (d._run || 0) + 1;
  P.q.value = query || "";
  drsHint(d);
  if (mode === "loading") return drsLoading(d);
  var hits = drsHits(d);
  if (mode === "error") {
    P.err.hidden = true;
    P.count.textContent = "";
    P.results.innerHTML = stateBox(
      "error",
      "circle-x",
      "Suche nicht möglich",
      "Der Sendersuchdienst antwortet nicht. Prüfe die Internetverbindung des Geräts.",
      '<button type="button" class="btn btn-outline" data-drs-retry>Erneut versuchen</button>'
    );
    P.box.removeAttribute("aria-busy");
    return;
  }
  if (mode === "empty") {
    P.count.textContent = "Keine Sender gefunden";
    P.results.innerHTML = stateBox(
      "",
      "radio",
      "Keine Sender gefunden",
      "Versuche einen anderen Namen, ein Land oder ein Genre, zum Beispiel „Jazz“ oder „SWR“."
    );
    return;
  }
  if (mode === "max") return drsMax(d);
  drsList(d, hits, Math.min(DRS_PAGE, hits.length), false);
}
function drsViewSet(d, v) {
  d.dataset.drsView = v;
  qa("[data-drs-view]", d).forEach(function (el) {
    el.hidden = el.dataset.drsView.split(/\s+/).indexOf(v) < 0;
  });
  var tw = q("[data-drs-typewrap]", d);
  if (tw) tw.hidden = v === "manual";
  qa("[data-drs-foot]", d).forEach(function (f) {
    f.hidden = f.dataset.drsFoot !== v;
  });
  d._lastView = v;
}
function drsDetail(d, idx, instant) {
  var s = STATIONS[idx];
  var loading = q("[data-drs-detail-loading]", d);
  var body = q("[data-drs-detail-body]", d);
  d._cur = idx;
  var fill = function () {
    var av = q("[data-drs-d-avatar]", d);
    av.className = "ui-avatar ui-avatar--64 ui-avatar--t" + tone(s[0]);
    av.innerHTML =
      '<span class="ui-avatar-text" aria-hidden="true">' + esc(initials(s[0])) + "</span>";
    av.setAttribute("aria-label", "Logo " + s[0]);
    q("[data-drs-d-name]", d).textContent = s[0];
    q("[data-drs-d-country]", d).textContent = s[1];
    q("[data-drs-d-codec]", d).textContent = s[3];
    q("[data-drs-d-bitrate]", d).textContent = s[4] + " kbps";
    q("[data-drs-d-host]", d).textContent = s[5];
    q("[data-drs-d-tags]", d).innerHTML = s[2]
      .map(function (t) {
        return '<li class="ui-badge ui-badge--small">' + esc(t) + "</li>";
      })
      .join("");
    loading.hidden = true;
    body.hidden = false;
    var h = q("[data-drs-d-name]", d);
    h.focus();
  };
  drsViewSet(d, "detail");
  if (instant) return fill();
  loading.hidden = false;
  body.hidden = true;
  setTimeout(fill, ms(600));
}
function drsSave(d, dur) {
  var b = q("[data-drs-save]", d);
  if (b.getAttribute("aria-busy") === "true") return;
  busy(b, true);
  lockDialog(d, true);
  setTimeout(
    function () {
      busy(b, false);
      lockDialog(d, false);
      var s = STATIONS[d._cur || 0];
      drsCommit(d, s[0]);
    },
    ms(dur || 1400)
  );
}
function drsCommit(d, name) {
  d.close();
  toast("success", "Preset 3 gespeichert.");
  say("drs-live", "Preset 3: " + name);
  var p = byId("drs-p3");
  if (p) {
    var t = q(".ui-trunc-inner", p);
    if (t) t.textContent = name;
    var a = q(".ui-avatar-text", p);
    if (a) a.textContent = initials(name);
    var m = q(".ui-preset-main", p);
    if (m) m.title = name;
  }
}
function drsManualCheck(d, show) {
  var url = q('[data-drs-m="url"]', d);
  var name = q('[data-drs-m="name"]', d);
  var logo = q('[data-drs-m="logo"]', d);
  var re = /^https?:\/\/[^\s/$.?#][^\s]*$/i;
  var okUrl = re.test(url.value.trim());
  var okLogo = !logo.value.trim() || re.test(logo.value.trim());
  var okName = !!name.value.trim();
  [
    [url, okUrl, "drs-m1e", !!url.value.trim() || show],
    [logo, okLogo, "drs-m3e", true],
  ].forEach(function (x) {
    var on = !x[1] && x[3];
    byId(x[2]).hidden = !on;
    if (on) x[0].setAttribute("aria-invalid", "true");
    else x[0].removeAttribute("aria-invalid");
  });
  var btn = q("[data-drs-use]", d);
  var ready = okUrl && okName && okLogo;
  if (ready) btn.removeAttribute("aria-disabled");
  else btn.setAttribute("aria-disabled", "true");
  var reason = q("[data-drs-m-reason]", d);
  reason.textContent = ready
    ? "Bereit: Der Sender wird auf Preset 3 gespeichert."
    : !okUrl
      ? "Gib eine gültige Stream-URL ein."
      : !okName
        ? "Gib einen Sendernamen ein."
        : "Prüfe die Logo-URL.";
  return { ok: ready, url: url, name: name, logo: logo, okUrl: okUrl, okName: okName };
}
function drsApply(root, st) {
  var d = byId("drs-dlg");
  clearTimeout(d._qt);
  lockDialog(d, false);
  busy(q("[data-drs-save]", d), false);
  busy(q("[data-drs-use]", d), false);
  q("[data-drs-fail]", d).hidden = true;
  segSet(d, "[data-drs-type]", "name");
  segSet(d, "[data-drs-provider]", st === "manual" ? "manual" : "tunein");
  ["url", "name", "logo"].forEach(function (k) {
    q('[data-drs-m="' + k + '"]', d).value = "";
  });
  drsManualCheck(d, false);
  byId("drs-m1e").hidden = true;
  q('[data-drs-m="url"]', d).removeAttribute("aria-invalid");
  drsViewSet(d, "search");
  var P = dp(d);
  P.q.value = "";
  drsHint(d);
  drsIdle(d);
  if (st === "searching") drsStatic(d, "loading", "swr");
  else if (st === "results") drsStatic(d, "list", "radio");
  else if (st === "max") drsStatic(d, "max", "radio");
  else if (st === "empty") drsStatic(d, "empty", "zzzz");
  else if (st === "error") drsStatic(d, "error", "fehler");
  else if (st === "detail" || st === "saving") {
    drsStatic(d, "list", "radio");
    drsDetail(d, 0, true);
  } else if (st === "manual") {
    drsViewSet(d, "manual");
  }
}
SCR.radio = function (root, st, chip) {
  if (chip) drsApply(root, st);
};
SCR.radio.opened = function (root, st, d) {
  if (st === "saving") drsSave(d, 2600);
  else if (st === "manual") {
    var u = q('[data-drs-m="url"]', d);
    if (u) u.focus();
  } else if (st === "detail") {
    q("[data-drs-d-name]", d).focus();
  } else {
    var inp = q("[data-drs-q]", d);
    if (inp && !inp.closest("[hidden]")) inp.focus();
  }
};
PREP.radio = function (root, d) {
  drsApply(root, "idle");
};
document.addEventListener("input", function (e) {
  var d = e.target.closest && e.target.closest("[data-drs-dialog]");
  if (!d) return;
  if (e.target.matches("[data-drs-q]")) {
    drsHint(d);
    clearTimeout(d._qt);
    var v = e.target.value.trim();
    if (v.length < 2) {
      d._run = (d._run || 0) + 1;
      drsIdle(d);
    } else {
      d._qt = setTimeout(function () {
        drsSearch(d, false);
      }, ms(400));
    }
  } else if (e.target.matches("[data-drs-m]")) {
    drsManualCheck(d, false);
    q("[data-drs-fail]", d).hidden = true;
  }
});
document.addEventListener("focusout", function (e) {
  var d = e.target.closest && e.target.closest("[data-drs-dialog]");
  if (d && e.target.matches("[data-drs-m]"))
    drsManualCheck(d, e.target.matches('[data-drs-m="url"]'));
});
document.addEventListener("keydown", function (e) {
  var d = e.target.closest && e.target.closest("[data-drs-dialog]");
  if (!d) return;
  if (e.target.matches("[data-drs-q]")) {
    if (e.key === "Enter") {
      e.preventDefault();
      drsSearch(d, true);
    } else if (e.key === "Escape" && e.target.value) {
      e.preventDefault();
      e.stopPropagation();
      e.target.value = "";
      d._run = (d._run || 0) + 1;
      clearTimeout(d._qt);
      drsHint(d);
      drsIdle(d);
    }
  } else if (e.target.classList.contains("ui-hit") && e.target.closest("[data-drs-list]")) {
    var rows = qa(".ui-hit", e.target.closest("[data-drs-list]"));
    var i = rows.indexOf(e.target);
    var n = null;
    if (e.key === "ArrowDown") n = rows[Math.min(rows.length - 1, i + 1)];
    else if (e.key === "ArrowUp") n = rows[Math.max(0, i - 1)];
    else if (e.key === "Home") n = rows[0];
    else if (e.key === "End") n = rows[rows.length - 1];
    if (n) {
      e.preventDefault();
      rows.forEach(function (r) {
        r.tabIndex = r === n ? 0 : -1;
      });
      n.focus();
    }
  }
  /* segmented controls: the arrow keys choose, then the search starts again (runtime-player has already updated aria-checked) */
  if (e.target.classList.contains("ui-seg-btn") && /^Arrow|Home|End/.test(e.key))
    setTimeout(function () {
      drsSegChanged(d, e.target.closest("[data-seg]"));
    }, 0);
});
function drsSegChanged(d, g) {
  if (!g) return;
  if (g.hasAttribute("data-drs-provider")) {
    var p = seg(d, "[data-drs-provider]");
    if (p === "manual") {
      drsViewSet(d, "manual");
      drsManualCheck(d, false);
    } else {
      if (d.dataset.drsView === "manual") drsViewSet(d, "search");
      drsSearch(d, true);
    }
  } else if (g.hasAttribute("data-drs-type")) {
    drsSearch(d, true);
  }
}
document.addEventListener("click", function (e) {
  var d = e.target.closest && e.target.closest("[data-drs-dialog]");
  if (!d) return;
  var T = e.target;
  var sb = T.closest(".ui-seg-btn");
  if (sb) {
    setTimeout(function () {
      drsSegChanged(d, sb.closest("[data-seg]"));
    }, 0);
    return;
  }
  var row = T.closest("[data-drs-station]");
  if (row) {
    if (row.getAttribute("aria-busy") === "true") return;
    busy(row, true);
    setTimeout(function () {
      busy(row, false);
      d._returnRow = row;
      drsDetail(d, +row.dataset.drsStation, false);
    }, ms(500));
    return;
  }
  var more = T.closest("[data-drs-more]");
  if (more) {
    if (more.getAttribute("aria-busy") === "true") return;
    busy(more, true);
    setTimeout(function () {
      var hits = d._hits;
      var from = d._shown;
      var to = Math.min(hits.length, from + 4);
      var li = more.closest("li");
      for (var i = from; i < to; i++)
        li.insertAdjacentHTML("beforebegin", rowHtml(hits[i][0], hits[i][1]));
      d._shown = to;
      busy(more, false);
      var P = dp(d);
      P.count.textContent = "Es werden " + to + " von " + hits.length + " Sendern angezeigt.";
      if (to >= hits.length) {
        var prev = li.previousElementSibling;
        li.remove();
        if (prev) {
          var f = q(".ui-hit", prev);
          if (f) f.focus();
        }
      }
    }, ms(800));
    return;
  }
  if (T.closest("[data-drs-retry]")) {
    var P2 = dp(d);
    P2.q.value = "Radio";
    drsSearch(d, true);
    return;
  }
  if (T.closest("[data-drs-clear]")) {
    return;
  }
  if (T.closest("[data-drs-back]")) {
    drsViewSet(d, "search");
    var r = d._returnRow;
    if (r && r.isConnected) {
      r.tabIndex = 0;
      r.focus();
    } else dp(d).q.focus();
    return;
  }
  if (T.closest("[data-drs-save]")) return drsSave(d);
  var use = T.closest("[data-drs-use]");
  if (use) {
    if (use.getAttribute("aria-busy") === "true") return;
    var c = drsManualCheck(d, true);
    if (!c.ok) {
      (c.okUrl ? c.name : c.url).focus();
      return;
    }
    busy(use, true);
    lockDialog(d, true);
    q("[data-drs-fail]", d).hidden = true;
    setTimeout(function () {
      busy(use, false);
      lockDialog(d, false);
      if (/offline/i.test(c.url.value)) {
        q("[data-drs-fail]", d).hidden = false;
        use.focus();
        return;
      }
      drsCommit(d, c.name.value.trim());
    }, ms(1400));
  }
});
/* the search clear button of own search fields: keep runtime-feedback.js (which would look for [data-search]) out of it */
document.addEventListener(
  "click",
  function (e) {
    var c = e.target.closest && e.target.closest("[data-se-own] .ui-search-clear");
    var d = c && c.closest("[data-drs-dialog]");
    if (!c) return;
    e.stopImmediatePropagation();
    if (d) {
      var P = dp(d);
      P.q.value = "";
      d._run = (d._run || 0) + 1;
      clearTimeout(d._qt);
      drsHint(d);
      drsIdle(d);
      P.q.focus();
    }
  },
  true
);

/* ---------------------------------------------------------------- toast page: every state chip shows a real toast */
SCR.toast = function (root, st, chip) {
  if (!chip) return;
  var msgs = {
    info: ["info", "Gerätesuche läuft bereits. Bitte warten ..."],
    success: ["success", "Preset 3 gespeichert."],
    warning: [
      "warning",
      "Es ist noch kein Preset gespeichert. Weise zuerst einem Preset einen Sender zu.",
    ],
    error: ["error", "Fehler bei der Gerätesuche. Bitte versuche es erneut."],
  };
  if (msgs[st]) toast(msgs[st][0], msgs[st][1]);
  else if (st === "action")
    toast("error", "Küche (SoundTouch 20) antwortet nicht.", {
      title: "Bluetooth nicht erreichbar",
      action: "Erneut versuchen",
      persistent: true,
    });
  else if (st === "queue") {
    var b = document.createElement("button");
    b.type = "button";
    b.hidden = true;
    b.setAttribute("data-toast-burst", "");
    document.body.appendChild(b);
    b.click();
    b.remove();
  } else if (st === "long") {
    toast(
      "warning",
      "Verbindungsüberprüfungsfehler bei Wohnzimmer-Lautsprecher-Groß-Stereopaar-Links (192.168.100.200:8090/api/v1/status)"
    );
    toast(
      "success",
      "3 neue Geräte gefunden:\nKüche (192.168.1.12)\nWohnzimmer Lautsprecher Groß Stereopaar Links (192.168.100.200)\nBad (192.168.1.13)"
    );
  }
};

/* ---------------------------------------------------------------- toast region sits below the state bar and the 64 px header, like in the app */
function placeToasts() {
  var bar = q(".d-statebar");
  qa("[data-toast-region]").forEach(function (r) {
    r.style.top = (bar ? bar.offsetHeight : 0) + 64 + 8 + "px";
  });
}
window.addEventListener("resize", placeToasts);
document.addEventListener("click", function (e) {
  if (e.target.closest && e.target.closest("[data-state-btn]")) setTimeout(placeToasts, 0);
});

/* ---------------------------------------------------------------- a scrolling dialog body without any focusable content gets tabindex 0 (keyboard scrolling, WCAG 2.1.1) */
var FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
function scrollA11y(d) {
  if (!d.open) return;
  qa(".dlg-body", d).forEach(function (b) {
    var scrolls = b.scrollHeight > b.clientHeight + 1;
    var hasFocusable = qa(FOCUSABLE, b).some(function (x) {
      return x !== b && x.offsetParent !== null;
    });
    if (scrolls && !hasFocusable) {
      b.tabIndex = 0;
      b.setAttribute("role", "region");
      var t = q(".dlg-title", d);
      if (t && t.id) b.setAttribute("aria-labelledby", t.id);
    } else if (b.getAttribute("role") === "region" && b.hasAttribute("data-se-sr")) {
      b.removeAttribute("tabindex");
    }
    if (scrolls && !hasFocusable) b.setAttribute("data-se-sr", "");
  });
}
qa("dialog").forEach(function (d) {
  var t = null;
  var run = function () {
    clearTimeout(t);
    t = setTimeout(function () {
      scrollA11y(d);
    }, 60);
  };
  new MutationObserver(run).observe(d, {
    attributes: true,
    subtree: true,
    childList: true,
    attributeFilter: ["open", "hidden", "aria-busy"],
  });
  window.addEventListener("resize", run);
});

/* ---------------------------------------------------------------- init */
placeToasts();
qa("[data-se-screen]").forEach(function (root) {
  generic(root, root.dataset.state);
  if (SCR[root.dataset.seScreen]) SCR[root.dataset.seScreen](root, root.dataset.state, false);
});
var ST_INIT = byId("dst-dlg");
if (ST_INIT) {
  stStep(ST_INIT, "pick", false);
  stCount(ST_INIT);
}
var DRS_INIT = byId("drs-dlg");
if (DRS_INIT) {
  drsApply(null, "idle");
}
