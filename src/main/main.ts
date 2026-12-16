import { app, BrowserWindow, ipcMain, safeStorage, shell, nativeTheme } from 'electron';
import path from 'node:path';
import { bookURL, createBookVerifier } from './books';
import type { DocSnapshot, Echo, ProviderId, Settings } from '../shared/types';
import { PROFILES } from '../shared/scheduler';
import { Store, titleOf } from './store';
import { canPersist, SecretStore } from './secrets';
import { Companion } from './companion';
import { MockProvider } from './providers/mock';
import { OpenAIKeyProvider } from './providers/openaiKey';
import { AnthropicProvider } from './providers/anthropic';
import { CompatProvider } from './providers/compat';
import { KeyedProvider } from './providers/keyed';
import { KEY_PROVIDERS } from '../shared/providers';
import { ChatGPTProvider } from './providers/chatgpt';
import type { Provider } from './providers/types';

const FAST = process.env.ECHO_TEST_FAST === '1';
if (FAST) {
  // Test-only: compress time so a smoke test can see an echo within seconds.
  for (const p of Object.values(PROFILES)) {
    p.minIntervalMs = 1500;
    p.minFreshChars = 20;
    p.pressureCeiling = 99;
  }
}
if (process.env.ECHO_DATA_DIR) app.setPath('userData', process.env.ECHO_DATA_DIR);

let win: BrowserWindow | null = null;
const ZOOM_STEP = 0.5; // Chromium zoom levels: each step is about 10%
const ZOOM_MIN = -3;
const ZOOM_MAX = 4;

