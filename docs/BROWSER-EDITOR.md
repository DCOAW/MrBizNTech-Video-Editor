# Run MrBizNTech Editor on your Mac or in a browser

The browser editor is a working single-user assembly tool. It accepts batches of
raw video, music and recorded voiceover; lets you set order, in/out points,
framing, transitions and volume; then renders a synced MP4 for review/download.
Everything runs on the computer hosting the editor. No AI or generation API key
is needed. The original HyperFrames workflows remain available separately.

For one-click review drafts, recording templates and local brand inboxes, see the [Rapid Edit guide](RAPID-EDIT.md).

For footage positioning, DNY layouts and social guides, see the [canvas layout guide](CANVAS-LAYOUT.md).

To add reusable headers, footers, timed logos, headlines and CTAs, open the [branded content studio guide](BRANDED-CONTENT.md).

For local-first segmentation, hook variations, review and batch exports, see the [Smart Clipper draft guide](SMART-CLIPPER.md).

## Mac: first launch

Install Node.js 22+ and FFmpeg (which includes ffprobe). With
[Homebrew](https://brew.sh/) installed:

```sh
brew install node ffmpeg
git clone https://github.com/DCOAW/MrBizNTech-Video-Editor.git
cd MrBizNTech-Video-Editor
./Start-Editor.command --setup
```

If you already installed dependencies, skip setup. After updating your checkout,
double-click **Start-Editor.command** at the top of the repo or run
`./Start-Editor.command` in Terminal. The old `scripts/Start-Editor.command`
shortcut still works. If a ZIP download lost the executable bit, use
`chmod +x Start-Editor.command` once.

| Command | Result |
| --- | --- |
| `./Start-Editor.command` | Check local tools and run `npm start` to open the browser |
| `./Start-Editor.command --check` | Print FFmpeg, ffprobe, filters and Canvas font diagnostics, then exit |
| `./Start-Editor.command --no-open` | Run `npm run editor` without opening a browser |
| `./Start-Editor.command --dev` | Run `npm run dev` with file watching |
| `./Start-Editor.command --setup` | Reinstall production dependencies with `npm ci --omit=dev`, then check and start |

Setup replaces `node_modules`. Use `npm ci` instead if you also use HyperFrames,
Playwright or development tools. Normal launches leave installed packages alone.
The launcher finds Homebrew's `ffmpeg-full` under `/usr/local` or `/opt/homebrew`
and optional Whisper in `~/.herk-whisper/bin`. These PATH changes last only
for this launch. Look for `drawtext` set to `true` for timed overlays and
`series.ok` set to `true` for styled captions. Whisper is optional for imported
subtitles and manually written captions.

Open **http://localhost:4173** if needed. Keep Terminal open while editing or
rendering. Press **Control+C** to stop. Use `PORT=4174 ./Start-Editor.command`
if the default port is busy. The original `npm start` and `npm run editor` still work.

## Browser: GitHub Codespaces

1. Open your fork on GitHub and select the branch containing this change (or
   `main` after it is merged).
2. Choose **Code → Codespaces → Create codespace**. Use this repository's
   `MrBizNTech Video Editor` dev-container configuration.
3. Wait for post-creation setup to finish. It installs FFmpeg and npm dependencies.
4. In the Codespaces terminal, run `npm start`.
5. Open port **4173** in the **Ports** panel or its launch notification.
6. Keep the forwarded port **private**. Access it while signed into your GitHub
   account. Stop the codespace when finished to conserve compute usage.

The Node server still performs the render; this is not a browser-only WebAssembly
app. A static GitHub Pages deployment cannot run it. Codespaces setup has been
provided as configuration; the container itself must build on GitHub. Its compute
and storage quotas/billing are separate from this repository. Uploaded podcasts
and intermediate renders consume disk space. Download important sources and
outputs before deleting a codespace; private media is deliberately not in Git.

## Your editing process

1. **New project:** give the story a name.
2. **Footage:** upload multiple clips. Drag them or use the up/down arrows to set
   order. Enter in/out points in seconds if needed. Removing a clip removes it
   from the sequence, not from the source library; you can restore it later.
   Use **Add B-roll** below the sequence for optional cutaways.
3. **Sound:** upload optional background music and recorded voiceover. Adjust
   levels and narration start time. Original clip audio is retained at 100% by
   default; set it to 0% for a narration-only montage. Music ducking lowers the
   bed under the audible speech mix. Short music tracks loop and fade at the
   beginning/end. Previously uploaded tracks can be selected again.
4. **Edit:** choose an assembly mode, output frame, framing, transition and quality.
   Draft outputs are 540×960 / 960×540 / 540×540 / 544×680. Full HD outputs are
   1080×1920 / 1920×1080 / 1080×1080 / 1080×1350, all at 30fps.
5. **Captions:** Generate, import or add caption groups. Style the text and optionally add a persistent brand logo.
6. **Preview edit plan:** check the planned length, tracks, applied notes and
   warnings before rendering. Transition overlap shortens a joined sequence.
7. **Generate draft:** watch actual render stages and progress. One worker runs
   jobs in order. You can cancel a queued/running draft.
8. **Review:** play and scrub the encoded MP4, then download it. Check speech,
   joins, frame boundaries and captions before sharing.
9. **Revise:** add or replace music/narration or change settings and generate a new
   draft. Each version snapshots its inputs/settings. Existing versions remain
   unchanged. A running job uses the snapshot from when it started.

### Assembly modes

| Mode | What it does |
| --- | --- |
| Join selected clips | Keeps the selected in/out ranges in your chosen order. |
| Fit voiceover | Uses narration length plus its start offset as the target. Trims each selected clip proportionally from its in point. |
| Fit target length | Trims selected clips proportionally to the requested total duration. |

Fit modes require enough footage including transition overlap. The editor asks
you to shorten the target or add clips when necessary. It does not repeat video,
invent scenes or change speech speed to fill gaps. Narration that would be cut
off is rejected. Fit mode is a timing tool, not semantic highlight selection.

### Transition directions

The note field recognizes **clean cuts**, **hard cuts**, **soft crossfades**,
**dissolve**, **wipe left**, **slide left**, **mute original audio** and
**lower music**. One transition type applies to every join. Multiple transition
styles in a note leave the dropdown choice in effect and produce a warning.
Other instructions are saved as notes; the app does not silently claim to have
performed AI editing. The plan lists the phrases actually applied.

Optional SRT uploads are burned into the output and downloadable with that
version. Their timestamps must already match the final edit. The standard sequence does
not retime SRT from raw clips, match scenes to narration,
detect music beats, track faces, generate voiceover, or publish to social accounts.
Use the existing agent-guided tools for creative work outside this assembly flow.

## Captions and persistent brand logo

Open **Captions** after ordering, trimming and setting transitions. This tab
works in regular projects, Street Interview and Series Studio episodes.
The settings are saved per project. Recheck times after moving clips,
changing voice start, or making new interview cuts. Regenerate or adjust
the caption times to match the new edit.

### Add speech or write your own captions

- **Generate captions** uses the optional local English Whisper installation
  described [below](#optional-local-transcription-on-mac). Choose **Camera clips**
  to transcribe the sequence with trims, overlap and interview cuts applied.
  Silent clips keep their place in the timeline. Choose **Voiceover sequence**
  to transcribe the selected narration tracks in order, including their start
  delay. Each choice isolates one source, regardless of the final volume mix.
  Music, sound effects and B-roll audio are excluded. The editor creates a
  temporary mono WAV on the host and removes it after transcription.
- **Import SRT / VTT** imports finished-timeline subtitles. **Use Sound
  subtitles** copies the selected SRT. **Use episode or interview text**
  copies the current Studio cues or retimed interview words into independent
  caption groups. Check the text and times after copying. These options and
  manual captions work without Whisper.
- **Add caption** creates a group at the current slider position, or after
  the current group if there's room. Select a numbered button to jump to
  a group. Edit text and start/end times in seconds, or use **×** to remove
  a group. Use up to 3,000 ordered groups with no overlaps, 250 characters
  per group, and timings inside the video. Short phrases are easier to read.

### Transcript zooms

See [Precision Camera Motion and Timeline Studio](MOTION-STUDIO.md) for keyframes, pan, editable topic links and overlay animation previews.

1. Finish trims, cutaways and transitions. Open **Captions** and generate a
   transcript, import SRT or WebVTT, or add timed lines. **Use Sound subtitles**
   copies an existing Sound SRT. If there are no caption groups, Camera motion
   can use timed Street Interview or Series Studio speech directly.
2. Under **Camera motion**, choose a preset and focus point. Try **Upper center**
   for one speaker or **Upper left** or **Upper right** for an off-center guest.
   Enable pan to move the focus over the sequence. Check the framing when a guest moves.
3. Optionally add priority phrases separated by commas, such as
   `ResetXR, new worlds, real possibilities`. Select **Find best moments**.
   Each suggestion shows its transcript excerpt and the reasons it was chosen.
4. Select **Peak** and scrub the timeline to inspect the push-in and pullback.
   Uncheck moments to skip, then select **Apply selected**. **Dismiss** discards
   suggestions. Existing applied moves stay in place when you search again.
5. For manual placement, choose **Zoom this line** below a caption or position
   the timeline and choose **Zoom at playhead**. Adjust start, end, peak and
   focus per move. Use **Remove zoom** or **Clear zooms** to undo placement.
6. Generate a draft to check playback with audio. Turning off **Use styled
   captions** keeps the applied zooms and restores any underlying subtitle layer.

| Preset | Peak scale | Minimum spacing | Target duration |
| --- | --- | --- | --- |
| Subtle Executive (DNY default) | 110% | 9 s | 4 s |
| Founder Emphasis | 114% | 8 s | 3 s |
| High-Impact Social | 118% | 6 s | 2 s |
| Natural | 108% | 12 s | 5 s |
| Viral Social | 115% | 5 s | 1.8 s |
| Founder Authority | 110% | 9 s | 4 s |
| Cinematic Storytelling | 112% | 14 s | 7 s |
| Street Interview | 113% | 7 s | 3 s |

**How suggestions work**

The editor scores timed speech locally. Priority phrases carry the most weight.
Other signals include numbers, questions, English emphasis words, the opening
and pauses. Word timestamps help place the peak. Without them, the editor
uses the supplied segment bounds. The highest-scoring eligible moments get
first choice, then results appear in timeline order. Use the suggestions as editorial guidance.
No transcript is sent to a remote service.

**Timing and limits**

Peak scale ranges from 101% to 130%. Automatic spacing ranges from 3 to 60
seconds between starts. Manual moves can be closer. Legacy zooms ease in, hold
for 20% of their time and return to 100%. Precision sequences have editable peaks, holds, start and end scales, and easing. Moves shorten near clip boundaries.
Up to 24 non-overlapping moves of at least 0.5 seconds each can be applied.
They cannot cross clip boundaries, transitions or B-roll. Applied times stay
fixed when you edit the transcript. Recheck them after changing the cut.

Zooms enlarge the framed camera image, including any letterboxing. Use **Cover**
when appropriate. B-roll, captions, titles and logos stay at their original
scale. Run `./Start-Editor.command --check` to check FFmpeg's `perspective`
filter. Projects without applied zooms do not require it.

### Format and preview

Open **Captions → Caption style** to choose a DNY look or a legacy template. Use **Caption bounding box** above the preview to place captions in a canvas section, inside the video frame or at custom coordinates. Select words in a cue and open **Keyword emphasis** to style that phrase. **Highlight spoken word** follows measured word intervals from Whisper. SRT and WebVTT imports retain their supplied cue times.

See the [Caption Studio guide](CAPTION-STUDIO.md) for named presets, timing edits, keyboard focus behavior, section removal and export examples.

### Keep titles clear of captions

Choose **Top left**, **Top** or **Top right** under **Caption position** to
show **Intro & overlay offset (%)**. Leave it at **0** for automatic spacing or
add up to **25%** of the frame height below the caption area. The offset is saved
with this project and only applies to top-positioned styled captions.

When their times intersect, timed overlays, Street Interview titles and Studio
cards reserve space for the caption's maximum line count, padding and effects.
The title holds its position through pauses between words and caption groups.
The editor limits motion and extra spacing to fit the available height and
shrinks oversized titles when needed. Center and bottom captions get automatic
spacing too. Titles outside caption times retain their original placement.
Keep logos clear manually. For Sound SRT files, use **Use Sound subtitles**
to bring them into the styled track.

Scrub the frame preview to check titles and captions against camera footage and
B-roll. Enable **Safe zone** to see the guides. For full motion, transitions,
audio and exact text edges, use **Generate draft**. A browser that cannot
decode the source video may still display the text and logo.

### Add a watermark

Select a brand logo from the shared library or upload a transparent PNG or
self-contained SVG (up to 16 MB). SVG is converted to PNG in your browser.
Choose placement, width and opacity. The logo stays on screen from the
first frame through the last, including gaps between captions. Captions
can be off. Choose a different position from your captions and titles.
**Use project default** clears this override and restores any episode
watermark. Shared logos remain in the library after project deletion.

**Use styled captions** with at least one group replaces the existing Sound,
Street Interview or episode subtitle layer for the render. Disable the
override to return to those settings. The new logo overrides only the
persistent watermark. In **Review**, download the rendered MP4 or the
plain timed SRT. Visual styling is burned into the MP4.

Run `npm run test:captions-ui` with development dependencies and Chromium
to check import, styling, logo upload, preview, render and reload. The
automated audio tests use FFmpeg and a simulated Whisper command to avoid
downloading a model during testing.

## Street interview

Use **Footage → Street interview → Set up interview** for a single continuous
guest shot with camera sound. Use one project per take, up to ten minutes,
3,000 words and 250 cuts. The source stays intact. To return to the normal
sequence and its settings, select **Turn off**. Re-enabling the same take
restores your decisions. A replacement take requires a new scan.

1. Set a short opening question and closing call to action. Either can be
   blank. The question appears over the moving guest for up to 2.4 seconds.
   The CTA rises into the upper safe zone for the last three seconds. Both
   shorten on brief clips so they can share the same area. There is no extra
   host shot or frozen lead-in.
2. Choose **Transcribe & scan** for local English word times and measured
   pauses, or **Import timed JSON** followed by **Scan pauses only**. The
   pause-only button also works independently with FFmpeg. Scanning pauses
   keeps any imported words. Transcribing or importing replaces the previous
   transcript and filler decisions.
3. Check **Review cuts**. Listen plays the original camera audio in context
   if the browser supports its codec. Uncheck any cut to keep it. The default
   shortens quiet intervals of at least 1.2 seconds to roughly 0.33 seconds.
   Switch to 1.8 or 2.5 seconds to leave more thinking time. The 0.8-second
   option is more aggressive. FFmpeg measures quiet below −32 dB across the
   take. Wind, traffic and music can mask pauses. Check quiet speakers too.
4. **Correct transcript** edits the wording at source timestamps. Only
   standalone um, uh and erm variants in the transcript generate filler cuts.
   Check both voices if the interviewer speaks. Whisper can skip disfluencies
   and word boundaries are estimates. Verify the guest’s name, context and
   the end of each sentence. Standard captions group up to five words and
   follow the retained audio. Turn them off to export without subtitles.
5. Use **Frame & quality** to set framing and resolution. Fit keeps the full
   guest frame. Center crop can cut off a guest at the edge. **Render interview**
   submits a version. In **Review**, download the MP4, matching cover PNG
   and, when enabled, the retimed SRT. The cover uses the first retained
   camera frame with the opening question at the selected output resolution.

Interview mode uses the camera take with clean cuts. It replaces fit modes,
episode cards and other caption layers for that render. An attached episode
can supply a brand kit, watermark, music and effects. Use the edited timeline
for B-roll, music, effects and extra text. Transcript rules use the new
caption groups. Check for overlapping manual overlays and title cards.
Turn off the interview mode before putting multiple clips in the sequence.

### Optional local transcription on Mac

The editor invokes the Python openai-whisper command on the computer hosting
the editor. Use a compatible Python and PyTorch environment for your Mac.
With FFmpeg already installed, one setup option from the repository is:

```sh
python3 -m venv "$HOME/.herk-whisper"
source "$HOME/.herk-whisper/bin/activate"
python -m pip install openai-whisper
whisper --help
npm start
```

The root launcher finds this environment automatically. If you launch with
`npm start` directly, activate it in that same Terminal first.
The first transcription downloads the base.en model. Processing runs on CPU.
Audio stays on the host. Temporary WAV and transcription files are removed
after the scan. Project data retains the words and cut choices.

If Python dependencies are unavailable on your Intel Mac, import a word-timed
Whisper JSON export (segments containing words) or Scribe JSON instead. Supply
times from the original full camera file in seconds, even after setting in/out
points. Standard phrase-level SRT lacks word boundaries. A minimal example:

```json
{"words":[{"text":"Um,","start":0.4,"end":0.75},{"text":"Yes.","start":0.9,"end":1.3}]}
```

Run `npm run test:interview-ui` with development dependencies and Chromium
for the headless interview test. The editor tests also verify picture and
audio timing, pause detection, captions and cover downloads with synthetic
media. These checks use known word times without downloading a speech model.

## Flip a clip horizontally

In **Footage**, check **Flip horizontally** on a camera clip or a B-roll placement. The thumbnail and clip preview show the mirrored image immediately. Scrub the edited timeline in **Captions** or generate a draft to see it with graphics. The setting follows the clip when you reorder it. Each placement has its own switch, including repeated uses of a B-roll file. Captions, titles, logos and end cards keep their intended orientation. Text photographed in the source footage flips with the picture.

## B-roll cutaways

Under **Footage → Add B-roll**, select one or more videos. Each starts with
up to three seconds of footage. **Source in** skips into that file, and
**Length** sets how long it covers the main picture. Times are in seconds.
Use **Reuse a B-roll source** to show a different part of the same file.
Removing a placement keeps the source. A project supports 40 placements.

- **Spread across edit** places automatic clips in upload order across the edit.
- **Regular intervals** gives you a first start and spacing between starts.
  For example, 5 and 12 schedule cutaways at 5, 17 and 29 seconds. A busy
  slot is skipped. Each placement plays once.
- **Manual** pins a clip to **Timeline** on the finished edit, after trimming
  and transitions. Automatic placements work around these reserved times.

Check **Edit → Preview edit plan** to see the resolved ranges at 30 fps.
If a clip cannot fit, shorten its length, adjust timing or remove a placement.
The schedule uses time, without analyzing speech or matching content.
B-roll uses a centered crop to fill the frame, with captions and text on top.
Its audio is muted. Main sound, voiceover, music and runtime stay intact.

## Permanently delete a project

In **Your workspace**, select the trash icon beside the project. Check its
name, short project ID, upload count and draft count. **Cancel** or Escape
keeps everything. **Delete permanently** removes the entire project folder,
including local media copies, transcripts, edits, thumbnails, intermediate
files and rendered versions. This bypasses the Trash and cannot be undone.
Download any exports you want to keep first.

Deleting an episode removes it from Series Studio as well. The campaign,
shared brand kit and shared assets, other projects, original files outside the
editor and downloaded exports stay intact. Deleting the open project returns
you to the workspace. Refresh any other tabs that still show it.

Wait for saves, uploads and interview scans to finish. If a draft is queued
or rendering, cancel it in **Review** or wait until it finishes, then retry.

## Storage, limits and recovery

- Local uploads and render versions are stored in ignored `.editor-data/`.
  Original files are copied; they are not modified or committed to GitHub.
- Uploads stream to disk. Default limit: **10 GiB per file**, **40 clips per
  sequence**, **200 source files per project**, **two hours per render**. SRT
  uploads are limited to 2 MB. More/longer media needs sufficient disk and time.
- Video: MP4, MOV, MKV, WebM, M4V. Audio: WAV, MP3, M4A, AAC, FLAC, OGG or audio
  from MP4/MOV/WebM. Camera codecs must be supported by your FFmpeg build. The
  browser may not preview every original codec, but rendered H.264 MP4s are used
  for final review. Uploads are probed and invalid files are rejected.
- Intermediate normalized clips are kept per version for troubleshooting.
  Back up `.editor-data/` with the editor stopped. It includes both private media
  and saved projects. Keep the folder intact when moving it to another computer.
- On restart, unfinished regular drafts are marked interrupted. Generate a new
  draft to retry. Series Studio jobs restart from their frozen input settings.
  Uploaded files and completed outputs remain available.
- Port in use: `PORT=4174 npm start`. For a different data location, set
  `EDITOR_DATA_DIR` to an absolute path before launch. To change the file limit,
  set `EDITOR_MAX_UPLOAD_GB` to a positive number before launch.
- FFmpeg errors appear in the Review screen. Missing tools: install FFmpeg,
  reopen Terminal, run `npm run editor:check`, and restart the editor.
- The server binds to loopback and checks mutation tokens/origins. It is intended
  for a local browser or a private authenticated Codespaces port. It has no
  multi-user authentication, public hosting or resumable upload service.

## Development verification

```sh
npm ci
npm run test:editor
npm test
npm run check
```

Optional headless browser smoke test: `npm run test:editor-ui`. It uses system
Chromium/Chrome when available (or `EDITOR_BROWSER_PATH`), otherwise install a
Playwright browser with `npx playwright install chromium`. It creates synthetic
sources, tests the full screen flow and writes ignored evidence under
`tmp/editor-qa/`. It does not upload or render personal footage.

The editor tests cover planning, uploads, project snapshots, request protection,
restart recovery and byte-range video streaming. Media integration tests render
real synthetic footage/music/narration when FFmpeg is installed; otherwise they
are explicitly skipped. A passing test is not approval of a user's creative
edit: inspect and listen to the actual draft before publishing.

## Scene numbering and sequential audio

Name clips `SC01-intro.mov`, `SC02-demo.mov`, and `SC10-outro.mov`.
Each video upload sorts the sequence numerically by its leading scene number.
The prefix is case-insensitive, and `SC#02` is also accepted. Ties and unnumbered
clips keep their relative order, with unnumbered clips after numbered ones.
Use the move buttons after uploading to override the order.

In Sound, upload multiple files into either Voiceover or Background music.
Each list plays in sequence. Use the arrows to reorder files and × to remove
one from the list. Removed files can be added back from the project.
Fit voiceover uses the sum of narration durations plus its start offset.
The music sequence loops as a whole if the video runs longer than the music.

## Timed text overlays

Under **Edit → Text overlays**, add your text and enter start and end times in
seconds on the finished timeline. Segments can touch but cannot overlap.
Press Return to choose where the lines break. Each overlay supports up to
three lines and 140 characters total, including line breaks. If you type a
single long line, the editor wraps it automatically. Preview the edit plan
to see the line breaks that will appear in the MP4.
Open **Style overlay** to compare eight choices with your own text. **Automatic**,
**Headline**, **Interview quote** and **Tech note** hold still by default. The four motion templates
pair a Google Font with an entrance and exit:

| Template | Font | Motion |
| --- | --- | --- |
| Hook slide | Archivo Black | Slides in from the left and out to the right |
| Soft quote | DM Serif Display | Fades in and out in place |
| Caption lift | Barlow Condensed Bold | Rises into position and lifts away |
| Signal card | Space Mono Bold | Arrives from the upper right and leaves toward the lower left |

All four Google Fonts are included in the offline font picker. Under **Background
padding**, choose **Tight around each line** for a small inset or **No padding** for a
box flush with the text bounds. **Use template** keeps the original style on saved
projects and applies tight boxes to the new motion templates.

Set **Text in** and **Text out** independently on any template. Pick **None**
for an instant cut, **Fade** for opacity only, or an edge to slide from or
toward while fading. **Use template** restores that side's default. Animated
backgrounds fit each line and move with the text.

Select **Preview animation** to play a sample with the actual text. The preview
shortens holds longer than 2.4 seconds. The export uses your full segment, and
both use shorter transitions for very brief overlays.
Selecting a template resets that overlay's overrides. Choose left, center or right
alignment, a bundled font, a font size from 12–160 px at Full HD, and a charcoal,
warm paper, midnight blue, transparent or custom-color background. Text on
a custom background automatically switches to black or white for contrast. Draft quality scales sizes
proportionally. Long lines shrink when needed to fit the frame.

The style preview shows the top of the output frame on a neutral backdrop. It
uses the same FFmpeg filters as the MP4, updates as you type and works before
uploading footage. Generate a draft to see the style over your footage. Each
overlay saves its own settings and can coexist with supplied captions.

Check for text rendering support with `ffmpeg -filters | grep drawtext`.
If your Mac build lacks it, run `brew install ffmpeg-full` and start the editor with
`PATH="$(brew --prefix ffmpeg-full)/bin:$PATH" npm start`.

## Name or delete a rendered version

Open **Review**, select the draft under **Draft history**, then choose **Rename version** or **Delete version**. Deletion asks for confirmation and permanently removes the selected render and its generated files. Source uploads, shared logos and sibling versions stay available. Finish or cancel an active render before deleting it. Version numbers remain stable after deletion.

## Append a social end card

In **Captions → Social end card**, enable **Append an end card**. Select a shared logo or upload a PNG or SVG, enter the website as you want it displayed and write a short call to action. Choose 3, 4 or 5 seconds. The default is 4 seconds. Generate a draft and review the final seconds. The full-screen card displays the URL as text and appends silence after the edited soundtrack.

Under **Transition to end card**, choose **Cut**, **Slide left**, **Wipe up** or **Circle reveal**. Each animated transition starts when the footage ends and uses the first half-second of the card. The default is a cut.

Use **Background color** for a solid fill, or upload a PNG, JPEG or WebP under 16 MB and select it under **Background image**. Images are centered, cropped to fill the export frame and darkened for text readability. Select **Use solid color** to return to your chosen color.


## Remove sections from a draft

Open **Captions → Section remover** after arranging your footage. The preview uses the assembled timeline before these cuts. Type **From** and **To** in seconds or mark each boundary at the playhead, then choose **Remove range**. **Restore** undoes an applied removal.

**Find from captions** suggests fillers and later occurrences of four or more consecutive matching words. It ignores case and punctuation, keeps the earlier take, and uses known word or caption boundaries. Use a manual range for paraphrased retakes. **Transcribe & find** uses local Whisper on the selected camera or voiceover track without replacing your edited captions. **Scan pauses** measures silence in that speech track with FFmpeg, using the selected minimum pause and keeping 0.16 seconds at each edge.

Select the suggestions you want to remove and click **Apply selected**. The next draft removes those intervals from the full picture and mix, including music, B-roll and overlays. Cuts apply before the social end card. Downloaded SRT timings follow the shorter video. Source footage and existing drafts stay available. If you rearrange footage, review the saved ranges against the new timeline.

For DNY campaign presets, independent episode formats, branded covers and queued delivery, see [Series Studio V2](SERIES-STUDIO-V2.md).
