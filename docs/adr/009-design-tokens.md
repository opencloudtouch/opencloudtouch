# ADR 009 — One design token file with a "most used wins, principles win over frequency" rule

**Date**: 2026-12-01  
**Status**: Accepted  
**Deciders**: OpenCloudTouch maintainers

---

## Context

The UI grew component by component. Two token sets with different values for the same role (the main set and a wizard alias set), several blues, nine ambers and about 190 colour literals in stylesheets made pages look different and made a second theme unsafe to add.

## Decision

1. Colours, type, spacing, radius, elevation and motion are defined in `apps/frontend/src/ui/tokens.css` only. Colour literals are allowed nowhere else; a unit test enforces it.
2. The main `--color-*` names stay; the wizard alias names are removed.
3. When values compete, the one used most becomes the standard, because users are used to it. A design principle (WCAG 2.2 AA, the UI quality checklist) wins over frequency; every such deviation is listed in `docs/DESIGN_TOKENS.md`.
4. The contrast of every documented text, control and focus pair is checked by a unit test against the real token values.

## Consequences

- A new colour needs a token with a role and a contrast entry first.
- Small shade changes were accepted where two values competed (listed in the deviation table).
- The light theme can define the same token names in a second block instead of touching component styles.
