/* Behaviour of the group F1 screens (demos-screens-f1.html): wizard entry and setup steps 1-4.
   Every data attribute of this file starts with data-f1 (screen root: data-f1="<screen id>"). Gating, reason line, simulated running ->
   success/error transitions, 30 s auto-check, OS switch, URL validation. Copy buttons, device header and state chips come from
   runtime-wizard.js, runtime.js and runtime-states.js (shared data attributes). The state is read from data-state on the root:
   a MutationObserver re-applies the screen configuration whenever a chip changes it. */
var F1_ICON = {
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  "circle-check": '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  alert:
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01"/>'
};
function f1Ic(n, s) {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    F1_ICON[n] + "</svg>"
  );
}
function f1Q(s, r) {
  return (r || document).querySelector(s);
}
function f1QA(s, r) {
  return Array.prototype.slice.call((r || document).querySelectorAll(s));
}
function f1Fmt(sec) {
  var m = Math.floor(sec / 60);
  var s = sec % 60;
  return m + ":" + (s < 10 ? "0" : "") + s;
}
var F1 = {};
function f1Root(el) {
  return el.closest("[data-f1]");
}
function f1Go(r, st) {
  var b = f1Q('[data-state-btn="' + st + '"]', r);
  if (b) b.click();
}
function f1Say(r, t) {
  var o = f1Q("[data-f1-out]", r);
  if (o) o.textContent = t;
}
function f1Reason(r, txt, mode) {
  var p = f1Q("[data-f1-reason]", r);
  if (!p) return;
  p.classList.toggle("ui-stepframe-reason--ready", mode === "ready");
  p.classList.toggle("f1-reason--warn", mode === "warn");
  f1Q("[data-f1-reason-text]", p).textContent = txt;
  f1Q(".ui-stepframe-reason-icon", p).innerHTML = f1Ic(mode === "ready" ? "circle-check" : mode === "warn" ? "alert" : "info", 16);
}
function f1Next(r, on) {
  var b = f1Q("[data-f1-next]", r);
  if (!b) return;
  if (on) b.removeAttribute("aria-disabled");
  else b.setAttribute("aria-disabled", "true");
}
function f1Back(r, on) {
  var b = f1Q("[data-f1-back]", r);
  if (b) b.disabled = !on;
}
var F1_HID = { completed: ", erledigt", current: ", aktueller Schritt", error: ", Fehler" };
function f1Step(r, status) {
  var li = f1Q(".ui-stepper-item[data-f1-cur]", r);
  if (!li) return;
  li.className = "ui-stepper-item ui-stepper-item--" + status;
  f1Q(".ui-stepper-marker", li).innerHTML = status === "error" ? f1Ic("x", 16) : li.dataset.f1Num;
  f1Q(".visually-hidden", li).textContent = F1_HID[status];
}
function f1Long(r, on) {
  f1QA("[data-f1-long]", r).forEach(function (el) {
    if (el._short === undefined) el._short = el.textContent;
    el.textContent = on ? el.dataset.f1Long : el._short;
  });
}
function f1Busy(btn, label) {
  btn._html = btn.innerHTML;
  btn.setAttribute("aria-busy", "true");
  btn.innerHTML = '<span class="spinner-small" aria-hidden="true"></span>' + label;
}
function f1Unbusy(btn) {
  btn.removeAttribute("aria-busy");
  if (btn._html !== undefined) btn.innerHTML = btn._html;
}
function f1Apply(r) {
  var fn = F1[r.dataset.f1];
  var st = r.dataset.state;
  var prev = r._prev;
  r._prev = st;
  if (fn) fn(r, st, prev);
}
function f1Fail(r) {
  var c = f1Q("[data-f1-fail]", r);
  return !!(c && c.checked);
}

/* ------------------------------------------------------------------ s-wizard-choice */
F1["s-wizard-choice"] = function (r, st) {
  f1Long(r, st === "long");
  f1QA(".ui-choice", r).forEach(function (c) {
    c.disabled = st === "offline";
  });
};

/* ------------------------------------------------------------------ s-wizard-nodevices */
F1["s-wizard-nodevices"] = function () {};

