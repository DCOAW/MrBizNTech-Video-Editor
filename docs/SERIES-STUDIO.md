# Series Studio and brand kits

Series Studio adds shared branding to the [local editor](BROWSER-EDITOR.md).
Each episode is still an ordinary editor project with its own clips, trims,
B-roll, audio, instructions, text designs, version history and export settings.

## Start on a Mac

Use Node 22 or later and your working FFmpeg and ffprobe installation.
From the repository folder, run the following commands.

```sh
npm ci --omit=dev
npm run editor:check
npm start
```

For development, use `npm ci` instead to include Playwright and the other kit
tools. If you use a custom FFmpeg directory, put it first on PATH before
checking and launching. Verify that the series check lists seven bundled
fonts. Series graphics use a local Canvas renderer. Existing custom text uses
FFmpeg drawtext, and existing SRT subtitles need the subtitles filter.

Open **Series Studio** in the editor sidebar or visit
<http://localhost:4173/studio>. The preset includes the campaign, not finished
episodes, licensed sound files, or private logos.

## Produce 12 Days of Possibilities

1. Open **Brand kit**. Upload the collaboration badge first under **Logos**,
   then the On Another World and MrBizNTech marks. The first logo is the
   watermark and the first four appear in the intro. Change the order with
   **Move up**. Choose **off** to hide the watermark. PNG alpha is retained.
   The browser converts self-contained SVG images to PNG before upload.
   Logo uploads are limited to 16 MB, with a 4096-pixel maximum PNG dimension.
2. Set the three font roles, colors, transition, and motion templates. The
   defaults use black #080808, white #F5F5F5, red #ED241F, orange #FF8500
   and gold #F5C344. Add music and sound effects to the local library
   (MP3, WAV, M4A, AAC, FLAC or OGG, up to 256 MB each). **Save kit**.
3. In **Campaign**, select the kit and save. **New campaign** creates another
   workspace. **New episode** creates a project when saved. You can also
   select an existing project without copying or moving its footage.
4. Choose episode number, title and a style. Founder Commentary rises in
   red, Impact Story fades with orange, Technology Breakdown slides in gold,
   and Visionary Manifesto zooms with gold. Set the script, speaker,
   transcript notes, quote, statistic and source, partner logos, impact
   metrics and closing CTA. Override individual brand fields or choose
   **Override for this episode** for an independent template. Restore it
   to inherit future kit changes.
5. **Save & edit footage** opens the existing four-step editor. Add primary
   clips in sequence, trim and arrange them, and add any B-roll. Mix audio
   under Sound, then select transitions, aspect, quality and custom text in
   Edit. The episode link brings you back to Series Studio.
6. Under **Speech segments**, import timed speech from SRT or WebVTT or
   enter segments manually. Import replaces the segment list. Edit text
   and times in seconds on the finished timeline. Keep cues ordered and
   non-overlapping. Highlight individual words by typing them in the keyword
   field. Matching ignores case and punctuation. Dynamic captions use these
   segments instead of the standalone SRT layer when enabled. Free-form
   transcript notes do not create timestamps. No speech service runs.
7. Under **Transcript B-roll rules**, select an existing placement. Target
   a segment number or the nth segment containing a phrase (case-insensitive).
   A signed offset moves it earlier or later. For example, use keyword
   “headset”, occurrence 2 and offset -0.25 to cut a quarter second before
   the second matching cue. Each rule pins one placement. Use **Reuse** in
   Footage for another occurrence. Check the rules after reordering sources.
   Remaining cuts follow the original manual, spread or interval controls.
   Narration continues. The planner rejects missing matches and overlaps.
8. **Preview edit plan** checks the resolved cut and timing. Generate a draft
   for picture and sound review. The **Queue** tab renders one or multiple
   saved episodes and offers progress, cancellation, retry and MP4 downloads.
   **Thumbnail** draws the current episode title, number, series and brand
   in the selected full-resolution format, even before rendering video.