// Never recover a pending page while another Echo process is still writing it.
if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(() => {
  app.on('second-instance', () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  const base = app.getPath('userData');
  const store = new Store(base);
  // pages left empty (e.g. the app was closed right after Ctrl+N) are not kept
  for (const d of store.listDocs()) store.discardIfEmpty(d.id);
  const secrets = new SecretStore(path.join(base, 'credentials'), {
    available: () => canPersist(safeStorage),
    encrypt: (s) => safeStorage.encryptString(s),
    decrypt: (b) => safeStorage.decryptString(b),
  });
  let settings: Settings = store.getSettings();
  const providers: Partial<Record<ProviderId, Provider>> & { mock: Provider } = {
    mock: FAST ? new MockProvider(0, [200, 400]) : new MockProvider(),
    chatgpt: new ChatGPTProvider(secrets, (u) => shell.openExternal(u), () => settings.chatgptConsentAt > 0),
    'openai-key': new OpenAIKeyProvider(secrets),
    'anthropic-key': new AnthropicProvider(secrets),
  };
  for (const k of KEY_PROVIDERS) {
    if (k.kind === 'compat') providers[k.id] = new CompatProvider(k.id, secrets, () => settings.endpoints?.[k.id]);
  }
  nativeTheme.themeSource = settings.theme;

  const send = (ch: string, payload: unknown) => {
    if (win && !win.isDestroyed()) win.webContents.send(ch, payload);
  };

  const books = createBookVerifier(base);
  app.once('before-quit', books.stop);
  const companion = new Companion({
    verify: books.verify,
    onRecord: record => store.record(record),
    focused: () => win?.isFocused() ?? false,
    provider: () => providers[settings.provider] ?? providers.mock,
    settings: () => settings,
    recentEchoes: (docId) => store.readEchoes(docId),
    onEcho: (e: Echo) => {
      store.appendEcho(e);
      send('echo', e);
    },
    onThinking: (thinking) => send('state', { thinking }),
  });
  companion.start();

  const openDoc = (id: string) => {
    const text = store.readDoc(id);
    return { meta: { id, title: titleOf(text), updatedAt: Date.now() }, text, echoes: store.readEchoes(id) };
  };

  ipcMain.handle('listDocs', () => store.listDocs());
  ipcMain.handle('listGroups', () => store.listGroups());
  ipcMain.handle('createGroup', (_e, name: string) => store.createGroup(name));
  ipcMain.handle('renameGroup', (_e, id: string, name: string) => store.renameGroup(id, name));
  ipcMain.handle('deleteGroup', (_e, id: string) => store.deleteGroup(id));
  ipcMain.handle('setDocGroup', (_e, docId: string, groupId: string | null) => store.setDocGroup(docId, groupId));
  ipcMain.handle('openDoc', (_e, id: string) => openDoc(id));
  ipcMain.handle('leaveDoc', (_e, id: string) => {
    companion.leave(id);
    store.discardIfEmpty(id);
  });
  ipcMain.handle('trashDoc', (_e, id: string) => store.trashDoc(id));
  ipcMain.handle('restoreDoc', (_e, id: string) => store.restoreDoc(id));
  ipcMain.handle('newDoc', () => openDoc(store.newDoc().id));
  ipcMain.handle('saveDoc', (_e, id: string, text: string) => store.saveDoc(id, text));
  // Unload cannot wait for a promise. A failed last write must veto closing.
  ipcMain.on('saveBeforeClose', (event, id: string, text: string) => {
    try { store.saveDoc(id, text); event.returnValue = true; }
    catch { event.returnValue = false; }
  });
  ipcMain.on('snapshot', (_e, s: DocSnapshot) => companion.snapshot(s));
  ipcMain.handle('keepEcho', (_e, docId: string, echoId: string, kept: boolean, dismiss = false) => {
    store.updateEcho(docId, echoId, {
      kept: kept && !dismiss,
      keptAt: kept && !dismiss ? Date.now() : undefined,
      dismissedAt: dismiss ? Date.now() : undefined,
    });
    store.record(dismiss ? 'dismissed' : kept ? 'kept' : 'released');
  });
  ipcMain.handle('systemLanguage', () => app.getPreferredSystemLanguages()[0] || app.getLocale());
  ipcMain.handle('getSettings', () => settings);
  ipcMain.handle('setSettings', (_e, patch: Partial<Settings>) => {
    const prev = settings;
    settings = store.setSettings(patch);
    if (patch.theme) nativeTheme.themeSource = settings.theme;
    if (Object.keys(patch).some(k => !['language', 'theme', 'zoomLevel', 'fadeSeconds', 'showRoles', 'writingFont', 'writingSize'].includes(k))) {
      companion.cancelInFlight();
    }
    if (!settings.observing || !settings.onlineQuotes || prev.provider !== settings.provider) books.stop();
    if (prev.provider !== settings.provider) companion.resetForDoc();
    if (patch.endpoints) for (const p of Object.values(providers)) if (p instanceof CompatProvider) p.setEndpointChanged();
    return settings;
  });
  ipcMain.handle('providerStatus', () => Promise.all(Object.values(providers).map((p) => p.status())));
  ipcMain.handle('listModels', async (_e, id: ProviderId) => {
    try {
      return (await providers[id]?.listModels()) ?? [];
    } catch {
      return [];
    }
  });
  ipcMain.handle('chatgptSignIn', async (_event, approved: boolean) => {
    const p = providers.chatgpt as ChatGPTProvider;
    try {
      await p.signIn(approved);
    } catch (e: any) {
      return { ok: false, status: { ...(await p.status()), detail: String(e?.message ?? e) } };
    }
    return { ok: true, status: await p.status() };
  });
  ipcMain.handle('chatgptSignOut', () => (providers.chatgpt as ChatGPTProvider).signOut());
  ipcMain.handle('setApiKey', (_e, key: string, id: ProviderId = 'openai-key', expectedBase?: string) => {
    const p = providers[id];
    if (!(p instanceof KeyedProvider)) throw new Error('Not an API-key source');
    if (p instanceof CompatProvider) p.setKey(key, expectedBase);
    else p.setKey(key);
    return p.status();
  });
  ipcMain.handle('openSource', async (_e, docId: string, echoId: string) => {
    const echo = store.readEchoes(docId).find(e => e.id === echoId);
    if (echo?.citation) await shell.openExternal(bookURL(echo.citation.book) + '#:~:text=' + encodeURIComponent(echo.text));
  });
  ipcMain.handle('diagnosticReport', () => store.report());
  ipcMain.on('faded', (_e, rewritten: boolean) => store.record(rewritten ? 'rewritten' : 'faded'));
  ipcMain.handle('lastConsiderations', () => companion.log);
  ipcMain.handle('revealDocsFolder', () => shell.openPath(store.writingDir));

  // Page zoom: Ctrl + mouse wheel, Ctrl +/-, Ctrl 0 to reset. Remembered across restarts.
  const setZoom = (level: number) => {
    const z = Math.round(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, level)) * 100) / 100;
    if (win && !win.isDestroyed()) win.webContents.setZoomLevel(z);
    if (z !== settings.zoomLevel) settings = store.setSettings({ zoomLevel: z });
  };
  const wireZoom = (w: BrowserWindow) => {
    const wc = w.webContents;
    wc.on('did-finish-load', () => wc.setZoomLevel(settings.zoomLevel));
    wc.on('zoom-changed', (_e, dir) => setZoom(settings.zoomLevel + (dir === 'in' ? ZOOM_STEP : -ZOOM_STEP)));
    wc.on('before-input-event', (e, input) => {
      if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) return;
      // physical keys, so a Chinese IME cannot get in the way
      if (input.code === 'Digit0' || input.code === 'Numpad0') setZoom(0);
      else if (input.code === 'Equal' || input.code === 'NumpadAdd') setZoom(settings.zoomLevel + ZOOM_STEP);
      else if (input.code === 'Minus' || input.code === 'NumpadSubtract') setZoom(settings.zoomLevel - ZOOM_STEP);
      else return;
      e.preventDefault();
    });
  };

  wireZoom(createWindow());
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) wireZoom(createWindow());
  });
});

function createWindow(): BrowserWindow {
  win = new BrowserWindow({
    icon: path.join(__dirname, '..', 'renderer', 'echo.png'),
    width: 1180,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    title: 'Echo',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b1a18' : '#f7f5f0',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  // Links never navigate the app window.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (!app.isPackaged && devUrl) win.loadURL(devUrl);
  else win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  return win;
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
