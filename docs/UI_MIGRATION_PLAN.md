# UI migration plan

Working document for #709 and #116. It lists every frontend file, what it contains, how far it uses the standard library (`apps/frontend/src/ui`) and where its target design lives in the catalog preview. It is updated with every step; the catalog (`npm run catalog:preview`) is the visual source of truth.

> Related: [Design tokens](DESIGN_TOKENS.md) · [UI quality checklist](UI_QUALITY_CHECKLIST.md) · [Component catalog](COMPONENT_CATALOG.md)

## Principles

1. **Principle over frequency.** What the app uses most becomes the standard, because users know it, unless it violates the UI quality checklist (WCAG 2.2 AA, calm UI, keyboard, 44 px targets, all sizes, both themes). Every deviation from the most used value is written down with its reason.
2. **Few colours, one meaning each.** One value per role. A state is never shown by colour alone.
3. **One control per job.** A job (confirm, toggle, choose one, show a status, wait) has exactly one standard control with defined states: default, hover, focus, active, disabled, busy, selected, error.
4. **Both themes are designed now.** Dark is the shipped theme, light is defined in `tokens.css` and checked by tests; the theme switch is a later ticket.
5. **All widths.** 320, 390, 768, 1280 px. Breakpoints are standardised to 480 / 600 / 768 / 1024 px (currently 340, 360, 400, 480, 520, 600, 601, 768, 769, 1024 in mixed `max-` and `min-` forms).

## Findings from the inventory

- The library is almost unused by the app: only `Skeleton`, `Icon`, `Modal` and `Badge` are imported. Everything else uses the shared CSS classes on raw elements, and the wizard (the origin of the `btn` and `wz-*` classes) imports nothing from `ui`.
- 5 spinner implementations (`.spinner`, `.spinner-small`, `.wz-spinner`, `.ui-spin`, `ui/Spinner`), 4 status-box patterns (`wz-status`, `ui-state`, `app-state` / `nf-card` / `eb-card`, `ui-field-error`), 6 selection looks (chips, source circles, preset frames, selectable cards, pager dots, pressed toggles), 4 disclosure and 3 diff implementations, 2 marquee and 2 inline-rename implementations.
- Six near-identical page containers (`.dv .mr .st .dg .ab .lic`), duplicated info boxes (`.rp-info` and `.mr-info`), duplicated CSS in `SetupWizard.css` and `wizard-base.css`.
- No colour literals outside `tokens.css` in the CSS files, except the 12 avatar hex values in `utils/stationAvatar.ts`.

### Defects found on the way (not part of the migration, tracked separately)

| # | Finding | Where |
|---|---|---|
| 1 | Dev-mode banner is hard-coded English with an emoji | `SetupWizard.tsx` |
| 2 | `.inline-link-button` uses `--color-accent` as text colour in `SetupWizard.css` (wins or loses by import order) | `SetupWizard.css` |
| 3 | `LanguageSelector` options are individually tabbable `li role=option` | `LanguageSelector.tsx` |
| 4 | Preset focus ring uses `--color-accent`, which the token rules forbid | `PresetRow.css` |
| 5 | Backup step is labelled "REQUIRED" but Next is enabled while not creating | `Step4Backup.tsx` |
| 6 | Wizard completion navigates twice | `Step9Completion.tsx`, `SetupWizard.tsx` |
| 7 | Mixed "du" and "Sie" in German strings; the label "Slave" is shown verbatim | i18n |
| 8 | German default strings inside `t()` calls in the stereo components | `StereoPair*.tsx` |
| 9 | Restore starts automatically without a confirmation | `RestoreExecution.tsx` |
| 10 | Wizard component file numbers (Step2 to Step9) differ from the tracker numbers (1 to 8) | wizard |
| 11 | First two USB checklist items do not gate Next | `Step2USBPreparation.tsx` |
| 12 | `btn-secondary` border is `--color-disabled` (low contrast on dark) | `ui/base.css` |

## Status legend

`done`: designed in the catalog (dark and light) and available in `ui/`. `partial`: some of it uses the library. `open`: target design not yet in the catalog and not migrated.

"Migrated in the app" is a separate, later step for every row. This plan covers design and library first; no screen of the app is changed yet.

## File inventory

