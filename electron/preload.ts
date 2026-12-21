import { contextBridge, ipcRenderer } from 'electron';
import type { DownloadItem, NetworkTelemetry, RizeApi, RizeSettings } from '../shared/types';

const api: RizeApi = {
  getVersions: () => ipcRenderer.invoke('app:versions'),
  focusDownload: id => ipcRenderer.invoke('downloads:focus', id),
  setDownloadPriority: (id, priority) => ipcRenderer.invoke('downloads:priority', id, priority),
  windowMinimize: () => ipcRenderer.invoke('window:minimize'),
  windowMaximize: () => ipcRenderer.invoke('window:maximize'),
  windowClose: () => ipcRenderer.invoke('window:close'),
  isWindowMaximized: () => ipcRenderer.invoke('window:isMaximized'),

  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (partial: Partial<RizeSettings>) => ipcRenderer.invoke('settings:save', partial),
  pickDownloadFolder: () => ipcRenderer.invoke('settings:pickFolder'),

  getDownloads: () => ipcRenderer.invoke('downloads:list'),
  addDownload: (url, options) => ipcRenderer.invoke('downloads:add', url, options),
  pauseDownload: (id) => ipcRenderer.invoke('downloads:pause', id),
  resumeDownload: (id) => ipcRenderer.invoke('downloads:resume', id),
  setSpeedLimit: (id, limitBps) => ipcRenderer.invoke('downloads:limit', id, limitBps),
  cancelDownload: (id) => ipcRenderer.invoke('downloads:cancel', id),
  removeDownload: (id, deleteFile) => ipcRenderer.invoke('downloads:remove', id, deleteFile),
  openDownloadedFile: (id) => ipcRenderer.invoke('downloads:openFile', id),
  showDownloadedInFolder: (id) => ipcRenderer.invoke('downloads:showInFolder', id),
  onDownloadsUpdate: (cb) => {
    const listener = (_evt: Electron.IpcRendererEvent, items: DownloadItem[]) => cb(items);
    ipcRenderer.on('downloads:update', listener);
    return () => ipcRenderer.removeListener('downloads:update', listener);
  },

  getDnsProviders: () => ipcRenderer.invoke('dns:providers'),
  benchmarkDns: () => ipcRenderer.invoke('dns:benchmark'),
  applyDns: (primary, secondary) => ipcRenderer.invoke('dns:apply', primary, secondary),
  resetDns: () => ipcRenderer.invoke('dns:reset'),

  getSystemStatus: () => ipcRenderer.invoke('network:status'),
  applyFocusMode: (enable) => ipcRenderer.invoke('network:focusMode', enable),
  flushDnsCache: () => ipcRenderer.invoke('network:flushDns'),
  restoreNetworkDefaults: () => ipcRenderer.invoke('network:restoreDefaults'),
  relaunchAsAdmin: () => ipcRenderer.invoke('network:relaunchAdmin'),
  getNetworkProcesses: () => ipcRenderer.invoke('network:processes'),
  getPcDrives: () => ipcRenderer.invoke('system:drives'),
  stopBackgroundApps: () => ipcRenderer.invoke('network:stopBackgroundApps'),
  terminateProcess: (pid) => ipcRenderer.invoke('network:terminateProcess', pid),
  onTelemetry: (cb) => {
    const listener = (_evt: Electron.IpcRendererEvent, data: NetworkTelemetry) => cb(data);
    ipcRenderer.on('network:telemetry', listener);
    return () => ipcRenderer.removeListener('network:telemetry', listener);
  },
};

contextBridge.exposeInMainWorld('rize', api);
