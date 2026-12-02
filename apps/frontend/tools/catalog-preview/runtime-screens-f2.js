/* Behaviour of the group F2 screens (demos-screens-f2.html): setup steps 5-8 and the restore flow.
   Reuses the state switcher (runtime-states.js: data-state-root, data-state-btn, data-show) and the component behaviour of runtime-wizard.js
   (countdown, copy button, device header reboot) through their data attributes. Everything new uses the prefix data-f2-*.

   Root:      <div data-state-root data-f2="s-w5" data-f2-cfg='{json}'>
   Config:    def = footer defaults; foot[state] = {r reason, ok ready look, b/s back/skip: on|off|hide, n next: on|gated|busy|hide, nl label, nd danger,
              ni 0 = no arrow, msg demo text on click, ngo/nrun/nok/nbad/nms/nfail = start a run from the next button, bgo/sgo = state for back/skip,
              fin 1 = next ends the wizard}; lists[id][state] = row states; phases[state] = badge tones; say[state] = announcement.
   Buttons:   data-f2-go="state" [data-f2-ok="state" data-f2-bad="state" data-f2-ms="1500"] [data-f2-run="listId" data-f2-fail-at="2"] [data-f2-say="text"]
              data-f2-busy-in="state ..." (aria-busy while the screen is in one of these states), data-f2-label-in='{"state":"Text"}'
   Fields:    data-f2-validate="ip|host", [data-f2-apply] is gated (aria-disabled) while the field is invalid
   The chip "Nächste Aktion schlägt fehl" ([data-f2-failchip]) decides whether a started action ends in its ok or its bad state.
   build.mjs wraps this file in an IIFE and sorts it before runtime-states.js, runtime-wizard.js and runtime.js. */
var EX = {
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>'
};
var DYN = {
  "circle-check": '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  "circle-x": '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/>',
  skip: '<path d="M5 4l10 8-10 8zM19 5v14"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01"/>'
};
function svg(paths, s) {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    paths + "</svg>"
  );
}
function ico(n, s) {
  return svg(DYN[n] || EX[n] || "", s || 18);
}
function $(s, r) {
  return (r || document).querySelector(s);
}
function $$(s, r) {
  return Array.prototype.slice.call((r || document).querySelectorAll(s));
}
/* icons that no other runtime file knows */
$$("i[data-icon]").forEach(function (i) {
  if (!EX[i.dataset.icon]) return;
  var t = document.createElement("span");
  t.innerHTML = svg(EX[i.dataset.icon], +i.dataset.s || 18);
  i.replaceWith(t.firstChild);
});

function rootOf(el) {
  return el.closest("[data-state-root]");
}
function cfgOf(root) {
  if (!root._cfg) {
    try {
      root._cfg = JSON.parse(root.getAttribute("data-f2-cfg")) || {};
    } catch (err) {
      root._cfg = {};
    }
  }
  return root._cfg;
}
function failOn(root) {
  var c = $("[data-f2-failchip]", root);
  return !!c && c.getAttribute("aria-pressed") === "true";
}
function setState(root, st) {
  var b = $('[data-state-btn="' + st + '"]', root);
  if (b) b.click();
}
function hasState(root, st) {
  return !!$('[data-state-btn="' + st + '"]', root);
}
function say(root, text) {
  var el = $("[data-f2-live]", root);
  if (!el || !text) return;
  el.textContent = "";
  setTimeout(function () {
    el.textContent = text;
  }, 60);
}
function out(root, text) {
  var el = $("[data-f2-out]", root);
  if (el) el.textContent = text;
  say(root, text);
}
function mmss(sec) {
  sec = Math.max(0, Math.floor(sec));
  return Math.floor(sec / 60) + ":" + (sec % 60 < 10 ? "0" : "") + (sec % 60);
}

