/* Behaviour of the group C demos (patterns-wizard.css): stepper, step frame, device header, checklist, choice card, copyable code,
   countdown, status list, progress. Event delegation on document; every data attribute starts with the component name
   (data-stepper-*, data-frame-*, data-devhead-*, data-checklist-*, data-choice-*, data-copycode-*, data-countdown-*, data-statuslist-*, data-wprog-*).
   build.mjs sorts runtime files by name, so this file runs BEFORE runtime.js: icons it knows are converted here. */
var P = {
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  "circle-check": '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  "circle-x": '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/>',
  alert:
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  play: '<path d="M6 3l14 9-14 9z"/>',
  pause: '<path d="M14 4h4v16h-4zM6 4h4v16H6z"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  trash:
    '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  radio:
    '<circle cx="12" cy="12" r="2"/><path d="M4.93 19.07a10 10 0 0 1 0-14.14M7.76 16.24a6 6 0 0 1 0-8.48M16.24 7.76a6 6 0 0 1 0 8.48M19.07 4.93a10 10 0 0 1 0 14.14"/>',
  speaker: '<rect x="4" y="2" width="16" height="20" rx="2"/><circle cx="12" cy="14" r="4"/><path d="M12 6h.01"/>',
  refresh:
    '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 3v5h8"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  skip: '<path d="M5 4l10 8-10 8zM19 5v14"/>',
  "arrow-right": '<path d="M5 12h14M12 5l7 7-7 7"/>',
  "arrow-left": '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  power: '<path d="M12 2v10M18.4 6.6a9 9 0 1 1-12.8 0"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  hourglass:
    '<path d="M5 22h14M5 2h14M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2"/>',
  settings:
    '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>'
};
function ico(n, s) {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    (P[n] || "") + "</svg>"
  );
}
function $(s, r) {
  return (r || document).querySelector(s);
}
function $$(s, r) {
  return Array.prototype.slice.call((r || document).querySelectorAll(s));
}
function icons(r) {
  $$("i[data-icon]", r).forEach(function (i) {
    if (!P[i.dataset.icon]) return;
    var t = document.createElement("span");
    t.innerHTML = ico(i.dataset.icon, +i.dataset.s || 18);
    i.replaceWith(t.firstChild);
  });
}
function setText(id, text) {
  var el = document.getElementById(id);
  if (el) el.textContent = text;
}
function spinner() {
  return '<span class="spinner-small" aria-hidden="true" style="border-color:rgba(var(--rgb-ink),.3);border-top-color:var(--color-text-primary)"></span>';
}

