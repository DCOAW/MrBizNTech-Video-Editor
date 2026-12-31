# Rapid Edit and watched brand folders

Start the [local browser editor](BROWSER-EDITOR.md) with `./Start-Editor.command` or `npm start`. Run `npm run editor:check` to check FFmpeg and ffprobe. Local automatic captions use the Whisper CLI on PATH with the English base model on CPU. The first run may download model weights. For a clip without speech, turn off captions, fillers, pauses and zooms. You can also import SRT or WebVTT in Captions before running Rapid Edit.

## Try a recording

1. Create a project and upload the recording. For several scenes in one edit, upload them together and use the normal SC01, SC02 ordering.
2. In Rapid Edit, choose Quick Reel, Executive Insight, Street Interview, YouTube Commentary, Podcast, Community Impact or Product Demo. Choose **Customize** to save a reusable copy with your series, format, speech source, style and editing preferences. Street Interview is a regular timeline preset. Projects in the separate interview mode still use Render interview.
3. Click **Create review draft**. Rapid Edit prepares previews, reuses existing captions or transcribes speech when requested, applies the enabled edits and submits a draft to Review. It uses the normal version history. It never publishes.
4. Check the cuts, captions, branding and framing. Adjust in Captions or Layout. **Undo rapid edit** restores the last pre-draft settings while the timeline is unchanged. It keeps rendered versions. Once you change the timeline, adjust individual cuts manually.
5. Choose final quality and render the approved version through the usual export controls.

![Rapid Edit on a synthetic test clip](images/rapid-workspace.jpg)

A linked series supplies its brand and episode defaults when making a new episode. Select the series explicitly, as a template name alone does not attach a brand. Existing episodes retain their layout and series. Choose **Keep current branding** for projects with custom graphics. Existing caption tracks take priority over new styles. Turning a suggestion off leaves existing edits in place.

Filler cuts need measured word times. Transcript zooms require cues. Pause detection trims qualifying silences of at least 1.2 seconds with 160 ms of breathing room at each edge and skips overlapping speech. Review repeated takes in the section remover. Always check that edits preserve meaning.

## Set up hands-free imports

1. Open **Templates & folders**. Choose a starter, give the copy a name and select a series and brand.
2. Enter a relative path such as `DNY/AI-Sales`, `OAW/Impact` or `MrBizNTech`. Leave the field empty for manual use. Pick one template per folder. **Save copy** needs a different or blank folder.
3. Optionally enable **Create a draft after each import** and use camera sound. Otherwise the recording opens with its assigned template ready for a manual draft. For voiceovers, import first and add the separate audio before running Rapid Edit.
4. Save. Drop a completed file into the displayed folder, for example `~/HerkEdits/Inbox/DNY/AI-Sales`. Each recording becomes one project. Watch **Templates & folders** for recent imports and errors. Open the project and check Review for render status.

![A watched session configured for synthetic footage](images/rapid-templates.jpg)

**Saving starts scanning existing files too.** Use a dedicated local folder. The editor server must be running. Set `HERK_INBOX` before launch to change the root. Clear the folder and save, delete the template or stop the server to stop watching. These actions leave projects and originals intact.

Only direct, non-hidden MP4, MOV, M4V, WebM and MKV files are considered. Symlinks are skipped. The scanner checks every five seconds for three stable observations, validates media and verifies the copied bytes before import. For slow transfers, copy to a temporary extension and rename when complete. A long pause during a copy can look like a finished file. Invalid files retry after a minute. If automatic editing fails, fix the issue and run **Create review draft** on the imported project.

Identical bytes in the same folder are skipped across renames and restarts, even if you delete the project. Use manual upload for an intentional repeat. Each imported recording occupies project storage in addition to the inbox original. Move processed originals elsewhere if desired.

![Reviewing the resulting draft and version history](images/rapid-review.jpg)

## Local storage and performance

- Recording templates and duplicate receipts live in `recording-templates.json` and `inbox-receipts.json` under the editor data directory. Existing projects need no migration.
- Each project keeps private timed transcript JSON in `speech-cache/`. Captions, section scans, interviews and Smart Clipper can reuse the same normalized speech waveform and model version within that project. Changes to audio invalidate reuse. Regrouping captions does not. Recognition uses one shared prompt-free configuration. Whisper can omit fillers.
- Large uploads, watched imports and Rapid Edit prepare H.264 editing copies under `proxies/`, one encoder at a time, up to 960 by 540 or 540 by 960 at 30 fps. Reopen the preview to pick up a newly finished proxy. Playback falls back to the source. Draft and final renders read the original project media.
- To clear derived files, stop the editor and remove only the project's `speech-cache/` or `proxies/` directory. Keep media, project JSON, receipts and renders. Restart and run Rapid Edit again to rebuild as needed.

## Verification

Run `npm run test:editor` for API, cache, watched-folder and FFmpeg regression coverage. The timed transcription integration uses a local test double. Run `npm run test:rapid-ui` with Playwright Chromium installed or set `CHROMIUM_PATH` to a compatible browser. For an on-device check, record a short spoken clip with a pause, enable automatic drafts, verify the first transcript and review, then rename the inbox file and restart. Confirm a single project remains, a second draft reuses the transcript, and final export has the selected full dimensions.
