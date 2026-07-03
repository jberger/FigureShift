# FigureShift — "Create QR Image" utility design

**Date:** 2026-07-03
**Status:** Approved, implementation deferred (spec only)
**Requested by:** Ted Munk (owner of the Typewriter Database) — a real user pain point; delivering this for him is a goal.

## Goal

Add a self-contained utility inside FigureShift that composes a printable image
from a photo, a QR code, and text — independent of the TWDB push pipeline. The
first (and, for v1, only) format is Ted's **thermal receipt tag**: a 475px-wide,
variable-height, grayscale image with a front-facing photo, a QR code linking to
the machine's TWDB page, and machine-detail text. Ted currently makes these by
hand for case tags and letters.

The design leaves a clean seam for future formats (e.g. a full-color image with a
corner-embedded QR) without reworking v1.

## Scope

**In scope (v1)**

- A **"Create QR Image…" menu item** that opens the utility blank (works even
  with no library open).
- A per-machine **"Create QR Image" button** on the review screen that opens the
  utility pre-filled from that machine.
- **One format/mode:** the thermal tag described below.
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
  app-data dir — the place for tag defaults (e.g. default rotation).

## The thermal-tag format

- **Canvas:** 475px wide (fixed), variable height, white background, black
  elements, grayscale throughout. Output is **PNG** (lossless, crisp for thermal
  printing).
- **Stacked top → bottom:**
  1. **Photo** — the selected photo scaled to 475px wide, **rotated** by the
     chosen angle (0/90/180/270), converted to grayscale.
  2. **QR code** — encodes the machine's TWDB URL, high error-correction level,
     near-full-width, centered, black on white.
  3. **Text** — left-aligned: an optional *label* line (e.g. "Weapon of
     Choice:"), a bold *name* line (a free-text nickname), and a bold *details*
     line (e.g. "1956 Empire Aristocrat").
- **Height** is computed from the composed content (two-pass: measure text and
  scaled photo/QR, size the canvas, then draw).

Reference: Ted's sample output (`~/Downloads/munk_sample.jpg`) — photo rotated
90°, large QR, three text lines. The implementation should visually match it.

## The utility UI

A modal "screen" (`QrImageModal.tsx`), reachable from the menu even with no
library open. Contents:

- **Photo:** a preview plus a source control.
  - *Machine-triggered:* a **dropdown listing that machine's photos**, defaulting
    to the `cover` photo (fallback order if no cover: `typeSample` → first
    `gallery` → none).
  - *Standalone:* a **file picker**.
- **URL:** editable text field. Machine-triggered pre-fills `twdbUrl`; blank with
  a hint ("Upload to TWDB first to get a QR link") when the machine isn't pushed.
- **Text:** three editable fields — *label*, *name*, *details*. Machine-triggered
  pre-fills *details* as `{year} {make} {model}` (omitting blanks); *label* and
  *name* start empty for the user to fill (e.g. Ted's "Weapon of Choice:" +
  nickname).
- **Rotation:** a control for 0/90/180/270 (default from settings, initially 0).
- **Mode selector:** only "Thermal tag" for now (present so the seam is visible).
- **Live preview:** a visible canvas rendering the current inputs.
- **Save** button.

### Pre-fill (machine-triggered)

`buildPrefill(machine, twdb) → TagInputs`:
- `photo` = cover (fallback typeSample → first gallery)
- `url` = `twdb.twdbUrl` (may be undefined)
- `details` = `formatDetails(year, make, model)`
- `label` = `''`, `name` = `''`
- `rotationDeg` = settings default (0)

## Output behavior

- **Machine-triggered:** write the PNG **into the machine's folder** with a
  deterministic filename (e.g. `qr-image.png`), and append/update a
  `machine.yaml` photo entry `{ file: 'qr-image.png', role: 'skip' }`.
  Regenerating overwrites the same file and reuses the same entry (no
  duplicates). Result: the tag is tracked, visible in the photo grid, and
  **excluded from TWDB upload** by the existing `skip` handling. No scanner
  change needed.
- **Standalone (no machine):** a save dialog, defaulting to the **Desktop**. The
  `skip` concept does not apply (there is no machine).

## Rendering approach

Compose the tag with an **offscreen HTML5 Canvas in the renderer** (Chromium):

1. Draw the photo with a canvas rotation transform, then desaturate to grayscale.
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
  `buildPrefill(machine: MachineDoc, twdb: TwdbDoc): TagInputs`. Unit-tested.
- `src/renderer/qrTag/layout.ts` — **pure**, runs in the **renderer** (drawing
  time): `computeThermalLayout(photoDims, qrSize, textMetrics) → { zones,
  totalHeight }`. Unit-tested.
- `src/renderer/qrTag/render.ts` — canvas drawing (photo/QR/text) → PNG `Blob`.
  Consumes `layout.ts`.
- `src/renderer/qrTag/qr.ts` — thin wrapper over `qrcode` (`toDataURL`/`toCanvas`
  with the chosen error-correction level). Unit-testable at the options level.
- `src/renderer/QrImageModal.tsx` — the UI + live preview.
- **Main IPC:** read a machine's photo bytes for the preview/prefill; save PNG
  (into the machine folder + `machine.yaml` skip entry, or via save dialog).
- **Menu + machine-card wiring** (`main.ts` menu; review-screen card button).
- `TagMode` interface + a registry, with the `thermal` implementation — the
  future-mode seam. `interface TagMode { id: string; label: string;
  render(inputs: TagInputs, canvas): Promise<Blob>; }`.

### Data model

```ts
interface TagInputs {
  photoDataUrl?: string;              // selected/loaded source image
  rotationDeg: 0 | 90 | 180 | 270;
  url?: string;                       // QR target (may be blank)
  label?: string;                     // small, regular weight
  name?: string;                      // bold
  details?: string;                   // bold; pre-filled "{year} {make} {model}"
  modeId: string;                     // 'thermal' for v1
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
  `buildPrefill` (cover→typeSample→gallery fallback; url passthrough),
  `computeThermalLayout` (zone rects + total height for representative inputs),
  and the `qr.ts` options wrapper (correct error-correction level, url passed).
- **Canvas rendering** is not meaningfully unit-testable in jsdom, so it gets a
  **manual visual verification**: generate a tag from a real, pushed machine;
  confirm the image is 475px wide, the QR **scans to the machine's TWDB URL**,
  and the result visually matches Ted's sample. Also verify the machine-triggered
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
