# Component catalog

Every UI pattern of OpenCloudTouch exists once, as a React component in [`apps/frontend/src/ui`](../apps/frontend/src/ui). Import from the
module (`import { Button, Alert } from "../ui"`); do not write a second button, status box or input. Styles live in
[`ui/base.css`](../apps/frontend/src/ui/base.css), every colour and size comes from [`tokens.css`](../apps/frontend/src/ui/tokens.css)
(see [DESIGN_TOKENS.md](DESIGN_TOKENS.md)).

> Related: [UI quality checklist](UI_QUALITY_CHECKLIST.md) · [Definition of Done](DEFINITION_OF_DONE.md)

Visual reference: start the frontend (`npm run dev`) and open `http://localhost:5175/catalog.html`. The page shows every component in all
variants and states. It is a separate development entry and is not part of the production build.

## Components

| Component | Use it for | Key props | Accessibility built in |
|---|---|---|---|
| `Button` | every action | `variant` primary, secondary, outline, ghost, danger, danger-outline; `size` md, sm, lg; `block`; `loading`; `icon`; `iconOnly`; `blockOnPhone` | real `<button type="button">`, 44 px, `aria-busy` while loading and blocked clicks, icon hidden from assistive tech; an icon-only button needs `aria-label` |
| `Spinner` | loading cue | `size` sm, md, lg; `label` | hidden unless it has a `label` (then `role="status"`) |
| `Alert` | info, success, warning, error messages | `variant`, `title`, `onClose` + `closeLabel` | errors are `role="alert"`, the rest `role="status"`; the icon is decoration, the title carries the meaning |
| `Badge` | status pill or tag | `variant` neutral, success, warning, danger, info; `size`; `icon`; `iconOnly` + `label` | an icon-only badge is `role="img"` with its label |
| `Chip`, `ChipGroup` | toggle or segmented option | `pressed`; group `label` | `aria-pressed`, check mark when selected (not colour alone), group has a name |
| `Field` + `TextInput`, `TextArea`, `Select` | one labelled form control | `label`, `hint`, `error` | label bound with `htmlFor`, hint and error in `aria-describedby`, `aria-invalid` with an error |
| `ProgressBar` | known or unknown progress | `value` 0 to 100, `indeterminate`, `label` | `role="progressbar"` with min, max and now (omitted when indeterminate) |
| `Checkbox` | one yes/no option | `label`, `hint`, native input props | native checkbox in a 44 px row, hint read as description |
| `Switch` | setting that applies at once | `label`, native input props | native checkbox with `role="switch"`, visible focus on the track |
| `RadioGroup` | one choice out of a few | `legend`, `name`, `value`, `options`, `onChange(value)` | native radios in a named `radiogroup`, arrow keys from the browser |
| `Slider` | numeric range | `label`, `value`, `min`, `max`, `step`, `onChange(number)` | native range input with a label and visible value |
| `Tabs` | switch between panels of one page | `label`, `tabs`, `value`, `onChange` | tab pattern: roving tabindex, arrows, Home, End, `aria-controls` |
| `Disclosure` | optional details | `summary`, `defaultOpen` | native `details` and `summary` |
| `Link` | navigation | `external`, `externalLabel` | external links open safely and announce it |
| `IconButton` | button without text | `label`, `icon`, `variant` | the label is the accessible name |
| `Table` | tabular data | `caption`, native table children | captioned table in a focusable scroll region |
| `StateBox` | empty, error or success state of an area | `title`, `icon`, `actions`, `variant` | error variant uses `role="alert"` |
| `Stack`, `Divider`, `Code`, `VisuallyHidden` | layout and text helpers | `Stack`: `direction`, `gap` token, `wrap`, `align`, `justify` | `Divider` is a separator; `VisuallyHidden` is for screen readers |
| `Card` | surface for grouped content | `as` | none needed; keep headings inside |
| `Heading` | titles | `level` (outline), `look` h1, h2, h3 (size) | level and look are independent, so the outline stays logical |
| `Text` | body, hint, address | `look` body, small, mono | none needed |
| `Modal`, `ConfirmDialog` | dialogs (native `<dialog>`) | see the components | focus trap, Escape, focus return, scroll lock |
| `Skeleton` | placeholder while loading | `width`, `height` | decorative |
| `Icon` | inline icon set | `Icon.Name(size)` | `aria-hidden`, always give the control a text or `aria-label` |

Further existing building blocks that are not wrapped yet: toasts (`Toast`, `ToastContext`), `EmptyState`, `StatusBadge` (device setup
status), `StationDetail`. They follow the same tokens and are candidates for the next catalog round.

## Rules

1. Use a catalog component first. If it lacks a variant, add the variant to the catalog (with a test and an entry on the catalog page), do not fork it.
2. No colour, size or spacing literal in a component or stylesheet: use a token. A unit test fails on a new colour literal.
3. Every control is keyboard operable, has a visible focus, a 44 px target and an accessible name. A state is never colour alone.
4. Texts come from i18n keys in all 10 locales; the catalog components take text as children or props and contain none themselves.
5. Components are presentational: no data fetching, no routing, no global state. That keeps them reusable in every page and in future modules.
6. A new component comes with a unit test in `tests/unit/ui.test.tsx` (behaviour and accessibility) and a section on the catalog page.

## Not covered yet

Tooltip (hover-only help is not allowed by the UI quality checklist), menu or dropdown, date and time pickers, pagination and a toast wrapper are not part of the catalog; they are added when a screen needs them (rule 1). The existing `Toast` and `ToastContext` keep working as they are.

## Adopting the catalog in existing screens

The app still contains hand-written versions of some patterns (for example `role="alert"` boxes built from `.wz-status` markup, the USB checklist in wizard step 2, `details` blocks in the empty state). Replace them one screen at a time with the catalog component, keep the existing test selectors as extra classes, and check the screen before and after in the browser.
