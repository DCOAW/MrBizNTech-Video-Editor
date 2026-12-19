# Smart Clipper & Hook Variation Studio (draft integration)

## Start

From the editor repository root:
```sh
npm ci --omit=dev
npm run editor:check
npm start
```

Open the existing project, save edits in the main editor, then choose **Smart
Clipper** in its header (or **Hook variations** beside a Series Studio episode).
Open http://localhost:4173/smart directly to pick a project. Stop with Ctrl+C.
There are no new npm, database, or Python dependencies. Existing local Whisper
is optional. FFmpeg/ffprobe and the existing Canvas fonts remain required for
rendering. The existing diagnostics report installed filters.

## Workflow

1. Choose the saved timeline or specific uploaded camera/B-roll sources.
   The default threshold is longer than 45 seconds. Force shorter analyses
   explicitly. Set the range, min/target/max clip lengths (5–300 seconds) and
   separate hook length constraints (1–30 seconds). Fixed mode uses target-length
   intervals and omits a tail below the minimum. Adaptive mode prefers measured
   caption, pause, clip and visual boundaries, with explicit confidence warnings
   when a forced cut is necessary. For speech, import captions first or opt into
   local Whisper when installed. Silent footage falls back to sampled scene
   activity and chronological windows.
2. Choose the local provider, review transcript excerpts, source ranges,
   scores and warnings. Select hooks or save reusable clip records. A score
   is a heuristic estimate of attention/clarity/emphasis, not a virality promise.
3. Enter Hook Variation Studio, select a style, number (1–20), hook bounds,
   categories and a repetition strategy. Choose a distinct set or allow reuse.
   If there aren't enough eligible nonoverlapping hooks, the batch creates fewer
   than requested and keeps the requested/generated counts. An optional control
   contains the unchanged master timeline.
4. For controlled testing use the same effect settings, aspect and master. For
   creative exploration choose changing motion, transition and/or sound gain.
   Default cold open retains the original body. Seamless extraction requires a
   timeline hook with a reasonable boundary confidence; review remaining context
   yourself. Condensed replay uses a complete shorter measured phrase if present.
   Continuity recommendation conservatively retains the body. Explicitly allow
   shortening when imposing a duration cap; a control is not shortened.
5. Optional licensed sound: upload a sound to the existing Brand Kit sound
   library (Series Studio). Select it, record ownership/licensing details with
   **Record sound license**, and set time/gain/duration; auto sound uses the
   selected kit's licensed sound. Original and licensed sounds only. No assets
   are bundled or downloaded. Hook headline is entered manually; collision-free
   placement uses existing branded layer boxes. Caption style overrides use
   existing Caption Studio field names, e.g. `{"color":"#FFFFFF","keyword":"#FAAF3C","size":52}`.
6. Review cards, select several and render 3/5/10-second openings or hook-only
   previews. Play the actual encoded previews independently. Select full exports
   after approval. Edit/replace/trim hook, motion, transitions, sound and text;
   lock a variation or individual components during regeneration. Preview a new
   revision after editing. **Refresh jobs** refreshes results if the edit form is
   open. Duplicate, rename, detach/link, restore and sync are available. A sync
   that changes timing requires analysis of the new master and an explicitly
   selected new hook (select exactly one on the discovery screen, return to
   review, then Sync latest master). Review again after any such changes.
7. Export selected/approved versions in the four existing aspect presets.
   Every variation uses the existing job queue and pins its saved master and
   variation revisions. It has independent cancellation and retry, including
   a retry of the original frozen render. Existing version deletion is available
   in ordinary editor Review. Download MP4, thumbnail, separate SRT when
   available, and JSON manifest. Manual performance records carry the variation
   revision for future analytics integration; they do not publish or fetch stats.
8. Save generation settings at project, series or Brand Kit scope. Custom
   styles can be saved as named copies and imported/exported as JSON.
   Clip library entries retain source/master references, title, category,
   transcript, tags, rating and favorite. Switch to the originating project to
   create a standalone clip from a global library entry.

## External provider configuration (optional)

The server defaults to local analysis; no credentials or paid calls are needed.
For opt-in candidate transcript ranking only, set **one** provider in the
terminal environment before starting the editor:

```sh
export OPENAI_API_KEY='YOUR_KEY'
export HERK_OPENAI_MODEL='YOUR_JSON_CAPABLE_MODEL'
# or
export GEMINI_API_KEY='YOUR_KEY'
export HERK_GEMINI_MODEL='YOUR_JSON_CAPABLE_MODEL'
npm start
```

Keep keys out of git, project JSON, screenshots, and browser storage. Model
names are explicitly configured by the user. Selecting a provider and Analyze
may incur API charges. The endpoint receives at most 120 excerpts, each limited
to 300 characters, plus candidate IDs/categories/durations. The model may only
rank existing locally validated candidates; it cannot invent footage, change
timestamps or generate quotes. No full video/keyframes are transmitted. Missing
keys/models, timeouts, invalid responses and provider failures fall back locally.
Live provider calls were not tested using account credentials.

## Architecture and migration

- `smart-analysis.mjs`: analysis configuration, exact 30fps edit-clock validation,
  transcript/pause/scene boundaries, visual-motion sampling, heuristic scoring,
  optional external ranking, time-window remapping and on-disk cache.
