import type { ScannedMachine } from './main/scan';
import type { MachineDoc } from './main/machineYaml';
import type { PushProgress } from './main/pushProgress';
import type { TagInputs } from './main/qrTag/prefill';

declare global {
  interface Window {
    figureshift: {
      login: (username: string, password: string, remember: boolean) => Promise<{ ok: boolean; message?: string }>;
      autoLogin: () => Promise<{ ok: boolean; username: string }>;
      logout: () => Promise<void>;
      readPhoto: (args: { dir: string; file: string }) => Promise<{ ok: boolean; bytes?: Uint8Array; message?: string }>;
      saveEdit: (args: {
        dir: string;
        file: string;
        mode: 'overwrite' | 'new';
        bytes: Uint8Array;
      }) => Promise<{ ok: boolean; file?: string; message?: string }>;
      resizeSmokeTest: () => Promise<{ ok: boolean; bytes: number; contentType: string; message?: string }>;
      pickRoot: () => Promise<string | null>;
      scan: (root: string) => Promise<ScannedMachine[]>;
      getLibraryRoot: () => Promise<string>;
      onChangeLibrary: (cb: () => void) => () => void;
      onMenuLogout: (cb: () => void) => () => void;
      brands: () => Promise<string[]>;
      models: (make: string) => Promise<string[]>;
      saveMachine: (absPath: string, doc: MachineDoc) => Promise<{ ok: boolean }>;
      rescan: (
        absPath: string,
      ) => Promise<{ ok: boolean; added: string[]; missing: string[]; message?: string }>;
      push: (
        absPath: string,
      ) => Promise<{
        ok: boolean;
        created?: boolean;
        photosUploaded?: number;
        updated?: number;
        deleted?: number;
        reordered?: boolean;
        url?: string;
        message?: string;
        notYours?: boolean; // the saved gallery is not the user's: offer "Reset TWDB link"
      }>;
      resetTwdb: (absPath: string) => Promise<{ ok: boolean; message?: string }>;
      openExternal: (url: string) => Promise<void>;
      onPushProgress: (cb: (p: PushProgress) => void) => () => void;
      qrTagPrefill: (
        absPath: string | null,
      ) => Promise<{
        ok: boolean;
        inputs?: TagInputs;
        photos?: { file: string; role: string }[];
        selectedFile?: string;
        message?: string;
      }>;
      qrTagSaveToMachine: (args: {
        dir: string;
        bytes: Uint8Array;
      }) => Promise<{ ok: boolean; file?: string; message?: string }>;
      qrTagSaveDialog: (
        bytes: Uint8Array,
      ) => Promise<{ ok: boolean; path?: string; canceled?: boolean; message?: string }>;
      onCreateQrImage: (cb: () => void) => () => void;
    };
  }
}

export {};
