# Library

Scope: `src/lib/components/library/`, `src/lib/queries/library.ts`, Library routes and the Create media picker.

## Paging and queries

Library asset lists use cursor pages shaped as `{ items, limit, has_more, next_cursor }`; there is no
total. The Image Picker reads Uploads and Generated assets through
`libraryListInfiniteQueryOptions()` with `source: 'upload'` or `source: 'output'`.

## Asset deletion

`DELETE /v1/library/assets/{asset_ref}` deletes a Library asset. `deleteAssetMutationOptions()`
removes it from cached Library list pages, then invalidates `libraryKeys.all`, `storageKeys.all`,
`['jobs']`, and `['user']`.

`AssetCard` offers swipe-to-delete on mobile and a right-click context menu on desktop when the
asset allows deletion. `AssetDetailsSheet` and the Create `MediaPickerModal` also delete eligible
uploads. In the picker, desktop uses a hover trash button and mobile uses a 500 ms long press; each
opens a confirmation dialog. `ConfirmDeleteModal` leaves mutation ownership with its parent.
`SwipeToDelete` uses touch events and is disabled by its caller when deletion is unavailable.
`ContextMenu` handles desktop right-click menus and keeps them within the viewport.
Held images name their cast holders in the details sheet when Studio is available; after an
`asset_held` delete error, the sheet refreshes that asset's detail so its current held state appears.

## In-flight jobs

`isInFlight` classifies pending, queued and running jobs; they offer no Delete action. Every failed
optimistic deletion restores the row. `job_in_progress` displays the backend message as a warning.
See the [Wan video contract](https://github.com/gearbox/apex/blob/master/docs/contracts/wan-video-contract.md).

## Tests that guard this

- `src/lib/queries/library.test.ts`
- `src/lib/components/library/AssetCard.test.ts`
- `src/lib/components/library/AssetDetailsSheet.test.ts`
- `src/lib/components/library/CastHoldersList.test.ts`
- `src/lib/library/deleteErrors.test.ts`
- `src/routes/(app)/(shell)/app/library/library-page.test.ts`
- `src/lib/queries/jobs.test.ts`
- `tests/e2e/library/library.spec.ts`
