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
