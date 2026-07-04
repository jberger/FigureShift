import { clampWidth, type TagInputs } from '../../main/qrTag/prefill';
import { computeMachineTagLayout, type Block } from './layout';
import { renderQrToCanvas } from './qr';

export const FONT_FAMILY = "'Roboto Condensed'";

// Tunable typography/spacing (match Ted's sample during visual verification).
const MARGIN = 16;
const GAP = 12;
const QR_FRACTION = 0.9; // QR spans 90% of the content width
const LABEL_PX = 22;
const TITLE_PX = 34;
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
  if (inputs.title?.trim()) lines.push({ key: 'title', text: inputs.title.trim(), px: TITLE_PX, bold: true });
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
