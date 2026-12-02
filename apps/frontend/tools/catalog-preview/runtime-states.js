/* State switcher for screens.
   <div data-state-root data-state="a">
     <fieldset class="ui-chips" data-mode="single" aria-label="Zustand"><button type="button" class="ui-chip" data-state-btn="a" aria-pressed="true">A</button>...</fieldset>
     <section data-show="a b">only visible in state a or b</section>
   </div>
   The chip click handler of runtime.js keeps the pressed look; this file shows and hides the sections. */
function $$(s, r) {
  return Array.prototype.slice.call((r || document).querySelectorAll(s));
}
function applyState(root) {
  var st = root.dataset.state;
  $$("[data-show]", root).forEach(function (el) {
    el.hidden = el.dataset.show.split(/\s+/).indexOf(st) < 0;
  });
  $$("[data-state-btn]", root).forEach(function (b) {
    b.setAttribute("aria-pressed", b.dataset.stateBtn === st ? "true" : "false");
  });
}
$$("[data-state-root]").forEach(applyState);
document.addEventListener("click", function (e) {
  var b = e.target.closest("[data-state-btn]");
  if (!b) return;
  var root = b.closest("[data-state-root]");
  if (!root) return;
  root.dataset.state = b.dataset.stateBtn;
  applyState(root);
});
