# Create and generation

Scope: `src/lib/components/create/`, `src/lib/stores/generation.ts`, generation prefill and Create routes.

## Generation drafts

`generationStore.sourceMedia` is the ordered source draft. Picker selections use unique asset refs and
preserve insertion order. A selection copies provenance prompt text only into a blank draft's first
source. The picker stays available until the model-advertised source limit is reached. Source actions
resolve a capable model before writing the draft; ResultsPanel's **Use as I2I input** action uses the
current model and stays on the Create page.

Submit and save state follow `U1`–`U5`.

## Layout

On mobile, Create uses a single column with a sticky bottom bar for Generate and the cost preview.
On desktop, a 400 px control panel sits left of the results. The "Choose from library" picker is a
bottom sheet below 768 px and a centered modal at 768 px and above.

## Media picker

The Uploads and Generated tabs use `libraryListInfiniteQueryOptions()` from
`src/lib/queries/library.ts`, with `source: 'upload'` and `source: 'output'`. The selected asset is
added to the ordered `sourceMedia` draft with its `upload:<id>` or `output:<id>` reference and source
label. Upload and generated assets are fetched as cursor pages.

## Video generation and sources

Create resolves video limits from live discovery, the selected mode, and source metadata. Video
aspect ratio, audio, prompt expansion, and bounded seed have separate draft fields. Anchored modes
omit aspect ratio; unsupported and null parameters are omitted.

Picker items and draft submission share `sourceMediaLimitViolation`. New uploads preflight the
20 MiB `MAX_UPLOAD_BYTES` app cap, kept in sync with backend `MAX_UPLOAD_SIZE_MB`; the effective
file limit is the lower of the app cap and the model's advertised cap. Source snapshots retain
`MediaOriginal`. Unavailable sources take precedence over limits, and missing metadata defers to the
backend.

Reference chips insert exact `Image N` tokens at the remembered cursor. Removing a reference row
replaces that row's references with `[removed image]` and renumbers later exact tokens. Removed
markers and out-of-range references block Generate until fixed. There is no reorder or Library R2V
entry. See the [Wan video contract](https://github.com/gearbox/apex/blob/master/docs/contracts/wan-video-contract.md).

## Tests that guard this

- `src/lib/services/generationPrefill.test.ts`
- `src/lib/components/create/SourceMediaInput.test.ts`
- `src/lib/components/create/MediaPickerModal.test.ts`
- `src/lib/components/create/ResultsPanel.test.ts`
- `tests/e2e/create/image-picker.spec.ts`
- `tests/e2e/create/wan.spec.ts`
