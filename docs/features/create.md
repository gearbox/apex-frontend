# Create and generation

Scope: Create UI, generation state, and video inputs.

### Create Page

- **Mobile:** Single-column scroll. Sticky bottom bar with Generate button + cost preview.
- **Desktop:** Side-by-side: left panel (400px) with controls, right panel with results.

## Re-Generate Workflow

Generated images can be reused as I2I sources from the ResultsPanel or Library.

### ResultsPanel — "Use as I2I input" Hover Action

Each image output thumbnail in the ResultsPanel has a third hover action button (Repeat2 icon) that:

1. Calls `prefillSourceForGeneration` with the current model, I2I mode, and an ordered `output:<id>` source draft

The user stays on the Create page, and the selected image appears in the source-media draft.

### SourceMediaInput — External Source Sync

`SourceMediaInput.svelte` renders canonical `$generationStore.sourceMedia` directly. Source-prefill actions resolve a capable model before writing this ordered draft state.

## Image Picker

The Image Picker lets users select a previously uploaded or generated image as the source for I2I / I2V / FLF2V generations, eliminating the download/re-upload friction.

### Entry Point

Triggered from `SourceMediaInput.svelte` via a **"Choose from library"** button. Opens as a bottom sheet on mobile (`< 768px`) or a centered modal on desktop (`≥ 768px`).

### Tabs

| Tab           | Endpoint                                                | Key field                          |
| ------------- | ------------------------------------------------------- | ---------------------------------- |
| **Uploads**   | `libraryListInfiniteQueryOptions({ source: 'upload' })` | asset ref → ordered `source_media` |
| **Generated** | `libraryListInfiniteQueryOptions({ source: 'output' })` | asset ref → ordered `source_media` |

### Selection Behaviour

The picker emits a `MediaPickerSelection` (`assetRef`, `mediaType`, `previewUrl`, `prompt?`) to `SourceMediaInput.svelte`, which then updates the store:

- **Upload selected** → appends an `upload:<id>` draft item and labels it "From uploads"
- **Generated selected** → appends an `output:<id>` draft item and labels it "From generated"
- Draft refs are unique and preserve their insertion order; a selection only copies provenance prompt text for a blank draft's first source
- The picker remains available until the model-advertised source-media maximum is reached

### Store Fields (GenerationState)

| Field         | Type                 | Purpose                           |
| ------------- | -------------------- | --------------------------------- |
| `sourceMedia` | `SourceMediaDraft[]` | canonical ordered request sources |

### Query Layer

The picker reads uploads and generated assets through `libraryListInfiniteQueryOptions()` in `src/lib/queries/library.ts`.

## Video parameters (discovery-driven)

Create uses `videoLimits` over live discovery, the resolved mode, and source metadata.
Video aspect ratio, audio, prompt expansion and bounded seed have separate draft fields;
anchored modes omit the ratio and unsupported/null parameters are omitted. See the canonical
[Wan video contract](https://github.com/gearbox/apex/blob/master/docs/contracts/wan-video-contract.md).

## Source limits

Picker items and draft submission share `sourceMediaLimitViolation`. New uploads also preflight the
shared 20 MiB `MAX_UPLOAD_BYTES` app cap, which mirrors the backend `MAX_UPLOAD_SIZE_MB` setting;
keep them in sync until the backend publishes the limit. The effective file limit is the lower of
the app cap and the model's advertised cap. Source snapshots retain `MediaOriginal`; unavailable
sources take precedence over limits and missing metadata defers to the backend. Discovery owns
model limits: [contract](https://github.com/gearbox/apex/blob/master/docs/contracts/wan-video-contract.md).

## R2V prompt tokens

Reference chips insert exact `Image N` tokens at the remembered cursor. Generic-row removal
replaces references to that row with `[removed image]` and renumbers subsequent exact tokens.
Removed markers and out-of-range references block Generate until the prompt is fixed. There is no
reorder or Library R2V entry. See the
[contract](https://github.com/gearbox/apex/blob/master/docs/contracts/wan-video-contract.md).

