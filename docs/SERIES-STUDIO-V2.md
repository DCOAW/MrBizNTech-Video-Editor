# Series Studio V2

A series stores the decisions that recur across episodes. An episode takes a snapshot of its kit, caption typography, CTA, cards and four canvas arrangements. Changing the series affects future episodes. **Apply latest series defaults** updates an existing episode on request. Use **Undo production change** to return to the previous settings.

## Run on your Mac

From the repository directory, with Node 22 or newer:

```sh
git fetch origin
git switch series-studio-v2-production
npm ci
npm run editor:check
npm start
```

Open [Series Studio](http://localhost:4173/studio). Stop the local server with **Control-C** in the terminal that started it. If you already use a custom port, open the same port with the path `/studio`.

The capabilities report checks FFmpeg, ffprobe and the local canvas/font renderer. Legacy text overlays use FFmpeg drawtext. If your Mac needs the full Homebrew build for those overlays, start the editor from a terminal with that build’s bin directory first on PATH. The DNY headline uses bundled EB Garamond Bold. Set `HERK_TRAJAN_FONT` to an installed Trajan Pro font file you are licensed to use before starting the editor to select it. Captions prefer the installed Arial Bold and fall back to bundled Arimo Bold.

## Produce a DNY episode

1. In **Brand kit**, select **DNY Enterprises**. Upload your official transparent logos under **Logos**. Assign the gradient, black, white and personal variants under **Production identity**. Choose font, music, sound effects, colors, CTA treatment and guide preferences. Empty logo slots render empty.
2. Under **Campaign**, create a campaign, select the DNY kit and choose a production preset. Adjust the series label, default CTA, caption style, music and starting format. Save the campaign. The existing **12 Days of Possibilities** campaign still opens with its original settings.
3. Choose **New episode**, enter its number, title, speaker, hook, topic and secondary takeaway. Save it. **Save & edit footage** opens the regular editor. Upload the source clips, order or trim them and add B-roll, voice-over and music there.
4. Import SRT or WebVTT into the episode’s **Speech segments** or open **Captions** in the editor. The editor can transcribe locally when Whisper is installed. Review cues and keyword emphasis. In **Section remover**, review automatic suggestions or enter manual cuts before applying them.
5. Open the episode’s **Production** tab. Choose an active format, then **Adjust layout, captions and camera motion**. Move or resize the source, headline, captions, CTA and logo layers. Repeat for each delivery format. A landscape output has its own composition and can place the headline beside the video.
6. Use **Add transcript-assisted zooms** after footage and speech are available. The editor reuses the existing camera motion planner and current preset, including cutaway, spacing and overlap checks. Review and adjust the sequences in the editor.
7. Expand **Intro** or **Outro**. Set copy, colors, a library background image, logo, duration, fades and optional HTTP(S) QR destination. The intro covers the opening seconds of footage while preserving its audio. The outro appends time. Preview either saved card.
8. Under **Branded covers**, choose a source clip and timestamp in seconds. Change cover headline, CTA and logo. Position overrides use fractions of the frame. Select a format to customize it, save, then download a PNG or JPEG. The guide switch affects previews. Cover extraction reads a frame from the original video without writing to it.
9. Under **Delivery**, enter a filename prefix and select formats. **Queue selected formats** freezes each composition as an individual job. Review progress, cancel pending or running jobs, retry a failed format and download completed videos. Downloads include format and version. Closing and reopening the editor resumes queued series renders.
10. For the next episode, choose **Save as reusable preset** to keep a customized layout, caption style and cards. The episode headline and CTA follow the new episode’s metadata when those layers still use their original bindings.

### Production presets

| Preset | Layout | CTA and outro |
| --- | --- | --- |
| DNY · Think Like a CTO | Headline above centered landscape footage, captions below, gold-to-magenta divider | Comment DNY for the playbook, 3 seconds |
| MrBizNTech · Founder Insights | Captions above footage, takeaway below, configurable personal or DNY logo | Follow for business and technology insights, 3 seconds |
| DNY · Technology Accelerator | Compact paid-social header, captions below footage and a dedicated promotional panel | Book a free 15-minute exploration call, 5 seconds |

| Think Like a CTO | Founder Insights | Technology Accelerator |
| --- | --- | --- |
| ![CTO episode](images/series-v2/cto-frame.jpg) | ![Founder episode](images/series-v2/founder-frame.jpg) | ![Accelerator episode](images/series-v2/accelerator-frame.jpg) |
| [Sample video](images/series-v2/cto-sample.mp4) | [Sample video](images/series-v2/founder-sample.mp4) | [Sample video](images/series-v2/accelerator-sample.mp4) |

The examples use an original synthetic workflow diagram and test audio. No official DNY artwork is distributed. Sample videos are reduced to 360 × 640 for repository review.

| Format | Video | Cover example |
| --- | --- | --- |
| Vertical | 1080 × 1920 | [1080 × 1920](images/series-v2/cto-vertical.jpg) |
| Landscape | 1920 × 1080 | [1280 × 720](images/series-v2/cto-landscape.jpg) |
| Portrait feed | 1080 × 1350 | [1080 × 1350](images/series-v2/cto-portrait.jpg) |
| Square | 1080 × 1080 | [1080 × 1080](images/series-v2/cto-square.jpg) |

![Series Studio showing the four independently composed covers](images/series-v2/studio-covers.jpg)

## Persistence and validation

Kit JSON stores local asset references. To move a complete workspace to another Mac, stop the editor and copy its entire data directory (normally `.editor-data/`), including shared assets. Kit history retains the last 20 revisions. Reopening a legacy workspace seeds the DNY templates once. Existing projects only opt in when you explicitly apply production defaults. Saved episode and production fields autosave, and the Save button commits changes immediately.

Run these commands to repeat the checks. The demonstration creates a disposable workspace, uploads synthetic footage, imports captions, applies keyword styling, a section cut and transcript-assisted motion, creates a gradient/QR outro, queues six full-resolution video renders and verifies video and cover sizes with ffprobe. Pass an alternate directory to avoid replacing the checked-in examples.

```sh
npm run test:editor
npm run demo:production -- /tmp/herk-production-examples
```

For a manual inheritance check, customize a square episode headline, switch back to vertical, and reload. Check that the square edit survived. Edit the kit and create a second episode. The first episode should retain its saved look. Inspect a midpoint frame and the outro of each export, compare the four cover crops, and toggle safe-zone guides before downloading the same cover again.
