# Machine Tag Modal Refinements — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Refine the `QrImageModal` on the in-progress `feature/machine-tag-qr-image` branch: rename the "Name" field to "Title" with a Title/Details swap, let a managed machine pick any of its photos as the source, and split saving into "Save to Machine" and "Save to Location…" buttons.

**Architecture:** A cross-cutting field rename (`TagInputs.name` → `title`) done atomically to keep the typecheck green; an additive change to the `qrTag:prefill` IPC return (photo list + selected filename); and a renderer-only modal rewrite that consumes them. No change to the `skip` upload semantics, the layout/render/QR/color/width logic, or the main-process save handlers (both already exist).

**Tech Stack:** Electron + React 19 + TypeScript, Vitest (node env). Spec: `docs/superpowers/specs/2026-07-03-figureshift-qr-image-utility-design.md` (revised 2026-07-04).

## Global Constraints

- **Skip semantics unchanged:** "Save to Machine" still writes `qr-image.png` as `{ role: 'skip' }` and it is **never uploaded** to TWDB. The button is labeled "Save to Machine" (not "Gallery") for exactly this reason.
- **Two save buttons:** "Save to Machine" (disabled when standalone / `machineDir === null`) and "Save to Location…" (always enabled; save dialog, Desktop default). Both must refuse to write when the pre-save render fails (reuse the existing render-guard).
- **Photo dropdown (managed machine):** lists **all** of the machine's photos (`file (role)`, including any prior `qr-image.png`), defaults to the prefilled cover, and loads a newly-selected photo's bytes via the **existing** `readPhoto({dir,file})` IPC — no new IPC. Standalone keeps the file picker.
- **Field rename:** `TagInputs.name` → `TagInputs.title` everywhere; UI label reads "Title". A "⇅ Swap Title / Details" button swaps the two fields' current values.
- **Tests:** Vitest, `*.test.ts` beside source (node env). `npx vitest run <path>` for one file; `npm test` for all. `npx tsc --noEmit` is clean on this branch and must stay clean.
- Repo has PRE-EXISTING lint errors unrelated to this work; ignore lint.

---

### Task A: Rename `TagInputs.name` → `title` (data model, renderer, modal)

Done atomically across all four files so the typecheck never breaks mid-task.

**Files:**
- Modify: `src/main/qrTag/prefill.ts`
- Modify: `src/main/qrTag/prefill.test.ts`
- Modify: `src/renderer/qrTag/render.ts`
- Modify: `src/renderer/QrImageModal.tsx`

- [ ] **Step 1: Update the failing test first**

In `src/main/qrTag/prefill.test.ts`, change the two `name` assertions to `title`:

- The `buildPrefill` case: `expect(inputs.name).toBe('');` → `expect(inputs.title).toBe('');`
- The `blankInputs` equality object: `label: '', name: '', details: '', url: undefined, photoDataUrl: undefined,` → `label: '', title: '', details: '', url: undefined, photoDataUrl: undefined,`

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/qrTag/prefill.test.ts`
Expected: FAIL — `inputs.title` is `undefined` and the `blankInputs` object still has `name`.

- [ ] **Step 3: Rename in `prefill.ts`**

Three edits in `src/main/qrTag/prefill.ts`:
- Interface field: `  name?: string;` → `  title?: string;`
- In `buildPrefill`'s returned `inputs`: `    name: '',` → `    title: '',`
- In `blankInputs`'s returned object: `    name: '',` → `    title: '',`

- [ ] **Step 4: Rename in `render.ts`**

In `src/renderer/qrTag/render.ts`:
- Constant: `const NAME_PX = 34;` → `const TITLE_PX = 34;`
- The title line in `textLines`:
  `  if (inputs.name?.trim()) lines.push({ key: 'name', text: inputs.name.trim(), px: NAME_PX, bold: true });`
  →
  `  if (inputs.title?.trim()) lines.push({ key: 'title', text: inputs.title.trim(), px: TITLE_PX, bold: true });`

- [ ] **Step 5: Rename in `QrImageModal.tsx`**

In `src/renderer/QrImageModal.tsx`:
- In the `EMPTY` constant: `  label: '', name: '', details: '', modeId: TAG_MODES[0].id,` → `  label: '', title: '', details: '', modeId: TAG_MODES[0].id,`
- The field: `            <label>Name<input value={inputs.name ?? ''} onChange={(e) => set('name', e.target.value)} /></label>` → `            <label>Title<input value={inputs.title ?? ''} onChange={(e) => set('title', e.target.value)} /></label>`

- [ ] **Step 6: Verify test + typecheck**

Run: `npx vitest run src/main/qrTag/prefill.test.ts` → PASS.
Run: `npx tsc --noEmit` → clean (no output).

- [ ] **Step 7: Commit**

```bash
git add src/main/qrTag/prefill.ts src/main/qrTag/prefill.test.ts src/renderer/qrTag/render.ts src/renderer/QrImageModal.tsx
git commit -m "refactor: rename Machine Tag 'name' field to 'title'"
```

---

### Task B: Return the machine's photo list from `qrTag:prefill`

Additive change so the modal (Task C) can populate the photo dropdown. Integration wiring — no unit test; gates are a clean typecheck and the existing suite.

**Files:**
- Modify: `src/main.ts` (the `qrTag:prefill` handler)
- Modify: `src/figureshift.d.ts` (the `qrTagPrefill` return type)

**Interfaces:**
- Produces: `qrTag:prefill` now resolves to `{ ok: true; inputs: TagInputs; photos: { file: string; role: string }[]; selectedFile?: string }` on success (unchanged error shape). `photos` is the machine's full photo list; `selectedFile` is the prefilled photo's filename (the cover, per `buildPrefill`). For the standalone case (`absPath` null), `photos` is `[]` and `selectedFile` is undefined.

- [ ] **Step 1: Update the handler in `main.ts`**

In `src/main.ts`, in the `qrTag:prefill` handler:

- The standalone (null) branch — add empty photos:
  `  if (!absPath) return { ok: true as const, inputs: blankInputs(defaults) };`
  →
  `  if (!absPath) return { ok: true as const, inputs: blankInputs(defaults), photos: [] as { file: string; role: string }[] };`

- The success return — add the photo list + selected file:
  `    return { ok: true as const, inputs };`
  →
  `    return { ok: true as const, inputs, photos: machine.photos, selectedFile: photoFile };`

(`machine` and `photoFile` are already in scope in that `try` block.)

- [ ] **Step 2: Update the return type in `figureshift.d.ts`**

In `src/figureshift.d.ts`, change the `qrTagPrefill` signature:

```ts
      qrTagPrefill: (
        absPath: string | null,
      ) => Promise<{
        ok: boolean;
        inputs?: TagInputs;
        photos?: { file: string; role: string }[];
        selectedFile?: string;
        message?: string;
      }>;