/* ------------------------------------------------------------------ s-w1 */
F1["s-w1"] = function (r, st, prev) {
  f1Long(r, st === "long");
  var boxes = f1QA("[data-f1-check]", r);
  if (st === "ready" && prev !== "ready") boxes.forEach(function (c) { c.checked = true; });
  if (st === "idle" && prev && prev !== "idle") boxes.forEach(function (c) { c.checked = false; });
  var left = boxes.filter(function (c) { return !c.checked; }).length;
  f1Q("[data-f1-count]", r).textContent = boxes.length - left + " von " + boxes.length + " erledigt";
  f1Next(r, !left);
  f1Reason(
    r,
    left
      ? "Hake noch " + left + (left === 1 ? " Punkt" : " Punkte") + " ab, dann kannst du fortfahren."
      : "Alles erledigt, du kannst fortfahren.",
    left ? "blocked" : "ready"
  );
  f1Step(r, "current");
};
function f1Os(r) {
  var v = f1Q("[data-f1-os]", r).value;
  f1QA("[data-f1-panel]", r).forEach(function (p) {
    p.hidden = p.dataset.f1Panel !== v;
  });
}

/* ------------------------------------------------------------------ s-w2 */
function f1CdStart(r, sec) {
  r._cdEnd = Date.now() + sec * 1000;
  r._cdTotal = sec;
  r._cdLast = null;
  f1CdRender(r, sec);
}
function f1CdRender(r, left) {
  var total = r._cdTotal || 30;
  f1Q("[data-f1-cd-time]", r).textContent = f1Fmt(left);
  var bar = f1Q("[data-f1-cd-bar]", r);
  bar.setAttribute("aria-valuenow", String(Math.round(((total - left) / total) * 100)));
  bar.setAttribute("aria-valuetext", "Noch " + f1Fmt(left));
  f1Q(".wz-progress-bar", bar).style.width = ((total - left) / total) * 100 + "%";
  f1Q("[data-f1-cd-desc]", r).textContent =
    "Automatische Prüfung in " + left + (left === 1 ? " Sekunde" : " Sekunden") + ". Der Neustart dauert etwa 100 Sekunden.";
  if (left !== r._cdLast) {
    r._cdLast = left;
    if (left === 15 || left === 10) f1Q("[data-f1-cd-live]", r).textContent = "Automatische Prüfung in " + left + " Sekunden.";
  }
}
function f1Check(r) {
  f1Go(r, "checking");
  f1Say(r, "Prüfe SSH-Verbindung …");
  setTimeout(function () {
    if (r.dataset.state !== "checking") return;
    var bad = f1Fail(r);
    f1Go(r, bad ? "error" : "success");
    f1Say(r, bad ? "SSH nicht erreichbar. Fehlersuche und „Erneut prüfen“ stehen bereit." : "SSH ist erreichbar. Wähle noch, ob SSH dauerhaft aktiv bleiben soll.");
  }, 1600);
}
setInterval(function () {
  f1QA('[data-f1="s-w2"]').forEach(function (r) {
    if (r.dataset.state !== "waiting" || !r._cdEnd) return;
    var left = Math.max(0, Math.ceil((r._cdEnd - Date.now()) / 1000));
    f1CdRender(r, left);
    if (left === 0) {
      r._cdEnd = 0;
      f1Check(r);
    }
  });
}, 250);
F1["s-w2"] = function (r, st, prev) {
  var err = st === "error" || st === "long";
  var wasErr = prev === "error" || prev === "long";
  f1Long(r, st === "long");
  if (st === "waiting" && prev !== "waiting") f1CdStart(r, 30);
  var radios = f1QA("[data-f1-ssh]", r);
  if (st === "decided" && !radios.some(function (x) { return x.checked; })) radios[0].checked = true;
  if (st === "success" && prev !== "success") radios.forEach(function (x) { x.checked = false; });
  var chosen = radios.filter(function (x) { return x.checked; })[0];
  if (err && !wasErr) {
    var d = f1Q("[data-f1-manual]", r);
    if (d) d.open = true;
  }
  var ready = (st === "success" || st === "decided") && !!chosen;
  f1Next(r, ready);
  var txt = {
    waiting: "Weiter geht es, sobald SSH erreichbar ist. Die automatische Prüfung läuft.",
    checking: "Die SSH-Verbindung wird geprüft …",
    error: "SSH ist nicht erreichbar. Prüfe die Fehlersuche und versuche es erneut.",
    long: "SSH ist nicht erreichbar. Prüfe die Fehlersuche und versuche es erneut."
  }[st];
  if (st === "success" || st === "decided") {
    txt = chosen
      ? "SSH ist erreichbar, „" + chosen.dataset.label + "“ gewählt. Du kannst fortfahren."
      : "SSH ist erreichbar. Wähle noch, ob SSH dauerhaft aktiv bleiben soll.";
  }
  f1Reason(r, txt, ready ? "ready" : "blocked");
  f1Step(r, err ? "error" : "current");
};

