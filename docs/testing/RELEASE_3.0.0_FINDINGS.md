# Release 3.0.0: findings and rework

Every bug reported after release 3.0.0, with its analysis and its progress. New reports are
added here, and all fixes land on the branch `fix/release-3.0.0-findings`.

## Overview

| ID | Finding | Area | Reported | Status |
|----|---------|------|----------|--------|
| [F-01](#f-01-retry-button-in-the-playback-error-is-misplaced) | Retry button in the playback error is misplaced | Play dialog, status dock | 2026-12-26 | Fixed |
| [F-02](#f-02-list-text-shows-through-a-slit-above-the-search-field) | List text shows through a slit above the search field | Play dialog, DLNA tab | 2026-12-26 | Open |

## How this document is kept

**Status:** `Open` (reported, cause not proven) → `Analysed` (cause proven) → `In progress` →
`Fixed` (committed, automated tests green) → `Verified` (checked on the device it was reported
on). `Rejected` needs a reason in the history.

- IDs are consecutive and never reused. Entries stay in the document after the fix.
- Each status change updates the overview, the entry and its history in the same commit.
- `Fixed` needs the commit hash and the test in the history; `Verified` needs device and date.
- One small commit per finding, with its ID in the commit body.
- A cause that is not proven is marked as a hypothesis.

---

## F-01: Retry button in the playback error is misplaced

**Status:** Fixed · **Reported:** 2026-12-26 · **Version:** 3.0.0

- [x] Fix the button layout in the playback error box

**Description:** In the error box "Wiedergabe nicht möglich", the content of the button
"Erneut versuchen" does not fit its frame. The icon sits on the left border, the label wraps to
two lines and "versuchen" runs over the right border.

**Expected:** Icon and label are completely inside the button at every width and in every
language.

**Steps to reproduce** (iPhone, portrait, about 400 px wide, app language German):

1. Open the play dialog of a speaker and choose **DLNA**.
2. Open **Audio > Albums** and search for an album the speaker cannot start (reported with
   "Bad", 17 tracks, on the speaker "Bad DG").
3. Tap play and wait for the error box at the bottom.

**Evidence:** screenshots of 2026-12-26, 09:03 and 09:05. Reproduced in Chromium with the
stylesheets of `main` (f50ae46) and equivalent static markup:

| Viewport | Button (left to right) | Content (left to right) | Result |
|----------|------------------------|-------------------------|--------|
| 320 px | 218 to 287 | 200 to 305 | overflows |
| 360 px | 251 to 327 | 237 to 341 | overflows |
| 402 px | 286 to 369 | 275 to 380 | overflows |
| 600 px | 451 to 567 | 457 to 561 | fits |
| 768 px | 574 to 710 | 590 to 694 | fits |

**Cause:** The button is a direct flex child of `.wz-status` (`PlayDock` in
`apps/frontend/src/components/RadioSearch.tsx`). It may shrink (`flex-shrink: 1`), and
`min-width: var(--touch-target-min)` on `.btn`
(`apps/frontend/src/components/wizard/wizard-base.css`) replaces the automatic minimum width
that would keep it as wide as its content. The long error text pushes it below that width.

**Possible fix:** Keep the button at its content width and let it move below the text when
space is short. `SpeakerSettings.css` already does this for `.ss-offline-retry`
(`flex: none`, wrapping box, text with a flexible basis).

**Also check:** other buttons placed directly in a `.wz-status` box, not yet confirmed as
affected: `RecentsSection.tsx`, `Step8Verification.tsx`, `DlnaPane.tsx`, `DlnaServerList.tsx`,
`DlnaBrowser.tsx`.

**Fix:** The play dock uses the shared error box (`LoadError`, `variant="inline"`), whose button
keeps its width and moves below the text. The same box replaces the error boxes of
`DlnaServerList.tsx` and `DlnaBrowser.tsx`; the warning of `DlnaPane.tsx`, which has two buttons,
wraps in the same way. All three were affected. `RecentsSection.tsx` and `Step8Verification.tsx`
follow with their own changes. The shared button has no icon.

**Acceptance criteria:**

- [x] At 320, 360, 402, 600 and 768 px, icon and label are inside the button frame.
- [x] This holds for the retry label of all 10 locales.
- [x] The touch target stays at least 44 x 44 px.
- [x] An e2e test compares the button and content bounds (failed play in `play-now.cy.ts`; the
      check in all locales is `tests/playwright/uiAudit.W2.spec.ts`).
- [ ] Checked on the reporting iPhone; re-test guide and hardware spec updated.

**History:**

| Date | Status | Note |
|------|--------|------|
| 2026-12-26 | Open | Reported with two screenshots |
| 2026-12-26 | Analysed | Reproduced at 320, 360 and 402 px, cause proven |
| 2026-12-28 | Fixed | Commit e204290; test "F-01: the retry button of a failed start" in `tests/playwright/uiAudit.W2.spec.ts` (10 locales, 5 widths). The extended `play-now.cy.ts` has not run yet |

---

## F-02: List text shows through a slit above the search field

**Status:** Open · **Reported:** 2026-12-26 · **Version:** 3.0.0

- [ ] Prove the cause on iOS and close the slit above the sticky search field

**Description:** While the result list scrolls, parts of the rows show in a narrow slit above
the search field, directly at the divider under the path "Audio > Albums".

**Expected:** Rows disappear completely behind the search area. Nothing of the list is visible
above it at any scroll position.

**Steps to reproduce** (iPhone, portrait):

1. Open the play dialog of a speaker and choose **DLNA**.
2. Open **Audio > Albums** and search for "Bad", scope "In diesem Ordner".
3. Scroll the list slowly and watch the divider above the search field.

**Evidence:** screenshot of 2026-12-26, 09:05. Bright pixels of a row title and of the row
buttons are visible in about 2 to 3 pixel rows of the image (roughly 1 CSS px) at the divider.
The 09:03 screenshot, with the list at the top, shows a clean divider.

**Analysis so far:**

- The search area is `.dlb-filter` (`position: sticky; top: 0`, opaque background) in
  `apps/frontend/src/components/dlna/DlnaBrowser.css`. It scrolls inside `.rs-scroll`, whose
  `border-top` is the divider (`apps/frontend/src/components/RadioSearch.css`).
- **Not** the 16 px top padding of `.rs-dlna`: the distance from divider to search field in the
  screenshot matches the 12 px padding of the filter alone.
- **Not reproduced in Chromium:** static markup with the real stylesheets at 402 px, pixel
  ratio 3, ten fractional positions of the scroll area and 27 scroll positions each.
- **WebKit, 2026-12-28** (Playwright WebKit 27.2 for Linux, 402 px, pixel ratio 3, touch; this is
  not Safari on an iPhone). Measured with the state before the UI audit (f8a1f1c) and after it:
  - *Reported slit of about 1 px:* **not reproduced in either state.** 240 screenshots each (ten
    fractional positions, twelve scroll positions, normal and coloured rows) and 1500 video frames of
    wheel and smooth scrolling (608 before, 892 after) show no list pixel above the field. A control run with the filter
    moved by 0.4 px was detected, so the comparison would have seen it.
  - *Larger gap with the same symptom:* **reproduced in f8a1f1c, only in WebKit, cause proven.** The
    top padding of `.rs-dlna` was removed by
    `.rs-dlna:has(> .dlp > .dlb:first-child > .dlb-filter:first-child)`. WebKit does not evaluate
    such a rule again when a sibling before the `:first-child` goes. The 16 px stayed, the filter
    stuck below them and the rows were visible in those 16 px. Any later full style update (also a
    screenshot of the test tool) hides the fault.
- The screenshot of the report shows 1 px and a distance of 12 px, so this gap does not explain it.
- **Hypothesis for the reported slit, not proven:** Safari on iOS rounds the sticky layer and the clip
  edge of the scroll area to different device pixels, which leaves about 1 px uncovered.

**Changes so far:** Since 775134f the filter sticks with its label out of view; its opaque background
reaches 33 px past the edge of the scroll area. A rounding of one pixel can no longer uncover a row,
if the hypothesis is right. The `:has()` rule is replaced by a rule of the filter itself, so the
padding cannot be wrong any more. In the state after the audit WebKit showed no rows above the
field, but a warning above the list stuck to the divider for the same reason; that is fixed too.

**Next step:** Look at it on the reporting iPhone with a build of this version. The finding stays open
until then.

**Acceptance criteria:**

- [ ] The cause of the reported slit is proven on iOS and recorded here (the larger gap is, see above).
- [ ] No list pixels above the search field at any scroll position, also during momentum
      scrolling, on the reporting iPhone.
- [ ] The divider and the distance to the search field look the same as before.
- [ ] Landscape and open keyboard are checked.
- [x] A regression test exists: "nothing of the list shows above the sticky filter (F-02)" in
      `tests/playwright/uiAudit.W2.spec.ts`, for Chromium and WebKit.
- [ ] Re-test guide and hardware spec updated.

**History:**

| Date | Status | Note |
|------|--------|------|
| 2026-12-26 | Open | Reported with screenshot; not reproducible in Chromium, WebKit check pending |
| 2026-12-28 | Open | Reported 1 px slit not reproducible in WebKit for Linux, before or after the audit. A 16 px gap caused by a stale `:has()` rule was found in f8a1f1c and removed (commit 14beb1e). Check on the iPhone pending |

---

## Template for new findings

```markdown
## F-XX: Short title

**Status:** Open · **Reported:** YYYY-MM-DD · **Version:** 3.0.0

- [ ] What has to be done

**Description:**

**Expected:**

**Steps to reproduce** (device, orientation, language):

1.

**Evidence:**

**Cause:** (or "Hypothesis, not proven")

**Acceptance criteria:**

- [ ]

**History:**

| Date | Status | Note |
|------|--------|------|
| YYYY-MM-DD | Open | Reported |
```
