# Themes and layout

Scope: `src/lib/themes/`, theme and UI stores, `src/app.css`, navigation, and layout components.

## Theme state

The theme registry has three named themes: `slate`, `frost`, and `nocturne`, each with light and
dark variants. Each theme supplies 14 color tokens. The preference store uses `apex-theme-prefs`
and supports `light`, `dark`, and `system`; a product default is applied only when the user has no
saved preference.

`@theme` in `src/app.css` maps Tailwind color utilities to `--apex-*` variables. `initTheme()`
applies the selected colors and display font to `document.documentElement` (`<html>`), and follows
system color-scheme changes when mode is `system`.

## Navigation and responsive layout

Navigation destinations and active matching come from `src/lib/navigation/destinations.ts`.
Product profiles choose navigation slots; destinations with capability requirements stay hidden
until the capability is available. Labels are localized functions. Library's mobile slot is a
compound control; role- and legal-dependent entries remain in shell components.
The Artists destination is also active on Cast pages, matched by path segment.

The mobile/desktop breakpoint is `md` at 768 CSS pixels. Safe-area requirements and responsive
dialog behavior follow `U6`.

## Tests that guard this

- `src/lib/themes/themes.test.ts`
- `src/lib/stores/theme.test.ts`
- `src/lib/navigation/resolved.test.ts`
- `src/lib/components/layout/MobileBottomTabs.test.ts`
- `src/lib/components/layout/DesktopSidebar.test.ts`