/* ---------------------------------------------------------------- Stepper */
var ST_HID = {
  completed: ", erledigt",
  current: ", aktueller Schritt",
  pending: ", offen",
  skipped: ", übersprungen",
  error: ", Fehler"
};
function stepperRender(nav) {
  var lis = $$(".ui-stepper-item", nav);
  var clickable = nav.hasAttribute("data-stepper-clickable");
  var init = (nav.getAttribute("data-stepper-init") || "").split(",");
  lis.forEach(function (li, i) {
    if (!li.dataset.stepperStatus) li.dataset.stepperStatus = init[i] || "pending";
  });
  var cur = -1;
  lis.forEach(function (li, i) {
    if (cur < 0 && (li.dataset.stepperStatus === "current" || li.dataset.stepperStatus === "error")) cur = i;
  });
  if (cur < 0) {
    lis.forEach(function (li, i) {
      if (li.dataset.stepperStatus === "completed") cur = i;
    });
  }
  lis.forEach(function (li, i) {
    var st = li.dataset.stepperStatus;
    li.className = "ui-stepper-item ui-stepper-item--" + st;
    if (st === "current" || st === "error") li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
    var marker =
      st === "completed" ? ico("check", 16) : st === "skipped" ? ico("minus", 16) : st === "error" ? ico("x", 16) : String(i + 1);
    var tag = clickable && st === "completed" ? "button" : "span";
    var attr = tag === "button" ? ' type="button" data-stepper-go="' + i + '"' : "";
    li.innerHTML =
      "<" + tag + ' class="ui-stepper-main"' + attr + '><span class="ui-stepper-marker" aria-hidden="true">' + marker +
      '</span><span class="ui-stepper-label">' + li.dataset.stepperLabel + '<span class="visually-hidden">' + ST_HID[st] +
      "</span></span></" + tag + ">";
  });
  var comp = $("[data-stepper-compact]", nav);
  if (comp && cur >= 0) {
    comp.innerHTML = "Schritt <b>" + (cur + 1) + "</b> von " + lis.length + " · " + lis[cur].dataset.stepperLabel;
  }
  return { lis: lis, cur: cur };
}
function stepperSay(nav, text) {
  if (nav.id) setText(nav.id + "-out", text);
}
$$("[data-stepper]").forEach(stepperRender);
document.addEventListener("click", function (e) {
  var act = e.target.closest("[data-stepper-act]");
  if (act) {
    var nav = document.getElementById(act.dataset.stepperFor);
    var r = stepperRender(nav);
    var lis = r.lis;
    var cur = r.cur;
    var a = act.dataset.stepperAct;
    if (a === "reset") {
      lis.forEach(function (li) {
        li.dataset.stepperStatus = "";
      });
      stepperRender(nav);
      stepperSay(nav, "Zurückgesetzt: Schritt 3 ist aktuell, Schritt 2 wurde übersprungen.");
      return;
    }
    if (cur < 0) cur = 0;
    if (a === "next" || a === "skip") {
      if (cur >= lis.length - 1 && lis[cur].dataset.stepperStatus === "completed") return;
      lis[cur].dataset.stepperStatus = a === "skip" ? "skipped" : "completed";
      if (cur + 1 < lis.length) lis[cur + 1].dataset.stepperStatus = "current";
      cur = Math.min(cur + 1, lis.length - 1);
    } else if (a === "prev") {
      if (cur === 0) return;
      lis[cur].dataset.stepperStatus = "pending";
      lis[cur - 1].dataset.stepperStatus = "current";
      cur -= 1;
    } else if (a === "error") {
      lis[cur].dataset.stepperStatus = "error";
    }
    stepperRender(nav);
    var st = lis[cur].dataset.stepperStatus;
    stepperSay(
      nav,
      st === "error"
        ? "Schritt " + (cur + 1) + " (" + lis[cur].dataset.stepperLabel + ") ist fehlgeschlagen."
        : st === "completed"
          ? "Alle Schritte erledigt."
          : "Schritt " + (cur + 1) + " (" + lis[cur].dataset.stepperLabel + ") ist aktuell."
    );
    return;
  }
  var go = e.target.closest("[data-stepper-go]");
  if (go) {
    var n = go.closest("[data-stepper]");
    var idx = +go.dataset.stepperGo;
    $$(".ui-stepper-item", n).forEach(function (li, i) {
      if (i === idx) li.dataset.stepperStatus = "current";
      else if (i > idx) li.dataset.stepperStatus = "pending";
    });
    stepperRender(n);
    stepperSay(n, "Zurück zu Schritt " + (idx + 1) + " (" + $$(".ui-stepper-item", n)[idx].dataset.stepperLabel + ").");
    var m = $$(".ui-stepper-item", n)[idx];
    var f = m && $(".ui-stepper-main", m);
    if (f && f.focus) f.focus();
  }
});