/* ---------------------------------------------------------------- status list (own rendering, only changed rows are rewritten) */
var SLW = { pending: "Wartet", running: "Läuft", done: "Fertig", skipped: "Übersprungen", failed: "Fehlgeschlagen" };
function slIcon(st) {
  return st === "pending"
    ? '<span class="ui-statuslist-ring"></span>'
    : st === "running"
      ? '<span class="wz-spinner"></span>'
      : st === "done"
        ? ico("circle-check", 22)
        : st === "skipped"
          ? ico("skip", 20)
          : ico("circle-x", 22);
}
function slRender(ol, states) {
  $$("li", ol).forEach(function (li, i) {
    var tok = states[i] || "pending";
    if (li.dataset.tok === tok) return;
    li.dataset.tok = tok;
    var notrun = tok === "notrun";
    var st = notrun ? "skipped" : tok;
    var d = li.dataset;
    li.className = "ui-statuslist-item ui-statuslist-item--" + st;
    if (st === "running") li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
    var msg =
      st === "running"
        ? "Wird ausgeführt …"
        : st === "pending"
          ? ""
          : notrun
            ? "Nicht ausgeführt, weil ein vorheriger Schritt fehlgeschlagen ist."
            : st === "failed"
              ? d.fmsg || "Das hat nicht geklappt."
              : d.msg || "";
    var detail = st === "failed" ? d.detail || "" : "";
    var time = !notrun && (st === "done" || st === "skipped" || st === "failed") ? d.dur || "" : "";
    li.innerHTML =
      '<span class="ui-statuslist-icon" aria-hidden="true">' + slIcon(st) + '</span><div class="ui-statuslist-main"><span class="ui-statuslist-label"></span>' +
      (msg ? '<span class="ui-statuslist-msg"></span>' : "") + (detail ? '<code class="ui-statuslist-detail" tabindex="0"></code>' : "") +
      '</div><div class="ui-statuslist-meta"><span class="ui-statuslist-state">' + SLW[st] + "</span>" +
      (time ? '<span class="ui-statuslist-time"></span>' : "") + "</div>";
    $(".ui-statuslist-label", li).textContent = d.label;
    if (msg) $(".ui-statuslist-msg", li).textContent = msg;
    if (detail) $(".ui-statuslist-detail", li).textContent = detail;
    if (time) $(".ui-statuslist-time", li).textContent = time;
  });
}
$$("[data-f2-sl]").forEach(function (ol) {
  slRender(ol, (ol.dataset.init || "").split(","));
});

/* ---------------------------------------------------------------- footer (StepFrame action bar) */
var HOOK = {};
function applyFooter(root) {
  var cfg = cfgOf(root);
  var st = root.dataset.state;
  var c = {};
  var k;
  var def = cfg.def || {};
  var cur = (cfg.foot || {})[st] || {};
  for (k in def) c[k] = def[k];
  for (k in cur) c[k] = cur[k];
  var h = HOOK[root.dataset.f2];
  if (h && h.foot) h.foot(root, st, c);
  if (root._busy) {
    c.n = "busy";
    c.r = "Das Ergebnis wird gespeichert …";
    c.ok = 0;
  } else if (root._navigated) {
    c.n = "gated";
    c.r = "Abgeschlossen. Die Weiterleitung zur Geräteübersicht hat bereits stattgefunden.";
    c.ok = 1;
  }
  root._foot = c;
  var reason = $("[data-f2-reason]", root);
  $("[data-f2-rtext]", reason).textContent = c.r || "";
  reason.classList.toggle("ui-stepframe-reason--ready", !!c.ok);
  $("[data-f2-ricon]", reason).innerHTML = ico(c.ok ? "circle-check" : "info", 16);
  var back = $("[data-f2-back]", root);
  if (back) {
    back.hidden = c.b === "hide";
    back.disabled = c.b === "off";
  }
  var skip = $("[data-f2-skip]", root);
  if (skip) {
    skip.hidden = c.s === "hide";
    skip.disabled = c.s === "off";
  }
  var n = $("[data-f2-next]", root);
  n.hidden = c.n === "hide";
  if (c.n === "gated") n.setAttribute("aria-disabled", "true");
  else n.removeAttribute("aria-disabled");
  if (c.n === "busy") {
    n.setAttribute("aria-busy", "true");
    n.setAttribute("data-busy-ignore", "");
  } else {
    n.removeAttribute("aria-busy");
    n.removeAttribute("data-busy-ignore");
  }
  $("[data-f2-nl]", n).textContent = c.nl || "Weiter";
  $("[data-f2-nicon]", n).hidden = c.ni === 0;
  n.classList.toggle("btn-danger", !!c.nd);
  n.classList.toggle("btn-primary", !c.nd);
}

