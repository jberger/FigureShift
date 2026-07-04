export interface Block {
  key: string;
  width: number;
  height: number;
}

export interface PlacedBlock extends Block {
  x: number;
  y: number;
}

export interface LayoutOpts {
  margin: number;
  gap: number;
  centeredKeys?: string[];
}

export interface Layout {
  placed: PlacedBlock[];
  totalHeight: number;
}

export function computeMachineTagLayout(canvasWidth: number, blocks: Block[], opts: LayoutOpts): Layout {
  const centered = new Set(opts.centeredKeys ?? []);
  const placed: PlacedBlock[] = [];
  let y = opts.margin;
  blocks.forEach((b, i) => {
    if (i > 0) y += opts.gap;
    const x = centered.has(b.key) ? Math.round((canvasWidth - b.width) / 2) : opts.margin;
    placed.push({ ...b, x, y });
    y += b.height;
  });
  const totalHeight = placed.length ? y + opts.margin : opts.margin * 2;
  return { placed, totalHeight };
}
