# Branded content studio

Open a project and select **Layout → Branded**. The footage, canvas and live playhead come from Layout. The studio adds a separately ordered stack for branded graphics. Existing timed overlays, watermarks, audio and source clips keep their saved settings.

| Before applying the components | After applying a header and footer |
| --- | --- |
| ![Project with footage and its original caption](images/branded-studio-before.jpg) | ![Same project with a series label, two-color headline, gradient divider and consultation CTA](images/branded-studio-after.jpg) |

The screenshots use synthetic footage and a demonstration mark. Select your own official logo in **Company logo → Logo asset**.

## Build a DNY episode

1. Choose **Insert DNY header and footer**. This adds two editable groups. Select a layer from the stack to edit its copy, or click its box on the preview.
2. Assign your logo, keep **THINK LIKE A CTO** as the series label, and edit the headline. In **Line and phrase styles**, assign a numbered line or select text in the headline and choose **Style selected phrase**. For example, keep “AI IS A TOOL.” white and make “STRATEGY IS THE ADVANTAGE.” golden orange.
3. Open **Captions** to import or edit timed speech. The **Dynamic captions** layer places those cues in the group. A dedicated caption layer controls speech visibility, including gaps between timed placements. A previously selected watermark continues to render independently. The raw SRT upload under Sound and timed Series captions are also supported.
4. Select the CTA, choose one of its six styles, and set the headline, supporting line and URL independently. For a comment CTA, enter **COMMENT DNY** and **Get our free AI-Era Entrepreneur's Playbook.** For a booking CTA, use **BOOK YOUR FREE 15-MINUTE EXPLORATION CALL** and **DNYEnterprises.com**.
5. Choose **Arrangement** to switch the headline and captions between the upper and lower sections. The CTA arrangement adds a CTA if needed. An arrangement moves the editable headline and captions into their named sections and preserves copy and cue times. Applying the DNY example inserts additional layers.
6. Select a layer's **Timing and motion**. Start and end are seconds on the assembled edit timeline. Leave end empty to follow the duration of the footage. Name the track, set an entrance, exit and animation length, and scrub **Preview time**. Click a timeline row to jump to its start. Section removal and an appended end card use the existing downstream render stages.

## Layers, logos and components

- Each layer supports rename, duplicate, delete, visibility, lock and move forward/backward. The first row of the stack is frontmost. Layers share the existing Series graphics pass. Legacy timed text overlays render above that pass.
- Under **Placement and group**, choose a section or set exact percentages. Percentages are relative to the containing section or group. Drag the selected box or its lower-right corner. Use **Guides** to turn on platform UI and crop guides, then use **Align to active safe guides**. The preview warns about simultaneous overlapping boxes, canvas edges and enabled unsafe areas.
- In **Typography**, configure family, weight, size, spacing, alignment, width, line limits, wrapping and auto-fit. Font sizes and effects scale from a 1080-pixel short edge. The bundled font faces use a shared stroke-based weight adjustment for predictable local rendering. An overflow warning identifies copy that needs more room. Export asks for a correction if visible copy exceeds its box or explicit line limit.
- Use **Panel, border and effects** for fill opacity, padding, border, radius, stroke, shadow and gradient colors. Text, topic labels, speaker identification, lower thirds, titles and CTA copy all use this renderer.
- Upload transparent PNG, WebP or SVG logos. The editor converts WebP and SVG locally into raster artwork. In **Series Studio → Brand kit → Logos**, assign roles to assets. Selecting a logo in Branded uses the campaign kit role when available. Set role, opacity, animation, timing and optional episode numbers on each placement. A logo always preserves its source proportions inside its box. The ratio lock additionally links the box dimensions.
- Under **Reusable components**, create a group, rename it and select its section. Add layers while editing the group, or assign an existing layer through **Group membership**. Move or resize the group to transform all members together. **Save group as preset** adds it to the workspace. Select a saved component to insert an independent copy, including its timings and logo references. Dissolving a group preserves its members' current canvas positions.

## Manual validation

Run `npm ci` and `npm start`. Open a project with a short landscape clip and captions. Insert the DNY components, select a logo, and add a second logo with different timing. Set a topic to appear partway through the clip and keep the series label persistent. Check both sides of the timing boundaries in the preview and downloaded draft.

Save the header as a component, move and resize it, and insert it in another project. Edit the CTA and confirm that the saved caption text and timings are identical. Switch canvas aspect ratios and test a long word, an explicit second line and a colored phrase. Enable an Instagram guide and move the headline across its edge. Keep the original project's watermark on when rendering.

Run `npm run test:editor` for all editor regressions or `node --test tests/brand-studio.test.mjs` for the component geometry, persistence, typography and decoded export checks.