/* ---------------------------------------------------------------- go: start an action that ends in an ok or a bad state */
function expect(root, st) {
  root._expect = st;
  setState(root, st);
}
function schedule(root, sp, tok) {
  root._t = setTimeout(function () {
    if (tok !== root._tok) return;
    expect(root, failOn(root) ? sp.bad || sp.ok : sp.ok);
  }, +sp.ms || 1500);
}
function runList(root, sp, tok) {
  var ol = document.getElementById(sp.run);
  var rows = $$("li", ol);
  var states = rows.map(function () {
    return "pending";
  });
  var failAt = failOn(root) && sp.failAt != null && sp.failAt !== "" ? +sp.failAt : -1;
  var ms = +sp.ms || 1000;
  var i = 0;
  delete ol.dataset.tok;
  $$("li", ol).forEach(function (li) {
    delete li.dataset.tok;
  });
  slRender(ol, states);
  (function step() {
    if (tok !== root._tok) return;
    if (i >= rows.length) {
      expect(root, sp.ok);
      return;
    }
    states[i] = "running";
    slRender(ol, states);
    root._t = setTimeout(function () {
      if (tok !== root._tok) return;
      if (i === failAt) {
        states[i] = "failed";
        slRender(ol, states);
        root._t = setTimeout(function () {
          if (tok === root._tok) expect(root, sp.bad);
        }, 600);
        return;
      }
      states[i] = rows[i].dataset.outcome === "skipped" ? "skipped" : "done";
      slRender(ol, states);
      i += 1;
      step();
    }, ms);
  })();
}
function go(root, sp) {
  root._tok = (root._tok || 0) + 1;
  var tok = root._tok;
  if (sp.say) say(root, sp.say);
  root._skipList = sp.run || null;
  expect(root, sp.go);
  if (sp.run) runList(root, sp, tok);
  else if (sp.ok) schedule(root, sp, tok);
}
function specOf(el) {
  var d = el.dataset;
  return { go: d.f2Go, ok: d.f2Ok, bad: d.f2Bad, ms: d.f2Ms, run: d.f2Run, failAt: d.f2FailAt, say: d.f2Say };
}

