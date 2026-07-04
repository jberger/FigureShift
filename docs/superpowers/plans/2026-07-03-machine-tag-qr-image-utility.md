# Machine Tag (Create QR Image) Utility — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a self-contained "Create QR Image" utility that composes a printable **Machine Tag** PNG (photo + QR + text) from a machine or standalone, with grayscale/color and adjustable width options (defaulting to Ted's original grayscale / 475px).

**Architecture:** Pure logic (prefill, layout) is unit-tested in isolation; the QR wrapper wraps the `qrcode` npm library; a canvas-based renderer in the renderer process composes the image (Chromium renders text with a bundled font); main-process IPC reads machine data and writes output. A `TagMode` registry leaves a seam for future formats. Spec: `docs/superpowers/specs/2026-07-03-figureshift-qr-image-utility-design.md`.

**Tech Stack:** Electron + React 19 + TypeScript, Vite (electron-forge), Vitest (node env), `yaml`, new deps `qrcode` and `@fontsource/roboto-condensed`.

## Global Constraints

- **Format defaults (Ted's original):** width **475px** (clamped 100–2000), color mode **grayscale**, rotation **0°**. Grayscale/color affects **only the photo**; QR and text are **always black-on-white**.
- **QR error-correction level:** always `'H'` (high), so the code survives thermal printing.
- **Output:** PNG. Machine-triggered writes `qr-image.png` **into the existing machine folder** (never a subfolder) and records it in `machine.yaml` as a `{ role: 'skip' }` photo (excluded from TWDB upload; no duplicate entry on regeneration).
- **Renderer bundle safety:** modules imported by the renderer must not pull Node built-ins. When a shared module needs types from `src/main/machineYaml.ts`, import them with `import type` only.
- **Tests:** Vitest, `*.test.ts` beside the source (node environment, matching existing tests). Run the whole suite with `npm test`; a single file with `npx vitest run <path>`.
- **Mode id / label:** the v1 mode is `id: 'machine-tag'`, `label: 'Machine tag'`.
- **Changelog:** when the feature lands, add a user-facing entry to `## [Unreleased]` in `CHANGELOG.md`.

---

### Task 1: Pure prefill + settings defaults (`prefill.ts`)

Pure, main-side module: the `TagInputs` shape, format/clamp/default helpers, and machine prefill. No Electron or `fs` imports (only `import type` from `machineYaml`), so the renderer can safely import its types and pure helpers.

**Files:**
- Create: `src/main/qrTag/prefill.ts`
- Create (test): `src/main/qrTag/prefill.test.ts`
- Modify: `src/main/settings.ts` (add the `qrTag` settings shape)

**Interfaces:**
- Consumes: `MachineDoc`, `TwdbDoc`, `MachinePhoto` (type-only) from `../machineYaml`.
- Produces:
  - `interface TagInputs { photoDataUrl?: string; rotationDeg: 0|90|180|270; colorMode: 'grayscale'|'color'; widthPx: number; url?: string; label?: string; name?: string; details?: string; modeId: string; }`
  - `interface QrTagDefaults { rotationDeg: 0|90|180|270; colorMode: 'grayscale'|'color'; widthPx: number; }`
  - `interface Prefill { inputs: TagInputs; photoFile?: string; }`
  - Constants `DEFAULT_WIDTH = 475`, `WIDTH_MIN = 100`, `WIDTH_MAX = 2000`, `MACHINE_TAG_MODE_ID = 'machine-tag'`.
  - `clampWidth(n: number): number`
  - `resolveQrTagDefaults(raw: QrTagSettings | undefined): QrTagDefaults`
  - `formatDetails(year?: string, make?: string, model?: string): string`
  - `pickPrefillPhoto(photos: MachinePhoto[]): string | undefined`
  - `buildPrefill(machine: MachineDoc, twdb: TwdbDoc, defaults: QrTagDefaults): Prefill`
  - `blankInputs(defaults: QrTagDefaults): TagInputs`
- `src/main/settings.ts` adds: `interface QrTagSettings { defaultRotationDeg?: number; defaultColorMode?: 'grayscale'|'color'; defaultWidthPx?: number; }` and `qrTag?: QrTagSettings` on `Settings`; plus `getQrTagSettings(): QrTagSettings | undefined` (returns `readSettings().qrTag`).

- [ ] **Step 1: Add the `qrTag` shape to settings**

In `src/main/settings.ts`, extend the `Settings` interface and add a reader:

```ts
export interface QrTagSettings {
  defaultRotationDeg?: number;
  defaultColorMode?: 'grayscale' | 'color';
  defaultWidthPx?: number;
}

export interface Settings {
  libraryRoot?: string;
  qrTag?: QrTagSettings;
  // Future: makeAliases?: Record<string, string>; (user-defined aliases)
}
```

Add at the end of the file:

```ts
export function getQrTagSettings(): QrTagSettings | undefined {
  return readSettings().qrTag;
}
```

- [ ] **Step 2: Write the failing test**

Create `src/main/qrTag/prefill.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import {
  clampWidth,
  resolveQrTagDefaults,
  formatDetails,
  pickPrefillPhoto,
  buildPrefill,
  blankInputs,
  DEFAULT_WIDTH,
  MACHINE_TAG_MODE_ID,
} from './prefill';
import type { MachineDoc, TwdbDoc, MachinePhoto } from '../machineYaml';

const photos = (roles: MachinePhoto['role'][]): MachinePhoto[] =>
  roles.map((role, i) => ({ file: `${role}-${i}.jpg`, role }));

describe('clampWidth', () => {
  it('keeps in-range values', () => expect(clampWidth(600)).toBe(600));
  it('clamps below the floor and above the ceiling', () => {
    expect(clampWidth(10)).toBe(100);
    expect(clampWidth(9999)).toBe(2000);
  });
  it('falls back to the default for NaN', () => expect(clampWidth(NaN)).toBe(DEFAULT_WIDTH));
});

describe('resolveQrTagDefaults', () => {
  it('uses Ted originals when settings are absent', () => {
    expect(resolveQrTagDefaults(undefined)).toEqual({ rotationDeg: 0, colorMode: 'grayscale', widthPx: 475 });
  });
  it('honors overrides and clamps width', () => {
    expect(resolveQrTagDefaults({ defaultRotationDeg: 90, defaultColorMode: 'color', defaultWidthPx: 5000 }))
      .toEqual({ rotationDeg: 90, colorMode: 'color', widthPx: 2000 });
  });
  it('ignores a non-90-multiple rotation and falls back to 0', () => {
    expect(resolveQrTagDefaults({ defaultRotationDeg: 45 }).rotationDeg).toBe(0);
  });
});

describe('formatDetails', () => {
  it('joins present parts with spaces', () => expect(formatDetails('1956', 'Empire', 'Aristocrat')).toBe('1956 Empire Aristocrat'));
  it('omits blanks and trims', () => expect(formatDetails(undefined, 'Empire', '')).toBe('Empire'));
  it('returns empty string when all blank', () => expect(formatDetails('', '', '')).toBe(''));
});

describe('pickPrefillPhoto', () => {
  it('prefers cover', () => expect(pickPrefillPhoto(photos(['gallery', 'cover', 'typeSample']))).toBe('cover-1.jpg'));
  it('falls back cover→typeSample→gallery', () => {
    expect(pickPrefillPhoto(photos(['gallery', 'typeSample']))).toBe('typeSample-1.jpg');
    expect(pickPrefillPhoto(photos(['skip', 'gallery']))).toBe('gallery-1.jpg');
  });
  it('returns undefined when only skip photos exist', () => expect(pickPrefillPhoto(photos(['skip']))).toBeUndefined());
});

describe('buildPrefill', () => {
  const defaults = { rotationDeg: 0 as const, colorMode: 'grayscale' as const, widthPx: 475 };
  const machine: MachineDoc = { make: 'Empire', model: 'Aristocrat', year: '1956', photos: photos(['gallery', 'cover']) };

  it('seeds details, url, photo file, and defaults', () => {
    const twdb: TwdbDoc = { twdbUrl: 'https://typewriterdatabase.com/1956-empire.1234.typewriter', photos: {} };
    const { inputs, photoFile } = buildPrefill(machine, twdb, defaults);
    expect(inputs.details).toBe('1956 Empire Aristocrat');
    expect(inputs.url).toBe(twdb.twdbUrl);
    expect(inputs.label).toBe('');
    expect(inputs.name).toBe('');
    expect(inputs.rotationDeg).toBe(0);
    expect(inputs.colorMode).toBe('grayscale');
    expect(inputs.widthPx).toBe(475);
    expect(inputs.modeId).toBe(MACHINE_TAG_MODE_ID);
    expect(photoFile).toBe('cover-1.jpg');
  });

  it('leaves url undefined for an unpushed machine', () => {
    const { inputs } = buildPrefill(machine, { photos: {} }, defaults);
    expect(inputs.url).toBeUndefined();
  });
});

describe('blankInputs', () => {
  it('produces empty text with the given defaults', () => {
    const out = blankInputs({ rotationDeg: 90, colorMode: 'color', widthPx: 800 });
    expect(out).toEqual({
      rotationDeg: 90, colorMode: 'color', widthPx: 800, modeId: MACHINE_TAG_MODE_ID,
      label: '', name: '', details: '', url: undefined, photoDataUrl: undefined,
    });
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npx vitest run src/main/qrTag/prefill.test.ts`
Expected: FAIL — `Cannot find module './prefill'`.

- [ ] **Step 4: Implement `prefill.ts`**

Create `src/main/qrTag/prefill.ts`:

```ts
import type { MachineDoc, TwdbDoc, MachinePhoto } from '../machineYaml';
import type { QrTagSettings } from '../settings';

export const DEFAULT_WIDTH = 475;
export const WIDTH_MIN = 100;
export const WIDTH_MAX = 2000;
export const MACHINE_TAG_MODE_ID = 'machine-tag';

export interface TagInputs {
  photoDataUrl?: string;
  rotationDeg: 0 | 90 | 180 | 270;
  colorMode: 'grayscale' | 'color';
  widthPx: number;
  url?: string;
  label?: string;
  name?: string;
  details?: string;
  modeId: string;
}

export interface QrTagDefaults {
  rotationDeg: 0 | 90 | 180 | 270;
  colorMode: 'grayscale' | 'color';
  widthPx: number;
}

export interface Prefill {
  inputs: TagInputs;
  photoFile?: string;
}

export function clampWidth(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_WIDTH;
  return Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, Math.round(n)));
}

function normalizeRotation(deg: number | undefined): 0 | 90 | 180 | 270 {
  return deg === 90 || deg === 180 || deg === 270 ? deg : 0;
}

export function resolveQrTagDefaults(raw: QrTagSettings | undefined): QrTagDefaults {
  return {
    rotationDeg: normalizeRotation(raw?.defaultRotationDeg),
    colorMode: raw?.defaultColorMode === 'color' ? 'color' : 'grayscale',
    widthPx: clampWidth(raw?.defaultWidthPx ?? DEFAULT_WIDTH),
  };
}

export function formatDetails(year?: string, make?: string, model?: string): string {
  return [year, make, model].map((s) => s?.trim()).filter(Boolean).join(' ');
}

// cover → typeSample → first gallery → none (skip is never chosen)
export function pickPrefillPhoto(photos: MachinePhoto[]): string | undefined {
  const byRole = (role: MachinePhoto['role']) => photos.find((p) => p.role === role)?.file;
  return byRole('cover') ?? byRole('typeSample') ?? byRole('gallery');
}

export function buildPrefill(machine: MachineDoc, twdb: TwdbDoc, defaults: QrTagDefaults): Prefill {
  const inputs: TagInputs = {
    photoDataUrl: undefined,
    rotationDeg: defaults.rotationDeg,
    colorMode: defaults.colorMode,
    widthPx: defaults.widthPx,
    url: twdb.twdbUrl,
    label: '',
    name: '',
    details: formatDetails(machine.year, machine.make, machine.model),
    modeId: MACHINE_TAG_MODE_ID,
  };
  return { inputs, photoFile: pickPrefillPhoto(machine.photos) };
}

export function blankInputs(defaults: QrTagDefaults): TagInputs {
  return {
    photoDataUrl: undefined,
    rotationDeg: defaults.rotationDeg,
    colorMode: defaults.colorMode,
    widthPx: defaults.widthPx,
    url: undefined,
    label: '',
    name: '',
    details: '',
    modeId: MACHINE_TAG_MODE_ID,
  };
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run src/main/qrTag/prefill.test.ts`
Expected: PASS (all cases green).

- [ ] **Step 6: Commit**

```bash
git add src/main/qrTag/prefill.ts src/main/qrTag/prefill.test.ts src/main/settings.ts
git commit -m "feat: machine-tag prefill + settings defaults (pure)"
```

---

### Task 2: Pure vertical layout (`layout.ts`)

A pure stacking function: given the canvas width and a list of blocks (with heights), compute each block's placed rectangle and the total canvas height. `render.ts` builds the blocks from the photo/QR/text and consumes the result by key. Node-testable (just arithmetic).

**Files:**
- Create: `src/renderer/qrTag/layout.ts`
- Create (test): `src/renderer/qrTag/layout.test.ts`

**Interfaces:**
- Produces:
  - `interface Block { key: string; width: number; height: number; }`
  - `interface PlacedBlock { key: string; x: number; y: number; width: number; height: number; }`
  - `interface LayoutOpts { margin: number; gap: number; centeredKeys?: string[]; }`
  - `interface Layout { placed: PlacedBlock[]; totalHeight: number; }`
  - `computeMachineTagLayout(canvasWidth: number, blocks: Block[], opts: LayoutOpts): Layout`
- Semantics: blocks stack top→bottom starting at `y = margin`, separated by `gap`. A block whose key is in `centeredKeys` is horizontally centered (`x = round((canvasWidth - width) / 2)`); otherwise it is left-aligned at `x = margin`. `totalHeight = lastBottom + margin` (or `margin * 2` when there are no blocks).

- [ ] **Step 1: Write the failing test**

Create `src/renderer/qrTag/layout.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { computeMachineTagLayout } from './layout';

describe('computeMachineTagLayout', () => {
  it('stacks left-aligned blocks with margin + gap', () => {
    const { placed, totalHeight } = computeMachineTagLayout(
      475,
      [
        { key: 'photo', width: 443, height: 100 },
        { key: 'details', width: 200, height: 40 },
      ],
      { margin: 16, gap: 12 },
    );
    expect(placed[0]).toEqual({ key: 'photo', x: 16, y: 16, width: 443, height: 100 });
    expect(placed[1]).toEqual({ key: 'details', x: 16, y: 128, width: 200, height: 40 });
    expect(totalHeight).toBe(184); // 128 + 40 + 16
  });

  it('centers keys listed in centeredKeys', () => {
    const { placed } = computeMachineTagLayout(
      475,
      [{ key: 'qr', width: 200, height: 200 }],
      { margin: 16, gap: 12, centeredKeys: ['qr'] },
    );
    expect(placed[0].x).toBe(138); // round((475 - 200) / 2)
    expect(placed[0].y).toBe(16);
  });

  it('scales with a larger canvas width (centered block re-centers)', () => {
    const { placed, totalHeight } = computeMachineTagLayout(
      800,
      [{ key: 'qr', width: 720, height: 720 }],
      { margin: 20, gap: 10, centeredKeys: ['qr'] },
    );
    expect(placed[0].x).toBe(40); // round((800 - 720) / 2)
    expect(totalHeight).toBe(760); // 20 + 720 + 20
  });

  it('returns margin*2 height for no blocks', () => {
    expect(computeMachineTagLayout(475, [], { margin: 16, gap: 12 }).totalHeight).toBe(32);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/renderer/qrTag/layout.test.ts`
Expected: FAIL — `Cannot find module './layout'`.

- [ ] **Step 3: Implement `layout.ts`**

Create `src/renderer/qrTag/layout.ts`:

```ts
export interface Block {
  key: string;
  width: number;
  height: number;
}

export interface PlacedBlock extends Block {
  x: number;
  y: number;
}

export interface LayoutOpts {
  margin: number;
  gap: number;
  centeredKeys?: string[];
}

export interface Layout {
  placed: PlacedBlock[];
  totalHeight: number;
}

export function computeMachineTagLayout(canvasWidth: number, blocks: Block[], opts: LayoutOpts): Layout {
  const centered = new Set(opts.centeredKeys ?? []);
  const placed: PlacedBlock[] = [];
  let y = opts.margin;
  blocks.forEach((b, i) => {
    if (i > 0) y += opts.gap;
    const x = centered.has(b.key) ? Math.round((canvasWidth - b.width) / 2) : opts.margin;
    placed.push({ ...b, x, y });
    y += b.height;
  });
  const totalHeight = placed.length ? y + opts.margin : opts.margin * 2;
  return { placed, totalHeight };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/renderer/qrTag/layout.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/qrTag/layout.ts src/renderer/qrTag/layout.test.ts
git commit -m "feat: pure vertical layout for the machine tag"
```

---

### Task 3: QR wrapper (`qr.ts`) + `qrcode` dependency

Thin wrapper over the pure-JS `qrcode` library, pinning the error-correction level and quiet-zone margin. Node-testable at the data-URL level (`qrcode`'s `toDataURL` needs no DOM).

**Files:**
- Create: `src/renderer/qrTag/qr.ts`
- Create (test): `src/renderer/qrTag/qr.test.ts`
- Modify: `package.json` (add `qrcode` + `@types/qrcode`)

**Interfaces:**
- Produces:
  - `const QR_OPTIONS: { errorCorrectionLevel: 'H'; margin: number }` (margin `1`).
  - `qrToDataUrl(url: string, sizePx: number): Promise<string>` — PNG data URL, black-on-white.
  - `renderQrToCanvas(canvas: HTMLCanvasElement, url: string, sizePx: number): Promise<void>` — draws into a provided canvas (used by `render.ts`).

- [ ] **Step 1: Add the dependency**

Run: `npm install qrcode@^1.5.4 && npm install --save-dev @types/qrcode`
Expected: `qrcode` under `dependencies`, `@types/qrcode` under `devDependencies` in `package.json`.

- [ ] **Step 2: Write the failing test**

Create `src/renderer/qrTag/qr.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { QR_OPTIONS, qrToDataUrl } from './qr';

describe('qr wrapper', () => {
  it('pins high error correction and a quiet-zone margin', () => {
    expect(QR_OPTIONS.errorCorrectionLevel).toBe('H');
    expect(QR_OPTIONS.margin).toBe(1);
  });

  it('produces a PNG data URL for a TWDB link', async () => {
    const url = await qrToDataUrl('https://typewriterdatabase.com/1956-empire.1234.typewriter', 300);
    expect(url.startsWith('data:image/png;base64,')).toBe(true);
    expect(url.length).toBeGreaterThan(100);
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npx vitest run src/renderer/qrTag/qr.test.ts`
Expected: FAIL — `Cannot find module './qr'`.

- [ ] **Step 4: Implement `qr.ts`**

Create `src/renderer/qrTag/qr.ts`:

```ts
import QRCode from 'qrcode';

// 'H' (30% recovery) keeps the code scannable after thermal printing; margin 1 is a
// minimal quiet zone (the tag already has white space around it).
export const QR_OPTIONS = { errorCorrectionLevel: 'H' as const, margin: 1 };

export function qrToDataUrl(url: string, sizePx: number): Promise<string> {
  return QRCode.toDataURL(url, {
    ...QR_OPTIONS,
    width: sizePx,
    color: { dark: '#000000', light: '#ffffff' },
  });
}

export function renderQrToCanvas(canvas: HTMLCanvasElement, url: string, sizePx: number): Promise<void> {
  return QRCode.toCanvas(canvas, url, {
    ...QR_OPTIONS,
    width: sizePx,
    color: { dark: '#000000', light: '#ffffff' },
  });
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run src/renderer/qrTag/qr.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/qrTag/qr.ts src/renderer/qrTag/qr.test.ts package.json package-lock.json
git commit -m "feat: qrcode wrapper (high EC, quiet zone)"
```

---

### Task 4: Canvas renderer + `TagMode` registry (`render.ts`, `modes.ts`)

The canvas composition (photo → QR → text) and the pluggable-mode seam. Canvas drawing is not meaningfully unit-testable in the node/jsdom environment (per the spec), so this task's automated test covers only the **pure registry** (id/label/lookup); the drawing itself is verified in Task 8's manual pass.

**Files:**
- Create: `src/renderer/qrTag/render.ts`
- Create: `src/renderer/qrTag/modes.ts`
- Create (test): `src/renderer/qrTag/modes.test.ts`

**Interfaces:**
- Consumes: `TagInputs`, `clampWidth`, `MACHINE_TAG_MODE_ID` from `../../main/qrTag/prefill`; `computeMachineTagLayout`, `Block` from `./layout`; `renderQrToCanvas` from `./qr`.
- Produces (`modes.ts`):
  - `interface TagMode { id: string; label: string; render(inputs: TagInputs, canvas: HTMLCanvasElement): Promise<void>; }`
  - `const TAG_MODES: TagMode[]`
  - `getTagMode(id: string): TagMode` (falls back to the first mode if unknown)
- Produces (`render.ts`):
  - `renderMachineTag(inputs: TagInputs, canvas: HTMLCanvasElement): Promise<void>` — sizes `canvas` and draws; used by the modal for both the live preview and export. `TagMode.render` for `machine-tag` delegates here.
  - `FONT_FAMILY = "'Roboto Condensed'"` (loaded in Task 6).

- [ ] **Step 1: Write the failing test (registry only)**

Create `src/renderer/qrTag/modes.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { TAG_MODES, getTagMode } from './modes';
import { MACHINE_TAG_MODE_ID } from '../../main/qrTag/prefill';

describe('tag mode registry', () => {
  it('exposes the machine-tag mode with the right id and label', () => {
    const mode = getTagMode(MACHINE_TAG_MODE_ID);
    expect(mode.id).toBe('machine-tag');
    expect(mode.label).toBe('Machine tag');
  });
  it('falls back to the first mode for an unknown id', () => {
    expect(getTagMode('nope').id).toBe(TAG_MODES[0].id);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/renderer/qrTag/modes.test.ts`
Expected: FAIL — `Cannot find module './modes'`.

- [ ] **Step 3: Implement `render.ts`**

Create `src/renderer/qrTag/render.ts`:

```ts
import { clampWidth, type TagInputs } from '../../main/qrTag/prefill';
import { computeMachineTagLayout, type Block } from './layout';
import { renderQrToCanvas } from './qr';

export const FONT_FAMILY = "'Roboto Condensed'";

// Tunable typography/spacing (match Ted's sample during visual verification).
const MARGIN = 16;
const GAP = 12;
const QR_FRACTION = 0.9; // QR spans 90% of the content width
const LABEL_PX = 22;
const NAME_PX = 34;
const DETAILS_PX = 28;
const LINE_RATIO = 1.3;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load the image.'));
    img.src = src;
  });
}

// Rotate (and optionally desaturate) a photo into an upright offscreen canvas at its natural
// rotated size. Grayscale is applied here so it affects ONLY the photo.
function rotatePhoto(img: HTMLImageElement, deg: 0 | 90 | 180 | 270, grayscale: boolean): HTMLCanvasElement {
  const swap = deg === 90 || deg === 270;
  const c = document.createElement('canvas');
  c.width = swap ? img.naturalHeight : img.naturalWidth;
  c.height = swap ? img.naturalWidth : img.naturalHeight;
  const ctx = c.getContext('2d')!;
  if (grayscale) ctx.filter = 'grayscale(100%)';
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  return c;
}

interface TextLine {
  key: string;
  text: string;
  px: number;
  bold: boolean;
}

function textLines(inputs: TagInputs): TextLine[] {
  const lines: TextLine[] = [];
  if (inputs.label?.trim()) lines.push({ key: 'label', text: inputs.label.trim(), px: LABEL_PX, bold: false });
  if (inputs.name?.trim()) lines.push({ key: 'name', text: inputs.name.trim(), px: NAME_PX, bold: true });
  if (inputs.details?.trim()) lines.push({ key: 'details', text: inputs.details.trim(), px: DETAILS_PX, bold: true });
  return lines;
}

function fontFor(line: TextLine): string {
  return `${line.bold ? 'bold ' : ''}${line.px}px ${FONT_FAMILY}`;
}

export async function renderMachineTag(inputs: TagInputs, canvas: HTMLCanvasElement): Promise<void> {
  const width = clampWidth(inputs.widthPx);
  const contentWidth = width - MARGIN * 2;

  // Prepare the photo (rotated + grayscaled), scaled to the content width.
  let photoCanvas: HTMLCanvasElement | undefined;
  let photoHeight = 0;
  if (inputs.photoDataUrl) {
    const img = await loadImage(inputs.photoDataUrl);
    photoCanvas = rotatePhoto(img, inputs.rotationDeg, inputs.colorMode === 'grayscale');
    photoHeight = Math.round((contentWidth * photoCanvas.height) / photoCanvas.width);
  }

  // Prepare the QR (square) at QR_FRACTION of the content width.
  let qrCanvas: HTMLCanvasElement | undefined;
  let qrSize = 0;
  if (inputs.url?.trim()) {
    qrSize = Math.round(contentWidth * QR_FRACTION);
    qrCanvas = document.createElement('canvas');
    await renderQrToCanvas(qrCanvas, inputs.url.trim(), qrSize);
  }

  // Measure text (needs a context with the right font set).
  const measureCtx = canvas.getContext('2d')!;
  const lines = textLines(inputs);

  // Assemble blocks in stacking order.
  const blocks: Block[] = [];
  if (photoCanvas) blocks.push({ key: 'photo', width: contentWidth, height: photoHeight });
  if (qrCanvas) blocks.push({ key: 'qr', width: qrSize, height: qrSize });
  for (const line of lines) {
    measureCtx.font = fontFor(line);
    const w = Math.ceil(measureCtx.measureText(line.text).width);
    blocks.push({ key: line.key, width: Math.min(w, contentWidth), height: Math.ceil(line.px * LINE_RATIO) });
  }

  const { placed, totalHeight } = computeMachineTagLayout(width, blocks, {
    margin: MARGIN,
    gap: GAP,
    centeredKeys: ['qr'],
  });

  // Size and clear.
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, totalHeight);

  const at = (key: string) => placed.find((p) => p.key === key)!;

  if (photoCanvas) {
    const p = at('photo');
    ctx.drawImage(photoCanvas, p.x, p.y, p.width, p.height);
  }
  if (qrCanvas) {
    const p = at('qr');
    ctx.drawImage(qrCanvas, p.x, p.y, p.width, p.height);
  }
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'top';
  for (const line of lines) {
    const p = at(line.key);
    ctx.font = fontFor(line);
    ctx.fillText(line.text, p.x, p.y);
  }
}
```

- [ ] **Step 4: Implement `modes.ts`**

Create `src/renderer/qrTag/modes.ts`:

```ts
import type { TagInputs } from '../../main/qrTag/prefill';
import { MACHINE_TAG_MODE_ID } from '../../main/qrTag/prefill';
import { renderMachineTag } from './render';

export interface TagMode {
  id: string;
  label: string;
  render(inputs: TagInputs, canvas: HTMLCanvasElement): Promise<void>;
}

const machineTagMode: TagMode = {
  id: MACHINE_TAG_MODE_ID,
  label: 'Machine tag',
  render: renderMachineTag,
};

// Future formats (e.g. full-color with a corner QR) register here.
export const TAG_MODES: TagMode[] = [machineTagMode];

export function getTagMode(id: string): TagMode {
  return TAG_MODES.find((m) => m.id === id) ?? TAG_MODES[0];
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run src/renderer/qrTag/modes.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/qrTag/render.ts src/renderer/qrTag/modes.ts src/renderer/qrTag/modes.test.ts
git commit -m "feat: canvas renderer + TagMode registry for the machine tag"
```

---

### Task 5: Main IPC + preload + type surface

Wire the renderer to main: build prefill (reading machine.yaml/twdb.yaml/settings and the chosen photo bytes), and two save paths (into the machine folder as a `skip` photo, or via a save dialog to the Desktop). Also the menu item's IPC channel. This is integration wiring against Electron — verified in Task 8's manual pass, so it has no standalone unit test.

**Files:**
- Modify: `src/main.ts` (IPC handlers + menu item)
- Modify: `src/preload.ts`
- Modify: `src/figureshift.d.ts`

**Interfaces:**
- Consumes: `buildPrefill`, `blankInputs`, `resolveQrTagDefaults`, `type TagInputs` from `./main/qrTag/prefill`; `readMachineYaml`, `writeMachineYaml`, `readTwdbYaml` from `./main/machineYaml`; `getQrTagSettings` from `./main/settings`.
- Produces IPC (all return `{ ok: boolean; ... }` on failure with `message`):
  - `qrTag:prefill` `(absPath: string | null) → { ok: true; inputs: TagInputs } | { ok: false; message }`. When `absPath` is null → `blankInputs(defaults)`. When set → `buildPrefill(...)`, then read the chosen photo's bytes and fold them into `inputs.photoDataUrl` as a data URL (guarded to `scannedRoot`).
  - `qrTag:saveToMachine` `({ dir, bytes }: { dir: string; bytes: Uint8Array }) → { ok: true; file: 'qr-image.png' } | { ok: false; message }`. Guarded to `scannedRoot`; writes `qr-image.png`; appends a `{ file: 'qr-image.png', role: 'skip' }` photo to `machine.yaml` if absent.
  - `qrTag:saveDialog` `(bytes: Uint8Array) → { ok: true; path: string } | { ok: false; canceled?: true } | { ok: false; message }`. Save dialog defaulting to `Desktop/qr-image.png`.
- Produces `window.figureshift` methods: `qrTagPrefill`, `qrTagSaveToMachine`, `qrTagSaveDialog`, `onCreateQrImage(cb)`.

- [ ] **Step 1: Add a Desktop-default filename constant + data-URL helper import in `main.ts`**

At the top of `src/main.ts`, extend the existing imports:

```ts
import { writeFileSync, readdirSync, readFileSync } from 'node:fs';
import { readMachineYaml, writeMachineYaml, readTwdbYaml, type MachineDoc } from './main/machineYaml';
import { getLibraryRoot, setLibraryRoot, getQrTagSettings } from './main/settings';
import { buildPrefill, blankInputs, resolveQrTagDefaults } from './main/qrTag/prefill';
```

(Replace the existing `machineYaml` and `settings` import lines; leave other imports intact.)

- [ ] **Step 2: Add the IPC handlers**

In `src/main.ts`, after the existing `photo:saveEdit` handler (around line 171), add:

```ts
// Guard: an absolute dir must sit inside the scanned library root.
function insideLibrary(absDir: string): boolean {
  return !!scannedRoot && (absDir === scannedRoot || absDir.startsWith(scannedRoot + path.sep));
}

const IMG_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
};

ipcMain.handle('qrTag:prefill', (_event, absPath: string | null) => {
  const defaults = resolveQrTagDefaults(getQrTagSettings());
  if (!absPath) return { ok: true as const, inputs: blankInputs(defaults) };
  const absDir = path.resolve(absPath);
  if (!insideLibrary(absDir)) return { ok: false as const, message: 'Outside the library.' };
  try {
    const machine = readMachineYaml(absDir);
    const twdb = readTwdbYaml(absDir);
    const { inputs, photoFile } = buildPrefill(machine, twdb, defaults);
    if (photoFile) {
      const ext = path.extname(photoFile).toLowerCase();
      const bytes = readFileSync(path.join(absDir, photoFile));
      inputs.photoDataUrl = `data:${IMG_MIME[ext] ?? 'application/octet-stream'};base64,${bytes.toString('base64')}`;
    }
    return { ok: true as const, inputs };
  } catch (err) {
    return { ok: false as const, message: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle('qrTag:saveToMachine', (_event, { dir, bytes }: { dir: string; bytes: Uint8Array }) => {
  const absDir = path.resolve(dir);
  if (!insideLibrary(absDir)) return { ok: false as const, message: 'Refusing to write outside the library.' };
  const file = 'qr-image.png';
  try {
    writeFileSync(path.join(absDir, file), Buffer.from(bytes));
    const doc: MachineDoc = readMachineYaml(absDir);
    if (!doc.photos.some((p) => p.file === file)) {
      doc.photos = [...doc.photos, { file, role: 'skip' as const }];
      writeMachineYaml(absDir, doc);
    }
    return { ok: true as const, file };
  } catch (err) {
    return { ok: false as const, message: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle('qrTag:saveDialog', async (_event, bytes: Uint8Array) => {
  const r = await dialog.showSaveDialog({
    defaultPath: path.join(app.getPath('desktop'), 'qr-image.png'),
    filters: [{ name: 'PNG image', extensions: ['png'] }],
  });
  if (r.canceled || !r.filePath) return { ok: false as const, canceled: true as const };
  try {
    writeFileSync(r.filePath, Buffer.from(bytes));
    return { ok: true as const, path: r.filePath };
  } catch (err) {
    return { ok: false as const, message: err instanceof Error ? err.message : String(err) };
  }
});
```

- [ ] **Step 3: Add the menu item**

In `buildAppMenu()` in `src/main.ts`, add a "Create QR Image…" item to the File submenu, above the separator:

```ts
{
  label: 'File',
  submenu: [
    { label: 'Open Library Folder…', accelerator: 'CmdOrCtrl+O', click: () => send('menu:changeLibrary') },
    { label: 'Create QR Image…', click: () => send('menu:createQrImage') },
    { label: 'Log Out', click: () => send('menu:logout') },
    { type: 'separator' },
    { role: isMac ? 'close' : 'quit' },
  ],
},
```

- [ ] **Step 4: Expose the methods in preload**

In `src/preload.ts`, add to the `exposeInMainWorld('figureshift', { ... })` object:

```ts
  qrTagPrefill: (absPath: string | null) => ipcRenderer.invoke('qrTag:prefill', absPath),
  qrTagSaveToMachine: (args: { dir: string; bytes: Uint8Array }) =>
    ipcRenderer.invoke('qrTag:saveToMachine', args),
  qrTagSaveDialog: (bytes: Uint8Array) => ipcRenderer.invoke('qrTag:saveDialog', bytes),
  onCreateQrImage: (cb: () => void) => {
    const h = () => cb();
    ipcRenderer.on('menu:createQrImage', h);
    return () => ipcRenderer.removeListener('menu:createQrImage', h);
  },
```

- [ ] **Step 5: Extend the renderer type surface**

In `src/figureshift.d.ts`, add an import and the new methods to the `figureshift` interface:

```ts
import type { TagInputs } from './main/qrTag/prefill';
```

```ts
      qrTagPrefill: (
        absPath: string | null,
      ) => Promise<{ ok: boolean; inputs?: TagInputs; message?: string }>;
      qrTagSaveToMachine: (args: {
        dir: string;
        bytes: Uint8Array;
      }) => Promise<{ ok: boolean; file?: string; message?: string }>;
      qrTagSaveDialog: (
        bytes: Uint8Array,
      ) => Promise<{ ok: boolean; path?: string; canceled?: boolean; message?: string }>;
      onCreateQrImage: (cb: () => void) => () => void;
```

- [ ] **Step 6: Verify it type-checks and the suite still passes**

Run: `npm test`
Expected: PASS (existing + new tests). No new unit tests here — this task is integration wiring, verified end-to-end in Task 8.

- [ ] **Step 7: Commit**

```bash
git add src/main.ts src/preload.ts src/figureshift.d.ts
git commit -m "feat: IPC + menu wiring for the machine-tag utility"
```

---

### Task 6: The modal UI + bundled font (`QrImageModal.tsx`)

The modal screen with photo source, URL, three text fields, rotation, **color toggle**, **width field**, mode selector, live preview, and Save. Bundles the Roboto Condensed font so canvas text is identical across platforms.

**Files:**
- Create: `src/renderer/QrImageModal.tsx`
- Modify: `src/renderer.tsx` (import the font CSS once) — see Step 1
- Modify: `package.json` (add `@fontsource/roboto-condensed`)

**Interfaces:**
- Consumes: `type TagInputs`, `clampWidth` from `../main/qrTag/prefill`; `getTagMode`, `TAG_MODES` from `./qrTag/modes`; `window.figureshift.qrTag*`.
- Produces: `QrImageModal({ machineDir, onClose }: { machineDir: string | null; onClose: () => void; onSavedToMachine?: (file: string) => void })` — a modal reachable standalone (`machineDir === null`, file-picker photo source) or per-machine (`machineDir` set, dropdown from prefill).

- [ ] **Step 1: Add and load the font**

Run: `npm install @fontsource/roboto-condensed@^5`

In `src/renderer.tsx`, add near the top (with the other imports/side-effect CSS):

```ts
import '@fontsource/roboto-condensed/400.css';
import '@fontsource/roboto-condensed/700.css';
```

- [ ] **Step 2: Implement the modal**

Create `src/renderer/QrImageModal.tsx`:

```tsx
import { useEffect, useRef, useState, useCallback } from 'react';
import { clampWidth, DEFAULT_WIDTH, type TagInputs } from '../main/qrTag/prefill';
import { getTagMode, TAG_MODES } from './qrTag/modes';
import { FONT_FAMILY } from './qrTag/render';

const EMPTY: TagInputs = {
  rotationDeg: 0, colorMode: 'grayscale', widthPx: DEFAULT_WIDTH,
  label: '', name: '', details: '', modeId: TAG_MODES[0].id,
};

export function QrImageModal({
  machineDir,
  onClose,
  onSavedToMachine,
}: {
  machineDir: string | null;
  onClose: () => void;
  onSavedToMachine?: (file: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [inputs, setInputs] = useState<TagInputs>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const set = <K extends keyof TagInputs>(k: K, v: TagInputs[K]) => setInputs((s) => ({ ...s, [k]: v }));

  // Load prefill (machine or blank) once the font is ready so measurements are correct.
  useEffect(() => {
    let live = true;
    (async () => {
      await document.fonts.ready;
      const res = await window.figureshift.qrTagPrefill(machineDir);
      if (!live) return;
      if (res.ok && res.inputs) setInputs(res.inputs);
      else setErr(res.message ?? 'Could not prepare the tag.');
    })();
    return () => { live = false; };
  }, [machineDir]);

  // Re-render the live preview whenever inputs change.
  const redraw = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      await getTagMode(inputs.modeId).render(inputs, canvas);
      setErr('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, [inputs]);

  useEffect(() => { void redraw(); }, [redraw]);

  // Standalone photo: read the picked File into a data URL entirely in the renderer.
  function onPickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => set('photoDataUrl', String(reader.result));
    reader.readAsDataURL(file);
  }

  async function toBlob(): Promise<Uint8Array> {
    const canvas = canvasRef.current!;
    const blob: Blob = await new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not render the image.'))), 'image/png'),
    );
    return new Uint8Array(await blob.arrayBuffer());
  }

  async function onSave() {
    setBusy(true); setErr(''); setMsg('');
    try {
      await redraw(); // ensure the canvas reflects the latest inputs
      const bytes = await toBlob();
      if (machineDir) {
        const res = await window.figureshift.qrTagSaveToMachine({ dir: machineDir, bytes });
        if (!res.ok) { setErr(res.message ?? 'Save failed.'); setBusy(false); return; }
        onSavedToMachine?.(res.file!);
        setMsg(`Saved ${res.file} to the machine folder.`);
      } else {
        const res = await window.figureshift.qrTagSaveDialog(bytes);
        if (res.canceled) { setBusy(false); return; }
        if (!res.ok) { setErr(res.message ?? 'Save failed.'); setBusy(false); return; }
        setMsg(`Saved to ${res.path}.`);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 720 }}>
        <h3>Create QR Image</h3>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 260px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {!machineDir && (
              <label>Photo<input type="file" accept="image/*" onChange={onPickFile} /></label>
            )}
            <label>QR link
              <input value={inputs.url ?? ''} onChange={(e) => set('url', e.target.value)}
                placeholder="Upload to TWDB first to get a QR link" />
            </label>
            <label>Label<input value={inputs.label ?? ''} onChange={(e) => set('label', e.target.value)} placeholder="e.g. Weapon of Choice:" /></label>
            <label>Name<input value={inputs.name ?? ''} onChange={(e) => set('name', e.target.value)} /></label>
            <label>Details<input value={inputs.details ?? ''} onChange={(e) => set('details', e.target.value)} /></label>
            <label>Rotation
              <select value={inputs.rotationDeg} onChange={(e) => set('rotationDeg', Number(e.target.value) as TagInputs['rotationDeg'])}>
                <option value={0}>0°</option><option value={90}>90°</option>
                <option value={180}>180°</option><option value={270}>270°</option>
              </select>
            </label>
            <label>Color
              <select value={inputs.colorMode} onChange={(e) => set('colorMode', e.target.value as TagInputs['colorMode'])}>
                <option value="grayscale">Grayscale</option>
                <option value="color">Color</option>
              </select>
            </label>
            <label>Width (px)
              <input type="number" min={100} max={2000} value={inputs.widthPx}
                onChange={(e) => set('widthPx', clampWidth(Number(e.target.value)))} />
            </label>
            <label>Format
              <select value={inputs.modeId} onChange={(e) => set('modeId', e.target.value)}>
                {TAG_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
          </div>
          <div style={{ flex: '1 1 260px', overflow: 'auto', maxHeight: '60vh', background: '#fff', padding: 8 }}>
            <canvas ref={canvasRef} style={{ maxWidth: '100%', fontFamily: FONT_FAMILY }} />
          </div>
        </div>
        {err && <p className="status error">{err}</p>}
        {msg && <p className="status">{msg}</p>}
        <div className="push-bar">
          <button className="btn btn-primary" onClick={onSave} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Close</button>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Verify it type-checks and the suite still passes**

Run: `npm test`
Expected: PASS (no new unit tests — the modal is verified visually in Task 8).

- [ ] **Step 4: Commit**

```bash
git add src/renderer/QrImageModal.tsx src/renderer.tsx package.json package-lock.json
git commit -m "feat: Create QR Image modal with color + width controls"
```

---

### Task 7: Entry points — menu (standalone) + review-screen button (per-machine)

Open the modal from the File menu anywhere (standalone) and from a per-machine button on the review screen (pre-filled). After a machine save, reflect the new `skip` photo in the editor.

**Files:**
- Modify: `src/App.tsx` (menu-triggered standalone modal)
- Modify: `src/renderer/MachineEditor.tsx` (per-machine button + post-save doc update)

**Interfaces:**
- Consumes: `QrImageModal` from `./renderer/QrImageModal` (App) / `./QrImageModal` (MachineEditor); `window.figureshift.onCreateQrImage`.

- [ ] **Step 1: Wire the standalone modal in `App.tsx`**

Add the import and state, subscribe to the menu event, and render the modal.

Import:
```tsx
import { QrImageModal } from './renderer/QrImageModal';
```

Add state near the other `useState` calls:
```tsx
const [showQrImage, setShowQrImage] = useState(false);
```

In the existing `useEffect` subscription block, add a third subscription and include it in cleanup:
```tsx
    const unsubQr = window.figureshift.onCreateQrImage(() => setShowQrImage(true));
    return () => {
      unsubLib();
      unsubLogout();
      unsubQr();
    };
```

Render it alongside the help modal at the bottom:
```tsx
  return (
    <>
      {content}
      {showHelp && <Walkthrough onClose={closeHelp} />}
      {showQrImage && <QrImageModal machineDir={null} onClose={() => setShowQrImage(false)} />}
    </>
  );
```

- [ ] **Step 2: Add the per-machine button + post-save update in `MachineEditor.tsx`**

Add the import:
```tsx
import { QrImageModal } from './QrImageModal';
```

Add state (near the other `useState` calls):
```tsx
  const [showQrImage, setShowQrImage] = useState(false);
```

Add a "Create QR Image" button. Place it next to the existing push/rescan controls (match the surrounding `btn btn-secondary` style):
```tsx
        <button className="btn btn-secondary" onClick={() => setShowQrImage(true)}>
          Create QR Image
        </button>
```

Render the modal at the end of the component's returned JSX (beside the existing `PhotoEditorModal` render), reflecting the saved `skip` photo into the in-memory doc so it appears in the grid without a rescan:
```tsx
      {showQrImage && (
        <QrImageModal
          machineDir={machine.absPath}
          onClose={() => setShowQrImage(false)}
          onSavedToMachine={(file) => {
            setDoc((d) =>
              d.photos.some((p) => p.file === file)
                ? { ...d, photos: d.photos.map((p) => (p.file === file ? { ...p, role: 'skip' as const } : p)) }
                : { ...d, photos: [...d.photos, { file, role: 'skip' as const }] },
            );
            setRefreshKey((k) => k + 1);
          }}
        />
      )}
```

- [ ] **Step 3: Verify it type-checks and the suite still passes**

Run: `npm test`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/App.tsx src/renderer/MachineEditor.tsx
git commit -m "feat: open Create QR Image from the menu and per-machine"
```

---

### Task 8: Manual visual verification + changelog

Exercise the real app (the spec's required manual verification, since canvas/IPC aren't unit-testable) and record the user-facing changelog entry.

**Files:**
- Modify: `CHANGELOG.md`

- [ ] **Step 1: Run the app**

Run: `npm start`
(If packaging/Node-version issues arise, consult the memory note "Packaging gotchas" — dev `start` is unaffected, but build on Node 24.15.0.)

- [ ] **Step 2: Machine-triggered path**

- Open a library, select a **pushed** machine, click **Create QR Image**.
- Confirm: the photo dropdown/preview prefills the cover photo, the QR link is the machine's TWDB URL, details read `{year} {make} {model}`, color = Grayscale, width = 475.
- Confirm the preview is 475px wide and matches Ted's sample layout (photo → QR → text).
- **Scan the QR** with a phone — it must open the machine's TWDB page.
- Switch color to **Color**: the photo shows color, the QR still scans, text stays black.
- Change width to e.g. **700**: the tag re-renders wider; the QR still scans.
- Click **Save**; confirm `qr-image.png` appears in the machine folder, shows in the photo grid as a **skip** photo, and does **not** upload on the next push.

- [ ] **Step 3: Standalone path**

- With the modal closed, use **File ▸ Create QR Image…** (works even with no library open).
- Pick a photo file, type a URL + text, Save → the save dialog defaults to the **Desktop**; confirm the PNG is written.

- [ ] **Step 4: Error paths**

- No photo: generation still works (QR + text only).
- No URL: the QR block is omitted; photo + text render.

- [ ] **Step 5: Add the changelog entry**

In `CHANGELOG.md`, under `## [Unreleased]`, add:

```markdown
- **Create QR Image**: make a printable tag (photo + QR code + text) for any
  machine — or standalone from the File menu. Defaults to a 475px grayscale
  "machine tag", with the width adjustable and a grayscale/color choice for the
  photo. Machine tags are saved into the machine's folder and are never uploaded
  to the Typewriter Database.
```

- [ ] **Step 6: Commit**

```bash
git add CHANGELOG.md
git commit -m "docs: changelog entry for Create QR Image"
```

---

## Self-Review

**Spec coverage:**
- Menu item (standalone) + per-machine button → Tasks 5, 7. ✅
- One mode (Machine Tag) + `TagMode` seam → Task 4. ✅
- Format: adjustable width (default 475, clamp), grayscale/color (photo only), rotation, stacked photo/QR/text, two-pass height → Tasks 1, 2, 4. ✅
- Editable URL / blank-when-unpushed → Tasks 1 (url passthrough), 6 (placeholder hint). ✅
- Prefill (cover→typeSample→gallery; details; blank label/name; settings defaults) → Task 1. ✅
- Output: machine folder + `skip` entry (no dup), standalone Desktop save → Task 5. ✅
- Rendering: canvas + `qrcode` + bundled font → Tasks 3, 4, 6. ✅
- Settings `qrTag` defaults → Task 1. ✅
- Error handling (no photo, no URL, unreadable/save failure) → Tasks 4/6 (render tolerant), 5 (guarded IPC), 8 (verify). ✅
- New deps `qrcode`, bundled font → Tasks 3, 6. ✅
- Testing: pure unit tests + manual visual verification → Tasks 1–4, 8. ✅

**Placeholder scan:** No TBD/TODO; every code step shows complete code; manual-only tasks (5–8) say so explicitly rather than faking unit tests. ✅

**Type consistency:** `TagInputs`, `QrTagDefaults`, `Prefill`, `clampWidth`, `MACHINE_TAG_MODE_ID` defined in Task 1 and consumed unchanged in Tasks 4–7; `computeMachineTagLayout`/`Block` (Task 2) consumed in Task 4; `renderMachineTag`/`getTagMode`/`TAG_MODES` (Task 4) consumed in Task 6; IPC names match between `main.ts`, `preload.ts`, and `figureshift.d.ts` (Task 5). ✅
