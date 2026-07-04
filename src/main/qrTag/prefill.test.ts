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
    expect(inputs.title).toBe('');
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
      label: '', title: '', details: '', url: undefined, photoDataUrl: undefined,
    });
  });
});
