import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, ListStart, ListEnd, Minus, Square, X } from 'lucide-react';
import type {
  DownloadItem,
  NetworkTelemetry,
  PcDriveInfo,
  RizeSettings,
  SystemOptimizationStatus,
} from '../shared/types';
import { version as appVersion } from '../package.json';
import { getRizeApi } from './api/rizeBridge';
import { canPlayFile } from './utils/downloadActions';
import { formatSpeed } from './utils/format';
import { RizeLogo } from './components/RizeLogo';
import { TurboIcon } from './components/TurboIcon';
import {
  IconAddUrl,
  IconClearDone,
  IconDelete,
  IconOptions,
  IconResume,
  IconStop,
  IconStopAll,
} from './components/ToolbarIcons';
import { DownloadsView, type CategorySelection } from './components/DownloadsView';
import { ConfigDialog, type ConfigTab } from './components/ConfigDialog';
import { QueueDialog } from './components/QueueDialog';
import { VersionsDialog } from './components/VersionsDialog';
import { HelpDialog, type HelpTopic } from './components/HelpDialog';
import { ExtensionModal } from './components/ExtensionModal';
import { AddUrlModal } from './components/AddUrlModal';
import { DeleteDownloadsDialog } from './components/DeleteDownloadsDialog';
import { DownloadInfoModal } from './components/DownloadInfoModal';
import { DownloadProgressModal, type CompletionOptions } from './components/DownloadProgressModal';
import { BatchDownloadModal } from './components/BatchDownloadModal';
import { FolderPickerModal } from './components/FolderPickerModal';
import type { MediaFormat, MediaQuality } from '../shared/types';

const MENU_ORDER = ['tasks', 'file', 'downloads', 'view', 'help'] as const;
type OpenMenu = (typeof MENU_ORDER)[number] | null;

type ContextMenuState =
  | { kind: 'row'; x: number; y: number; item: DownloadItem }
  | { kind: 'turbo'; x: number; y: number }
  | null;

const FALLBACK_SETTINGS: RizeSettings = {
  setupCompleted: true,
  profile: 'turbo',
  defaultConnections: 16,
  maxConcurrentDownloads: 3,
  downloadDir: 'Downloads\\Rize',
  focusModeEnabled: false,
  autoRetry: true,
  theme: 'dark',
};

