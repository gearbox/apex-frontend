# Track audio

Track audio versions are uploaded from the Studio track page. The add sheet captures the current plan and lyrics pair when it opens, then runs the upload, attach, and optional make-current steps through a page-owned flow keyed by user and track. Closing the sheet leaves an in-flight upload running; Cancel aborts it while the upload is active.

The flow has `idle`, `uploading`, `attaching`, `setting_current`, `attach_failed`, and `done` phases. If attach fails, the uploaded asset reference and request snapshot stay in the flow. **Try again** retries only the attach request, so the file is never uploaded twice. If making the new version current fails, the attached version remains successful and the UI reports the current-selection error separately.

Audio writes and document writes use the same per-track mutation scope. Audio versions are loaded newest first in cursor pages, and cache updates merge into the existing pages. The current version and the library details view use the full waveform player. Version rows use compact players that do not fetch peaks or preload audio until playback starts.
