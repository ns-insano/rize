import http from 'http';
import dns from 'dns';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFile, spawn } from 'child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { version } from '../package.json';
import { version as extensionVersion } from '../browser-extension/manifest.json';
import { DownloadManager } from '../electron/engine/downloadManager';
import { DnsOptimizer } from '../electron/engine/dnsOptimizer';
import { NetworkOptimizer } from '../electron/engine/networkOptimizer';
import { MEDIA_QUALITIES, type DownloadItem, type MediaQuality, type NetworkTelemetry, type RizeSettings } from '../shared/types';

dns.setDefaultResultOrder('ipv4first');

const PORT = 4789;
const embedded = process.env.RIZE_EMBEDDED === '1';
const EXTENSION_DIR = embedded ? path.join(process.resourcesPath, 'browser-extension') : path.resolve(__dirname, '../browser-extension');
let connectedExtension: string | undefined;
const DIST_DIR = path.resolve(__dirname, '../dist');
const DATA_DIR = path.join(os.homedir(), '.rize');
fs.mkdirSync(DATA_DIR, { recursive: true });

const SETTINGS_FILE = path.join(DATA_DIR, 'rize-settings.json');

function getDefaultSettings(): RizeSettings {
  return {
    setupCompleted: true,
    profile: 'turbo',
    defaultConnections: 16,
    maxConcurrentDownloads: 3,
    downloadDir: path.join(os.homedir(), 'Downloads', 'Rize'),
    focusModeEnabled: false,
    autoRetry: true,
    theme: 'dark',
  };
}

function loadSettings(): RizeSettings {
  const defaults = getDefaultSettings();
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      return { ...defaults, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8')) };
    }
  } catch {
    // ignore
  }
  return defaults;
}

function saveSettingsFile(s: RizeSettings): void {
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(s, null, 2), 'utf-8');
}

let settings = loadSettings();
const dnsOptimizer = new DnsOptimizer();
const networkOptimizer = new NetworkOptimizer();

const sseClients = new Set<http.ServerResponse>();
function broadcast(event: string, data: unknown): void {
  if (!sseClients.size) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

const downloadManager = new DownloadManager(DATA_DIR, (items: DownloadItem[]) => {
  broadcast('downloads', items);
}, () => settings.autoRetry, () => settings);

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
};

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 64 * 1024) throw new Error('Request body is too large.');
    chunks.push(buffer);
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  return raw ? JSON.parse(raw) as Record<string, unknown> : {};
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

const extensionPaths = new Set(['/api/ping', '/api/downloads/add', '/api/media/formats']);