## Build a branded series intro

In **Brand kit → Template → Series logo intro**, choose **Branded series intro** under **Intro layout**.
Set the campaign name and collaboration credit on the Campaign tab. For *12 Days of Possibilities*,
use badge label **DAY**, series length **12**, and website **ONANOTHER.WORLD**. Episode 2 displays
**DAY 02/12**. The speaker and role come from the episode. An empty website uses the episode CTA.
The badge, lower third, and footer can each be switched off. Set the intro start and length,
type scale, colors, motion, stack width and alignment, and the vertical position of the speaker.
Use **Override for this episode** to customize one episode. Choose **Series logo** for the classic intro.

Preview in **9:16** and turn on **Safe zone**. Green outlines the content area, orange reserves
space for right-side controls, amber marks a suggested eye line, and the dashed horizontal lines
show a centered 4:5 crop. These composition guides approximate the references. Instagram layouts
vary by placement and device. **Preview over a footage still** lets you check a frame from the shoot
locally. The reference still and guides are preview-only.

The intro uses the existing timed caption track. For bottom Studio captions, the footer sits below
speech. With styled editor captions, the intro fits in the remaining space. Review other motion
templates' timings when extending an intro into a title or standalone speaker card.

## Motion and audio

Choose a template, enable it, then set text, timing, anchor, color, type,
scale, opacity, animation length and easing. The preview uses sample copy
for missing fields. Empty metadata normally omits that card at export.
The intro and title overlay footage starting at 0 and 2 seconds by default.
The speaker lower third, statistic, quote and partner spotlight are opt-in.
The closing CTA counts back from the end. Branded transitions overlay the
joins, with delay measured from each incoming clip. Caption timing comes
from each speech segment. Motion ramps shorten for brief segments. Overlays
do not extend runtime. Stagger cards to avoid covering other graphics.

Set a different position for each preview format using **Position for**.
Safe zones are editing guides, not platform guarantees. The default
horizontal, top and bottom insets are as follows.

| Frame | Full resolution | Sides | Top | Bottom |
| --- | --- | --- | --- | --- |
| 9:16 | 1080 × 1920 | 10% | 12% | 21% |
| 16:9 | 1920 × 1080 | 6% | 8% | 10% |
| 1:1 | 1080 × 1080 | 8% | 8% | 12% |
| 4:5 | 1080 × 1350 | 8% | 9% | 15% |

Kit music replaces the editor music sequence when selected and nonempty.
Disable kit music or kit joins for episode-specific controls. Music plays
in order and loops. The editor's volume, fade and speech ducking still
apply. Optional normalization processes the original track and voiceover
before mixing. Effects use start time and linear gain. The final mix
retains the editor's loudness pass. Ducking responds to the audible dialogue
signal, including any background sound on a microphone.

## Storage, import and recovery

Use **Duplicate** followed by **Save kit** to make an independent copy.
**Export JSON** writes the configuration with local asset IDs. **Import
JSON** creates a separate kit, validating references in the current library.
It does not embed media or load paths from JSON. Back up the entire private
`.editor-data` folder while the editor is stopped to move to another device.
Keep this folder out of Git. Source assets stay in the library when removed
from a kit. Save changes before leaving. Switching studio tabs saves changes.

The worker snapshots settings and assets at enqueue time. Queued or running
episodes restart from the beginning after server restart. Failed items stay
visible, and Retry uses the latest saved settings. One job per episode
can be active, with up to 100 waiting. Ordinary projects retain their existing
restart behavior. Allow disk space for the source files, draft versions and
temporary transparent frames, especially for long captioned episodes.

## Verification

Run `npm test`, `npm run test:editor` and `npm run check`. For headless
workflows, run `npm run test:editor-ui` and `npm run test:studio-ui` with
`EDITOR_BROWSER_PATH` set to an installed Chromium executable.
