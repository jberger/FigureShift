import type { TagInputs } from '../../main/qrTag/prefill';
import { MACHINE_TAG_MODE_ID } from '../../main/qrTag/prefill';
import { renderMachineTag } from './render';

export interface TagMode {
  id: string;
  label: string;
  render(inputs: TagInputs, canvas: HTMLCanvasElement): Promise<void>;
}

const machineTagMode: TagMode = {
  id: MACHINE_TAG_MODE_ID,
  label: 'Machine tag',
  render: renderMachineTag,
};

// Future formats (e.g. full-color with a corner QR) register here.
export const TAG_MODES: TagMode[] = [machineTagMode];

export function getTagMode(id: string): TagMode {
  return TAG_MODES.find((m) => m.id === id) ?? TAG_MODES[0];
}