/* ---------------------------------------------------------------- StepFrame */
function frameUpdate(root) {
  var boxes = $$("[data-frame-check]", root);
  var ok = boxes.every(function (c) {
    return c.checked;
  });
  var next = $("[data-frame-next]", root);
  var reason = $("[data-frame-reason]", root);
  if (ok) next.removeAttribute("aria-disabled");
  else next.setAttribute("aria-disabled", "true");
  reason.classList.toggle("ui-stepframe-reason--ready", ok);
  $("[data-frame-reason-text]", reason).textContent = ok ? reason.dataset.textReady : reason.dataset.textBlocked;
  $(".ui-stepframe-reason-icon", reason).innerHTML = ico(ok ? "circle-check" : "info", 16);
}
$$("[data-frame]").forEach(frameUpdate);
document.addEventListener("change", function (e) {
  var root = e.target.closest("[data-frame]");
  if (root && e.target.matches("[data-frame-check]")) frameUpdate(root);
});
document.addEventListener("click", function (e) {
  var root = e.target.closest("[data-frame]");
  if (!root) return;
  var out = $("[data-frame-out]", root.parentElement) || $("[data-frame-out]", root);
  var next = e.target.closest("[data-frame-next]");
  if (next) {
    if (next.getAttribute("aria-disabled") === "true") {
      e.preventDefault();
      if (out) out.textContent = "Weiter ist gesperrt. Grund: " + $("[data-frame-reason-text]", root).textContent;
      return;
    }
    if (next.getAttribute("aria-busy") === "true") return;
    var html = next.innerHTML;
    next.setAttribute("aria-busy", "true");
    next.innerHTML = '<span class="spinner-small" aria-hidden="true"></span>Weiter …';
    setTimeout(function () {
      next.removeAttribute("aria-busy");
      next.innerHTML = html;
      if (out) out.textContent = "Weiter zu Schritt 2 (Demo, es passiert nichts weiter).";
    }, 1200);
  }
  if (e.target.closest("[data-frame-back]") && out) out.textContent = "Zurück (Demo).";
});

/* ---------------------------------------------------------------- Device header */
document.addEventListener("click", function (e) {
  var b = e.target.closest("[data-devhead-reboot]");
  if (!b || b.disabled || b.getAttribute("aria-busy") === "true") return;
  var root = b.closest("[data-devhead]");
  var live = $("[data-devhead-live]", root);
  var fail = $("[data-devhead-fail]", root);
  var idle = '<i></i>';
  b.className = "btn btn-secondary ui-devhead-reboot";
  b.setAttribute("aria-busy", "true");
  b.innerHTML = spinner() + "<span>Wird gesendet …</span>";
  setTimeout(function () {
    b.removeAttribute("aria-busy");
    if (fail && fail.checked) {
      b.className = "btn btn-secondary ui-devhead-reboot ui-devhead-reboot--error";
      b.innerHTML = ico("x", 18) + "<span>Fehlgeschlagen, erneut senden</span>";
      live.textContent = "Neustart fehlgeschlagen: Das Gerät hat nicht geantwortet.";
      return;
    }
    b.className = "btn btn-secondary ui-devhead-reboot ui-devhead-reboot--sent";
    b.disabled = true;
    b.innerHTML = ico("check", 18) + "<span>Befehl gesendet</span>";
    live.textContent = "Neustart-Befehl gesendet. Das Gerät ist in etwa 100 Sekunden wieder erreichbar.";
    setTimeout(function () {
      b.disabled = false;
      b.className = "btn btn-secondary ui-devhead-reboot";
      b.innerHTML = ico("refresh", 18) + "<span>Gerät neu starten</span>";
      live.textContent = "";
    }, 5000);
  }, 1100);
});

