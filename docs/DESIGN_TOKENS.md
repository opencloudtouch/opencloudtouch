# Design tokens

All colours, type sizes, spacing, radii, elevation and motion of the web UI are defined once in
[`apps/frontend/src/ui/tokens.css`](../apps/frontend/src/ui/tokens.css). Stylesheets and components use `var(--token)`; colour literals
(`#hex`, `rgb()`, `hsl()`) are only allowed in that file. `tests/unit/cssTokens.test.ts` fails the build on a new literal, and
`tests/unit/tokenContrast.test.ts` checks the contrast of every pair below against the real token values.

> Related: [UI quality checklist](UI_QUALITY_CHECKLIST.md) · [Definition of Done](DEFINITION_OF_DONE.md)

## Decision rule

The value that is already used most becomes the standard, because users are used to it. A design principle always wins over
frequency: if the most used value violates WCAG 2.2 AA or the UI quality checklist, a compliant value replaces it and the
deviation is listed below.

## Colour tokens (dark theme)

| Token | Value | Role |
|---|---|---|
| `--color-bg-darker` | `#0d0d0d` | sunken areas, code blocks |
| `--color-bg-dark` | `#1a1a1a` | page background, inputs |
| `--color-bg-card` | `#242424` | cards, header |
| `--color-surface-2` | `#2a2a2a` | inner cards, tinted blocks |
| `--color-surface-3` | `#323232` | hover, tracks (the lightest surface) |
| `--color-border` | `#3a3a3a` | decorative borders and dividers, not a control boundary |
| `--color-control-border` | `#7a7a7a` | input, chip and toggle outlines (3:1 on page and cards) |
| `--color-text-primary` / `-secondary` / `-tertiary` | `#ffffff` / `#b3b3b3` / `#a0a0a0` | text |
| `--color-accent`, `--color-accent-hover` | `#0066cc`, `#0052a3` | button fill behind white text only |
| `--color-primary` (+ `-rgb`) | `#4a90d9` | borders, icons, progress, focus fills; not text on `--color-surface-2` or lighter |
| `--color-primary-text` | `#8ab8f0` | text and links on every dark surface |
| `--color-focus` | `#8ab8f0` | focus ring (2 px, offset 2 px) |
| `--color-success` (+ `-rgb`) | `#81c784` | success text, icons, borders |
| `--color-warning` (+ `-rgb`) | `#ffc107` | warning text, icons, borders |
| `--color-danger` (+ `-rgb`) | `#ef5350` | danger icons and borders |
| `--color-danger-text` | `#ff8a80` | danger text |
| `--color-danger-fill`, `-hover` | `#c62828`, `#b71c1c` | solid destructive button (white text) |
| `--color-info`, `--color-info-text` | the primary pair | information |
| `--rgb-white`, `--rgb-black` | channels | neutral overlays: `rgba(var(--rgb-white), 0.08)` |

Tinted backgrounds use the channel tokens, for example `rgba(var(--color-success-rgb), 0.1)`.

## Colour tokens (light theme)

Same token names and roles, defined under `:root[data-theme="light"]` in `tokens.css`. The theme switch itself is a later ticket; the values are fixed now and checked for both themes by `tokenContrast.test.ts`. The accent and danger fills (`#0066cc`, `#c62828`, with their hover values) and `--color-on-accent` are shared, because white text passes on them in both themes.

| Token | Dark | Light | Contrast (light) |
|---|---|---|---|
| `--color-bg-dark` (page) | `#1a1a1a` | `#f4f5f7` | n/a |
| `--color-bg-card` | `#242424` | `#ffffff` | n/a |
| `--color-surface-2` / `-3` | `#2a2a2a` / `#323232` | `#f0f2f5` / `#e3e7ed` | n/a |
| `--color-bg-darker` (sunken) | `#0d0d0d` | `#e9ecf1` | n/a |
| `--color-border` | `#3a3a3a` | `#d3d8e0` | decorative |
| `--color-control-border` | `#7a7a7a` | `#707887` | 3.6 to 4.4 : 1 on all surfaces |
| `--color-text-primary` | `#ffffff` | `#14181f` | 14.3 to 17.8 : 1 |
| `--color-text-secondary` | `#b3b3b3` | `#46505e` | 6.6 to 8.2 : 1 |
| `--color-text-tertiary` | `#a0a0a0` | `#566070` | 5.1 to 6.4 : 1 |
| `--color-primary` (lines, icons, fills) | `#4a90d9` | `#2b78d4` | 3.6 to 4.4 : 1 |
| `--color-primary-text`, `--color-focus` | `#8ab8f0` | `#0a58b8` | 5.5 to 6.8 : 1 |
| `--color-success` | `#81c784` | `#1b6e2f` | 5.1 to 6.3 : 1 |
| `--color-warning` | `#ffc107` | `#8a5300` | 5.1 to 6.3 : 1 |
| `--color-danger` (icons, borders) | `#ef5350` | `#c9302c` | 4.3 to 5.3 : 1 |
| `--color-danger-text` | `#ff8a80` | `#b3261e` | 5.3 to 6.5 : 1 |