/* ------------------------------------------------------------------ s-w3 */
setInterval(function () {
  f1QA('[data-f1="s-w3"]').forEach(function (r) {
    if (r.dataset.state !== "creating" || !r._t0) return;
    var sec = Math.floor((Date.now() - r._t0) / 1000);
    f1Q("[data-f1-elapsed]", r).textContent = f1Fmt(sec);
    if (sec >= 8) {
      r._t0 = 0;
      var bad = f1Fail(r);
      f1Go(r, bad ? "error" : "success");
      f1Say(r, bad ? "Backup fehlgeschlagen. Versuche es erneut." : "Backup erstellt: 152,40 MB in 1 Min. 20 Sek.");
    }
  });
}, 500);
F1["s-w3"] = function (r, st, prev) {
  var box = f1Q("[data-f1-skip-box]", r);
  if (st === "skipped" && prev !== "skipped") box.checked = true;
  if (st === "idle" && prev && prev !== "idle") box.checked = false;
  if (st === "creating" && prev !== "creating") {
    r._t0 = Date.now();
    f1Q("[data-f1-elapsed]", r).textContent = "0:00";
    f1Q("[data-f1-creating-live]", r).textContent = "Backup gestartet. Das kann bis zu 10 Minuten dauern.";
  }
  var skip = box.checked && (st === "idle" || st === "skipped" || st === "error");
  f1Q("[data-f1-skip-warn]", r).hidden = !skip;
  var ok = st === "success" || skip;
  f1Next(r, ok);
  if (st === "creating") f1Reason(r, "Das Backup läuft. Weiter ist danach möglich.", "blocked");
  else if (st === "success") f1Reason(r, "Backup vorhanden, du kannst fortfahren.", "ready");
  else if (skip) f1Reason(r, "Du fährst ohne Backup fort. Eine Wiederherstellung ist dann nicht möglich.", "warn");
  else if (st === "error")
    f1Reason(r, "Das Backup ist fehlgeschlagen. Versuche es erneut oder bestätige, dass du ohne Backup fortfährst.", "blocked");
  else f1Reason(r, "Erstelle ein Backup oder bestätige, dass du ohne Backup fortfährst.", "blocked");
  f1Back(r, st !== "creating");
  f1Step(r, st === "error" ? "error" : "current");
};

