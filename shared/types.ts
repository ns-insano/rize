export type PowerProfile = 'turbo' | 'balanced' | 'custom';
export type MediaFormat = 'auto' | 'mp4' | 'mp3';
export const MEDIA_QUALITIES = ['2160p', '1440p', '1080p', '720p', '480p', '360p', '240p', '144p'] as const;
export type MediaQuality = 'best' | (typeof MEDIA_QUALITIES)[number];
export interface MediaFormats {
  qualities: Exclude<MediaQuality, 'best'>[];
  mp3: boolean;
}

export type DownloadStatus =
  | 'queued'
  | 'probing'
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'error'
  | 'cancelled';

export interface SegmentState {
  id: number;
  start: number;
  end: number;
  downloaded: number;
  status: 'pending' | 'active' | 'done' | 'paused' | 'error';
}

export type DownloadStage = 'connecting' | 'formats' | 'video' | 'audio' | 'transfer' | 'merging' | 'converting';
export type QueuePriority = 'normal' | 'high';

export interface DownloadItem {
  stage?: DownloadStage;
  activeConnections?: number;
  requestedConnections?: number;
  turboFocused?: boolean;
  browserHandoffAt?: number;
  verifyBrowserResponse?: boolean;
  priority?: QueuePriority;
  resumeOnRestart?: boolean;
  validator?: string;
  requestedFileName?: string;
  id: string;
  url: string;
  finalUrl: string;
  fileName: string;
  savePath: string;
  totalBytes: number;
  downloadedBytes: number;
  speedBps: number;
  peakSpeedBps: number;
  etaSeconds: number | null;
  status: DownloadStatus;
  connections: number;
  supportsRanges: boolean;
  workSteals?: number;
  speedLimitBps?: number;
  format?: MediaFormat;
  quality?: MediaQuality;
  description?: string;
  segments: SegmentState[];
  createdAt: number;
  completedAt: number | null;
  error?: string;
}

export interface RizeSettings {
  setupCompleted: boolean;
  profile: PowerProfile;
  defaultConnections: 4 | 8 | 16 | 32;
  maxConcurrentDownloads: number;
  queuePaused?: boolean;
  queueStartAt?: number;
  downloadDir: string;
  focusModeEnabled: boolean;
  autoRetry: boolean;
  theme: 'dark' | 'light';
  accent?: 'blue' | 'teal' | 'violet';
  compactRows?: boolean;
  reduceMotion?: boolean;
  showToolbarLabels?: boolean;
}

export interface DnsProviderResult {
  id: string;
  name: string;
  primary: string;
  secondary: string;
  tagline: string;
  latencyMs: number | null;
  status: 'idle' | 'testing' | 'ok' | 'timeout';
}

export interface NetworkTelemetry {
  timestamp: number;
  rxBps: number;
  txBps: number;
  adapterName: string;
  activeDns: string[];
}

export interface NetworkProcessInfo {
  pid: number;
  name: string;
  connections: number;
  memoryMb: number;
}

export interface PcDriveInfo {
  letter: string;
  label: string;
  path: string;
  driveType: 'fixed' | 'removable' | 'network' | 'other';
  freeGb: number;
  totalGb: number;
}

export interface SystemOptimizationStatus {
  isAdmin: boolean;
  tcpAutoTuning: string;
  deliveryOptimizationRunning: boolean;
  focusModeActive: boolean;
  activeAdapter: string;
  currentDns: string[];
  lastActionMessage?: string;
}

export interface RizeVersions {
  app: string;
  availableExtension: string;
  connectedExtension?: string;
  ytDlp: string | null;
  ffmpeg: string | null;
}

export interface RizeApi {
  getVersions: () => Promise<RizeVersions>;
  // Window controls
  windowMinimize: () => Promise<void>;
  windowMaximize: () => Promise<void>;
  windowClose: () => Promise<void>;
  isWindowMaximized: () => Promise<boolean>;

  // Settings & Setup
  getSettings: () => Promise<RizeSettings>;
  saveSettings: (partial: Partial<RizeSettings>) => Promise<RizeSettings>;
  pickDownloadFolder: () => Promise<string | null>;

  // Downloads
  getDownloads: () => Promise<DownloadItem[]>;
  addDownload: (
    url: string,
    options?: {
      connections?: number;
      saveDir?: string;
      fileName?: string;
      format?: MediaFormat;
      quality?: MediaQuality;
      description?: string;
      startPaused?: boolean;
    }
  ) => Promise<DownloadItem>;
  pauseDownload: (id: string) => Promise<void>;
  resumeDownload: (id: string) => Promise<void>;
  focusDownload: (id: string | null) => Promise<void>;
  setDownloadPriority: (id: string, priority: QueuePriority) => Promise<void>;
  setSpeedLimit: (id: string, limitBps: number) => Promise<void>;
  cancelDownload: (id: string) => Promise<void>;
  removeDownload: (id: string, deleteFile?: boolean) => Promise<void>;
  openDownloadedFile: (id: string) => Promise<{ ok: boolean; error?: string }>;
  showDownloadedInFolder: (id: string) => Promise<{ ok: boolean; error?: string }>;
  onDownloadsUpdate: (cb: (items: DownloadItem[]) => void) => () => void;

  // DNS Optimizer
  getDnsProviders: () => Promise<DnsProviderResult[]>;
  benchmarkDns: () => Promise<DnsProviderResult[]>;
  applyDns: (primary: string, secondary: string) => Promise<{ ok: boolean; message: string }>;
  resetDns: () => Promise<{ ok: boolean; message: string }>;

  // Network & Focus Mode Optimizer
  getSystemStatus: () => Promise<SystemOptimizationStatus>;
  applyFocusMode: (enable: boolean) => Promise<{ ok: boolean; message: string; status: SystemOptimizationStatus }>;
  flushDnsCache: () => Promise<{ ok: boolean; message: string }>;
  restoreNetworkDefaults: () => Promise<{ ok: boolean; message: string; status: SystemOptimizationStatus }>;
  relaunchAsAdmin: () => Promise<boolean>;
  getNetworkProcesses: () => Promise<NetworkProcessInfo[]>;
  getPcDrives: () => Promise<PcDriveInfo[]>;
  stopBackgroundApps: () => Promise<{ ok: boolean; message: string; stopped: string[] }>;
  terminateProcess: (pid: number) => Promise<{ ok: boolean; message: string }>;
  onTelemetry: (cb: (data: NetworkTelemetry) => void) => () => void;
}
