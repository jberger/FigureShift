# FigureShift — "Create QR Image" utility design

**Date:** 2026-07-03
**Status:** Approved; core feature implemented on `feature/machine-tag-qr-image`.
Revised 2026-07-03 to rename the format to **Machine Tag** and add color/width
options. Revised 2026-07-04 with modal refinements: "Name"→"Title" + a Title/
Details swap, an all-photos source dropdown, and two save buttons ("Save to
Machine" / "Save to Location…").
**Requested by:** Ted Munk (owner of the Typewriter Database) — a real user pain point; delivering this for him is a goal.

## Goal

Add a self-contained utility inside FigureShift that composes a printable image
from a photo, a QR code, and text — independent of the TWDB push pipeline. The
first (and, for v1, only) format is the **Machine Tag**: a variable-height image
(default 475px wide) with a front-facing photo, a QR code linking to the
machine's TWDB page, and machine-detail text. It originated as Ted's hand-made
**thermal receipt tag** for case tags and letters; the format now defaults to his
original grayscale/475px look but exposes color and width as options.

The design leaves a clean seam for future formats (e.g. a full-color image with a
corner-embedded QR) without reworking v1.

## Scope

**In scope (v1)**

- A **"Create QR Image…" menu item** that opens the utility blank (works even
  with no library open).
- A per-machine **"Create QR Image" button** on the review screen that opens the
  utility pre-filled from that machine.
- **One format/mode:** the Machine Tag described below.
- A pluggable `TagMode` seam so additional modes can be added later.

**Out of scope (deferred, noted so the seams exist)**

- **Collection-wide batch generation** — generate tags for many machines at once.
- **Additional modes** — e.g. full-color with a corner QR in a contrasting color.
- **Direct print integration** — v1 produces a PNG file the user prints himself.

## Background: relevant existing state (verified)

- **Machine model** (`machineYaml.ts`): `MachineDoc` has `make`, `model`, `year`,
  `serialNo`, and `photos: MachinePhoto[]` where `PhotoRole` is
  `'cover' | 'typeSample' | 'gallery' | 'skip'`. The `cover` role is the
  front-facing photo.
- **TWDB URL** (`machine.twdb.yaml`, `TwdbDoc.twdbUrl`): populated only *after* a
  machine is pushed (`push.ts`). Un-pushed machines have no URL — handled by the
  utility's editable URL field (blank + hint when absent).
- **`skip` is excluded from upload** (`pushPlan.ts`): photos with role `skip`
  are not pushed; a `skip` photo with no `twdbPhotoId` is simply ignored (not
  marked for deletion). So a generated tag registered as `skip` never uploads.
- **Rescan de-dups against `machine.yaml`** (`rescan.ts`): `reconcileMachineDir`
  reports only on-disk files *not already in* `machine.yaml`. Writing the PNG and
  appending it to `machine.yaml` in the same step keeps rescan from re-flagging it.
- **Scanner caveat** (`library.ts` `findMachineDirs`): recurses and treats *any*
  folder directly containing an image as a machine. Therefore the utility writes
  the PNG **directly into the existing machine folder** (never a new subfolder,
  which would spawn a phantom machine) — and, standalone, outside the library.
- **Settings** (`settings.ts`): human-editable `settings.yaml` in the per-user
  app-data dir — the place for tag defaults. This design adds a `qrTag` section:
  `defaultRotationDeg` (0), `defaultColorMode` (`'grayscale'`), and
  `defaultWidthPx` (475). `buildPrefill` seeds the corresponding `TagInputs`
  fields from these.

## The machine-tag format

- **Canvas:** adjustable width (**default 475px**, clamped 100–2000), variable
  height, white background, black elements. Output is **PNG** (lossless, crisp
  for thermal printing).
- **Color mode:** `grayscale` (default — Ted's original) or `color`. The mode
  affects **only the photo**; the QR and text are **always black-on-white** so
  the code always scans and text stays crisp, regardless of mode.
- **Width** is a per-tag input defaulting to 475px. Photo scale, QR size, and
  text wrapping all derive from the chosen width.
- **Stacked top → bottom:**
  1. **Photo** — the selected photo scaled to the chosen width, **rotated** by
     the chosen angle (0/90/180/270); desaturated to grayscale when
     `colorMode === 'grayscale'`, drawn as-is when `'color'`.
  2. **QR code** — encodes the machine's TWDB URL, high error-correction level,
     near-full-width, centered, black on white.
  3. **Text** — left-aligned: an optional *label* line (e.g. "Weapon of
     Choice:"), a bold *name* line (a free-text nickname), and a bold *details*
     line (e.g. "1956 Empire Aristocrat").
- **Height** is computed from the composed content (two-pass: measure text and
  scaled photo/QR, size the canvas, then draw).

Reference: Ted's sample output (`~/Downloads/munk_sample.jpg`) — grayscale,
475px wide, photo rotated 90°, large QR, three text lines. The default
configuration should visually match it.

## The utility UI

A modal "screen" (`QrImageModal.tsx`), reachable from the menu even with no
library open. Contents:

- **Photo:** a preview plus a source control.
  - *Machine-triggered:* a **dropdown listing all of that machine's photos**
    (filename + role shown, including any prior `qr-image.png`), defaulting to
    the `cover` photo (fallback order if no cover: `typeSample` → first
    `gallery` → none). Selecting a different entry loads that image's bytes via
    the existing `photo:read` IPC (guarded to the library) and re-renders the
    preview.
  - *Standalone:* a **file picker**.
- **URL:** editable text field. Machine-triggered pre-fills `twdbUrl`; blank with
  a hint ("Upload to TWDB first to get a QR link") when the machine isn't pushed.
- **Text:** three editable fields — *label*, *title*, *details* — with a **⇅ Swap**
  control between *title* and *details* that swaps their current values (for users
  who prefer the machine details as the headline). Machine-triggered pre-fills
  *details* as `{year} {make} {model}` (omitting blanks); *label* and *title*
  start empty for the user to fill (e.g. Ted's "Weapon of Choice:" + nickname).
- **Rotation:** a control for 0/90/180/270 (default from settings, initially 0).
- **Color mode:** a two-option toggle, grayscale / color (default from settings,
  initially grayscale).
- **Width:** a numeric field in px (default from settings, initially 475),
  clamped 100–2000. Accepts free typing; clamps on blur.
- **Mode selector:** only "Machine tag" for now (present so the seam is visible).
- **Live preview:** a visible canvas rendering the current inputs.
- **Save controls:** two buttons — **Save to Machine** and **Save to Location…**
  (see Output behavior). *Save to Machine* is disabled in the standalone case.

### Pre-fill (machine-triggered)

`buildPrefill(machine, twdb, settings) → TagInputs`:
- `photo` = cover (fallback typeSample → first gallery)
- `url` = `twdb.twdbUrl` (may be undefined)
- `details` = `formatDetails(year, make, model)`
- `label` = `''`, `title` = `''`
- `rotationDeg` = settings default (0)
- `colorMode` = settings default (`'grayscale'`)
- `widthPx` = settings default (475)

The `qrTag:prefill` IPC returns, alongside the `TagInputs`, the machine's full
photo list (`{ file, role }[]`) and the selected filename, so the modal can
populate the photo dropdown.

## Output behavior

Two save actions, exposed as separate buttons:

- **Save to Machine** (only when opened from a machine): write the PNG **into the
  machine's folder** with a deterministic filename (e.g. `qr-image.png`), and
  append/update a `machine.yaml` photo entry `{ file: 'qr-image.png', role:
  'skip' }`. Regenerating overwrites the same file and reuses the same entry (no
  duplicates). Result: the tag is tracked, visible in the photo grid, and
  **excluded from TWDB upload** by the existing `skip` handling. No scanner
  change needed. The button is **disabled in the standalone case** (no machine).
  Labeled "Save to Machine" (not "Gallery") precisely because it never uploads.
- **Save to Location…** (always available, both machine and standalone): a save
  dialog, defaulting to the **Desktop**, writing the PNG wherever the user picks.
  Independent of the `skip`/machine bookkeeping.

## Rendering approach

Compose the tag with an **offscreen HTML5 Canvas in the renderer** (Chromium):

1. Draw the photo with a canvas rotation transform, scaled to the chosen width;
   desaturate to grayscale only when `colorMode === 'grayscale'`.
2. Generate the QR with the pure-JS **`qrcode`** npm library (no native deps) and
   draw it.
3. Measure and draw the text with a **bundled open-licensed font** so output is
   identical across macOS/Windows/Linux.
4. Export the canvas to PNG bytes; hand them to the main process to write to disk.

**Why not sharp + SVG in the main process:** reliable cross-platform *text/font*
rendering would depend on pango/fontconfig being present in the packaged app,
which is fragile on Windows/Linux. Chromium renders text natively and lets us
embed a font. (sharp is still available if a future mode needs heavy pixel ops.)

## Components (isolation & interfaces)

- `src/main/qrTag/prefill.ts` — **pure**, runs in **main** (where machine data is
  read): `formatDetails(year?, make?, model?): string`;
  `buildPrefill(machine: MachineDoc, twdb: TwdbDoc, settings: Settings): TagInputs`.
  Unit-tested.
- `src/renderer/qrTag/layout.ts` — **pure**, runs in the **renderer** (drawing
  time): `computeMachineTagLayout(widthPx, photoDims, qrSize, textMetrics) → {
  zones, totalHeight }`. Width is an explicit input (the previously-hardcoded
  475 generalized). Unit-tested.
- `src/renderer/qrTag/render.ts` — canvas drawing (photo/QR/text) → PNG `Blob`.
  Consumes `layout.ts`.
- `src/renderer/qrTag/qr.ts` — thin wrapper over `qrcode` (`toDataURL`/`toCanvas`
  with the chosen error-correction level). Unit-testable at the options level.
- `src/renderer/QrImageModal.tsx` — the UI + live preview.
- **Main IPC:** read a machine's photo bytes for the preview/prefill; save PNG
  (into the machine folder + `machine.yaml` skip entry, or via save dialog).
- **Menu + machine-card wiring** (`main.ts` menu; review-screen card button).
- `TagMode` interface + a registry, with the `machine-tag` implementation — the
  future-mode seam. `interface TagMode { id: string; label: string;
  render(inputs: TagInputs, canvas): Promise<Blob>; }`.

### Data model

```ts
interface TagInputs {
  photoDataUrl?: string;              // selected/loaded source image
  rotationDeg: 0 | 90 | 180 | 270;
  colorMode: 'grayscale' | 'color';  // default 'grayscale'; affects photo only
  widthPx: number;                    // default 475, clamped 100–2000
  url?: string;                       // QR target (may be blank)
  label?: string;                     // small, regular weight
  title?: string;                     // bold (formerly "name")
  details?: string;                   // bold; pre-filled "{year} {make} {model}"
  modeId: string;                     // 'machine-tag' for v1
}
```

## Error handling

- **No photo:** allow generation (QR + text only) with a note.
- **No URL:** omit the QR block; render photo + text.
- **Unreadable image / QR failure / save failure:** inline error in the modal;
  never crash.
- **Machine-triggered save:** if writing into the machine folder or updating
  `machine.yaml` fails, surface the error and do not leave a half-written entry.

## Testing / verification

- **Unit tests (pure):** `formatDetails` (blank omission, ordering),
  `buildPrefill` (cover→typeSample→gallery fallback; url passthrough; seeds
  `colorMode`/`widthPx`/`rotationDeg` from settings defaults),
  `computeMachineTagLayout` (zone rects + total height at the default 475px **and**
  a non-default width — zones/height scale correctly), and the `qr.ts` options
  wrapper (correct error-correction level, url passed).
- **Canvas rendering** is not meaningfully unit-testable in jsdom, so it gets a
  **manual visual verification**: generate a tag from a real, pushed machine;
  confirm the image renders at the chosen width, the QR **scans to the machine's
  TWDB URL**, and the default (grayscale/475px) result visually matches Ted's
  sample. Also verify a `color`-mode tag keeps the photo in color while the QR
  still scans, a non-475 width renders at that width, and the machine-triggered
  file lands in the folder as a `skip` photo and is not uploaded on the next push.

## New dependency

- **`qrcode`** (MIT, pure JS) — QR generation, no native addon.
- One **bundled open-licensed font** (e.g. a condensed/slab face) for consistent
  cross-platform text; ship it in `assets/` and load via CSS `@font-face` with an
  embedded/`file://` source available to the renderer.

## Open items for implementation time (not blockers)

- Exact bundled font choice and licensing (pick one OFL/Apache face).
- Exact typographic sizes/margins to match Ted's sample (tune during the visual
  verification).
- Whether to expose a default-rotation setting in `settings.yaml` now or later
  (the field is cheap; default 0).