```

- [ ] **Step 3: Verify typecheck + suite**

Run: `npx tsc --noEmit` → clean.
Run: `npm test` → existing suite still passes (62/62).

- [ ] **Step 4: Commit**

```bash
git add src/main.ts src/figureshift.d.ts
git commit -m "feat: qrTag:prefill returns the machine's photo list + selection"
```

---

### Task C: Modal — photo dropdown, swap button, two save buttons

Renderer-only. Consumes Task B's return fields and the existing `readPhoto`/`qrTagSaveToMachine`/`qrTagSaveDialog` bridge methods. No unit test (React UI + canvas); gates are a clean typecheck and the existing suite, then Task D's manual pass.

**Files:**
- Modify: `src/renderer/QrImageModal.tsx`

**Interfaces:**
- Consumes: `window.figureshift.qrTagPrefill` (now returns `photos` + `selectedFile`), `window.figureshift.readPhoto({dir,file})` (returns `{ ok, bytes?, message? }`), `qrTagSaveToMachine`, `qrTagSaveDialog`.

- [ ] **Step 1: Add photo-list state**

In `src/renderer/QrImageModal.tsx`, after the existing `const [msg, setMsg] = useState('');` line, add:

```tsx
  const [photos, setPhotos] = useState<{ file: string; role: string }[]>([]);
  const [selectedFile, setSelectedFile] = useState('');
```

- [ ] **Step 2: Store the photo list on prefill**

In the prefill `useEffect`, replace the success branch:

```tsx
      if (res.ok && res.inputs) setInputs(res.inputs);
      else setErr(res.message ?? 'Could not prepare the tag.');
```

with:

```tsx
      if (res.ok && res.inputs) {
        setInputs(res.inputs);
        setPhotos(res.photos ?? []);
        setSelectedFile(res.selectedFile ?? '');
      } else setErr(res.message ?? 'Could not prepare the tag.');
```

- [ ] **Step 3: Add the machine photo loader + swap helper**

After the existing `onPickFile` function, add:

```tsx
  // Managed-machine photo change: load the chosen file's bytes (guarded IPC) into a data URL.
  async function onPickFromMachine(file: string) {
    if (!machineDir || !file) return;
    setSelectedFile(file);
    try {
      const res = await window.figureshift.readPhoto({ dir: machineDir, file });
      if (!res.ok || !res.bytes) { setErr(res.message ?? 'Could not load the image.'); return; }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read the image.'));
        reader.readAsDataURL(new Blob([res.bytes as BlobPart]));
      });
      set('photoDataUrl', dataUrl);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  function swapTitleDetails() {
    setInputs((s) => ({ ...s, title: s.details ?? '', details: s.title ?? '' }));
  }
