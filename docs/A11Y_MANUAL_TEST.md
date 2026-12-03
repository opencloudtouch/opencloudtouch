# Manual accessibility test protocol

Automated checks (axe, the keyboard sweep, reduced-motion and forced-colors emulation) cover roles, names, contrast, tab order and traps. They cannot say what a screen reader announces or how a gesture feels. This protocol covers that part. Run it for every new pattern and before a release that changes the UI.

> Related: [UI quality checklist](UI_QUALITY_CHECKLIST.md) · [Component catalog](COMPONENT_CATALOG.md) · [UI migration plan](UI_MIGRATION_PLAN.md)

## Setup

- Reference pages: `npm run catalog:preview` in `apps/frontend`, open `.catalog-preview/catalog.html`. Every component and screen has a state switcher, so each state can be reached without a device.
- Pairs to test: NVDA with Firefox and Chrome (Windows), VoiceOver with Safari (macOS and iOS), TalkBack with Chrome (Android). One pair is the minimum for a pattern change; a release tests all three platforms.
- Test each screen in dark and light, at 320 px and at 1280 px, and once with 200 % zoom.

## What to check on every pattern

| Check | Pass when |
|---|---|
| Name and role | Each control is announced with a meaningful name, its role and its state (pressed, selected, expanded, busy, disabled, current) |
| Order | The reading order and the Tab order follow the visual order |
| Keys | The documented keys work (see the demo caption of the component) and nothing traps focus |
| Live updates | Status changes are announced once, politely; errors immediately; nothing is announced every second |
| Focus | After opening, closing or removing something focus lands where the user expects |
| Reflow | At 200 % zoom and 320 px nothing is clipped and no horizontal page scroll appears |
| Motion | With reduced motion no movement remains except the slow loading spinner |

## Pattern specific steps

| Pattern | Steps | Expected announcement or result |
|---|---|---|
| Navigation, bottom bar | Tab through the four links at 390 px | "Hauptnavigation", each link with its name, the current page as "current page" |
| Menu and listbox | Open with Enter, move with arrows, type a letter, close with Esc | Role menu or listbox, item names, selected item, focus returns to the trigger |
| Toast | Trigger each type; hover and focus a toast; press Esc on it | Error immediately, others politely, the timer pauses on hover and focus, focus returns after Esc |
| Segmented control | Arrow through the sources; trigger the failed option | One Tab stop, selected option announced, failure read from the note |
| Icon toggle (power, mute) | Toggle with Space | "pressed" or "not pressed", the label does not change |
| Volume | Arrow, Page Up, Home, End on the slider; mute | Value text such as "42 Prozent" or "Stumm, 42 Prozent" |
| Transport | Play, pause, buffering | The label switches between play and pause; busy is announced |
| Preset tile | Start, pause, failure | Name plus state ("Spielt", "Pausiert", "Konnte nicht starten") |
| Carousel | Next, previous, dots, swipe on a touch device | "Gerät 2 von 5" is announced, only the active slide is reachable, swipe has a button alternative |
| Inline edit | Enter on the name, type, Enter, Esc, an invalid value | Field label and hint, error read with the field, focus returns to the name |
| Stepper and step frame | Move through the setup | "Schritt n von 8", the current step, completed and skipped steps as text; a blocked Next explains why |
| Checklist | Tick items; read the progress line | "n von m erledigt" announced politely |
| Countdown | Let it run; use "Jetzt prüfen"; let it time out | No per-second announcements, one every 15 s and at 10 s, the timeout state is announced |
| Copyable code | Copy; make the clipboard fail | "Kopiert" or the failure is announced; the code box is reachable and scrollable |
| Status list and results | Run a sequence | Each step state is readable as text, not only as icon |
| Dialogs | Open, Tab around, Esc, backdrop click, busy state | Focus trapped inside, title and description read, Esc ignored while busy, focus returns to the opener |

## Recording

Note the date, the tester, the platform pair and the findings per pattern in the pull request (section "Open verifications and follow-ups"). A finding against the design goes back to the designer with the pattern name, the state and the theme where it fails.