/* ---------------------------------------------------------------- Checklist (gating) */
function checklistUpdate(root) {
  var boxes = $$("[data-gating]", root);
  var left = boxes.filter(function (c) {
    return !c.checked;
  }).length;
  var btn = document.getElementById(root.dataset.checklistGate);
  var reason = document.getElementById(root.dataset.checklistReason);
  var cnt = $("[data-checklist-count]", root);
  if (cnt) cnt.textContent = boxes.length - left + " von " + boxes.length + " erledigt";
  if (left) btn.setAttribute("aria-disabled", "true");
  else btn.removeAttribute("aria-disabled");
  if (reason) {
    reason.textContent = left
      ? "Bitte hake noch " + left + (left === 1 ? " Pflichtpunkt" : " Pflichtpunkte") + " ab."
      : "Alles erledigt, du kannst fortfahren.";
  }
}
$$("[data-checklist-gate]").forEach(checklistUpdate);
document.addEventListener("change", function (e) {
  var root = e.target.closest("[data-checklist-gate]");
  if (root) checklistUpdate(root);
});
document.addEventListener("click", function (e) {
  var b = e.target.closest(".btn[aria-describedby]");
  var root = b && b.closest("[data-checklist-gate]");
  if (root && b.id === root.dataset.checklistGate) {
    if (b.getAttribute("aria-disabled") === "true") e.preventDefault();
    else setText(root.dataset.checklistReason, "Weiter zum nächsten Schritt (Demo).");
  }
});

/* ---------------------------------------------------------------- Choice card */
document.addEventListener("click", function (e) {
  var c = e.target.closest("[data-choice-echo]");
  if (c && !c.disabled) setText(c.dataset.choiceEcho, c.dataset.choiceText);
});
document.addEventListener("change", function (e) {
  var g = e.target.closest("[data-choice-radios]");
  if (g && e.target.type === "radio") setText(g.dataset.choiceRadios, "Gewählt: " + e.target.dataset.label);
});

/* ---------------------------------------------------------------- CopyableCode */
function copyText(root) {
  var code = $(".ui-copycode-pre code", root).cloneNode(true);
  $$(".ui-copycode-prompt", code).forEach(function (p) {
    p.remove();
  });
  return code.textContent;
}
function legacyCopy(text) {
  var ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
  document.body.appendChild(ta);
  ta.select();
  var ok = false;
  try {
    ok = document.execCommand("copy");
  } catch (err) {
    ok = false;
  }
  ta.remove();
  return ok;
}
function copyDone(root, ok) {
  var btn = $("[data-copycode-btn]", root);
  var st = $("[data-copycode-status]", root);
  var compact = root.classList.contains("ui-copycode--compact");
  var label = compact ? "" : "<span>" + (ok ? "Kopiert" : "Nochmal") + "</span>";
  btn.setAttribute("data-copy-state", ok ? "copied" : "failed");
  btn.innerHTML = ico(ok ? "check" : "refresh", 18) + label;
  if (compact) btn.setAttribute("aria-label", ok ? "Kopiert" : "Kopieren fehlgeschlagen, erneut versuchen");
  st.setAttribute("data-tone", ok ? "success" : "error");
  st.innerHTML = ico(ok ? "circle-check" : "circle-x", 16) + "<span></span>";
  $("span", st).textContent = ok ? "In die Zwischenablage kopiert" : "Nicht kopiert. Text markiert, bitte mit Strg+C kopieren.";
  if (compact) st.classList.toggle("visually-hidden", ok);
  if (!ok) {
    var r = document.createRange();
    r.selectNodeContents($(".ui-copycode-pre code", root));
    var s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }
  clearTimeout(root._t);
  root._t = setTimeout(
    function () {
      btn.setAttribute("data-copy-state", "idle");
      btn.innerHTML = ico("copy", 18) + (compact ? "" : "<span>Kopieren</span>");
      if (compact) btn.setAttribute("aria-label", "Pfad kopieren");
      st.removeAttribute("data-tone");
      st.innerHTML = "";
    },
    ok ? 2000 : 7000
  );
}
document.addEventListener("click", function (e) {
  var b = e.target.closest("[data-copycode-btn]");
  var root = b && b.closest("[data-copycode]");
  if (!root) return;
  var text = copyText(root);
  var fail = $("[data-copycode-fail]");
  if (fail && fail.checked) return copyDone(root, false);
  var done = function (ok) {
    copyDone(root, ok);
  };
  var fallback = function () {
    done(legacyCopy(text));
  };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(function () { done(true); }, fallback);
  else fallback();
});

