# Release 3.0.0: findings and rework

Every bug reported after release 3.0.0, with its analysis and its progress. New reports are
added here. The history of a finding names the commit and the branch or pull request of its fix.

## Overview

| ID | Finding | Area | Reported | Status |
|----|---------|------|----------|--------|
| [F-01](#f-01-retry-button-in-the-playback-error-is-misplaced) | Retry button in the playback error is misplaced | Play dialog, status dock | 2026-12-26 | Fixed (PR #735) |
| [F-02](#f-02-list-text-shows-through-a-slit-above-the-search-field) | List text shows through a slit above the search field | Play dialog, DLNA tab | 2026-12-26 | Open, check PR #735 on iPhone |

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

Confirmed in WebKit 26.6 (Playwright) in the running app with the mock backend: with the long
media server error text the content overflows the button by about 13 to 19 px on each side at
320, 360 and 402 px and fits from 600 px. With the short text "Der Lautsprecher konnte das nicht
abspielen." it overflows at 320 px only, so a test has to use the long text.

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
| 2026-12-28 | Analysed | Confirmed in WebKit 26.6 in the running app; depends on the text length |
| 2026-12-28 | Fixed | Commit e204290 on `fix/ui-audit` (PR #735, not merged yet); test "F-01: the retry button of a failed start" in `tests/playwright/uiAudit.W2.spec.ts` (10 locales, 5 widths) |
| 2026-12-28 | Fixed | Checked on `fix/ui-audit` (63d3068) in WebKit 26.6 with the long media server error text: label inside the button and button inside the box at 320, 360, 402, 600 and 768 px |
| 2026-12-28 | Fixed | The test of all 10 locales and 5 widths is also green in WebKit 27.2 for Linux; check on the iPhone pending |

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
- **Reported slit of about 1 px: not reproduced on Linux.** Two independent checks on 2026-12-28 with
  the running app, 402 px, pixel ratio 3 and touch:
  - *WebKit 26.6 and Chromium*, folder "Many Tracks", 16 subpixel positions of the scroll area with 66
    scroll positions each. As a control, the same measurement detects the rows at every subpixel
    position once the background of `.dlb-filter` is removed. This replaces the Chromium check of
    2026-12-26, which had no such control.
  - *WebKit 27.2 and Chromium*, before (f8a1f1c) and after the UI audit: 240 screenshots per state and
    browser (ten subpixel positions, twelve scroll positions, normal and coloured rows), and in WebKit
    1500 video frames of wheel and smooth scrolling. As a control, moving the filter down by 0.4 px
    is detected.
- **A larger gap with the same symptom: reproduced, cause proven, fixed.** Only in WebKit and only in
  f8a1f1c the rows were visible in a strip of 16 px above the search field. The top padding of
  `.rs-dlna` was removed by `.rs-dlna:has(> .dlp > .dlb:first-child > .dlb-filter:first-child)`, and
  WebKit does not evaluate such a rule again when a sibling before the `:first-child` goes. The
  padding stayed and the filter stuck below it. Every later update of all styles hides the fault,
  also the one a screenshot of the test tool causes, so checks by screenshot alone miss it. It does
  not explain the report: there the strip is 1 px high and the distance to the field is 12 px.
- The screenshot shows the row text on the lower edge of the divider itself. The list is
  therefore drawn slightly higher than the search area covers.
- In the test the scroll area starts at a fractional position (204.97 px), so its edges do not
  fall on whole device pixels.
- **Hypothesis for the reported slit, not proven:** iOS rounds the clip edge of the scroll area and the
  sticky layer to different device pixels. iOS scrolls and composites natively, which WebKit on Linux
  does not reproduce, so only a real iPhone or the iOS simulator can prove it.

**Next step:** Check `fix/ui-audit` (PR #735) on the reporting iPhone (re-test guide T206). If the slit is
gone, the hypothesis is supported; if not, inspect `.rs-scroll` and `.dlb-filter` with the Safari Web
Inspector.

**Expected to be solved by PR #735, not proven:** `fix/ui-audit` puts a label above the search
field and lets it scroll away (negative sticky offset of `.dlb-filter`). The opaque background of the
stuck search area then starts about 33 px above the lower edge of the divider instead of on it, so a
rounding difference of a few pixels can no longer uncover a row. Both checks found no row visible in
this state. The `:has()` rule is replaced by a rule of the filter itself; in the state after the
audit it no longer uncovered rows, but put a warning above the list directly under the divider. Below
320 px height of the scroll area the search field is not sticky and scrolls away with the list.

**Fix candidate, only if the slit has to be closed before PR #735 is merged:** extend the opaque
background of `.dlb-filter` 2 px past its top edge with a pseudo-element. The scroll area clips it at
the same edge as the rows, so it should cover whatever part of a row is still drawn there. In WebKit
on Linux the screenshot with it is pixel-identical to the one without it. Alternative: move the search
area out of the scroll area; this changes the structure and needs a look at the short-screen layout
(`max-height: 520px`), where the whole dialog scrolls.

**Acceptance criteria:**

- [ ] The cause of the reported slit is confirmed on iOS and recorded here.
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
| 2026-12-28 | Open | Not reproducible in WebKit 26.6 on Linux either; check on an iPhone needed |
| 2026-12-28 | Open | The new search area of `fix/ui-audit` (PR #735) should cover the slit; no separate fix, iPhone check pending |
| 2026-12-28 | Open | The slit is not reproducible in WebKit 27.2 either, before or after the audit. A 16 px gap caused by a stale `:has()` rule was found in f8a1f1c and the rule removed (commit 14beb1e). iPhone check still pending |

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
