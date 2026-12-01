# OpenCloudTouch UI module

Reusable React components, styles and tokens. This folder has no imports from the rest of the app (a unit test enforces it), so it can be
moved into its own package without changes.

```tsx
import "./ui/tokens.css"; // once, first
import { Button, Alert, Field, TextInput } from "./ui"; // pulls in the component styles

<Alert variant="success" title="Saved">Settings were stored.</Alert>
<Field label="Name"><TextInput /></Field>
<Button variant="primary" loading={busy}>Save</Button>
```

| File                                            | Content                                                                                                                                                                                                                                                     |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tokens.css`                                    | the only place for colours, sizes, spacing, radius, motion                                                                                                                                                                                                  |
| `base.css`, `ui.css`, `modal.css`, `styles.css` | component styles (`styles.css` loads base and ui)                                                                                                                                                                                                           |
| `index.ts`                                      | public API; import from here                                                                                                                                                                                                                                |
| `*.tsx`                                         | components: Button, IconButton, Spinner, Alert, Badge, Chip, Field and inputs, Checkbox, Switch, RadioGroup, Slider, Tabs, Disclosure, Link, Table, StateBox, ProgressBar, Card, Heading, Text, Stack, Divider, Code, VisuallyHidden, Skeleton, Modal, Icon |

Rules: no data fetching, routing or i18n inside components (text comes in as props or children); every control is a native element with a
visible focus, a 44 px target and an accessible name. Overview and usage rules: `docs/COMPONENT_CATALOG.md`. Visual reference:
`npm run dev`, then `/catalog.html`.
