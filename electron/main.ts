import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import path from 'path';
import fs from 'fs';
import { spawn } from 'child_process';
import { once } from 'events';
import { version as extensionVersion } from '../browser-extension/manifest.json';
import { DownloadManager } from './engine/downloadManager';
import { DnsOptimizer } from './engine/dnsOptimizer';
import { NetworkOptimizer } from './engine/networkOptimizer';
import type { QueuePriority, RizeSettings } from '../shared/types';

let mainWindow: BrowserWindow | null = null;
let downloadManager: DownloadManager;
let shutdownEmbedded: (() => Promise<void>) | undefined;
const dnsOptimizer = new DnsOptimizer();
const networkOptimizer = new NetworkOptimizer();

function getSettingsPath(): string {
  return path.join(app.getPath('userData'), 'rize-settings.json');
}

function getDefaultSettings(): RizeSettings {
  return {
    setupCompleted: true,
    profile: 'turbo',
    defaultConnections: 16,
    maxConcurrentDownloads: 3,
    downloadDir: path.join(app.getPath('downloads'), 'Rize'),
    focusModeEnabled: false,
    autoRetry: true,
    theme: 'dark',
  };
}

function loadSettings(): RizeSettings {
  const defaults = getDefaultSettings();
  try {
    const p = getSettingsPath();
    if (fs.existsSync(p)) {
      const raw = JSON.parse(fs.readFileSync(p, 'utf-8')) as Partial<RizeSettings>;
      return { ...defaults, ...raw };
    }
  } catch {
    // ignore corrupt settings
  }
  return defaults;
}

function persistSettings(settings: RizeSettings): void {
  try {
    fs.writeFileSync(getSettingsPath(), JSON.stringify(settings, null, 2), 'utf-8');
  } catch {
    // ignore
  }
}

let settings: RizeSettings;

function createWindow(serverUrl?: string): void {
  mainWindow = new BrowserWindow({
    icon: path.join(__dirname, '../dist/rize.ico'),
    width: 960,
    height: 600,
    minWidth: 740,
    minHeight: 480,
    frame: Boolean(serverUrl),
    autoHideMenuBar: true,
    backgroundColor: '#0B0D10',
    title: 'Rize',
    show: false,
    webPreferences: {
      preload: serverUrl ? undefined : path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: Boolean(serverUrl),
    },
  });

  mainWindow.removeMenu();
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (serverUrl) {
    void mainWindow.loadURL(serverUrl);
  } else if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpc(): void {
  // Window controls
  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
  ipcMain.handle('window:isMaximized', () => mainWindow?.isMaximized() ?? false);

  // Settings
  ipcMain.handle('app:versions', async () => ({
    app: app.getVersion(), availableExtension: extensionVersion, ...await downloadManager.getMediaVersions(),
  }));
  ipcMain.handle('downloads:focus', (_evt, id: string | null) => downloadManager.focusDownload(id));
  ipcMain.handle('downloads:priority', (_evt, id: string, priority: QueuePriority) =>
    downloadManager.setDownloadPriority(id, priority)
  );
  ipcMain.handle('settings:get', () => settings);
  ipcMain.handle('settings:save', async (_evt, partial: Partial<RizeSettings>) => {
    settings = { ...settings, ...partial };
    persistSettings(settings);
    if ('queuePaused' in partial || 'queueStartAt' in partial || 'maxConcurrentDownloads' in partial) {
      await downloadManager.refreshQueue();
    }
    if (typeof partial.focusModeEnabled === 'boolean') {
      await networkOptimizer.applyFocusMode(partial.focusModeEnabled);
    }
    return settings;
  });

  ipcMain.handle('settings:pickFolder', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: settings.downloadDir,
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return res.filePaths[0];
  });

  // Downloads
  ipcMain.handle('downloads:list', () => downloadManager.getAll());
  ipcMain.handle(
    'downloads:add',
    async (
      _evt,
      url: string,
      options?: {
        connections?: number;
        saveDir?: string;
        fileName?: string;
        format?: 'auto' | 'mp4' | 'mp3';
        quality?: import('../shared/types').MediaQuality;
        startPaused?: boolean;
      }
    ) => {
      const saveDir = options?.saveDir || settings.downloadDir;
      const conns = options?.connections || settings.defaultConnections;
      return downloadManager.addDownload(
        url,
        saveDir,
        conns,
        options?.fileName,
        undefined,
        options?.format,
        Boolean(options?.startPaused),
        undefined,
        options?.quality
      );
    }
  );
  ipcMain.handle('downloads:pause', (_evt, id: string) => downloadManager.pauseDownload(id));
  ipcMain.handle('downloads:resume', (_evt, id: string) => downloadManager.resumeDownload(id));
  ipcMain.handle('downloads:limit', (_evt, id: string, limitBps: number) =>
    downloadManager.setSpeedLimit(id, limitBps)
  );
  ipcMain.handle('downloads:cancel', (_evt, id: string) => downloadManager.cancelDownload(id));
  ipcMain.handle('downloads:remove', (_evt, id: string, deleteFile?: boolean) =>
    downloadManager.removeDownload(id, deleteFile)
  );
  ipcMain.handle('downloads:openFile', async (_evt, id: string) => {
    const item = downloadManager.get(id);
    if (item?.status !== 'completed') return { ok: false, error: 'The download is not complete.' };
    if (!fs.statSync(item.savePath, { throwIfNoEntry: false })?.isFile()) {
      return { ok: false, error: 'The file was moved or deleted.' };
    }
    const error = await shell.openPath(item.savePath);
    return error ? { ok: false, error } : { ok: true };
  });
  ipcMain.handle('downloads:showInFolder', (_evt, id: string) => {
    const item = downloadManager.get(id);
    if (item?.status !== 'completed') return { ok: false, error: 'The download is not complete.' };
    if (!fs.statSync(item.savePath, { throwIfNoEntry: false })?.isFile()) {
      return { ok: false, error: 'The file was moved or deleted.' };
    }
    shell.showItemInFolder(item.savePath);
    return { ok: true };
  });

  // DNS Optimizer
  ipcMain.handle('dns:providers', () => dnsOptimizer.getProviders());
  ipcMain.handle('dns:benchmark', () => dnsOptimizer.benchmarkAll());
  ipcMain.handle('dns:apply', (_evt, primary: string, secondary: string) =>
    dnsOptimizer.applyDns(primary, secondary)
  );
  ipcMain.handle('dns:reset', () => dnsOptimizer.resetDnsToAuto());

  // Network & Focus Mode
  ipcMain.handle('network:status', () => networkOptimizer.getSystemStatus());
  ipcMain.handle('network:focusMode', async (_evt, enable: boolean) => {
    settings = { ...settings, focusModeEnabled: enable };
    persistSettings(settings);
    return networkOptimizer.applyFocusMode(enable);
  });
  ipcMain.handle('network:flushDns', () => networkOptimizer.flushDnsCache());
  ipcMain.handle('network:restoreDefaults', async () => {
    settings = { ...settings, focusModeEnabled: false };
    persistSettings(settings);
    return networkOptimizer.restoreDefaults();
  });
  ipcMain.handle('network:processes', () => networkOptimizer.getNetworkProcesses());
  ipcMain.handle('system:drives', () => networkOptimizer.getPcDrives());
  ipcMain.handle('network:stopBackgroundApps', () => networkOptimizer.killBackgroundHogs());
  ipcMain.handle('network:terminateProcess', (_evt, pid: number) =>
    networkOptimizer.terminateProcess(pid)
  );
  ipcMain.handle('network:relaunchAdmin', async () => {
    if (process.platform !== 'win32') return false;
    try {
      const exePath = process.execPath;
      const args = process.argv.slice(1).map((a) => `"${a.replace(/"/g, '\\"')}"`).join(' ');
      const psCmd = args
        ? `Start-Process -FilePath '${exePath.replace(/'/g, "''")}' -ArgumentList '${args.replace(/'/g, "''")}' -Verb RunAs`
        : `Start-Process -FilePath '${exePath.replace(/'/g, "''")}' -Verb RunAs`;
      spawn('powershell.exe', ['-NoProfile', '-Command', psCmd], {
        detached: true,
        stdio: 'ignore',
      }).unref();
      app.quit();
      return true;
    } catch {
      return false;
    }
  });
}