Rules that differ from a plain inversion:

- Status colours must work as text and as icon on every light surface, so they are dark shades in light mode. A pale green or amber would fail 4.5:1 on white.
- Overlays use `rgba(var(--rgb-ink), a)`: white in dark, near-black in light. `--rgb-white` and `--rgb-black` stay literal (scrims, text on fills).
- Cards get `--elev-card` (a light shadow) in light mode, because the white card on a light page needs a second cue besides the border.
- Native controls (`color-scheme`) follow the theme from `:root`; components do not set `color-scheme` themselves.

## Usage rules

- Text is `--color-text-*`, `--color-primary-text`, `--color-success`, `--color-warning` or `--color-danger-text`. Never `--color-primary` or `--color-accent` as text.
- A state is never shown by colour alone: add an icon, a title or text.
- Every control has a visible focus (`--color-focus`) and a 44 px target.
- Do not add a new colour literal. Add a token here first, with its role and its contrast.

## Deviations from the previously most used value

| Role | Before | Now | Reason |
|---|---|---|---|
| Tertiary text | `#949494` | `#a0a0a0` | 4.23:1 on `--color-surface-3`, now 4.90:1 |
| Primary text on tinted blocks | `#e0e0e0` (alias `--text-primary`, 65 uses) | `#ffffff` (`--color-text-primary`, 117 uses) | the main set was used more; one value |
| Success green | `#4caf50` (12 literals) | `#81c784` (token, 28 uses) | the token was used more; both pass |
| Warning amber | nine literals (`#ffd54f`, `#f5c542`, `#e8a92b`, `#ffb74d`, `#ff9800`, `#fbbf24`, `#fcd34d`, `#fde68a`, `#92400e`) | `#ffc107` (token, 17 uses) | one value; `#92400e` as text on the dark banner was about 2:1 |
| Danger | `#f44336` and `#ef5350` literals | `#ef5350` (icons, borders), `#ff8a80` (text) | one value per role |
| Divider and skeleton greys | `#2c2c2c`, `#2f2f2f`, `#383838`, `#8c8c8c` | surface and control-border tokens | one grey per role |
| Blue literals | `#64b5f6`, `rgba(33, 150, 243, a)` | primary tokens | Material blue is not part of the palette |
| Gold highlight (About) | two literals | `--color-gold`, `--color-gold-dark` | decorative, named once |

## Type, spacing, radius and motion

| Group | Tokens | Rule |
|---|---|---|
| Text sizes | `--fs-xs` 12, `--fs-small` and `--fs-md` 14, `--fs-body` and `--fs-lg` 16, `--fs-h3` and `--fs-xl` 18, `--fs-h2` 20, `--fs-2xl` and `--fs-h1` 26, `--fs-display-sm` 30 | six text sizes; the older names stay and share these values. Display sizes above 30 px (404 and wizard hero glyphs) are the only literal sizes left |
| Spacing | `--space-xs` 4, `-sm` 8, `-12` 12, `-md` 16, `-20` 20, `-lg` 24, `-xl` 32, `-2xl` 48 | a px value that has a token is never written as a literal; odd optical values (1, 2, 3, 6, 10, 14, 40 px) remain literals |
| Radius | `--border-radius-xs` 4, `-sm` 8, `-md` 12, `-lg` 16, `-xl` 20, `-pill` 999 | `50%` stays for circles |
| Motion | `--motion-base`, `--motion-slow` | every stylesheet with a transition or animation handles `prefers-reduced-motion`; loading spinners keep a slow spin as a cue |

Shade changes of the text sizes: 13 to 14, 15 to 16, 17 to 18, 24 to 26, 22 to 20, 11 to 12, 28 and 34 to 30 px.

## Focus

The global ring is `--color-focus`. `outline: none` is only used where another visible indicator exists: `.app-main` and `.wizard-step-title` (programmatic focus targets), `.vs-track` (the slider container shows the ring) and `.lic-name` (the whole row shows the ring).

## Component exceptions

Buttons that are not plain `.btn` variants on purpose: `dne-btn` (inline name editor trigger), `ssh-copy-btn` (icon segment inside a command box), `toast-action` (inherits the toast colour), `verification-skip-btn` (wrapping ghost button), `inline-link-button` (text link that is a button). Layout hooks such as `.hosts-modify-btn` stay as selectors for tests, but carry no styling that `.btn-lg` and `.btn-block` already provide.