```

- [ ] **Step 4: Replace `onSave` with a shared helper + two handlers**

Replace the entire `onSave` function:

```tsx
  async function onSave() {
    setBusy(true); setErr(''); setMsg('');
    try {
      // Refuse to save if the canvas couldn't be composed (unreadable image / QR
      // failure) — otherwise we'd write a blank or stale PNG alongside the error.
      if (!(await redraw())) { setBusy(false); return; }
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
```

with:

```tsx
  // Compose the canvas and return its PNG bytes, or null if the render failed
  // (so a save never writes a blank/stale image).
  async function renderedBytes(): Promise<Uint8Array | null> {
    if (!(await redraw())) return null;
    return toBlob();
  }

  async function onSaveToMachine() {
    if (!machineDir) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      const bytes = await renderedBytes();
      if (!bytes) { setBusy(false); return; }
      const res = await window.figureshift.qrTagSaveToMachine({ dir: machineDir, bytes });
      if (!res.ok) { setErr(res.message ?? 'Save failed.'); setBusy(false); return; }
      onSavedToMachine?.(res.file!);
      setMsg(`Saved ${res.file} to the machine folder.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  }

  async function onSaveToLocation() {
    setBusy(true); setErr(''); setMsg('');
    try {
      const bytes = await renderedBytes();
      if (!bytes) { setBusy(false); return; }
      const res = await window.figureshift.qrTagSaveDialog(bytes);
      if (res.canceled) { setBusy(false); return; }
      if (!res.ok) { setErr(res.message ?? 'Save failed.'); setBusy(false); return; }
      setMsg(`Saved to ${res.path}.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  }
```

- [ ] **Step 5: Photo source — dropdown for machine, picker for standalone**

Replace the standalone-only photo control:

```tsx
            {!machineDir && (
              <label>Photo<input type="file" accept="image/*" onChange={onPickFile} /></label>
            )}
```

with:

```tsx
            {machineDir ? (
              <label>Photo
                <select value={selectedFile} onChange={(e) => onPickFromMachine(e.target.value)}>
                  {photos.map((p) => (
                    <option key={p.file} value={p.file}>{p.file} ({p.role})</option>
                  ))}
                </select>
              </label>
            ) : (
              <label>Photo<input type="file" accept="image/*" onChange={onPickFile} /></label>
            )}
```

- [ ] **Step 6: Add the swap button between Title and Details**

The Title and Details fields are adjacent (after Task A the Title field reads `<label>Title<input value={inputs.title ?? ''} ... /></label>`). Insert a swap button between them:

```tsx
            <label>Title<input value={inputs.title ?? ''} onChange={(e) => set('title', e.target.value)} /></label>
            <button type="button" className="btn btn-secondary btn-sm" onClick={swapTitleDetails}>
              ⇅ Swap Title / Details
            </button>
            <label>Details<input value={inputs.details ?? ''} onChange={(e) => set('details', e.target.value)} /></label>
```

- [ ] **Step 7: Replace the single Save button with two**

Replace the push-bar's Save button:

```tsx
          <button className="btn btn-primary" onClick={onSave} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Close</button>
```

with:

```tsx
          <button className="btn btn-primary" onClick={onSaveToMachine} disabled={busy || !machineDir}>
            {busy ? 'Saving…' : 'Save to Machine'}
          </button>
          <button className="btn btn-primary" onClick={onSaveToLocation} disabled={busy}>
            Save to Location…
          </button>
          <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Close</button>
```

- [ ] **Step 8: Verify typecheck + suite**

Run: `npx tsc --noEmit` → clean.
Run: `npm test` → 62/62.

- [ ] **Step 9: Commit**

```bash
git add src/renderer/QrImageModal.tsx
git commit -m "feat: photo dropdown, Title/Details swap, and two save buttons"
```

---

### Task D: Manual verification (human step)

Run `npm start` and confirm the refinements against the real app:

- [ ] **Title/swap:** the field is labeled "Title"; typing a title then clicking **⇅ Swap Title / Details** exchanges the Title and Details values (and the preview updates).
- [ ] **Photo dropdown (machine):** open from a machine with several photos — the dropdown lists all of them (`file (role)`), defaults to the cover, and picking a different one changes the preview image.
- [ ] **Save to Machine:** enabled for a machine, writes `qr-image.png` as a `skip` photo (unchanged); saving again makes no duplicate; it does not upload on the next push.
- [ ] **Save to Location…:** works for both a machine and standalone; dialog defaults to the Desktop.
- [ ] **Standalone:** File ▸ Create QR Image… with no library open — "Save to Machine" is **grayed out**, "Save to Location…" works, and the photo control is the file picker.

---

## Self-Review

**Spec coverage:** Title rename → Task A ✅. Title/Details swap → Task C (steps 3, 6) ✅. All-photos dropdown defaulting to cover, load via `readPhoto` → Tasks B + C ✅. Two save buttons, Save-to-Machine disabled standalone, skip semantics unchanged → Task C (steps 4, 7) + Global Constraints ✅. Free-typing width already shipped (out of scope here).

**Placeholder scan:** No TBD/TODO; every code step shows complete before/after text.

**Type consistency:** `TagInputs.title` defined in Task A and consumed in render.ts + modal; `qrTag:prefill` return (`photos`/`selectedFile`) defined in Task B and consumed in Task C; `renderedBytes()` introduced and used within Task C; `readPhoto`/`qrTagSaveToMachine`/`qrTagSaveDialog` are pre-existing bridge methods with matching signatures.