/* ---------------------------------------------------------------- Countdown */
function fmt(sec) {
  var m = Math.floor(sec / 60);
  var s = sec % 60;
  return m + ":" + (s < 10 ? "0" : "") + s;
}
function speak(sec) {
  var m = Math.floor(sec / 60);
  var s = sec % 60;
  var out = [];
  if (m) out.push(m + (m === 1 ? " Minute" : " Minuten"));
  if (s) out.push(s + (s === 1 ? " Sekunde" : " Sekunden"));
  return "Noch " + out.join(" ") + ".";
}
function CD(root) {
  var self = this;
  this.root = root;
  this.total = +root.dataset.countdownSeconds;
  this.poll = +root.dataset.countdownPoll || 0;
  this.succeed = +root.dataset.countdownSucceed || 0;
  this.kind = root.dataset.countdownKind;
  this.title0 = $("[data-countdown-title]", root).textContent;
  this.desc0 = $("[data-countdown-desc]", root).textContent;
  this.icon0 = $("[data-countdown-icon]", root).innerHTML;
  this.attempts = 0;
  this.mode = "running";
  this.say = function (t) {
    $("[data-countdown-live]", root).textContent = t;
    var lg = root.dataset.countdownLog && document.getElementById(root.dataset.countdownLog);
    if (lg) lg.textContent = "Letzte Ansage für Screenreader: " + t;
  };
  this.start(this.total);
  this.timer = setInterval(function () {
    self.tick();
  }, 250);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) self.tick();
  });
}
CD.prototype.start = function (sec) {
  this.end = Date.now() + sec * 1000;
  this.lastSec = null;
  this.mode = "running";
  this.set("running");
  this.tick();
};
CD.prototype.remaining = function () {
  return this.mode === "paused" ? this.pausedLeft : Math.max(0, Math.ceil((this.end - Date.now()) / 1000));
};
CD.prototype.set = function (mode) {
  var r = this.root;
  var t = $("[data-countdown-title]", r);
  var d = $("[data-countdown-desc]", r);
  var ic = $("[data-countdown-icon]", r);
  var acts = $("[data-countdown-actions]", r) || $(".ui-countdown-actions", r);
  var tog = $('[data-countdown-act="toggle"]', r);
  var chk = $('[data-countdown-act="check"]', r);
  var sh = $('[data-countdown-act="shorten"]', r);
  var rt = $('[data-countdown-act="retry"]', r);
  var ov = $('[data-countdown-act="override"]', r);
  r.classList.remove("ui-countdown--paused", "ui-countdown--checking", "ui-countdown--timeout", "ui-countdown--done");
  acts.hidden = false;
  [tog, chk, sh].forEach(function (b) {
    if (b) b.hidden = false;
  });
  if (rt) rt.hidden = true;
  if (ov) ov.hidden = true;
  tog.innerHTML = ico("pause", 18) + "<span>Pausieren</span>";
  tog.disabled = false;
  chk.disabled = false;
  chk.removeAttribute("aria-busy");
  chk.textContent = "Jetzt prüfen";
  if (mode === "running") {
    t.textContent = this.title0;
    d.textContent = this.attempts ? "Noch nicht erreichbar (Abfrage " + this.attempts + "). Nächste folgt automatisch." : this.desc0;
    ic.innerHTML = this.icon0;
  } else if (mode === "paused") {
    r.classList.add("ui-countdown--paused");
    t.textContent = "Pausiert";
    d.textContent = "Die Wartezeit steht, bis du fortsetzt.";
    ic.innerHTML = ico("pause", 22);
    tog.innerHTML = ico("play", 18) + "<span>Fortsetzen</span>";
  } else if (mode === "checking") {
    r.classList.add("ui-countdown--checking");
    t.textContent = "Prüfe, ob das Gerät antwortet …";
    d.textContent = "Das dauert nur einen Moment.";
    ic.innerHTML = '<span class="wz-spinner"></span>';
    tog.disabled = true;
    chk.disabled = false;
    chk.setAttribute("aria-busy", "true");
    chk.innerHTML =
      '<span class="spinner-small" aria-hidden="true" style="border-color:rgba(var(--color-primary-rgb),.3);border-top-color:var(--color-primary-text)"></span>Prüfe …';
  } else if (mode === "timeout") {
    r.classList.add("ui-countdown--timeout");
    t.textContent = "Gerät nach " + this.total + " s nicht erkannt";
    d.textContent = "Es hat nach dem Neustart eventuell per DHCP eine neue IP-Adresse bekommen.";
    ic.innerHTML = ico("alert", 22);
    [tog, chk, sh].forEach(function (b) {
      if (b) b.hidden = true;
    });
    rt.hidden = false;
    ov.hidden = false;
  } else if (mode === "done") {
    r.classList.add("ui-countdown--done");
    t.textContent = this.kind === "device" ? "Gerät ist wieder online" : "Neustart abgeschlossen";
    d.textContent =
      this.kind === "device"
        ? "Wohnzimmer SoundTouch 10 antwortet unter 192.168.1.42."
        : "Das Gerät sollte jetzt wieder erreichbar sein.";
    ic.innerHTML = ico("circle-check", 22);
    acts.hidden = true;
  }
  this.mode = mode;
};
CD.prototype.render = function (left) {
  var r = this.root;
  var done = this.total - left;
  $("[data-countdown-time]", r).textContent = fmt(left);
  var bar = $("[data-countdown-bar]", r);
  bar.setAttribute("aria-valuenow", String(Math.round((done / this.total) * 100)));
  bar.setAttribute("aria-valuetext", "Noch " + fmt(left));
  $(".wz-progress-bar", bar).style.width = (done / this.total) * 100 + "%";
};
CD.prototype.tick = function () {
  if (document.hidden && this.mode === "running") return;
  var left = this.remaining();
  if (this.mode === "running" || this.mode === "checking") {
    this.render(left);
    if (left !== this.lastSec) {
      this.lastSec = left;
      var elapsed = this.total - left;
      if (left > 0 && ((left % 15 === 0 && elapsed > 0) || left === 10)) this.say(speak(left));
      if (this.poll && elapsed > 0 && elapsed % this.poll === 0 && this.mode === "running") this.attempt();
      else if (this.poll && this.mode === "running" && this.attempts === 0) {
        $("[data-countdown-desc]", this.root).textContent =
          "Nächste Abfrage in " + (this.poll - (elapsed % this.poll)) + " s. Das Gerät braucht nach der Wiederherstellung etwas Zeit.";
      }
    }
    if (left === 0 && this.mode === "running") {
      if (this.kind === "device") {
        this.set("timeout");
        this.say("Zeitüberschreitung: Gerät nach " + this.total + " Sekunden nicht erkannt. Erneut versuchen oder manuell bestätigen.");
      } else {
        this.set("done");
        this.say("Neustart abgeschlossen. Das Gerät sollte wieder erreichbar sein.");
      }
    }
  }
};
CD.prototype.attempt = function () {
  this.attempts += 1;
  if (this.succeed && this.attempts >= this.succeed) {
    this.set("done");
    this.say("Gerät ist wieder online.");
  } else {
    $("[data-countdown-desc]", this.root).textContent = "Noch nicht erreichbar (Abfrage " + this.attempts + "). Nächste folgt automatisch.";
  }
};
CD.prototype.act = function (a) {
  var self = this;
  if (a === "toggle") {
    if (this.mode === "paused") {
      this.end = Date.now() + this.pausedLeft * 1000;
      this.set("running");
      this.say("Fortgesetzt. " + speak(this.pausedLeft));
    } else if (this.mode === "running") {
      this.pausedLeft = this.remaining();
      this.set("paused");
      this.say("Pausiert. " + speak(this.pausedLeft));
    }
  } else if (a === "check" && (this.mode === "running" || this.mode === "paused")) {
    var was = this.mode;
    var left = this.remaining();
    this.set("checking");
    this.mode = "checking";
    this.say("Prüfe, ob das Gerät antwortet.");
    setTimeout(function () {
      if (self.mode !== "checking") return;
      self.end = Date.now() + left * 1000;
      self.pausedLeft = left;
      self.set("running");
      self.attempt();
      if (self.mode === "running") self.say("Gerät noch nicht erreichbar. Abfrage " + self.attempts + ".");
      if (was === "paused" && self.mode === "running") self.act("toggle");
    }, 1400);
  } else if (a === "shorten" && this.mode === "running") {
    this.end = Date.now() + 8000;
    this.tick();
  } else if (a === "retry") {
    this.attempts = 0;
    this.start(this.total);
    this.say("Neuer Versuch gestartet.");
  } else if (a === "override") {
    this.set("done");
    $("[data-countdown-title]", this.root).textContent = "Manuell bestätigt";
    $("[data-countdown-desc]", this.root).textContent = "Du hast bestätigt, dass das Gerät wieder erreichbar ist.";
    this.say("Manuell bestätigt: Gerät ist wieder erreichbar.");
  }
};
$$("[data-countdown]").forEach(function (r) {
  r._cd = new CD(r);
});
document.addEventListener("click", function (e) {
  var b = e.target.closest("[data-countdown-act]");
  var r = b && b.closest("[data-countdown]");
  if (r && r._cd) r._cd.act(b.dataset.countdownAct);
});

