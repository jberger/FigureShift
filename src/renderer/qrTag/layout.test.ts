import { describe, it, expect } from 'vitest';
import { computeMachineTagLayout } from './layout';

describe('computeMachineTagLayout', () => {
  it('stacks left-aligned blocks with margin + gap', () => {
    const { placed, totalHeight } = computeMachineTagLayout(
      475,
      [
        { key: 'photo', width: 443, height: 100 },
        { key: 'details', width: 200, height: 40 },
      ],
      { margin: 16, gap: 12 },
    );
    expect(placed[0]).toEqual({ key: 'photo', x: 16, y: 16, width: 443, height: 100 });
    expect(placed[1]).toEqual({ key: 'details', x: 16, y: 128, width: 200, height: 40 });
    expect(totalHeight).toBe(184); // 128 + 40 + 16
  });

  it('centers keys listed in centeredKeys', () => {
    const { placed } = computeMachineTagLayout(
      475,
      [{ key: 'qr', width: 200, height: 200 }],
      { margin: 16, gap: 12, centeredKeys: ['qr'] },
    );
    expect(placed[0].x).toBe(138); // round((475 - 200) / 2)
    expect(placed[0].y).toBe(16);
  });

  it('scales with a larger canvas width (centered block re-centers)', () => {
    const { placed, totalHeight } = computeMachineTagLayout(
      800,
      [{ key: 'qr', width: 720, height: 720 }],
      { margin: 20, gap: 10, centeredKeys: ['qr'] },
    );
    expect(placed[0].x).toBe(40); // round((800 - 720) / 2)
    expect(totalHeight).toBe(760); // 20 + 720 + 20
  });

  it('returns margin*2 height for no blocks', () => {
    expect(computeMachineTagLayout(475, [], { margin: 16, gap: 12 }).totalHeight).toBe(32);
  });
});
