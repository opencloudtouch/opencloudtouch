# UI audit, December 2026

Check of the complete web interface of OpenCloudTouch, normal and error states, and the plan for the rework.
All fixes land on the branch `fix/ui-audit`.

## Scope

- **Code:** `apps/frontend/src` at f8a1f1c (version 3.0.0): all pages, dialogs, both wizards, welcome, loading and error screens. The backend was read only where the interface depends on it.
- **States:** loading, empty, ready, partial, error, offline, disabled, running, success, unknown result.
- **Topics:** accessibility (WCAG 2.2 A and AA), operation by keyboard, touch and assistive technology, design rules, usability, texts in ten languages.
- **Basis:** [DESIGN_RULES.md](../design/DESIGN_RULES.md), [UI_QUALITY_CHECKLIST.md](../UI_QUALITY_CHECKLIST.md) and the recorded behaviour in [REDESIGN_RETEST_GUIDE.md](REDESIGN_RETEST_GUIDE.md) (T numbers).
- **Not covered:** real speakers, real phones, Safari, and a pass with a screen reader. Contrast values are calculated. The two findings in [RELEASE_3.0.0_FINDINGS.md](RELEASE_3.0.0_FINDINGS.md) are tracked there.

## Method

1. Four independent reviews of the code: accessibility (51), operation (42), design rules (101), usability (85), together 279 raw findings.
2. Duplicates merged into one finding each; a raw finding with two separate problems can appear in two entries.
3. A second reader checked every critical and serious finding and every reported malfunction against the code, corrected severities and rejected what did not hold. The other findings were checked as well or sampled.
4. Each finding got one disposition:

| Disposition      | Meaning                                                                           |
| ---------------- | --------------------------------------------------------------------------------- |
| `FIX`            | The rules or plain correctness determine the solution                             |
| `DESIGN-REQUEST` | Look, layout or function is open or was recorded differently; needs a draft first |
| `ARCHITECTURE`   | Changes a protected mechanism; needs a decision first                             |
| `BACKEND`        | Needs changes in `apps/backend`; only listed here                                 |
| `REJECTED`       | Not confirmed or not proven                                                       |

**Severity:** critical (data loss or main task impossible), serious (wrong result, dead end or barrier for a user group), moderate (hindrance with a way around), minor (polish, consistency).

## Summary

| Severity | FIX | DESIGN-REQUEST | ARCHITECTURE | BACKEND | REJECTED | Total |
| -------- | --- | -------------- | ------------ | ------- | -------- | ----- |
| critical | 1   | 0              | 0            | 0       | 0        | 1     |
| serious  | 34  | 0              | 5            | 0       | 0        | 39    |
| moderate | 92  | 12             | 4            | 2       | 0        | 110   |
| minor    | 45  | 8              | 2            | 0       | 2        | 57    |
| Total    | 172 | 20             | 11           | 2       | 2        | 207   |

The fixes are divided into packages with separate files. W0 comes first, the others can run side by side:

| Package | Area                                                               | Findings | Led |
| ------- | ------------------------------------------------------------------ | -------- | --- |
| W0      | Shared foundations                                                 | 54       | 47  |
| W1      | Devices, presets, recents, now playing, timers, speaker settings   | 50       | 27  |
| W2      | Play dialog, radio search, station detail, DLNA                    | 36       | 17  |
| W3      | Setup and restore wizard                                           | 54       | 39  |
| W4      | Multi-room, stereo pairs, alarms                                   | 47       | 22  |
| W5      | Settings, diagnostics, recovery, backups, about, licences, welcome | 46       | 20  |

A finding that touches several packages counts in each of them; "Led" counts it once.

## How this document is kept

**Status:** `Open` → `In progress` → `Fixed` (committed, automated tests green) → `Verified` (checked by hand on a device). `Decided` for design requests and architecture decisions, `Rejected` with a reason.

- IDs are consecutive and never reused. The next free ID is UA-208.
- A status change comes in the same commit as the fix; the commit body names the ID.

## Findings

