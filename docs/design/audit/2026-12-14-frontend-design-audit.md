# Frontend design and accessibility audit — baseline

- **Date:** 2026-12-14
- **Baseline:** branch `oct-redesign` at `cacd2c4` (PR #719), `apps/frontend/`
- **Standards:** WCAG 2.2 AA (plus cheap AAA wins), WAI-ARIA Authoring Practices, EN 301 549 (clause 9 = WCAG 2.1 AA, plus 11.7 user preferences), BITV 2.0
- **House rules:** `docs/design/DESIGN_RULES.md` (cited as §n) and the OpenCloudTouch Design System (cited as DS)
- **Scope:** inventory only. No code, test or docs were changed apart from this report.

## 1. Summary

The frontend builds, type-checks and lints cleanly, and the default-condition axe run finds few WCAG A/AA violations. The real defects are in behaviour that static tools cannot see. Three operations that change the speaker can run without the user's consent. Focus is lost after almost every async action. Several screens report success that was never observed.

### 1.1 Counts

369 findings remain after deduplication (9 merged) and verification (2 rejected).

| Category | Blocker | Major | Minor | Idea | Total |
|---|---:|---:|---:|---:|---:|
| A11y-Perceivable | 0 | 14 | 11 | 6 | 31 |
| A11y-Operable | 1 | 26 | 22 | 1 | 50 |
| A11y-Understandable | 1 | 22 | 36 | 0 | 59 |
| A11y-Robust | 0 | 11 | 23 | 0 | 34 |
| Design-Rules | 0 | 37 | 65 | 0 | 102 |
| Responsive | 0 | 2 | 7 | 0 | 9 |
| Code-Architecture | 1 | 12 | 38 | 2 | 53 |
| Polish | 0 | 3 | 24 | 4 | 31 |
| **Total** | **3** | **127** | **226** | **13** | **369** |

Verification (Phase 3) covered all 157 Blocker/Major findings: 151 confirmed (26 of them downgraded to Minor), 2 rejected and removed (DEV-12, SET-21), 2 unverifiable without assistive technology (SHELL-08, RADIO-04), and 1 new finding raised by a verifier (ZONE-15). 49 findings need a functional change, not only a visual or markup fix (see §7).

### 1.2 Top 10 findings

1. **REC-01 (Blocker):** Back on the restore verification screen remounts `RestoreExecution`, whose mount effect fires a second full restore POST, including a second `sys reboot`, with no confirmation. The backend has no idempotency guard. (`components/wizard/RestoreVerification.tsx:129-132`, `pages/SetupWizard.tsx:355-379`, `components/wizard/RestoreExecution.tsx:65-83`)
2. **REC-02 (Blocker):** One click, Enter or Space on the "Clean restore" card starts a destructive restore that reboots the speaker. There is no confirmation dialog anywhere in the restore flow. (`components/wizard/RestoreChoice.tsx:80-94`, `pages/SetupWizard.tsx:329-332`)
3. **SHELL-01 (Blocker):** With zero devices or a failed device load, Settings, Diagnostics, About, Emergency recovery and Server backups cannot be reached. That is exactly when diagnosis and recovery are needed. (`App.tsx:70-119`, `App.tsx:160-199`)
4. **ZONE-02 (Major):** Editing a zone never changes its master and never removes the old master, yet shows a success toast. (`hooks/useZoneBuilder.ts:69-87`)
5. **DEV-07 (Major):** After a device is removed, the swiper keeps the same index and focus returns to the same "Remove" button, which now belongs to another device. (`pages/Devices.tsx:616-622`, `components/DeviceSwiper.tsx:350`)
6. **WIZ-05 / WIZ-03 (Major):** The setup wizard reports "full backup created" and "tested and verified" even after a failed backup. It shows the reboot as done after a fixed 100 s timer, without checking the speaker. (`components/wizard/Step9Completion.tsx:35-45`, `Step8Verification.tsx:226-248`)
7. **SET-17 (Major):** A failed update check is shown as "up to date". (`pages/About.tsx:150-173`, `250-259`)
8. **SET-19 (Major):** `public/supporters.csv` lists 31 celebrities with donation amounts. Every self-built image shows them as real supporters, because CI keeps the placeholder whenever the real fetch fails. (`public/supporters.csv`, `pages/About.tsx:73`, `.github/workflows/build-images.yml:157-166`)
9. **FOUND-01 (Major):** `body { touch-action: pan-y }` blocks pinch-zoom across the whole app (WCAG 1.4.4, 1.4.10). (`index.css:85`)
10. **SHELL-02/03/04 (Major):** Route changes keep one static English title, move neither focus nor scroll position, and announce nothing. (`index.html:9`, `App.tsx:151`, `styles/app-shell.css:18-24`)

### 1.3 Three systemic causes

1. **Duplicated primitives and two token vocabularies.** `wizard-base.css` and `ui-base.css` contain 1:1 copies of the button, spinner, status and progress blocks; which copy wins depends on import order (FOUND-08). `--color-*` and `--text-*`/`--surface-*` tokens give the same role two different values (FOUND-07). Alarms, Radio search, the wizard and Zones each build their own switches, chips, selects and inline editors (SET-10, ZONE-12). This is why contrast, forced-colours and focus-ring fixes do not spread.
2. **Focus management and live regions are ad hoc.** No shared rule says what happens to focus when an action starts, ends, or removes its own trigger. The common pattern of `disabled={busy}` on the focused control, or unmounting the button that was just pressed, drops focus to `<body>`; about 30 findings trace back to it (DEV-02, PLAY-07, PLAY-12, SET-15, DLNA-01, DLNA-13, REC-13, WIZ-06, ZONE-01 …). Status messages are mounted already filled, or live only in 5-second toasts (SHELL-06, SET-16, DEV-09).
3. **Long or destructive operations have no honest state model.** Restores, reboots, backups, stereo repair and update checks run without confirmation, without persisted progress, and with success inferred from timers or missing errors (REC-01..08, WIZ-01..05, ZONE-06, ZONE-07, SET-17). `DESIGN_RULES §3` asks for named consequences and observed outcomes, but no shared component or hook enforces it.

## 2. Method and coverage

### 2.1 Phases

- **Phase 0, inventory:** 192 TS/TSX/CSS files under `apps/frontend/src`, the routes in `App.tsx`, 10 locales, `DESIGN_RULES.md` and the Design System artifact (README, RULES, component READMEs, `tokens.json`).
- **Phase 1, mechanical checks:** ESLint, `tsc` typecheck, production build, a grep sweep (raw colours, z-index, inline styles, `outline: none`, casts, eslint-disable, reduced-motion coverage, undefined custom properties), and Playwright + axe-core over 11 routes × 6 conditions = 66 runs. Each run recorded axe tags `wcag2a/2aa/21a/21aa/22aa/best-practice/wcag2aaa`, document title, heading outline, `lang`, reflow overflow, a WCAG 1.4.12 text-spacing clip check, a 60-step Tab walk, and a screenshot.
  - Conditions: 1280 px default; 320 px (400 % zoom equivalent); 640 px (200 %); `forced-colors: active`; `prefers-reduced-motion: reduce`; `prefers-contrast: more`.
  - The API was mocked (2 devices, radio playing, 2 presets, empty lists; everything else 404; EventSource faked; `oct-lang=de`).
- **Phase 2, package review:** 11 parallel, read-only reviewers, one per package: Shell, Foundation (tokens, primitives), Devices, Player, Radio search, DLNA, Zones and stereo, Settings/Alarms/About, Setup wizard, Recovery and restore, i18n. Each read the code against one brief (checklist, rules, finding format).
- **Phase 3, verification:** 4 further reviewers, each independent of the package that raised the finding, re-read the code for every Blocker/Major finding and returned CONFIRMED, REJECTED or UNVERIFIABLE with `file:line`. Rejected findings were removed, severities adjusted, and duplicates merged.

### 2.2 Tool versions

| Tool | Version |
|---|---|
| Node.js | 22.23.5 (repo asks for 24; engine warning only) |
| ESLint | 10.16.0 (no `jsx-a11y` plugin configured) |
| TypeScript | 6.0.3 |
| Vite | 8.3.5 (rolldown) |
| Playwright / Chromium | 1.63.0 |
| axe-core | 4.14.1 |

### 2.3 Mechanical results

- `eslint .`: exit 0. `@eslint-react/set-state-in-effect` is off and no accessibility lint plugin is configured.
- `npm run typecheck`: exit 0. Two escape hatches hide real problems: `App.tsx:218 as any`, and `components/wizard/Step4Backup.tsx:157 as unknown as`, which masks a `backup_path` vs `path` bug (WIZ-15).
- `npm run build`: exit 0, with a chunk-size warning. The JS entry chunk is 1,355 kB (406 kB gzip) and the CSS is 600 kB (115 kB gzip, mostly `flag-icons`).
- axe, default condition: `label-content-name-mismatch` on the language selector on every route and on preset buttons; `heading-order` on `/alarms`; AAA `color-contrast-enhanced` on About (11 nodes) and Licenses (13). Every route has the same title.
- axe, forced colours: up to 34 `color-contrast` nodes per page. These are emulation artefacts and are not counted (FOUND-32).
- The text-spacing check clips `.np-artist` and `.pr-name` (PLAY-11).

### 2.4 Not covered or not verifiable

- `/welcome` (the mock always returns devices) and the wizard steps after the choice screen were reviewed in code only, without runtime checks.
- Dialogs (radio search, stereo pair, confirmations) and the ready states of `/settings` and `/diagnostics` were reviewed in code only. In the mock run both pages crashed on incomplete mock payloads (`/api/dlna/search-settings`, `db_stats`). That crash is itself evidence for SET-35, SET-36 and DLNA-28, but not for the ready states.
- No real screen reader (NVDA, JAWS, VoiceOver, TalkBack), no real Windows high-contrast mode, no iOS Safari, no real SoundTouch device. SHELL-08 and RADIO-04 stay `[unverified]`. Forced-colours findings (FOUND-05, FOUND-06, SET-03, RADIO-06) are reasoned from CSS, not observed in Windows.
- Timing-dependent behaviour (REC-06 reboot detection, WIZ-03 reboot timer) was traced in code; real-device timing is unverified.

## 3. Findings

Format: `ID | package | severity | category | evidence | rule violated | what is wrong | proposed fix | effort | needs functional change`. `[verified]` = confirmed by an independent Phase 3 verifier; `[unverified]` = could not be confirmed without a real device or assistive technology. Paths are relative to `apps/frontend/src/` unless stated otherwise.

### 3.1 A11y-Perceivable (31)

#### Major (14)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| DEV-05 | Devices | Major | A11y-Perceivable | Devices.tsx:693-698; DevicesParts.tsx:185-203; DeviceCard.css:100-102 [verified] | WCAG 1.3.1, 1.4.3; §3 | In standby the explanatory text sits inside an inert wrapper (removed from AT) at opacity .6 (~3.6:1 computed) | Render standby title/hint outside the inert/dimmed wrapper at full contrast | S | no |
| FOUND-01 | Foundation | Major | A11y-Perceivable | index.css:85 body{touch-action:pan-y}; DeviceSwiper.css:32 sets its own [unverified on iOS] [verified] | WCAG 1.4.4, 1.4.10; §8 | Blocks pinch-zoom and horizontal pan on every page | Remove from body; where needed `touch-action: pan-y pinch-zoom` on the swipe element | S | no |
| FOUND-02 | Foundation | Major | A11y-Perceivable | index.css:117-120 a{color:inherit;text-decoration:none}; DlnaServerList.tsx:91, Diagnostics.tsx:197-198, ServerBackups.tsx:206, RestoreChoice.tsx:113, EmergencyRecovery.tsx:39,91 [verified] | WCAG 1.4.1; §1 | Links look like surrounding text (one sits in running text) | `:where(a:not([class])){color:var(--primary-text);text-decoration:underline;text-underline-offset:2px}` | S | no |
| FOUND-03 | Foundation | Major | A11y-Perceivable | wizard-base.css:794-811 .config-input/.hosts-input/.ntp-input border --color-disabled #4d4d4d (2.06:1 / 1.84:1) [verified] | WCAG 1.4.11; §1 control-border minimum | Wizard input edges nearly invisible; .ui-input does it right | Use .ui-input + mono modifier, or border-color var(--ui-control-border) | S | no |
| FOUND-05 | Foundation | Major | A11y-Perceivable | ui-base.css:825-867 .ui-check, no forced-colors rule [unverified in real HCM] [verified] | WCAG 1.4.11, 1.3.1; §8 | In high contrast a checked box looks unchecked (USB checklist, hosts domains) | forced-colors: checked Highlight fill/border, tick HighlightText | S | no |
| FOUND-06 | Foundation | Major | A11y-Perceivable | ui-base.css:310-336 (.wz-progress), :127-144, :299-309 (spinners), :624-629 (.ui-skeleton) [unverified in real HCM] [verified] | WCAG 1.4.11, 4.1.3; §8 | In HCM progress bars disappear, spinners become static rings, skeletons vanish — long runs show no progress | Forced rules with CanvasText/Highlight/GrayText | S | no |
| FOUND-11 | Foundation | Major | A11y-Perceivable | wizard-base.css:210-214 (3.67:1); --color-danger #ef5350 = 4.45:1 on card; Step4Backup.css:77,107; Step5ConfigModification.css:158 [shared] [verified] | WCAG 1.4.3; DS tokens "danger not text" | Red fill token used as text, fails 4.5:1 | --danger-text for text; rename fill token danger-fill | S | no |
| PLAY-04 | Player | Major | A11y-Perceivable | PresetRow.css:221-225; tabWalk outline rgb(0,102,204) [verified] | WCAG 2.4.11/1.4.11; §8 | Focus ring is accent #0066cc at -4 px: 2.79:1 on card, 2.03:1 on playing tint — the only control not using --focus-ring | outline 2px solid var(--focus-ring) | S | no |
| PLAY-11 | Player | Major | A11y-Perceivable | NowPlaying.css:388-393, 458, 471, 478; textSpacing record np-artist [verified] | WCAG 1.4.12 | Fixed 24/20 px rows with overflow hidden clip the artist under text spacing (measured) | min-height / lh units | S | no |
| RADIO-06 | Radio search | Major | A11y-Perceivable | RadioSearch.css:76-82, 122-131, 290-293 [verified] | WCAG 1.4.11, 1.4.1; §8 | Selected source, search type and saved row shown via background/box-shadow only → invisible in forced colours | forced-colors outlines/borders | S | no |
| REC-07 | Recovery | Major | A11y-Perceivable | RestoreVerification.tsx:19, 154-160 [verified] | DS ServerBackups; §7; WCAG 1.3.1 | Bar is a timeout clock that looks like progress, aria-hidden, no duration text; inline style | Step-wise status + "bis zu 4 Minuten"; progressbar semantics; CSS custom property | S | no |
| SET-03 | Settings/Alarms | Major | A11y-Perceivable | Alarms.css:57-63, 86-90, 103-138 (no forced-colors) [verified] | WCAG 1.4.11; §8 | Custom alarm switch, weekday chips and duration buttons show state only via background → identical in forced colours | Reuse .ui-switch / .ui-chip, or forced-colors rules | S | no |
| SET-04 | Settings/Alarms | Major | A11y-Perceivable | Alarms.css:179-181 [verified] | WCAG 1.4.3 | Switched-off alarm at 55 % opacity: secondary text ≈3.27:1 | Dim fills only; "Aus" badge | S | no |
| WIZ-10 | Setup wizard | Major | A11y-Perceivable | Step8Verification.tsx:337-339, 398, 405-410, 560, 607-628 [verified] | WCAG 1.3.1, 1.4.1; §1 | Failed check rows read exactly like passed ones; state only hidden icon + colour | <ul> + pass/fail word per row | S | no |

#### Minor (11)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| DEV-06 | Devices | Minor | A11y-Perceivable | DevicesParts.tsx:155-165; Devices.css:69-80; shot forced-home.png [verified; downgraded from Major] | WCAG 1.4.1, 1.4.11; §1, §2 | On vs standby only a green tint; identical in forced colours; name "Power on/off" + aria-pressed ambiguous | Word/shape cue ("An"/"Standby"), action name or fixed "Power" + aria-pressed, forced-colours style | S | no |
| DEV-29 | Devices | Minor | A11y-Perceivable | EmptyState.tsx:85-91; DeviceImage.tsx:41; deviceImages.ts:73 | WCAG 1.1.1 | Logo alt repeats the h1; hard-coded English fallback alt | alt=""; i18n | S | no |
| DLNA-08 | DLNA | Minor | A11y-Perceivable | MediaServerSearchSettings.tsx:110-115 [verified; downgraded from Major] | WCAG 1.1.1, 1.3.1 | Per-field test result only as aria-hidden icon + colour | Hidden or visible pass/fail word | S | no |
| FOUND-20 | Foundation | Minor | A11y-Perceivable | ui-base.css:853-856 checked .ui-check accent fill 2.79:1; :861 focus uses --primary-text | WCAG 1.4.11; §1 accent role | Checked box edge below 3:1; accent outside its role | --primary-color fill + dark tick; var(--focus-ring) | S | no |
| FOUND-21 | Foundation | Minor | A11y-Perceivable | ui-base.css:11 control-border 2.99:1 on bg-tertiary; index.css:9 text-tertiary 4.23:1 on bg-tertiary [unverified usage] | WCAG 1.4.11/1.4.3; §4 nested panel | Minimum tokens fail on the nested-panel surface | #808080 border; text-subtle ≥#9a9a9a, or document "not on bg-tertiary" | S | no |
| PLAY-19 | Player | Minor | A11y-Perceivable | VolumeSlider.tsx:14-15, 45-47; VolumeSlider.css:41-49, 78-85 | WCAG 1.4.11; §1 | Inline fill colour beats forced-colors rule; track 1.84:1; raw hex fallback in TSX | Class-based colour; track --ui-control-border; CanvasText in forced | S | no |
| RADIO-18 | Radio search | Minor | A11y-Perceivable | RadioSearch.tsx:706-713 | WCAG 4.1.3 | Every page announces "Loading..." | Hide spinner; announce count once | S | no |
| REC-20 | Recovery | Minor | A11y-Perceivable | RestoreExecution.tsx:144-168; restore.execution.success | WCAG 1.3.1; §5 | Steps as divs; "512.3s" unlocalised; "!" and premature "erfolgreich" | <ol>; Intl formatting; honest copy | S | no |
| SET-47 | Settings/Alarms | Minor | A11y-Perceivable | About.tsx:189-195; forced-about.png | WCAG 1.4.11 | Dark logo PNG nearly vanishes in forced colours | SVG currentColor or light <picture> source | S | no |
| ZONE-21 | Zones | Minor | A11y-Perceivable | StereoPairCard.css:451-454 | WCAG 1.4.11 | Combined vendor pseudo-elements invalidate the forced-colours rule [unverified rendering] | Split rules | S | no |
| ZONE-29 | Zones | Minor | A11y-Perceivable | forced-multiroom.png; .mr-info-list [shared] | WCAG 1.4.11; §8 | Disabled button looks enabled in forced colours; list bullets vanish | GrayText for disabled; list-style disc | S | no |

#### Idea (6)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| DEV-35 | Devices | Idea | A11y-Perceivable | axe .dm-remove 6.79:1 | WCAG 1.4.6 | Remove label misses AAA slightly | Lighter --danger-text (#ffa49c) | S | no |
| FOUND-32 | Foundation | Idea | A11y-Perceivable | axe forced condition: 55 color-contrast nodes are emulation artefacts (author colours vs forced Canvas) | n/a | False positives; real HCM unverified | Verify in real Windows contrast themes; drop color-contrast from forced axe run | S | no |
| FOUND-33 | Foundation | Idea | A11y-Perceivable | axe color-contrast-enhanced: white on accent 5.57:1 | WCAG 1.4.6 (AAA) | Cheap AAA win | Accent fill #0052a3 (7.68:1) | S | no |
| PLAY-42 | Player | Idea | A11y-Perceivable | PresetRow.tsx:110; stationAvatar.ts [shared] | WCAG 1.4.6 | Avatar colours AA only, not tokens | ≥7:1 avatar tokens | S | no |
| PLAY-43 | Player | Idea | A11y-Perceivable | DeviceTimers.tsx:62-70 | WCAG 4.1.3 | Sleep/wake timer firing is not announced or shown | One polite status | S | no |
| SET-48 | Settings/Alarms | Idea | A11y-Perceivable | Licenses badges 6.2:1 | WCAG 1.4.6 | Cheap AAA for badges | Badge text primary | S | no |

### 3.2 A11y-Operable (50)

#### Blocker (1)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| REC-01 | Recovery | Blocker | A11y-Operable | RestoreVerification.tsx:129; SetupWizard.tsx:379; RestoreExecution.tsx:65-83 (restore POST on mount) [verified] | §7 Back loses nothing; §3 destructive | "Zurück" on verification remounts RestoreExecution, which starts a second full restore + reboot without confirmation while the first reboot may run | Start restore only from an explicit confirmed action; keep result in wizard state; no re-run on Back | M | yes |

#### Major (26)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| DEV-02 | Devices | Major | A11y-Operable | DeviceSwiper.tsx:292, 338 (disabled on focused arrow) [verified] | WCAG 2.4.3, 2.4.7 | Reaching the last/first device disables the focused arrow, focus falls to body | aria-disabled + no-op, or move focus to the other arrow; test | S | no |
| DEV-03 | Devices | Major | A11y-Operable | DeviceNameEditor.tsx:60-65, 73-78, 95, 114, 138 [verified] | WCAG 2.4.3; §8 | Save/cancel/disabled-while-saving unmount or disable the focused input; focus lost; success not announced | Focus name button after save/cancel; refocus input on error; readOnly+aria-busy; announce | S | no |
| DEV-04 | Devices | Major | A11y-Operable | DeviceNameEditor.tsx:186-193; DeviceNameEditor.css:53-58, 99-108; shot w320-home.png [verified] | WCAG 2.2.2 | Long names scroll in an infinite marquee, touch users cannot stop it; at 320 px even "Wohnzimmer" moves | Wrap to two lines (overflow-wrap, text-wrap:balance) or ellipsis + one-shot marquee on tap | S | no |
| DLNA-01 | DLNA | Major | A11y-Operable | DlnaBrowser.tsx:282-289, 743-746, 910-918, 1044-1050; AlbumViewButton.tsx:56 [verified] | WCAG 2.4.3, 2.4.11; §8 | Opening a folder: focused button ends inside an inert list then unmounts; focus to body after every step down; album button disabled under focus | Focus a folder heading (tabIndex -1) after navigation; aria-disabled on album button | M | no |
| DLNA-03 | DLNA | Major | A11y-Operable | DlnaPane.tsx:88-91, 187-217 [verified] | WCAG 2.4.3, 4.1.3; §3, §4; DS (dialog) | First-entry-not-audio / FLAC warnings: persistent decision block in role=alert plus focus move (double announcement), far from the row, scrolls away, dismiss loses focus | ConfirmDialog (alertdialog) with focus return, or role=group + refocus row | M | no |
| DLNA-07 | DLNA | Major | A11y-Operable | MediaServerSearchSettings.tsx:277-284; useDlna.ts:204-207 [verified] | WCAG 2.4.3, 3.2.2 | With #st-dlna-… in the URL every toggle/retest/refetch pulls focus to the <li> and scrolls it | Handle hash once (ref) or clear it | S | no |
| FOUND-12 | Foundation | Major | A11y-Operable | Modal.tsx:94-96 backdrop closes on click target==currentTarget [verified] | WCAG 2.5.2 (by analogy); §4 | Press inside the panel (text selection, slider), release on backdrop → dialog closes, typed input lost | Close only if pointerdown and click both happened on the overlay | S | no |
| PLAY-01 | Player | Major | A11y-Operable | NowPlaying.tsx:226-245; NowPlaying.css:486-501 [verified] | WCAG 2.2.2 | Track/artist marquee runs infinite alternate, auto-starts, no pause on hover/focus, only stoppable via OS reduced motion | Play once then ellipsis; pause on hover/focus-within; or user toggle | S | no |
| PLAY-07 | Player | Major | A11y-Operable | DeviceTimers.tsx:73-75, 104-105; TimerPills.tsx:186-200, 246-259 [verified] | WCAG 2.4.3, 3.2.1 | After setting a timer, the pill that should get focus is disabled (busy) → focus to body after every set/extend/stop/delete | aria-disabled + spinner in pill, or move focus after busy clears | S | no |
| PLAY-12 | Player | Major | A11y-Operable | TransportKeys.tsx:67, 114, 131 [verified] | WCAG 2.4.3; §3 | All keys natively disabled while any is busy, including the pressed one → focus lost after Play/Pause | aria-disabled + click guard during busy | S | no |
| RADIO-01 | Radio search | Major | A11y-Operable | RadioSearch.tsx:697, 1185, 1598; StationDetail.tsx (no focus handling) [verified] | WCAG 2.4.3, 2.4.7; §8 | Opening a station detail unmounts the focused row; Back remounts the list: focus lost twice and scroll reset | Focus detail heading on open; on Back focus the same station row and restore scrollTop | M | no |
| RADIO-04 | Radio search | Major | A11y-Operable | RadioSearch.tsx:566-578, 728 [unverified: needs screen-reader/AT test] | WCAG 2.1.1 | More pages load only via IntersectionObserver; browse mode / switch access may never see beyond 10 results | Add "Weitere Sender laden" button | S | no |
| REC-13 | Recovery | Major | A11y-Operable | ServerBackups.tsx:47, 119, 128; Modal.tsx:70 [shared] [verified] | WCAG 2.4.3; §4 | After confirm, focus returns to a disabled or removed opener → body | Focus result output; Modal fallback when opener disabled | S | no |
| SET-01 | Settings/Alarms | Major | A11y-Operable | Alarms.tsx:410, 455-474, 460, 522-527 [verified] | WCAG 2.4.3; §8 | "Bearbeiten" opens the editor at page top while focus stays on the row; on close focus falls to body; form unnamed | Inline editor or focus a form heading; return focus on close; aria-labelledby | M | no |
| SET-02 | Settings/Alarms | Major | A11y-Operable | Alarms.tsx:528, 540-544 [verified] | WCAG 2.4.3 | After deleting an alarm focus returns to a removed row (body) | Focus next row / list heading; toast | S | no |
| SET-15 | Settings/Alarms | Major | A11y-Operable | Settings.tsx:287, 331, 336, 394 [verified] | WCAG 2.4.3 | Busy controls natively disabled → focus to body after Enter on "Hinzufügen" | aria-disabled pattern from Diagnostics | S | no |
| SHELL-02 | Shell | Major | A11y-Operable | index.html:9 static title; no document.title in src; axe title identical in all 66 records [verified] | WCAG 2.4.2 | Every route has the same English title | useDocumentTitle(t(...)) per route: "{page} – OpenCloudTouch", update on languageChanged; own titles for 404/errors | S | no |
| SHELL-03 | Shell | Major | A11y-Operable | App.tsx:151 (main tabIndex=-1 never focused on navigation); Navigation.tsx:33-66 [verified] | WCAG 2.4.3, 4.1.3; §8 | After a nav click focus stays on the link, nothing announces the new view | On pathname change (not ?device=, not first load) focus the page h1 (tabIndex -1) or #main-content together with the title update | S | no |
| SHELL-04 | Shell | Major | A11y-Operable | app-shell.css:18-24 (.app-main scroll container survives route changes); no scrollTop reset [verified] | WCAG 2.4.3 | New page opens at the previous page's scroll offset, h1 out of view | Reset mainRef.scrollTop = 0 in the same route-change effect (except back/forward) | S | no |
| SHELL-06 | Shell | Major | A11y-Operable | Toast.tsx:29,38-52; ToastContext.tsx:54-56 (5000 ms for every type); Devices.tsx:475-477 (error toast with Retry); ds/Toast.md [verified] | WCAG 2.2.1, 2.2.2; DS Toast | Error toasts and toasts with an action vanish after 5 s, no pause on hover/focus | Error/action toasts persistent; pause on hover/focus-within; scale info duration with length (≥6 s) | S | no |
| SHELL-10 | Shell | Major | A11y-Operable | LanguageSelector.tsx:91,97; axe label-content-name-mismatch on .lang-selector in all 66 records [verified] | WCAG 2.5.3 | Visible "DE" not in name "Sprache auswählen"; screen readers not told current language | Name "Sprache: Deutsch (DE)" or visible text first plus visually hidden suffix | S | no |
| SHELL-11 | Shell | Major | A11y-Operable | LanguageSelector.tsx:111 (all 10 options tabIndex=0), :22-43 (no focusout close); test LanguageSelector.test.tsx:164 [verified] | APG Listbox; WCAG 2.4.3, 2.4.11 | Tab walks 10 options, then into the page while the open 280 px dropdown covers focused content | Roving tabindex or aria-activedescendant; close on focusout; Esc listener only while open; update test | S | no |
| WIZ-06 | Setup wizard | Major | A11y-Operable | Step4Backup.tsx:89-111; Step6HostsModification.tsx:106-190; Step7NtpPatch.tsx:320-354; Step8Verification.tsx:372-378, 450-456, 500-545 [verified] | WCAG 2.4.3 | The button that started an action is removed when the result arrives; focus to body; success boxes not announced | Focus result heading or keep button in done state; status region | S | no |
| WIZ-07 | Setup wizard | Major | A11y-Operable | CopyableCommand.tsx:13-27, 48-54 [verified] | WCAG 2.4.3, 4.1.3; §3 | HTTP fallback copy moves focus to a removed textarea; success only a 2 s icon swap; failure reported as success | Restore focus; hidden status "Befehl kopiert"/"nicht möglich"; check execCommand result | S | no |
| ZONE-01 | Zones | Major | A11y-Operable | MultiRoom.tsx:189-199; useZoneBuilder.ts:54-59 [verified] | WCAG 2.4.3, 2.4.6; §2 | "Als Master setzen" unmounts after click (focus to body), name lacks device, master change not announced, deselecting master silently promotes next | Exclusive choice (radio per selected card) or named button + focus move | M | no |
| ZONE-04 | Zones | Major | A11y-Operable | StereoPairCreateDialog.tsx:496-504, 605, 608 [verified] | APG Dialog; WCAG 2.4.3 | Step 1→2 focus jumps to "Stereopaar erstellen", skipping L/R assignment; Back loses focus | Focus each step's heading on change | S | no |

#### Minor (22)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| DEV-17 | Devices | Minor | A11y-Operable | DeviceSwiper.css:5-14; tabWalk (Next y=585 before power y=170) | WCAG 2.4.3; §6 | Desktop arrows centred beside a very tall card scroll away; tab order arrows → card | Switch bar above card from 769 px, or sticky arrows | S | no |
| DLNA-15 | DLNA | Minor | A11y-Operable | DlnaBrowser.tsx:276-304, 910-917 | WCAG 2.4.3 | Going up focuses the folder row's action (play) not its open button — reflex Enter plays | rowRef on the open button for containers | S | no |
| FOUND-29 | Foundation | Minor | A11y-Operable | Toast.css:7 z-index 1000 vs <dialog> top layer; Toast.tsx:71 [unverified flow] [shared] | §3; WCAG 4.1.3 | Toast during an open modal renders under the backdrop, inert, maybe unannounced | popover="manual" toast region or render inside dialog | M | no |
| PLAY-25 | Player | Minor | A11y-Operable | TimerPills.tsx:206-216, 324-351 | §4 Esc | Inline picker not closable with Esc; fieldset without legend | Esc handler; role=group | S | no |
| PLAY-29 | Player | Minor | A11y-Operable | SourceSwitch.tsx:108; TransportKeys.tsx; VolumeSlider.tsx:122-129 [shared] | §2 tooltip | Tooltips are `title` or missing | Shared tooltip primitive | M | no |
| PLAY-35 | Player | Minor | A11y-Operable | StationDetail.css:319-331; StationDetail.tsx:189-200 | WCAG 2.4.3/1.3.2 | Phone: column-reverse puts primary on top while focus order starts with Back; no type=button | Fix DOM order; type=button | S | no |
| PLAY-37 | Player | Minor | A11y-Operable | usePresets.ts:107, 227, 258; DevicesParts.tsx:292-294 | WCAG 2.4.3 | First assignment on an empty device swaps rows for skeletons, unmounting focus | Separate saving flag | S | no |
| RADIO-08 | Radio search | Minor | A11y-Operable | RadioSearch.tsx:681 vs :686 [verified; downgraded from Major] | WCAG 2.5.3 | Name "Save {{title}} as preset" doesn't contain visible "Save as preset" | "Als Preset speichern: {{title}}" | S | no |
| RADIO-19 | Radio search | Minor | A11y-Operable | RadioSearch.tsx:584, 1452 | WCAG 2.4.3 | Extra tab stops on sections that contain focusable controls | tabIndex only when no focusable children | S | no |
| RADIO-30 | Radio search | Minor | A11y-Operable | RadioSearch.css:411-416, 583-585 | §1 Motion | Clear-button transition not disabled under reduced motion | Add to reduce block | S | no |
| REC-18 | Recovery | Minor | A11y-Operable | RestoreSteps.css:270-272; ui-base.css:708-712 [shared] | §1 Motion; WCAG 2.3.3 | In-progress icon spins regardless of reduced motion | Reduced-motion branch; decide spinner policy globally | S | no |
| REC-21 | Recovery | Minor | A11y-Operable | ServerBackups.tsx:116-161 | WCAG 2.4.6 | Identical button names per row/device | aria-describedby to date / device h2 | S | no |
| REC-28 | Recovery | Minor | A11y-Operable | EmergencyRecovery.tsx:38-40, 90-92; ServerBackups.tsx:205-207; index.css:117-120 [shared] | §1 44 px; WCAG 2.5.8 | Links unrecognisable; "Diagnose öffnen" 20 px tall; backups link misplaced | Link style; button-link; move | S | no |
| SET-18 | Settings/Alarms | Minor | A11y-Operable | About.css:127-146 [verified; downgraded from Major] | WCAG 2.2.2; §1 Motion | Infinite gold sheen on supporters | Run once or never | S | no |
| SET-42 | Settings/Alarms | Minor | A11y-Operable | Licenses.css:160-171 | WCAG 2.4.7 | Phone: stretched link covers row; focus relies on :has() with outline:none | Own 44 px link with focus ring | S | no |
| SHELL-18 | Shell | Minor | A11y-Operable | ToastContext.tsx:68-81 (toast after the app, outside landmarks) | WCAG 2.4.3 | Reaching a persistent toast's action needs tabbing through the whole page | Render region after <header> as <section aria-label="Benachrichtigungen"> | S | no |
| WIZ-17 | Setup wizard | Minor | A11y-Operable | WizardStep.tsx:47-50; wizard-base.css:408-410; WizardChoice.tsx; Step5ConfigModification.tsx:454-458 [unverified scroll] | WCAG 2.4.3, 2.4.11 | Heading focus with preventScroll may leave it off-screen on phones; no focus indication | scrollIntoView; focus ring; focus choice title | S | no |
| WIZ-19 | Setup wizard | Minor | A11y-Operable | Step4Backup.css:43-51; Step3PowerCycle.css:224; Step8Verification.css:262; Step9Completion.css:274 | §1 Motion; WCAG 2.3.3 | Large backup spinner ignores reduced motion; Step 8 rule lives in Step 9's CSS | Reduced-motion blocks per file; shared spinner | S | no |
| WIZ-31 | Setup wizard | Minor | A11y-Operable | Step2USBPreparation.css:259-261; ui-base.css:860 | WCAG 1.4.11; §8 | Two focus rings, outer accent ≈2.8:1 | --focus-ring or drop row outline | S | no |
| ZONE-15 | Zones | Minor | A11y-Operable | MultiRoom.css:369-384 | WCAG 2.4.11 | Sticky bar (~150 px at 320) can cover focused checkboxes | scroll-padding-block-end on main | S | no |
| ZONE-18 | Zones | Minor | A11y-Operable | StereoPairCreateDialog.tsx:541, 547-557; Modal.tsx:69-71 [shared] | §4 dialogs | No backdrop close in any step; X renamed without tooltip; after "Fertig" focus returns to a disabled opener (lost) | Allow backdrop in steps 1-2; tooltip; Modal fallback when opener disabled | S | no |
| ZONE-22 | Zones | Minor | A11y-Operable | MultiRoom.css:364-367 | §8 focus ring | Checkbox focus outline-offset 0; card (the click target) shows no focus | offset 2px or :has() ring on card | S | no |

#### Idea (1)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| RADIO-33 | Radio search | Idea | A11y-Operable | RadioSearch.tsx:650-704 | APG | 3 tab stops per row, no way back to search | ArrowDown from field, Esc back to field | S | no |

### 3.3 A11y-Understandable (59)

#### Blocker (1)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| REC-02 | Recovery | Blocker | A11y-Understandable | RestoreChoice.tsx:80-94; SetupWizard.tsx:329-332; BackupScan.tsx:48-53 [verified] | §3 destructive confirmation; §2 danger | One click/Enter on a neutral card irreversibly removes OCT changes, rewrites presets/hosts/NTP and reboots (8-9 min); no confirmation, speaker and consequence not named | ConfirmDialog (Cancel focus) naming speaker, what is removed, duration, "nicht ausstecken"; danger confirm | M | yes |

#### Major (22)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| DEV-13 | Devices | Major | A11y-Understandable | ManualIPModal.tsx:43-59, 75-77, 141-151, 164-173 [verified] | WCAG 3.3.1, 4.1.3 | Validation on every keystroke inside role=alert (+aria-live polite); typing "192." shouts an error each key; on Save the error appears twice | Validate on blur/Save; one error under field; focus field with aria-invalid | S | no |
| DLNA-11 | DLNA | Major | A11y-Understandable | DlnaRemoveDialog.tsx:283-308; ds/DlnaServers.md [verified] | WCAG 3.3.4, 4.1.3; §3 | Slot warning swaps the message silently while focus stays on confirm (now "Trotzdem entfernen"); second Enter force-removes without the warning heard; no pending state (double submit) | Status block with icon, move focus to Cancel after escalation, busy confirm | M | no |
| I18N-02 | i18n | Major | A11y-Understandable | fr.json:539-541, 693, 709, 719, 720, 751 (same 8 keys English in es, it, ja, nl, pl, pt-BR, sv); nl.json:1521; pl.json:644; it.json:712 [verified] | WCAG 3.1.2; §5 | 8 setup/restore keys incl. DNS-mismatch risk warning are English in 8 of 9 non-English locales | Translate; extend untranslated test to all locales | S | no |
| PLAY-05 | Player | Major | A11y-Understandable | Devices.tsx:454-459 [verified] | DS PlayStart; §7 outcome never assumed | "{{name}} spielt" announced when the HTTP request returns while row still says "Startet…" | Announce "Startet…" on click, "spielt" only when state turns playing | S | yes |
| PLAY-06 | Player | Major | A11y-Understandable | useSettledPresetState.ts:386-391, 410-417 [verified] | §7; DS PlayStart | After 20 s timeout "starting" silently falls back to idle: no failed/unknown, no retry | Return failed or new "unknown" with word + retry, announce politely | M | yes |
| PLAY-08 | Player | Major | A11y-Understandable | TimerPills.tsx:134-135, 146-147 [verified] | WCAG 2.4.6, 1.3.1 | A set timer's name is only "29:51" / "06:30" | aria-label "Aus in 29:51" / "An um 06:30" | S | no |
| PLAY-09 | Player | Major | A11y-Understandable | DeviceTimers.tsx:49-55 [verified] | §3 partial; WCAG 3.3.1 | Timer read failures swallowed; pills show "no timer" while one may run | Partial state "Timer unbekannt" + "Erneut laden" | M | yes |
| REC-03 | Recovery | Major | A11y-Understandable | RestoreVerification.tsx:168-172; RestoreCompletion.tsx:34-35, 117-120 [verified] | §7 outcome never assumed | After failed/unknown outcome the primary "Gerät ist zurück" leads to "erfolgreich wiederhergestellt … sicher trennen"; override not logged | Outcome-based completion; secondary manual override, logged | M | yes |
| REC-06 | Recovery | Major | A11y-Understandable | RestoreExecution.tsx:97; RestoreVerification.tsx:80-93 [unverified timing] [verified] | §7 | Reboot observation starts only on step 4; offline before that → false unknown/failed | Watch from reboot send; pass rebootSeen | M | yes |
| REC-08 | Recovery | Major | A11y-Understandable | RestoreExecution.tsx:126-142, 184-195; errorMessages.ts:95-100 [verified] | §3 Error; §5 fragments | Fragment-built error with two contradicting next steps, no Retry, no word on partial state; transport error reported as failed | Full sentences per case; Retry in place; "Ergebnis unbekannt" for lost connection | M | yes |
| REC-09 | Recovery | Major | A11y-Understandable | ServerBackups.tsx:38, 53, 74; api/types.ts:153-156 [shared getErrorMessage] [verified] | §3; DS LoadError; §5 | Raw English server/device text in every locale | userErrorMessage + action-specific keys; retire getErrorMessage for display | S | no |
| REC-10 | Recovery | Major | A11y-Understandable | BackupScan.tsx:69, 111 [verified] | §3, §5 | Raw scan error, fragment, no Retry | Code-based message + Retry | S | yes |
| REC-12 | Recovery | Major | A11y-Understandable | ServerBackups.tsx:177-187; backups.deleteWarning [verified] | §3 names object and consequence; DS | Dialogs name neither speaker nor backup date; risk as plain text; delete doesn't say irreversible | Title with date, speaker in body, warning notice | S | no |
| SET-06 | Settings/Alarms | Major | A11y-Understandable | Alarms.tsx:118, 421, 480; api/types.ts:151 [verified] | WCAG 3.3.1/3.3.3; §3 | Save/toggle/delete/load errors show raw API text, no icon, no next step | toUserMessage(); ui-field-error with icon, what stays unchanged | S | no |
| SHELL-12 | Shell | Major | A11y-Understandable | LanguageSelector.tsx:123 (nativeName without lang) [verified] | WCAG 3.1.2 | "日本語", "Français" read with the UI voice | <span lang={code}>; aria-hidden on the code span | S | no |
| WIZ-04 | Setup wizard | Major | A11y-Understandable | SetupWizard.tsx:249-255, 264-274; Step9Completion.tsx:30-33 [verified] | §3 Error; §7; WCAG 3.3.1 | Failed "SSH dauerhaft" and failed completeWizard are only logged; user told success; double navigation | Await; inline error + Retry; stay until outcome | M | yes |
| WIZ-05 | Setup wizard | Major | A11y-Understandable | Step9Completion.tsx:35-45, 98-103; SetupWizard.tsx:225-231; Step4Backup.tsx:187-193 [verified] | §7 summary of what changed | Summary hard-codes "Vollständiges Backup erstellt" etc.; with skipped backup shows that and "Kein Backup" side by side; tracker marks failed step green | Summary from recorded results (done/skipped/failed); warning status in tracker | M | yes |
| WIZ-13 | Setup wizard | Major | A11y-Understandable | Step2USBPreparation.tsx:272-290; step2.nextDisabled [verified] | WCAG 3.3.2 | Hint says tick all; only the third checkbox gates Next | Gate on all or one confirmation; fieldset/legend | S | yes |
| WIZ-16 | Setup wizard | Major | A11y-Understandable | DeviceInfoHeader.tsx:21-33, 55-77; SetupWizard.tsx:551; Step8Verification.tsx:450-455 [verified] | Principle 2; §3; WCAG 4.1.3, 2.2.1 | Header reboot available during 10-min backup and step 7's own reboot; result vanishes after 5 s, unannounced; error without word | Lock during operations with reason; persistent announced result; hide in steps 2-7 | M | yes |
| ZONE-07 | Zones | Major | A11y-Understandable | StereoPairCreateDialog.tsx:333-340; useStereoPairCreate.ts:222-224, 238-239 [verified] | §7 outcome; §3 | Every failure incl. timeout/poll error says "Es wurde nichts geändert." — false certainty, invites duplicate retry | Per-code sentence; timeout = "Ergebnis unbekannt" + "Liste neu laden" | S | no |
| ZONE-12 | Zones | Major | A11y-Understandable | MultiRoom.tsx:206-274; StereoPairCard.tsx:57-127 [verified] | WCAG 2.4.6, 4.1.2, 2.4.3; §4 | Inline rename button named only by the zone name ("Klick zum Bearbeiten" only as title); focus lost after edit; two diverging implementations | One InlineRename primitive: "{{name}} umbenennen", focus return, same empty-name rule | M | no |
| ZONE-13 | Zones | Major | A11y-Understandable | MultiRoom.tsx:372, 446-454, 493-499; useZoneBuilder.ts:123-126 [verified] | WCAG 4.1.3; §3 | "Bearbeiten" silently switches the builder below into edit mode, no focus/announcement; label "Erstellt…" while updating | Focus + scroll builder heading; mark edited card; "Wird aktualisiert …" | S | no |

#### Minor (36)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| DEV-15 | Devices | Minor | A11y-Understandable | DeviceNameEditor.tsx:30, 86-90, 137-139, 175-177 | §2, §5 | Inline rename: no visible label/Save/Cancel; blur saves; no cancel on touch; maxLength silently truncates; "Click" wording | 44 px Save/Cancel icon buttons, n/30 counter, "Rename" | S | no |
| DEV-18 | Devices | Minor | A11y-Understandable | DeviceSwiper.tsx:332-334; DeviceSwiper.sticky.css:41-55 | §5 fragments; WCAG 1.3.1 | Stuck bar hides dots; replacement "Name · 2/5" aria-hidden and built from fragments | One i18n key; keep it exposed | S | no |
| DEV-25 | Devices | Minor | A11y-Understandable | RemoveDevice.tsx:42,47,64,69-73,83-88; DevicesParts.tsx:83,170 | §5 | Stereo card destructive button reads only "Auflösen"; German defaults in code | "Stereopaar auflösen"; remove inline defaults | S | no |
| DEV-26 | Devices | Minor | A11y-Understandable | EmptyState.tsx:147-172; discovery.step2Desc, alreadyRunning, manualIpModal.saved | WCAG 4.1.3, 3.2.4; §5 | Live region created with first content; step text names a nonexistent button; "..." and "!" | Persistent status region announcing counts; align copy | S | no |
| DLNA-20 | DLNA | Minor | A11y-Understandable | MediaServerSearchSettings.tsx:140-158 | WCAG 1.3.1, 2.5.3; §2 | Switch aria-label separate from visible label; consequence line not linked | aria-labelledby + aria-describedby | S | no |
| FOUND-27 | Foundation | Minor | A11y-Understandable | SetupBadge.tsx:65, 78-79; de setupBadge.* | §2 tooltip; §5 | Tooltip only on hover; names mix status with "Klicken zum Konfigurieren"; unencoded deviceId | Action + status name; tooltip primitive; "…"; encodeURIComponent | S | no |
| I18N-01 | i18n | Minor | A11y-Understandable | pl.json:157-158 (only _one/_other); Settings.tsx:121; verified with i18next 26.7.2 [verified; downgraded from Major] | WCAG 3.1.2; §5 | Polish lacks _few/_many → falls back to English for every count except 1 | Add pl _few/_many; test CLDR categories per locale via Intl.PluralRules | S | no |
| I18N-10 | i18n | Minor | A11y-Understandable | DeviceDiagnosis.tsx:176; RestoreChoice.tsx:25; ServerBackups.tsx:109; Diagnostics.tsx:287; About.tsx:57 | §5 | toLocaleString() without locale → browser locale inside German sentences | formatDateTime(iso, lng) | S | no |
| I18N-11 | i18n | Minor | A11y-Understandable | Alarms.tsx:31-34, 53-60; TimerPills.tsx:56-60 | Rules gap | Hand-formatted 24 h times vs Intl elsewhere | Intl.DateTimeFormat for display | S | no |
| I18N-13 | i18n | Minor | A11y-Understandable | apiErrors.ts:60; StereoPairCreateDialog.tsx:314-315; backend error_codes.py (7 codes without keys) [unverified reach] | WCAG 3.1.2, 3.3.3 | Unknown codes show raw backend English or "code: play_failed" | Add keys; translated generic fallback | S | no |
| I18N-14 | i18n | Minor | A11y-Understandable | en.json:824-825, 837, 148, 272, 523 | §5 no blame/jargon | "Unauthorized. Please log in again." in an app without login; "Invalid format" without example | Rewrite | S | no |
| I18N-20 | i18n | Minor | A11y-Understandable | en.json:312, 1149; DeviceNameEditor.tsx:175,177; MultiRoom.tsx:265; StereoPairCard.tsx:118 | §5 | "Click to rename" mouse wording | "{{name}} umbenennen" | S | no |
| I18N-24 | i18n | Minor | A11y-Understandable | index.html:2 lang="de" | WCAG 3.1.1 | Static lang="de" wrong before JS for en fallback (title part merged into SHELL-02) | lang="en" to match fallbackLng | S | no |
| PLAY-03 | Player | Minor | A11y-Understandable | PresetRow.tsx:65, 91-94, 121-128; axe label-content-name-mismatch [verified; downgraded from Major] | WCAG 2.5.3 | Visible "1 Radio Eins Läuft" vs name "Preset 1 pausieren: Radio Eins" | Name starts with visible text | S | no |
| PLAY-22 | Player | Minor | A11y-Understandable | TimerPills.tsx:91,95,227,264,305-313 | WCAG 2.5.3; §5 | Hard-coded "1h", "+15", "…", "−/+" vs translated names | i18n visible labels | S | no |
| PLAY-33 | Player | Minor | A11y-Understandable | PresetRow.tsx:65 | §5 fragments | Name built as `${assignPreset} ${number}` | presets.assignPresetN | S | no |
| PLAY-36 | Player | Minor | A11y-Understandable | StationDetail.tsx:125-129, 157, 164-172 | WCAG 3.2.5 (AAA, cheap); §5 | New-tab link unannounced; "kbps" hard-coded; scroll region always tab stop | Hidden "(öffnet neuen Tab)", i18n unit, focusable only when overflowing | S | no |
| PLAY-38 | Player | Minor | A11y-Understandable | usePresets.ts:155-158 | §3 | Failed preset sync swallowed; rows look empty, user may overwrite device presets | Partial state "Presets des Geräts nicht geladen" | S | yes |
| RADIO-03 | Radio search | Minor | A11y-Understandable | RadioSearch.tsx:603-611, 909-913 [verified; downgraded from Major] | §3 Empty; WCAG 3.3.2 | One character → "No stations found" without a search; whitespace shows hint and empty at once | Base states on query.trim().length < 2; test | S | no |
| REC-22 | Recovery | Minor | A11y-Understandable | ServerBackups.tsx:109-113 | WCAG 1.3.1 | Unlabelled facts; hash only in title; browser-locale date; "0 KB" | Hidden labels; Intl; disclosure for hash | S | no |
| SET-23 | Settings/Alarms | Minor | A11y-Understandable | Alarms.tsx:308-325 | WCAG 2.4.6 | Every switch named "Wecker aktiv" | aria-labelledby time + label | S | no |
| SET-24 | Settings/Alarms | Minor | A11y-Understandable | Alarms.tsx:215, 222-231 | WCAG 2.5.3; DS Wecker | "∞" visible vs name "Unbegrenzt"; redundant aria-labels | Show the word | S | no |
| SET-25 | Settings/Alarms | Minor | A11y-Understandable | Alarms.tsx:38-39, 185 | Cognitive | Weekdays named "Mo." only | Long weekday as name | S | no |
| SET-29 | Settings/Alarms | Minor | A11y-Understandable | Settings.tsx:180-183 | WCAG 3.3.3 | Every probe failure = "Kein Gerät unter {ip}"; error persists while typing | Distinguish error kinds; next step; clear on change | S | yes |
| SET-32 | Settings/Alarms | Minor | A11y-Understandable | DeviceDiagnosis.tsx:336-368 | WCAG 2.4.6 | Identical "Gerät prüfen"/"Bericht exportieren" per device | Add device name via describedby | S | no |
| SET-34 | Settings/Alarms | Minor | A11y-Understandable | Diagnostics.tsx:287; DeviceDiagnosis.tsx:388; About.tsx:57 | WCAG 3.1.2; §5 | Dates use browser locale, not app language | Shared formatDateTime(i18n.language) | S | no |
| SET-38 | Settings/Alarms | Minor | A11y-Understandable | About.tsx:276-285; about.supportersTitle; About.css:98-102 | WCAG 2.5.3; §1 | Visible English pun "Supp♥rters" in all locales vs translated aria-label; heart uses danger colour | Translated title + decorative heart in gold | S | no |
| SHELL-15 | Shell | Minor | A11y-Understandable | Navigation.tsx:14-17,57-61 | WCAG 3.2.4; §2 one name | aria-current="page" on Info while on /diagnostics, /licenses; wizard/recovery mark no section; nav labels ≠ page h1 | aria-current="true" for parent section; align nav label and h1 | S | no |
| SHELL-21 | Shell | Minor | A11y-Understandable | ErrorBoundary.tsx:40-42, 53, 59, 61-81 | §3 Error; DS LoadError; WCAG 2.4.3 | "Retry" re-renders the same crash; raw stack trace as main detail; no "what stays unchanged"; focus drops to body | One "Seite neu laden" + link to Devices; reassuring copy; details behind "copy for bug report"; focus h1 | S | no |
| WIZ-20 | Setup wizard | Minor | A11y-Understandable | Step5ConfigModification.tsx:323-354; wizard-base.css:812-815; Step5ConfigModification.css:75 | WCAG 3.3.1, 1.3.1; §2 | Validation error not tied to the field; invalid field looks focused (blue); error is a focusable <pre>; invalid font shorthand | Error under input with icon, describedby, danger border, fix font | S | no |
| WIZ-26 | Setup wizard | Minor | A11y-Understandable | SetupWizard.tsx:427-433 | §7; WCAG 3.2.3 | "Zurück" on step 1 leaves to presets, not to the choice screen | Back to choice | S | yes |
| WIZ-28 | Setup wizard | Minor | A11y-Understandable | Step2USBPreparation.tsx:176-207; Step9Completion.tsx:149-156 | WCAG 3.2.5 (AAA, cheap) | New-tab links unannounced | Hidden "(öffnet in neuem Tab)" | S | no |
| WIZ-30 | Setup wizard | Minor | A11y-Understandable | SetupWizard.tsx:533-543; WizardChoice.tsx:410-412 | WCAG 2.4.6 | Choice screen repeats its title as h1 and h2 | Single heading | S | no |
| ZONE-17 | Zones | Minor | A11y-Understandable | StereoPairCreateDialog.tsx:102-103, 118, 145-147 | §2 disabled reason; WCAG 4.1.3 | Other cards disabled without reason after two picks; count read twice | Reason note; drop countId from describedby | S | no |
| ZONE-23 | Zones | Minor | A11y-Understandable | StereoPairSection.tsx:147, 159-165 | WCAG 1.3.1; §3 | Dangling aria-describedby while loading; empty state says the same thing three times | Always render reason; single empty card | S | no |
| ZONE-24 | Zones | Minor | A11y-Understandable | MultiRoom.tsx:360; multiroom.errorLoading/selectedCount/creating/infoItem | §3, §5, §1 | "Fehler beim Laden" without what/next; "Gerät(e)"; "..."; "Klicke ★"; Title Case en | Proper error sentence + Retry; plural keys; "…"; sentence case | S | no |

### 3.4 A11y-Robust (34)

#### Major (11)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| DEV-01 | Devices | Major | A11y-Robust | DeviceSwiper.tsx:289-297, 300-331, 335-343, 347-370; Devices.tsx:766-768, 324-329 [verified] | APG Carousel; WCAG 4.1.2/4.1.3 | Swiper not exposed as carousel, no "slide N of M"; after Next/dot/swipe nothing announces the shown device (outside window density) | Carousel region + slide group "{name}, i of n"; one persistent polite region outside AnimatePresence | M | no |
| DLNA-02 | DLNA | Major | A11y-Robust | DlnaBrowser.tsx:217-224, 722, 739-742, 780; ds/DlnaBrowser.md [verified] | WCAG 4.1.3; DS | No folder name, entry count, page count or filter count announced; aria-busy mutes the loading output | One polite output with folder/count/page/filter texts | S | no |
| PLAY-02 | Player | Major | A11y-Robust | PresetRow.tsx:127, 140-166; axe label-content-name-mismatch on preset-play-* [verified] | WCAG 4.1.2, 1.3.1; DS PlayStart | aria-label replaces content and .pr-state is aria-hidden: "Pausiert", "Startet…", "Start fehlgeschlagen" never reach screen readers | Use text content as name (number, name, state word) or append state to label | S | no |
| PLAY-10 | Player | Major | A11y-Robust | VolumeSlider.tsx:124-129; player.muteOn/muteOff [verified] | WCAG 4.1.2; APG toggle | Name flips and aria-pressed set: muted reads "Ton an, gedrückt" (contradictory); no tooltip | Fixed name "Stumm" + aria-pressed; tooltip | S | no |
| RADIO-02 | Radio search | Major | A11y-Robust | RadioSearch.tsx:597-612 [verified] | WCAG 4.1.3 | Search-as-you-type never announces result counts; conditional <output>s come and go per keystroke | One persistent hidden role=status updated after debounce ("12 Sender …") | S | no |
| SET-05 | Settings/Alarms | Major | A11y-Robust | Alarms.tsx:332-343 [verified] | WCAG 1.3.1, 4.1.2 | Read-only weekday chips mark active days with aria-current — unreliable | aria-hidden chips + one hidden sentence via Intl.ListFormat | S | no |
| SET-07 | Settings/Alarms | Major | A11y-Robust | Alarms.tsx:447-454 [verified] | WCAG 4.1.3; §3 | Success <output> mounted with its text (often silent) and stays at page top | Persistent region or toast; inline feedback | S | no |
| SHELL-08 | Shell | Major | A11y-Robust | ToastContext.tsx:70; Toast.tsx:65-72; ConnectionBanner.tsx:19, :32 [AT behaviour unverified] [unverified: needs screen-reader/AT test] | WCAG 4.1.3 | Live regions inserted already filled and a role switched in place (status→alert) are announced unreliably; banner outside any landmark | One polite + one assertive region mounted at start (announcer); keep banner mounted, change text only; no role switching; banner inside <header> | M | no |
| WIZ-08 | Setup wizard | Major | A11y-Robust | ProgressTracker.tsx:59-87; SetupWizard.tsx:63; wizard-base.css:349-351; WizardStep.tsx:64 [verified] | §7 step count; WCAG 1.3.1, 4.1.2 | Tracker = 8 unrelated role=img; current step announced "ausstehend"; "n von N" never exposed, hidden on desktop | <ol> with aria-current="step", text "Schritt 3 von 8: Backup – aktuell"; pill with total | S | no |
| WIZ-09 | Setup wizard | Major | A11y-Robust | WizardStep.tsx:72; Step4Backup.tsx:128, 189; Step5ConfigModification.tsx:343, 361; Step8Verification.tsx:642; Step7NtpPatch.tsx:101-106 [verified] | WCAG 4.1.3 | Static step warning is role=alert on every step mount; failures announced twice; alerts wrap buttons | Plain callout; one alert per failure; status for warnings | S | no |
| ZONE-03 | Zones | Major | A11y-Robust | MultiRoom.tsx:416-441; VolumeSlider.tsx:127,143 [shared] [verified] | WCAG 1.3.1, 2.4.6, 4.1.2 | Every zone member slider and mute button named only "Lautstärke"/same | Group per member or label prop with device name | S | no |

#### Minor (23)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| DEV-16 | Devices | Minor | A11y-Robust | DeviceOfflineBanner.tsx:14; DevicesParts.tsx:337-345 | Brief §4; DS DeviceNotices | Static offline banner is role=alert (interrupts on every swipe) and sits after the timer row | No role (status only on change); render before sleepTimer | S | no |
| DEV-33 | Devices | Minor | A11y-Robust | DevicesParts.tsx:64, 236, 359; DeviceNameEditor.tsx:154; DeviceSwiper.tsx:348 popLayout | WCAG 4.1.2 | Duplicate ids during crossfade; aria references may resolve to the leaving card | useId() | S | no |
| DLNA-16 | DLNA | Minor | A11y-Robust | DlnaBrowser.tsx:339-397, 380, 388; RadioSearch.css:507-512 [shared] | APG Breadcrumb; §5 | Breadcrumb not a list; middle crumbs vanish on phones; truncated names only via title | <ol>; "…" ancestor menu; wrap current | M | no |
| DLNA-18 | DLNA | Minor | A11y-Robust | DlnaServerList.tsx:132-144, 202-208 | WCAG 4.1.3; §3 | Persistent migration notice is role=alert; real search failure silent, no icon | Static notice with next step; searchFailed icon + status | S | no |
| DLNA-19 | DLNA | Minor | A11y-Robust | MediaServerSearchSettings.tsx:242-262 | WCAG 4.1.3 | Two output regions announce the same test end twice | Status block as div | S | no |
| DLNA-28 | DLNA | Minor | A11y-Robust | MediaServerSearchSettings.tsx:321; DlnaServerList.tsx:31; shot default-settings.png [unverified] | §3 | Malformed response crashes whole Settings page (run1 /settings = crash page) | Section error boundary; Array.isArray guard | S | no |
| DLNA-30 | DLNA | Minor | A11y-Robust | DlnaBrowser.tsx:201-209 [unverified] | WCAG 4.1.3 | Play result badge appears without announcement | Status region | S | no |
| FOUND-14 | Foundation | Minor | A11y-Robust | Modal.tsx:78-90 no native `close` handler [unverified] | APG Dialog | If the browser closes the dialog itself, React thinks it is open: invisible dialog, scroll lock stays, no focus return | Handle onClose | S | no |
| FOUND-18 | Foundation | Minor | A11y-Robust | index.css:129-132 ul,ol{list-style:none}; 35 lists, 0 role="list" [unverified with VoiceOver] | WCAG 1.3.1 | WebKit drops list semantics, VoiceOver loses "list, n items" | Remove global reset or add role="list" | S | no |
| PLAY-14 | Player | Minor | A11y-Robust | SourceSwitch.tsx:63, 86-110 [verified; downgraded from Major] | APG Radio Group/Toolbar; WCAG 4.1.2 | Single-select set built as group + aria-pressed + roving tabindex (not an APG pattern); arrow keys not discoverable | role=radiogroup/radio/aria-checked, or toolbar | S | no |
| PLAY-17 | Player | Minor | A11y-Robust | VolumeSlider.tsx:139-163 | APG Slider | No aria-valuetext (unit, muted), no PageUp/Down | valuetext + ±10 | S | no |
| PLAY-23 | Player | Minor | A11y-Robust | TimerPills.tsx:275 | ARIA timer | role=timer on a static clock time | Remove | S | no |
| PLAY-41 | Player | Minor | A11y-Robust | TransportKeys.tsx:110-148 | APG toggle | Shuffle uses aria-pressed, repeat only its name — inconsistent | Document; optional aria-pressed when repeat≠off | S | no |
| RADIO-13 | Radio search | Minor | A11y-Robust | RadioSearch.tsx:580-731, 613-646 [verified; downgraded from Major] | WCAG 1.3.1; HTML content model | Results are not a list; divs inside buttons (invalid) | <ul role="list"><li>; spans inside buttons | S | no |
| RADIO-16 | Radio search | Minor | A11y-Robust | RadioSearch.tsx:447-481, 499-510 | APG Tabs / Radio Group | Exclusive choices as aria-pressed toggles; search type looks like tabs | Source = tabs; search type = radio group | M | no |
| RADIO-28 | Radio search | Minor | A11y-Robust | RadioSearch.tsx:114, 1537-1546 | WCAG 1.3.1 | Slot picker dialog starts at h3; redundant aria-label/title | h2; remove redundancy | S | no |
| REC-19 | Recovery | Minor | A11y-Robust | RestoreVerification.tsx:121-122, 136-151 | WCAG 4.1.3 | role switches status→alert on same node + aria-live polite; failure and unknown share tone/icon | One persistent status; distinct failure styling | S | no |
| REC-29 | Recovery | Minor | A11y-Robust | RestoreChoice.tsx:80-110 [shared wizard-choice__card] | HTML content model | h3/p inside buttons; long names | span + aria-describedby, or radio rows + Weiter | S | no |
| SET-22 | Settings/Alarms | Minor | A11y-Robust | Alarms.tsx:496; axe heading-order | WCAG 1.3.1 | Empty state h3 right after h1 | h2 | S | no |
| SET-40 | Settings/Alarms | Minor | A11y-Robust | About.tsx:210-260 | WCAG 4.1.3 | Whole update block live, announced on every visit | Announce only when update available | S | no |
| SHELL-22 | Shell | Minor | A11y-Robust | NotFound.tsx:20 (button navigating) vs Navigation.tsx:24-27 | WCAG 4.1.2 | Navigation by button, drops selected device | <Link to={withDevice("/")} className="btn btn-primary"> | S | no |
| WIZ-27 | Setup wizard | Minor | A11y-Robust | Step6HostsModification.tsx:131-171, 145-149; Step2USBPreparation.tsx:272-290 | WCAG 1.3.1, 4.1.2 | aria-label on a span (ignored); checkbox groups without fieldset/legend | Text in label/describedby; fieldset/legend | S | no |
| ZONE-05 | Zones | Minor | A11y-Robust | StereoPairCard.tsx:224-241 [verified; downgraded from Major] | Brief §4; WCAG 4.1.3 | Degraded warning is role=alert on load and every refresh, once per pair | Static notice; announce only transitions | S | no |

### 3.5 Design-Rules (102)

#### Major (37)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| DEV-09 | Devices | Major | Design-Rules | EmptyState.tsx:56-72, 146-172 [verified] | §3 Result/Empty, §7 | Discovery outcomes only as transient toasts; failed saves never shown; page looks unchanged afterwards | Inline result block (none found + help + manual IP / partial with Retry) | M | no |
| DEV-10 | Devices | Major | Design-Rules | EmptyState.tsx:130-181; EmptyState.css:99-123 [verified] | §2 one primary | "Search for devices" and "Set up manually" are identical outline buttons; the fixing action has no primary weight | Search = btn-primary | S | no |
| DEV-11 | Devices | Major | Design-Rules | EmptyState.tsx:130-144; useDiscoveryStream.ts:247-257 (cancelDiscovery unused) [verified] | §7, §3 | Scan has no time estimate, cannot be cancelled, lost on reload | "Takes about 10-30 s" + "Stop search"; reload survival needs backend status | M | yes |
| DLNA-05 | DLNA | Major | Design-Rules | DlnaPane.tsx:152-159, 239-244; DlnaBrowser.tsx:150, 174 [verified] | §3 Loading; WCAG 2.4.3 | Audio-first check locks every button; indicator far below with wrong wording; none in play mode | Spinner + "Wird geprüft …" in pressed button; aria-disabled others | S | yes |
| DLNA-06 | DLNA | Major | Design-Rules | DlnaBrowser.tsx:168; DlnaServerList.tsx:163, 175; DlnaPane.tsx:201 [verified] | §2 one primary | 50 tracks = 50 accent buttons; one per server row | Row actions secondary/ghost; fix DS | S | no |
| DLNA-09 | DLNA | Major | Design-Rules | MediaServerSearchSettings.tsx:286-326 [verified] | §3 | Blank while loading; load error without Retry; failed rescan hides known servers | Loading line, error with Retry, inline rescan error | M | no |
| DLNA-10 | DLNA | Major | Design-Rules | MediaServerSearchSettings.tsx:168, 189, 196, 250-252 [verified] | §2 error under field with icon; WCAG 3.3.1 | Failed switch save is grey text away from the switch, doesn't say which | ui-field-error + icon under the failing row, flag per switch | S | yes |
| DLNA-12 | DLNA | Major | Design-Rules | DlnaServerList.tsx:106, 155-158; dlna.servers.pendingRestart [verified] | §4 badges; DS DlnaServers | Server states are undifferentiated grey text; "Ausstehend" as a 17-word sentence; no host shown | ui-badge per state with icon+word; host in mono | M | no |
| DLNA-13 | DLNA | Major | Design-Rules | DlnaServerList.tsx:161-170 [verified] | §3 Loading; WCAG 2.4.3 | "Einrichten" only greys out (focus can drop) | Spinner + "Wird eingerichtet …", aria-disabled | S | no |
| DLNA-14 | DLNA | Major | Design-Rules | DlnaBrowser.tsx:508-517, 1074; ds/DlnaBrowser.md [verified] | §2 visible label; WCAG 3.3.2 | Filter field: placeholder-only label that flips meaning with scope; DS/code disagree on when shown | Visible label; align DS and code | S | no |
| FOUND-04 | Foundation | Major | Design-Rules | ui-base.css:88-92, wizard-base.css:76-80 .btn-secondary border --color-disabled (1.84:1); disabled at ui-base.css:116-122 (2.91:1); wizard-base.css:194 [verified] | §1, §2 | Enabled secondary button has a weaker outline than the disabled one (Back on every wizard step) | Enabled border --ui-control-border; disabled --color-disabled + disabled-fg text | S | no |
| FOUND-09 | Foundation | Major | Design-Rules | StatusBadge.tsx:21,25 vs SetupBadge.tsx:40,54; statusBadge.* vs setupBadge.* i18n [verified] | Principle 2; §4; §5 | Two components for one concept; warning triangle means "not configured" on Diagnostics and "outdated" on Devices | One shared status map; SetupBadge wraps the same badge | S | no |
| RADIO-07 | Radio search | Major | Design-Rules | RadioSearch.tsx:695; RadioSearch.css:290-293 (accent bar 2.3:1) [verified] | §1 state never colour alone; WCAG 1.4.11 | Station saved in the preset marked only by a 3 px accent bar | Badge "In Preset N" + icon; --primary bar | S | no |
| RADIO-09 | Radio search | Major | Design-Rules | RadioSearch.tsx:1236-1245, 1281-1294, 1393-1401, 1456-1484 [verified] | §2 visible label; WCAG 3.3.2 | Five inputs (search, URL, name ×2, logo) have no visible label | Visible <label>s; hint via aria-describedby | S | no |
| RADIO-10 | Radio search | Major | Design-Rules | RadioSearch.tsx:587-596, 1589-1597 [verified] | §3 Error | First-page search error has no Retry; save error opens a second OK-only modal | Retry button; inline save error with Retry | M | yes |
| RADIO-11 | Radio search | Major | Design-Rules | RadioSearch.tsx:1071-1084, 1187, 1490-1507 [verified] | §3 Loading | Selecting a station in preset mode shows no progress, stays clickable (double save) | saving state, spinner + "Wird gespeichert …" | S | yes |
| REC-05 | Recovery | Major | Design-Rules | RestoreExecution.tsx:65-83, 102-123; SetupWizard.tsx:124-128 [verified] | §7 determinate, survive reload | 8-9 min run shows only a spinner; steps only after the end; reload/nav loses it and verification never resumes | Server job with pollable status, run id in URL/session, beforeunload guard, live step list | L | yes |
| REC-14 | Recovery | Major | Design-Rules | EmergencyRecovery.tsx:77-81; index.css:129-131; default-recovery_emergency.png [verified] | DS EmergencyGuide | Five ordered physical steps show no numbers; key combo not bold | Number discs; bold keys via <Trans> | S | no |
| REC-15 | Recovery | Major | Design-Rules | EmergencyRecovery.tsx:69-74 [verified] | DS EmergencyGuide | "Daten behalten" and "Alles löschen" look alike in one card | Two cards, erase card danger border + icon | S | no |
| REC-16 | Recovery | Major | Design-Rules | EmergencyRecovery.tsx:84-86 [verified] | DS EmergencyGuide | "Nicht vom Strom trennen" is a plain paragraph at the end | Warning notice, before the steps | S | no |
| SET-08 | Settings/Alarms | Major | Design-Rules | Alarms.tsx:316-325, 523; Alarms.css:92-152 [verified] | §3 Loading | Alarm switch doesn't move until PUT+refetch; no pending; failure silent at top | Pending state or optimistic + rollback inline | M | yes |
| SET-09 | Settings/Alarms | Major | Design-Rules | Alarms.tsx:467, 500 [verified] | §2 disabled reason | "Wecker hinzufügen" disabled without reason when no devices — dead end | Hint + link | S | no |
| SET-11 | Settings/Alarms | Major | Design-Rules | Settings.tsx:45, 219-252 [verified] | §3 partial; §6 | Whole Settings page gated on /api/settings/manual-ips which it never uses | Remove gate; per-section states | S | no |
| SET-13 | Settings/Alarms | Major | Design-Rules | Settings.tsx:283-301, 333-347 [verified] | §2 one primary | "Jetzt suchen" and "+ Hinzufügen" both primary | Hinzufügen secondary | S | no |
| SET-14 | Settings/Alarms | Major | Design-Rules | Settings.tsx:384-408; Settings.css:109-128 [verified] | §2 select only >5; §10 native lists | Log level (3 options) uses select; .st-select appearance:none overrides base-select → native OS list returns | Segmented chips, or drop overrides | S | no |
| SET-16 | Settings/Alarms | Major | Design-Rules | Settings.tsx:106-142 [verified] | §3 Result | Network scan result exists only in a timed toast | Inline result under the button | M | yes |
| SET-17 | Settings/Alarms | Major | Design-Rules | About.tsx:139-181, 250-259 [verified] | §3 Error; nothing waits forever | Failed update check shows "Du bist auf dem neuesten Stand!"; fetch without timeout | Error state + Retry; 8 s abort | S | yes |
| SHELL-09 | Shell | Major | Design-Rules | App.tsx:70-119 (loading/error render only <main>); App.tsx:106 role=alert on initial static content; App.tsx:81 aria-label overrides status text [verified] | §3 OCT unreachable; WCAG 3.2.3 | Server down at start → bare card without the required unreachable notice; nav appears/disappears between states | Always render the shell; states inside main; drop role=alert and aria-label, focus h1 | M | no |
| SHELL-14 | Shell | Major | Design-Rules | Navigation.css:86-93 (gap 4 px), :99-109 (labels sr-only ≤360 px); shot w320-does-not-exist.png [verified] | §2 icon-only tooltip, §1 8 px between targets; WCAG 3.3.2 | Phone nav = five unlabeled icons, no tooltip, 4 px apart; "Link" icon for Zonen not self-explanatory | Visible short labels (bottom bar) or tooltip on hover/focus + 8 px gap | S | no |
| WIZ-01 | Setup wizard | Major | Design-Rules | SetupWizard.tsx:558-567; Step4Backup.tsx:49-51; Step5ConfigModification.tsx:263-298; Step6HostsModification.tsx:52-57; Step7NtpPatch.tsx:281-284; Step8Verification.tsx:93-114 [verified] | §7 Back loses nothing | Back unmounts the step and throws away its result: backup offered again, detection overwrites typed URL, hosts must be re-applied, verification restarts the 100 s reboot | Lift step results into a wizard reducer/context; re-entry shows stored result | M | yes |
| WIZ-02 | Setup wizard | Major | Design-Rules | Step4Backup.tsx:78-86, 115-124; Step8Verification.tsx:226-248; SetupWizard.tsx:131-134 [verified] | §7 determinate, survive reload | Backup up to 10 min with indeterminate spinner; Back enabled during run; reload loses everything | Step-wise volume progress + elapsed time; lock Back; persist progress and resume | L | yes |
| WIZ-03 | Setup wizard | Major | Design-Rules | Step8Verification.tsx:232-242, 467-469, 500; step8.rebootDone [verified] | §7 outcome never assumed; DS SetupWizard | After a fixed 100 s timer the reboot is shown as green "done" without checking the speaker; remaining time aria-hidden | Poll reachability; waiting/back/unknown states; "Erneut prüfen"; polite remaining-time text | M | yes |
| WIZ-11 | Setup wizard | Major | Design-Rules | Step3PowerCycle.tsx:105-235, 206-232; Step3PowerCycle.css:175-181 [verified] | §7 one decision; §2 radio rows; §5 | Permanent root SSH decision made from two bare aria-pressed labels inside a status card; "temporary" turns green as if safe | Own step/section; radio rows with consequence lines; neutral selected colour | M | yes |
| ZONE-06 | Zones | Major | Design-Rules | StereoPairCard.tsx:233-257; StereoPairCreateDialog.tsx:412-425; stereo.degradedText [verified] | §3 destructive confirm; §2 danger | "Reparieren" resets both speakers and destroys the pair in one click, styled btn-primary, no confirmation | ConfirmDialog naming pair, speakers, consequence; danger-outline → danger | S | yes |
| ZONE-08 | Zones | Major | Design-Rules | StereoPairCreateDialog.tsx:361-374; .css:192-198 [verified] | §3; §10 anti-patterns 1-2 | Step 3: dashed placeholder rings, per-row spinner, bar, hidden status and two step counters ("Schritt 3 von 3" and "n von 4") | One indicator with visible "2 von 4"; drop rings; distinct word | M | no |
| ZONE-11 | Zones | Major | Design-Rules | multiroom.masterBadge/slaveBadge/infoItem1-3/setMaster (10 locales: "Slave", "Esclavo" …) [verified] | §5 no jargon | "Master/Slave" jargon and loaded term; clashes with stereo wording | "Hauptlautsprecher/Mitglied" (en "Main speaker/Member") | S | no |
| ZONE-14 | Zones | Major | Design-Rules | MultiRoom.tsx:330-369; StereoPairSection.tsx:180 [verified] | §3 partial/empty | Zone load/error early-returns hide builder and the independent stereo section; refresh errors with cache ignored; 0-1 devices = empty fieldset with impossible hint | Section-scoped states; partial notice + Retry; empty state with link | M | no |

#### Minor (65)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| DEV-14 | Devices | Minor | Design-Rules | RemoveDevice.tsx:83; DeviceRemove.css:11, 15-24 [verified; downgraded from Major] | §2 danger-outline; §6 no stretched controls | Online device: destructive entry is a ghost button with raw tints; 882 px wide at 1280 | Always btn-danger-outline; width auto from 601 px; tokens | S | no |
| DEV-19 | Devices | Minor | Design-Rules | DeviceSwiper.tsx:59-63 (~340 ms); DevicesParts.tsx:342 (0.3 s) | §1 Motion | Crossfade and banner slide exceed the 300 ms budget | ≤200 ms ease-out | S | no |
| DEV-20 | Devices | Minor | Design-Rules | DeviceSwiper.css:80,176,181; DeviceSwiper.sticky.css:14,30; Devices.css:70-75; DeviceCard.css:49,55,204-205; DeviceRemove.css:20,23; EmptyState.css:75,125,165; DeviceNowPlaying.css:15; DeviceNameEditor.css:4,12 | §1 tokens | Raw rgba, radii, 22 px name font (18 px in input), padding, z-index | Tokens; --fs-h2 for both name states | S | no |
| DEV-21 | Devices | Minor | Design-Rules | DeviceCard.css:196-209 | DS DeviceNotices (28 px tags) | Zone tag is a 44 px pill that looks like a button | min-height 28 px, no button affordance | S | no |
| DEV-22 | Devices | Minor | Design-Rules | DevicesParts.tsx:351-372; presets.infoItem1-7 | §5 intro paragraphs | Info box explains six controls — they are not self-explanatory; touch-only wording; title case | Move hints into the controls, delete box or collapse into "Hilfe" | M | no |
| DEV-23 | Devices | Minor | Design-Rules | DevicesParts.tsx:260-285, 293-295 | §3 one indicator; Retry | Presets load shows spinner and six skeletons; preset error has no Retry | Skeletons only + hidden status; Retry | S | no |
| DLNA-04 | DLNA | Minor | Design-Rules | DlnaBrowser.tsx:150, 174, 211-215; DlnaPane.tsx:166-167 [verified; downgraded from Major] | §1, §2, §4 | Hi-res FLAC rows look normal and their enabled button leads to a refusal | Warning badge "Nicht abspielbar", aria-disabled + describedby | S | yes |
| DLNA-17 | DLNA | Minor | Design-Rules | DlnaBrowser.tsx:341-348; DlnaBrowser.css:123-134; RadioSearch.css:514-528 [shared] | §2 tooltip | Icon-only row actions without tooltips on phones | Tooltip | S | no |
| DLNA-21 | DLNA | Minor | Design-Rules | DlnaServerList.tsx:94-104 | §3 Empty; §4 | Empty state differs from ui-state used for same subject | Reuse ui-state | S | no |
| DLNA-22 | DLNA | Minor | Design-Rules | DlnaBrowser.css:42,76-77,83,142,164,166,199; MediaServerSearchSettings.css:22,61,83,125,150,151 | §1 tokens; sentence case | Raw spacing/radius; all-caps "INHALT" | Tokens; drop uppercase | S | no |
| FOUND-10 | Foundation | Minor | Design-Rules | SetupBadge.css:27 (2.88:1), :32 (2.55:1), :43 (2.47:1) [verified; downgraded from Major] | §1 outlines 3:1; WCAG 1.4.11 (borderline) | Outline of the 44 px status button below 3:1 in three of seven states | Full-strength token borders | S | no |
| FOUND-16 | Foundation | Minor | Design-Rules | ConfirmDialog.tsx:26,58-60 | §3 names object and consequence | API allows a generic "Bestätigen / Bestätigen" dialog | Make title and confirmLabel required | S | no |
| FOUND-17 | Foundation | Minor | Design-Rules | Modal.css:52 (300 ms), ui-base.css:322 (1 s progress tween), :708-713 (spinners only slowed), index.css:102 | §1 Motion | Dialog uses max duration, 1 s tween, reduced motion keeps spinners rotating | 200 ms; step progress without tween; static spinner + text under reduced motion | S | no |
| FOUND-22 | Foundation | Minor | Design-Rules | ui-base.css 29 raw colours outside :root (:153-159, :167, :254-265, :455, :572-583, :626, :669 22px), spacing 20/14/12/10/6 px | §1 tokens only | The foundation itself breaks the token rule | Add tint, placeholder, skeleton, danger-solid-hover tokens; drop 22px | M | no |
| FOUND-26 | Foundation | Minor | Design-Rules | stationAvatar.ts:2-15 (12 raw hex), :26,28 UTF-16 indexing | §1 tokens; robustness | Palette outside tokens; emoji/astral initials break | --avatar-1…12 tokens; Array.from/Intl.Segmenter | S | no |
| FOUND-31 | Foundation | Minor | Design-Rules | tokens.json vs CSS: values match, names differ; CSS-only tokens; DS h3 500 vs .ui-h3 700; DS dialog title 18/500 vs 20/700; grid 4 px (rules) vs "8px grid" (index.css:39, DS) | §1, §4 | DS and code cannot be matched mechanically; several DS specs false | Generate CSS vars from tokens.json in CI; fix DS entries | M | no |
| I18N-06 | i18n | Minor | Design-Rules | 17 keys × 10 locales with "!" (manualIpModal.saved, step3/4.warning, successTitles, step9.title, restore.execution.success, about.upToDate …); all-caps "NOT", "REQUIRED" [verified; downgraded from Major] | §5 no exclamation marks; DS calm voice | Shouting copy; some screen readers spell caps | Calm rewrite, risk first | S | no |
| I18N-07 | i18n | Minor | Design-Rules | en.json ~45 keys in Title Case (81, 107, 162-178, 270-288, 537, 567, 589, 623-631, 692-746, 864-963, 1438, 1516) [verified; downgraded from Major] | DS sentence case | "Search Radio Stations", "Create Zone", "Use This Backup" … | Sentence case + lint in i18n.test.ts | S | no |
| I18N-09 | i18n | Minor | Design-Rules | Step4Backup.tsx:164,181; StationDetail.tsx:157; ServerBackups.tsx:110; RestoreExecution.tsx:164,179 [verified; downgraded from Major] | §5 | Hard-coded "MB in", "kbps", "KB", "s"; "." decimals in comma locales | One key per sentence; Intl.NumberFormat unit style | S | no |
| I18N-12 | i18n | Minor | Design-Rules | PresetRow.tsx:65; DeviceNameEditor.tsx:177; Licenses.tsx:93,137; NowPlaying.tsx:177; DeviceNowPlaying.tsx:61; Alarms.tsx:83; Step8Verification.tsx:303; DeviceDiagnosis.tsx:47,53; BackupScan.tsx:123; Step2USBPreparation.tsx:139; RadioSearch.tsx:195 | §5 fragments | Concatenated labels; "An error occurred: …" doubled | Interpolated keys; Intl.ListFormat | M | no |
| I18N-15 | i18n | Minor | Design-Rules | de 81× Sie vs 45× du; fr vous/tu; nl je/u | DS voice; §5 | Form of address switches between screens | One register per locale, document it | M | no |
| I18N-16 | i18n | Minor | Design-Rules | Retry/Try again/Reload; USB drive/stick; reboot/restart; speaker/device | §5 same word | Same thing, 2-3 names | Glossary in DS | M | no |
| I18N-18 | i18n | Minor | Design-Rules | en.json:639 step8.btnSkip | §5 label ≤3 words | Consequence inside a 10-word button label | "Prüfung überspringen" + consequence line | S | no |
| I18N-19 | i18n | Minor | Design-Rules | en.json:461-462; Step3PowerCycle.tsx:262,269 | DS no emoji | Emoji in tab labels, read aloud | Icon SVGs in TSX | S | no |
| PLAY-13 | Player | Minor | Design-Rules | TransportKeys.tsx:84-131; tabWalk shows only "Pause" for radio [verified; downgraded from Major] | §2 disabled reason | For radio four of five keys disabled without reason and removed from tab order | Shared visible note "Bei Radio nicht verfügbar" via aria-describedby, or aria-disabled | S | no |
| PLAY-15 | Player | Minor | Design-Rules | StationDetail.tsx:193-200; RadioSearch.tsx:1186-1187 [verified; downgraded from Major] | DS PlayStart; §3 | Busy primary keeps label "Abspielen", no spinner | ui-spin + "Wird auf {device} gestartet …" | S | no |
| PLAY-20 | Player | Minor | Design-Rules | PresetRow.css:226-238, 310-330; PresetRow.tsx:56-84 | DS PlayStart/PresetRow | Code and DS drifted (accent disc when playing, starting border, empty-row Set button) | Align code or DS | S | no |
| PLAY-21 | Player | Minor | Design-Rules | NowPlaying.tsx:167-187, 297-316 | DS PlayStart | Preset disc next to title not rendered for radio | Render disc when preset_number known | S | no |
| PLAY-26 | Player | Minor | Design-Rules | DeviceTimers.tsx:35, 104-105 | §3 Loading | Timer request shows only greyed pills | Spinner in the pill | S | no |
| PLAY-27 | Player | Minor | Design-Rules | SourceSwitch.css:152-183 | DS SourceKeys; §1 8 px | 32 px visual circles, 44 px targets touching with 0 px gap | 44 px visual + 8 px gap, or update DS | S | no |
| PLAY-28 | Player | Minor | Design-Rules | SourceSwitch.tsx:31-45 | DS SourceKeys | "Unavailable but selectable" state not implemented | statuses prop + dashed style + word | M | yes |
| PLAY-32 | Player | Minor | Design-Rules | PresetRow.css:205-206,299,358; NowPlaying.css:396,427; StationDetail.css:212-324; DeviceCard.css:255-258 | §1 spacing tokens | Raw spacing | Tokens | S | no |
| PLAY-34 | Player | Minor | Design-Rules | StationDetail.tsx:101-121 | §3 Error | Bare "load failed", only Back | Retry + next step | S | yes |
| RADIO-12 | Radio search | Minor | Design-Rules | RadioSearch.tsx:1298, 1409, 1424, 1448, 1492 [verified; downgraded from Major] | §2 disabled reason | Play/Save/Use disabled with no reason while fields empty | One reason line, or enabled + field errors | S | no |
| RADIO-20 | Radio search | Minor | Design-Rules | RadioSearch.css:50, 98-105, 257 | §1 8 px between targets | Targets 0-4 px apart | gap var(--space-sm) | S | no |
| RADIO-21 | Radio search | Minor | Design-Rules | RadioSearch.css (many raw px/rgba/weights); stationAvatar.ts:3-14 | §1 tokens | Spacing, colours, weights bypass tokens | Tokens incl. --avatar-n | M | no |
| RADIO-24 | Radio search | Minor | Design-Rules | RadioSearch.css:518-530; RadioSearch.tsx:660-688 | §2 tooltip | Phone: icon-only Play/Save without tooltip; duplicated visually-hidden CSS | Tooltip; reuse .visually-hidden | S | no |
| RADIO-27 | Radio search | Minor | Design-Rules | en presets.searchTitle, searchLoading, loadingMore; sv preset terms | §1 sentence case; §5 | Title Case, "...", two Swedish words for preset | Fix copy | S | no |
| REC-04 | Recovery | Minor | Design-Rules | ServerBackups.tsx:46-56, 70-77, 164; ds/ServerBackups.md [verified; downgraded from Major] | DS progress; §7 | Server-backup restore: no progress, reports "Wiederhergestellt" before any reboot observed | Step-wise observed progress + success/failed/unknown; shared useRestoreVerification | L | yes |
| REC-17 | Recovery | Minor | Design-Rules | ServerBackups.tsx:27-44 [verified; downgraded from Major] | §3 reload when OCT returns | Manual one-shot fetch; list never reloads | useQuery + mutations | M | yes |
| REC-24 | Recovery | Minor | Design-Rules | ServerBackups.tsx:200-202 | §3 Empty | "Noch keine Lautsprecher bekannt." bare; device load error falls into this branch | Empty state with action; separate LoadError | S | yes |
| REC-25 | Recovery | Minor | Design-Rules | ServerBackups.tsx:81-91, 162-171 | DS LoadError; §3 Result | Load error without icon/Retry, N alerts on load; results at card top, not at the row | Shared LoadError; results in the row | S | no |
| REC-26 | Recovery | Minor | Design-Rules | ServerBackups.tsx:119, 128, 150-151 | §3 Loading; §2 | All buttons disabled without reason; aria-busy on wrong button; no spinner | Per-action busy with spinner + label | S | yes |
| REC-27 | Recovery | Minor | Design-Rules | ServerBackups.tsx:147-149 | §2 one primary | One primary per device card | Secondary per card | S | no |
| REC-31 | Recovery | Minor | Design-Rules | BackupScan.tsx:38, 51 | §2 disabled reason | Disabled without reason; other sets never offered | nextDisabledReason; radio rows | S | yes |
| REC-33 | Recovery | Minor | Design-Rules | RestoreSteps.css (raw rgba, radius, mono stack, weights, off-grid gaps) | §1 | Hard-coded values | Tokens | S | no |
| SET-12 | Settings/Alarms | Minor | Design-Rules | Settings.tsx:278-446; Settings.css:44-66 [verified; downgraded from Major] | §4 setting row; §5 intro paragraphs | No setting follows the row pattern; meaning hidden in intro paragraphs | SettingRow primitive; delete intros | M | no |
| SET-26 | Settings/Alarms | Minor | Design-Rules | Alarms.tsx:262-270, 356-366 | §3; §1 | Save without spinner; failed last run looks like success | Spinner; failed style + icon | S | no |
| SET-28 | Settings/Alarms | Minor | Design-Rules | Alarms.tsx:275; DS Wecker | DS | Editor lacks "Wecker löschen" | Add danger-outline | S | no |
| SET-30 | Settings/Alarms | Minor | Design-Rules | Settings.tsx:72, 388-392 | §5; §3 | Toast shows raw enum "CRITICAL"; failed GET shows "INFO" as if current | Translated label; unknown state | S | no |
| SET-33 | Settings/Alarms | Minor | Design-Rules | DeviceDiagnosis.tsx:360-390 | DS Diagnosis; §4 | Card-in-card ui-state; no next step; absolute time; no redaction hint; export failure silent | Toast/inline error; relative time; hint | S | no |
| SET-37 | Settings/Alarms | Minor | Design-Rules | About.tsx:198, 267-270, 298-303; aboutUtils.ts:111-144; About.css:74,88,142 | §1 tokens | Inline px sizes off scale, generated HSL, raw radii; contrast target 4.8 vs cheap 7:1 | Type-scale steps; supporter palette tokens or 7:1 target | S | no |
| SET-41 | Settings/Alarms | Minor | Design-Rules | Licenses.tsx:150-153 | §1 colour roles | Trademark note styled as warning | Neutral panel; move app description to About | S | no |
| SHELL-16 | Shell | Minor | Design-Rules | ConnectionBanner.tsx:21,32,40-51; ds/ConnectionBanner.md | DS ConnectionBanner | After 10 s offline the banner turns alert and shows "Jetzt verbinden", useless without network | gaveUp = !reach.offline && (...) | S | no |
| SHELL-19 | Shell | Minor | Design-Rules | Toast.css:26,30,34,80,89; ConnectionBanner.css:11; app-shell.css:13,35; LanguageSelector.css:37; Navigation.css:10,29,32,66,85,92; ErrorBoundary.css:19,27,92,104 | §1 tokens only | Raw colours, z-index, spacing, 13 px font in the shell | --*-rgb tokens, z-index ladder, spacing and font tokens | S | no |
| WIZ-12 | Setup wizard | Minor | Design-Rules | Step3PowerCycle.tsx:184; Step4Backup.tsx:95; Step5:318; Step6:175; Step7:339; Step8:374, 452, 540; Step9Completion.tsx:137 [verified; downgraded from Major] | §2 one primary; §7 | Every step has two accent buttons (in-content action + Next); step 7 has three | In-content action primary while Next outline/disabled; Done in action bar | S | no |
| WIZ-22 | Setup wizard | Minor | Design-Rules | de setup.wizard.step2/3/4/9 warnings/titles; Step9Completion.tsx:58; step8.btnSkip | §5; §1 Type; WCAG 2.4.6 | Shouting caps and "!", two titles on completion, "Trotzdem fortfahren" actually exits the wizard | Calm copy; single title; "Assistent beenden – Gerät bleibt unkonfiguriert" | S | no |
| WIZ-23 | Setup wizard | Minor | Design-Rules | wizard-base.css raw rgba; Step8Verification.css:167 extra orange; Step4Backup.css:68; Step3PowerCycle.css:177,236; Step2USBPreparation.css:256 | §1 one warning colour | Raw status tints and an orange outside the token set | --*-rgb / tint tokens | S | no |
| WIZ-24 | Setup wizard | Minor | Design-Rules | Step3PowerCycle.css:21-29, 61-70; Step6HostsModification.tsx:128; Step2USBPreparation.css:238-251 | §4 no card in card | Three levels of bordered boxes | <ol> with dividers; nested panel without border | S | no |
| WIZ-25 | Setup wizard | Minor | Design-Rules | Step8Verification.tsx:353-545 | §7 one decision; §3 one indicator | Step 7 hides a 3-phase sub-wizard with a second aria-current tracker | Real steps or one chained action with step-wise status | M | yes |
| WIZ-32 | Setup wizard | Minor | Design-Rules | wizard-base.css:12-20, 259-315, 1162-1176; ds/SetupWizard.md | DS SetupWizard | Code vs DS: width, tracker style, step count; step card stretched to 1200 px | Decide one design; ~720 px max | S | no |
| ZONE-10 | Zones | Minor | Design-Rules | MultiRoom.tsx:538; StereoPairSection.tsx:144; StereoPairCard.tsx:248 [verified; downgraded from Major] | §2 one primary | Three+ primary buttons at once | Only "Zone erstellen" primary | S | no |
| ZONE-16 | Zones | Minor | Design-Rules | StereoPairCreateDialog.tsx:44-47, 152-201; ds/SetupWizard.md:11 | DS spec | Sides derived from check order + global swap vs DS per-speaker L/R choice; swap not announced | Implement DS or update it; announce "{{left}} links, {{right}} rechts" | M | no |
| ZONE-19 | Zones | Minor | Design-Rules | MultiRoom.css, StereoPairCard.css, StereoPairCreateDialog.css (raw gaps/radii/tints/z-index) | §1 tokens | Raw spacing/radii, ad-hoc alpha tints | Tokens incl. --primary-tint | S | no |
| ZONE-20 | Zones | Minor | Design-Rules | StereoPairCard.css:407; StereoPairCard.tsx:209-215 | §1 Motion | 0.6 s progress transition; "Wird erstellt" three times | 200 ms; visible step count | S | no |

### 3.6 Responsive (9)

#### Major (2)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| I18N-05 | i18n | Major | Responsive | TimerPills.tsx:135,147,152; TimerPills.css:3-10, 19-37; pt-BR/es/it timer labels [unverified rendering] [verified] | §8; §5 | Two pills share ≤360 px; "Temporizador de desligamento" etc. need 165-235 px of ~130; nowrap without overflow handling → text spills into neighbour pill | Shorter translations; allow wrapping | S | no |
| SHELL-13 | Shell | Major | Responsive | Navigation.css:16-42, 64-72, 79-110 [unverified: no 375/414 run] [verified] | §6, §8; WCAG 1.4.10 | 361-600 px: five labels + language button ≈460 px vs 375-430 px phones; ≤360 px long active label overflows in de/nl/sv | Container query by fit, or bottom tab bar with icon+short label; test 375/414 in de/nl/sv | M | no |

#### Minor (7)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| FOUND-19 | Foundation | Minor | Responsive | index.css:84 body{overflow-x:hidden}; app-shell.css:21 | WCAG 1.4.10; §6 | Overflow at 320 px is clipped and unreachable, and hides regressions from checks | Remove; overflow-x:clip only on swipe viewport; CI scrollWidth check | S | no |
| FOUND-30 | Foundation | Minor | Responsive | ui-base.css:564 .ui-badge nowrap [unverified per locale] | §8 | Long badge words overflow narrow rows at 320 px | Allow wrapping | S | no |
| PLAY-30 | Player | Minor | Responsive | PresetRow.css:191, 269-279; textSpacing pr-name | WCAG 1.4.12; §8 | Fixed 76 px + one-line ellipsis; similar long names indistinguishable; clipped under text spacing | min-height; 2-line clamp | S | no |
| RADIO-25 | Radio search | Minor | Responsive | RadioSearch.css:498-505, 625-633 [unverified] | §6 | At 320×568 ~150 px left for results; dock idle text repeats subtitle | Drop idle hint, collapse dock when idle | S | no |
| RADIO-26 | Radio search | Minor | Responsive | RadioSearch.css:323-333, 380-386 [unverified] | §8; §4 | fr/sv action labels squeeze station names to ~120 px | Container query on list; title on clamped names | S | no |
| SET-43 | Settings/Alarms | Minor | Responsive | Licenses.css:88 | §8 | Fixed 160/140 px columns | auto columns | S | no |
| SHELL-26 | Shell | Minor | Responsive | Toast.css:12-13,101-102 env(safe-area-*) without viewport-fit=cover (index.html:6) | §8 | Safe-area code dead, inconsistent | Add viewport-fit=cover + insets on header/banner, or remove env() | S | no |

### 3.7 Code-Architecture (53)

#### Blocker (1)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| SHELL-01 | Shell | Blocker | Code-Architecture | App.tsx:70-119, App.tsx:160-199; wizard/RestoreChoice.tsx:113 [verified] | DESIGN_RULES §3 (OCT unreachable), §6 | Settings, Diagnostics, About, Licenses, Emergency recovery and Server backups are unreachable with zero devices or a failed device load (whole app replaced by a card, or redirect to /welcome) — exactly when diagnosis and recovery are needed | Gate only device-bound routes (/, /multiroom, /alarms); always render the others; show the device-load error inside the Devices view | M | yes |

#### Major (12)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| DEV-07 | Devices | Major | Code-Architecture | Devices.tsx:185-188, 276-286, 616-622; DeviceSwiper.tsx:350 key={currentIndex}; RemoveDevice.tsx:97-100 [verified] | WCAG 2.4.3, 3.2.2; §6 | Selection stored by index: removing a device silently swaps the card to the next one and focus returns to "Remove device" of a different speaker — a second Enter removes the wrong device | selectedId as source of truth, key by device_id, explicit neighbour on removal, focus heading + announce, update URL | M | yes |
| FOUND-07 | Foundation | Major | Code-Architecture | index.css:4-31: --color-text-primary #fff (160 uses) vs --text-primary #e0e0e0 (73); --color-border vs --border-color; --color-bg-card vs --surface-color; --primary-text defined twice (index.css:29, ui-base.css:7) [verified] | Principle 2; §1 roles | Two token vocabularies, same role name with two values; root cause of FOUND-03/04/11 | One role-named token layer matching the DS; old names as deprecated aliases; codemod + stylelint allow-list | M | no |
| FOUND-08 | Foundation | Major | Code-Architecture | wizard-base.css:47-126, 556-609, 886-899, 1071-1129 copies of ui-base.css:59-149, 237-336, 683-696; drifted near-copies .wz-card vs .ui-card, .wz-field vs .ui-field, wizard inputs vs .ui-input, .wizard-empty-state vs .ui-state, .step-label vs .visually-hidden [verified] | §4 second implementation | ~200 copied lines (dead because ui-base loads later); near-copies drifted visibly | Delete copies; map wz-* onto ui-* primitives via modifiers | M | no |
| PLAY-16 | Player | Major | Code-Architecture | StationDetail.tsx:170 [verified] | Robustness | new URL(station.homepage) throws on malformed provider data → dialog crash | URL.canParse / try-catch | S | no |
| RADIO-05 | Radio search | Major | Code-Architecture | RadioSearch.css:533-545; RadioSearch.tsx:574 [unverified at runtime] [verified] | Perf | On short screens the list stops scrolling, sentinel always intersects → loads page after page | root:null when not scrolling, or gesture/button | S | no |
| RADIO-14 | Radio search | Major | Code-Architecture | RadioSearch.tsx (1601 lines, ~25 components/hooks), :1033-1134 useRadioDialog 40+ fields [verified] | Single responsibility; §4 | God file + god object `d`; every keystroke re-renders all; views untestable | Split: api/radio.ts + useStationSearch (useInfiniteQuery), usePlayStart (shared with DLNA), StationResultList/Row/StationLogo, SourceTabs, ManualStreamForm, SlotPicker, PlayDock, RadioSearchDialog | L | no |
| RADIO-15 | Radio search | Major | Code-Architecture | RadioSearch.tsx:41-48, 278-331, 386-403 vs generated schema [verified] | CLAUDE.md OpenAPI contract | Search/TuneIn bypass generated types and TanStack Query; hand-built debounce/abort/paging | api/radio.ts + useInfiniteQuery | M | no |
| SET-10 | Settings/Alarms | Major | Code-Architecture | Alarms.css:74-152 vs ui-base.css:491-540, 746-816 [verified] | §4 second implementation | Own switch, segmented buttons, chips; three different "selected" looks in one form | Use ui-switch / ui-chip | M | no |
| SHELL-05 | Shell | Major | Code-Architecture | App.tsx:221 single ErrorBoundary; ErrorBoundary.tsx:51-100; shots default-settings.png, default-diagnostics.png [verified] | WCAG 3.2.3; §3 Error | A crash in one page removes header, nav, skip link and banner; "Seite neu laden" crashes again; only browser Back escapes | Route-level boundary inside <main> keyed by pathname; keep top-level as last resort | S | no |
| SHELL-07 | Shell | Major | Code-Architecture | ToastContext.tsx:70-79 (<Toast> without key); Toast.tsx:36-52, :44, :91 (uncleared 300 ms timer) [verified] | §3 (results must be shown) | A new toast reuses the old instance: inherits the running timer or isVisible=false; a toast shown within 300 ms of a close is wiped — failure messages can be lost | Toast ids + key; call onClose directly or clear timer on unmount; tests | S | no |
| WIZ-15 | Setup wizard | Major | Code-Architecture | Step4Backup.tsx:157; SetupWizard.tsx:296-307; backend step4_backup.py:44-48; api_models.py:95 [verified] | TS strictness; §7 | `as unknown as` hides a real bug: frontend reads backup_path, backend sends path → completion always shows placeholder "USB:/oct-backup" | Typed Pydantic volume model, regenerate, read path, test | S | yes |
| ZONE-15 | Zones | Major | Code-Architecture | StereoPairSection.tsx:207 links to "/setup"; App.tsx defines only /setup-wizard [verified by Phase 3 verifier] | DESIGN_RULES §6; WCAG 3.2.4 (consistent identification) | The empty-state "Einrichtung starten" link lands on the 404 page | Link to /setup-wizard via a shared route constant; add a route test that every internal link resolves | S | no |

#### Minor (38)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| DEV-31 | Devices | Minor | Code-Architecture | DeviceImage.tsx:29-38, 53; deviceImages.ts:89-99 | §4 dead code | DeviceImage unused in the app and uses Tailwind classes (Tailwind not installed) | Delete or rebuild with tokens | S | no |
| DEV-32 | Devices | Minor | Code-Architecture | Devices.tsx:624-636 | §3 Empty | Unreachable in-page empty branch without action | Remove or reuse the welcome empty primitive | S | no |
| DEV-34 | Devices | Minor | Code-Architecture | tests/unit DeviceSwiper/DeviceNameEditor/Devices/EmptyState | DoD | No tests for focus after arrow end/rename/remove, device-change announcement, standby a11y, zero/partial discovery | RTL tests on activeElement and live text | M | no |
| DLNA-24 | DLNA | Minor | Code-Architecture | DlnaBrowser.tsx:485; DlnaServerList.tsx:91 | §6 | Plain <a href> reloads the SPA, losing dialog state; link targets heading not server | router Link to #st-dlna-{id} | S | no |
| DLNA-25 | DLNA | Minor | Code-Architecture | DlnaBrowser.tsx:1-1107; :57 PlayingBadge exported to RadioSearch; cross-styled CSS [shared] | Single responsibility | 20 components + 5 hooks in one file; CSS split across RadioSearch/DLNA | Split into dlna/browser/*; shared RowActions | L | no |
| DLNA-26 | DLNA | Minor | Code-Architecture | DlnaBrowser.tsx:755, 990-994, 1030-1032 | Perf | indexOf per row (O(n²)), unstable ctx re-renders all rows; filter loads all pages | Memo index map, memo rows, virtualise >300 | M | no |
| DLNA-27 | DLNA | Minor | Code-Architecture | useDlna.ts:45-52, 141-165 | Code clarity | Query cache abused as session store; dead export | Small store; remove dead export | S | no |
| FOUND-13 | Foundation | Minor | Code-Architecture | main.tsx:17, App.tsx:26; built CSS order: wizard-base → ui-base → index.css last | CSS architecture | Cascade order is an import side effect; primitives silently override components | Import index.css/ui-base first or `@layer reset, tokens, primitives, components` | S | no |
| FOUND-15 | Foundation | Minor | Code-Architecture | ConfirmDialog.tsx:71-83 document-wide Esc; :64-69; fixed ids :91-103 | APG Alert Dialog | Esc inside a select picker also cancels the dialog; duplicated focus logic; id collisions; children not in describedby | Use Modal's scoped cancel, data-autofocus, useId, describedby wrapper | S | no |
| FOUND-23 | Foundation | Minor | Code-Architecture | cssTokens.test.ts:92 regex misses font shorthand, rem, 22px; raw colours tested only for VolumeSlider; Modal/ConfirmDialog tests on jsdom fallback; stale test names ConfirmDialog.test.tsx:75, 87-92 | DoD | Guardrails miss the drift; dialog contract untested in a real browser | Extend scans; Playwright Modal contract test; rename stale tests | M | no |
| FOUND-24 | Foundation | Minor | Code-Architecture | Icon.tsx:3-18, :25 (75 factories, 9 default sizes, always aria-hidden, stroke 1.5 at 14 px); wizard/Icon.tsx barrel | §2; DS icon spec | No size scale, no typed accessible name, thin strokes, DS says fill/20-24 px | <Icon name size label?>; 16/20/24; stroke 2 below 18 px; remove barrel | M | no |
| FOUND-25 | Foundation | Minor | Code-Architecture | LoadingSkeleton.tsx:7-31, 39, 69, 89; LoadingSkeleton.css:2-25; bypassed in StereoPairSection.tsx:174, MultiRoom.tsx:341, About.tsx:265 | §1, §3; WCAG 4.1.3 | Untokenised, unused variants, no non-visual loading state | Token variants, label prop with hidden status, delete dead exports | S | no |
| FOUND-28 | Foundation | Minor | Code-Architecture | ui-base.css:701-702 .ui-toggle-track (dead); SetupWizard.css:75-80 .inline-link-button accent (2.79:1, latent) | Dead CSS | Dead selector + latent contrast bug if import order changes | Delete both | S | no |
| I18N-22 | i18n | Minor | Code-Architecture | ~136 t(key,"default") calls in StereoPair*, RemoveDevice, wizard/* | §5 | Dead second copy of copy, partly German/Title Case, drifting | Remove defaults; missing-key handler in dev | M | no |
| PLAY-18 | Player | Minor | Code-Architecture | VolumeSlider.tsx:62-78; useVolume.ts:186-197 | Perceived quality | Throttle + debounce: nothing sent during drag; stale answers overwrite newer values, thumb jumps | One throttle in the hook; sequence-guard answers | M | no |
| PLAY-40 | Player | Minor | Code-Architecture | SourceSwitch.css:221-241; DeviceCard.css:254-262 | CSS hygiene | Two forced-colors blocks; stale comment; transport styles live in DeviceCard.css | Merge; colocate in TransportKeys.css | S | no |
| RADIO-22 | Radio search | Minor | Code-Architecture | RadioSearch.tsx:615-640; PresetRow.tsx:99-111; StationDetail.tsx:136 [shared] | §4 second implementation | Three favicon+initials implementations, one mutates DOM; no lazy loading | Shared StationLogo with lazy/decoding async | S | no |
| RADIO-23 | Radio search | Minor | Code-Architecture | stationAvatar.ts:22-28 | Robustness | UTF-16 initials break on emoji/astral, punctuation | Array.from/Intl.Segmenter, skip non-letters | S | no |
| RADIO-29 | Radio search | Minor | Code-Architecture | RadioSearch.css:132-173, 369-386, 533-545, 547-596, 618-623 [shared] | CSS ownership | RadioSearch.css styles DLNA, shared search field and Modal overrides | Move to owners (SearchField primitive, DLNA CSS, Modal.css) | M | no |
| RADIO-31 | Radio search | Minor | Code-Architecture | RadioSearch.tsx:234-246, 409, 946-971 | Clean code | window.Cypress branch in production; aborts never fired | Inject base URL; abort on close | S | no |
| RADIO-32 | Radio search | Minor | Code-Architecture | tests/unit/RadioSearch*.test.tsx | DoD | Missing: 1-char state, focus on detail open/back, favicon fallback, count announcement, saving | Add with fixes | S | no |
| REC-34 | Recovery | Minor | Code-Architecture | RestoreSteps.css:279-301, 403-405, 441-445 | Dead CSS | Dead selectors, out-of-order rule, two token aliases | Delete/move | S | no |
| REC-35 | Recovery | Minor | Code-Architecture | api/restore.ts:8, 89, 101, 119; RestoreChoice.tsx:113; EmergencyRecovery.tsx:35 | CLAUDE.md OpenAPI | Hand types, no API_BASE_URL, <a href> reload, data-test typo | Generated types, base URL, Link, fix attribute | S | no |
| SET-35 | Settings/Alarms | Minor | Code-Architecture | Diagnostics.tsx:240-241; run1 /diagnostics crash | §3 partial | Partial payload crashes whole page | Optional chaining; section boundaries | S | no |
| SET-36 | Settings/Alarms | Minor | Code-Architecture | Settings.tsx:450; run1 /settings crash [shared] | §3 partial | DLNA section crash takes down all Settings (no ready-state screenshot exists) | Per-section ErrorBoundary | S | no |
| SET-44 | Settings/Alarms | Minor | Code-Architecture | Diagnostics.css:20-38 vs 162-177 | CSS architecture | Duplicate overriding blocks; raw gaps | Merge; tokens | S | no |
| SET-45 | Settings/Alarms | Minor | Code-Architecture | Settings.tsx:49-70, 88, 186-217; api/bugReport.ts:61-73 | CLAUDE.md layering | Direct fetch in page; copy-pasted blob download; TDZ-fragile const | api/logs.ts + downloadBlob | S | no |
| SET-46 | Settings/Alarms | Minor | Code-Architecture | useSettings.ts:43-75 | Dead code | useAddManualIP / useDeleteManualIP unused | Delete | S | no |
| SHELL-20 | Shell | Minor | Code-Architecture | app-shell.css:52-98, ErrorBoundary.css:10-54, NotFound.css:8-48 | §4 second implementation | Three copies of the centred state card with drifting padding and type | One StatePanel primitive + DS README | M | no |
| SHELL-24 | Shell | Minor | Code-Architecture | useScrollbarGutter.ts:24-25 (MutationObserver on body subtree); Navigation.tsx:12; Navigation.css:81-83 [perf unverified] | §4 boundaries | Every DOM mutation schedules a measure + style write; Navigation styles another component's internals | ResizeObserver on main owned by the shell; compact prop / container query | S | no |
| SHELL-25 | Shell | Minor | Code-Architecture | App.tsx:214-218 (v7 future flags + as any on react-router 8); main.tsx:1-17 | TS strictness | Dead config behind an unsafe cast; misleading bootstrap order | Remove flags/cast; first-imported side-effect module | S | no |
| WIZ-21 | Setup wizard | Minor | Code-Architecture | SetupWizard.tsx:163-202; Step3PowerCycle.tsx:361-371; Step5ConfigModification.tsx:276-298 | Effect hygiene | eslint-disables hide derived state and stale closures (empty IP probe, typed URL overwritten) | useMemo, useEffectEvent, AbortController, prefill only untouched | M | no |
| WIZ-33 | Setup wizard | Minor | Code-Architecture | ui-base.css:2; wizard-base.css:47-126; App.tsx:22 vs 26; SetupWizard.css:3-118 | §4 | Copies of primitives whose winner depends on import order; SetupWizard.css mostly dead/conflicting (see FOUND-08) | Delete copies; remove dead CSS; duplicate-selector test | M | no |
| WIZ-34 | Setup wizard | Minor | Code-Architecture | SetupWizard.tsx:57-109, 129-134, 426-528 | Single source of truth | Four step-numbering schemes | One STEPS registry with slugs | M | no |
| WIZ-35 | Setup wizard | Minor | Code-Architecture | Step8Verification.tsx (665 lines, :96-114, :330-335); SetupWizard.tsx (572 lines) | Single responsibility; DoD | Two parallel state machines; no tests for Back/focus/announcements/path extraction | Reducer with phase union; split panels and flows; tests | M | no |
| ZONE-26 | Zones | Minor | Code-Architecture | MultiRoom.tsx:112-116, 381-401, 474-491, 529, 564-568 | §1 Motion | All motion.* use initial={false}: nothing ever animates, dead code; selection bar has no transition | Plain elements or one real 150-200 ms enter/exit | S | no |
| ZONE-27 | Zones | Minor | Code-Architecture | StereoPairCreateDialog.tsx:107-141 vs MultiRoom.tsx:111-201; StereoPairCard.tsx:84-108 | §4 | Selectable device card implemented twice; dialog depends on page CSS; Device type lives in a component | SelectableDeviceCard + InlineRename components; Device type to api/ | M | no |
| ZONE-28 | Zones | Minor | Code-Architecture | StereoPair*.tsx, useZoneBuilder.ts:16-23 | §5 | Hard-coded German fallback copies in t(key,"…") and DEFAULT maps; raw enum leak | Remove defaults; missing-key test | S | no |

#### Idea (2)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| RADIO-34 | Radio search | Idea | Code-Architecture | RadioSearch.tsx:261, 964 | Perf | 10 per page, unbounded DOM growth | 25-30 per page; content-visibility; cap auto-load | S | no |
| ZONE-31 | Zones | Idea | Code-Architecture | tests MultiRoom/StereoPair* | DoD | No tests for focus after steps, rename, master change in edit mode (would catch ZONE-02), unknown outcome | Add RTL tests | M | no |

### 3.8 Polish (31)

#### Major (3)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| SET-19 | Settings/Alarms | Major | Polish | public/supporters.csv:2-5; About.tsx:73 [deployment unverified] [verified] | Content integrity | Bundled supporters list shows celebrity names with amounts as real supporters | Empty CSV or real data | S | no |
| SET-20 | Settings/Alarms | Major | Polish | Licenses.tsx:29-69 vs package.json [verified] | Licence compliance | Licences page lists wrong versions (React 18.2, Router 6.20…), "latest", omits shipped deps | Generate at build time from lockfiles | M | yes |
| ZONE-02 | Zones | Major | Polish | useZoneBuilder.ts:64-81; MultiRoom.tsx:189 [verified] | §6; §3 Result | Edit mode offers "set master" but update never calls changeMaster; toast "Zone aktualisiert" while the old master stays — a lie | Call changeMaster or hide master change in edit mode with reason | M | yes |

#### Minor (24)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| DEV-08 | Devices | Minor | Polish | DeviceSwiper.tsx:25-54, 272-331, 319; DeviceSwiper.css:5-14 [verified; downgraded from Major] | §6, Principle 1 | No way to pick a device by name; many speakers = stepping card by card or guessing unnamed dots below a 1400 px card | Device picker button "Küche ▾ 2/7" opening a named listbox; keep arrows/swipe | M | yes |
| DEV-24 | Devices | Minor | Polish | RemoveDevice.tsx:38-62, 97-100 | §3 Loading | Confirmation closes before the request; no progress; double removal possible | Keep dialog open with busy confirm; error with Retry inside | S | no |
| DEV-27 | Devices | Minor | Polish | EmptyState.tsx:49-54, 174-181, 191-219 | §7 summary; §2 one name | Success jumps to "/" without summary; manual IP hidden in collapsed details; wizard offered twice under two names | "3 speakers found" + Continue; promote "Add IP"; one wizard entry | M | yes |
| DEV-28 | Devices | Minor | Polish | ManualIPModal.tsx:53, 80-91, 109-115, 188-195 | §3, §7 | Dialog auto-closes after 1.5 s (timer uncleared) and nothing follows; regex accepts 999.999.999.999; X/Esc active while Cancel disabled | Close and start discovery; validate octets; treat X/Esc like Cancel while pending | S | yes |
| DEV-30 | Devices | Minor | Polish | DeviceNowPlaying.tsx:52-54, 76-80; DeviceNowPlaying.css:31-38 | §3, §6 | Paused/standby look like "nothing"; source only as hidden icon; ellipsis without way to read | "Pausiert" + icon; hidden source text; title or 2-line wrap | S | no |
| DLNA-23 | DLNA | Minor | Polish | DlnaPane.tsx:177-186 vs DlnaBrowser.tsx:553-565 | §5, §1 | Same "item gone" event, two styles and wordings; warning box with info icon | One notice, one key | S | no |
| DLNA-29 | DLNA | Minor | Polish | DlnaBrowser.tsx:226-237, 782-784; DlnaServerList.tsx:63-75 | §3; WCAG 2.4.3 | Failed next page says "Ordner konnte nicht geladen werden"; Retry drops focus | "Weitere Einträge …, die geladenen bleiben"; focus management | S | no |
| I18N-17 | i18n | Minor | Polish | 43× "..." vs 16× "…"; "device(s)" / "Gerät(e)" / "urządzenie(a)" | §5 | Mixed ellipses; "(s)" plural hacks | "…"; plural keys | S | no |
| PLAY-24 | Player | Minor | Polish | TimerPills.tsx:50-60, 241 | DS TimerPills | Math.max(1, v-5) leaves the 5-min grid; custom wake time ignores locale format | Clamp to step; Intl format | S | no |
| PLAY-31 | Player | Minor | Polish | PresetRow.css:262-268, 280-284; default-home.png | Alignment | Empty-row label floats ~9 px above the disc centre | Centre; hide empty state line | S | no |
| PLAY-39 | Player | Minor | Polish | NowPlaying.tsx:15-19, 112-116, 250-269 | §3 Empty; §1 calm | Random stock "music" picture as fake cover; module counter unstable; "Keine Wiedergabe" without action | Quiet source-icon tile; action in empty state | S | no |
| RADIO-17 | Radio search | Minor | Polish | RadioSearch.tsx:597-612, 916 | §3; CLS | "Searching…" row pushes old results down ~72 px; old results stay clickable | Fixed status line; aria-busy + dim | S | no |
| REC-23 | Recovery | Minor | Polish | ServerBackups.tsx:95-101; default-recovery_backups.png | §4 no card in card; §3 | Empty state is a centred card inside the device card; status sentence as h3 (duplicated) | Inline empty variant, no heading | S | no |
| REC-30 | Recovery | Minor | Polish | restore.choice.restore_desc; RestoreExecution.tsx:95; RestoreCompletion.tsx:117-120 | §5 | Promises factory reset; clean-restore copy shown for backup restore; Backup/Sicherung mixed | Per-type copy; one term | S | no |
| REC-32 | Recovery | Minor | Polish | BackupScan.tsx:123-129; RestoreSteps.css:66-84 | §5; §4 row | Scan result is a technical dump | Date + device match; details on demand | S | no |
| SET-27 | Settings/Alarms | Minor | Polish | Alarms.tsx:439-446; default-alarms.png | §1 Space | Notes spaced like sections; centred empty card in left-aligned page | Group notes; align empty state | S | no |
| SET-31 | Settings/Alarms | Minor | Polish | de settings.*, about.upToDate | §5; §1 | Sie/du mixed, "+ Hinzufügen", "...", jargon, "!" | Copy pass | S | no |
| SET-39 | Settings/Alarms | Minor | Polish | thankYouPhrases.ts:12-404 | §5 | Random "!"+emoji phrases; monthly half dead | One calm translated sentence | S | no |
| SHELL-17 | Shell | Minor | Polish | Toast.css:12 vs ConnectionBanner.css:7 | §3 | Error toast covers the banner title exactly when both matter | Offset toasts by --banner-h or stack below | S | no |
| SHELL-23 | Shell | Minor | Polish | App.tsx:84-93; de.json:10-14 | §3 Loading, §5 | Three stacked loading texts, "...", retry hint contradicts the Retry button, no heading | One progress line, one hint, "…", matching copy | S | no |
| WIZ-18 | Setup wizard | Minor | Polish | SetupWizard.tsx:558-567; WizardStep.tsx:56-61 | §1 Motion | Two nested slides, ~600 ms per step change | One wrapper, 180 ms, keyed by mode-step | S | no |
| ZONE-09 | Zones | Minor | Polish | MultiRoom.tsx:376-583; default-multiroom.png [verified; downgraded from Major] | §5, §6 | IA: h1 "Multi-Room Zonen" also hosts stereo pairs; zone vs pair never explained up top; how-to (master, ★, rename) in a 5-bullet box at the bottom | Rename page or split; one-line subtitle per section; instructions in the controls; delete box | M | no |
| ZONE-25 | Zones | Minor | Polish | MultiRoom.tsx:362; useZones.ts:203-212 | §3 Loading | Retry gives no feedback until resolved | Spinner in Retry | S | yes |
| ZONE-30 | Zones | Minor | Polish | MultiRoom.tsx:179-187; MultiRoom.css:221-224; default-multiroom.png | §6 | 260 px cards with ~600 px empty right, now-playing truncated | auto-fit minmax(min(100%,320px),1fr) | S | no |

#### Idea (4)

| ID | Package | Sev. | Category | Evidence | Rule | What is wrong | Proposed fix | Effort | Func. change |
|---|---|---|---|---|---|---|---|---|---|
| DLNA-31 | DLNA | Idea | Polish | DlnaBrowser.tsx:241-257 | §6 | Folder hits in library search can't be opened | openFolder for container hits | S | yes |
| I18N-25 | i18n | Idea | Polish | i18n/index.ts:53-64; no hyphens | — | Flags; compounds break mid-letter | Drop flags; hyphens:auto | S | no |
| REC-36 | Recovery | Idea | Polish | RestoreChoice.tsx:71-78 | §1 | Previous failed/unknown run is easy-to-miss grey text | Status notice + "Lautsprecher prüfen" | S | no |
| SHELL-27 | Shell | Idea | Polish | i18n/index.ts:52,58; LanguageSelector.tsx:83-87 | Rules gap | Flags stand for countries, add noise and image loads (flag-icons inflates CSS) | Native name + code only; drop flag-icons | S | no |

## 4. Proposals for the rules and the Design System

These are gaps where the code is not wrong by the current rules, but the rules leave the decision open, contradict themselves or the DS, or point in the wrong direction.

1. **Destructive and long operations (DESIGN_RULES §3).** Add a binding pattern: a confirmation that names the object, the consequence and the duration ("Restore *Kitchen*, reboots, about 9 min"); a persisted run state; and success only when observed. Add a DS component `OperationRun` (phases, elapsed time, result, retry) and require `ConfirmDialog` for every call that reboots, restores, resets or deletes. Closes the gap behind REC-01/02, ZONE-06, WIZ-03.
2. **Busy state and focus (§8).** Add the rule: never set native `disabled` on the focused control while it is busy; use `aria-disabled` plus a guard, and keep focus. When an action removes its own trigger, move focus to a named successor (the result, the next row, or the heading). Document this in the DS Button and Dialog READMEs.
3. **Status announcements.** Define one live-region policy: a persistent, empty-at-mount `role="status"` per view for results; `role="alert"` only for new errors, never for static warnings (WIZ-09, ZONE-05); toasts only as a duplicate of in-view status, never as the only channel (SET-16, DEV-09). Toasts with an action must be persistent or pausable (WCAG 2.2.1).
4. **One token vocabulary.** Retire either `--color-*` or `--text-*`/`--surface-*` (FOUND-07) and publish the mapping in `tokens.json`. Add the missing tokens the code invents: a tint scale (`--primary-tint`, `--danger-tint`), a z-index scale, and a motion duration/easing scale.
5. **Focus ring.** State that the focus indicator is `var(--focus-ring)` everywhere and may not be replaced by component accents (PLAY-04 uses `--color-accent` at 2.79:1). Specify a 3:1 minimum against both the component and the page background (WCAG 2.4.11/2.4.13).
6. **Forced colours.** Require a `@media (forced-colors: active)` block for every primitive that carries state in `background` (switch, check, chip, progress, skeleton, selected row). Add it to the DS component checklist (FOUND-05/06, SET-03, RADIO-06).
7. **Motion.** §1 should ban infinite animation outright, with no exception for hover-pausable marquees, which touch users cannot pause (DEV-04, PLAY-01). Truncate with an ellipsis and expose the full text on focus or tap instead.
8. **Primary-action rule vs DS.** DS DlnaServers endorses one primary per server row, and the DS SourceKeys circles are 32 px with 0 px gap. Both contradict §1/§2. Fix the DS, not the code (DLNA-06, PLAY-27).
9. **Links.** Define visible link styling in running text (underline or 3:1 plus a non-colour cue). The global `a { color: inherit; text-decoration: none }` makes links invisible (FOUND-02).
10. **Terminology.** Replace Master/Slave in all 10 locales with "Main speaker / Grouped speaker" and add the term list to §5 (ZONE-11). Add a rule for locale-aware numbers, units and times through `Intl` (I18N-09, I18N-11).

## 5. Architecture proposals

### 5.1 Route-level shell and error boundaries
- **Context:** `App.tsx` gates every route on the device list. One app-wide `ErrorBoundary` replaces header and navigation on any crash (SHELL-01, SHELL-05, SET-36).
- **Proposal:** Split routes into device-bound (`/`, `/multiroom`, `/alarms`) and device-independent ones. Keep the shell (header, nav, connection banner) always mounted. Add one boundary per route plus per section on Settings and Diagnostics. Add a `RouteAnnouncer` that sets `document.title`, focuses the page `h1` and resets `.app-main` scroll on pathname change.
- **Consequences:** Recovery stays reachable when the backend has no devices. A crash in one Settings section no longer hides the others. Needs route tests for zero devices and for a failed load.
- **Alternatives:** Keep the gate and add a link to Settings on the welcome and error cards. That is cheaper, but the nav still disappears and the root cause remains.

### 5.2 Operation state machine for restore, reboot, backup and setup
- **Context:** Wizard and restore state live in component `useState` and remount with the motion key or the step switch. Side effects fire in mount effects (REC-01, WIZ-01, WIZ-02, REC-05).
- **Proposal:** One reducer or store per flow, persisted in `sessionStorage`, holding step, results and a run id. Start mutations only from explicit user events, never on mount. Let the backend accept an idempotency key (run id) for restore and reject a second concurrent run per device.
- **Consequences:** Back and reload keep results. A double POST becomes impossible on both sides. Needs a backend change and an OpenAPI update (needs functional change).
- **Alternatives:** Guard with a ref flag in `RestoreExecution`. That fixes REC-01 only and stays fragile under StrictMode and remounts.

### 5.3 One primitive layer
- **Context:** `wizard-base.css` duplicates `ui-base.css`, and Alarms, Zones, Radio search and the stereo dialog each have their own switch, chip, select and inline editor (FOUND-08, SET-10, ZONE-12).
- **Proposal:** Make `ui-base.css` plus `components/ui/*` the only primitive layer; delete the wizard copies. Introduce `InlineEdit`, `Switch`, `ChipGroup` and `AsyncButton` (busy without native disabled, focus kept) components and migrate their users.
- **Consequences:** Fixes in sections 4.2, 4.5 and 4.6 land once. Visual regressions are likely in the wizard and need screenshot tests.
- **Alternatives:** Use CSS cascade layers (`@layer base, wizard`) to make the override order explicit without deleting code. This removes the import-order risk but keeps the duplication.

### 5.4 Generated API types everywhere
- **Context:** Radio search uses hand-written `RawStationData` and raw `fetch` with its own debounce, abort and paging (RADIO-15). The wizard casts through `as unknown as` (WIZ-15). Only 9 of 17 API modules use `api/generated/schema.ts`.
- **Proposal:** Route all calls through the generated types and TanStack Query. Ban `as unknown as` and `as any` in ESLint. Tighten backend models typed as `list[dict]` (`api_models.py:95`) so the schema carries the real shape.
- **Consequences:** Contract drift such as `backup_path` vs `path` becomes a type error. Requires a backend model change and `npm run generate:api`.
- **Alternatives:** Add runtime validation (zod) at the boundaries only. That catches drift at runtime, not at build time.

### 5.5 Split RadioSearch
- **Context:** `components/RadioSearch.tsx` has 1,601 lines, and `useRadioDialog` returns about 35 fields (RADIO-14).
- **Proposal:** Split into `useStationSearch` (query hook), `StationList`, `StationDetail`, `ManualStationForm` and `PlayDock`, with a small dialog controller.
- **Consequences:** The focus and label fixes in RADIO-01/09/10/11 become reviewable. It is a medium refactor with a regression risk in play and save modes.
- **Alternatives:** Fix in place first and split later. That is cheaper now and costlier later.

### 5.6 Bundle size
- **Context:** 1.35 MB entry chunk; 600 kB CSS, mostly `flag-icons` (SHELL-27).
- **Proposal:** Route-level `lazy()` for wizard, recovery, settings and licences; drop `flag-icons` in favour of native names.
- **Consequences:** Faster first paint on low-end tablets. Needs a check that Suspense fallbacks have accessible loading states.
- **Alternatives:** `manualChunks` only. That splits caching but does not reduce the first load.

## 6. Work packages for the fix phase

Ordered by risk to users. Effort: S < 1 day, M 1–3 days, L > 3 days.

| # | Package | Scope | Closes (main findings) | Effort | Risk | Tests |
|---|---|---|---|---|---|---|
| WP1 | Safe destructive operations | Confirmation for restore, stereo repair and reboot; no side effects on mount; idempotency key in the backend; honest failure and unknown states | REC-01, REC-02, REC-03, REC-06, REC-08, REC-12, ZONE-06, ZONE-07, WIZ-03, WIZ-04, WIZ-05, SET-17 | L | High (backend + frontend, flows that reboot speakers) | Unit tests for the reducer; component tests "Back does not re-POST", "card click opens confirm"; backend test for a concurrent restore; manual run on a real speaker |
| WP2 | Shell and routing | Device-independent routes, route announcer (title, focus, scroll), per-route boundaries, fix `/setup` link | SHELL-01..05, SHELL-09, SET-35, SET-36, DLNA-28, ZONE-15 | M | Medium | Route tests with 0 devices and a failed load; Playwright route-change focus test; axe title check |
| WP3 | Focus and busy primitives | `AsyncButton`, focus-successor rule, Modal return-focus fallback when the opener is disabled | DEV-02, DEV-03, DEV-07, PLAY-07, PLAY-12, SET-01, SET-02, SET-15, DLNA-01, DLNA-05, DLNA-13, REC-13, WIZ-06, ZONE-01, ZONE-04, ZONE-12, ZONE-13, RADIO-01 | M | Medium (touches many screens) | Component tests asserting `document.activeElement` after each async action; keyboard walk in Playwright |
| WP4 | Tokens and foundation CSS | One token vocabulary; remove `touch-action: pan-y`; link style; borders ≥ 3:1; focus ring; forced-colours blocks; delete wizard copies | FOUND-01..09, FOUND-11, FOUND-12, PLAY-04, SET-03, SET-04, RADIO-06, RADIO-07, DEV-05 | M | Medium (visual regressions) | Token contrast unit test over `tokens.json`; screenshot tests in default and forced colours |
| WP5 | Status and live regions | Live-region policy, persistent pausable toasts, in-view result status, keyed Toast | SHELL-06, SHELL-07, DEV-01, DEV-09, SET-07, SET-16, RADIO-02, DLNA-02, PLAY-05, PLAY-06, WIZ-08, WIZ-09, REC-07 | M | Low | Component tests for announcements (text set after mount); manual NVDA/VoiceOver pass |
| WP6 | Wizard state model | Persisted wizard store, results survive Back and reload, fix `backup_path`, reboot lock during backup | WIZ-01, WIZ-02, WIZ-07, WIZ-10, WIZ-13, WIZ-15, WIZ-16, REC-05 | L | High | Reducer unit tests; wizard e2e with mocked SSE; contract test against OpenAPI |
| WP7 | Forms and names | Visible labels, label-in-name, language selector as listbox, per-member volume names | RADIO-09, DLNA-14, DEV-13, SET-14, SHELL-10, SHELL-11, SHELL-12, ZONE-03, PLAY-02, PLAY-08, PLAY-10 | S–M | Low | axe `label`, `label-content-name-mismatch` clean on all routes; Testing Library `getByRole(name)` tests |
| WP8 | Motion | Remove infinite marquees and sheen; reduced-motion coverage for the 5 CSS files without it | DEV-04, PLAY-01, SET-18 | S | Low | Playwright with `reducedMotion: 'reduce'` and default; computed-style assertions |
| WP9 | Content truth | Replace the celebrity supporters placeholder with an empty state; generate the licences list from `package.json`; primary-button hierarchy | SET-19, SET-20, DEV-10, SET-13, DLNA-06, ZONE-08 | S | Low (SET-19 is a reputational risk) | Build test that fails if the placeholder CSV ships; licence list snapshot from the lockfile |
| WP10 | Radio search refactor | Split file, generated types, Retry on errors, saving state, IO paging fix | RADIO-05, RADIO-10, RADIO-11, RADIO-14, RADIO-15, PLAY-16 | L | Medium | Hook tests for paging and abort; component tests for detail open/close focus |
| WP11 | i18n | Translate the 8 restore/DNS keys in 8 locales; replace Master/Slave; Polish plurals; pill overflow; `Intl` formatting | I18N-02, I18N-05, ZONE-11, I18N-01, I18N-09, I18N-11 | S | Low | i18n key-parity test that fails on identical-to-English values in safety-critical keys; plural test for `pl` |
| WP12 | Bundle | Lazy routes, drop `flag-icons` | SHELL-27, build warning | S | Low | Bundle-size budget in CI |

## 7. Open questions

### 7.1 Decisions needed

1. **Restore idempotency (WP1, §5.2):** May the backend reject a second restore for the same device while one runs, and accept a client run id? This changes the OpenAPI contract.
2. **Supporters list (SET-19):** Should self-built images show no supporters at all, or a neutral sample clearly labelled as such?
3. **Zone master (ZONE-02):** Should editing a zone allow changing the master (needs `changeMaster` in the edit flow), or should the master be fixed and the UI stop suggesting otherwise?
4. **Rules vs DS conflicts (§4.8):** Should the DS be changed for DlnaServers primaries and SourceKeys targets, as proposed?
5. **Token vocabulary (§4.4):** Which family survives, `--color-*` or `--text-*`/`--surface-*`?
6. **Real-device and AT verification:** Who runs the NVDA/VoiceOver pass and the real-speaker restore test that this audit could not do?

### 7.2 Findings that need a functional change (49)

- **DLNA-04** (Minor): Hi-res FLAC rows look normal and their enabled button leads to a refusal
- **DLNA-05** (Major): Audio-first check locks every button; indicator far below with wrong wording; none in play mode
- **DLNA-10** (Major): Failed switch save is grey text away from the switch, doesn't say which
- **DLNA-31** (Idea): Folder hits in library search can't be opened
- **RADIO-10** (Major): First-page search error has no Retry; save error opens a second OK-only modal
- **RADIO-11** (Major): Selecting a station in preset mode shows no progress, stays clickable (double save)
- **WIZ-01** (Major): Back unmounts the step and throws away its result: backup offered again, detection overwrites typed URL, hosts must be re-applied, verification restarts the 100 s reboot
- **WIZ-02** (Major): Backup up to 10 min with indeterminate spinner; Back enabled during run; reload loses everything
- **WIZ-03** (Major): After a fixed 100 s timer the reboot is shown as green "done" without checking the speaker; remaining time aria-hidden
- **WIZ-04** (Major): Failed "SSH dauerhaft" and failed completeWizard are only logged; user told success; double navigation
- **WIZ-05** (Major): Summary hard-codes "Vollständiges Backup erstellt" etc.; with skipped backup shows that and "Kein Backup" side by side; tracker marks failed step green
- **WIZ-11** (Major): Permanent root SSH decision made from two bare aria-pressed labels inside a status card; "temporary" turns green as if safe
- **WIZ-13** (Major): Hint says tick all; only the third checkbox gates Next
- **WIZ-15** (Major): `as unknown as` hides a real bug: frontend reads backup_path, backend sends path → completion always shows placeholder "USB:/oct-backup"
- **WIZ-16** (Major): Header reboot available during 10-min backup and step 7's own reboot; result vanishes after 5 s, unannounced; error without word
- **WIZ-25** (Minor): Step 7 hides a 3-phase sub-wizard with a second aria-current tracker
- **WIZ-26** (Minor): "Zurück" on step 1 leaves to presets, not to the choice screen
- **PLAY-05** (Major): "{{name}} spielt" announced when the HTTP request returns while row still says "Startet…"
- **PLAY-06** (Major): After 20 s timeout "starting" silently falls back to idle: no failed/unknown, no retry
- **PLAY-09** (Major): Timer read failures swallowed; pills show "no timer" while one may run
- **PLAY-28** (Minor): "Unavailable but selectable" state not implemented
- **PLAY-34** (Minor): Bare "load failed", only Back
- **PLAY-38** (Minor): Failed preset sync swallowed; rows look empty, user may overwrite device presets
- **SET-08** (Major): Alarm switch doesn't move until PUT+refetch; no pending; failure silent at top
- **SET-16** (Major): Network scan result exists only in a timed toast
- **SET-17** (Major): Failed update check shows "Du bist auf dem neuesten Stand!"; fetch without timeout
- **SET-20** (Major): Licences page lists wrong versions (React 18.2, Router 6.20…), "latest", omits shipped deps
- **SET-29** (Minor): Every probe failure = "Kein Gerät unter {ip}"; error persists while typing
- **REC-01** (Blocker): "Zurück" on verification remounts RestoreExecution, which starts a second full restore + reboot without confirmation while the first reboot may run
- **REC-02** (Blocker): One click/Enter on a neutral card irreversibly removes OCT changes, rewrites presets/hosts/NTP and reboots (8-9 min); no confirmation, speaker and consequence not named
- **REC-03** (Major): After failed/unknown outcome the primary "Gerät ist zurück" leads to "erfolgreich wiederhergestellt … sicher trennen"; override not logged
- **REC-04** (Minor): Server-backup restore: no progress, reports "Wiederhergestellt" before any reboot observed
- **REC-05** (Major): 8-9 min run shows only a spinner; steps only after the end; reload/nav loses it and verification never resumes
- **REC-06** (Major): Reboot observation starts only on step 4; offline before that → false unknown/failed
- **REC-08** (Major): Fragment-built error with two contradicting next steps, no Retry, no word on partial state; transport error reported as failed
- **REC-10** (Major): Raw scan error, fragment, no Retry
- **REC-17** (Minor): Manual one-shot fetch; list never reloads
- **REC-24** (Minor): "Noch keine Lautsprecher bekannt." bare; device load error falls into this branch
- **REC-26** (Minor): All buttons disabled without reason; aria-busy on wrong button; no spinner
- **REC-31** (Minor): Disabled without reason; other sets never offered
- **ZONE-02** (Major): Edit mode offers "set master" but update never calls changeMaster; toast "Zone aktualisiert" while the old master stays — a lie
- **ZONE-06** (Major): "Reparieren" resets both speakers and destroys the pair in one click, styled btn-primary, no confirmation
- **ZONE-25** (Minor): Retry gives no feedback until resolved
- **DEV-07** (Major): Selection stored by index: removing a device silently swaps the card to the next one and focus returns to "Remove device" of a different speaker — a second Enter removes the wrong device
- **DEV-08** (Minor): No way to pick a device by name; many speakers = stepping card by card or guessing unnamed dots below a 1400 px card
- **DEV-11** (Major): Scan has no time estimate, cannot be cancelled, lost on reload
- **DEV-27** (Minor): Success jumps to "/" without summary; manual IP hidden in collapsed details; wizard offered twice under two names
- **DEV-28** (Minor): Dialog auto-closes after 1.5 s (timer uncleared) and nothing follows; regex accepts 999.999.999.999; X/Esc active while Cancel disabled
- **SHELL-01** (Blocker): Settings, Diagnostics, About, Licenses, Emergency recovery and Server backups are unreachable with zero devices or a failed device load (whole app replaced by a card, or redirect to /welcome) — exactly when diagnosis and recovery are needed