/* ------------------------------------------------------------------ s-w4 */
var F1_URL_RE = /^(https?:\/\/)?([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*|\[[0-9A-Fa-f:]+\])(:\d{1,5})?$/;
var F1_LONG_URL = "http://oct-server-wohnzimmer-erdgeschoss.fritz.box.beispiel-netzwerk.example.org:7777";
function f1Norm(v) {
  v = v.trim();
  if (!/^https?:\/\//.test(v)) v = "http://" + v;
  if (!/:\d{1,5}$/.test(v)) v += ":7777";
  return v;
}
function f1W4Paths(r, v) {
  var url = f1Norm(v) + "/bmx/registry/v1/services";
  f1QA("[data-f1-new]", r).forEach(function (el) {
    el.textContent = url;
  });
  f1QA("[data-f1-newline]", r).forEach(function (el) {
    el.textContent = "  <bmxRegistryUrl>" + url + "</bmxRegistryUrl>";
  });
}
function f1W4Error(r, msg, on) {
  var inp = f1Q("[data-f1-url]", r);
  var er = f1Q("#w4-url-e", r);
  f1Q("[data-f1-err-text]", er).textContent = msg || "";
  er.hidden = !on;
  if (on) inp.setAttribute("aria-invalid", "true");
  else inp.removeAttribute("aria-invalid");
}
F1["s-w4"] = function (r, st, prev) {
  var inp = f1Q("[data-f1-url]", r);
  var skipSet = r._skipSet;
  r._skipSet = false;
  f1Long(r, st === "long");
  if (!skipSet && prev !== st) {
    if (st === "idle") inp.value = "";
    if (st === "ready") inp.value = "http://192.168.1.100:7777";
    if (st === "invalid") inp.value = "oct server";
    if (st === "dnswarn") inp.value = "oct.local";
    if (st === "long") inp.value = F1_LONG_URL;
    if ((st === "applying" || st === "error" || st === "success") && !inp.value) inp.value = "http://192.168.1.100:7777";
  }
  inp.readOnly = st === "applying";
  var inv = st === "invalid";
  var emptyErr = inv && !inp.value.trim();
  f1W4Error(
    r,
    emptyErr
      ? "Die Server-Adresse darf nicht leer sein."
      : "Ungültiges Format. Erwartet: Hostname oder IP, optional mit http:// und Port, zum Beispiel oct.local oder 192.168.1.100:7777.",
    inv
  );
  if (inp.value.trim() && F1_URL_RE.test(inp.value.trim())) f1W4Paths(r, inp.value);
  else if (st === "long") f1W4Paths(r, F1_LONG_URL);
  var ap = f1Q("#w4-apply", r);
  if (inp.value.trim()) ap.removeAttribute("aria-disabled");
  else ap.setAttribute("aria-disabled", "true");
  var ok = st === "proxy" || st === "success";
  f1Next(r, ok);
  var txt = {
    detecting: "Die Erkennung läuft. Weiter ist danach möglich.",
    proxy: "Nichts zu ändern. Im nächsten Schritt richtest du die Hosts-Datei ein.",
    idle: "Trage zuerst die Adresse deines Servers ein und ändere dann die Konfiguration.",
    ready: "Ändere die Konfiguration, dann kannst du fortfahren.",
    invalid: "Korrigiere die Server-Adresse, dann kannst du die Konfiguration ändern.",
    dnswarn: "Prüfe die DNS-Warnung: ändere die Adresse oder fahre trotzdem fort.",
    applying: "Die Konfiguration wird gerade geschrieben. Weiter ist danach möglich.",
    error: "Die Änderung ist fehlgeschlagen. Versuche es erneut.",
    success: "Konfiguration geändert, du kannst fortfahren.",
    long: "Ändere die Konfiguration, dann kannst du fortfahren."
  }[st];
  f1Reason(r, txt, ok ? "ready" : "blocked");
  f1Back(r, st !== "applying");
  f1Step(r, st === "error" ? "error" : "current");
};
function f1W4Run(r) {
  f1Go(r, "applying");
  f1Say(r, "Konfiguration wird geändert …");
  setTimeout(function () {
    if (r.dataset.state !== "applying") return;
    var bad = f1Fail(r);
    f1Go(r, bad ? "error" : "success");
    f1Say(r, bad ? "Änderung fehlgeschlagen." : "Konfiguration geändert. Weiter ist aktiv.");
  }, 2500);
}
function f1W4Submit(r) {
  var inp = f1Q("[data-f1-url]", r);
  var v = inp.value.trim();
  if (!v || !F1_URL_RE.test(v)) {
    r._skipSet = true;
    f1Go(r, "invalid");
    inp.focus();
    f1Say(r, v ? "Ungültiges Format." : "Die Server-Adresse darf nicht leer sein.");
    return;
  }
  if (/oct\.local/i.test(v)) {
    r._skipSet = true;
    f1Go(r, "dnswarn");
    f1Say(r, "DNS-Warnung: Auflösung weicht von der erwarteten Server-IP ab.");
    return;
  }
  f1W4Run(r);
}

/* ------------------------------------------------------------------ events */
document.addEventListener("click", function (e) {
  var T = e.target;
  var a = T.closest('a[href="#"]');
  if (a && f1Root(a)) {
    e.preventDefault();
    var ra = f1Root(a);
    f1Say(ra, a.dataset.f1Echo || "Link (Demo, ohne Navigation).");
    return;
  }
  var ech = T.closest("[data-f1-echo]");
  if (ech && !ech.disabled) {
    f1Say(f1Root(ech), ech.dataset.f1Echo);
    return;
  }
  var nx = T.closest("[data-f1-next]");
  if (nx) {
    var r = f1Root(nx);
    if (nx.getAttribute("aria-disabled") === "true") {
      f1Say(r, "Weiter ist gesperrt. Grund: " + f1Q("[data-f1-reason-text]", r).textContent);
      return;
    }
    if (nx.getAttribute("aria-busy") === "true") return;
    var permanent = r.dataset.f1 === "s-w2" && f1Q('[data-f1-ssh][value="permanent"]', r).checked;
    f1Busy(nx, permanent ? "SSH wird eingerichtet …" : "Weiter …");
    setTimeout(function () {
      f1Unbusy(nx);
      f1Say(r, nx.dataset.f1Done);
    }, 900);
    return;
  }
  var bk = T.closest("[data-f1-back]");
  if (bk && !bk.disabled) {
    f1Say(f1Root(bk), bk.dataset.f1Done);
    return;
  }
  var act = T.closest("[data-f1-act]");
  if (!act) return;
  var root = f1Root(act);
  var k = act.dataset.f1Act;
  if (k === "recheck") {
    f1Busy(act, "Prüfe …");
    setTimeout(function () {
      f1Unbusy(act);
      f1Go(root, "idle");
      f1Say(root, "Wohnzimmer antwortet wieder. Beide Wege sind verfügbar.");
    }, 1400);
  } else if (k === "reload") {
    f1Busy(act, "Lade …");
    setTimeout(function () {
      f1Unbusy(act);
      f1Go(root, "empty");
      f1Say(root, "Noch keine Geräte gefunden.");
    }, 1500);
  } else if (k === "reload-hints") {
    f1Go(root, "loading");
    f1Say(root, "Hinweise werden geladen …");
    setTimeout(function () {
      if (root.dataset.state === "loading") {
        f1Go(root, "idle");
        f1Say(root, "Hinweise zum Modell geladen.");
      }
    }, 1200);
  } else if (k === "check-now") {
    if (root.dataset.state === "checking") return;
    root._cdEnd = 0;
    f1Check(root);
  } else if (k === "shorten") {
    if (root.dataset.state === "waiting") {
      root._cdEnd = Date.now() + 5000;
      root._cdTotal = 5;
    }
  } else if (k === "create") {
    f1Go(root, "creating");
    f1Say(root, "Backup gestartet (Simulation: 8 Sekunden).");
  } else if (k === "apply") {
    if (act.getAttribute("aria-disabled") === "true") {
      root._skipSet = true;
      f1Go(root, "invalid");
      f1Q("[data-f1-url]", root).focus();
      f1Say(root, "Die Server-Adresse darf nicht leer sein.");
    } else if (act.closest('[data-show="error"]')) {
      f1W4Run(root);
    } else {
      f1W4Submit(root);
    }
  } else if (k === "proceed") {
    f1W4Run(root);
  } else if (k === "edit") {
    root._skipSet = true;
    f1Go(root, "ready");
    f1Q("[data-f1-url]", root).focus();
    f1Say(root, "Ändere die Adresse und bestätige erneut.");
  }
});
document.addEventListener("keydown", function (e) {
  if (e.key === "Enter" && e.target.matches && e.target.matches("[data-f1-url]")) {
    var r = f1Root(e.target);
    if (r && ["idle", "ready", "invalid", "long"].indexOf(r.dataset.state) > -1) {
      e.preventDefault();
      f1W4Submit(r);
    }
  }
});
document.addEventListener("input", function (e) {
  var t = e.target;
  if (!t.matches || !t.matches("[data-f1-url]")) return;
  var r = f1Root(t);
  var st = r.dataset.state;
  var to = t.value.trim() ? "ready" : "idle";
  if (st === "idle" || st === "ready" || st === "invalid" || st === "dnswarn" || st === "error" || st === "long") {
    if (st === to) f1Apply(r);
    else {
      r._skipSet = true;
      f1Go(r, to);
    }
  }
});
document.addEventListener("change", function (e) {
  var t = e.target;
  var r = t.closest && f1Root(t);
  if (!r) return;
  if (t.matches("[data-f1-os]")) f1Os(r);
  if (t.matches("[data-f1-check],[data-f1-ssh],[data-f1-skip-box]")) f1Apply(r);
});

f1QA("[data-f1]").forEach(function (r) {
  f1Apply(r);
  if (r.dataset.f1 === "s-w1") f1Os(r);
  new MutationObserver(function () {
    f1Apply(r);
  }).observe(r, { attributes: true, attributeFilter: ["data-state"] });
});