| ID                                                                                                  | Finding                                                                                                          | Severity | Disposition    | Package                | Status   |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------- | -------------- | ---------------------- | -------- |
| UA-001                                                                                              | Clean restore deletes all presets on the speaker without naming it or asking                                     | critical | FIX            | W3                     | Open     |
| UA-002                                                                                              | One failed refresh of the speaker list replaces the whole app with an error page                                 | serious  | FIX            | W0                     | Open     |
| UA-003                                                                                              | Without a known speaker the emergency guide, diagnostics, settings and logs cannot be opened                     | serious  | FIX            | W0, W5                 | Open     |
| UA-004                                                                                              | A new toast inherits the running timer of the previous one or never appears                                      | serious  | FIX            | W0                     | Open     |
| UA-005                                                                                              | A route change sets no page title and moves neither focus nor scroll position                                    | serious  | FIX            | W0, W3                 | Open     |
| UA-006                                                                                              | touch-action: pan-y on body and on the card switches off pinch zoom                                              | serious  | FIX            | W0, W1                 | Open     |
| UA-007                                                                                              | All volume sliders and mute buttons of a zone have the same name                                                 | serious  | FIX            | W0, W4                 | Open     |
| UA-008                                                                                              | The volume slider reacts to the first touch, blocks scrolling and commits a cancelled gesture                    | serious  | FIX            | W0                     | Open     |
| UA-009                                                                                              | A control that disables itself while its action runs loses the keyboard focus                                    | serious  | FIX            | W0, W1, W2, W3, W4, W5 | Open     |
| UA-010                                                                                              | State is lost in forced-colours mode: checkboxes, alarm switches, weekdays, wizard progress and choices          | serious  | FIX            | W0, W2, W3, W4         | Open     |
| UA-011                                                                                              | The focus ring of preset rows, USB and hosts checkboxes is too dark                                              | serious  | FIX            | W0                     | Open     |
| UA-012                                                                                              | Closing a dialog cannot return the focus when its opener is disabled or was body                                 | serious  | FIX            | W0                     | Open     |
| UA-013                                                                                              | A failed preset deletion is reported as "deleted"                                                                | serious  | FIX            | W1                     | Open     |
| UA-014                                                                                              | Presets that could not be loaded look like six empty slots, without Retry                                        | serious  | FIX            | W1                     | Open     |
| UA-015                                                                                              | Preset and recent rows hide state and details from screen readers                                                | serious  | FIX            | W1                     | Open     |
| UA-016                                                                                              | Endlessly scrolling names cannot be paused                                                                       | serious  | FIX            | W0, W1, W5             | Open     |
| UA-017                                                                                              | An invalid station homepage crashes the whole app                                                                | serious  | FIX            | W2                     | Open     |
| UA-018                                                                                              | Save in the station detail does nothing visible in play mode                                                     | serious  | FIX            | W2                     | Open     |
| UA-019                                                                                              | Focus is lost when views and steps inside dialogs and flows replace each other                                   | serious  | FIX            | W1, W2, W3             | Open     |
| UA-020                                                                                              | The sticky filter in the media browser hides focused rows                                                        | serious  | FIX            | W2                     | Open     |
| UA-021                                                                                              | A second click on Next or Back during the step change skips a wizard step                                        | serious  | FIX            | W3                     | Open     |
| UA-022                                                                                              | The wizard hides that enabling permanent SSH failed, and the summary claims it worked                            | serious  | FIX            | W3                     | Open     |
| UA-023                                                                                              | The restore summary claims success after a failed or unconfirmed check                                           | serious  | FIX            | W3                     | Open     |
| UA-024                                                                                              | "Reboot device" stays active in the wizard header while a backup or a write runs                                 | serious  | FIX            | W3                     | Open     |
| UA-025                                                                                              | A lost connection during a restore is reported as "Restore failed", although it still runs                       | serious  | FIX            | W3                     | Open     |
| UA-026                                                                                              | The setup wizard and the media server list show raw backend text, German or English, in every language           | serious  | FIX            | W2, W3                 | Open     |
| UA-027                                                                                              | Failed summary checks read the same as passed ones                                                               | serious  | FIX            | W3                     | Open     |
| UA-028                                                                                              | Wizard steps do not announce that an operation succeeded                                                         | serious  | FIX            | W3                     | Open     |
| UA-029                                                                                              | Choosing another zone master while editing sends nothing but reports "Zone updated"                              | serious  | FIX            | W4                     | Open     |
| UA-030                                                                                              | "Start setup" for stereo speakers leads to the 404 page                                                          | serious  | FIX            | W4                     | Open     |
| UA-031                                                                                              | Stereo pair creation says "Nothing was changed" when the result is unknown                                       | serious  | FIX            | W4                     | Open     |
| UA-032                                                                                              | Repairing a stereo pair resets both speakers without asking                                                      | serious  | FIX            | W4                     | Open     |
| UA-033                                                                                              | An alarm can be saved on an empty preset without a warning                                                       | serious  | FIX            | W4                     | Open     |
| UA-034                                                                                              | The sticky selection bar hides the focused speaker card                                                          | serious  | FIX            | W4                     | Open     |
| UA-035                                                                                              | The error of "Repair" appears behind the open stereo dialog                                                      | serious  | FIX            | W4                     | Open     |
| [UA-036](#ua-036-toasts-with-retry-disappear-after-five-seconds)                                    | Toasts with "Retry" disappear after five seconds                                                                 | serious  | ARCHITECTURE   | –                      | Open     |
| [UA-037](#ua-037-a-page-reload-loses-the-whole-setup-wizard)                                        | A page reload loses the whole setup wizard                                                                       | serious  | ARCHITECTURE   | –                      | Open     |
| [UA-038](#ua-038-leaving-the-wizard-during-a-long-operation-gives-no-warning)                       | Leaving the wizard during a long operation gives no warning                                                      | serious  | ARCHITECTURE   | –                      | Open     |
| [UA-039](#ua-039-the-restore-is-one-request-of-eight-to-nine-minutes)                               | The restore is one request of eight to nine minutes                                                              | serious  | ARCHITECTURE   | –                      | Open     |
| [UA-040](#ua-040-a-speaker-marked-offline-after-one-failed-request-can-stay-offline)                | A speaker marked offline after one failed request can stay offline                                               | serious  | ARCHITECTURE   | –                      | Open     |
| UA-041                                                                                              | The volume slider has no exact keyboard control and contradicts itself when muted                                | moderate | FIX            | W0                     | Open     |
| UA-042                                                                                              | Outlines of wizard fields and secondary buttons are below 3:1                                                    | moderate | FIX            | W0                     | Open     |
| UA-043                                                                                              | The old SetupWizard.css overrides the new wizard styles and doubles the side margin on phones                    | moderate | FIX            | W0                     | Open     |
| UA-044                                                                                              | Red error text uses --color-danger on tinted surfaces                                                            | moderate | FIX            | W0                     | Open     |
| UA-045                                                                                              | Status messages are inserted together with their live region, and the return of the connection is silent         | moderate | FIX            | W0, W1, W2, W4, W5     | Open     |
| UA-046                                                                                              | Renaming loses the focus, Space can erase the name, and the editor exists three times                            | moderate | FIX            | W0, W1, W4             | Open     |
| UA-047                                                                                              | Language button hides the current language; the list has ten tab stops and stays open                            | moderate | FIX            | W0                     | Open     |
| UA-048                                                                                              | Confirmed actions show no progress and can be sent twice; "Remove anyway" appears silently                       | moderate | FIX            | W0, W1, W2, W3         | Open     |
| UA-049                                                                                              | Links on the diagnostics, recovery and restore pages look like plain text                                        | moderate | FIX            | W0, W2, W3, W5         | Open     |
| UA-050                                                                                              | Esc in a nested confirmation may also close the dialog behind it                                                 | moderate | FIX            | W0                     | Open     |
| UA-051                                                                                              | Loading and app error screens lack the connection notice                                                         | moderate | FIX            | W0                     | Open     |
| UA-052                                                                                              | Running text goes across the full 1200 px                                                                        | moderate | FIX            | W0, W1, W4, W5         | Open     |
| UA-053                                                                                              | ui-base.css and wizard-base.css define the same primitives twice                                                 | moderate | FIX            | W0                     | Open     |
| UA-054                                                                                              | Two switch implementations and three setting rows                                                                | moderate | FIX            | W0, W1, W4, W5         | Open     |
| UA-055                                                                                              | After a restore the speaker shows "Status unknown" for good                                                      | moderate | FIX            | W0, W1, W5             | Open     |
| UA-056                                                                                              | Polish shows English text for every count except 1                                                               | moderate | FIX            | W0                     | Open     |
| UA-057                                                                                              | Six wizard and restore strings are English in eight locales                                                      | moderate | FIX            | W0                     | Open     |
| UA-058                                                                                              | On iPhone and iPad a lost connection reads "An unexpected error occurred"                                        | moderate | FIX            | W0                     | Open     |
| UA-059                                                                                              | Playback and stereo errors drop the known cause or show a raw code                                               | moderate | FIX            | W0, W1, W4             | Open     |
| UA-060                                                                                              | Exclamation marks and capitals for emphasis in 13 texts, all languages                                           | moderate | FIX            | W0                     | Open     |
| UA-061                                                                                              | The standby texts are hidden from assistive technology together with the locked controls                         | moderate | FIX            | W1                     | Open     |
| UA-062                                                                                              | Dimmed text of standby and switched-off alarms falls below 4.5:1                                                 | moderate | FIX            | W1, W4                 | Open     |
| UA-063                                                                                              | A preset is announced as playing when it was only requested                                                      | moderate | FIX            | W1                     | Open     |
| UA-064                                                                                              | Changing the speaker is not announced and the arrow loses the focus at the ends                                  | moderate | FIX            | W1                     | Open     |
| UA-065                                                                                              | A running timer button is named only by the time and changes every second                                        | moderate | FIX            | W1                     | Open     |
| UA-066                                                                                              | Buttons that remove themselves drop the focus                                                                    | moderate | FIX            | W0, W1, W2, W3, W4, W5 | Open     |
| UA-067                                                                                              | After starting or stopping a timer the returned focus is lost again                                              | moderate | FIX            | W1                     | Open     |
| UA-068                                                                                              | Value lists write on every change and lock themselves                                                            | moderate | FIX            | W1, W5                 | Open     |
| UA-069                                                                                              | Loading presets from the speaker overwrites stored presets without asking                                        | moderate | FIX            | W1                     | Open     |
| UA-070                                                                                              | The delete-preset dialog names neither the station nor the consequence                                           | moderate | FIX            | W1                     | Open     |
| UA-071                                                                                              | Timers that could not be read look like "no timer"                                                               | moderate | FIX            | W1                     | Open     |
| UA-072                                                                                              | Restart: no second check after the timeout, and four different durations                                         | moderate | FIX            | W0, W1, W3, W5         | Open     |
| UA-073                                                                                              | Disabled controls without a reason                                                                               | moderate | FIX            | W1, W2                 | Open     |
| UA-074                                                                                              | Icon-only buttons without a tooltip                                                                              | moderate | FIX            | W0, W1, W2, W4, W5     | Open     |
| UA-075                                                                                              | A preset that never starts just stops saying "Starting"                                                          | moderate | FIX            | W1                     | Open     |
| UA-076                                                                                              | Several failed loads offer no Retry or use gateway language                                                      | moderate | FIX            | W1, W2, W3, W5         | Open     |
| UA-077                                                                                              | Fields in the station, stream and manual IP dialogs have only a placeholder as visible label                     | moderate | FIX            | W2, W5                 | Open     |
| UA-078                                                                                              | Radio search shows "No stations found" while the search is still running                                         | moderate | FIX            | W2                     | Open     |
| UA-079                                                                                              | Station search does not report the number of results and has no list                                             | moderate | FIX            | W2                     | Open     |
| UA-080                                                                                              | The slot picker can save twice and starts on an occupied slot                                                    | moderate | FIX            | W2                     | Open     |
| UA-081                                                                                              | Station save errors open a dialog on the dialog or appear after it has closed                                    | moderate | FIX            | W1, W2                 | Open     |
| UA-082                                                                                              | One typed letter shows "No stations found"                                                                       | moderate | FIX            | W2                     | Open     |
| UA-083                                                                                              | "Speaker is not set up" in the DLNA tab has no way to the setup                                                  | moderate | FIX            | W2                     | Open     |
| UA-084                                                                                              | The library search starts in the wrong scope without a hint                                                      | moderate | FIX            | W2                     | Open     |
| UA-085                                                                                              | Ticking one optional domain redirects all three                                                                  | moderate | FIX            | W3                     | Open     |
| UA-086                                                                                              | The reboot button in the wizard header fails with a bare X for five seconds                                      | moderate | FIX            | W3                     | Open     |
| UA-087                                                                                              | The last setup step ignores that saving the result failed                                                        | moderate | FIX            | W3                     | Open     |
| UA-088                                                                                              | Copying a command gives no spoken result and drops the focus on http                                             | moderate | FIX            | W3                     | Open     |
| UA-089                                                                                              | Wizard fields do not reference their hints and errors                                                            | moderate | FIX            | W3                     | Open     |
| UA-090                                                                                              | Constant wizard warnings are assertive alerts on every step                                                      | moderate | FIX            | W3                     | Open     |
| UA-091                                                                                              | Wizard steps open scrolled down with the focus outside the view                                                  | moderate | FIX            | W3                     | Open     |
| UA-092                                                                                              | One operation shows two or three progress indicators                                                             | moderate | FIX            | W1, W2, W3, W4, W5     | Open     |
| UA-093                                                                                              | Running actions without a visible spinner in their button                                                        | moderate | FIX            | W1, W3, W4, W5         | Open     |
| UA-094                                                                                              | Wizard steps have two primary buttons, the action and Next                                                       | moderate | FIX            | W3                     | Open     |
| UA-095                                                                                              | Wizard step change takes 600 ms, About and name animations are decorative                                        | moderate | FIX            | W1, W3, W4, W5         | Open     |
| UA-096                                                                                              | Cards inside cards                                                                                               | moderate | FIX            | W3, W5                 | Open     |
| UA-097                                                                                              | USB step: Next needs one check, the hint says all                                                                | moderate | FIX            | W3                     | Open     |
| UA-098                                                                                              | The backup is called required, but Next works without it and without a warning                                   | moderate | FIX            | W3                     | Open     |
| UA-099                                                                                              | The setup strategy is guessed silently when detection fails                                                      | moderate | FIX            | W3                     | Open     |
| UA-100                                                                                              | The SSH decision names no consequence                                                                            | moderate | FIX            | W3                     | Open     |
| UA-101                                                                                              | The file instructions skip the two usual Windows traps                                                           | moderate | FIX            | W3                     | Open     |
| UA-102                                                                                              | The USB step shows Linux or macOS on a phone and Windows for an unknown system                                   | moderate | FIX            | W3                     | Open     |
| UA-103                                                                                              | Setup step 4 accepts Next with an address that was typed but not applied                                         | moderate | FIX            | W3                     | Open     |
| UA-104                                                                                              | The wizard silently uses another speaker when the linked one is unknown                                          | moderate | FIX            | W3                     | Open     |
| UA-105                                                                                              | Backup scan and failed restore leave the user without Retry or reason                                            | moderate | FIX            | W3                     | Open     |
| UA-106                                                                                              | Alarms and server backups show the English error text of the server                                              | moderate | FIX            | W4, W5                 | Open     |
| UA-107                                                                                              | An alarm opened by its address loads forever when the list cannot be loaded                                      | moderate | FIX            | W4                     | Open     |
| UA-108                                                                                              | Alarm list: equal switches, no headings, all seven days are read                                                 | moderate | FIX            | W4                     | Open     |
| UA-109                                                                                              | Stereo dialog: the focus skips the content of the next step                                                      | moderate | FIX            | W4                     | Open     |
| UA-110                                                                                              | "Edit" on a zone changes a section further down without a sign                                                   | moderate | FIX            | W4                     | Open     |
| UA-111                                                                                              | Stereo creation lists waiting steps with dashed empty circles                                                    | moderate | FIX            | W4                     | Open     |
| UA-112                                                                                              | Selected state is drawn in different ways, some by tint only                                                     | moderate | FIX            | W0, W1, W2, W3, W4     | Open     |
| UA-113                                                                                              | "2 SoundTouch 10 can be paired" stands next to a locked button                                                   | moderate | FIX            | W4                     | Open     |
| UA-114                                                                                              | Zone changes fail without a cause, and offline speakers look normal                                              | moderate | FIX            | W4                     | Open     |
| UA-115                                                                                              | The hidden half of a stereo pair is offered as its own alarm speaker                                             | moderate | FIX            | W4                     | Open     |
| UA-116                                                                                              | A failed update check says "You are up to date", a failed health request spins forever                           | moderate | FIX            | W5                     | Open     |
| UA-117                                                                                              | Several primary buttons in one view                                                                              | moderate | FIX            | W1, W2, W4, W5         | Open     |
| UA-118                                                                                              | "Set up device manually" on the welcome page leads to a dead end                                                 | moderate | FIX            | W5                     | Open     |
| UA-119                                                                                              | Repeated buttons do not name their object                                                                        | moderate | FIX            | W4, W5                 | Open     |
| UA-120                                                                                              | The visible text is missing in the accessible name of several controls                                           | moderate | FIX            | W2, W5                 | Open     |
| UA-121                                                                                              | Manual IP dialog interrupts on every key, accepts impossible addresses and closes without saying what to do next | moderate | FIX            | W5                     | Open     |
| UA-122                                                                                              | The manual IP dialog can erase the stored list when loading it failed                                            | moderate | FIX            | W5                     | Open     |
| UA-123                                                                                              | Media server settings: every switch change jumps back to the linked row                                          | moderate | FIX            | W5                     | Open     |
| UA-124                                                                                              | One failed request hides the settings page; the log level shows "Info" while unknown                             | moderate | FIX            | W5                     | Open     |
| UA-125                                                                                              | Results next to the control are shown as short toasts far away                                                   | moderate | FIX            | W4, W5                 | Open     |
| UA-126                                                                                              | Empty states without icon or without a way out                                                                   | moderate | FIX            | W0, W2, W4, W5         | Open     |
| UA-127                                                                                              | The welcome page has no primary button                                                                           | moderate | FIX            | W5                     | Open     |
| UA-128                                                                                              | The log level select always opens the native list                                                                | moderate | FIX            | W5                     | Open     |
| UA-129                                                                                              | Welcome texts name a button that does not exist                                                                  | moderate | FIX            | W5                     | Open     |
| UA-130                                                                                              | Adding a speaker by IP blames the address for every failure                                                      | moderate | FIX            | W5                     | Open     |
| UA-131                                                                                              | Diagnostics calls reachable speakers "not seen for a while" or "Offline"                                         | moderate | FIX            | W5                     | Open     |
| UA-132                                                                                              | Global settings do not follow the setting row                                                                    | moderate | FIX            | W5                     | Open     |
| [UA-133](#ua-133-recorded-designs-that-contradict-the-design-rules)                                 | Recorded designs that contradict the design rules                                                                | moderate | DESIGN-REQUEST | –                      | Open     |
| [UA-134](#ua-134-visible-step-count-in-the-setup-and-restore-wizard)                                | Visible step count in the setup and restore wizard                                                               | moderate | DESIGN-REQUEST | –                      | Open     |
| [UA-135](#ua-135-one-set-of-breakpoints-and-page-widths)                                            | One set of breakpoints and page widths                                                                           | moderate | DESIGN-REQUEST | –                      | Open     |
| [UA-136](#ua-136-control-type-for-three-to-six-options)                                             | Control type for three to six options                                                                            | moderate | DESIGN-REQUEST | –                      | Open     |
| [UA-137](#ua-137-rows-and-pages-that-show-technical-data-first)                                     | Rows and pages that show technical data first                                                                    | moderate | DESIGN-REQUEST | –                      | Open     |
| [UA-138](#ua-138-instructions-in-boxes-below-the-controls)                                          | Instructions in boxes below the controls                                                                         | moderate | DESIGN-REQUEST | –                      | Open     |
| [UA-139](#ua-139-setup-path-in-the-words-of-the-user-one-decision-per-step)                         | Setup path in the words of the user, one decision per step                                                       | moderate | DESIGN-REQUEST | –                      | Open     |
| [UA-140](#ua-140-glossary-form-of-address-and-names-of-the-zone-roles)                              | Glossary, form of address and names of the zone roles                                                            | moderate | DESIGN-REQUEST | –                      | Open     |
| [UA-141](#ua-141-seeing-and-removing-stored-manual-ip-addresses)                                    | Seeing and removing stored manual IP addresses                                                                   | moderate | DESIGN-REQUEST | –                      | Open     |
| [UA-142](#ua-142-from-the-problem-to-the-bug-report-in-one-path)                                    | From the problem to the bug report in one path                                                                   | moderate | DESIGN-REQUEST | –                      | Open     |
| [UA-143](#ua-143-server-backups-in-the-restore-flow)                                                | Server backups in the restore flow                                                                               | moderate | DESIGN-REQUEST | –                      | Open     |
| [UA-144](#ua-144-unsaved-alarm-changes-are-discarded-without-a-question)                            | Unsaved alarm changes are discarded without a question                                                           | moderate | DESIGN-REQUEST | –                      | Open     |
| [UA-145](#ua-145-the-automatic-ssh-check-runs-once-after-30-seconds-the-step-itself-takes-over-100) | The automatic SSH check runs once after 30 seconds, the step itself takes over 100                               | moderate | ARCHITECTURE   | –                      | Open     |
| [UA-146](#ua-146-continue-in-background-works-only-while-the-zones-page-stays-open)                 | "Continue in background" works only while the zones page stays open                                              | moderate | ARCHITECTURE   | –                      | Open     |
| [UA-147](#ua-147-text-sizes-are-px-and-ignore-the-font-size-of-the-browser)                         | Text sizes are px and ignore the font size of the browser                                                        | moderate | ARCHITECTURE   | –                      | Open     |
| [UA-148](#ua-148-the-page-is-not-prepared-for-the-on-screen-keyboard-and-screen-insets)             | The page is not prepared for the on-screen keyboard and screen insets                                            | moderate | ARCHITECTURE   | –                      | Open     |
| UA-149                                                                                              | Stable codes instead of sentences from the setup, restore and stream endpoints                                   | moderate | BACKEND        | –                      | Open     |
| UA-150                                                                                              | The country search works only with English names                                                                 | moderate | BACKEND        | –                      | Open     |
| UA-151                                                                                              | The volume track is hardly visible beyond the filled part                                                        | minor    | FIX            | W0                     | Open     |
| UA-152                                                                                              | Loading views differ from page to page or show nothing                                                           | minor    | FIX            | W0, W1, W2, W3, W4, W5 | Open     |
| UA-153                                                                                              | Hand-built error and state cards beside .ui-state and LoadError                                                  | minor    | FIX            | W0, W1, W2, W3, W4     | Open     |
| UA-154                                                                                              | A toast covers the speaker switcher on phones                                                                    | minor    | FIX            | W0, W1                 | Open     |
| UA-155                                                                                              | The chosen option in dropdowns shows a check mark                                                                | minor    | FIX            | W0                     | Open     |
| UA-156                                                                                              | Extra warning and success shades instead of the state tokens                                                     | minor    | FIX            | W0                     | Open     |
| UA-157                                                                                              | Raw colours outside the tokens                                                                                   | minor    | FIX            | W0                     | Open     |
| UA-158                                                                                              | A CSS variable that does not exist and tokens under two names                                                    | minor    | FIX            | W0                     | Open     |
| UA-159                                                                                              | Raw font sizes and one invalid font shorthand                                                                    | minor    | FIX            | W0                     | Open     |
| UA-160                                                                                              | Raw font weights, uppercase labels and wide letter spacing                                                       | minor    | FIX            | W0                     | Open     |
| UA-161                                                                                              | Spacing off the 4 px grid                                                                                        | minor    | FIX            | W0, W1, W2, W3, W4, W5 | Open     |
| UA-162                                                                                              | Spacing in px although a token exists                                                                            | minor    | FIX            | W0                     | Open     |
| UA-163                                                                                              | Radii outside sm, md and lg                                                                                      | minor    | FIX            | W0                     | Open     |
| UA-164                                                                                              | Elevation, layers and easing without tokens                                                                      | minor    | FIX            | W0                     | Open     |
| UA-165                                                                                              | Buttons, chips, badges and back links rebuilt per feature                                                        | minor    | FIX            | W0, W1, W3, W4         | Open     |
| UA-166                                                                                              | Title Case instead of sentence case in English                                                                   | minor    | FIX            | W0                     | Open     |
| UA-167                                                                                              | Steppers and switches in the speaker settings announce twice                                                     | minor    | FIX            | W1                     | Open     |
| UA-168                                                                                              | The status explanation in the gear menu is skipped by keyboard and screen reader                                 | minor    | FIX            | W1                     | Open     |
| UA-169                                                                                              | Source keys: arrow focus and tab stop disagree                                                                   | minor    | FIX            | W1                     | Open     |
| UA-170                                                                                              | Shuffle and repeat have a 42 px touch area                                                                       | minor    | FIX            | W1                     | Open     |
| UA-171                                                                                              | The hints under the device cards describe a removed badge                                                        | minor    | FIX            | W1                     | Open     |
| UA-172                                                                                              | The card says "No station" while another source plays                                                            | minor    | FIX            | W1                     | Open     |
| UA-173                                                                                              | "Pairing mode is on" never goes off                                                                              | minor    | FIX            | W1                     | Open     |
| UA-174                                                                                              | The wake timer does not say what will play                                                                       | minor    | FIX            | W1                     | Open     |
| UA-175                                                                                              | The saved station is not marked in the results                                                                   | minor    | FIX            | W2                     | Open     |
| UA-176                                                                                              | "All albums" disappears without a word when the server has none                                                  | minor    | FIX            | W2                     | Open     |
| UA-177                                                                                              | Long search results have to be tabbed through before the footer                                                  | minor    | FIX            | W2                     | Open     |
| UA-178                                                                                              | Links inside the app reload it completely                                                                        | minor    | FIX            | W2, W3                 | Open     |
| UA-179                                                                                              | The wizard progress is a list of empty items                                                                     | minor    | FIX            | W3                     | Open     |
| UA-180                                                                                              | Required domains have a different spoken and visible label                                                       | minor    | FIX            | W3                     | Open     |
| UA-181                                                                                              | The backup spinner ignores reduced motion                                                                        | minor    | FIX            | W3                     | Open     |
| UA-182                                                                                              | Long verification, stereo creation and media server set-up give no duration                                      | minor    | FIX            | W2, W3, W4             | Open     |
| UA-183                                                                                              | Labels longer than three words and a button that quotes another button                                           | minor    | FIX            | W3, W5                 | Open     |
| UA-184                                                                                              | Hints and consequence lines far over 12 words                                                                    | minor    | FIX            | W3, W5                 | Open     |
| UA-185                                                                                              | Text built from fragments, emoji as icons, German default texts in code                                          | minor    | FIX            | W1, W3, W4             | Open     |
| UA-186                                                                                              | The page title is hidden or missing in some states                                                               | minor    | FIX            | W3, W5                 | Open     |
| UA-187                                                                                              | Dates and numbers ignore the chosen language in several places                                                   | minor    | FIX            | W3, W4, W5             | Open     |
| UA-188                                                                                              | A failed refresh is not told apart from fresh data                                                               | minor    | FIX            | W4, W5                 | Open     |
| UA-189                                                                                              | The stereo dialog ignores a click outside                                                                        | minor    | FIX            | W4                     | Open     |
| UA-190                                                                                              | Four error lines have no icon                                                                                    | minor    | FIX            | W4                     | Open     |
| UA-191                                                                                              | Primary action left of Cancel on Zones and in the DLNA warning                                                   | minor    | FIX            | W2, W4                 | Open     |
| UA-192                                                                                              | "Alarm saved" comes back after a reload                                                                          | minor    | FIX            | W4                     | Open     |
| UA-193                                                                                              | Settings and diagnostics titles sit outside their cards                                                          | minor    | FIX            | W5                     | Open     |
| UA-194                                                                                              | Settings that act in another screen have no link there                                                           | minor    | FIX            | W5                     | Open     |
| UA-195                                                                                              | Emergency and backup pages have no back link and no active navigation entry                                      | minor    | FIX            | W0, W5                 | Open     |
| [UA-196](#ua-196-spacing-tokens-for-12-20-and-40-px)                                                | Spacing tokens for 12, 20 and 40 px                                                                              | minor    | DESIGN-REQUEST | –                      | Open     |
| [UA-197](#ua-197-targets-with-less-than-8-px-between-them)                                          | Targets with less than 8 px between them                                                                         | minor    | DESIGN-REQUEST | –                      | Open     |
| [UA-198](#ua-198-setting-a-sleep-time-such-as-45-minutes-takes-15-presses)                          | Setting a sleep time such as 45 minutes takes 15 presses                                                         | minor    | DESIGN-REQUEST | –                      | Open     |
| [UA-199](#ua-199-full-names-are-only-available-on-hover)                                            | Full names are only available on hover                                                                           | minor    | DESIGN-REQUEST | –                      | Open     |
| [UA-200](#ua-200-avatar-colours-and-rainbow-supporter-names)                                        | Avatar colours and rainbow supporter names                                                                       | minor    | DESIGN-REQUEST | –                      | Open     |
| [UA-201](#ua-201-spinner-and-transitions-with-reduced-motion)                                       | Spinner and transitions with reduced motion                                                                      | minor    | DESIGN-REQUEST | –                      | Open     |
| [UA-202](#ua-202-backup-times-in-utc-and-in-local-time)                                             | Backup times in UTC and in local time                                                                            | minor    | DESIGN-REQUEST | –                      | Open     |
| [UA-203](#ua-203-3-of-50-reads-like-a-truncated-list)                                               | "3 of 50" reads like a truncated list                                                                            | minor    | DESIGN-REQUEST | –                      | Open     |
| [UA-204](#ua-204-zone-names-exist-only-in-this-browser)                                             | Zone names exist only in this browser                                                                            | minor    | ARCHITECTURE   | –                      | Open     |
| [UA-205](#ua-205-dropdowns-are-native-lists-in-browsers-without-customizable-selects)               | Dropdowns are native lists in browsers without customizable selects                                              | minor    | ARCHITECTURE   | –                      | Open     |
| UA-206                                                                                              | Retry on the "speakers could not be loaded" screen gives no reaction                                             | minor    | REJECTED       | –                      | Rejected |
| UA-207                                                                                              | Several labels are far longer than German in tight controls                                                      | minor    | REJECTED       | –                      | Rejected |

## Measured layout findings

Placeholder. The rendered layout (overlap, overflow, target sizes, focus visibility at all widths, long texts, forced colours) is measured in the browser by a separate suite. Its findings are added here with the next free IDs and in the table above.

| ID  | Finding        | Widths | Severity | Disposition | Status |
| --- | -------------- | ------ | -------- | ----------- | ------ |
| –   | Not merged yet | –      | –        | –           | –      |

## Design requests

Each request describes the function and all of its states. Placement and look are left to the draft. The frontend is built only from the delivered draft.

### UA-133: Recorded designs that contradict the design rules

**Severity:** moderate · **Status:** Open

- **Today:** Confirmed: alarm deletion and "clear Bluetooth list" ask inline (T108, T102), the restart page is its own confirmation (T103), the last wizard step has no Back (T83), later phases show a clock (T81, T89).
- **Why a draft:** Each point is a delivered and recorded design; changing it silently would undo a decision.
- **Function:** Ways to confirm something destructive, a final wizard page and a list of phases. The user has to understand what will be lost, cancel safely and see how far a long run is.
- **States:** Confirmation: closed; open with focus on Cancel; running; failed (stays open, reason, Retry); done. Last wizard step: normal; saving; saving failed. Phases: finished; running; later phases visible or not; timeout; result unknown. Speaker or OCT offline in each of them.
- **To decide:** Per point: follow the rule (dialog; Back; only finished and running phases) or write the exception into DESIGN_RULES. If the restart page stays, it needs an initial focus on Cancel.

### UA-134: Visible step count in the setup and restore wizard

**Severity:** moderate · **Status:** Open

- **Today:** Confirmed: "Step 4 of 8" exists only for screen readers.
- **Why a draft:** Rule §7 asks for a step count, but T78 removed the visible one on purpose.
- **Function:** Shows where the user is in the setup (8 steps) or restore (5 steps) and what the current step is called. The stereo dialog already has such a line.
- **States:** First step; middle step; last step; a skipped step (DNS step without proxy, backup scan with a clean restore) that must not look finished; step repeated after Back; long names in ten languages at 320 px. No loading, empty, error, offline or disabled state of its own.
- **To decide:** Is the count shown, where, and does it count skipped steps?

### UA-135: One set of breakpoints and page widths

**Severity:** moderate · **Status:** Open

- **Today:** Confirmed: thirteen widths in the media queries (374, 375, 380, 400, 401, 479, 480, 599, 600, 601, 768, 769, 1024 px). The page widths of 1200, 1040, 720, 640, 600 and 560 px were sampled. D-061 was handed in as an architecture question; it changes no mechanism of the application.
- **Why a draft:** The rules name test widths only. The set and the look between the widths have to be designed.
- **Function:** Decides when the layout changes and how wide dashboards, forms, guides and the wizard get.
- **States:** Phone portrait and landscape, tablet, desktop, 200 % zoom, short screens (on-screen keyboard). At exactly 480 px Diagnostics mixes both layouts, at 600 px Licenses differs from the other pages.
- **To decide:** Which breakpoints (proposal: 480, 600, 1024) and which two widths (dashboard, narrow)?

### UA-136: Control type for three to six options

**Severity:** moderate · **Status:** Open

- **Today:** Confirmed: log level and platform are selects with three options; alarm repeat and preset are radio rows (T105); "Slowly louder" is a switch although it is saved with the form. The SSH choice is solved in UA-100.
- **Why a draft:** Changing these controls alters recorded views (T47, T105).
- **Function:** Choosing the log level, the computer for the USB stick, the repetition, the preset and the slow volume rise of an alarm.
- **States:** Nothing chosen; chosen; unknown value from the server; saving; saved; failed; locked with reason; station names loading; empty slot; several speakers; offline.
- **To decide:** Chips and checkbox as the rule says, or an exception for rows that carry extra text?

### UA-137: Rows and pages that show technical data first

**Severity:** moderate · **Status:** Open

- **Today:** Confirmed: checksum per backup (recorded in T76 and T51), address under every speaker name, several blocks per media server, seven weekdays per alarm, error code line, file names in the check.
- **Why a draft:** What moves into a detail, and how it opens, needs a layout.
- **Function:** Lists of media servers, backups and alarms, the speaker head and check results. The user recognises an entry by its name and one fact and acts on it.
- **States:** Per row: normal, running, warning, failed, switched off, offline, newest entry, detail closed and open; list loading, empty, failed, one entry, many entries.
- **To decide:** Which one fact stays per list, and where do address, checksum, code and test result go?

### UA-138: Instructions in boxes below the controls

**Severity:** moderate · **Status:** Open

- **Today:** Confirmed: DevicesInfo and the multi-room notes explain what the controls do. Wrong text is corrected in UA-171.
- **Why a draft:** Removing the boxes needs a place for the facts at the controls.
- **Function:** Explains how to change a preset, what the gear and "Load" do, that the first speaker leads the zone and how to change that.
- **States:** First visit without presets or zone; normal use; zone being selected; zone being edited; speaker offline; touch and keyboard.
- **To decide:** Which facts move to which control, and does the welcome page keep its three steps?

### UA-139: Setup path in the words of the user, one decision per step

**Severity:** moderate · **Status:** Open

- **Today:** Confirmed: step 2 combines five instructions, the check, the SSH decision, a manual test and troubleshooting; steps 4 to 7 name files and tables.
- **Why a draft:** A new division of steps and the collapsed technical part are layout.
- **Function:** Leads a household through preparing the stick, restarting the speaker, saving a backup, connecting to OCT and checking the result.
- **States:** Per step: not started, instruction, running with duration, done, repeated, warning, failed with next step, result unknown, speaker offline, OCT offline, locked with reason, technical details closed and open.
- **To decide:** Own step for the SSH decision, and is one option recommended? Which facts belong into "Technical details"?

### UA-140: Glossary, form of address and names of the zone roles

**Severity:** moderate · **Status:** Open

- **Today:** Confirmed in English and German: device and speaker, reboot and restart, zone and group alternate; German mixes "Sie" and "du"; "Master" and "Slave" are shown to users; three kinds of ellipsis. Other languages were not re-read.
- **Why a draft:** Which word and which form is right is a decision of the maintainer; the rule only says that it must be one.
- **Function:** One term per thing in ten languages: speaker, restart, zone, leading speaker and member, backup, setup wizard, media server, remove. One form of address per language. One ellipsis. For English: US or British date format with the matching flag.
- **States:** Every place that shows a role or an action, also errors, screen reader texts and notifications; long terms in German, Dutch and Swedish.
- **To decide:** German "du" or "Sie"? Names for the two roles (proposal: "Main speaker" and "Plays along")? "speaker" everywhere? British English?

### UA-141: Seeing and removing stored manual IP addresses

**Severity:** moderate · **Status:** Open

- **Today:** Confirmed: the only editor is the welcome dialog, which cannot be opened once a speaker exists; useDeleteManualIP has no caller.
- **Why a draft:** New visible function in the settings.
- **Function:** Shows the addresses OCT checks in addition to the search and lets the user remove or add one.
- **States:** Loading; none stored; one; many; address of a known speaker (name shown); address that does not answer; removing; removed; removal failed; adding with probe running, found, not found; OCT offline.
- **To decide:** Where in the settings card does the list go, and does removing ask first?

### UA-142: From the problem to the bug report in one path

**Severity:** moderate · **Status:** Open

- **Today:** Confirmed: About links straight to a new GitHub issue, the bundle is on Diagnostics, its success text has no link, Settings has a second download, submitBugReport has no caller.
- **Why a draft:** New flow.
- **Function:** Collects the diagnostics file and leads to the report with the file name to attach.
- **States:** Start; collecting; file ready with name and size; download blocked by the browser; collecting failed with Retry; no internet for GitHub; speaker offline; OCT offline.
- **To decide:** One page or a dialog, and which entry points stay?

### UA-143: Server backups in the restore flow

**Severity:** moderate · **Status:** Open

- **Today:** Confirmed: the page is reached only by small links. The back link and the active navigation entry are solved in UA-195.
- **Why a draft:** A third restore source and a menu entry are new functions.
- **Function:** Restores a speaker from a backup stored on the OCT server, next to the clean restore and the USB backup, and creates one from the speaker menu.
- **States:** Backups loading; loading failed; none; some with date and size; full list (oldest is deleted); creating; created; failed; restore confirmation; restoring; restart wait; back; result unknown; speaker offline.
- **To decide:** Third row in the restore choice? "Back up" in the gear menu?

### UA-144: Unsaved alarm changes are discarded without a question

**Severity:** moderate · **Status:** Open

- **Today:** Confirmed: Cancel and the back link leave at once and the editor tracks no changes.
- **Why a draft:** The alarm view was designed without anything on top of it (T105, T108), so the form of the question is open. Browser Back and the navigation bar depend on UA-038.
- **Function:** Protects changes in the alarm editor.
- **States:** Unchanged (leaves at once); changed and Cancel; changed and back link; changed and navigation; question open with focus on "Keep editing"; discarded; saving; save failed.
- **To decide:** Dialog, inline question, or no question for Cancel?

### UA-196: Spacing tokens for 12, 20 and 40 px

**Severity:** minor · **Status:** Open

- **Today:** Sampled: 12 and 20 px are on the grid but have no token; the count of about 185 was not repeated.
- **Why a draft:** New tokens and their names are a design decision.
- **Function:** Row gaps and input padding (12 px), card and dialog padding from 601 px (20 px), state cards (40 px).
- **States:** Static values for phone and desktop. No interactive states.
- **To decide:** Add tokens (names?) or map to 8, 16 and 24 px? UA-161 leaves these values alone until then.

### UA-197: Targets with less than 8 px between them

**Severity:** minor · **Status:** Open

- **Today:** Sampled in the stylesheets; all targets are at least 44 px.
- **Why a draft:** Joined segments, the divided preset row and the phone navigation (T128) are recorded designs; adding the gap changes their look.
- **Function:** Neighbouring controls: source keys, preset play and change, search tabs, scope switch, main navigation, path row, result rows.
- **States:** Default, hover, focus, pressed, disabled; narrowest width 320 px with the longest labels.
- **To decide:** Add 8 px, or record joined segments and divided rows as an exception?

### UA-198: Setting a sleep time such as 45 minutes takes 15 presses

**Severity:** minor · **Status:** Open

- **Today:** Confirmed: 30, 60, 90 or steps of 1 minute; T67 and T114 define it.
- **Why a draft:** Values and controls were designed; a unit test fixes the step.
- **Function:** Sets when the speaker switches off, from 1 to 240 minutes, and shows the resulting time.
- **States:** Closed; open with a preset value; own value; minimum and maximum reached; starting; running; last minute; failed; locked as zone member; timer state unknown; OCT offline.
- **To decide:** Other step (5 minutes), hold to repeat, more values (45, 120) or direct entry?

### UA-199: Full names are only available on hover

**Severity:** minor · **Status:** Open

- **Today:** Sampled: ellipsis with the text in title.
- **Why a draft:** T129 recorded the tooltip as the solution; two lines change the height of rows that are fixed on purpose.
- **Function:** Lets touch and keyboard users read the whole name of a preset, track, server or alarm value.
- **States:** Short name; one long word; long name while playing, starting or failed; two rows with the same beginning; 320 px; enlarged text; missing name.
- **To decide:** Two lines, a detail on tap, or another way?

### UA-200: Avatar colours and rainbow supporter names

**Severity:** minor · **Status:** Open

- **Today:** Confirmed: twelve colours in stationAvatar.ts, a generated hue and a size from 12 to 32 px per supporter.
- **Why a draft:** The rule forbids colours for variety; the replacement look is open.
- **Function:** Replaces a missing station logo by initials; shows supporters with their share.
- **States:** Avatar: logo loading, failed, none, playing, failed row, forced colours. Supporters: loading, empty, few, many, long names, load failed.
- **To decide:** Neutral tile or listed tokens? Supporter names in one colour with three or four sizes?

### UA-201: Spinner and transitions with reduced motion

**Severity:** minor · **Status:** Open

- **Today:** Confirmed: ui-base.css slows the spinner to 2.4 s with a written reason, wizard-base.css stops .wz-spinner; the load order decides.
- **Why a draft:** The look of a still loading cue is not defined.
- **Function:** Shows that work is running without rotation.
- **States:** Small in a button, medium in a line, page size, indeterminate bar; start, long wait, end, failure; with and without the system setting.
- **To decide:** Static ring plus words, or the slow spin as a written exception? The global "no transitions" rule follows the answer.

### UA-202: Backup times in UTC and in local time

**Severity:** minor · **Status:** Open

- **Today:** Confirmed: the stick shows UTC (T79, because of the file name), the server backups page local time.
- **Why a draft:** Recorded decision.
- **Function:** Lets the user recognise a backup by its date.
- **States:** With time; date only; legacy backup; two backups of one day; around midnight and daylight saving change; unusable backup.
- **To decide:** Local time as the title and the file name as the technical fact?

### UA-203: "3 of 50" reads like a truncated list

**Severity:** minor · **Status:** Open

- **Today:** Confirmed: the second number is the limit (T66).
- **Why a draft:** Recorded decision.
- **Function:** Says how many recently played entries are shown.
- **States:** None; fewer than the page; more available; limit reached; loading; failed.
- **To decide:** "3 entries", or shown of existing?

## Architecture decisions

Nothing in this section is implemented before the maintainer has decided.

### UA-036: Toasts with "Retry" disappear after five seconds

**Severity:** serious · **Status:** Open

- **Finding:** Confirmed: showCommandError passes neither duration nor persistent. The bug of the shared timer is fixed separately in UA-004, which also pauses the timer on hover and focus.
- **Context:** ToastContext gives every toast 5 s unless the caller says otherwise. For failed commands this is recorded behaviour: re-test entry T54 and the hardware log of 2026-12-14 say that the message disappears after 5 s and that it stays that way. Only the source switch toast is persistent.
- **Change:** Toasts with an action stay until they are closed, used or replaced (default in ToastContext.show).
- **Consequences:** Meets WCAG 2.2.1 (level A) and rule §3 "the user decides". A "Retry" can then be pressed long after the failure, also after a server restart, and sends the command once. On phones a toast can cover content until it is closed (UA-154). T54 steps and tests of Toast, ToastContext and Devices change.
- **Alternatives:** (a) persistent for every action (recommended); (b) 20 s for actions plus the pause; (c) keep 5 s and show Retry at the control as well.

### UA-037: A page reload loses the whole setup wizard

**Severity:** serious · **Status:** Open

- **Finding:** Confirmed: step, results and running state live in React state; ?step= is read once and never written.
- **Context:** The wizard memory (T61) is a Map owned by the page, built for Back and Next within one visit. The texts ask to keep the page open.
- **Change:** Write the step into the address and the memory per speaker into sessionStorage, or rebuild it from the wizard audit log on the server; re-check instead of trusting old results.
- **Consequences:** Rule §7 is met. New source of truth with expiry and versioning; stored addresses and paths in the browser; reload during a running write needs UA-039. Tests for each step.
- **Alternatives:** (a) sessionStorage plus re-check (recommended first step); (b) state from the audit log, works across devices, needs an API; (c) only a warning before leaving, see UA-038.

### UA-038: Leaving the wizard during a long operation gives no warning

**Severity:** serious · **Status:** Open

- **Finding:** Confirmed: links, navigation and browser Back stay active while an operation runs.
- **Context:** The app uses BrowserRouter without a data router, so navigation cannot be blocked. The restore only locks the reboot button and the step buttons.
- **Change:** beforeunload while an operation runs, ConfirmDialog on links inside the app, and for browser Back either a data router or one history entry per step.
- **Consequences:** Changes browser behaviour and, with a data router, the way App.tsx defines routes. beforeunload shows the text of the browser and is not reliable on phones. Also usable for UA-144.
- **Alternatives:** (a) beforeunload plus links only (small, recommended); (b) data router with a blocker; (c) history entry per step, so Back goes one step back.

### UA-039: The restore is one request of eight to nine minutes

**Severity:** serious · **Status:** Open

- **Finding:** Confirmed: the frontend waits for a single answer. The wrong wording is fixed in UA-025.
- **Context:** The route was built synchronously; stereo pair creation already uses an operation that is polled.
- **Change:** Start the restore, return an operation id, poll its steps, and refuse a second restore for the same speaker.
- **Consequences:** New API contract (OpenAPI, generated types), state on the server, retention, progress per step instead of a bar, reload survives. Backend and frontend change together.
- **Alternatives:** (a) operation with polling as for stereo pairs (recommended); (b) keep the request and read the audit log after a break; (c) events over the existing stream.

### UA-040: A speaker marked offline after one failed request can stay offline

**Severity:** serious · **Status:** Open

- **Finding:** Confirmed in the frontend: a 500 or 503 on the volume read sets a session marker; only a "connected" event or a page reload removes it; the banner has no button.
- **Context:** The marker avoids requests to dead speakers and is documented in offlineDeviceStore.ts. The event comes when the WebSocket of the speaker reconnects, which does not happen if it never dropped.
- **Change:** A successful read on the server publishes "connected", 500 no longer counts as offline, and "Check again" in the banner clears the marker and reads once.
- **Consequences:** Touches event system and error strategy. More requests to speakers that are really off; the T14 behaviour stays.
- **Alternatives:** (a) only "Check again" in the banner (smallest step, recommended now); (b) plus event on successful read; (c) expiry of the marker after some minutes.

### UA-145: The automatic SSH check runs once after 30 seconds, the step itself takes over 100

**Severity:** moderate · **Status:** Open

- **Finding:** Confirmed: the timer starts with the step and runs once. The instructions ask for a 10 s pause and about 100 s of restart.
- **Context:** One delayed check instead of polling; the reason is not recorded.
- **Change:** Check every 10 to 15 s until it succeeds and report a failure only after about 3 minutes.
- **Consequences:** Polling strategy changes; each check opens a connection with a 10 s timeout; the page must say that it keeps looking. Tests with fake timers.
- **Alternatives:** (a) polling (recommended); (b) start one wait when the user confirms that the plug is back; (c) no automatic check, only the button.

### UA-146: "Continue in background" works only while the zones page stays open

**Severity:** moderate · **Status:** Open

- **Finding:** Confirmed: the hook stops polling when StereoPairSection unmounts.
- **Context:** The operation lives in the section, so that closing the dialog does not stop it.
- **Change:** Move the operation into a context above the router; the result toast appears on every page.
- **Consequences:** Data flow changes; one global owner per running operation; toast on other pages; the outcome after a reload still needs the server.
- **Alternatives:** (a) context (recommended); (b) text "Stay on this page"; (c) server sends an event at the end.

### UA-147: Text sizes are px and ignore the font size of the browser

**Severity:** moderate · **Status:** Open

- **Finding:** Confirmed: the type tokens are px. Zoom covers WCAG 1.4.4 once UA-006 is fixed.
- **Context:** px tokens guarantee fixed row heights and the 16 px rule for iOS inputs; a unit test expects px.
- **Change:** Tokens in rem (16 px = 1rem), spacing stays px.
- **Consequences:** No change at the default size. With larger text every fixed height has to grow; full visual check of all pages.
- **Alternatives:** (a) rem as an own change after this audit (recommended); (b) keep px and document it.

### UA-148: The page is not prepared for the on-screen keyboard and screen insets

**Severity:** moderate · **Status:** Open

- **Finding:** Confirmed: the viewport meta has neither viewport-fit=cover nor interactive-widget. The effect on real devices was not verified.
- **Context:** Default viewport; Modal.css and Toast.css already use the inset values, which are 0 without viewport-fit=cover.
- **Change:** viewport-fit=cover, interactive-widget=resizes-content, insets for .app and header; for Safari size the dialog from visualViewport.height.
- **Consequences:** Changes browser behaviour on every page: the layout shrinks with the keyboard, content reaches the screen edges and needs side insets in landscape. Needs tests on iOS and Android.
- **Alternatives:** (a) both values plus insets after a device test (recommended); (b) only the dialog reacts to visualViewport; (c) leave it.

### UA-204: Zone names exist only in this browser

**Severity:** minor · **Status:** Open

- **Finding:** Confirmed: useZoneNames keeps them locally, keyed by the master. A changed master takes the name along with UA-029.
- **Context:** The speakers know no zone name, so the name was kept locally; stereo pair names are stored on the server.
- **Change:** Store the name with the zone on the server.
- **Consequences:** API, migration, conflict between browsers, what happens when a zone is dissolved outside OCT.
- **Alternatives:** (a) server (recommended with the next API change); (b) keep and add "on this device only" to the hint.

### UA-205: Dropdowns are native lists in browsers without customizable selects

**Severity:** minor · **Status:** Open

- **Finding:** Confirmed: the round list depends on appearance: base-select; the comment in ui-base.css documents the fallback.
- **Context:** Native selects bring keyboard, touch and screen reader support.
- **Change:** Own listbox component for all browsers.
- **Consequences:** Replaces platform behaviour; own keyboard, type-ahead and mobile handling; more code and tests.
- **Alternatives:** (a) accept the fallback and write it into DESIGN_RULES §2 (recommended); (b) own listbox based on LanguageSelector.

## Backend work

- **UA-149: Stable codes instead of sentences from the setup, restore and stream endpoints.** Confirmed: models.py holds German sentences, restore_service.py returns English text; the frontend recognises "Stream URL is not reachable" by its wording. Return codes with parameters: USB port location by key, DNS and reachability result, NTP, finalize, pairing, empty stick, migration reason, unreachable stream. Then translate them in the frontend. Needs changes in apps/backend and the OpenAPI contract. The frontend hides the raw text meanwhile (UA-026, UA-081).
- **UA-150: The country search works only with English names.** Confirmed: radiobrowser.py requests /json/stations/bycountry/{term} with the term unchanged, tunein.py searches the term as a keyword. Accept a country code and search by code; the frontend maps the typed name with Intl.DisplayNames. For TuneIn say that it searches by keyword. Needs the country code parameter of the provider in apps/backend; a name mapping in the frontend alone fails where the provider spells a country differently.

## Rejected

- **UA-206: Retry on the "speakers could not be loaded" screen gives no reaction.** query-core 5.100.14 resets a failed query without data to "pending" when it is fetched again (fetchState in query.js), so isLoading becomes true and the loading screen with spinner replaces the error screen at once. The focus after success is covered by UA-005.
- **UA-207: Several labels are far longer than German in tight controls.** The finding compares text lengths only and says that the rendered result was not checked. No overflow is shown. A measured overflow becomes its own finding in the section for measured layout findings.

Rejected in part: the clock for later steps and the "not checked yet" lines (UA-111) are recorded designs, and a toast host outside an open dialog (UA-035) would stay inert.
