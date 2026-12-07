# Browser editor verification

Verified in the development workspace on December 7, 2026 using Node 24.22.3
and FFmpeg/ffprobe 7.1.5. Media fixtures are synthetic; no personal footage or
transcripts were uploaded or committed.

- The full `npm test` suite passed (25 tests, none skipped in this environment).
- `npm run check`, JavaScript syntax checks and `git diff --check` passed.
- Planning checks cover source in/out ranges, ordering, overlapping transitions,
  multi-clip rounding against narration length, insufficient footage, clipped
  narration prevention and narrow interpretation of supported edit notes.
- API checks cover saved projects, invalid uploads, mutation tokens, origin/host
  restrictions, video byte ranges and interrupted-render recovery.
- Actual FFmpeg integration covers landscape plus portrait footage, a silent
  source, crossfades, separate voiceover with a start offset, short looping music,
  ducking, optional SRT burn-in when libass is present, MP4 export, clean-cut
  concatenation, cancellation and unchanged earlier versions.
- Render tests verify video/audio streams, output size/duration, source order via
  sampled frame colors, narration presence in the scheduled window via tone
  energy, and byte-for-byte preservation of the original upload.
- A separate DOM integration run exercised the real screen event handlers
  against the HTTP server: project dialog, batch upload, move/remove/restore,
  audio tracks, autosave, note interpretation, voiceover-fit render, version
  history and MP4 download.

## Verification limits

The headless Playwright smoke script is included as `npm run test:editor-ui`.
It could not complete here: the system Chromium wrapper had no executable and
the browser download endpoint was unavailable. Browser visual layout, native
playback and mobile overflow checks therefore remain unverified; passing DOM
or encoding checks does not prove them. Run that smoke script on a machine with
a usable Chromium/Chrome installation.

The Mac launcher was syntax-checked; it was not executed on macOS. The Codespaces
dev-container configuration has not been built on GitHub in this verification
run. Confirm those launch paths on the target machine and review the first real
draft before sharing it.
