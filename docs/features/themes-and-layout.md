# Themes and layout

Scope: Themes, navigation, layout, and responsive app surfaces.

## Theme System

### Two Named Themes × Light/Dark Variants

| Theme     | Light accent       | Dark accent        | Vibe             |
| --------- | ------------------ | ------------------ | ---------------- |
| **Slate** | `#b45309` (amber)  | `#d97706` (amber)  | Warm earth tones |
| **Frost** | `#6366f1` (indigo) | `#818cf8` (indigo) | Cool blue tones  |

Each theme defines 14 color tokens: `bg`, `surface`, `surfaceHover`, `border`, `borderActive`, `text`, `textMuted`, `textDim`, `accent`, `accentDim`, `accentGlow`, `success`, `warning`, `danger`.

### Storage

Persisted in `localStorage` key `apex-theme-prefs`:

```json
{ "theme": "slate", "mode": "dark" }
```

### Application

`@theme` in `src/app.css` maps Tailwind colour utilities to the `--apex-*` variables that the theme store sets on `<body>`.

### Mode Resolution

- `"light"` → use `themes[name].light`
- `"dark"` → use `themes[name].dark`
- `"system"` → check `window.matchMedia('(prefers-color-scheme: dark)')`, listen for changes

## Responsive Layout

### Breakpoints

| Width     | Layout                                             |
| --------- | -------------------------------------------------- |
| `< 768px` | Mobile: bottom tab bar + full-width content        |
| `≥ 768px` | Desktop: collapsible sidebar + side-by-side panels |

Retina devices report CSS logical pixels (iPhone 15 Pro = 393px → hits mobile layout).

### Mobile Navigation

Destinations come from the registry in `src/lib/navigation/destinations.ts`, gated by product capabilities.

Includes `env(safe-area-inset-bottom)` for iPhone home indicator.

### Desktop Sidebar

Collapsible: 220px expanded ↔ 60px icon-only. All nav items visible. Collapse state in `localStorage`.

