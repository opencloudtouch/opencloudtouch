# Catalog preview

Self-contained HTML preview of the component library in `src/ui`: real CSS, interactive demos, a viewport-width switch (320 / 390 / 768 / 1280 px or free) and three screen mockups.

```
npm run catalog:preview   # writes .catalog-preview/catalog.html (git-ignored)
```

Open the file in a browser. Rebuild after changing `src/ui/*.css`.

- `shell.html`: page shell (navigation, width controls, iframe host)
- `demos.html`: one `<!--DEMO:id-->` block per section; copy the markup from the components in `src/ui`
- `runtime.js`: small script injected into every demo (chips, tabs, dialogs, validation)

The demo markup is hand-written, so a new component or a changed class name must be mirrored in `demos.html`. The in-app reference page (`npm run dev`, `/catalog.html`) stays the source of truth.
