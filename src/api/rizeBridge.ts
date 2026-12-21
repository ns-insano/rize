import type { DownloadItem, NetworkTelemetry, RizeApi, RizeSettings } from '../../shared/types';

async function apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

function createHttpBridge(): RizeApi {
  let eventSource: EventSource | null = null;
  const downloadListeners = new Set<(items: DownloadItem[]) => void>();
  const telemetryListeners = new Set<(data: NetworkTelemetry) => void>();

  const ensureEvents = () => {
    if (eventSource) return;
    eventSource = new EventSource('/api/events');
    eventSource.addEventListener('downloads', (ev) => {
      const parsed = JSON.parse((ev as MessageEvent).data) as DownloadItem[];
      downloadListeners.forEach((cb) => cb(parsed));
    });
    eventSource.addEventListener('telemetry', (ev) => {
      const parsed = JSON.parse((ev as MessageEvent).data) as NetworkTelemetry;
      telemetryListeners.forEach((cb) => cb(parsed));
    });
  };

  return {
    getVersions: () => apiFetch('/api/versions'),
    focusDownload: async id => {
      await apiFetch('/api/downloads/focus', { method: 'POST', body: JSON.stringify({ id }) });
    },
    setDownloadPriority: async (id, priority) => {
      await apiFetch('/api/downloads/priority', { method: 'POST', body: JSON.stringify({ id, priority }) });
    },
    windowMinimize: async () => undefined,
    windowMaximize: async () => undefined,
    windowClose: async () => {
      window.close();
    },
    isWindowMaximized: async () => false,

    getSettings: () => apiFetch<RizeSettings>('/api/settings'),
    saveSettings: (partial) =>
      apiFetch<RizeSettings>('/api/settings', { method: 'POST', body: JSON.stringify(partial) }),
    pickDownloadFolder: async () => {
      const res = await apiFetch<{ path: string | null }>('/api/system/pick-folder', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      return res.path;
    },

    getDownloads: () => apiFetch<DownloadItem[]>('/api/downloads'),
    addDownload: (url, options) =>
      apiFetch<DownloadItem>('/api/downloads/add', {
        method: 'POST',
        body: JSON.stringify({ url, ...options }),
      }),
    pauseDownload: async (id) => {
      await apiFetch('/api/downloads/pause', { method: 'POST', body: JSON.stringify({ id }) });
    },
    resumeDownload: async (id) => {
      await apiFetch('/api/downloads/resume', { method: 'POST', body: JSON.stringify({ id }) });
    },
    setSpeedLimit: async (id, limitBps) => {
      await apiFetch('/api/downloads/limit', {
        method: 'POST',
        body: JSON.stringify({ id, limitBps }),
      });
    },
    cancelDownload: async (id) => {
      await apiFetch('/api/downloads/cancel', { method: 'POST', body: JSON.stringify({ id }) });
    },
    removeDownload: async (id, deleteFile) => {
      await apiFetch('/api/downloads/remove', {
        method: 'POST',
        body: JSON.stringify({ id, deleteFile }),
      });
    },
    openDownloadedFile: (id) =>
      apiFetch<{ ok: boolean; error?: string }>('/api/downloads/open', {
        method: 'POST',
        body: JSON.stringify({ id }),
      }),
    showDownloadedInFolder: (id) =>
      apiFetch<{ ok: boolean; error?: string }>('/api/downloads/folder', { method: 'POST', body: JSON.stringify({ id }) }),
    onDownloadsUpdate: (cb) => {
      ensureEvents();
      downloadListeners.add(cb);
      return () => downloadListeners.delete(cb);
    },

    getDnsProviders: () => apiFetch('/api/dns/providers'),
    benchmarkDns: () => apiFetch('/api/dns/benchmark', { method: 'POST' }),
    applyDns: (primary, secondary) =>
      apiFetch('/api/dns/apply', { method: 'POST', body: JSON.stringify({ primary, secondary }) }),
    resetDns: () => apiFetch('/api/dns/reset', { method: 'POST' }),

    getSystemStatus: () => apiFetch('/api/network/status'),
    applyFocusMode: (enable) =>
      apiFetch('/api/network/focus', { method: 'POST', body: JSON.stringify({ enable }) }),
    flushDnsCache: () => apiFetch('/api/network/flush-dns', { method: 'POST' }),
    restoreNetworkDefaults: () => apiFetch('/api/network/restore', { method: 'POST' }),
    relaunchAsAdmin: async () => false,
    getNetworkProcesses: () => apiFetch('/api/network/processes'),
    getPcDrives: () => apiFetch('/api/system/drives'),
    stopBackgroundApps: () => apiFetch('/api/network/free-bandwidth', { method: 'POST' }),
    terminateProcess: (pid) =>
      apiFetch('/api/network/terminate', { method: 'POST', body: JSON.stringify({ pid }) }),
    onTelemetry: (cb) => {
      ensureEvents();
      telemetryListeners.add(cb);
      return () => telemetryListeners.delete(cb);
    },
  };
}

let cachedBridge: RizeApi | null = null;

export function getRizeApi(): RizeApi {
  if (window.rize) return window.rize;
  if (!cachedBridge) cachedBridge = createHttpBridge();
  return cachedBridge;
}
