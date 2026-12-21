import dns from 'dns';
import fs from 'fs';
import path from 'path';
import os from 'os';
import http from 'http';
import https from 'https';
import crypto from 'crypto';
import { spawn, execFileSync, type ChildProcess } from 'child_process';
import { URL } from 'url';
import { promisify } from 'util';
import { execFile } from 'child_process';
import { MEDIA_QUALITIES, type MediaFormats } from '../../shared/types';
import type { DownloadItem, MediaFormat, MediaQuality, QueuePriority, SegmentState } from '../../shared/types';

// Avoid slow IPv6 Happy Eyeballs stalls on Windows consumer ISPs (measured 489ms vs 1244ms TTFB)
dns.setDefaultResultOrder('ipv4first');

function headersForTarget(headers: Record<string, string> | undefined, source: string, target: string) {
  if (!headers || new URL(source).origin === new URL(target).origin) return headers;
  return Object.fromEntries(Object.entries(headers).filter(([key]) =>
    !['authorization', 'cookie', 'referer'].includes(key.toLowerCase())
  ));
}

interface ProbeResult {
  response?: http.IncomingMessage;
  prefixBytes?: number;
  contentType?: string;
  validator?: string;
  finalUrl: string;
  totalBytes: number;
  supportsRanges: boolean;
  fileName: string;
}

interface ActiveTransfer {
  initialResponse?: http.IncomingMessage;
  controllers: Set<AbortController>;
  fileHandle: fs.promises.FileHandle | null;
  committed?: Map<number, number>;
  receiving?: Set<AbortController>;
  checkpoint?: Promise<void>;
  childProcess?: ChildProcess | null;
  lastSampleTime: number;
  lastSampleBytes: number;
  timer: NodeJS.Timeout | null;
  extraHeaders?: Record<string, string>;
  detectedName?: string;
  preserveFileName?: boolean;
  bucketBytes?: number;
  bucketResetAt?: number;
  firstByteEmitted?: boolean;
}

const MEDIA_HOSTS = [
  'youtube.com',
  'youtu.be',
  'music.youtube.com',
  'tiktok.com',
  'instagram.com',
  'facebook.com',
  'fb.watch',
  'vimeo.com',
  'twitch.tv',
  'soundcloud.com',
  'x.com',
  'twitter.com',
];

export function isMediaSiteUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
    return MEDIA_HOSTS.some((h) => host === h || host.endsWith('.' + h));
  } catch {
    return false;
  }
}

let cachedFfmpegAvailable: boolean | null = null;
function isFfmpegAvailable(): boolean {
  if (cachedFfmpegAvailable === null) {
    cachedFfmpegAvailable = hasCommand('ffmpeg');
  }
  return cachedFfmpegAvailable;
}

function hasCommand(cmd: string): boolean {
  try {
    execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

// High-throughput keep-alive agents (128 concurrent sockets, FIFO distribution across CDN nodes)
const httpAgent = new http.Agent({
  keepAlive: true,
  keepAliveMsecs: 15000,
  maxSockets: 128,
  maxFreeSockets: 64,
  scheduling: 'fifo',
});

const httpsAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 15000,
  maxSockets: 128,
  maxFreeSockets: 64,
  scheduling: 'fifo',
});

// 1 MB write batch & 1 MB socket read buffer eliminates syscall & backpressure bottlenecks
const WRITE_BATCH_BYTES = 1024 * 1024;
const SOCKET_HWM_BYTES = 1024 * 1024;
// Avoid opening a new request for less than one full write batch per worker.
const MIN_STEAL_BYTES = 2 * WRITE_BATCH_BYTES;
// Reconnect any single stalled TCP stream after 4.5s of zero bytes
const STREAM_STALL_MS = 4500;

export class DownloadManager {
  private items: Map<string, DownloadItem> = new Map();
  private active: Map<string, ActiveTransfer> = new Map();
  private readonly formatCache = new Map<string, { formats: MediaFormats; expiresAt: number }>();
  private readonly formatChecks = new Map<string, Promise<MediaFormats>>();
  private readonly pendingProbes = new Map<string, AbortController>();
  private readonly running = new Map<string, Promise<void>>();
  private readonly unconfirmedBrowserFiles = new Map<string, string>();
  private readonly requestHeaders = new Map<string, Record<string, string>>();
  private readonly savedSegments = new Map<string, SegmentState[]>();
  private focusedId: string | null = null;
  private queueTimer?: NodeJS.Timeout;
  private stopping = false;
  private lastCheckpoint = 0;
  private stateFile: string;
  private onUpdate: (items: DownloadItem[]) => void;

  constructor(
    userDataDir: string,
    onUpdate: (items: DownloadItem[]) => void,
    private readonly autoRetry: () => boolean = () => true,
    private readonly queueSettings: () => {
      maxConcurrentDownloads: number;
      queuePaused?: boolean;
      queueStartAt?: number;
      focusModeEnabled?: boolean;
    } = () => ({ maxConcurrentDownloads: 3 })
  ) {
    this.stateFile = path.join(userDataDir, 'rize-downloads.json');
    this.onUpdate = onUpdate;
    this.loadState();
  }

  private loadState(): void {
    try {
      if (fs.existsSync(this.stateFile)) {
        const raw = fs.readFileSync(this.stateFile, 'utf-8');
        const parsed = JSON.parse(raw) as DownloadItem[];
        for (const item of parsed) {
          if (item.status === 'downloading' || item.status === 'probing') {
            item.status = item.resumeOnRestart ? 'queued' : 'paused';
            item.speedBps = 0;
            item.etaSeconds = null;
            for (const seg of item.segments) {
              if (seg.status === 'active') seg.status = 'paused';
            }
          }
          item.activeConnections = 0;
          item.turboFocused = false;
          this.items.set(item.id, item);
        }
      }
    } catch {
      // Ignore corrupt state file
    }
  }

  private persistState(): void {
    try {
      const snapshot = this.getAll().map(item => {
        if (!this.running.has(item.id) || !item.segments.length) return item;
        const segments = this.savedSegments.get(item.id) ?? [];
        return { ...item, segments, downloadedBytes: segments.reduce((sum, segment) => sum + segment.downloaded, 0) };
      });
      const temporary = this.stateFile + '.tmp';
      fs.writeFileSync(temporary, JSON.stringify(snapshot), 'utf-8');
      fs.renameSync(temporary, this.stateFile);
    } catch {
      // Non-fatal
    }
  }

  private lastUpdate = 0;

  private emit(progressOnly = false): void {
    // All transfers share one snapshot. Always publish lifecycle changes immediately.
    const now = performance.now();
    if (progressOnly && now - this.lastUpdate < 90) return;
    this.lastUpdate = now;
    this.onUpdate(this.getAll());
  }

  public getAll(): DownloadItem[] {
    return Array.from(this.items.values()).sort((a, b) => b.createdAt - a.createdAt);
  }

  public get(id: string): DownloadItem | undefined {
    return this.items.get(id);
  }

