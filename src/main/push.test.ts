import { describe, it, expect, vi } from 'vitest';
import { AuthError } from '@joelberger/twdb-client';
import { safeAddPhoto } from './push';

const clientThrowing = (err: Error) => ({ addPhoto: async () => { throw err; } }) as never;

describe('safeAddPhoto', () => {
  it('skips a photo TWDB refused, returning null', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await safeAddPhoto(clientThrowing(new Error('rejected')), '1', '/x.jpg', '')).toBeNull();
  });

  it('rethrows an expired session, so the push stops instead of skipping every photo', async () => {
    await expect(
      safeAddPhoto(clientThrowing(new AuthError('TWDB session expired: log in again')), '1', '/x.jpg', ''),
    ).rejects.toThrow(AuthError);
  });
});
