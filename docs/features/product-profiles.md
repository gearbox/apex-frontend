# Product profiles

Scope: `src/lib/product/`, `src/lib/navigation/`, and shared shell components that resolve product behavior.

A product profile describes the home route, default theme, and navigation used by the shared app
shell. The `productProfile` store resolves the product from the public product-info endpoint. Until
it loads, or if the request fails, the validated build product (`VITE_PRODUCT_ID`, default `vex`)
supplies the profile. An unknown runtime ID is reported once and falls back to the build product.

To add a destination, add its route to `ROUTES`, labels, icon and active matching to
`NAV_DESTINATIONS`, then reference its destination ID in the appropriate profile navigation slots.
Labels are functions so they reflect the current locale. The Library mobile slot is a special
compound control; role- and legal-dependent entries remain in shell components.

To vary behavior by product, add a typed field to `ProductProfile` and set it for every profile.
ESLint blocks product ID comparisons and switch cases outside `src/lib/product/` (tests and
`src/mocks/` are exempt). Theme defaults are applied in memory and never overwrite a stored user
choice. User-facing copy names the product from the profile; 'Apex' appears only in admin strings
(`admin_*` keys).

Destinations can declare a runtime capability requirement in `NAV_DESTINATIONS`. The shared
navigation resolver removes those destinations until the capability probe reports `available`,
while preserving fixed mobile slots such as Library and More. Probe failures become `unreachable`
after one delayed retry; gated destinations stay hidden until a user retries successfully. The
Artists destination requires Studio, so it appears for Synthara only when the Studio API is
available. Vex does not probe Studio during startup because its profile has no Studio destination.

## Tests that guard this

- `src/lib/product/profiles.test.ts`
- `src/lib/stores/product.test.ts`
- `src/lib/navigation/resolved.test.ts`
- `tests/unit/product-manifests.test.ts`
- `tests/unit/product-brand-assets.test.ts`