/* ---------------------------------------------------------------- StatusList */
var SL = {
  pending: { icon: '<span class="ui-statuslist-ring"></span>', word: "Wartet" },
  running: { icon: '<span class="wz-spinner"></span>', word: "Läuft" },
  done: { icon: ico("circle-check", 22), word: "Fertig" },
  skipped: { icon: ico("skip", 20), word: "Übersprungen" },
  failed: { icon: ico("circle-x", 22), word: "Fehlgeschlagen" }
};
function slRow(li, st, extra) {
  var d = li.dataset;
  li.className = "ui-statuslist-item ui-statuslist-item--" + st;
  if (st === "running") li.setAttribute("aria-current", "step");
  else li.removeAttribute("aria-current");
  var msg = st === "running" ? "Wird ausgeführt …" : st === "pending" ? "" : st === "failed" ? "Das hat nicht geklappt." : d.msg;
  li.innerHTML =
    '<span class="ui-statuslist-icon" aria-hidden="true">' + SL[st].icon + '</span><div class="ui-statuslist-main"><span class="ui-statuslist-label"></span>' +
    (msg ? '<span class="ui-statuslist-msg"></span>' : "") + (extra ? '<code class="ui-statuslist-detail" tabindex="0"></code>' : "") +
    '</div><div class="ui-statuslist-meta"><span class="ui-statuslist-state">' + SL[st].word + "</span>" +
    (st === "done" || st === "skipped" || st === "failed" ? '<span class="ui-statuslist-time"></span>' : "") + "</div>";
  $(".ui-statuslist-label", li).textContent = d.label;
  if (msg) $(".ui-statuslist-msg", li).textContent = msg;
  if (extra) $(".ui-statuslist-detail", li).textContent = extra;
  var t = $(".ui-statuslist-time", li);
  if (t) t.textContent = d.dur;
}
$$("[data-statuslist] > li").forEach(function (li) {
  slRow(li, "pending");
});
function slReset(id) {
  var ol = document.getElementById(id);
  clearTimeout(ol._t);
  ol._run = false;
  $$("li", ol).forEach(function (li) {
    slRow(li, "pending");
  });
  var root = ol.closest("[data-statuslist-demo]");
  $("[data-statuslist-sum]", root).textContent = "Noch nicht gestartet.";
  var b = $("[data-statuslist-run]", root);
  b.removeAttribute("aria-busy");
  b.disabled = false;
  $("[data-statuslist-live]", root).textContent = "";
}
document.addEventListener("click", function (e) {
  var rs = e.target.closest("[data-statuslist-reset]");
  if (rs) return slReset(rs.dataset.statuslistReset);
  var run = e.target.closest("[data-statuslist-run]");
  if (!run || run.disabled) return;
  var ol = document.getElementById(run.dataset.statuslistRun);
  var root = ol.closest("[data-statuslist-demo]");
  var live = $("[data-statuslist-live]", root);
  var sum = $("[data-statuslist-sum]", root);
  var failBox = $("[data-statuslist-fail]", root);
  var rows = $$("li", ol);
  var ms = +ol.dataset.stepMs || 1000;
  slReset(ol.id);
  run.disabled = true;
  run.setAttribute("aria-busy", "true");
  var i = 0;
  var counts = { done: 0, skipped: 0, failed: 0 };
  (function step() {
    if (i >= rows.length) {
      run.disabled = false;
      run.removeAttribute("aria-busy");
      sum.textContent = "Ergebnis: " + counts.done + " erledigt, " + counts.skipped + " übersprungen, " + counts.failed + " fehlgeschlagen.";
      live.textContent = sum.textContent;
      return;
    }
    var li = rows[i];
    slRow(li, "running");
    sum.textContent = "Schritt " + (i + 1) + " von " + rows.length + " läuft: " + li.dataset.label;
    ol._t = setTimeout(function () {
      var fail = failBox && failBox.checked && i === 3;
      var st = fail ? "failed" : li.dataset.outcome || "done";
      slRow(li, st, fail ? "grep: /etc/hosts: Permission denied (Beispielausgabe)" : "");
      counts[st] += 1;
      live.textContent = li.dataset.label + ": " + SL[st].word;
      if (fail) {
        run.disabled = false;
        run.removeAttribute("aria-busy");
        sum.textContent = "Abgebrochen bei Schritt " + (i + 1) + ". Ergebnis: " + counts.done + " erledigt, " + counts.skipped + " übersprungen, 1 fehlgeschlagen.";
        live.textContent = sum.textContent;
        return;
      }
      i += 1;
      step();
    }, ms);
  })();
});

