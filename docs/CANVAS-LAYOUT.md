# Framing a project in Layout

Open a project, add a clip in **Footage**, then open **Layout**. Select **DNY landscape to vertical** for interviews or **DNY compact advertising** for a promo with the CTA above pixel 1240. Choose **Final** quality under **Edit** to render the full dimensions shown in Layout. Draft uses a smaller canvas for faster review.

![Footage bounds and numeric controls in the Layout tab](images/canvas-dny.jpg)

## Place footage and graphics

Choose a layer from the selector, drag its boundary, or drag a corner to resize it. X and Y measure pixels from the upper-left of the output. Locking the aspect ratio links changes to width and height. **Contain** preserves the full source frame. **Cover** fills the boundary and crops overflow. **Custom stretch** sets the two axes independently. Source crop removes a percentage from each edge before fit and scale. Horizontal flip combines with the per-clip and per-B-roll flip controls. Reset positioning restores a full-canvas footage layer.

Select the logo, headline, lower content, or CTA layer to edit its text. Use **Text alignment → Left / Center / Right** to align each line inside its own layer, without changing the layer's X, Y, width or height. **Align layer box to canvas** instead moves the entire box. **Align all unlocked layout text** applies the same text alignment to the four static text layers at once and respects locked layers. Long lines fit inside the available width; if you add a logo image, the series label aligns inside the remaining space beside it.

In **Layout → Branded**, text alignment is visible directly below the copy field for every text-bearing overlay, including CTA headlines, subtitles and URLs. For the headline/lower-content caption region or a branded caption layer, choose **Caption alignment** to anchor the complete caption block (even one line) inside the region. Choose **Use caption style** to restore the original placement behavior. Individual cue style overrides still take priority. Existing layouts without new settings keep their original left-aligned static text; the new settings persist with projects, presets and independent format variants. Legacy timed overlays and plain imported subtitles still use their own existing controls.

Add a logo image to the logo layer. Move a layer forward or backward, lock it, or hide it. Unlock the top or bottom clearance to adjust its boundaries. The lower content region can anchor styled captions, which keep their timing, fonts and word highlighting. If you use this region for subtitles, leave its static text empty to give the subtitles room. Timed overlays, Series graphics, and the persistent caption-tab watermark use the existing overlay pass above the layout stack.

Layer boundaries are stored as fractions of the canvas. Switching the output preset reframes the source. Custom dimensions accept even widths and heights from 64 to 4096 pixels. **Save as preset** saves the layout, aspect, guides, and shared asset references to the local workspace. **Reset layout** restores the project's original framing mode.

## DNY starting boundaries

| Region | Landscape to vertical Y | Compact advertising Y |
| --- | --- | --- |
| Top clearance | 0–270 | 0–215 |
| Logo and series label | 280–370 | 225–295 |
| Headline | 380–510 | 310–413 |
| Footage | 540–1148 | 425–935 |
| Lower content | 1165–1285 | 950–1060 |
| CTA | 1315–1405 | 1080–1235 |
| Bottom clearance | 1440–1920 | 1240–1920 |

These coordinates use a 1080 × 1920 canvas. Both presets start text inside X 80–900. Backgrounds can be solid, a two-color directional gradient, a local uploaded image, or a blurred copy of the current shot. Opacity is measured from 0 to 100 percent. Transparent backgrounds select QuickTime Animation MOV with alpha. MP4 composites onto black. Use an alpha-capable player or compositor to inspect a transparent export.

## Check social placements

Select a platform in **Guides**. Toggle **Interface obstructions** for the shaded margins and **Feed / profile crop** for the dashed crop box. Each platform retains its own switches, margins, and centered crop ratio. Several guides can be visible together. The starting values are adjustable design estimates. Platform interfaces and feed crops can vary. The separate guide canvas is editor-only.

![Instagram interface and feed crop settings in the Layout tab](images/canvas-guides.jpg)

## Manual validation

1. Start the editor with `npm start`. Open an existing project, render a short draft, and check its audio, trim, caption timing and frame size. Opening Layout alone should keep the project on its existing renderer.
2. Upload a landscape clip with a circular or square subject. Choose the DNY layout and Contain. Confirm its proportions and the footage boundaries at Y 540–1148. Add a headline and logo, then move only the footage 100 pixels down. Compare the preview with the downloaded render at the same time.
3. Drag and resize each visible layer. Switch aspect ratio lock off, try Cover and Custom stretch, crop one side, flip the footage, change the layer order, and lock a layer. Verify the selected geometry using the numeric inputs.
4. Enable Instagram UI and feed cropping. Change the right margin and crop ratio. Switch on TikTok or a custom guide. Render the same frame with guides on and off. The downloaded frames should match.
5. Try 9:16, 16:9, 4:5, 1:1 and custom 800 × 600. Test an image and a gradient at half opacity, then transparent MOV. Inspect the MOV over a colored layer. Add B-roll and verify the footage box and original narration across the cutaway.
6. Select Headline, enter two lines of unequal length, switch Text alignment among Left, Center and Right, and verify both lines shift with no changes to the box's coordinates. Repeat for the logo label (with and without an image), lower content and CTA. Lock one layer and apply Align all unlocked layout text; the locked layer must not change. Try caption region and Branded alignment, then save and reload. Render and compare the same frame with the preview.
7. Save a named preset. Reload the project and select that preset in a different project. Choose compact advertising and verify the CTA ends at Y 1235. Use Review to inspect encoded transitions, end cards and playback on the finished timeline.

Run `npm run test:editor` for the combined editor suite, or `node --test tests/layout.test.mjs` for the layout fixtures. The render checks decode real FFmpeg frames and compare their positions, colors and alpha against the shared canvas code.
