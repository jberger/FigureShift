import type { MachineDoc, TwdbDoc, MachinePhoto } from '../machineYaml';
import type { QrTagSettings } from '../settings';

export const DEFAULT_WIDTH = 475;
export const WIDTH_MIN = 100;
export const WIDTH_MAX = 2000;
export const MACHINE_TAG_MODE_ID = 'machine-tag';

export interface TagInputs {
  photoDataUrl?: string;
  rotationDeg: 0 | 90 | 180 | 270;
  colorMode: 'grayscale' | 'color';
  widthPx: number;
  url?: string;
  label?: string;
  title?: string;
  details?: string;
  modeId: string;
}

export interface QrTagDefaults {
  rotationDeg: 0 | 90 | 180 | 270;
  colorMode: 'grayscale' | 'color';
  widthPx: number;
}

export interface Prefill {
  inputs: TagInputs;
  photoFile?: string;
}

export function clampWidth(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_WIDTH;
  return Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, Math.round(n)));
}

function normalizeRotation(deg: number | undefined): 0 | 90 | 180 | 270 {
  return deg === 90 || deg === 180 || deg === 270 ? deg : 0;
}

export function resolveQrTagDefaults(raw: QrTagSettings | undefined): QrTagDefaults {
  return {
    rotationDeg: normalizeRotation(raw?.defaultRotationDeg),
    colorMode: raw?.defaultColorMode === 'color' ? 'color' : 'grayscale',
    widthPx: clampWidth(raw?.defaultWidthPx ?? DEFAULT_WIDTH),
  };
}

export function formatDetails(year?: string, make?: string, model?: string): string {
  return [year, make, model].map((s) => s?.trim()).filter(Boolean).join(' ');
}

// cover → typeSample → first gallery → none (skip is never chosen)
export function pickPrefillPhoto(photos: MachinePhoto[]): string | undefined {
  const byRole = (role: MachinePhoto['role']) => photos.find((p) => p.role === role)?.file;
  return byRole('cover') ?? byRole('typeSample') ?? byRole('gallery');
}

export function buildPrefill(machine: MachineDoc, twdb: TwdbDoc, defaults: QrTagDefaults): Prefill {
  const inputs: TagInputs = {
    photoDataUrl: undefined,
    rotationDeg: defaults.rotationDeg,
    colorMode: defaults.colorMode,
    widthPx: defaults.widthPx,
    url: twdb.twdbUrl,
    label: '',
    title: '',
    details: formatDetails(machine.year, machine.make, machine.model),
    modeId: MACHINE_TAG_MODE_ID,
  };
  return { inputs, photoFile: pickPrefillPhoto(machine.photos) };
}

export function blankInputs(defaults: QrTagDefaults): TagInputs {
  return {
    photoDataUrl: undefined,
    rotationDeg: defaults.rotationDeg,
    colorMode: defaults.colorMode,
    widthPx: defaults.widthPx,
    url: undefined,
    label: '',
    title: '',
    details: '',
    modeId: MACHINE_TAG_MODE_ID,
  };
}
