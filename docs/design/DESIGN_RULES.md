# OpenCloudTouch design rules

Binding for every UI change, by people and by agents. A change that breaks a rule needs a written reason in the PR. The tokens live in `apps/frontend/src/index.css`, the shared primitives in `ui-base.css`; the visual reference is the OpenCloudTouch Design System. Look at this file before you design, not after.

**Principles.** (1) The user decides in a glance: no decision depends on reading a paragraph. (2) One element, one job, one name. (3) The interface behaves the same in every device state. (4) Calm and round: dark surfaces, soft corners, little ornament.

## 1. Foundations

### Colour
- Only tokens, never a hex value in a component. New colour = new token, with its use written down.
- Roles: `bg-base` page, `bg-card` surfaces, `bg-tertiary` hover, `accent` fill of the one primary action, `primary` outlines and progress, `primary-text` blue text and icons, success/warning/danger for state. One warning colour (`--warning-color`) and one light blue (`--primary-text`): no extra caution or info shades. Extra palette only for `danger-solid`, gold and amber, and only where listed in the tokens.
- Contrast: text 4.5:1, large text and control outlines 3:1 (`--ui-control-border` is the minimum for an outline). `accent` and the grey `disabled` tones are never text colours.
- State is never colour alone: every state has an icon or a word as well.
- Dark theme only. Do not add colours "for variety".

### Type
- One family; sizes from the type tokens only (`--fs-2xs … --fs-h1`, plus `--fs-hero*` and `--fs-glyph*` for titles and big icons).
- The type tokens are rem: text follows the font size set in the browser. 1rem is 16 px unless the user changed it, so `--fs-2xs … --fs-h1` are 0.6875-1.625rem (11-26 px). Never set the font size of `html`.
- Text fields use `--fs-field`, `max(16px, 1rem)`: 16 px or more also with a smaller browser font (no iOS zoom).
- What stands for a number of text lines grows with them: line heights without a unit or in rem, reserved lines and the width a column of text needs in rem with the px value as a minimum (`max(260px, 16.25rem)`). Space, borders, radii, icons, the discs of single digits, touch targets and breakpoints stay px. Letters inside a graphic of fixed size have their own token with an upper limit (`--fs-initials*`, `--fs-mark`).
- Max. three levels per view: page title, section title, body. Bold marks a label or a name, never a whole sentence.
- Mono only for technical values (IP, id, code).
- Line length 45-75 characters; `text-wrap: pretty` on running text. Sentence case, no full stops on labels and buttons.

### Space and shape
- 4 px base grid, spacing tokens only (`--space-xs … --space-xl`). Related things sit closer together than unrelated ones (gap inside a group < gap between groups).
- Radius tokens: `sm` 8 inputs, buttons, chips; `md` 12 nested panels, menus, toasts; `lg` 16 cards and dialogs. Never a square corner, never a native OS widget in a finished view.
- Touch target 44 × 44 px minimum, 8 px between targets.
- Elevation only for things that float (menus, dialogs, toasts): `--elev-modal`. Cards are flat with a 1 px border.

### Motion
- 150-200 ms, ease-out, to explain a change (open, close, move). Never decorative, never longer than 300 ms.
- `prefers-reduced-motion`: no transitions, no spinner rotation tricks; state stays readable without motion.

## 2. Controls

- **One primary button per view** (`accent`). Other actions: outline, secondary, ghost. Destructive: `danger-outline` first, `danger` only on the final confirmation.
- **Switch** for a setting that takes effect immediately; **checkbox** for a choice that is saved with a form; **segmented buttons or chips** for 2-5 exclusive options; **select** for more than five; **radio rows** for a large decision with explanations.
- Every switch has a **visible label that names what it changes**, and one line that says what happens in the on and off state. "On/Off" is never the label. Never explain a switch in a paragraph elsewhere.
- Every input has a visible label (not only a placeholder), a hint only if the format is not obvious, and the error under the field in words with an icon.
- Dropdowns open as a round card (`ui-select`); do not style `option` with native colours.
- Disabled controls give the reason next to them.
- Icon-only buttons have an accessible name and a tooltip.

## 3. Feedback and states

Every data view has five states, designed up front: loading, empty, ready, error, partial.