- `smart-options.mjs`: shared option validation, built-in style seeds.
- `smart-variations.mjs`: additive project `smart.version=1` structure,
  analysis results, pinned master records, configurations, library, batches,
  revisions and manual performance records; non-destructive render planning.
- `smart-render.mjs`: cached rendering of the original timeline via
  `renderProject`, separate source-layer hook zoom/overlay rendering, frame and
  sample range assembly, duration checks, transitions, SFX mixing and SRT
  remapping. A hook transition uses a held initial body frame beneath the
  outgoing hook; the original body frames and speech remain intact.
- `server.mjs`: existing atomic JSON mutation and single-worker queue;
  queued/running variations recover as pinned jobs. An analysis task runs in
  the background; there is one analysis at a time and a single FFmpeg render
  worker. Source assets stay in place. Smart cache and derived masters live
  under the project's ignored data folder and are removed when a project is
  deleted. Disk cache is not yet automatically evicted.
- `series-plan.mjs`, `series-store.mjs`: optional version-compatible hook
  preferences for kits/series/episodes, custom style metadata and licensing.
- New browser pages/assets `smart.html`, `smart.js`, `smart.css`, linked from
  the existing editor and Series Studio. No new database or destructive
  migration. Legacy projects acquire Smart state only on use.

## QA

```sh
npm run test:smart
npm run test:editor
```

Synthetic tests cover exact five-second segmentation, adaptive boundaries,
threshold behavior, later hooks, five distinct hooks plus a control, word time
mapping, master immutability, lock/regenerate/restore/sync, seamless extraction,
explicit trim protection, actual audio/video rendering with zoom, crossfade and
licensed synthetic tone, subtitle order, media immutability, standalone clips,
silent visual content, persistent API approval and a real queued preview.
Existing tests cover the base editor's DNY layouts, B-roll, captions, overlays,
zoom, timelines, audio, section removal and export sizes. The combined suite passed
75/75; all six Smart tests passed again after tightening partial-speech boundary
selection. A synthetic 48-second test pattern with invented caption text and
tone produced five distinct hooks plus a control and three completed 3-second
preview jobs. The new browser screens were loaded and captured in WebKitGTK;
no private footage was used. Browser video/audio playback on the user's Mac and
full interactive cross-browser E2E still require validation.

### Screenshots (synthetic QA fixture)

![Smart Clipper discovery results](images/smart-discovery.jpg)

![Hook generation settings](images/smart-generation.jpg)

![Three rendered opening previews](images/smart-review.jpg)

Caption and score examples in the fixture are illustrative only; they are not
statements by the user or actual audience performance.

## Known limits / follow-up before production-ready

This is a **draft** implementation: the complete requested specification is not
yet delivered. In particular:

- AI ranks transcript candidates; richer multimodal scene semantics, facial
  tracking, speaker diarization, emotional inference, AI boundary generation,
  intensity features beyond sampled visual activity, keyframes and robust
  narrative/sentence detection are deferred. No fake word timing is produced.
  Segment-only boundary trims may retain a whole subtitle despite partial speech;
  preview is required. Exact fixed cuts necessarily may interrupt speech.
- Camera effects map to existing precision zooms with manual focus. Separate
  subject tracking, arbitrary zoom-event lists, truly different snap/impact
  motion algorithms and sophisticated camera shake are deferred. When existing
  B-roll/transition boundaries preclude a zoom it falls back visibly with a warning.
- Implemented transitions use existing FFmpeg xfade variants (crossfade, dip,
  slide, wipe, blur and pixelize), hard cut and end fades. Dedicated hook entry /
  CTA entry / outro exit controls, custom assets, true whip/glitch/zoom blur,
  easing/direction controls beyond implemented variants and audio pre/post-roll
  are deferred. SFX placement is one licensed cue over the opening with short
  fades, adjustable gain and limiting; multi-cue word/event placement and
  separate hook-side music ducking are deferred.
- Manual headline and optional caption-style JSON use existing renderers.
  AI headline suggestions, semantic phrase emphasis, hook-specific caption
  animation UI, rich draggable variation timeline, component reorder and
  automatic semantic collision resolution are not yet implemented.
- Linked and detached variations pin frozen revisions with metadata; no new
  duplicated source media. Promote-to-master, archival restore of deleted
  variations, cross-project asset sharing/reuse, clip-library thumbnails/usage
  automation, rich library sorting, bulk effect editor and independent editable
  project materialization are deferred.
- Export supports the existing four preset aspects (and the active layout's
  custom dimensions when compatible). No custom per-job width/height form,
  transparent MOV, CSV manifest, user-controlled concurrent workers, advanced
  proxy rendering, custom filename templates, live Metricool integration or
  automated performance ingestion. Full master/hook renders can be expensive;
  cached master output is shared between matching jobs but hook renders are
  presently separate. Validation avoids discarding narrative automatically.
- Live OpenAI/Gemini, browser playback on Intel Mac, long interviews with
  real speech, mixed-source branded episode variation renders, restart/retry
  across all formats and complete end-to-end UI validation still need dedicated
  representative testing. Do not treat this draft as production-ready.

Original footage, project timeline, Series Studio, Brand Kits, captions, overlay
layers, B-roll, zooms and rendering are retained. Review the synthetic evidence,
test with copies of representative real projects, then promote the PR when the
remaining acceptance criteria are met.
