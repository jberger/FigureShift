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
            <label>Title<input value={inputs.title ?? ''} onChange={(e) => set('title', e.target.value)} /></label>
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
                onChange={(e) => set('widthPx', Number(e.target.value))}
                onBlur={(e) => set('widthPx', clampWidth(Number(e.target.value)))} />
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
