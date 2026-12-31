import { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net, shell, type MenuItemConstructorOptions } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import started from 'electron-squirrel-startup';
import { TwdbClient } from '@joelberger/twdb-client';
import { attemptLogin, withSession } from './main/twdbAuth';
import { resizeSmokeTest } from './main/resizeSmokeTest';
import { getBrands, getCreateModels } from './main/brands';
import { scanLibrary } from './main/scan';
import { reconcileMachineDir } from './main/rescan';
import { readMachineYaml, writeMachineYaml, readTwdbYaml, resetTwdbYaml, type MachineDoc } from './main/machineYaml';
import { NotYourGalleryError, pushMachine } from './main/push';
import { editedFilename } from './main/editFiles';
import { getLibraryRoot, setLibraryRoot, getQrTagSettings } from './main/settings';
import { buildPrefill, blankInputs, resolveQrTagDefaults } from './main/qrTag/prefill';
import { writeFileSync, readdirSync, readFileSync } from 'node:fs';
import {
  loadCredentials,
  saveCredentials,
  clearCredentials,
  forgetPassword,
  rememberedUsername,
} from './main/credentials';

// `figimg://` serves thumbnails to the renderer; must be registered before app ready.
protocol.registerSchemesAsPrivileged([
  { scheme: 'figimg', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

// The authenticated client is kept after a successful login so scanning can
// fetch the brand list for path inference.
let client: TwdbClient | null = null;

// Root of the most recent scan; figimg only serves files inside it.
let scannedRoot: string | null = null;

// IPC handlers bridging the renderer to twdb-client (main/Node process).
ipcMain.handle(
  'twdb:login',
  async (
    _event,
    { username, password, remember }: { username: string; password: string; remember?: boolean },
  ) => {
    const c = new TwdbClient();
    const res = await attemptLogin(username, password, () => c);
    if (res.ok) {
      client = c;
      if (remember) saveCredentials(username, password);
      else clearCredentials();
    }
    return res;
  },
);

// Auto-login from stored credentials (password stays in main; never sent to the renderer).
ipcMain.handle('auth:autoLogin', async () => {
  const creds = loadCredentials();
  if (!creds) return { ok: false, username: rememberedUsername() ?? '' };
  const c = new TwdbClient();
  const res = await attemptLogin(creds.username, creds.password, () => c);
  if (res.ok) {
    client = c;
    return { ok: true, username: creds.username };
  }
  forgetPassword(); // stale password; keep the username for pre-fill
  return { ok: false, username: creds.username };
});

// Log in again from stored credentials after TWDB ends the session; null if there are none or the
// login fails. The password never leaves main.
async function relogin(): Promise<TwdbClient | null> {
  const creds = loadCredentials();
  if (!creds) return null;
  const c = new TwdbClient();
  return (await attemptLogin(creds.username, creds.password, () => c)).ok ? c : null;
}

ipcMain.handle('auth:logout', () => {
  client = null;
  clearCredentials();
});
ipcMain.handle('twdb:resizeSmokeTest', () => resizeSmokeTest());

ipcMain.handle('library:pickRoot', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('library:scan', async (_event, root: string) => {
  scannedRoot = path.resolve(root);
  let machines;
  if (!client) {
    machines = await scanLibrary(root, [], async () => []);
  } else {
    const c = client;
    const brands = await getBrands(c);
    const makeNames = brands.map((b) => b.name);
    const getModels = async (make: string): Promise<string[]> => {
      const brand = brands.find((b) => b.name === make);
      return brand ? getCreateModels(c, brand.id) : [];
    };
    machines = await scanLibrary(root, makeNames, getModels);
  }
  setLibraryRoot(root); // remember the folder only after a successful scan
  return machines;
});

ipcMain.handle('settings:getLibraryRoot', () => getLibraryRoot());

ipcMain.handle('twdb:brands', async () =>
  client ? [...new Set((await getBrands(client)).map((b) => b.name))] : [],
);

ipcMain.handle('twdb:models', async (_event, make: string) => {
  if (!client) return [];
  const brand = (await getBrands(client)).find((b) => b.name === make);
  return brand ? [...new Set(await getCreateModels(client, brand.id))] : [];
});

ipcMain.handle('machine:save', async (_event, absPath: string, doc: MachineDoc) => {
  writeMachineYaml(absPath, doc);
  return { ok: true };
});

ipcMain.handle('machine:rescan', (_event, absPath: string) => {
  const abs = path.resolve(absPath);
  const ok = scannedRoot && (abs === scannedRoot || abs.startsWith(scannedRoot + path.sep));
  if (!ok) return { ok: false as const, added: [], missing: [], message: 'Outside the library.' };
  try {
    const { added, missing } = reconcileMachineDir(abs);
    return { ok: true as const, added, missing };
  } catch (err) {
    return { ok: false as const, added: [], missing: [], message: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle('machine:push', async (event, absPath: string) => {
  if (!client) return { ok: false as const, message: 'Not logged in.' };
  try {
    const { result, client: current } = await withSession(client, relogin, (c) =>
      pushMachine(c, absPath, (p) => event.sender.send('push:progress', p)),
    );
    client = current;
    return { ok: true as const, ...result };
  } catch (err) {
    if (err instanceof NotYourGalleryError) return { ok: false as const, notYours: true, message: err.message };
    return { ok: false as const, message: err instanceof Error ? err.message : String(err) };
  }
});

// Forget a machine's TWDB link (the "Reset TWDB link" button), so the next push creates a new gallery.
ipcMain.handle('machine:resetTwdb', (_event, absPath: string) => {
  const abs = path.resolve(absPath);
  const ok = scannedRoot && (abs === scannedRoot || abs.startsWith(scannedRoot + path.sep));
  if (!ok) return { ok: false as const, message: 'Outside the library.' };
  resetTwdbYaml(abs);
  return { ok: true as const };
});

ipcMain.handle('app:openExternal', (_event, url: string) => shell.openExternal(url));

ipcMain.handle('photo:read', (_event, { dir, file }: { dir: string; file: string }) => {
  const absDir = path.resolve(dir);
  const ok = scannedRoot && (absDir === scannedRoot || absDir.startsWith(scannedRoot + path.sep));
  if (!ok) return { ok: false as const, message: 'Outside the library.' };
  try {
    return { ok: true as const, bytes: readFileSync(path.join(absDir, file)) };
  } catch (err) {
    return { ok: false as const, message: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle(
  'photo:saveEdit',
  async (
    _event,
    { dir, file, mode, bytes }: { dir: string; file: string; mode: 'overwrite' | 'new'; bytes: Uint8Array },
  ) => {
    const absDir = path.resolve(dir);
    const ok = scannedRoot && (absDir === scannedRoot || absDir.startsWith(scannedRoot + path.sep));
    if (!ok) return { ok: false as const, message: 'Refusing to write outside the library.' };
    try {
      const outName = mode === 'overwrite' ? file : editedFilename(file, readdirSync(absDir));
      writeFileSync(path.join(absDir, outName), Buffer.from(bytes));
      return { ok: true as const, file: outName };
    } catch (err) {
      return { ok: false as const, message: err instanceof Error ? err.message : String(err) };
    }
  },
);

// Guard: an absolute dir must sit inside the scanned library root.
function insideLibrary(absDir: string): boolean {
  return !!scannedRoot && (absDir === scannedRoot || absDir.startsWith(scannedRoot + path.sep));
}

const IMG_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
};

ipcMain.handle('qrTag:prefill', (_event, absPath: string | null) => {
  const defaults = resolveQrTagDefaults(getQrTagSettings());
  if (!absPath) return { ok: true as const, inputs: blankInputs(defaults), photos: [] as { file: string; role: string }[] };
  const absDir = path.resolve(absPath);
  if (!insideLibrary(absDir)) return { ok: false as const, message: 'Outside the library.' };
  try {
    const machine = readMachineYaml(absDir);
    const twdb = readTwdbYaml(absDir);
    const { inputs, photoFile } = buildPrefill(machine, twdb, defaults);
    if (photoFile) {
      const ext = path.extname(photoFile).toLowerCase();
      const bytes = readFileSync(path.join(absDir, photoFile));
      inputs.photoDataUrl = `data:${IMG_MIME[ext] ?? 'application/octet-stream'};base64,${bytes.toString('base64')}`;
    }
    return { ok: true as const, inputs, photos: machine.photos, selectedFile: photoFile };
  } catch (err) {
    return { ok: false as const, message: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle('qrTag:saveToMachine', (_event, { dir, bytes }: { dir: string; bytes: Uint8Array }) => {
  const absDir = path.resolve(dir);
  if (!insideLibrary(absDir)) return { ok: false as const, message: 'Refusing to write outside the library.' };
  const file = 'qr-image.png';
  try {
    writeFileSync(path.join(absDir, file), Buffer.from(bytes));
    const doc: MachineDoc = readMachineYaml(absDir);
    const existing = doc.photos.find((p) => p.file === file);
    if (!existing) {
      doc.photos = [...doc.photos, { file, role: 'skip' as const }];
      writeMachineYaml(absDir, doc);
    } else if (existing.role !== 'skip') {
      // Force the tag back to `skip` so it is never uploaded, even if a file that
      // happened to be named qr-image.png was previously scanned as a real photo.
      doc.photos = doc.photos.map((p) => (p.file === file ? { ...p, role: 'skip' as const } : p));
      writeMachineYaml(absDir, doc);
    }
    return { ok: true as const, file };
  } catch (err) {
    return { ok: false as const, message: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle('qrTag:saveDialog', async (_event, bytes: Uint8Array) => {
  const r = await dialog.showSaveDialog({
    defaultPath: path.join(app.getPath('desktop'), 'qr-image.png'),
    filters: [{ name: 'PNG image', extensions: ['png'] }],
  });
  if (r.canceled || !r.filePath) return { ok: false as const, canceled: true as const };
  try {
    writeFileSync(r.filePath, Buffer.from(bytes));
    return { ok: true as const, path: r.filePath };
  } catch (err) {
    return { ok: false as const, message: err instanceof Error ? err.message : String(err) };
  }
});

const createWindow = () => {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 1100,
    height: 820,
    minWidth: 820,
    minHeight: 680,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }

  // Open the DevTools in development only (the Forge template opened it unconditionally).
  if (!app.isPackaged) mainWindow.webContents.openDevTools();
};

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
// A clean, native menu. Drops the browser cruft (Reload / Force Reload / Toggle DevTools) that
// confused beta users, while keeping Edit (copy/paste/undo — needed for the form fields and for
// Cmd+C/V on macOS), Window, the macOS app menu, and Help. The full developer View menu appears
// only in development.
function buildAppMenu(): Menu {
  const isMac = process.platform === 'darwin';
  const send = (channel: string) => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    win?.webContents.send(channel);
  };
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Open Library Folder…', accelerator: 'CmdOrCtrl+O', click: () => send('menu:changeLibrary') },
        { label: 'Create QR Image…', click: () => send('menu:createQrImage') },
        { label: 'Log Out', click: () => send('menu:logout') },
        { type: 'separator' },
        { role: isMac ? 'close' : 'quit' },
      ],
    },
    { role: 'editMenu' },
    ...(!app.isPackaged ? [{ role: 'viewMenu' as const }] : []),
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Typewriter Database', click: () => shell.openExternal('https://typewriterdatabase.com') },
        {
          label: 'Report a Problem',
          click: () => shell.openExternal('https://github.com/jberger/FigureShift/issues'),
        },
      ],
    },
  ];
  return Menu.buildFromTemplate(template);
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(buildAppMenu());
  // Serve image thumbnails, confined to the scanned library root.
  protocol.handle('figimg', (request) => {
    const abs = path.resolve(decodeURIComponent(new URL(request.url).pathname.replace(/^\//, '')));
    const ok = scannedRoot && (abs === scannedRoot || abs.startsWith(scannedRoot + path.sep));
    if (!ok) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(abs).toString());
  });
  createWindow();
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.