/* ---------------------------------------------------------------- Progress patterns */
document.addEventListener("click", function (e) {
  var b = e.target.closest("[data-wprog-run]");
  if (!b) return;
  var root = document.querySelector('[data-wprog="' + b.dataset.wprogRun + '"]');
  var bar = $(".wz-progress", root);
  var fill = $("[data-wprog-bar]", root);
  var val = $("[data-wprog-val]", root);
  var hint = $("[data-wprog-hint]", root);
  clearInterval(root._t);
  var v = 0;
  root._t = setInterval(function () {
    v = Math.min(100, v + 3 + Math.random() * 5);
    var p = Math.round(v);
    fill.style.width = p + "%";
    bar.setAttribute("aria-valuenow", String(p));
    bar.setAttribute("aria-valuetext", p + " Prozent");
    val.textContent = p + " %";
    hint.textContent = p >= 100 ? "Fertig: 3 Dateien, 142,25 MB." : "Kopiere Datei " + Math.min(3, 1 + Math.floor(p / 34)) + " von 3 …";
    if (p >= 100) clearInterval(root._t);
  }, 200);
});
$$("[data-wprog-elapsed]").forEach(function (el) {
  var t0 = Date.now();
  setInterval(function () {
    if (document.hidden) return;
    el.textContent = fmt(Math.floor((Date.now() - t0) / 1000));
  }, 1000);
});

icons();
