// See the Electron documentation for details on how to use preload scripts:
// https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('figureshift', {
  login: (username: string, password: string, remember: boolean) =>
    ipcRenderer.invoke('twdb:login', { username, password, remember }),
  autoLogin: () => ipcRenderer.invoke('auth:autoLogin'),
  logout: () => ipcRenderer.invoke('auth:logout'),
  readPhoto: (args: { dir: string; file: string }) => ipcRenderer.invoke('photo:read', args),
  saveEdit: (args: { dir: string; file: string; mode: 'overwrite' | 'new'; bytes: Uint8Array }) =>
    ipcRenderer.invoke('photo:saveEdit', args),
  resizeSmokeTest: () => ipcRenderer.invoke('twdb:resizeSmokeTest'),
  pickRoot: () => ipcRenderer.invoke('library:pickRoot'),
  scan: (root: string) => ipcRenderer.invoke('library:scan', root),
  getLibraryRoot: () => ipcRenderer.invoke('settings:getLibraryRoot'),
  onChangeLibrary: (cb: () => void) => {
    const h = () => cb();
    ipcRenderer.on('menu:changeLibrary', h);
    return () => ipcRenderer.removeListener('menu:changeLibrary', h);
  },
  onMenuLogout: (cb: () => void) => {
    const h = () => cb();
    ipcRenderer.on('menu:logout', h);
    return () => ipcRenderer.removeListener('menu:logout', h);
  },
  brands: () => ipcRenderer.invoke('twdb:brands'),
  models: (make: string) => ipcRenderer.invoke('twdb:models', make),
  saveMachine: (absPath: string, doc: unknown) => ipcRenderer.invoke('machine:save', absPath, doc),
  rescan: (absPath: string) => ipcRenderer.invoke('machine:rescan', absPath),
  push: (absPath: string) => ipcRenderer.invoke('machine:push', absPath),
  resetTwdb: (absPath: string) => ipcRenderer.invoke('machine:resetTwdb', absPath),
  onPushProgress: (cb: (p: { phase: string; current?: number; total?: number }) => void) => {
    const h = (_e: unknown, p: { phase: string; current?: number; total?: number }) => cb(p);
    ipcRenderer.on('push:progress', h);
    return () => ipcRenderer.removeListener('push:progress', h);
  },
  openExternal: (url: string) => ipcRenderer.invoke('app:openExternal', url),
  qrTagPrefill: (absPath: string | null) => ipcRenderer.invoke('qrTag:prefill', absPath),
  qrTagSaveToMachine: (args: { dir: string; bytes: Uint8Array }) =>
    ipcRenderer.invoke('qrTag:saveToMachine', args),
  qrTagSaveDialog: (bytes: Uint8Array) => ipcRenderer.invoke('qrTag:saveDialog', bytes),
  onCreateQrImage: (cb: () => void) => {
    const h = () => cb();
    ipcRenderer.on('menu:createQrImage', h);
    return () => ipcRenderer.removeListener('menu:createQrImage', h);
  },
});
