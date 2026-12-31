import { describe, it, expect, vi } from 'vitest';
import { AuthError } from '@joelberger/twdb-client';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NotYourGalleryError, pushMachine, safeAddPhoto } from './push';
import { writeMachineYaml, writeTwdbYaml } from './machineYaml';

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

describe('pushMachine update', () => {
  function machineDir(): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'fs-push-'));
    writeFileSync(path.join(dir, 'front.jpg'), 'jpeg');
    writeMachineYaml(dir, {
      make: 'Remington', model: 'Portable 2', year: '1928', serialNo: 'NM89031', description: 'A machine',
      photos: [{ file: 'front.jpg', role: 'cover' }],
    });
    writeTwdbYaml(dir, { twdbUrl: 'x.29694.typewriter', galleryId: '29694', photos: {} });
    return dir;
  }

  it('refuses to update a gallery that is not the user\'s, and sends nothing', async () => {
    const calls: string[] = [];
    const client = {
      isMyMachine: async (id: string) => { calls.push(`isMyMachine ${id}`); return false; },
      updateMachine: async () => { calls.push('updateMachine'); return { id: '29694', url: '' }; },
    } as never;
    await expect(pushMachine(client, machineDir())).rejects.toThrow(NotYourGalleryError);
    expect(calls).toEqual(['isMyMachine 29694']);
  });
});