  public async addDownload(
    rawUrl: string,
    saveDir: string,
    connections: number,
    customFileName?: string,
    extraHeaders?: Record<string, string>,
    format: MediaFormat = 'auto',
    startPaused = false,
    description?: string,
    quality: MediaQuality = 'best',
    verifyBrowserResponse = false
  ): Promise<DownloadItem> {
    const trimmed = rawUrl.trim();
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(trimmed);
    } catch {
      throw new Error('Invalid download URL. Please enter a valid http:// or https:// link.');
    }

    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error('Only HTTP and HTTPS downloads are supported.');
    }

    fs.mkdirSync(saveDir, { recursive: true });

    const useMediaEngine = format === 'mp4' || format === 'mp3' || isMediaSiteUrl(trimmed);
    const id = crypto.randomUUID();
    const initialName = this.sanitizeFileName(
      customFileName?.trim() ||
      (useMediaEngine
        ? `${parsedUrl.searchParams.get('v') || this.extractFileNameFromUrl(parsedUrl)}.${format === 'mp3' ? 'mp3' : 'mp4'}`
        : this.extractFileNameFromUrl(parsedUrl)));

    const item: DownloadItem = {
      id,
      url: trimmed,
      finalUrl: trimmed,
      fileName: initialName,
      savePath: path.join(saveDir, initialName),
      totalBytes: 0,
      downloadedBytes: 0,
      speedBps: 0,
      peakSpeedBps: 0,
      etaSeconds: null,
      verifyBrowserResponse: verifyBrowserResponse || undefined,
      status: startPaused ? 'paused' : 'queued',
      priority: 'normal',
      requestedFileName: customFileName?.trim() || undefined,
      connections: Math.max(1, Math.min(32, Math.floor(connections) || 4)),
      requestedConnections: Math.max(1, Math.min(32, Math.floor(connections) || 4)),
      supportsRanges: false,
      workSteals: 0,
      format: useMediaEngine && format === 'auto' ? 'mp4' : format,
      quality,
      description: description?.trim() || undefined,
      segments: [],
      createdAt: Date.now(),
      completedAt: null,
    };

    this.items.set(id, item);
    if (extraHeaders) this.requestHeaders.set(id, extraHeaders);
    this.persistState();
    this.pumpQueue();
    this.emit();
    return item;
  }

  private isQueuePaused(): boolean {
    const { queuePaused, queueStartAt } = this.queueSettings();
    return Boolean(queuePaused && (!queueStartAt || queueStartAt > Date.now()));
  }

  public async refreshQueue(): Promise<void> {
    if (this.isQueuePaused()) {
      this.clearFocus();
      const tasks = [...this.running].flatMap(([id, task]) => {
        const item = this.items.get(id);
        if (!item || (item.status !== 'downloading' && item.status !== 'probing')) return [];
        item.status = 'queued';
        this.abortTransfer(id);
        return [task];
      });
      await Promise.allSettled(tasks);
    }
    this.pumpQueue();
    this.persistState();
    this.emit();
  }

  private pumpQueue(): void {
    if (this.queueTimer) clearTimeout(this.queueTimer);
    this.queueTimer = undefined;
    if (this.stopping) return;
    if (this.isQueuePaused()) {
      const { queueStartAt } = this.queueSettings();
      if (queueStartAt) {
        this.queueTimer = setTimeout(() => {
          this.pumpQueue();
          this.emit();
        }, Math.min(2_147_483_647, Math.max(1, queueStartAt - Date.now())));
        this.queueTimer.unref();
      }
      return;
    }
    if (this.focusedId) {
      const focused = this.items.get(this.focusedId);
      if (focused && (this.running.has(focused.id) || focused.status === 'queued')) {
        if (!this.running.size) this.startQueued(focused);
        return;
      }
      this.clearFocus();
    }
    const limit = Math.max(1, Math.min(8, Math.floor(Number(this.queueSettings().maxConcurrentDownloads)) || 3));
    const waiting = [...this.items.values()]
      .filter(item => item.status === 'queued' && !this.running.has(item.id))
      .sort((a, b) => Number(b.priority === 'high') - Number(a.priority === 'high') || a.createdAt - b.createdAt);
    for (const item of waiting) {
      if (this.running.size >= limit) break;
      this.startQueued(item);
    }
  }

  private startQueued(item: DownloadItem): void {
    item.status = 'probing';
    item.stage = this.isMediaDownload(item) ? 'formats' : 'connecting';
    item.resumeOnRestart = true;
    item.error = undefined;
    item.speedBps = 0;
    item.etaSeconds = null;
    const task = Promise.resolve()
      .then(() => item.status === 'probing' ? this.startTransfer(item) : undefined)
      .catch(error => {
        if (item.status !== 'probing' && item.status !== 'downloading') return;
        item.status = 'error';
        item.error = error instanceof Error ? error.message : 'The download failed.';
      })
      .finally(() => {
        this.running.delete(item.id);
        if (item.status === 'completed' || item.status === 'cancelled') this.requestHeaders.delete(item.id);
        this.savedSegments.delete(item.id);
        item.activeConnections = 0;
        item.speedBps = 0;
        item.etaSeconds = item.status === 'completed' ? 0 : null;
        this.persistState();
        this.pumpQueue();
        this.emit();
      });
    this.running.set(item.id, task);
    if (item.segments.length) this.savedSegments.set(item.id, item.segments.map(segment => ({ ...segment })));
    this.persistState();
  }

  private isMediaDownload(item: DownloadItem): boolean {
    return item.format === 'mp3' || item.format === 'mp4' || isMediaSiteUrl(item.url);
  }

  private async startTransfer(item: DownloadItem): Promise<void> {
    const saveDir = path.dirname(item.savePath);
    if (this.isMediaDownload(item)) {
      await this.runYtDlpDownload(item, saveDir, item.format === 'mp3' ? 'mp3' : 'mp4', item.quality);
      return;
    }
    await this.probeAndStart(item, saveDir, item.requestedFileName, this.requestHeaders.get(item.id));
  }

  private clearFocus(): void {
    if (!this.focusedId) return;
    const item = this.items.get(this.focusedId);
    if (item) item.turboFocused = false;
    this.focusedId = null;
  }

  public async focusDownload(id: string | null): Promise<void> {
    if (!id) {
      this.clearFocus();
      this.pumpQueue();
      this.emit();
      return;
    }
    if (this.isQueuePaused()) throw new Error('Start the queue before focusing a download.');
    const item = this.items.get(id);
    if (!item || item.status === 'completed' || item.status === 'cancelled') {
      throw new Error('Select an unfinished download first.');
    }

    this.clearFocus();
    this.focusedId = id;
    item.turboFocused = true;
    if (item.status === 'paused' || item.status === 'error') item.status = 'queued';
    const draining = [...this.running].flatMap(([otherId, task]) => {
      if (otherId === id) return [];
      const other = this.items.get(otherId);
      if (!other || (other.status !== 'probing' && other.status !== 'downloading')) return [];
      other.status = 'queued';
      this.abortTransfer(otherId);
      return [task];
    });
    this.persistState();
    this.emit();
    await Promise.allSettled(draining);
    this.pumpQueue();
    this.emit();
  }

  public setDownloadPriority(id: string, priority: QueuePriority): void {
    const item = this.items.get(id);
    if (!item || (item.status !== 'queued' && item.status !== 'paused')) return;
    item.priority = priority === 'high' ? 'high' : 'normal';
    this.persistState();
    this.pumpQueue();
    this.emit();
  }

  public async discardBrowserHandoff(id: string): Promise<void> {
    await this.removeDownload(id);
    const file = this.unconfirmedBrowserFiles.get(id);
    this.unconfirmedBrowserFiles.delete(id);
    if (file) await fs.promises.unlink(file).catch(() => undefined);
  }

  public acceptBrowserHandoff(id: string): void {
    this.unconfirmedBrowserFiles.delete(id);
    const item = this.items.get(id);
    if (item) item.verifyBrowserResponse = undefined;
    this.persistState();
  }

  public announceBrowserDownload(id: string): void {
    const item = this.items.get(id);
    if (!item) return;
    item.browserHandoffAt = Date.now();
    this.emit();
  }

  private resolveYtDlpPath(): string {
    const localBin = path.join(os.homedir(), '.rize', 'bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
    const toolsBin = path.join(__dirname, '../media-tools', path.basename(localBin));
    if (fs.existsSync(toolsBin)) return toolsBin;
    if (fs.existsSync(localBin)) return localBin;
    if (hasCommand('yt-dlp')) return 'yt-dlp';
    return localBin;
  }

  async getYouTubeFormats(rawUrl: string): Promise<MediaFormats> {
    let candidate: string | null = null;
    try {
      const url = new URL(rawUrl);
      if (url.protocol === 'https:' && url.hostname === 'youtu.be') candidate = url.pathname.slice(1);
      if (url.protocol === 'https:' && ['www.youtube.com', 'youtube.com', 'm.youtube.com'].includes(url.hostname)) {
        if (url.pathname === '/watch') candidate = url.searchParams.get('v');
        else if (url.pathname.startsWith('/shorts/')) candidate = url.pathname.slice('/shorts/'.length);
      }
    } catch {
      // Invalid links are rejected below.
    }
    if (!candidate || !/^[\w-]{11}$/.test(candidate)) throw new Error('Open a YouTube video and try again.');

    const cached = this.formatCache.get(candidate);
    if (cached && cached.expiresAt > Date.now()) return cached.formats;
    const pending = this.formatChecks.get(candidate);
    if (pending) return pending;
    if (this.formatChecks.size >= 2) throw new Error('Rize is checking other videos. Try again shortly.');

    const check = this.readYouTubeFormats(candidate);
    this.formatChecks.set(candidate, check);
    try {
      const formats = await check;
      if (this.formatCache.size >= 32) {
        const oldest = this.formatCache.keys().next().value;
        if (oldest) this.formatCache.delete(oldest);
      }
      this.formatCache.set(candidate, { formats, expiresAt: Date.now() + 120_000 });
      return formats;
    } finally {
      this.formatChecks.delete(candidate);
    }
  }

  private mediaTools() {
    const localDir = path.resolve(__dirname, '../media-tools');
    const executable = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    const toolsDir = [localDir, path.join(os.homedir(), '.rize', 'bin')].find(
      directory => fs.existsSync(path.join(directory, executable))
    ) ?? localDir;
    const ffmpegPath = path.join(toolsDir, executable);
    const useLocalFfmpeg = fs.existsSync(ffmpegPath);
    return { toolsDir, ffmpegPath, useLocalFfmpeg, ffmpegAvailable: useLocalFfmpeg || isFfmpegAvailable() };
  }

  public getMediaVersions(): Promise<{ ytDlp: string | null; ffmpeg: string | null }> {
    const { ffmpegPath, useLocalFfmpeg } = this.mediaTools();
    const readVersion = async (command: string, arg: string) => {
      try {
        const { stdout } = await promisify(execFile)(command, [arg], { timeout: 3500, windowsHide: true });
        return stdout.trim().split(/\r?\n/, 1)[0].replace(/^ffmpeg version /, '').split(' ', 1)[0] || null;
      } catch {
        return null;
      }
    };
    return Promise.all([
      readVersion(this.resolveYtDlpPath(), '--version'),
      readVersion(useLocalFfmpeg ? ffmpegPath : 'ffmpeg', '-version'),
    ]).then(([ytDlp, ffmpeg]) => ({ ytDlp, ffmpeg }));
  }

  private async readYouTubeFormats(id: string): Promise<MediaFormats> {
    const ytdlpBin = this.resolveYtDlpPath();
    if (ytdlpBin !== 'yt-dlp' && !fs.existsSync(ytdlpBin)) {
      throw new Error('Install yt-dlp in Rize to check media formats.');
    }
    const { ffmpegAvailable } = this.mediaTools();
    try {
      const { stdout } = await promisify(execFile)(ytdlpBin, [
        '--ignore-config', '--no-playlist', '--simulate', '--dump-single-json',
        '--socket-timeout', '5', '--retries', '0',
        '--', 'https://www.youtube.com/watch?v=' + id,
      ], { timeout: 14_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true });
      const metadata = JSON.parse(stdout) as {
        formats?: { ext?: string; height?: number; vcodec?: string; acodec?: string; has_drm?: boolean }[];
      };
      const formats = (metadata.formats ?? []).filter(format => !format.has_drm);
      const hasAudio = (format: (typeof formats)[number]) => Boolean(format.acodec && format.acodec !== 'none');
      const hasM4a = ffmpegAvailable && formats.some(format => format.ext === 'm4a' &&
        format.vcodec === 'none' && hasAudio(format));
      const heights = new Set(formats.filter(format =>
        format.ext === 'mp4' && format.vcodec && format.vcodec !== 'none' &&
        (hasAudio(format) || (hasM4a && format.acodec === 'none'))
      ).map(format => format.height));
      return {
        qualities: MEDIA_QUALITIES.filter(quality => heights.has(Number.parseInt(quality, 10))),
        mp3: ffmpegAvailable && formats.some(hasAudio),
      };
    } catch {
      throw new Error('Rize could not check this video’s download formats. Try again.');
    }
  }

  private async runYtDlpDownload(
    item: DownloadItem,
    saveDir: string,
    format: 'mp4' | 'mp3',
    quality: MediaQuality = 'best'
  ): Promise<void> {
    const ytdlpBin = this.resolveYtDlpPath();
    if (ytdlpBin !== 'yt-dlp' && !fs.existsSync(ytdlpBin)) {
      throw new Error('Install yt-dlp to download media, then retry.');
    }

    const { toolsDir, useLocalFfmpeg, ffmpegAvailable } = this.mediaTools();
    const height = quality === 'best' ? null : Number.parseInt(quality, 10);
    if (!ffmpegAvailable && format === 'mp3') {
      throw new Error('MP3 conversion requires FFmpeg. Install FFmpeg and retry.');
    }

    const fragments = this.focusedId === item.id ? 16 : Math.min(16, Math.max(4, item.connections));
    const args = [
      '--ignore-config',
      '--no-simulate',
      '--newline',
      '--progress',
      '--progress-delta', '0.2',
      '--no-playlist',
      '--retries', this.autoRetry() ? '3' : '0',
      '--fragment-retries', this.autoRetry() ? '3' : '0',
      '--concurrent-fragments', String(fragments),
      '--windows-filenames',
      '--progress-template',
      'download:RIZE_PROG:%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(info.vcodec)s|%(info.acodec)s',
      '--no-quiet',
      '--print', 'after_move:RIZE_FILE:%(filepath)j',
      '-o', path.join(saveDir, '%(title).100B [%(id)s] [%(format_id)s].%(ext)s'),
    ];
    if (useLocalFfmpeg) args.push('--ffmpeg-location', toolsDir);
    if (format === 'mp3') {
      args.push('-f', 'bestaudio/best', '-x', '--audio-format', 'mp3', '--audio-quality', '0');
    } else {
      const matchHeight = height ? `[height=${height}]` : '';
      const combined = `best[ext=mp4]${matchHeight}`;
      const separate = `bestvideo[ext=mp4]${matchHeight}+bestaudio[ext=m4a]`;
      args.push('-f', ffmpegAvailable ? `${separate}/${combined}` : combined);
      if (ffmpegAvailable) args.push('--merge-output-format', 'mp4');
    }

    args.push('--', item.url);
    item.status = 'probing';
    item.supportsRanges = false;
    item.segments = [];
    this.emit();

    const child = spawn(ytdlpBin, args, { windowsHide: true });
    const transfer: ActiveTransfer = {
      controllers: new Set(),
      fileHandle: null,
      childProcess: child,
      lastSampleTime: Date.now(),
      lastSampleBytes: 0,
      timer: null,
    };
    this.active.set(item.id, transfer);

    let lastErrLine = '';
    let finalPath: string | undefined;
    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed || (item.status !== 'probing' && item.status !== 'downloading')) return;

      if (/^\[(Merger|ExtractAudio)\]/.test(trimmed)) {
        item.status = 'downloading';
        item.stage = trimmed.startsWith('[Merger]') ? 'merging' : 'converting';
        item.speedBps = 0;
        item.etaSeconds = null;
        this.emit();
      }

      // Live machine-readable progress from --progress-template
      if (trimmed.startsWith('RIZE_PROG:')) {
        item.status = 'downloading';
        const parts = trimmed.slice('RIZE_PROG:'.length).split('|');
        const video = parts[5];
        const audio = parts[6];
        item.stage = video === 'none' && audio !== 'none' ? 'audio'
          : video && video !== 'NA' && audio === 'none' ? 'video' : 'transfer';
        const dl = parseFloat(parts[0] || '0');
        const tot = parseFloat(parts[1] || '0');
        const est = parseFloat(parts[2] || '0');
        const spd = parseFloat(parts[3] || '0');
        const eta = parseFloat(parts[4] || '');
        const total = Number.isFinite(tot) && tot > 0 ? Math.round(tot) : Number.isFinite(est) && est > 0 ? Math.round(est) : 0;
        if (total > 0) item.totalBytes = total;
        if (Number.isFinite(dl) && dl >= 0) item.downloadedBytes = Math.round(dl);
        if (Number.isFinite(spd) && spd >= 0) {
          item.speedBps = Math.round(spd);
          if (item.speedBps > item.peakSpeedBps) item.peakSpeedBps = item.speedBps;
        }
        if (Number.isFinite(eta) && eta >= 0) {
          item.etaSeconds = Math.ceil(eta);
        }

        this.emit(true);
        return;
      }

      if (trimmed.startsWith('RIZE_FILE:')) {
        try {
          const reportedPath: unknown = JSON.parse(trimmed.slice('RIZE_FILE:'.length));
          if (typeof reportedPath === 'string') finalPath = path.resolve(reportedPath);
        } catch {
          // A malformed path is handled as a failed download.
        }
      }
    };

    let stdoutBuf = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf-8');
      const lines = stdoutBuf.split(/\r?\n/);
      stdoutBuf = lines.pop() || '';
      lines.forEach(handleLine);
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8').trim();
      if (text) lastErrLine = text;
    });

    try {
      await new Promise<void>((resolve, reject) => {
        child.on('error', reject);
        child.on('close', (code) => {
          if (stdoutBuf.trim()) {
            handleLine(stdoutBuf);
            stdoutBuf = '';
          }
          if (item.status !== 'downloading' && item.status !== 'probing') {
            resolve();
            return;
          }
          if (code === 0) {
            const output = finalPath && path.dirname(finalPath) === path.resolve(saveDir)
              ? fs.statSync(finalPath, { throwIfNoEntry: false })
              : undefined;
            if (!finalPath || !output?.isFile() || output.size === 0) {
              reject(new Error('The downloader did not produce a finished file.'));
              return;
            }
            item.savePath = finalPath;
            item.fileName = path.basename(finalPath);
            item.totalBytes = output.size;
            item.downloadedBytes = output.size;
            item.speedBps = 0;
            item.etaSeconds = 0;
            item.completedAt = Date.now();
            item.status = 'completed';
            resolve();
          } else {
            for (const seg of item.segments) {
              if (seg.status !== 'done') seg.status = 'error';
            }
            const unavailable = /requested format is not available/i.test(lastErrLine);
            const formatLabel = height ? `${height}p MP4` : 'MP4';
            const message = unavailable
              ? `${formatLabel} is unavailable for this video.${ffmpegAvailable ? '' : ' Install FFmpeg to enable separate video and audio streams.'}`
              : lastErrLine.split(/\r?\n/).at(-1)?.slice(0, 350) || 'The media download failed.';
            reject(new Error(message));
          }
        });
      });
    } finally {
      if (this.active.get(item.id) === transfer) await this.cleanupTransfer(item.id);
    }
    this.persistState();
    this.emit();
  }

  private adaptiveTurbo(item: DownloadItem): boolean {
    return item.supportsRanges && (this.focusedId === item.id || Boolean(this.queueSettings().focusModeEnabled));
  }

  private connectionLimit(item: DownloadItem, totalBytes: number): number {
    const requested = item.requestedConnections ?? item.connections;
    if (this.focusedId === item.id) return 32;
    if (!this.queueSettings().focusModeEnabled) return requested;
    return Math.min(32, Math.max(requested, Math.ceil(totalBytes / (8 * 1024 * 1024))));
  }

  private async probeAndStart(
    item: DownloadItem,
    saveDir: string,
    customFileName?: string,
    extraHeaders?: Record<string, string>
  ): Promise<void> {
    const controller = new AbortController();
    this.pendingProbes.set(item.id, controller);
    let probe: ProbeResult;
    try {
      probe = await this.probeUrl(item.url, 0, extraHeaders, controller.signal, !item.segments.length);
    } catch (error) {
      if (controller.signal.aborted) return;
      throw error;
    } finally {
      if (this.pendingProbes.get(item.id) === controller) this.pendingProbes.delete(item.id);
    }
    if (controller.signal.aborted || item.status !== 'probing') {
      probe.response?.destroy();
      return;
    }
    if (item.verifyBrowserResponse && /^text\/html\b/i.test(probe.contentType ?? '')) {
      probe.response?.destroy();
      throw new Error('The server returned a web page. Continue in your browser.');
    }
    const wasStarted = item.segments.length > 0;
    const existing = wasStarted ? fs.statSync(item.savePath, { throwIfNoEntry: false }) : undefined;
    const canContinue = Boolean(
      existing?.isFile() && item.supportsRanges && probe.supportsRanges &&
      item.totalBytes === probe.totalBytes && existing.size === probe.totalBytes &&
      item.validator && probe.validator === item.validator
    );
    item.finalUrl = probe.finalUrl;
    item.validator = probe.validator;
    item.totalBytes = probe.totalBytes;
    if (canContinue) {
      for (const segment of item.segments) {
        const length = segment.end - segment.start + 1;
        segment.status = segment.downloaded >= length ? 'done' : 'pending';
      }
      item.downloadedBytes = item.segments.reduce((total, segment) => total + segment.downloaded, 0);
      await this.runTransfer(item, headersForTarget(extraHeaders, item.url, item.finalUrl));
      return;
    }
    item.downloadedBytes = 0;
    if (wasStarted) this.savedSegments.delete(item.id);
    item.supportsRanges = probe.supportsRanges && (probe.totalBytes > 512 * 1024 || Boolean(probe.prefixBytes && probe.prefixBytes < probe.totalBytes));

    const chosenName = this.sanitizeFileName(customFileName?.trim() || probe.fileName || item.fileName);
    item.fileName = chosenName;
    if (!existing?.isFile()) item.savePath = this.resolveUniquePath(saveDir, chosenName);

    if (item.supportsRanges && item.totalBytes > 0) {
      const streamCount = Math.min(this.connectionLimit(item, item.totalBytes), Math.max(1, Math.floor(item.totalBytes / WRITE_BATCH_BYTES)));
      const initialStreams = this.adaptiveTurbo(item) ? Math.min(streamCount, streamCount <= 4 ? 4 : 8) : streamCount;
      item.connections = initialStreams;
      const prefix = probe.prefixBytes ?? 0;
      const segments: SegmentState[] = prefix
        ? [{ id: 0, start: 0, end: prefix - 1, downloaded: 0, status: 'pending' }]
        : [];
      const remaining = item.totalBytes - prefix;
      if (remaining > 0) {
        const count = Math.min(remaining, Math.max(1, initialStreams - segments.length));
        const chunkSize = Math.floor(remaining / count);
        for (let i = 0; i < count; i++) {
          segments.push({
            id: segments.length,
            start: prefix + i * chunkSize,
            end: i === count - 1 ? item.totalBytes - 1 : prefix + (i + 1) * chunkSize - 1,
            downloaded: 0,
            status: 'pending',
          });
        }
      }
      item.connections = Math.min(initialStreams, segments.length);
      item.segments = segments;
    } else {
      item.connections = 1;
      item.segments = [
        {
          id: 0,
          start: 0,
          end: item.totalBytes > 0 ? item.totalBytes - 1 : -1,
          downloaded: 0,
          status: 'pending',
        },
      ];
    }

    // Invalidate any previous checkpoint before opening the destination with truncation.
    this.persistState();
    try {
      await this.runTransfer(item, headersForTarget(extraHeaders, item.url, item.finalUrl), probe.response, Boolean(customFileName), true);
    } finally {
      if (probe.response && !probe.response.complete) probe.response.destroy();
    }
  }

  private async runTransfer(
    item: DownloadItem,
    extraHeaders?: Record<string, string>,
    initialResponse?: http.IncomingMessage,
    preserveFileName = true,
    restart = false
  ): Promise<void> {
    item.status = 'downloading';
    item.stage = 'transfer';
    item.error = undefined;

    fs.mkdirSync(path.dirname(item.savePath), { recursive: true });
    const awaitingBrowser = restart && item.verifyBrowserResponse && !item.downloadedBytes;
    const fileHandle = await fs.promises.open(item.savePath, awaitingBrowser ? 'wx+' : restart ? 'w+' : 'r+');
    if (awaitingBrowser) this.unconfirmedBrowserFiles.set(item.id, item.savePath);

    // Pre-allocate full file size on NTFS to eliminate filesystem metadata lock contention across 16-32 streams
    if (restart && item.supportsRanges && item.totalBytes > 0) {
      try {
        await fileHandle.truncate(item.totalBytes);
      } catch {
        // Non-fatal on filesystems that disallow truncate
      }
    }

    if (item.status !== 'downloading') {
      await fileHandle.close();
      return;
    }

    const transfer: ActiveTransfer = {
      controllers: new Set(),
      fileHandle,
      receiving: new Set(),
      committed: new Map(item.segments.map(segment => [segment.id, segment.downloaded])),
      lastSampleTime: Date.now(),
      lastSampleBytes: item.downloadedBytes,
      timer: null,
      extraHeaders,
      initialResponse,
      preserveFileName,
    };
    this.active.set(item.id, transfer);

    // Accurate 2-second sliding window speed ring buffer (no jittery dips between flush ticks)
    const speedWindow: { t: number; b: number }[] = [{ t: Date.now(), b: item.downloadedBytes }];

    const adaptive = this.adaptiveTurbo(item);
    const ceiling = this.connectionLimit(item, item.totalBytes);
    let workerLimit = adaptive ? Math.min(8, ceiling, item.connections) : item.connections;
    let sampleAt = performance.now() + 450;
    let sampleBytes: number | undefined;
    let trial: { priorLimit: number; priorSpeed: number } | undefined;
    let stopTuning = false;

    const tune = (bytes: number) => {
      if (!adaptive || stopTuning || item.speedLimitBps || workers.size !== workerLimit) return;
      const now = performance.now();
      if (now < sampleAt) return;
      if (sampleBytes === undefined) {
        sampleAt = now;
        sampleBytes = bytes;
        return;
      }
      if (now - sampleAt < 1200) return;
      const speed = (bytes - sampleBytes) * 1000 / (now - sampleAt);
      if (trial && speed < trial.priorSpeed * 1.12) {
        workerLimit = trial.priorLimit;
        item.connections = workerLimit;
        stopTuning = true;
        return;
      }
      trial = undefined;
      sampleAt = now;
      sampleBytes = bytes;
      const next = Math.min(ceiling, workerLimit * 2);
      const remaining = item.totalBytes - bytes;
      if (speed <= 0 || next <= workerLimit || remaining < Math.max(next * MIN_STEAL_BYTES, speed * 3)) return;

      const previous = workerLimit;
      workerLimit = next;
      fillWorkers();
      workerLimit = workers.size;
      if (workerLimit <= previous) {
        workerLimit = previous;
        return;
      }
      item.connections = workerLimit;
      trial = { priorLimit: previous, priorSpeed: speed };
      sampleAt = now + 450;
      sampleBytes = undefined;
    };

    transfer.timer = setInterval(() => {
      const now = Date.now();
      item.activeConnections = transfer.receiving?.size ?? 0;
      if (item.supportsRanges && item.validator && now - this.lastCheckpoint >= 2000) {
        this.lastCheckpoint = now;
        for (const [id, active] of this.active) {
          const entry = this.items.get(id);
          if (entry?.validator && entry.supportsRanges) void this.checkpoint(entry, active);
        }
      }
      const currentBytes = item.segments.reduce((acc, s) => acc + s.downloaded, 0);
      item.downloadedBytes = currentBytes;
      tune(currentBytes);

      speedWindow.push({ t: now, b: currentBytes });
      while (speedWindow.length > 2 && now - speedWindow[0].t > 2000) {
        speedWindow.shift();
      }

      const oldest = speedWindow[0];
      const dt = (now - oldest.t) / 1000;
      if (dt > 0.15) {
        item.speedBps = Math.max(0, Math.round((currentBytes - oldest.b) / dt));
        if (item.speedBps > item.peakSpeedBps) {
          item.peakSpeedBps = item.speedBps;
        }
      }

      if (item.totalBytes > 0 && item.speedBps > 0) {
        const remaining = Math.max(0, item.totalBytes - currentBytes);
        item.etaSeconds = Math.ceil(remaining / item.speedBps);
      } else {
        item.etaSeconds = null;
      }

      this.emit(true);
    }, 150);

    this.emit();

    const waiting = item.segments.filter(segment => segment.status !== 'done');
    const workers = new Set<Promise<void>>();
    const nextSegment = () => waiting.shift() ?? (item.supportsRanges ? this.tryStealSegment(item) : null);

    const fillWorkers = () => {
      while (item.status === 'downloading' && workers.size < workerLimit) {
        const first = nextSegment();
        if (!first) break;
        const task = Promise.resolve().then(async () => {
          let segment: SegmentState | null = first;
          try {
            while (segment && item.status === 'downloading') {
              await this.downloadSegment(item, segment, transfer);
              segment = item.status === 'downloading' && workers.size <= workerLimit ? nextSegment() : null;
            }
          } catch (error) {
            if (item.status === 'downloading') {
              item.status = 'error';
              item.error = error instanceof Error ? error.message : 'The connection failed.';
              this.abortTransfer(item.id);
            }
          } finally {
            workers.delete(task);
          }
        });
        workers.add(task);
      }
    };

    try {
      fillWorkers();
      while (workers.size) {
        await Promise.race(workers);
        fillWorkers();
      }
      if (item.status === 'downloading' && item.segments.every(segment => segment.status === 'done')) {
        item.downloadedBytes = item.segments.reduce((sum, segment) => sum + segment.downloaded, 0);
        if (!item.totalBytes) item.totalBytes = item.downloadedBytes;
        item.status = 'completed';
        item.completedAt = Date.now();
      } else {
        for (const segment of item.segments) {
          segment.downloaded = transfer.committed?.get(segment.id) ?? 0;
          if (segment.status === 'active') segment.status = 'paused';
        }
        item.downloadedBytes = item.segments.reduce((sum, segment) => sum + segment.downloaded, 0);
        await transfer.checkpoint;
        if (item.validator && item.supportsRanges) await this.checkpoint(item, transfer);
      }
    } finally {
      const detectedName = transfer.detectedName;
      await this.cleanupTransfer(item.id);
      if (item.status === 'completed' && detectedName && detectedName !== path.basename(item.savePath)) {
        const newPath = this.resolveUniquePath(path.dirname(item.savePath), detectedName);
        try {
          fs.renameSync(item.savePath, newPath);
          item.savePath = newPath;
          item.fileName = path.basename(newPath);
        } catch {
          item.fileName = path.basename(item.savePath);
        }
      }
    }
  }

  private checkpoint(item: DownloadItem, transfer: ActiveTransfer): Promise<void> {
    if (transfer.checkpoint) return transfer.checkpoint;
    const file = transfer.fileHandle;
    const committed = transfer.committed;
    if (!file || !committed) return Promise.resolve();
    const snapshot = item.segments.map(segment => ({
      ...segment,
      downloaded: committed.get(segment.id) ?? 0,
    }));
    transfer.checkpoint = file.sync()
      .then(() => {
        this.savedSegments.set(item.id, snapshot);
        this.persistState();
      })
      .catch(() => undefined)
      .finally(() => { transfer.checkpoint = undefined; });
    return transfer.checkpoint;
  }

  // IDM-style dynamic work stealing: split the largest active segment so idle connections stay 100% saturated
  private tryStealSegment(item: DownloadItem): SegmentState | null {
    if (item.segments.length >= 64) return null;

    let best: SegmentState | null = null;
    let maxRemaining = 0;

    for (const seg of item.segments) {
      if (seg.status !== 'active' || seg.end < 0) continue;
      const remaining = seg.end - (seg.start + seg.downloaded) + 1;
      if (remaining > maxRemaining) {
        maxRemaining = remaining;
        best = seg;
      }
    }

    if (!best || maxRemaining < MIN_STEAL_BYTES) return null;

    const currentPos = best.start + best.downloaded;
    const mid = currentPos + Math.floor((best.end - currentPos) / 2);
    const stolenEnd = best.end;
    best.end = mid;

    const newSeg: SegmentState = {
      id: item.segments.length,
      start: mid + 1,
      end: stolenEnd,
      downloaded: 0,
      status: 'pending',
    };
    item.segments.push(newSeg);
    item.workSteals = (item.workSteals ?? 0) + 1;
    return newSeg;
  }

  private async downloadSegment(
    item: DownloadItem,
    seg: SegmentState,
    transfer: ActiveTransfer,
    attempt = 1
  ): Promise<void> {
    if (item.status !== 'downloading') return;
    if (seg.end >= 0 && seg.start + seg.downloaded > seg.end) {
      seg.status = 'done';
      return;
    }

    seg.status = 'active';
    const controller = new AbortController();
    transfer.controllers.add(controller);

    const rangeStart = seg.start + seg.downloaded;
    const headers: Record<string, string> = {
      'User-Agent': USER_AGENT,
      Accept: '*/*',
      Connection: 'keep-alive',
      ...(headersForTarget(transfer.extraHeaders, item.url, item.finalUrl) || {}),
    };
    const rangeEnd = seg.end;
    if (item.supportsRanges && rangeEnd >= 0) {
      headers['Range'] = `bytes=${rangeStart}-${rangeEnd}`;
      if (item.validator) headers['If-Range'] = item.validator;
    }

    try {
      await new Promise<void>((resolve, reject) => {
        let hasResponse = false;
        const receive = (res: http.IncomingMessage) => {
        hasResponse = true;
        if (
          res.statusCode &&
          [301, 302, 303, 307, 308].includes(res.statusCode) &&
          res.headers.location
        ) {
          res.resume();
          item.finalUrl = new URL(res.headers.location, item.finalUrl).toString();
          reject(new Error('REDIRECT'));
          return;
        }

        if (res.statusCode && res.statusCode >= 400) {
          res.resume();
          reject(new Error(`Server responded with HTTP ${res.statusCode}`));
          return;
        }

        if (headers['Range'] && (
          res.statusCode !== 206 ||
          res.headers['content-range'] !== `bytes ${rangeStart}-${rangeEnd}/${item.totalBytes}`
        )) {
          item.validator = undefined;
          res.destroy();
          reject(new Error('The server changed this file or stopped supporting resume. Retry to restart it.'));
          return;
        }

        transfer.receiving?.add(controller);
        // Capture real filename from GET Content-Disposition (many file hosts omit it on HEAD)
        if (!transfer.preserveFileName && !transfer.detectedName) {
          const dispName = this.extractFileNameFromDisposition(res.headers['content-disposition']);
          if (dispName) {
            const clean = this.sanitizeFileName(dispName);
            transfer.detectedName = clean;
            item.fileName = clean;
            this.emit();
          }
        }

        let writeChain = Promise.resolve();
        let streamError: Error | null = null;
        let settled = false;
        let pendingBufs: Buffer[] = [];
        let pendingLen = 0;
        let writeBacklog = 0;
        let limiterTimer: NodeJS.Timeout | undefined;
        let writeOffset = seg.start + seg.downloaded;
        let trimmedDone = false;
        let lastDataAt = Date.now();

        // Per-stream stall watchdog: if a single CDN socket stalls for 7s, reconnect cleanly
        const stallTimer = setInterval(() => {
          if (item.status !== 'downloading' || trimmedDone) {
            clearInterval(stallTimer);
            return;
          }
          if (Date.now() - lastDataAt > STREAM_STALL_MS) {
            clearInterval(stallTimer);
            res.destroy(new Error('STALLED'));
          }
        }, 2000);

        const resumeIfReady = () => {
          if (!settled && !limiterTimer && writeBacklog < WRITE_BATCH_BYTES * 2
            && !res.destroyed && item.status === 'downloading') res.resume();
        };

        const flushBuffer = () => {
          if (pendingLen === 0 || !transfer.fileHandle) return;
          const merged = pendingBufs.length === 1 ? pendingBufs[0] : Buffer.concat(pendingBufs, pendingLen);
          const offsetToWrite = writeOffset;
          writeOffset += pendingLen;
          pendingBufs = [];
          pendingLen = 0;

          const fh = transfer.fileHandle;
          writeBacklog += merged.length;
          if (!settled && writeBacklog >= WRITE_BATCH_BYTES * 2) res.pause();
          writeChain = writeChain
            .then(async () => {
              if (streamError) return;
              let written = 0;
              while (written < merged.length) {
                const result = await fh.write(merged, written, merged.length - written, offsetToWrite + written);
                if (!result.bytesWritten) throw new Error('Disk write made no progress');
                written += result.bytesWritten;
              }
              transfer.committed?.set(seg.id, offsetToWrite + merged.length - seg.start);
            })
            .catch((err) => {
              streamError = err instanceof Error ? err : new Error('Disk write error');
              res.destroy(streamError);
            })
            .finally(() => {
              writeBacklog -= merged.length;
              resumeIfReady();
            });
        };

        res.on('data', (chunk: Buffer) => {
          lastDataAt = Date.now();
          if (item.status !== 'downloading' || !transfer.fileHandle || trimmedDone) {
            res.destroy();
            return;
          }

          // Respect dynamically shrunk seg.end (if another worker stole the tail of this segment)
          let slice = chunk;
          if (seg.end >= 0) {
            const maxNeeded = seg.end - (seg.start + seg.downloaded) + 1;
            if (maxNeeded <= 0) {
              trimmedDone = true;
              flushBuffer();
              res.destroy();
              return;
            }
            if (slice.length > maxNeeded) {
              slice = slice.subarray(0, maxNeeded);
              trimmedDone = true;
            }
          }

          seg.downloaded += slice.length;
          pendingBufs.push(slice);
          pendingLen += slice.length;

          if (!transfer.firstByteEmitted) {
            transfer.firstByteEmitted = true;
            item.downloadedBytes = item.segments.reduce((acc, s) => acc + s.downloaded, 0);
            this.emit();
          }

          // Real per-download Speed Limiter (token bucket per 200ms slice)
          if (item.speedLimitBps && item.speedLimitBps > 0 && !trimmedDone) {
            const now = Date.now();
            if (!transfer.bucketResetAt || now - transfer.bucketResetAt >= 200) {
              transfer.bucketResetAt = now;
              transfer.bucketBytes = 0;
            }
            transfer.bucketBytes = (transfer.bucketBytes || 0) + slice.length;
            const maxPerSlice = Math.max(4096, Math.floor(item.speedLimitBps / 5));
            if (transfer.bucketBytes > maxPerSlice) {
              const waitMs = Math.max(20, 200 - (now - transfer.bucketResetAt));
              res.pause();
              limiterTimer = setTimeout(() => {
                limiterTimer = undefined;
                resumeIfReady();
              }, waitMs);
            }
          }

          if (pendingLen >= WRITE_BATCH_BYTES || trimmedDone) {
            flushBuffer();
          }
          if (trimmedDone) {
            res.destroy();
          }
        });

        const finish = (error?: Error) => {
          if (settled) return;
          settled = true;
          if (limiterTimer) clearTimeout(limiterTimer);
          clearInterval(stallTimer);
          flushBuffer();
          void writeChain.then(() => {
            const committed = transfer.committed?.get(seg.id) ?? 0;
            seg.downloaded = committed;
            const failure = streamError ?? error;
            if (failure) {
              reject(failure);
            } else if (seg.end >= 0 && seg.start + committed <= seg.end) {
              reject(new Error('The server returned an incomplete segment.'));
            } else {
              seg.status = 'done';
              resolve();
            }
          }).catch(reject);
        };

        res.on('end', () => finish());
        res.on('close', () => finish(trimmedDone || res.complete
          ? undefined : new Error('The server closed the connection early.')));
        res.on('error', error => finish(trimmedDone ? undefined : error));
        };

        const initial = transfer.initialResponse;
        transfer.initialResponse = undefined;
        if (initial && !initial.destroyed) {
          controller.signal.addEventListener('abort', () => initial.destroy(), { once: true });
          receive(initial);
          return;
        }

        const target = new URL(item.finalUrl);
        const isHttps = target.protocol === 'https:';
        const mod = isHttps ? https : http;

        const req = mod.request(
          target,
          {
            method: 'GET',
            headers,
            agent: isHttps ? httpsAgent : httpAgent,
            signal: controller.signal,
            timeout: 20000,
          },
          receive
        );

        req.on('socket', (socket) => {
          socket.setNoDelay(true);
          socket.setKeepAlive(true, 10000);
        });

        req.on('timeout', () => {
          req.destroy(new Error('Connection timed out'));
        });

        req.on('error', err => {
          if (!hasResponse) reject(err);
        });

        req.end();
      });
    } catch (err) {
      transfer.controllers.delete(controller);
      if (item.status !== 'downloading') {
        seg.status = 'paused';
        return;
      }

      const msg = err instanceof Error ? err.message : '';
      if (msg === 'REDIRECT' && attempt <= 5) {
        return this.downloadSegment(item, seg, transfer, attempt + 1);
      }

      const isAuthForbidden =
        msg.includes('HTTP 403') || msg.includes('HTTP 401') || msg.includes('HTTP 410');
      if (isAuthForbidden) {
        if (this.autoRetry() && attempt < 2) {
          await new Promise((r) => setTimeout(r, 200));
          return this.downloadSegment(item, seg, transfer, attempt + 1);
        }
        seg.status = 'error';
        throw err;
      }

      if (this.autoRetry() && attempt < 8 && item.supportsRanges && !msg.includes('Retry to restart')) {
        await new Promise((r) => setTimeout(r, msg === 'STALLED' ? 100 : 300 * attempt));
        return this.downloadSegment(item, seg, transfer, attempt + 1);
      }

      seg.status = 'error';
      throw err;
    } finally {
      transfer.controllers.delete(controller);
      transfer.receiving?.delete(controller);
    }
  }

  public async pauseDownload(id: string): Promise<void> {
    const item = this.items.get(id);
    if (!item || !['downloading', 'probing', 'queued'].includes(item.status)) return;
    item.status = 'paused';
    item.resumeOnRestart = false;
    item.speedBps = 0;
    item.etaSeconds = null;
    this.abortTransfer(id);
    await this.running.get(id);
    this.persistState();
    this.emit();
  }

  public async resumeDownload(id: string): Promise<void> {
    const item = this.items.get(id);
    if (!item || (item.status !== 'paused' && item.status !== 'error')) return;
    await this.running.get(id);
    if (item.status !== 'paused' && item.status !== 'error') return;
    item.status = 'queued';
    item.error = undefined;
    this.persistState();
    this.pumpQueue();
    this.emit();
  }

  public setSpeedLimit(id: string, limitBps: number): void {
    const item = this.items.get(id);
    if (!item) return;
    item.speedLimitBps = limitBps > 0 ? Math.round(limitBps) : 0;
    this.persistState();
    this.emit();
  }

  public async cancelDownload(id: string): Promise<void> {
    const item = this.items.get(id);
    if (!item) return;

    item.status = 'cancelled';
    item.speedBps = 0;
    item.etaSeconds = null;
    this.abortTransfer(id);
    await this.running.get(id);
    this.persistState();
    this.emit();
  }

  public async removeDownload(id: string, deleteFile = false): Promise<void> {
    const item = this.items.get(id);
    if (!item) return;

    if (deleteFile) {
      if (item.status !== 'completed' || !item.savePath) {
        throw new Error('Only completed downloads can be deleted from disk.');
      }
      try {
        await fs.promises.unlink(item.savePath);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('The file could not be deleted.');
      }
    }
    item.status = 'cancelled';
    this.abortTransfer(id);
    await this.running.get(id);
    this.items.delete(id);
    this.requestHeaders.delete(id);
    this.persistState();
    this.emit();
  }

  private abortTransfer(id: string): void {
    this.pendingProbes.get(id)?.abort();
    const transfer = this.active.get(id);
    if (!transfer) return;
    transfer.initialResponse?.destroy();

    if (transfer.timer) {
      clearInterval(transfer.timer);
      transfer.timer = null;
    }

    for (const ctrl of transfer.controllers) {
      try {
        ctrl.abort();
      } catch {
        // ignore
      }
    }
    transfer.controllers.clear();

    if (transfer.childProcess && transfer.childProcess.exitCode === null && transfer.childProcess.signalCode === null) {
      try {
        if (process.platform === 'win32' && transfer.childProcess.pid) {
          spawn('taskkill.exe', ['/F', '/T', '/PID', String(transfer.childProcess.pid)], {
            windowsHide: true,
            stdio: 'ignore',
          });
        } else {
          transfer.childProcess.kill('SIGKILL');
        }
      } catch {
        // ignore
      }
    }
  }

  private async cleanupTransfer(id: string): Promise<void> {
    const transfer = this.active.get(id);
    if (!transfer) return;
    this.abortTransfer(id);
    await transfer.checkpoint;
    if (transfer.fileHandle) {
      try {
        await transfer.fileHandle.close();
      } catch {
        // ignore
      }
      transfer.fileHandle = null;
    }

    this.active.delete(id);
  }

  // On a fresh download, keep the first range and pass it to the first worker.
  private async probeUrl(
    rawUrl: string,
    redirects = 0,
    extraHeaders?: Record<string, string>,
    signal?: AbortSignal,
    keepPrefix = false
  ): Promise<ProbeResult> {
    if (redirects > 8) {
      throw new Error('Too many HTTP redirects.');
    }

    return new Promise<ProbeResult>((resolve, reject) => {
      const target = new URL(rawUrl);
      const isHttps = target.protocol === 'https:';
      const mod = isHttps ? https : http;

      const req = mod.request(
        target,
        {
          method: 'GET',
          agent: isHttps ? httpsAgent : httpAgent,
          headers: {
            'User-Agent': USER_AGENT,
            Accept: '*/*',
            Range: keepPrefix ? 'bytes=0-262143' : 'bytes=0-0',
            Connection: 'keep-alive',
            ...(extraHeaders || {}),
          },
          signal,
          timeout: 10000,
        },
        (res) => {
          if (
            res.statusCode &&
            [301, 302, 303, 307, 308].includes(res.statusCode) &&
            res.headers.location
          ) {
            res.resume();
            const nextUrl = new URL(res.headers.location, rawUrl).toString();
            this.probeUrl(nextUrl, redirects + 1, headersForTarget(extraHeaders, rawUrl, nextUrl), signal, keepPrefix).then(resolve).catch(reject);
            return;
          }

          if (res.statusCode === 416) {
            res.resume();
            if (keepPrefix) {
              this.probeUrl(rawUrl, redirects, extraHeaders, signal).then(resolve, reject);
              return;
            }
            this.probeWithHeadFallback(rawUrl, redirects, extraHeaders, signal).then(resolve).catch(reject);
            return;
          }

          if (res.statusCode && res.statusCode >= 400) {
            res.resume();
            reject(new Error(`Server returned HTTP ${res.statusCode}`));
            return;
          }

          let totalBytes = 0;
          let supportsRanges = false;
          let prefixBytes: number | undefined;
          const contentRange = res.headers['content-range'];
          if (res.statusCode === 206 && contentRange) {
            const match = /^bytes 0-(\d+)\/(\d+)$/.exec(contentRange);
            if (!match || Number(match[1]) >= Number(match[2]) || Number(match[1]) > (keepPrefix ? 262143 : 0)) {
              res.destroy();
              if (keepPrefix) this.probeUrl(rawUrl, redirects, extraHeaders, signal).then(resolve, reject);
              else reject(new Error('The server returned an invalid byte range.'));
              return;
            }
            supportsRanges = true;
            totalBytes = Number(match[2]);
            if (keepPrefix) {
              prefixBytes = Number(match[1]) + 1;
              res.on('error', () => undefined);
            } else {
              res.resume();
            }
          } else {
            totalBytes = parseInt(res.headers['content-length'] || '0', 10) || 0;
            if (res.statusCode === 200) {
              // Keep the response paused until the destination file is open.
              res.on('error', () => undefined);
            } else {
              res.destroy();
            }
          }

          const fileName =
            this.extractFileNameFromDisposition(res.headers['content-disposition']) ||
            this.extractFileNameFromUrl(target);

          const etag = res.headers.etag;
          resolve({
            finalUrl: rawUrl,
            validator: etag?.startsWith('"') ? etag : undefined,
            response: res.statusCode === 200 || prefixBytes ? res : undefined,
            prefixBytes,
            contentType: res.headers['content-type'],
            totalBytes,
            supportsRanges,
            fileName,
          });
        }
      );

      req.on('timeout', () => req.destroy(new Error('Connection timed out while checking file info.')));
      req.on('error', reject);
      req.end();
    });
  }

  private async probeWithHeadFallback(
    rawUrl: string,
    redirects = 0,
    extraHeaders?: Record<string, string>,
    signal?: AbortSignal
  ): Promise<ProbeResult> {
    return new Promise<ProbeResult>((resolve, reject) => {
      const target = new URL(rawUrl);
      const isHttps = target.protocol === 'https:';
      const mod = isHttps ? https : http;

      const req = mod.request(
        target,
        {
          method: 'HEAD',
          agent: isHttps ? httpsAgent : httpAgent,
          headers: { 'User-Agent': USER_AGENT, Accept: '*/*', ...(extraHeaders || {}) },
          signal,
          timeout: 10000,
        },
        (res) => {
          res.resume();
          if (
            res.statusCode &&
            [301, 302, 303, 307, 308].includes(res.statusCode) &&
            res.headers.location &&
            redirects < 8
          ) {
            const nextUrl = new URL(res.headers.location, rawUrl).toString();
            this.probeWithHeadFallback(nextUrl, redirects + 1, headersForTarget(extraHeaders, rawUrl, nextUrl), signal).then(resolve).catch(reject);
            return;
          }
          if (res.statusCode && res.statusCode >= 400) {
            reject(new Error(`Server returned HTTP ${res.statusCode}`));
            return;
          }
          const totalBytes = parseInt(res.headers['content-length'] || '0', 10) || 0;
          const acceptRanges = String(res.headers['accept-ranges'] || '').toLowerCase();
          const supportsRanges = acceptRanges.includes('bytes');
          const fileName =
            this.extractFileNameFromDisposition(res.headers['content-disposition']) ||
            this.extractFileNameFromUrl(target);
          resolve({ finalUrl: rawUrl, totalBytes, supportsRanges, fileName });
        }
      );

      req.on('timeout', () => req.destroy(new Error('Probe timed out.')));
      req.on('error', reject);
      req.end();
    });
  }

  private extractFileNameFromDisposition(header?: string): string | null {
    if (!header) return null;
    const utf8Match = header.match(/filename\*=UTF-8''([^;\n]+)/i);
    if (utf8Match?.[1]) {
      try {
        return decodeURIComponent(utf8Match[1].trim());
      } catch {
        return utf8Match[1].trim();
      }
    }
    const stdMatch = header.match(/filename="?([^";\n]+)"?/i);
    return stdMatch?.[1]?.trim() || null;
  }

  private extractFileNameFromUrl(url: URL): string {
    const base = path.basename(url.pathname);
    if (base && base !== '/' && base.length > 0) {
      try {
        return decodeURIComponent(base);
      } catch {
        return base;
      }
    }
    return `rize-download-${Date.now()}.bin`;
  }

  private sanitizeFileName(name: string): string {
    const cleaned = name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim();
    return cleaned.length > 0 ? cleaned : `download-${Date.now()}.bin`;
  }

  private resolveUniquePath(dir: string, fileName: string): string {
    const ext = path.extname(fileName);
    const stem = path.basename(fileName, ext);
    let candidate = path.join(dir, fileName);
    let counter = 1;
    while (fs.existsSync(candidate)) {
      candidate = path.join(dir, `${stem} (${counter})${ext}`);
      counter++;
    }
    return candidate;
  }

  public async shutdown(): Promise<void> {
    this.stopping = true;
    if (this.queueTimer) clearTimeout(this.queueTimer);
    for (const [id] of this.running) {
      const item = this.items.get(id);
      if (item && (item.status === 'downloading' || item.status === 'probing')) item.status = 'queued';
      this.abortTransfer(id);
    }
    await Promise.allSettled(this.running.values());
    this.persistState();
  }
}