- **Loading:** one indicator for one operation. A running action shows a spinner **in the control that started it**; the label becomes the progress ("Wird geprüft …"). Never one spinner per sub-step, never placeholder dots for steps that have not run. Show a skeleton or a line of text for loads over 1 s.
- **Result:** shown where the action was, replaces the progress (a check or warning icon with the outcome). Sub-results appear only when they exist.
- **Empty:** icon, one sentence of what is missing, the one action that fixes it.
- **Error:** says what failed, what stays unchanged, and the next step; offers "Retry". No error codes without a plain sentence.
- **OCT unreachable:** the notice sits under the header on every page, the welcome screen included (it has no layout of its own). The same notice appears when the browser has no network ("This device is offline") or the first API request finds no server; it needs no live connection to show. Nothing waits forever: requests fail at once, each view shows its error with "Retry", and the page reloads its data by itself when OCT answers again. An error answer from OCT (for example "speaker unreachable") is not a lost connection and shows no notice.
- **Lost live connection:** a notice under the header says so at once, without a button while the browser reconnects by itself; the button "Connect now" appears when that has not worked for about 10 seconds. Commands are never queued or repeated silently: a failed command offers "Retry" and the user decides.
- **Success:** quiet (an inline check or a toast), never a modal.
- Toasts for results of actions the user cannot see; inline text when the result is next to the control.
- Destructive or irreversible actions: confirmation dialog that names the object and the consequence; default focus on Cancel.

## 4. Components

- Reuse before you build: look in `src/components`, `ui-base.css` and the design system first. A second implementation of the same thing is a bug.
- A component has: purpose in one sentence, props, all states, a README and a preview in the design system.
- A row in a list shows **name, one fact, one control**; detail is on demand. Max. one line of secondary text per row unless the row is a card.
- Cards group one subject. Do not nest cards in cards; use a divider or a nested panel (`radius-md`, `bg-tertiary`).
- A setting row: label and consequence on the left, the control on the right, aligned across rows.
- Chips and badges carry an icon or a word, never only a dot.
- A selected chip, segment, selection card or list option shows no check mark: it is marked by a tint plus a stronger primary edge (in forced colours: Highlight). Only checkboxes carry a check.
- Menus and dialogs close on Esc and outside click, return focus to their trigger, and trap focus when modal.

## 5. Copy

- Say what the control does to the user's world ("Im Quellendialog anzeigen"), not what the system does ("Visibility flag").
- Label = noun or verb, max. 3 words; consequence line = one sentence, max. 12 words.
- People skim: put the decision into the label and the row. Intro paragraphs above lists are not allowed to carry information that the controls need.
- Same word for the same thing everywhere; same word in all ten languages' meaning. All strings in the i18n files, all ten locales, no text built from fragments.
- No blame, no jargon, no exclamation marks.

## 6. Pages

- A page has one title, optional one-line subtitle, and sections in the order of importance. The most used thing comes first.
- Settings: grouped by subject, each group a titled card; every row follows section 4. A setting that affects another screen says which one, with a link.
- Lists: the common case needs no extra tap; rare options go into a detail or menu. Provide a way to hide what annoys (never force people to see everything the network found).
- The same task works with the same layout on phone (≥ 320 px, one column, no horizontal scroll) and desktop (max. content width, no stretched controls).
- No logic that depends on device state to decide what a control does. State changes what is shown, not what a control means.

## 7. Flows and wizards

- One decision per step; a progress indicator with step count; Back is always possible and loses nothing.
- Each step: what we do now, the control, what happens next. Primary action bottom right (or full width on phone), secondary left.
- Long operations show a determinate or step-wise status, say how long they take, and survive a reload. The outcome is stated ("Fertig", "Ergebnis unbekannt"), never assumed.
- A wizard ends with a summary of what changed and where to go next.

## 8. Accessibility and responsiveness

- Everything works with keyboard only; visible focus ring (`--focus-ring`, 2 px, 2 px offset); logical tab order.
- Semantics first: `button`, `label`, `fieldset`, `output`; ARIA only where HTML cannot say it. Live regions for results that appear without a user action.
- Test 320, 375, 768 and 1024 px, 200 % zoom, a browser font size of 12, 20, 24 and 32 px (default 16 px), and forced-colours mode.
- Text must survive 40 % longer translations (German, Dutch, Swedish): no fixed widths on labels.

## 9. Review checklist (copy into the PR)

- [ ] Only tokens; no raw colours, sizes or radii.
- [ ] Every control is labelled by what it changes; no paragraph needed to understand it.
- [ ] Loading, empty, error and partial states exist; one spinner per operation, no placeholder dots.
- [ ] State is not colour alone; contrast and 44 px targets hold.
- [ ] Keyboard, focus, reduced motion, screen reader names checked.
- [ ] 320 / 375 / 768 / 1024 px checked; all ten locales fit.
- [ ] Reused an existing component, or added the new one to the design system with README and preview.
- [ ] Re-test guide entry written (CLAUDE.md).

## 10. Anti-patterns (seen here, do not repeat)

- Dots or empty circles as "not yet" placeholders that later turn into icons.
- A spinner on one step of three, while the others jump straight to the result.
- An "On/Off" switch whose subject is only explained in a paragraph above the list.
- Native OS dropdown lists or checkboxes inside a rounded design.
- Showing everything the network finds with no way to hide it.
- A control that does something different depending on the device state.
