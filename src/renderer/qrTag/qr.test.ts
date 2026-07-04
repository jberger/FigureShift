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
