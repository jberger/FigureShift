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