export const server = http.createServer(async (req, res) => {
  const port = req.socket.localPort;
  const host = req.headers.host;
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
    return sendJson(res, 403, { error: 'Use the local Rize address.' });
  }

  if (!req.url?.startsWith('/')) return sendJson(res, 400, { error: 'Invalid request path.' });
  const localOrigin = `http://${host}`;
  const urlObj = new URL(localOrigin + req.url);
  const pathname = urlObj.pathname;
  const method = req.method || 'GET';
  const origin = req.headers.origin;
  const fromExtension = Boolean(origin && /^(chrome|moz)-extension:\/\/[a-z0-9-]+$/i.test(origin));

  if (origin && origin !== localOrigin && !(fromExtension && extensionPaths.has(pathname))) {
    return sendJson(res, 403, { error: 'This origin cannot access Rize.' });
  }
  if (fromExtension) {
    res.setHeader('Access-Control-Allow-Origin', origin!);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (method === 'OPTIONS') {
    res.writeHead(204).end();
    return;
  }
  // Reject form submissions and other browser requests that skip JSON preflight.
  if (method === 'POST' && origin && !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
    return sendJson(res, 415, { error: 'Send requests as JSON.' });
  }

  try {
    const reported = urlObj.searchParams.get('extensionVersion');
    if (reported && /^\d+\.\d+\.\d+$/.test(reported)) connectedExtension = reported;
    if (pathname === '/api/ping' && method === 'GET') {
      return sendJson(res, 200, { ok: true, name: 'Rize', version, browserHandoff: 1 });
    }
    if (pathname === '/api/versions' && method === 'GET') {
      return sendJson(res, 200, {
        app: version, availableExtension: extensionVersion, connectedExtension,
        ...await downloadManager.getMediaVersions(),
      });
    }

    if (pathname === '/api/extension/open-folder' && method === 'POST') {
      const extDir = EXTENSION_DIR;
      if (!fs.existsSync(extDir)) return sendJson(res, 404, { ok: false, error: 'The extension folder was not found.' });
      const explorer = spawn('explorer.exe', [extDir], { detached: true, stdio: 'ignore' });
      await new Promise<void>((resolve, reject) => {
        explorer.once('error', reject);
        explorer.once('spawn', () => { explorer.unref(); resolve(); });
      });
      return sendJson(res, 200, { ok: true, path: extDir });
    }

    if (pathname === '/api/extension/open-chrome-ext' && method === 'POST') {
      const extDir = EXTENSION_DIR;
      const body = await readJsonBody(req);
      const browser = body.browser === 'edge' ? 'edge' : 'chrome';
      const urlToOpen = browser === 'edge' ? 'edge://extensions' : 'chrome://extensions';
      const candidates =
        browser === 'edge'
          ? [
              'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
              'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
            ]
          : [
              'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
              'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
            ];
      const exe = candidates.find((p) => fs.existsSync(p));
      if (!exe) return sendJson(res, 404, { ok: false, message: 'This browser was not found. Open its Extensions page manually.' });
      if (!fs.existsSync(extDir)) return sendJson(res, 404, { ok: false, message: 'The extension folder was not found.' });
      const process = spawn(exe, [urlToOpen], { detached: true, stdio: 'ignore' });
      await new Promise<void>((resolve, reject) => {
        process.once('error', reject);
        process.once('spawn', () => { process.unref(); resolve(); });
      });
      return sendJson(res, 200, { ok: true, path: extDir });
    }

    if (pathname === '/api/extension/launch-browser' && method === 'POST') {
      const body = await readJsonBody(req);
      const browser = body.browser === 'edge' ? 'edge' : 'chrome';
      const extDir = EXTENSION_DIR;
      const candidates =
        browser === 'edge'
          ? [
              'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
              'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
            ]
          : [
              'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
              'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
            ];
      const exe = candidates.find((p) => fs.existsSync(p));
      if (!exe) {
        return sendJson(res, 200, {
          ok: false,
          message: `${browser === 'edge' ? 'Microsoft Edge' : 'Google Chrome'} was not found in Program Files.`,
        });
      }
      const extProfile = path.join(DATA_DIR, `${browser}-ext-profile`);
      fs.mkdirSync(extProfile, { recursive: true });
      spawn(
        exe,
        [
          `--user-data-dir=${extProfile}`,
          `--load-extension=${extDir}`,
          '--no-first-run',
          'https://www.youtube.com',
        ],
        { detached: true, stdio: 'ignore' }
      ).unref();
      return sendJson(res, 200, {
        ok: true,
        message: `${browser === 'edge' ? 'Edge' : 'Chrome'} launched with Rize Extension pre-loaded!`,
      });
    }
    // SSE stream for live downloads & telemetry
    if (pathname === '/api/events' && method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(`event: downloads\ndata: ${JSON.stringify(downloadManager.getAll())}\n\n`);
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    // Settings
    if (pathname === '/api/settings' && method === 'GET') {
      return sendJson(res, 200, settings);
    }
    if (pathname === '/api/settings' && method === 'POST') {
      const body = (await readJsonBody(req)) as Partial<RizeSettings>;
      settings = { ...settings, ...body };
      saveSettingsFile(settings);
      if ('queuePaused' in body || 'queueStartAt' in body || 'maxConcurrentDownloads' in body) {
        await downloadManager.refreshQueue();
      }
      if (typeof body.focusModeEnabled === 'boolean') {
        await networkOptimizer.applyFocusMode(body.focusModeEnabled);
      }
      return sendJson(res, 200, settings);
    }

    if (pathname === '/api/media/formats' && method === 'POST') {
      const body = await readJsonBody(req);
      try {
        return sendJson(res, 200, await downloadManager.getYouTubeFormats(String(body.url || '')));
      } catch (error) {
        return sendJson(res, 422, {
          error: error instanceof Error ? error.message : 'Could not check the available formats.',
        });
      }
    }

    // Downloads
    if (pathname === '/api/downloads' && method === 'GET') {
      return sendJson(res, 200, downloadManager.getAll());
    }
    if (pathname === '/api/downloads/add' && method === 'POST') {
      const body = await readJsonBody(req);
      const url = String(body.url || '');
      const browserHandoff = body.browserHandoff === true;
      const connections = Number(body.connections || settings.defaultConnections);
      const saveDir = String((fromExtension ? undefined : body.saveDir) || settings.downloadDir);
      const fileName = body.fileName ? String(body.fileName) : undefined;
      const format = (body.format === 'mp3' || body.format === 'mp4' ? body.format : 'auto') as
        | 'auto'
        | 'mp4'
        | 'mp3';
      const quality: MediaQuality = MEDIA_QUALITIES.find(value => value === body.quality) ?? 'best';
      const extraHeaders: Record<string, string> = {};
      if (body.referer) extraHeaders['Referer'] = String(body.referer);
      if (body.cookie) extraHeaders['Cookie'] = String(body.cookie);
      const item = await downloadManager.addDownload(
        url,
        saveDir,
        connections,
        fileName,
        extraHeaders,
        format,
        Boolean(body.startPaused),
        body.description ? String(body.description) : undefined,
        quality,
        browserHandoff
      );
      if (browserHandoff) {
        const deadline = Date.now() + 4000;
        while (!res.destroyed && Date.now() < deadline && !item.downloadedBytes
            && (item.status === 'probing' || item.status === 'downloading')) {
          await delay(50);
        }
        if (res.destroyed || (item.status !== 'completed' && !(item.status === 'downloading' && item.downloadedBytes > 0))) {
          await downloadManager.discardBrowserHandoff(item.id);
          if (!res.destroyed) return sendJson(res, 409, { error: 'RDA could not start this file. The browser will continue.' });
          return;
        }
        downloadManager.acceptBrowserHandoff(item.id);
      }
      if (body.showProgress === true) downloadManager.announceBrowserDownload(item.id);
      return sendJson(res, 200, item);
    }
    if (pathname === '/api/downloads/pause' && method === 'POST') {
      const body = await readJsonBody(req);
      await downloadManager.pauseDownload(String(body.id || ''));
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/downloads/resume' && method === 'POST') {
      const body = await readJsonBody(req);
      await downloadManager.resumeDownload(String(body.id || ''));
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/downloads/focus' && method === 'POST') {
      const body = await readJsonBody(req);
      await downloadManager.focusDownload(typeof body.id === 'string' ? body.id : null);
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/downloads/priority' && method === 'POST') {
      const body = await readJsonBody(req);
      downloadManager.setDownloadPriority(String(body.id || ''), body.priority === 'high' ? 'high' : 'normal');
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/downloads/limit' && method === 'POST') {
      const body = await readJsonBody(req);
      downloadManager.setSpeedLimit(String(body.id || ''), Number(body.limitBps || 0));
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/downloads/cancel' && method === 'POST') {
      const body = await readJsonBody(req);
      await downloadManager.cancelDownload(String(body.id || ''));
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/downloads/remove' && method === 'POST') {
      const body = await readJsonBody(req);
      await downloadManager.removeDownload(String(body.id || ''), Boolean(body.deleteFile));
      return sendJson(res, 200, { ok: true });
    }
    if (method === 'POST' && (pathname === '/api/downloads/open' || pathname === '/api/downloads/folder')) {
      const body = await readJsonBody(req);
      const item = downloadManager.get(String(body.id || ''));
      if (item?.status !== 'completed') {
        return sendJson(res, 200, { ok: false, error: 'The download is not complete.' });
      }
      const target = path.resolve(item.savePath);
      if (!fs.statSync(target, { throwIfNoEntry: false })?.isFile()) {
        return sendJson(res, 200, { ok: false, error: 'The file was moved or deleted.' });
      }

      try {
        if (pathname === '/api/downloads/open') {
          // Pass the path as data. Start-Process uses the Windows file association.
          await new Promise<void>((resolve, reject) => {
            execFile('powershell.exe', [
              '-NoProfile', '-NonInteractive', '-Command',
              'Start-Process -FilePath $env:RIZE_OPEN_FILE -ErrorAction Stop',
            ], { windowsHide: true, env: { ...process.env, RIZE_OPEN_FILE: target } },
            error => error ? reject(error) : resolve());
          });
        } else {
          await new Promise<void>((resolve, reject) => {
            const explorer = spawn('explorer.exe', [`/select,"${target}"`], {
              windowsVerbatimArguments: true, detached: true, stdio: 'ignore',
            });
            explorer.once('error', reject);
            explorer.once('spawn', () => {
              explorer.unref();
              resolve();
            });
          });
        }
        return sendJson(res, 200, { ok: true });
      } catch {
        const error = pathname === '/api/downloads/open'
          ? 'Windows could not open this file. Check its default app or open its folder.'
          : 'Windows could not open File Explorer.';
        return sendJson(res, 200, { ok: false, error });
      }
    }

    // DNS
    if (pathname === '/api/dns/providers' && method === 'GET') {
      return sendJson(res, 200, dnsOptimizer.getProviders());
    }
    if (pathname === '/api/dns/benchmark' && method === 'POST') {
      return sendJson(res, 200, await dnsOptimizer.benchmarkAll());
    }
    if (pathname === '/api/dns/apply' && method === 'POST') {
      const body = await readJsonBody(req);
      return sendJson(
        res,
        200,
        await dnsOptimizer.applyDns(String(body.primary || ''), String(body.secondary || ''))
      );
    }
    if (pathname === '/api/dns/reset' && method === 'POST') {
      return sendJson(res, 200, await dnsOptimizer.resetDnsToAuto());
    }

    // Network & Focus Mode
    if (pathname === '/api/network/status' && method === 'GET') {
      return sendJson(res, 200, await networkOptimizer.getSystemStatus());
    }
    if (pathname === '/api/network/focus' && method === 'POST') {
      const body = await readJsonBody(req);
      const enable = Boolean(body.enable);
      settings = { ...settings, focusModeEnabled: enable };
      saveSettingsFile(settings);
      return sendJson(res, 200, await networkOptimizer.applyFocusMode(enable));
    }
    if (pathname === '/api/network/flush-dns' && method === 'POST') {
      return sendJson(res, 200, await networkOptimizer.flushDnsCache());
    }
    if (pathname === '/api/network/restore' && method === 'POST') {
      settings = { ...settings, focusModeEnabled: false };
      saveSettingsFile(settings);
      return sendJson(res, 200, await networkOptimizer.restoreDefaults());
    }
    if (pathname === '/api/network/processes' && method === 'GET') {
      return sendJson(res, 200, await networkOptimizer.getNetworkProcesses());
    }
    if (pathname === '/api/network/terminate' && method === 'POST') {
      const body = await readJsonBody(req);
      return sendJson(res, 200, await networkOptimizer.terminateProcess(Number(body.pid)));
    }
    if (pathname === '/api/network/free-bandwidth' && method === 'POST') {
      return sendJson(res, 200, await networkOptimizer.killBackgroundHogs());
    }
    if (pathname === '/api/system/drives' && method === 'GET') {
      return sendJson(res, 200, await networkOptimizer.getPcDrives());
    }
    if (pathname === '/api/system/list-dir' && method === 'POST') {
      const body = await readJsonBody(req);
      const requested = String(body.dir || settings.downloadDir || os.homedir());
      const target = fs.existsSync(requested) ? requested : os.homedir();
      const folders: { name: string; path: string }[] = [];
      try {
        const entries = fs.readdirSync(target, { withFileTypes: true });
        for (const ent of entries) {
          if (ent.isDirectory() && !ent.name.startsWith('.') && !ent.name.startsWith('$')) {
            folders.push({ name: ent.name, path: path.join(target, ent.name) });
          }
        }
        folders.sort((a, b) => a.name.localeCompare(b.name));
      } catch {
        // permission denied on protected system folder
      }
      const home = os.homedir();
      const quickAccess = [
        { name: 'Desktop', path: path.join(home, 'Desktop') },
        { name: 'Downloads', path: path.join(home, 'Downloads') },
        { name: 'Documents', path: path.join(home, 'Documents') },
        { name: 'Music', path: path.join(home, 'Music') },
        { name: 'Videos', path: path.join(home, 'Videos') },
      ].filter((q) => fs.existsSync(q.path));

      const parent = path.dirname(target);
      return sendJson(res, 200, {
        current: target,
        parent: parent !== target ? parent : null,
        folders,
        quickAccess,
      });
    }
    if (pathname === '/api/system/mkdir' && method === 'POST') {
      const body = await readJsonBody(req);
      const parentDir = String(body.parentDir || '');
      const name = String(body.name || '').replace(/[<>:"/\\|?*]/g, '').trim();
      if (!parentDir || !name) return sendJson(res, 400, { error: 'Invalid folder name' });
      const created = path.join(parentDir, name);
      fs.mkdirSync(created, { recursive: true });
      return sendJson(res, 200, { ok: true, path: created });
    }
    if (pathname === '/api/system/pick-folder' && method === 'POST') {
      const body = await readJsonBody(req);
      const initialDir = String(body.initialDir || settings.downloadDir || '').replace(/'/g, "''");
      const psScript = `
        Add-Type -AssemblyName System.Windows.Forms
        $dlg = New-Object System.Windows.Forms.OpenFileDialog
        $dlg.Title = 'Select Download Folder'
        $dlg.ValidateNames = $false
        $dlg.CheckFileExists = $false
        $dlg.CheckPathExists = $true
        $dlg.FileName = 'Select Folder'
        if ('${initialDir}' -and (Test-Path '${initialDir}')) { $dlg.InitialDirectory = '${initialDir}' }
        $owner = New-Object System.Windows.Forms.Form
        $owner.TopMost = $true
        if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
          Write-Output ([System.IO.Path]::GetDirectoryName($dlg.FileName))
        }
        $owner.Dispose()
      `;
      const selected = await new Promise<string | null>((resolve) => {
        execFile(
          'powershell.exe',
          ['-NoProfile', '-STA', '-NonInteractive', '-Command', psScript],
          { windowsHide: true },
          (_err, stdout) => {
            const p = (stdout || '').trim();
            resolve(p || null);
          }
        );
      });
      return sendJson(res, 200, { path: selected });
    }

    // Static UI assets from dist/
    const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const filePath = path.join(DIST_DIR, relPath);
    if (filePath.startsWith(DIST_DIR) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    // SPA fallback
    const indexPath = path.join(DIST_DIR, 'index.html');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    fs.createReadStream(indexPath).pipe(res);
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Internal server error',
    });
  }
});

function openRizeDesktopWindow(url: string): void {
  if (process.platform !== 'win32' || process.env.RIZE_NO_LAUNCH) return;
  const edgePaths = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ];
  const browserExe = edgePaths.find((p) => fs.existsSync(p));
  if (browserExe) {
    const appProfileDir = path.join(DATA_DIR, 'win-profile');
    fs.mkdirSync(appProfileDir, { recursive: true });
    spawn(
      browserExe,
      [
        `--user-data-dir=${appProfileDir}`,
        `--app=${url}`,
        '--window-size=960,610',
        '--window-position=260,140',
        '--no-first-run',
        '--no-default-browser-check',
      ],
      { detached: true, stdio: 'ignore' }
    ).unref();
  } else {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  }
}

server.on('error', (err: NodeJS.ErrnoException) => {
  if (embedded) return;
  if (err.code === 'EADDRINUSE') {
    // Rize engine is already running — just open/focus the desktop window!
    openRizeDesktopWindow(`http://127.0.0.1:${PORT}`);
    process.exit(0);
  }
  throw err;
});

server.listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORT}`;
  console.log(`Rize engine running at ${url}`);
  void downloadManager.refreshQueue();
  networkOptimizer.startTelemetry(data => broadcast('telemetry', data));
  if (settings.focusModeEnabled) void networkOptimizer.applyFocusMode(true).catch(() => undefined);
  if (!embedded) openRizeDesktopWindow(url);
});

export async function shutdownRizeServer(): Promise<void> {
  networkOptimizer.stopTelemetry();
  await downloadManager.shutdown();
  server.close();
  server.closeAllConnections();
}

if (!embedded) {
  const close = () => { void shutdownRizeServer().finally(() => process.exit(0)); };
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}