/* ---------------------------------------------------------------- state change */
var mo = new MutationObserver(function (list) {
  list.forEach(function (m) {
    var r = m.target;
    if (r.matches && r.matches("[data-f2]")) onState(r, false);
  });
});
function onState(root, init) {
  var cfg = cfgOf(root);
  var st = root.dataset.state;
  var mine = root._expect === st;
  root._expect = null;
  if (!mine && !init) {
    root._tok = (root._tok || 0) + 1; // a manual switch cancels a running simulation
    clearTimeout(root._t);
    root._navigated = false;
    root._busy = false;
  }
  root._enter = Date.now();
  var h = HOOK[root.dataset.f2];
  if (h && h.state) h.state(root, st, init);
  // status lists
  var skip = root._skipList;
  root._skipList = null;
  Object.keys(cfg.lists || {}).forEach(function (id) {
    if (skip === id) return;
    var map = cfg.lists[id];
    var arr = map[st] || map["*"];
    var ol = document.getElementById(id);
    if (arr && ol) slRender(ol, arr);
  });
  // phase badges
  var ph = (cfg.phases || {})[st];
  if (ph) {
    $$("[data-f2-phase-badge]", root).forEach(function (b) {
      var t = ph[+b.dataset.f2PhaseBadge - 1];
      var tone = { todo: ["", "clock", "Offen"], run: ["info", "clock", "Aktiv"], done: ["success", "check", "Erledigt"], fail: ["danger", "x", "Fehler"] }[t];
      b.className = "ui-badge" + (tone[0] ? " ui-badge--" + tone[0] : "");
      b.innerHTML = '<span class="ui-badge-icon" aria-hidden="true">' + ico(tone[1], 14) + "</span>" + tone[2];
    });
  }
  // busy buttons and changing labels
  $$("[data-f2-busy-in]", root).forEach(function (b) {
    var busy = b.dataset.f2BusyIn.split(/\s+/).indexOf(st) >= 0;
    if (busy) {
      b.setAttribute("aria-busy", "true");
      b.setAttribute("data-busy-ignore", "");
    } else {
      b.removeAttribute("aria-busy");
      b.removeAttribute("data-busy-ignore");
    }
  });
  $$("[data-f2-label-in]", root).forEach(function (b) {
    var lab = $("[data-f2-label]", b);
    if (!lab.dataset.orig) lab.dataset.orig = lab.textContent;
    var map = {};
    try {
      map = JSON.parse(b.dataset.f2LabelIn);
    } catch (err) {
      map = {};
    }
    lab.textContent = map[st] || lab.dataset.orig;
  });
  // forms are read-only while the apply button is busy
  var ap = $("[data-f2-apply]", root);
  if (ap) {
    var busyNow = ap.getAttribute("aria-busy") === "true";
    $$(".f2-form input", root).forEach(function (i) {
      if (!i.hasAttribute("data-f2-fixed")) i.disabled = busyNow;
    });
  }
  // countdown
  var cd = $("[data-countdown]", root);
  if (cd && st === "waiting" && !init && cd._cd) cd._cd.act("retry");
  applyFooter(root);
  if (!init) {
    var s = (cfg.say || {})[st];
    if (s) say(root, s);
    // keep the focus on screen when the control that had it disappeared
    var a = document.activeElement;
    if (mine && a && a !== document.body && !a.offsetParent) {
      var t = $(".ui-stepframe-title:not([hidden])", root);
      if (t) t.focus({ preventScroll: true });
    }
  }
}

/* ---------------------------------------------------------------- clicks */
document.addEventListener("click", function (e) {
  var t = e.target;
  var root = rootOf(t);
  if (!root || !root.hasAttribute("data-f2")) return;
  var c = root._foot || {};
  var next = t.closest("[data-f2-next]");
  if (next) {
    if (next.getAttribute("aria-disabled") === "true") {
      out(root, "Weiter ist gesperrt. Grund: " + $("[data-f2-rtext]", root).textContent);
      return;
    }
    if (next.getAttribute("aria-busy") === "true") return;
    if (c.ngo) {
      go(root, { go: c.ngo, run: c.nrun, ok: c.nok, bad: c.nbad, ms: c.nms, failAt: c.nfail });
      return;
    }
    if (c.fin) {
      root._busy = true;
      applyFooter(root);
      say(root, "Das Ergebnis wird gespeichert.");
      setTimeout(function () {
        root._busy = false;
        if (failOn(root) && hasState(root, "finish-error")) {
          expect(root, "finish-error");
          return;
        }
        root._navigated = true;
        applyFooter(root);
        out(root, "Demo: Weiterleitung zur Geräteübersicht. Sie passiert genau einmal, danach ist „Fertig“ gesperrt.");
      }, 1200);
      return;
    }
    out(root, "Demo: " + (c.msg || "Weiter zum nächsten Schritt."));
    return;
  }
  var back = t.closest("[data-f2-back]");
  if (back) {
    if (c.bgo) {
      root._tok = (root._tok || 0) + 1;
      expect(root, c.bgo);
    } else out(root, "Demo: Zurück zum vorherigen Schritt.");
    return;
  }
  var skip = t.closest("[data-f2-skip]");
  if (skip) {
    if (c.sgo) {
      root._tok = (root._tok || 0) + 1;
      expect(root, c.sgo);
      say(root, (cfgOf(root).say || {})[c.sgo]);
    } else out(root, "Demo: Schritt übersprungen.");
    return;
  }
  var g = t.closest("[data-f2-go]");
  if (g) {
    if (g.getAttribute("aria-busy") === "true") return;
    if (g.getAttribute("aria-disabled") === "true") {
      var why = document.getElementById((g.getAttribute("aria-describedby") || "").split(" ")[0]);
      out(root, "Gesperrt." + (why ? " Grund: " + why.textContent : ""));
      return;
    }
    var sp = specOf(g);
    if (g.dataset.f2Run || sp.ok || sp.go) {
      if (!sp.ok && !sp.run) {
        root._tok = (root._tok || 0) + 1;
        if (sp.say) say(root, sp.say);
        expect(root, sp.go);
      } else go(root, sp);
    }
    return;
  }
  var cf = t.closest("[data-f2-confirm]");
  if (cf) out(root, "Demo: " + cf.dataset.f2Confirm);
});

