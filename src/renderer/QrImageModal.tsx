import { useEffect, useRef, useState, useCallback } from 'react';
import { clampWidth, DEFAULT_WIDTH, type TagInputs } from '../main/qrTag/prefill';
import { getTagMode, TAG_MODES } from './qrTag/modes';
import { FONT_FAMILY } from './qrTag/render';

const EMPTY: TagInputs = {
  rotationDeg: 0, colorMode: 'grayscale', widthPx: DEFAULT_WIDTH,
  label: '', title: '', details: '', modeId: TAG_MODES[0].id,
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
  const [photos, setPhotos] = useState<{ file: string; role: string }[]>([]);
  const [selectedFile, setSelectedFile] = useState('');

  const set = <K extends keyof TagInputs>(k: K, v: TagInputs[K]) => setInputs((s) => ({ ...s, [k]: v }));

  // Load prefill (machine or blank) once the font is ready so measurements are correct.
  useEffect(() => {
    let live = true;
    (async () => {
      await document.fonts.ready;
      const res = await window.figureshift.qrTagPrefill(machineDir);
      if (!live) return;
      if (res.ok && res.inputs) {
        setInputs(res.inputs);
        setPhotos(res.photos ?? []);
        setSelectedFile(res.selectedFile ?? '');
      } else setErr(res.message ?? 'Could not prepare the tag.');
    })();
    return () => { live = false; };
  }, [machineDir]);

  // Re-render the live preview whenever inputs change. Returns whether the draw
  // succeeded so the save path can refuse to write a stale/blank canvas.
  const redraw = useCallback(async (): Promise<boolean> => {
    const canvas = canvasRef.current;
    if (!canvas) return false;
    try {
      await getTagMode(inputs.modeId).render(inputs, canvas);
      setErr('');
      return true;
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      return false;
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

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(94vw, 900px)', maxWidth: 'none', maxHeight: 'calc(100vh - 48px)', overflow: 'auto' }}
      >
        <h3>Create QR Image</h3>

        <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          {/* Controls column — scrolls with the modal; actions live at its foot. */}
          <div style={{ flex: '1 1 280px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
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
            <label>QR link
              <input value={inputs.url ?? ''} onChange={(e) => set('url', e.target.value)}
                placeholder="Upload to TWDB first to get a QR link" />
            </label>
            <label>Label<input value={inputs.label ?? ''} onChange={(e) => set('label', e.target.value)} placeholder="e.g. Weapon of Choice:" /></label>
            <label>Title<input value={inputs.title ?? ''} onChange={(e) => set('title', e.target.value)} /></label>
            <div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 4 }}>
                <label htmlFor="mt-details" style={{ margin: 0 }}>Details</label>
                <span
                  role="button"
                  tabIndex={0}
                  className="swap-link"
                  title="Swap Title and Details"
                  onClick={swapTitleDetails}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); swapTitleDetails(); }
                  }}
                >
                  ⇅ swap with title
                </span>
              </div>
              <input id="mt-details" value={inputs.details ?? ''} onChange={(e) => set('details', e.target.value)} />
            </div>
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
              <input type="number" min={100} max={2000} value={inputs.widthPx} style={{ width: '100%' }}
                onChange={(e) => set('widthPx', Number(e.target.value))}
                onBlur={(e) => set('widthPx', clampWidth(Number(e.target.value)))} />
            </label>
            <label>Format
              <select value={inputs.modeId} onChange={(e) => set('modeId', e.target.value)}>
                {TAG_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
            {err && <p className="status error">{err}</p>}
            {msg && <p className="status">{msg}</p>}
            <div className="push-bar" style={{ marginTop: 4 }}>
              <button className="btn btn-primary" onClick={onSaveToMachine} disabled={busy || !machineDir}>
                {busy ? 'Saving…' : 'Save to Machine'}
              </button>
              <button className="btn btn-primary" onClick={onSaveToLocation} disabled={busy}>
                Save to Location…
              </button>
              <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Close</button>
            </div>
          </div>

          {/* Preview column — sticky, so it stays in view while you edit; gets the larger
              share of the width for wide/landscape formats. */}
          <div
            style={{
              flex: '1.4 1 320px',
              minWidth: 0,
              position: 'sticky',
              top: 0,
              alignSelf: 'flex-start',
              background: '#fff',
              padding: 12,
              borderRadius: 8,
              display: 'flex',
              justifyContent: 'center',
            }}
          >
            <canvas ref={canvasRef} style={{ maxWidth: '100%', height: 'auto', fontFamily: FONT_FAMILY }} />
          </div>
        </div>
      </div>
    </div>
  );
}