export default function App() {
  const [category, setCategory] = useState<CategorySelection>({ scope: 'all', fileType: 'any' });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showCategories, setShowCategories] = useState(true);
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showFindBar, setShowFindBar] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [configTab, setConfigTab] = useState<ConfigTab | null>(null);
  const [showQueue, setShowQueue] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [queueSaving, setQueueSaving] = useState(false);
  const [helpTopic, setHelpTopic] = useState<HelpTopic | null>(null);
  const [showExtModal, setShowExtModal] = useState(false);
  const [showAddUrl, setShowAddUrl] = useState(false);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [pendingInfo, setPendingInfo] = useState<{ url: string; format: MediaFormat; quality?: MediaQuality } | null>(null);
  const completionActions = useRef(new Map<string, CompletionOptions>());
  const [deleteTargets, setDeleteTargets] = useState<DownloadItem[]>([]);
  const browserNotices = useRef(new Set<string>());
  const [progressId, setProgressId] = useState<string | null>(null);
  const [folderPicker, setFolderPicker] = useState<{
    initialDir: string;
    resolve: (dir: string | null) => void;
  } | null>(null);

  const openFastFolderPicker = (initialDir?: string): Promise<string | null> => {
    return new Promise((resolve) => {
      setFolderPicker({ initialDir: initialDir || settings.downloadDir, resolve });
    });
  };

  const [settings, setSettings] = useState<RizeSettings>(FALLBACK_SETTINGS);
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [drives, setDrives] = useState<PcDriveInfo[]>([]);
  const [telemetryHistory, setTelemetryHistory] = useState<NetworkTelemetry[]>([]);
  const [turboRequest, setTurboRequest] = useState<boolean | null>(null);
  const turboInFlight = useRef(false);
  const [systemStatus, setSystemStatus] = useState<SystemOptimizationStatus | null>(null);

  const menuBarRef = useRef<HTMLDivElement | null>(null);
  const ctxMenuRef = useRef<HTMLDivElement | null>(null);
  const api = useMemo(() => getRizeApi(), []);
  const isElectron = Boolean(window.rize);

  const flashStatus = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const refreshSystemStatus = async () => {
    const status = await api.getSystemStatus();
    setSystemStatus(status);
  };

  useEffect(() => {
    api.getSettings().then((s) => {
      setSettings(s);
      document.documentElement.setAttribute('data-theme', s.theme);
    });

    api.getDownloads().then(setDownloads);
    api.getPcDrives().then(setDrives).catch(() => undefined);
    refreshSystemStatus();

    const unsubDownloads = api.onDownloadsUpdate(setDownloads);
    const unsubTelemetry = api.onTelemetry((point) => {
      setTelemetryHistory((prev) => [...prev.slice(-59), point]);
    });

    return () => {
      unsubDownloads();
      unsubTelemetry();
    };
  }, [api]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    const root = document.documentElement.dataset;
    root.accent = settings.accent ?? 'blue';
    root.density = settings.compactRows ? 'compact' : 'regular';
    root.motion = settings.reduceMotion ? 'reduced' : 'system';
    root.labels = settings.showToolbarLabels === false ? 'hidden' : 'visible';
  }, [settings.theme, settings.accent, settings.compactRows, settings.reduceMotion, settings.showToolbarLabels]);

  // Block browser Inspect/Reload context menu globally (except inside text inputs)
  useEffect(() => {
    const onGlobalContext = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      e.preventDefault();
    };
    window.addEventListener('contextmenu', onGlobalContext);
    return () => window.removeEventListener('contextmenu', onGlobalContext);
  }, []);

  // Close menus on outside click
  useEffect(() => {
    if (!openMenu && !ctxMenu) return;
    const onDocClick = (e: MouseEvent) => {
      if (openMenu && menuBarRef.current && !menuBarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
      if (ctxMenu && ctxMenuRef.current && !ctxMenuRef.current.contains(e.target as Node)) {
        setCtxMenu(null);
      }
    };
    window.addEventListener('mousedown', onDocClick);
    return () => window.removeEventListener('mousedown', onDocClick);
  }, [openMenu, ctxMenu]);

  const visibleDownloads = useMemo(() => {
    if (!searchQuery.trim()) return downloads;
    const q = searchQuery.toLowerCase();
    return downloads.filter((d) => d.fileName.toLowerCase().includes(q));
  }, [downloads, searchQuery]);

  const selectedDownloads = useMemo(
    () => downloads.filter((d) => selectedIds.includes(d.id)),
    [downloads, selectedIds]
  );

  const progressItem = useMemo(
    () => (progressId ? downloads.find((d) => d.id === progressId) || null : null),
    [downloads, progressId]
  );

  useEffect(() => {
    const received = downloads.find(item => item.browserHandoffAt
      && Date.now() - item.browserHandoffAt < 8000 && !browserNotices.current.has(item.id));
    if (!received) return;
    browserNotices.current.add(received.id);
    if (!progressId && !showAddUrl && !pendingInfo && !configTab && !showQueue && !showBatchModal
      && !folderPicker && !deleteTargets.length && !showExtModal && !helpTopic && !showVersions) {
      setSelectedIds([received.id]);
      setProgressId(received.id);
    }
  }, [downloads, progressId, showAddUrl, pendingInfo, configTab, showQueue, showBatchModal,
    folderPicker, deleteTargets, showExtModal, helpTopic, showVersions]);

  const selectedDownload = selectedDownloads[selectedDownloads.length - 1] || null;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        if (ctxMenu) setCtxMenu(null);
        else if (openMenu) setOpenMenu(null);
        else if (folderPicker) {
          folderPicker.resolve(null);
          setFolderPicker(null);
        } else if (progressId) setProgressId(null);
        else if (pendingInfo) setPendingInfo(null);
        else if (showBatchModal) setShowBatchModal(false);
        else if (showFindBar) {
          setShowFindBar(false);
          setSearchQuery('');
        } else if (showAddUrl) setShowAddUrl(false);
        else if (showQueue) setShowQueue(false);
        else if (showVersions) setShowVersions(false);
        else if (helpTopic) setHelpTopic(null);
        else if (showExtModal) setShowExtModal(false);
        else if (configTab) setConfigTab(null);
      }
      if (e.key === 'F1') {
        e.preventDefault();
        if (!folderPicker && !progressId && !pendingInfo && !showBatchModal && !showAddUrl && !showExtModal && !configTab && !showQueue && !showVersions && !deleteTargets.length) {
          setOpenMenu(null);
          setHelpTopic('guide');
        }
        return;
      }
      if (showQueue || showVersions || helpTopic || openMenu || ctxMenu || deleteTargets.length) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setShowFindBar(true);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setShowAddUrl(true);
      }
      // ListView keyboard shortcuts when no dialog/input is focused
      const activeEl = document.activeElement?.tagName;
      const inInput = activeEl === 'INPUT' || activeEl === 'TEXTAREA' || activeEl === 'SELECT';
      if (!inInput && !showAddUrl && !showExtModal && !configTab && !pendingInfo && !progressId && !showBatchModal) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
          e.preventDefault();
          setSelectedIds(visibleDownloads.map((d) => d.id));
        } else if (e.key === 'Delete' && selectedDownloads.length > 0) {
          e.preventDefault();
          Promise.all(selectedDownloads.map((d) => api.removeDownload(d.id, false))).then(() =>
            setSelectedIds([])
          );
        } else if (e.key === 'Enter' && selectedDownload) {
          e.preventDefault();
          if (selectedDownload.status === 'completed') {
            void handleOpenDownloadedFile(selectedDownload.id);
          } else setProgressId(selectedDownload.id);
        } else if (e.key === ' ' && selectedDownload) {
          e.preventDefault();
          if (selectedDownload.status === 'downloading') api.pauseDownload(selectedDownload.id);
          else if (selectedDownload.status === 'paused' || selectedDownload.status === 'error') {
            api.resumeDownload(selectedDownload.id);
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ctxMenu, openMenu, showQueue, showVersions, helpTopic, deleteTargets, folderPicker, showFindBar, showAddUrl, showExtModal, configTab, pendingInfo, progressId, showBatchModal, visibleDownloads, selectedDownloads, selectedDownload, api]);

  // Start a download when a link is pasted outside a text field.
  useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (showAddUrl || pendingInfo || showBatchModal || configTab || showQueue || showVersions || helpTopic || deleteTargets.length) return;
      const text = e.clipboardData?.getData('text')?.trim() || '';
      if (!/^https?:\/\/\S+/i.test(text)) return;
      e.preventDefault();
      flashStatus('Starting download…');
      try {
        const item = await api.addDownload(text, {
          connections: settings.defaultConnections,
          saveDir: settings.downloadDir,
        });
        setDownloads(items => items.some(entry => entry.id === item.id) ? items : [item, ...items]);
        setSelectedIds([item.id]);
        setProgressId(item.id);
      } catch (err) {
        flashStatus(err instanceof Error ? err.message : 'Failed to start download');
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [showAddUrl, pendingInfo, showBatchModal, configTab, showQueue, showVersions, helpTopic, deleteTargets, settings.defaultConnections, settings.downloadDir, api, flashStatus]);


  const hasActiveDownloads = useMemo(
    () => downloads.some((d) => d.status === 'downloading' || d.status === 'probing'),
    [downloads]
  );

  const hasCompletedDownloads = useMemo(
    () => downloads.some((d) => d.status === 'completed'),
    [downloads]
  );

  const latestTelemetry = telemetryHistory[telemetryHistory.length - 1];

  const handleSaveSettings = async (partial: Partial<RizeSettings>) => {
    const updated = await api.saveSettings(partial);
    setSettings(updated);
    if (partial.focusModeEnabled !== undefined && partial.focusModeEnabled !== settings.focusModeEnabled) await refreshSystemStatus();
  };

  const performFileAction = async (id: string, action: 'open' | 'folder') => {
    const result = await (action === 'open' ? api.openDownloadedFile(id) : api.showDownloadedInFolder(id));
    if (!result.ok) throw new Error(result.error || 'Windows could not open the download.');
  };

  const queuePaused = Boolean(settings.queuePaused && (!settings.queueStartAt || settings.queueStartAt > Date.now()));
  const waitingDownloads = downloads.filter(item => item.status === 'queued').length;
  const focusedDownload = downloads.find(item => item.turboFocused);
  const liveDownloads = downloads.filter(item => item.status === 'downloading');
  const turboConnectionLimit = systemStatus?.focusModeActive ? 32 : settings.defaultConnections;
  const turboTooltip = [
    `New file downloads: up to ${turboConnectionLimit} connections`,
    ...(liveDownloads.length ? liveDownloads.slice(0, 4).map(item =>
      `${item.fileName}: ${formatSpeed(item.speedBps)}${typeof item.activeConnections === 'number' ? ' · ' + item.activeConnections + ' active' : ''}`
    ) : ['No active transfers']),
    ...(focusedDownload ? ['Focused: ' + focusedDownload.fileName, 'Click to end focus.']
      : selectedDownload && !['completed', 'cancelled'].includes(selectedDownload.status) && !queuePaused
        ? ['Click to focus the selected download.'] : []),
    'Right-click to focus a download or change connection options.',
  ].join('\n');

  const toggleQueue = async () => {
    if (queueSaving) return;
    setQueueSaving(true);
    try {
      await handleSaveSettings({ queuePaused: !queuePaused, queueStartAt: 0 });
      flashStatus(queuePaused ? 'Queue started' : 'Queue paused');
    } catch (error) {
      flashStatus(error instanceof Error ? error.message : 'The queue could not be updated.');
    } finally {
      setQueueSaving(false);
    }
  };

  const handleFileAction = async (id: string, action: 'open' | 'folder') => {
    try {
      await performFileAction(id, action);
    } catch (error) {
      flashStatus(error instanceof Error ? error.message : 'Windows could not open the download.');
    }
  };

  useEffect(() => {
    for (const [id, options] of completionActions.current) {
      const item = downloads.find(download => download.id === id);
      if (!item || item.status === 'cancelled') {
        completionActions.current.delete(id);
        continue;
      }
      if (item.status !== 'completed') continue;
      completionActions.current.delete(id);
      if (options.closeDialog) setProgressId(current => current === id ? null : current);
      if (options.openFile) void handleFileAction(id, 'open');
      if (options.openFolder) void handleFileAction(id, 'folder');
    }
  }, [downloads]);

  const handleOpenDownloadedFile = (id: string) => handleFileAction(id, 'open');
  const handleOpenDownloadFolder = (id: string) => handleFileAction(id, 'folder');

  const handleToggleFocus = async (enable: boolean): Promise<string> => {
    if (turboInFlight.current) return 'Turbo mode is being updated.';
    turboInFlight.current = true;
    setTurboRequest(enable);
    try {
      const res = await api.applyFocusMode(enable);
      setSettings(previous => ({ ...previous, focusModeEnabled: res.status.focusModeActive }));
      setSystemStatus(res.status);
      flashStatus(res.message);
      return res.message;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not change Turbo mode.';
      flashStatus(message);
      return message;
    } finally {
      turboInFlight.current = false;
      setTurboRequest(null);
    }
  };

  const handleToolbarTurbo = async () => {
    if (turboInFlight.current) return;
    if (!focusedDownload && (!selectedDownload || ['completed', 'cancelled'].includes(selectedDownload.status) || queuePaused)) {
      await handleToggleFocus(!systemStatus?.focusModeActive);
      return;
    }

    turboInFlight.current = true;
    setTurboRequest(!focusedDownload);
    try {
      await api.focusDownload(focusedDownload ? null : selectedDownload?.id ?? null);
      flashStatus(focusedDownload ? 'Normal queue restored' : 'Selected download has priority');
    } finally {
      turboInFlight.current = false;
      setTurboRequest(null);
    }
  };

  const handleStopAll = async () => {
    await handleSaveSettings({ queuePaused: true, queueStartAt: 0 });
    flashStatus('Queue paused');
  };

  const handleDeleteCompleted = async () => {
    for (const d of downloads) {
      if (d.status === 'completed') {
        await api.removeDownload(d.id, false);
      }
    }
  };

  const handleSpeedTest = async () => {
    const item = await api.addDownload('https://speed.cloudflare.com/__down?bytes=26214400', {
      connections: settings.defaultConnections,
      fileName: 'Cloudflare-25MB-SpeedTest.bin',
    });
    setSelectedIds([item.id]);
    setProgressId(item.id);
  };

  const handlePasteFromClipboard = async () => {
    setOpenMenu(null);
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (/^https?:\/\//i.test(text)) {
        const item = await api.addDownload(text, { connections: settings.defaultConnections });
        setSelectedIds([item.id]);
      } else {
        setShowAddUrl(true);
      }
    } catch {
      setShowAddUrl(true);
    }
  };

  useLayoutEffect(() => {
    if (!ctxMenu || !ctxMenuRef.current) return;
    const menu = ctxMenuRef.current;
    const fitMenu = () => {
      menu.style.left = `${Math.max(6, Math.min(ctxMenu.x, window.innerWidth - menu.offsetWidth - 6))}px`;
      menu.style.top = `${Math.max(6, Math.min(ctxMenu.y, window.innerHeight - menu.offsetHeight - 6))}px`;
    };
    fitMenu();
    window.addEventListener('resize', fitMenu);
    return () => window.removeEventListener('resize', fitMenu);
  }, [ctxMenu]);

  const openClampedMenu = (menu: ContextMenuState) => {
    setOpenMenu(null);
    setCtxMenu(menu);
  };

  const menuFocus = useRef<'first' | 'last' | null>(null);

  useLayoutEffect(() => {
    if (!openMenu || !menuFocus.current) return;
    const entries = menuBarRef.current?.querySelectorAll<HTMLButtonElement>('.win-dropdown-item:not(:disabled)');
    const index = menuFocus.current === 'last' ? (entries?.length ?? 0) - 1 : 0;
    entries?.[index]?.focus();
    menuFocus.current = null;
  }, [openMenu]);

  const handleMenuKeys = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const trigger = target.closest<HTMLButtonElement>('[data-menu-id]');
    const current = MENU_ORDER.find(id => id === (openMenu ?? trigger?.dataset.menuId));
    if (!current) return;
    const findTrigger = (id: string) => menuBarRef.current?.querySelector<HTMLButtonElement>(`[data-menu-id="${id}"]`);
    const entries = Array.from(menuBarRef.current?.querySelectorAll<HTMLButtonElement>('.win-dropdown-item:not(:disabled)') ?? []);
    const index = entries.findIndex(entry => entry === target);
    let next: HTMLButtonElement | undefined;

    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        const reverse = event.key === 'ArrowUp';
        if (!openMenu) {
          menuFocus.current = reverse ? 'last' : 'first';
          setOpenMenu(current);
        } else {
          next = entries[index === -1
            ? reverse ? entries.length - 1 : 0
            : (index + (reverse ? -1 : 1) + entries.length) % entries.length];
        }
        break;
      }
      case 'ArrowLeft':
      case 'ArrowRight': {
        const delta = event.key === 'ArrowLeft' ? -1 : 1;
        const id = MENU_ORDER[(MENU_ORDER.indexOf(current) + delta + MENU_ORDER.length) % MENU_ORDER.length];
        findTrigger(id)?.focus();
        if (openMenu) {
          menuFocus.current = 'first';
          setOpenMenu(id);
        }
        break;
      }
      case 'Home': next = entries[0]; break;
      case 'End': next = entries.at(-1); break;
      case 'Escape':
        if (!openMenu) return;
        setOpenMenu(null);
        findTrigger(current)?.focus();
        break;
      case 'Tab':
        if (openMenu) setOpenMenu(null);
        return;
      default: return;
    }
    event.preventDefault();
    next?.focus();
  };

  const runMenuAction = (fn: () => void | Promise<unknown>) => {
    setOpenMenu(null);
    setCtxMenu(null);
    void Promise.resolve().then(fn).catch(error => {
      flashStatus(error instanceof Error ? error.message : 'The action could not be completed.');
    });
  };

  return (
    <div
      className="win-shell"
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        const dropped = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain') || '').trim();
        const firstLine = dropped.split(/\r?\n/).find((l) => /^https?:\/\//i.test(l.trim()));
        if (firstLine) {
          setPendingInfo({ url: firstLine.trim(), format: 'auto' });
        }
      }}
    >
      {isElectron && (
        <header className="win-titlebar">
          <div className="win-titlebar-left">
            <RizeLogo size={16} />
            <span>Rize Download Accelerator · Beta</span>
          </div>
          <div className="win-titlebar-btns">
            <button type="button" className="win-ctrl" aria-label="Minimize" onClick={() => api.windowMinimize()}>
              <Minus size={12} aria-hidden="true" />
            </button>
            <button type="button" className="win-ctrl" aria-label="Maximize" onClick={() => api.windowMaximize()}>
              <Square size={10} aria-hidden="true" />
            </button>
            <button type="button" className="win-ctrl close" aria-label="Close" onClick={() => api.windowClose()}>
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        </header>
      )}

      {/* Main menu */}
      <div className="win-menubar" ref={menuBarRef}>
        <div className="win-menubar-left" role="menubar" aria-label="Rize menu" onKeyDown={handleMenuKeys}>
        <div className="win-menu-anchor">
          <button
            type="button"
            className={`win-menu-item ${openMenu === 'tasks' ? 'active' : ''}`}
            data-menu-id="tasks"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'tasks'}
            onMouseEnter={() => openMenu && setOpenMenu('tasks')}
            onClick={event => {
              if (event.detail === 0 && openMenu !== 'tasks') menuFocus.current = 'first';
              setOpenMenu(openMenu === 'tasks' ? null : 'tasks');
            }}
          >
            <u>T</u>asks
          </button>
          {openMenu === 'tasks' && (
            <div className="win-dropdown" role="menu">
              <button type="button" className="win-dropdown-item" role="menuitem" tabIndex={-1} onClick={() => runMenuAction(() => setShowAddUrl(true))}>
                Add URL… <kbd>Ctrl+N</kbd>
              </button>
              <button type="button" className="win-dropdown-item" role="menuitem" tabIndex={-1} onClick={() => runMenuAction(() => setShowBatchModal(true))}>
                Add batch…
              </button>
              <button type="button" className="win-dropdown-item" role="menuitem" tabIndex={-1} onClick={handlePasteFromClipboard}>
                Download from clipboard <kbd>Ctrl+V</kbd>
              </button>
              <div className="win-dropdown-sep" role="separator" />
              <button type="button" className="win-dropdown-item" role="menuitem" tabIndex={-1} onClick={() => runMenuAction(handleSpeedTest)}>
                Test download speed (25 MB)
              </button>
              <div className="win-dropdown-sep" role="separator" />
              <button
                type="button"
                className="win-dropdown-item" role="menuitem" tabIndex={-1}
                onClick={() => runMenuAction(() => handleToggleFocus(!(systemStatus?.focusModeActive ?? false)))}
              >
                {systemStatus?.focusModeActive ? 'Disable Turbo Mode' : 'Enable Turbo Mode'}
              </button>
              {isElectron && <>
                <div className="win-dropdown-sep" role="separator" />
                <button type="button" className="win-dropdown-item" role="menuitem" tabIndex={-1} onClick={() => runMenuAction(() => api.windowClose())}>
                  Exit
                </button>
              </>}
            </div>
          )}
        </div>

        <div className="win-menu-anchor">
          <button
            type="button"
            className={`win-menu-item ${openMenu === 'file' ? 'active' : ''}`}
            data-menu-id="file"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'file'}
            onMouseEnter={() => openMenu && setOpenMenu('file')}
            onClick={event => {
              if (event.detail === 0 && openMenu !== 'file') menuFocus.current = 'first';
              setOpenMenu(openMenu === 'file' ? null : 'file');
            }}
          >
            <u>F</u>ile
          </button>
          {openMenu === 'file' && (
            <div className="win-dropdown" role="menu">
              <button
                type="button"
                className="win-dropdown-item" role="menuitem" tabIndex={-1}
                disabled={!selectedDownload || selectedDownload.status !== 'completed'}
                onClick={() => runMenuAction(() => selectedDownload && handleOpenDownloadedFile(selectedDownload.id))}
              >
                Open <kbd>Enter</kbd>
              </button>
              <button
                type="button"
                className="win-dropdown-item" role="menuitem" tabIndex={-1}
                disabled={!selectedDownload || selectedDownload.status !== 'completed'}
                onClick={() => runMenuAction(() => selectedDownload && handleOpenDownloadFolder(selectedDownload.id))}
              >
                Open folder
              </button>
              <div className="win-dropdown-sep" role="separator" />
              <button
                type="button"
                className="win-dropdown-item" role="menuitem" tabIndex={-1}
                disabled={selectedDownloads.length === 0}
                onClick={() =>
                  runMenuAction(async () => {
                    for (const d of selectedDownloads) {
                      await api.removeDownload(d.id, false);
                    }
                    setSelectedIds([]);
                  })
                }
              >
                Remove from list <kbd>Delete</kbd>
              </button>
            </div>
          )}
        </div>

        <div className="win-menu-anchor">
          <button
            type="button"
            className={`win-menu-item ${openMenu === 'downloads' ? 'active' : ''}`}
            data-menu-id="downloads"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'downloads'}
            onMouseEnter={() => openMenu && setOpenMenu('downloads')}
            onClick={event => {
              if (event.detail === 0 && openMenu !== 'downloads') menuFocus.current = 'first';
              setOpenMenu(openMenu === 'downloads' ? null : 'downloads');
            }}
          >
            <u>D</u>ownloads
          </button>
          {openMenu === 'downloads' && (
            <div className="win-dropdown" role="menu">
              <button
                type="button"
                className="win-dropdown-item" role="menuitem" tabIndex={-1}
                disabled={!hasActiveDownloads}
                onClick={() => runMenuAction(handleStopAll)}
              >
                Stop All
              </button>
              <button
                type="button"
                className="win-dropdown-item" role="menuitem" tabIndex={-1}
                disabled={!hasCompletedDownloads}
                onClick={() => runMenuAction(handleDeleteCompleted)}
              >
                Clear completed downloads
              </button>
              <div className="win-dropdown-sep" role="separator" />
              <button type="button" className="win-dropdown-item" role="menuitem" tabIndex={-1} onClick={() => runMenuAction(() => setShowFindBar(true))}>
                Find… <kbd>Ctrl+F</kbd>
              </button>
              <div className="win-dropdown-sep" role="separator" />
              <button type="button" className="win-dropdown-item" role="menuitem" tabIndex={-1}
                disabled={queueSaving} onClick={() => runMenuAction(toggleQueue)}>
                {queuePaused ? 'Start queue' : 'Pause queue'}
              </button>
              <button type="button" className="win-dropdown-item" role="menuitem" tabIndex={-1}
                onClick={() => runMenuAction(() => setShowQueue(true))}>
                Configure queue…
              </button>
            </div>
          )}
        </div>

        <div className="win-menu-anchor">
          <button
            type="button"
            className={`win-menu-item ${openMenu === 'view' ? 'active' : ''}`}
            data-menu-id="view"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'view'}
            onMouseEnter={() => openMenu && setOpenMenu('view')}
            onClick={event => {
              if (event.detail === 0 && openMenu !== 'view') menuFocus.current = 'first';
              setOpenMenu(openMenu === 'view' ? null : 'view');
            }}
          >
            <u>V</u>iew
          </button>
          {openMenu === 'view' && (
            <div className="win-dropdown" role="menu">
              <button
                type="button"
                className="win-dropdown-item" role="menuitem" tabIndex={-1}
                onClick={() => runMenuAction(() => setShowCategories((v) => !v))}
              >
                {showCategories ? 'Hide Categories' : 'Show Categories'}
              </button>
              <div className="win-dropdown-sep" role="separator" />
              <button
                type="button"
                className="win-dropdown-item" role="menuitem" tabIndex={-1}
                onClick={() => runMenuAction(() => handleSaveSettings({ theme: 'dark' }))}
              >
                Dark Theme {settings.theme === 'dark' ? '✓' : ''}
              </button>
              <button
                type="button"
                className="win-dropdown-item" role="menuitem" tabIndex={-1}
                onClick={() => runMenuAction(() => handleSaveSettings({ theme: 'light' }))}
              >
                Light Theme {settings.theme === 'light' ? '✓' : ''}
              </button>
            </div>
          )}
        </div>

        <div className="win-menu-anchor">
          <button
            type="button"
            className={`win-menu-item ${openMenu === 'help' ? 'active' : ''}`}
            data-menu-id="help"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'help'}
            onMouseEnter={() => openMenu && setOpenMenu('help')}
            onClick={event => {
              if (event.detail === 0 && openMenu !== 'help') menuFocus.current = 'first';
              setOpenMenu(openMenu === 'help' ? null : 'help');
            }}
          >
            <u>H</u>elp
          </button>
          {openMenu === 'help' && (
            <div className="win-dropdown" role="menu" aria-label="Help">
              <button type="button" className="win-dropdown-item" role="menuitem" tabIndex={-1} onClick={() => runMenuAction(() => setHelpTopic('guide'))}>
                Help contents <kbd>F1</kbd>
              </button>
              <button type="button" className="win-dropdown-item" role="menuitem" tabIndex={-1} onClick={() => runMenuAction(() => setHelpTopic('shortcuts'))}>
                Keyboard shortcuts
              </button>
              <div className="win-dropdown-sep" role="separator" />
              <button type="button" className="win-dropdown-item" role="menuitem" tabIndex={-1} onClick={() => runMenuAction(() => setShowExtModal(true))}>
                Browser extension…
              </button>
              <div className="win-dropdown-sep" role="separator" />
              <button type="button" className="win-dropdown-item" role="menuitem" tabIndex={-1} onClick={() => runMenuAction(() => setHelpTopic('about'))}>
                About Rize
              </button>
              <button type="button" className="win-dropdown-item" role="menuitem" tabIndex={-1}
                onClick={() => runMenuAction(() => setShowVersions(true))}>
                Versions…
              </button>
            </div>
          )}
        </div>
        </div>

      </div>

      {/* Main download actions */}
      <div className="win-toolbar" role="toolbar" aria-label="Download actions">
        <button
          type="button"
          className="win-tool accent"
          title="Add URL"
          onClick={() => setShowAddUrl(true)}
        >
          <IconAddUrl size={26} />
          <span>Add URL</span>
        </button>

        <button
          type="button"
          className="win-tool"
          title="Resume"
          disabled={!selectedDownloads.some((d) => d.status === 'paused' || d.status === 'error')}
          onClick={() => {
            for (const d of selectedDownloads) {
              if (d.status === 'paused' || d.status === 'error') {
                api.resumeDownload(d.id);
              }
            }
          }}
        >
          <IconResume size={26} />
          <span>Resume</span>
        </button>

        <button
          type="button"
          className="win-tool"
          title="Stop"
          disabled={!selectedDownloads.some((d) => d.status === 'downloading' || d.status === 'probing')}
          onClick={() => {
            for (const d of selectedDownloads) {
              if (d.status === 'downloading' || d.status === 'probing') {
                api.pauseDownload(d.id);
              }
            }
          }}
        >
          <IconStop size={26} />
          <span>Stop</span>
        </button>

        <button
          type="button"
          className="win-tool"
          title="Stop All"
          disabled={!hasActiveDownloads}
          onClick={() => runMenuAction(handleStopAll)}
        >
          <IconStopAll size={26} />
          <span>Stop All</span>
        </button>

        <button
          type="button"
          className="win-tool"
          title="Delete"
          disabled={selectedDownloads.length === 0}
          onClick={async () => {
            for (const d of selectedDownloads) {
              await api.removeDownload(d.id, false);
            }
            setSelectedIds([]);
          }}
        >
          <IconDelete size={26} />
          <span>Delete</span>
        </button>

        <button
          type="button"
          className="win-tool"
          title="Clear Done"
          disabled={!hasCompletedDownloads}
          onClick={handleDeleteCompleted}
        >
          <IconClearDone size={26} />
          <span>Clear Done</span>
        </button>

        <button
          type="button"
          className="win-tool win-tool-settings"
          title="Settings"
          onClick={() => setConfigTab('general')}
        >
          <IconOptions size={26} />
          <span>Settings</span>
        </button>

        <button
          type="button"
          aria-label="Turbo mode"
          aria-pressed={Boolean(systemStatus?.focusModeActive || focusedDownload)}
          aria-disabled={turboRequest !== null}
          className={`win-tool win-tool-turbo ${systemStatus?.focusModeActive || focusedDownload ? 'turbo-active' : ''}`}
          title={turboRequest !== null ? 'Updating Turbo mode' : turboTooltip}
          onClick={() => runMenuAction(handleToolbarTurbo)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            openClampedMenu({ kind: 'turbo', x: e.clientX, y: e.clientY });
          }}
        >
          <TurboIcon
            active={Boolean(systemStatus?.focusModeActive || focusedDownload)}
            spinning={Boolean((systemStatus?.focusModeActive || focusedDownload) && hasActiveDownloads)}
            size={26}
          />
          <span aria-live="polite">{turboRequest === true ? 'Starting…' : turboRequest === false ? 'Stopping…' : focusedDownload ? 'Focused' : systemStatus?.focusModeActive ? 'Turbo on' : 'Turbo'}</span>
        </button>

        <button type="button" className="win-tool" title={queuePaused && settings.queueStartAt ? `Start now · scheduled for ${new Date(settings.queueStartAt).toLocaleString()}` : queuePaused ? 'Start queue' : 'Pause queue'}
          disabled={queueSaving} onClick={() => void toggleQueue()}
          onContextMenu={event => { event.preventDefault(); setShowQueue(true); }}>
          {queuePaused ? <ListStart size={23} aria-hidden="true" /> : <ListEnd size={23} aria-hidden="true" />}
          <span>{queuePaused ? 'Start queue' : 'Pause queue'}</span>
        </button>
      </div>

      {/* Ctrl-F Find Bar */}
      {showFindBar && (
        <div className="win-findbar">
          <span>Find:</span>
          <input
            className="input"
            style={{ width: 220, height: 22 }}
            autoFocus
            placeholder="Filter file name..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setShowFindBar(false);
              setSearchQuery('');
            }}
          >
            Close
          </button>
        </div>
      )}

      {/* Main Window */}
      <main className="win-body-flush">
        <DownloadsView
          downloads={visibleDownloads}
          drives={drives}
          activeDownloadDir={settings.downloadDir}
          onSelectDrive={async (drive) => {
            const nextDir = `${drive.letter}\\Rize Downloads`;
            await handleSaveSettings({ downloadDir: nextDir });
            flashStatus(`Save folder set to ${nextDir}`);
          }}
          category={category}
          showCategories={showCategories}
          onHideCategories={() => setShowCategories(false)}
          onSelectCategory={setCategory}
          selectedIds={selectedIds}
          onChangeSelection={setSelectedIds}
          onRowContextMenu={(e, item) =>
            openClampedMenu({ kind: 'row', x: e.clientX, y: e.clientY, item })
          }
          onShowProgress={setProgressId}
          onOpenFile={handleOpenDownloadedFile}
          onShowInFolder={handleOpenDownloadFolder}
        />
      </main>

      {/* Bottom Statusbar */}
      <footer className="win-statusbar mono">
        <div>
          {statusMessage ? (
            <span>{statusMessage}</span>
          ) : (
            <>
              Download: {formatSpeed(latestTelemetry?.rxBps ?? 0)} &nbsp;|&nbsp; Upload:{' '}
              {formatSpeed(latestTelemetry?.txBps ?? 0)} &nbsp;|&nbsp; Streams: {turboConnectionLimit}{waitingDownloads > 0 && ` | ${waitingDownloads} waiting`}
            </>
          )}
        </div>
        <div>{systemStatus?.activeAdapter || latestTelemetry?.adapterName || 'Ready'}</div>
        <button type="button" className="rize-beta-version" onClick={() => setShowVersions(true)} title="Show app and browser extension versions">
          {appVersion.replace('-beta.', ' Beta ')}
        </button>
      </footer>

      {/* Authentic Native Right-Click Context Menus (Replaces Browser Inspect Menu!) */}
      {ctxMenu && (
        <div
          ref={ctxMenuRef}
          className="win-dropdown win-context-menu"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          role="menu"
        >
          {ctxMenu.kind === 'row' && (
            <>
              <button
                type="button"
                className="win-dropdown-item"
                onClick={() => runMenuAction(() => setProgressId(ctxMenu.item.id))}
              >
                Download status…
              </button>
              {!['completed', 'cancelled'].includes(ctxMenu.item.status) && (
                <button type="button" className="win-dropdown-item"
                  onClick={() => runMenuAction(async () => {
                    await api.focusDownload(ctxMenu.item.turboFocused ? null : ctxMenu.item.id);
                    flashStatus(ctxMenu.item.turboFocused ? 'Normal queue restored' : 'Selected download has priority');
                  })}>
                  <span className="rize-focus-label"><Crosshair size={13} aria-hidden="true" />
                    {ctxMenu.item.turboFocused ? 'End download focus' : 'Focus this download'}
                  </span>
                </button>
              )}
              <button
                type="button"
                className="win-dropdown-item"
                disabled={ctxMenu.item.status !== 'completed'}
                onClick={() => runMenuAction(() => handleOpenDownloadedFile(ctxMenu.item.id))}
              >
                {canPlayFile(ctxMenu.item.fileName) ? 'Play' : 'Open'}
              </button>
              <button
                type="button"
                className="win-dropdown-item"
                disabled={ctxMenu.item.status !== 'completed'}
                onClick={() => runMenuAction(() => handleOpenDownloadFolder(ctxMenu.item.id))}
              >
                Open folder
              </button>
              <div className="win-dropdown-sep" role="separator" />
              <button
                type="button"
                className="win-dropdown-item"
                disabled={ctxMenu.item.status !== 'paused' && ctxMenu.item.status !== 'error'}
                onClick={() => runMenuAction(() => api.resumeDownload(ctxMenu.item.id))}
              >
                {ctxMenu.item.status === 'error' ? 'Retry download' : 'Resume download'}
              </button>
              <button
                type="button"
                className="win-dropdown-item"
                disabled={!['downloading', 'probing', 'queued'].includes(ctxMenu.item.status)}
                onClick={() => runMenuAction(() => api.pauseDownload(ctxMenu.item.id))}
              >
                Pause download
              </button>
              {(ctxMenu.item.status === 'queued' || ctxMenu.item.status === 'paused') && (
                <button type="button" className="win-dropdown-item"
                  onClick={() => runMenuAction(() => api.setDownloadPriority(ctxMenu.item.id,
                    ctxMenu.item.priority === 'high' ? 'normal' : 'high'))}>
                  {ctxMenu.item.priority === 'high' ? 'Set normal priority' : 'Set high priority'}
                </button>
              )}
              <button
                type="button"
                className="win-dropdown-item"
                onClick={() =>
                  runMenuAction(async () => {
                    const added = await api.addDownload(ctxMenu.item.url, {
                      connections: settings.defaultConnections,
                      format: ctxMenu.item.format,
                      quality: ctxMenu.item.quality,
                    });
                    setSelectedIds([added.id]);
                  })
                }
              >
                Redownload
              </button>
              <div className="win-dropdown-sep" role="separator" />
              <button
                type="button"
                className="win-dropdown-item"
                onClick={() =>
                  runMenuAction(async () => {
                    await navigator.clipboard.writeText(ctxMenu.item.url);
                    flashStatus('Download URL copied');
                  })
                }
              >
                Copy link address
              </button>
              <button
                type="button"
                className="win-dropdown-item"
                onClick={() =>
                  runMenuAction(async () => {
                    const targets = selectedDownloads.length > 0 ? selectedDownloads : [ctxMenu.item];
                    for (const d of targets) await api.removeDownload(d.id, false);
                    setSelectedIds([]);
                  })
                }
              >
                {selectedDownloads.length > 1 ? `Remove ${selectedDownloads.length} selected` : 'Remove from list'}
              </button>
              <button
                type="button"
                className="win-dropdown-item"
                disabled={(selectedDownloads.length ? selectedDownloads : [ctxMenu.item]).some(item => item.status !== 'completed')}
                onClick={() => runMenuAction(() => {
                  setDeleteTargets(selectedDownloads.length ? selectedDownloads : [ctxMenu.item]);
                })}
              >
                {selectedDownloads.length > 1 ? `Delete ${selectedDownloads.length} files from disk` : 'Delete file from disk'}
              </button>
            </>
          )}

          {ctxMenu.kind === 'turbo' && (
            <>
              <button type="button" className="win-dropdown-item"
                disabled={!focusedDownload && (!selectedDownload || ['completed', 'cancelled'].includes(selectedDownload.status))}
                onClick={() => runMenuAction(async () => {
                  await api.focusDownload(focusedDownload ? null : selectedDownload?.id ?? null);
                  flashStatus(focusedDownload ? 'Normal queue restored' : 'Selected download has priority');
                })}>
                {focusedDownload ? 'End download focus' : 'Focus selected download'}
              </button>
              <div className="win-dropdown-sep" role="separator" />
              <button
                type="button"
                className="win-dropdown-item"
                onClick={() =>
                  runMenuAction(() => handleToggleFocus(!(systemStatus?.focusModeActive ?? false)))
                }
              >
                {systemStatus?.focusModeActive ? 'Turn OFF Turbo Mode' : 'Turn ON Turbo Mode'}
              </button>
              <div className="win-dropdown-sep" role="separator" />
              <button
                type="button"
                className="win-dropdown-item"
                onClick={() =>
                  runMenuAction(async () => {
                    await handleSaveSettings({ defaultConnections: 16, profile: 'turbo' });
                    flashStatus('Connection preference set to 16');
                  })
                }
              >
                16 connections {settings.defaultConnections === 16 ? '✓' : ''}
              </button>
              <button
                type="button"
                className="win-dropdown-item"
                onClick={() =>
                  runMenuAction(async () => {
                    await handleSaveSettings({ defaultConnections: 32, profile: 'custom' });
                    flashStatus('Connection preference set to 32');
                  })
                }
              >
                32 connections {settings.defaultConnections === 32 ? '✓' : ''}
              </button>
              <button
                type="button"
                className="win-dropdown-item"
                onClick={() =>
                  runMenuAction(async () => {
                    await handleSaveSettings({ defaultConnections: 8, profile: 'balanced' });
                    flashStatus('Connection preference set to 8');
                  })
                }
              >
                8 connections {settings.defaultConnections === 8 ? '✓' : ''}
              </button>
              <div className="win-dropdown-sep" role="separator" />
              <button
                type="button"
                className="win-dropdown-item"
                onClick={() =>
                  runMenuAction(async () => {
                    const res = await api.flushDnsCache();
                    flashStatus(res.message);
                  })
                }
              >
                Flush DNS Cache
              </button>
              <div className="win-dropdown-sep" role="separator" />
              <button
                type="button"
                className="win-dropdown-item"
                onClick={() => runMenuAction(() => setConfigTab('speed'))}
              >
                Open Speed & Focus Monitor...
              </button>
              <button
                type="button"
                className="win-dropdown-item"
                onClick={() => runMenuAction(() => setConfigTab('dns'))}
              >
                Open DNS Optimizer...
              </button>
            </>
          )}
        </div>
      )}

      {deleteTargets.length > 0 && (
        <DeleteDownloadsDialog items={deleteTargets}
          onDelete={async id => {
            await api.removeDownload(id, true);
            setSelectedIds(ids => ids.filter(selected => selected !== id));
            flashStatus('File deleted');
          }}
          onClose={() => setDeleteTargets([])}
        />
      )}

      {/* Floating Dialogs */}
      {showAddUrl && (
        <AddUrlModal
          defaultConnections={settings.defaultConnections}
          onAdd={async (url, conns, format, askFolderFirst, quality) => {
            if (askFolderFirst) {
              setPendingInfo({ url, format, quality });
              return;
            }
            const item = await api.addDownload(url, {
              connections: conns,
              saveDir: settings.downloadDir,
              format,
              quality,
            });
            setSelectedIds([item.id]);
            setProgressId(item.id);
          }}
          onClose={() => setShowAddUrl(false)}
        />
      )}

      {pendingInfo && (
        <DownloadInfoModal
          url={pendingInfo.url}
          initialFormat={pendingInfo.format}
          defaultSaveDir={settings.downloadDir}
          defaultConnections={settings.defaultConnections}
          onPickFolder={openFastFolderPicker}
          onConfirm={async (opts) => {
            if (opts.rememberPath && opts.saveDir !== settings.downloadDir) {
              await handleSaveSettings({ downloadDir: opts.saveDir });
            }
            const item = await api.addDownload(opts.url, {
              connections: opts.connections,
              saveDir: opts.saveDir,
              fileName: opts.fileName,
              format: opts.format,
              quality: pendingInfo.quality,
              description: opts.description,
              startPaused: opts.startPaused,
            });
            setSelectedIds([item.id]);
            if (!opts.startPaused) setProgressId(item.id);
          }}
          onClose={() => setPendingInfo(null)}
        />
      )}

      {progressItem && (
        <DownloadProgressModal
          key={progressItem.id}
          item={progressItem}
          initialCompletionOptions={completionActions.current.get(progressItem.id)}
          onCompletionOptionsChange={(options) => completionActions.current.set(progressItem.id, options)}
          onPause={(id) => api.pauseDownload(id)}
          onResume={(id) => api.resumeDownload(id)}
          onSetSpeedLimit={(id, bps) => api.setSpeedLimit(id, bps)}
          onCancel={(id) => api.cancelDownload(id)}
          onOpenFile={(id) => performFileAction(id, 'open')}
          onShowInFolder={(id) => performFileAction(id, 'folder')}
          onClose={() => setProgressId(null)}
        />
      )}

      {showBatchModal && (
        <BatchDownloadModal
          onStartBatch={async (urls) => {
            for (const u of urls) {
              await api.addDownload(u, { connections: settings.defaultConnections });
            }
            flashStatus(`Started ${urls.length} batch downloads`);
          }}
          onClose={() => setShowBatchModal(false)}
        />
      )}

      {configTab && (
        <ConfigDialog
          initialTab={configTab}
          settings={settings}
          drives={drives}
          telemetryHistory={telemetryHistory}
          systemStatus={systemStatus}
          onSaveSettings={handleSaveSettings}
          onToggleFocus={handleToggleFocus}
          onFlushDns={async () => (await api.flushDnsCache()).message}
          onRestoreDefaults={async () => {
            const res = await api.restoreNetworkDefaults();
            setSystemStatus(res.status);
            setSettings((prev) => ({ ...prev, focusModeEnabled: false }));
            return res.message;
          }}
          onRefreshStatus={refreshSystemStatus}
          onPickFolder={openFastFolderPicker}
          onClose={() => setConfigTab(null)}
        />
      )}

      {folderPicker && (
        <FolderPickerModal
          initialDir={folderPicker.initialDir}
          drives={drives}
          onSelect={(dir) => {
            folderPicker.resolve(dir);
            setFolderPicker(null);
          }}
          onClose={() => {
            folderPicker.resolve(null);
            setFolderPicker(null);
          }}
        />
      )}

      {showQueue && <QueueDialog settings={settings} items={downloads} onSave={handleSaveSettings}
        onPriority={api.setDownloadPriority} onClose={() => setShowQueue(false)} />}
      {showVersions && <VersionsDialog onClose={() => setShowVersions(false)} />}
      {helpTopic && <HelpDialog topic={helpTopic} onClose={() => setHelpTopic(null)} />}
      {showExtModal && <ExtensionModal onClose={() => setShowExtModal(false)} />}
    </div>
  );
}
