# Cast

Scope: `src/lib/queries/studioCast.ts`, `src/lib/studio/cast/`, `src/lib/components/studio/cast/`, the cast routes, and `docs/contracts/studio-contract.md` §14 Cast.

A cast member is a person or character with optional appearance and description text. Its labelled
references point to images in the Library and hold those assets against retention and deletion.
Removing a reference or deleting a member releases its holds. Every successful hold-changing write
invalidates Library asset metadata so the Library's held state stays current, even while another
write for the member is queued.

Reference label suggestions and the numbered default use the user's locale; a saved label is user
text and is stored as written.

References can be attached from the Library or from a device. Device files upload first and then
attach; after an attach failure, another submit with that same file reuses its upload and uses the
current label or replace mode. A library attach never shows an upload-retained note. Back and a new
source selection clear the attempt. The sheet stays inert while uploading or attaching. Reference
positions are dense and owned by the server; reorder builds its full permutation from the cached
member when the request runs.

Writes to one member share its mutation scope. Successful responses merge into the member cache,
then the member and cast list reconcile after the last queued write settles. The performer link is an
immediate patch containing only `performer_cast_member_id` in the artist scope. Creating a performer
for an artist creates the member and then links it; a retry after link failure patches only the
artist. Changing `performer_for` starts a fresh create form and draft for the new route context.
Deletion is refused while an artist names the member, and the client never unlinks it automatically.

Looks are name-ordered subsets of a member's references and share that member scope. Empty looks
remain visible after their last reference is removed, but the UI never creates or saves an empty
look. Edits send only the fields that differ from the cached look at submit, never from the copy
the sheet opened with, with selected references in position order. The sheet notes when the look
changed elsewhere and locks if the look was deleted. Holder queries live under the `cast` key
prefix, so cast reconciliation refreshes the Library's holder lists.

The artwork and reference sheets share `LibraryImageSource` for image-only library paging. Its next
page failure waits for an explicit Retry tap; it does not restart the request by itself.

## Tests that guard this

- `src/lib/navigation/destinations.test.ts`
- `src/lib/studio/cast/referenceLabels.test.ts`
- `src/lib/studio/cast/castCover.test.ts`
- `src/lib/studio/cast/referenceFlow.test.ts`
- `src/lib/studio/cast/createPerformerFlow.test.ts`
- `src/lib/studio/castErrors.test.ts`
- `src/lib/queries/studioCast.test.ts`
- `src/mocks/handlers/studio-cast.test.ts`
- `src/lib/components/studio/cast/ArtistsCastSwitch.test.ts`
- `src/lib/components/studio/cast/CastMemberForm.test.ts`
- `src/lib/components/studio/cast/CastNewPage.test.ts`
- `src/lib/components/studio/cast/AddReferenceSheet.test.ts`
- `src/lib/components/studio/cast/CastReferenceGrid.test.ts`
- `src/lib/components/studio/cast/LookSheet.test.ts`
- `src/lib/components/studio/cast/CastLooksSection.test.ts`
- `src/lib/components/studio/cast/ArtistPerformerSection.test.ts`
- `src/lib/components/studio/cast/DeleteCastMemberDialog.test.ts`
- `src/routes/(app)/(shell)/app/cast/cast-index.test.ts`
- `src/routes/(app)/(shell)/app/artists/artists-index.test.ts`
- `src/routes/(app)/(shell)/app/cast/cast-new.test.ts`
- `src/routes/(app)/(shell)/app/cast/[id]/cast-member-page.test.ts`
- `tests/e2e/cast/cast.spec.ts`
