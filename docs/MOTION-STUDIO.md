# Precision Camera Motion, Overlay Animation & Timeline Studio

[Six-second rendered MP4](images/precision-motion-demo.mp4) · [Camera controls](images/precision-camera.jpg) · [Overlay controls](images/precision-overlay.jpg)

## Frame a speaker or subject

1. Add footage and open **Captions → Precision camera motion**. The default **Subtle Executive** reaches 110%. **Founder Emphasis** reaches 114% and **High-Impact Social** reaches 118%. **Custom** keeps the current settings.
2. Choose **Zoom at playhead**, select a caption and choose **Zoom this line**, or select transcript words and choose **Zoom transcript selection**. Checking multiple caption rows selects the interval from the first through the last. Measured word intervals support phrase-level timing. SRT and WebVTT supply segment boundaries.
3. Edit start, peak and end in seconds and the three scales in percent. Peak hold is the time spent at the peak before the return begins. Choose easing for each side. The peak and hold must leave at least one output frame for the return.
4. Choose **Set focus on source** for the sequence, then click the subject in the source monitor or enter X and Y from 0 to 1. The origin is the upper-left of the visible framed image after flipping. Face and eyes, head and shoulders, upper body and center supply manual starting points. Enable pan to move linearly from that point to a second point while scaling.
5. Drag the timeline block to move the entire sequence. Drag either edge to trim or the gold marker to change the peak. The curve plots the scale. Choose caption snapping, transcript selection snapping or **Off**. Numeric fields provide an alternative for narrow blocks.
6. **Preview sequence** or **Preview all motion** plays a silent local visual preview. The source monitor can use the cached clip thumbnail while a video frame is loading. Use the rendered draft to review sound. Duplicate places the copy in available footage. Disable preserves all of its controls.

**Find best moments** ranks hooks, figures, takeaways, emotional language, client results and calls to action using local transcript rules. Priority phrases receive additional weight. Preview suggestions, uncheck unwanted moments and apply the selection before export.

## Animate a topic without moving the series branding

Open **Layout → Branded**. Place the series name and company logo on separate layers and leave their end times blank. Add headline or topic layers for the changing copy. Under **Timing and motion**, set each topic's start and end or choose its first and last caption segments. Linked topics follow those caption IDs when timing changes. Manual timing unlinks a layer. If a linked cue is deleted, the layer falls back to its saved interval.

Set the entrance and exit independently. Each side has an effect, duration, easing and delay. Entrance delay is measured from the layer start. Exit delay leaves a blank interval before its end. Each side fits in its half of the layer's lifespan. Preview either transition in the editor. Gradient wipe uses a feathered edge. Text reveal progressively uncovers the layer across its width.

For a 69-second edit, one arrangement is a persistent header and logo, an opening hook at 0–5 s, the primary topic at 5–35 s, the takeaway at 35–55 s and a separate CTA at 55–69 s.

## Timeline and export checks

- Times use the assembled camera clock after source trimming and concatenation. Each sequence stays in one uninterrupted camera shot. Validation identifies a sequence that crosses a new cutaway, transition or clip boundary.
- Section removal cuts the completed picture and sound at 30 fps. The timeline shows each sequence's shortened output times, and visual playback skips removed ranges. A cut through a zoom resumes at the original curve position.
- Source flips, crops and camera moves are applied to the footage. Layout artwork, captions, persistent logos and CTAs remain in canvas coordinates. Precision projects composite ordinary branded layers in their configured order, then dynamic caption layers, then CTA layers. An appended social card uses the existing outro pipeline.
- Original saved zooms retain their cosine curve and 20% hold until edited. Original layer motion uses its saved timing and ease-out. Run `npm run editor:check` to inspect the local FFmpeg build. Enabled camera motion requires the `perspective` filter.

## Reproduce the checks

Run `npm run test:editor`. For a manual check, frame an off-center subject, enable pan, drag the peak, and create a second sequence. Link a topic to a caption, add a persistent logo and remove a section in the middle of a zoom. Render the draft. Compare the frames immediately before and after the cut with the camera preview and verify the position of the logo and the timing of the topic. The downloadable demonstration uses synthetic circuit-board footage.