app.whenReady().then(async () => {
  if (app.isPackaged) {
    // The installed app uses the same loopback engine as browser integration.
    // Reuse it if the standalone Rize launcher is already running.
    const url = 'http://127.0.0.1:4789';
    const engineIsRunning = async () => {
      try {
        const response = await fetch(url + '/api/ping', { signal: AbortSignal.timeout(1200) });
        const status = await response.json() as { name?: string; ok?: boolean };
        return response.ok && status.ok === true && status.name === 'Rize';
      } catch {
        return false;
      }
    };
    if (!await engineIsRunning()) {
      process.env.RIZE_EMBEDDED = '1';
      const embedded = require(path.join(__dirname, 'server.cjs')) as typeof import('../server/rizeServer');
      try {
        if (!embedded.server.listening) await once(embedded.server, 'listening');
        shutdownEmbedded = embedded.shutdownRizeServer;
      } catch {
        if (!await engineIsRunning()) {
          dialog.showErrorBox('Rize could not start', 'Close the app using port 4789 and open Rize again.');
          app.quit();
          return;
        }
      }
    }
    createWindow(url);
    return;
  }

  settings = loadSettings();
  downloadManager = new DownloadManager(app.getPath('userData'), (items) => {
    mainWindow?.webContents.send('downloads:update', items);
  }, () => settings.autoRetry, () => settings);
  await downloadManager.refreshQueue();

  registerIpc();
  createWindow();

  networkOptimizer.startTelemetry((data) => {
    mainWindow?.webContents.send('network:telemetry', data);
  });

  if (settings.focusModeEnabled) {
    networkOptimizer.applyFocusMode(true).catch(() => undefined);
  }
});

let quitting = false;
app.on('before-quit', event => {
  if (quitting || (!downloadManager && !shutdownEmbedded)) return;
  event.preventDefault();
  quitting = true;
  networkOptimizer.stopTelemetry();
  const stopped = shutdownEmbedded ? shutdownEmbedded() : downloadManager.shutdown();
  void stopped.finally(() => app.quit());
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
