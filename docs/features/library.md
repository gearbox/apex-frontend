# Library

Scope: Library assets, queries, actions, and jobs.

### Pagination

Cursor-based: `{ items, limit, has_more, next_cursor }` — no `total` field.

## Content Deletion

Users can permanently delete outputs and uploads as Library assets.

### Backend Endpoint

`DELETE /v1/library/assets/{asset_ref}` deletes a Library asset; its generated operation is `V1LibraryAssetsAssetRefDeleteAsset`.

### Unified Mutation

`deleteAssetMutationOptions(queryClient)` in `src/lib/queries/library.ts` handles deletion. On success it removes the asset from cached Library list pages, then invalidates `libraryKeys.all`, `storageKeys.all`, `['jobs']`, and `['user']`.

### UX Entry Points

| Surface                 | Interaction                | Scope                                   |
| ----------------------- | -------------------------- | --------------------------------------- |
| **AssetCard** (mobile)  | Swipe left → Delete action | Parent opens confirmation dialog        |
| **AssetCard** (desktop) | Right-click context menu   | Offers Delete when the asset allows it  |
| **AssetDetailsSheet**   | Trash button               | Confirms then deletes the current asset |

### Shared Components

- **`ConfirmDeleteModal`** — confirmation UI; the parent owns the mutation.
- **`SwipeToDelete`** — uses touch events and only wraps an item when its caller enables deletion.
- **`ContextMenu`** — handles desktop right-click menus and keeps them within the viewport.

## In-flight jobs

`isInFlight` classifies pending, queued and running jobs. They offer no Delete action.
Every failed optimistic deletion restores the row; `job_in_progress` displays the backend
message as a warning. See the [contract](https://github.com/gearbox/apex/blob/master/docs/contracts/wan-video-contract.md).