| File | Kind | Library use today | Main deviations | Status | Target in catalog |
|---|---|---|---|---|---|
| App.tsx, app-shell.css, index.css, main.tsx | shell | none | own app-state box, 2 retry buttons, global button reset duplicates focus rule, 6 page-container copies | open | c-page, c-statebox, s-shell |
| components/Navigation.tsx/.css | shell nav | Link | icon-over-label nav, no standard nav component | open | c-navigation, s-shell |
| components/LanguageSelector.tsx/.css | menu | none | li role=option each tabbable, no roving focus, popover by hand | open | c-menu-listbox, s-settings |
| components/Toast.tsx/.css, contexts/ToastContext.tsx | toast | none | legacy, not in ui/, no queue, no pause on hover | open | c-toast |
| components/ErrorBoundary.tsx/.css | state | none | own eb-card, near-duplicate of ui-state, details by hand | open | c-statebox, s-error |
| components/LoadingSkeleton.tsx/.css | state | Skeleton | wrapper only | partial | c-skeleton, s-devices |
| components/EmptyState.tsx/.css (welcome) | screen | none | own es-* classes, own step list, details by hand, 48px literal CTA | open | s-welcome, c-steplist, c-disclosure |
| components/DeviceOfflineBanner.tsx/.css | banner | none | own wz-status markup | open | c-alert, s-devices |
| components/BackToAbout.tsx/.css | link | Link | own .pg-back, arrow hidden from AT | open | c-backlink |
| components/ConfirmDialog.tsx, Modal.tsx | dialog | Modal (via re-export) | legacy wrapper, 3 focus strategies | partial | d-confirm, c-dialog-actions |
| components/ManualIPModal.tsx/.css | dialog | Modal | textarea without visible label, own alerts | open | d-manual-ip |
| components/Icon.tsx, wizard/Icon.tsx | icons | ui/Icon | re-exports | done | icons |
| pages/Devices.tsx, DevicesParts.tsx, Devices.css | screen | none | own power toggle, rp-info box copied from MultiRoom, wz-status by hand | open | s-devices (6 states) |
| pages/MultiRoom.tsx/.css | screen | none | mr-dev checkbox cards, mr-info copy, own inputs, 467 lines css | open | s-multiroom, c-selectable-card |
| pages/Settings.tsx/.css | screen | none | raw select/input, 3 own alerts | open | s-settings |
| pages/Diagnostics.tsx/.css | screen | none | own dl rows, own back link, 479/480 breakpoints | open | s-diagnostics, c-description-list |
| pages/About.tsx/.css | screen | Link, Skeleton | own link rows, supporter colours inline | open | s-about, c-link-row |
| pages/Licenses.tsx/.css | screen | none | own table-like list, 24px link targets | open | s-licenses, c-table |
| pages/NotFound.tsx/.css | screen | none | own nf-card, 72/56px literals | open | s-notfound, c-statebox |
| pages/SetupWizard.tsx, SetupWizardStates.tsx, SetupWizard.css | screen | none | duplicate css, accent as text colour, dev banner not i18n | open | s-wizard-choice, s-wizard-nodevices |
| pages/aboutUtils.ts, thankYouPhrases.ts | logic | n/a | no UI | done | - |
| components/DeviceSwiper.tsx/.css/.sticky.css | carousel | none | own pager, dots 6-12px visual, sticky bar | open | c-carousel, s-devices |
| components/DeviceImage.tsx | media | none | tailwind class names, inline display juggling | open | c-avatar |
| components/DeviceNameEditor.tsx/.css | inline edit | none | own inline editor (2 impls), 22px literal | open | c-inline-edit |
| components/DeviceNowPlaying.tsx/.css, NowPlaying.tsx/.css | player | none | own source tile, marquee x2 | open | c-nowplaying, c-truncated-text |
| components/RemoveDevice.tsx, DeviceRemove.css | dialog | none | own dialog body | open | d-remove |
| components/PresetRow.tsx/.css | preset | none | accent as focus colour, own state icons | open | c-preset-tile |
| components/RadioSearch.tsx/.css | search dialog | Modal | own chips, own spinners, own result rows | open | d-radio-search, c-searchfield, c-result-list |
| components/StationDetail.tsx/.css | detail | none | own spinner 40px, own tags | open | d-radio-search, c-keyvalue |
| components/SourceSwitch.tsx/.css | segmented | none | circles with 2px ring, disabled by opacity | open | c-segmented |
| components/VolumeSlider.tsx/.css | slider | none | div slider vs native range in ui/Slider | open | c-volume |
| components/TransportKeys.tsx | media keys | none | round keys, focus offset 3 | open | c-transport |
| components/SetupBadge.tsx/.css, StatusBadge.tsx | badge | Badge (StatusBadge only) | SetupBadge own pill, shape-only state | partial | c-badge, c-status-indicator |
| components/StereoPairCard.tsx/.css | card | none | hand-written badges x7, own spinner | open | c-device-card, d-stereo |
| components/StereoPairCreateDialog.tsx/.css | wizard dialog | Modal | German defaults in t(), manual focus, 3 steps | open | d-stereo, c-stepper |
| components/StereoPairSection.tsx/.css | section | Link | own empty states, wz-spinner | open | s-multiroom, c-statebox |
| components/DeviceCard.css | css | none | transport + zone styles shared by two screens | open | c-device-card |
| components/wizard/WizardStep.tsx | frame | none | notice defaults to alert, action bar by hand | open | c-stepframe |
| components/wizard/ProgressTracker.tsx | stepper | none | circles as role=img, compact text | open | c-stepper |
| components/wizard/DeviceInfoHeader.tsx | header | Link | own reboot button, status pill | open | c-wizard-header |
| components/wizard/WizardChoice.tsx, RestoreChoice.tsx | choice | none | action cards with block content in button | open | c-choice-card, s-wizard-choice, s-r1 |
| components/wizard/CopyableCommand.tsx | code | none | own copy button, 3 variants | open | c-copyable-code |
| components/wizard/Step2USBPreparation.tsx/.css | step | none | raw checkboxes, only the 3rd gates, own numbered list | open | s-w1, c-checklist, c-numbered-steps |
| components/wizard/Step3PowerCycle.tsx/.css | step | none | silent 30s timer, button+aria-expanded details, own cards | open | s-w2, c-countdown, c-choice-card |
| components/wizard/Step4Backup.tsx/.css | step | none | indeterminate only, REQUIRED banner but Next enabled | open | s-w3, c-alert, c-progress |
| components/wizard/Step5ConfigModification.tsx/.css | step | none | 3 error idioms, diff, before/after | open | s-w4, c-diffview, c-before-after |
| components/wizard/Step6HostsModification.tsx/.css | step | none | domain checklist with :has() | open | s-w5, c-checklist, c-diffview |
| components/wizard/Step7NtpPatch.tsx/.css | step | none | skip semantics | open | s-w6 |
| components/wizard/Step8Verification.tsx/.css | step | none | 3 phases, custom 52px button, 100s reboot | open | s-w7, c-statuslist, c-countdown |
| components/wizard/Step9Completion.tsx/.css | step | none | navigate twice, own summary | open | s-w8, c-result |
| components/wizard/BackupScan.tsx | step | none | own scan states | open | s-r2 |
| components/wizard/RestoreExecution.tsx | step | none | auto-starts without confirmation, own step rows | open | s-r3, c-statuslist |
| components/wizard/RestoreVerification.tsx | step | none | role=timer countdown | open | s-r4, c-countdown |
| components/wizard/RestoreCompletion.tsx, RestoreSteps.css | step | none | own summary sections | open | s-r5, c-result |
| components/wizard/wizard-base.css | css | origin of btn/wz-* | 1012 lines, 28 duplicate rules already removed | partial | all wizard screens |
| ui/* (Button ... VisuallyHidden, tokens, base, ui, modal) | library | is the library | dark and light tokens, 28 components, tests | done | components catalog |
| catalog/*, tools/catalog-preview/* | reference | uses ui | in-app reference and standalone preview | done | - |

Files without UI (no design work): `hooks/*, api/*, utils/*, contexts/DeviceEventContext.tsx, config/*, i18n/*, __mocks__/*, *.d.ts`; tests are updated together with the screen they test.

## New standard components (gaps)

Design first in the catalog (dark and light, all states), then implementation in `ui/` with tests, then migration.

| Id | Component | Replaces | Key behaviour | Status |
|---|---|---|---|---|
| c-page | Page, PageHeader | six page containers, back link | one container, h1, optional back link and actions | open |
| c-statebox | StateBox variants loading, empty, error | `app-state`, `nf-card`, `eb-card`, wizard empty states | icon tile, title, text, actions | open |
| c-toast | Toast region | `Toast.tsx` | queue, aria-live, action, pause on hover and focus, Esc, same variants as Alert | open |
| c-menu-listbox | Menu, Listbox popover | `LanguageSelector` | roving focus, Home/End, type-ahead, Esc returns focus | open |
| c-searchfield | SearchField | RadioSearch input | type=search, clear, busy, debounce, result count live region | open |
| c-result-list | ResultList rows | RadioSearch rows | avatar, two lines, chevron, arrow keys, load more | open |
| c-segmented | SegmentedControl | SourceSwitch, search chips as single select | radiogroup, roving tabindex, busy and failed per option | open |
| c-icon-toggle | IconToggle | power, mute | aria-pressed, busy, on/off by icon and text, not colour | open |
| c-transport | TransportBar | TransportKeys | prev, play/pause, next, buffering, disabled | open |
| c-volume | VolumeControl | VolumeSlider | mute toggle, native range, aria-valuetext, no swipe conflict | open |
| c-device-card | DeviceCard | StereoPairCard, MultiRoom cards, Devices header | online, standby, offline, zone master and slave, pair, selected | open |
| c-preset-tile | PresetTile | PresetRow | idle, playing, paused, starting, failed, empty, busy | open |
| c-avatar | Avatar, MediaArt | five fallbacks | image, initials from tokens, icon tile, sizes | open |
| c-carousel | Carousel, Pager | DeviceSwiper | prev/next, dots, swipe alternative, live region, sticky mini bar | open |
| c-inline-edit | InlineEdit | DeviceNameEditor, zone rename | Enter save, Esc cancel, saving, inline error | open |
| c-truncated-text | TruncatedText | two marquees | ellipsis, pause control, reduced motion | open |
| c-selectable-card | SelectableCard, ChoiceCard | `mr-dev`, wizard choice cards | native checkbox or radio, blocked with reason | open |
| c-checklist | Checklist | USB, hosts, verification rows | gating or not, locked items with reason, result rows | open |
| c-stepper | Stepper | ProgressTracker, verify phases, stereo steps | `ol`, aria-current, compact text under 601 px | open |
| c-copyable-code | CopyableCode | CopyableCommand and four copies | scroll, copy with feedback, failure state | open |
| c-countdown | Countdown, WaitTimer | 30 s, 100 s, 120 s timers | timestamp based, polite announcements, timeout state | open |
| c-statuslist | StatusList | restore steps, finalize rows | pending, running, done, skipped, failed | open |
| c-numbered-steps | NumberedSteps | five numbered lists | one size, one colour | open |
| c-diffview | DiffView | three diff classes | text markers, not colour only, scroll | open |
| c-before-after | BeforeAfter | `config-change-preview` | labelled from and to, stacked on phone | open |
| c-keyvalue, c-description-list | KeyValueList | Diagnostics, StationDetail, config details | `dl` rows | open |
| c-link-row, c-externallink, c-backlink | LinkRow, ExternalLink, BackLink | About rows, back links | new-tab hint, name without icon | open |
| c-stepframe | StepFrame | `WizardStep` | badge, focus title, notice, action bar with disabled reason | open |
| c-dialog-actions | DialogActions, Sheet on phone | `dlg-actions`, rs-head | footer slot | open |
| c-spinner-unify | one Spinner sm, md, lg | 5 spinners | respects reduced motion | open |
| c-button-loading | Button `loading` | per-page patches | width reserved, aria-busy | open |
| c-navigation | Navigation, AppHeader | `Navigation.tsx` | icon over label, current page | open |
| c-result | ResultCard | `wz-result`, completion summaries | icon, title, text | open |

## Screens to design in the catalog

Each screen shows its states with a switch (default, loading, empty, error, offline where they exist) and works in dark and light at 320, 390, 768 and 1280 px.

| Id | Screen | Source files | States |
|---|---|---|---|
| s-shell | App shell, header, navigation | App.tsx, Navigation | online, server error |
| s-welcome | Welcome (no devices) | EmptyState | default, scanning, found, help open |
| s-devices | Devices | Devices.tsx and device components | playing, paused, standby, offline, empty presets, AUX, Bluetooth, loading, error |
| s-multiroom | Multi-room | MultiRoom, StereoPair* | none selected, selected, zone active, blocked, empty |
| s-settings | Settings | Settings | default, saving, error, discovery |
| s-diagnostics | Diagnostics | Diagnostics | loading, loaded, error |
| s-about | About | About | default, supporters |
| s-licenses | Licenses | Licenses | default, narrow |
| s-notfound | 404 | NotFound | default |
| s-error | Error boundary | ErrorBoundary | default, details open |
| s-wizard-choice | Setup or restore | WizardChoice | default |
| s-wizard-nodevices | No devices for wizard | SetupWizardStates | loading, empty |
| s-w1 to s-w8 | Setup steps USB, Restart, Backup, Connection, DNS, NTP, Verification, Done | Step2 to Step9 | idle, running, error, success, plus step specific |
| s-r1 to s-r5 | Restore choice, scan, execute, verify, done | RestoreChoice to RestoreCompletion | idle, running, error, success |
| d-confirm | Confirm dialog | ConfirmDialog | default, danger |
| d-manual-ip | Add device by IP | ManualIPModal | default, error |
| d-remove | Remove device | RemoveDevice | reachable, offline |
| d-stereo | Create stereo pair (3 steps), pair card | StereoPair* | pick, sides, running, failed, done |
| d-radio-search | Radio search and station detail | RadioSearch, StationDetail | idle, searching, results, empty, error, detail |
| c-toast-demo | Toasts | Toast | info, success, warning, error, with action |

## Progress log

| Date | Step | Result |
|---|---|---|
| 2026-12 | Inventory of all frontend files | this document |
| 2026-12 | Light theme tokens and contrast tests for both themes | done, `tokens.css`, `tokenContrast.test.ts` |
| 2026-12 | Catalog: theme switch | done |
| next | New standard components: design in catalog | open |
| next | Screens in catalog | open |
