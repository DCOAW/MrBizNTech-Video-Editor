# Advanced Caption Studio

Open a project, add footage and choose **Captions**. Import an SRT or WebVTT file, generate captions from camera audio or the voiceover sequence with the existing Whisper command, or add cues manually.

## Position and style

1. Choose **Caption bounding box** above the preview. **Top section** and **Bottom section** follow the headline and lower-content sections in Layout when available. The three **Inside video** placements follow the video layer's destination frame. Source camera zoom and flip operate beneath that frame. **Use layout / legacy anchor** follows a Branded captions layer or the existing caption anchor.
2. Turn on **Edit box in preview**. Drag inside the box to move it, drag its lower-right corner to resize it, or edit its X, Y, width and height as percentages of the output canvas. This sets **Custom coordinates**. Review potential collisions at the playhead and toggle the safe-zone guides. Guides, handles and warnings appear only in the editor.
3. Under **Caption style**, choose **Global caption style** to set the project default. Choose **Selected captions** for a local override. Tick multiple rows to style them together. Each changed field overrides only that property. Applying a whole template overrides its full set of properties. **Reset segment styling** restores the global look and clears the selected cues' word marks.
4. **Clean professional** sets the DNY look at 52 px, 820 px maximum width, two centered lines, six words per group, white text, gold keyword emphasis and a clear charcoal background. Dimensions scale with the output's short edge. The renderer uses local Arial Bold where supported and the bundled Arimo Bold elsewhere. Regular and bold faces cover the DNY weight range. Other typefaces use their available weights.
5. Try **Bold short-form** for a larger four-word pop, **Two-line educational** for a rounded reading panel or **Lower-third documentary** for a left-aligned fade. **Keyword emphasis**, **Active word highlight** and **Custom** are also available. Set duration and intensity under **Caption animation**. **Save style** gives the current styling a reusable name in this browser.

## Edit speech and emphasize words

- Select text inside a caption, open **Keyword emphasis** and choose **Style selected words**. A mark inherits the keyword color unless **custom color** is selected. Marks can be bold, italic, animated or backed by a color panel. Select the phrase again to change it or remove its emphasis.
- **Suggest keywords** creates a review list of terms, numbers and phrases. **Apply** uses the current emphasis settings. **Dismiss** drops a suggestion. Suggested terms have no effect on the render until accepted.
- **Highlight spoken word** and **Active word highlight** require individual word start and end times. Cues from ordinary SRT/WebVTT, manual entry and older projects containing only estimated starts can still use semantic emphasis and caption entrance animations. Silent gaps between measured words display the base or semantic color.
- **Jump** seeks to a cue. Edit the start or end in seconds, or nudge selected cues together. **Split at cursor** uses a word boundary and its measured time. For a segment-only subtitle, put the playhead at the desired split time and place the text cursor at the split word. **Merge adjacent** keeps the first cue's overall style and combines word marks. **Regroup words** uses the configured grouping size where measured intervals exist.
- **Find next** and **Replace matches** search the selected cues, or the full list with no selection. Replacing words clears that cue's word marks and timing evidence. Undo restores them. Hide a cue to exclude it from the burn-in and subtitle download while keeping it editable. Undo/redo history lasts for the current editing session. Project settings and cue overrides persist on save.

## Check an export

Generate a draft, open **Review**, then compare the video with the preview at the same time. Download **Caption file** for an SRT with the edited cue text and times. SRT stores timing and text. The video carries the colors, phrase accents and motion. Section removal uses the same frame cuts for picture, audio and subtitles. The editor retains the original transcript and cue clock for further edits or undoing cuts. A partially cut segment without word timestamps retains its text for manual review.

Run `npm run editor:check` for FFmpeg and renderer diagnostics. Use `npm ci` to restore dependencies and restore the tracked editor font directories if a face is missing. Local generation also requires the existing Whisper CLI on PATH. Importing a subtitle file works independently.

## Demonstrations

The screenshots show a 49-cue project in the browser. The animation is sampled from a rendered draft.

![DNY keyword styling in the top section and the editable box controls](images/caption-studio-top.png)

![Two-line educational preset inside the lower part of the video layer](images/caption-studio-video-bottom.png)

![Rendered DNY footage with slide and reveal captions and semantic gold emphasis](images/caption-studio-motion.gif)

## Manual verification

1. Import a long SRT. Scroll down, type in a cue and wait for autosave. Check that the same textarea keeps focus and scroll position. Undo and redo the edit.
2. Style a phrase and switch the global template. Verify that the marked phrase retains its explicit overrides. Switch between canvas sections, drag the box, save and reopen the project.
3. Apply a camera zoom. Compare the position of a static caption at the start, peak and end in the exported draft. Turn guides on in the editor and verify that the export contains only the content.
4. Use word-timed transcription, enable spoken-word highlighting, remove a filler or pause and compare the burned-in caption with the downloaded SRT on the shortened clock. Repeat with a segment-only VTT and check that words do not receive invented active-word highlights.

Run `npm run test:editor` for schema, timeline and FFmpeg regressions. Run `npm run test:captions-ui` with the project development dependencies and Playwright Chromium installed for the browser workflow.