/* ---------------------------------------------------------------- fields */
function isIp(v) {
  if (/^((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)$/.test(v)) return true;
  return v.indexOf(":") > 0 && /^[0-9a-fA-F:.]+$/.test(v) && v.split(":").length >= 3 && v.split(":").length <= 8 && !/:::/.test(v);
}
function isHost(v) {
  return /^[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?$/.test(v);
}
function validate(inp, quiet) {
  var root = rootOf(inp);
  var v = inp.value.trim();
  var ok = inp.dataset.f2Validate === "ip" ? isIp(v) : isHost(v);
  var fld = inp.closest(".ui-field");
  var er = $(".ui-field-error", fld);
  var hint = $(".ui-field-hint", fld);
  er.hidden = ok;
  if (ok) {
    inp.removeAttribute("aria-invalid");
    inp.setAttribute("aria-describedby", hint ? hint.id : "");
  } else {
    inp.setAttribute("aria-invalid", "true");
    inp.setAttribute("aria-describedby", (hint ? hint.id + " " : "") + er.id);
  }
  var ap = $("[data-f2-apply]", root);
  if (ap) {
    if (ok) {
      ap.removeAttribute("aria-disabled");
      ap.removeAttribute("aria-describedby");
    } else {
      ap.setAttribute("aria-disabled", "true");
      ap.setAttribute("aria-describedby", er.id);
    }
  }
  if (!quiet) {
    var st = root.dataset.state;
    if (!ok && st === "idle" && hasState(root, "invalid")) setState(root, "invalid");
    else if (ok && st === "invalid") setState(root, "idle");
  }
  return ok;
}
document.addEventListener("input", function (e) {
  var inp = e.target.closest && e.target.closest("[data-f2-validate]");
  if (!inp) return;
  validate(inp, false);
});
document.addEventListener("keydown", function (e) {
  var inp = e.target.closest && e.target.closest("[data-f2-validate]");
  if (inp && e.key === "Enter") {
    e.preventDefault();
    var ap = $("[data-f2-apply]", rootOf(inp));
    if (ap) ap.click();
  }
});
$$("[data-f2-validate]").forEach(function (i) {
  i.dataset.def = i.value;
});

/* ---------------------------------------------------------------- screen specific */
var REQ = ["bose.vtuner.com", "bose2.vtuner.com", "primary5.vtuner.com", "primary6.vtuner.com", "streaming.bose.com", "bmx.bose.com", "api.bosesoundtouch.com"];
function w5Domains(root) {
  var opt = $$("[data-f2-opt]", root).filter(function (c) {
    return c.checked;
  });
  var n = opt.length;
  var el = $("[data-f2-domaincount]", root);
  if (el) el.textContent = "7 Pflicht-Domains" + (n ? " und " + n + " optionale " + (n === 1 ? "Domain wird" : "Domains werden") : " werden") + " umgeleitet." + (n ? "" : " Keine optionalen Domains.");
  return opt.map(function (c) {
    return c.value;
  });
}
function w5Success(root) {
  var inp = $("[data-f2-validate]", root);
  var ip = inp.value.trim();
  var opt = w5Domains(root);
  var all = REQ.concat(opt);
  var sum = $("[data-f2-sum]", root);
  if (sum) sum.textContent = all.length + " Domains (7 Pflicht, " + opt.length + " optional)";
  var kvIp = $("#w5-kv-ip [data-show='success'] code", root);
  if (kvIp) kvIp.textContent = ip;
  var box = $("[data-f2-hostdiff]", root);
  if (!box) return;
  var lines = [[" ", "127.0.0.1       localhost"], ["+", "# OpenCloudTouch begin"]];
  all.forEach(function (d) {
    lines.push(["+", ip + "   " + d]);
  });
  lines.push(["+", "# OpenCloudTouch end"]);
  var html = lines
    .map(function (l) {
      var tag = l[0] === "+" ? "ins" : "span";
      var cls = l[0] === "+" ? "ui-diff-line ui-diff-line--add" : "ui-diff-line";
      var el = document.createElement(tag);
      el.className = cls;
      var mark = document.createElement("span");
      mark.className = "ui-diff-mark";
      mark.setAttribute("aria-hidden", "true");
      mark.textContent = l[0] === "+" ? "+" : " ";
      el.appendChild(mark);
      el.appendChild(document.createTextNode(l[1]));
      return el.outerHTML;
    })
    .join("");
  $(".ui-diff-pre code", box).innerHTML = html;
  $(".ui-diff-summary", box).textContent = lines.length - 1 + " Zeilen hinzugefügt";
  $("summary > span:first-child", box).textContent = "Änderungen anzeigen (/etc/hosts, " + (lines.length - 1) + " Zeilen)";
}
document.addEventListener("change", function (e) {
  var o = e.target.closest && e.target.closest("[data-f2-opt]");
  if (o) w5Domains(rootOf(o));
});
HOOK["s-w5"] = {
  state: function (root, st) {
    var inp = $("[data-f2-validate]", root);
    var bad = st === "invalid";
    if (bad && validate(inp, true)) inp.value = "192.168.1.1000";
    else if (!bad && !validate(inp, true) && inp.dataset.preset) inp.value = inp.dataset.def;
    inp.dataset.preset = bad ? "1" : "";
    validate(inp, true);
    w5Domains(root);
    if (st === "success") w5Success(root);
  }
};
HOOK["s-w6"] = {
  state: function (root, st) {
    var inp = $("[data-f2-validate]", root);
    var bad = st === "invalid";
    if (bad) inp.value = "";
    else if (!inp.value && inp.dataset.preset) inp.value = inp.dataset.def;
    inp.dataset.preset = bad ? "1" : "";
    validate(inp, true);
  }
};

/* restore: choice (radio cards) */
HOOK["s-r1"] = {
  state: function (root, st) {
    if (st === "long") return;
    $$("[data-f2-val]", root).forEach(function (r) {
      r.checked = r.dataset.f2Val === st;
    });
  },
  foot: function (root, st, c) {
    var sel = $$("[data-f2-val]:checked", root)[0];
    if (!sel) return;
    var v = sel.dataset.f2Val;
    c.n = "on";
    c.ok = 1;
    c.r = cfgOf(root).r1[v];
    c.msg = v === "clean" ? "Weiter zu Schritt 3 Wiederherstellen (Bestätigung)." : "Weiter zu Schritt 2 Backup.";
  }
};
document.addEventListener("change", function (e) {
  var r = e.target.closest && e.target.closest("[data-f2-val]");
  if (!r) return;
  var root = rootOf(r);
  var st = root.dataset.state;
  if (st === "long") applyFooter(root);
  else setState(root, r.dataset.f2Val);
  if (st === "long") say(root, r.dataset.f2Val === "clean" ? "Clean Restore gewählt." : "Aus Backup gewählt.");
});

/* restore: backup sets */
HOOK["s-r2"] = {
  state: function (root, st) {
    var radios = $$('input[name="r2-set"]', root);
    radios.forEach(function (r) {
      r.checked = false;
    });
    if (st === "found") {
      var first = $('[data-show="found"] input[name="r2-set"]', root);
      if (first) first.checked = true;
    }
  },
  foot: function (root, st, c) {
    if (st !== "found" && st !== "long") return;
    var sel = $$('input[name="r2-set"]:checked', root)[0];
    if (sel) {
      c.n = "on";
      c.ok = 1;
      c.r = sel.dataset.f2Set + " ausgewählt.";
    } else {
      c.n = "gated";
      c.ok = 0;
      c.r = "Wähle eine Sicherung aus. Ungültige Sicherungen lassen sich nicht auswählen.";
    }
  }
};
document.addEventListener("change", function (e) {
  var r = e.target.closest && e.target.closest('input[name="r2-set"]');
  if (!r) return;
  var root = rootOf(r);
  applyFooter(root);
  say(root, r.dataset.f2Set + " ausgewählt.");
});

/* restore: confirmation */
HOOK["s-r3"] = {
  state: function (root, st) {
    var ack = $("[data-f2-ack]", root);
    if (ack && st === "confirm") ack.checked = false;
  },
  foot: function (root, st, c) {
    if (st !== "confirm") return;
    var ack = $("[data-f2-ack]", root);
    if (ack && ack.checked) {
      c.n = "on";
      c.ok = 1;
      c.r = cfgOf(root).ack.r;
    }
  }
};
document.addEventListener("change", function (e) {
  var a = e.target.closest && e.target.closest("[data-f2-ack]");
  if (a) applyFooter(rootOf(a));
});

/* countdown: leave the done state of the real countdown for the screen state, fix the wording of the shared demo text */
function watchCountdown(root) {
  var cd = $("[data-countdown]", root);
  if (!cd) return;
  var cfg = cfgOf(root);
  new MutationObserver(function () {
    if (!cd.classList.contains("ui-countdown--done") || root.dataset.state !== "waiting") return;
    setTimeout(function () {
      if (root.dataset.state !== "waiting" || !cd.classList.contains("ui-countdown--done")) return;
      var manual = /Manuell/.test($("[data-countdown-title]", cd).textContent);
      var target = root.dataset.f2 === "s-w7" ? "rebooted" : manual ? "manual" : "online";
      expect(root, target);
    }, 1100);
  }).observe(cd, { attributes: true, attributeFilter: ["class"] });
  var fix = cfg.cdFix;
  var d = $("[data-countdown-desc]", cd);
  if (fix && fix[0]) {
    new MutationObserver(function () {
      if (d.textContent.indexOf(fix[0]) >= 0) d.textContent = d.textContent.replace(fix[0], fix[1]);
    }).observe(d, { childList: true, characterData: true, subtree: true });
    if (d.textContent.indexOf(fix[0]) >= 0) d.textContent = d.textContent.replace(fix[0], fix[1]);
  }
}

/* elapsed time of an indeterminate progress */
setInterval(function () {
  $$("[data-f2-elapsed]").forEach(function (el) {
    var root = rootOf(el);
    if (!root || !el.offsetParent || document.hidden) return;
    el.textContent = mmss((Date.now() - (root._enter || Date.now())) / 1000);
  });
}, 1000);

$$("[data-f2]").forEach(function (root) {
  mo.observe(root, { attributes: true, attributeFilter: ["data-state"] });
  watchCountdown(root);
  onState(root, true);
});
