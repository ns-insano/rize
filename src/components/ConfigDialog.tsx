import React, { useEffect, useState } from 'react';
import { FolderOpen, RefreshCw, X } from 'lucide-react';
import type {
  DnsProviderResult,
  NetworkProcessInfo,
  NetworkTelemetry,
  PcDriveInfo,
  RizeSettings,
  SystemOptimizationStatus,
} from '../../shared/types';
import { getRizeApi } from '../api/rizeBridge';
import { formatMbps, formatSpeed } from '../utils/format';
import { RizeLogo } from './RizeLogo';
import { useDraggableDialog } from '../hooks/useDraggableDialog';

export type ConfigTab = 'general' | 'connection' | 'speed' | 'dns' | 'save';

interface ConfigDialogProps {
  initialTab: ConfigTab;
  settings: RizeSettings;
  drives: PcDriveInfo[];
  telemetryHistory: NetworkTelemetry[];
  systemStatus: SystemOptimizationStatus | null;
  onSaveSettings: (partial: Partial<RizeSettings>) => Promise<void>;
  onToggleFocus: (enable: boolean) => Promise<string>;
  onFlushDns: () => Promise<string>;
  onRestoreDefaults: () => Promise<string>;
  onRefreshStatus: () => Promise<void>;
  onPickFolder: (initialDir?: string) => Promise<string | null>;
  onClose: () => void;
}

export const ConfigDialog: React.FC<ConfigDialogProps> = ({
  initialTab,
  settings,
  drives,
  telemetryHistory,
  systemStatus,
  onSaveSettings,
  onToggleFocus,
  onFlushDns,
  onRestoreDefaults,
  onRefreshStatus,
  onPickFolder,
  onClose,
}) => {
  const [tab, setTab] = useState<ConfigTab>(initialTab);
  const [draft, setDraft] = useState<RizeSettings>(settings);
  const [dnsProviders, setDnsProviders] = useState<DnsProviderResult[]>([]);
  const [dnsTesting, setDnsTesting] = useState(false);
  const [processes, setProcesses] = useState<NetworkProcessInfo[]>([]);
  const [loadingProcs, setLoadingProcs] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const onTitleMouseDown = useDraggableDialog();

  const handleClose = () => onClose();

  const api = getRizeApi();
  const latest = telemetryHistory[telemetryHistory.length - 1];

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (tab === 'dns' && dnsProviders.length === 0) {
      api.getDnsProviders().then(setDnsProviders).catch(() => undefined);
    }
    if (tab === 'speed') {
      loadProcesses();
      onRefreshStatus();
    }
  }, [tab]);

  const loadProcesses = async () => {
    setLoadingProcs(true);
    try {
      setProcesses(await api.getNetworkProcesses());
    } finally {
      setLoadingProcs(false);
    }
  };

  const handleOk = async () => {
    const changes = Object.entries(draft).filter(([key, value]) => settings[key as keyof RizeSettings] !== value);
    if (changes.length) await onSaveSettings(Object.fromEntries(changes));
    handleClose();
  };

  const handleBrowse = async () => {
    const picked = await onPickFolder(draft.downloadDir);
    if (picked) setDraft((prev) => ({ ...prev, downloadDir: picked }));
  };

  const handleBenchmarkDns = async () => {
    setDnsTesting(true);
    setNotice(null);
    setDnsProviders((prev) => prev.map((p) => ({ ...p, status: 'testing', latencyMs: null })));
    try {
      const results = await api.benchmarkDns();
      setDnsProviders(results);
      const fastest = results.find((r) => r.latencyMs !== null);
      if (fastest) setNotice(`Fastest DNS: ${fastest.name} (${fastest.latencyMs} ms)`);
    } finally {
      setDnsTesting(false);
    }
  };

  const handleApplyDns = async (primary: string, secondary: string) => {
    const res = await api.applyDns(primary, secondary);
    setNotice(res.message);
    if (res.ok) await onRefreshStatus();
  };

  const handleResetDns = async () => {
    const res = await api.resetDns();
    setNotice(res.message);
    if (res.ok) await onRefreshStatus();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="cfg-title">
      <div className="win-dialog">
        {/* Authentic Windows Dialog Titlebar */}
        <div className="win-dialog-titlebar win-draggable" onMouseDown={onTitleMouseDown}>
          <div className="win-dialog-title-left">
            <RizeLogo size={16} />
            <span id="cfg-title">Rize Settings</span>
          </div>
          <button type="button" className="win-dialog-close" aria-label="Close" onClick={handleClose}>
            <X size={13} aria-hidden="true" />
          </button>
        </div>

        {/* Classic Windows Property Sheet Tabs */}
        <div className="win-dialog-tabs" role="tablist">
          {(
            [
              ['general', 'General'],
              ['connection', 'Connection'],
              ['save', 'Save to'],
              ['speed', 'Speed & Focus'],
              ['dns', 'DNS'],
            ] as [ConfigTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`win-dialog-tab ${tab === id ? 'active' : ''}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="win-dialog-body">
          {notice && (
            <div className="notice-bar" style={{ marginBottom: 10 }}>
              <span>{notice}</span>
              <button type="button" className="btn btn-sm" onClick={() => setNotice(null)}>
                OK
              </button>
            </div>
          )}

          {tab === 'general' && (
            <div className="win-tab-pane">
              <fieldset className="win-fieldset">
                <legend>General</legend>
                <div className="win-check-list">
                  <label className="win-check-row">
                    <input
                      type="checkbox"
                      checked={draft.autoRetry}
                      onChange={(e) => setDraft({ ...draft, autoRetry: e.target.checked })}
                    />
                    <span>Automatically retry dropped connections</span>
                  </label>
                  <label className="win-check-row">
                    <input
                      type="checkbox"
                      checked={draft.focusModeEnabled}
                      onChange={(e) => setDraft({ ...draft, focusModeEnabled: e.target.checked })}
                    />
                    <span>Enable Turbo Focus Mode on startup</span>
                  </label>
                </div>

              </fieldset>

              <fieldset className="win-fieldset">
                <legend>Appearance</legend>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>Interface Theme:</span>
                  <select
                    className="select"
                    value={draft.theme}
                    onChange={(e) =>
                      setDraft({ ...draft, theme: e.target.value as 'dark' | 'light' })
                    }
                  >
                    <option value="dark">Midnight</option>
                    <option value="light">Porcelain</option>
                  </select>
                </div>
                <label className="rize-accent">
                  Accent color
                  <select className="select" value={draft.accent ?? 'blue'}
                    onChange={e => setDraft({ ...draft, accent: e.target.value as RizeSettings['accent'] })}>
                    <option value="blue">Cobalt</option>
                    <option value="teal">Teal</option>
                    <option value="violet">Violet</option>
                  </select>
                </label>
                <div className="win-check-list">
                  <label className="win-check-row">
                    <input type="checkbox" checked={!!draft.compactRows}
                      onChange={e => setDraft({ ...draft, compactRows: e.target.checked })} />
                    Compact rows
                  </label>
                  <label className="win-check-row">
                    <input type="checkbox" checked={draft.showToolbarLabels !== false}
                      onChange={e => setDraft({ ...draft, showToolbarLabels: e.target.checked })} />
                    Show toolbar labels
                  </label>
                  <label className="win-check-row">
                    <input type="checkbox" checked={!!draft.reduceMotion}
                      onChange={e => setDraft({ ...draft, reduceMotion: e.target.checked })} />
                    Reduce motion
                  </label>
                </div>
              </fieldset>
            </div>
          )}

          {tab === 'connection' && (
            <div className="win-tab-pane">
              <fieldset className="win-fieldset">
                <legend>Default max. conn. number</legend>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <span>Connections per download:</span>
                  <select
                    className="select mono"
                    value={draft.defaultConnections}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        defaultConnections: Number(e.target.value) as 4 | 8 | 16 | 32,
                      })
                    }
                  >
                    <option value={4}>4</option>
                    <option value={8}>8</option>
                    <option value={16}>16</option>
                    <option value={32}>32</option>
                  </select>
                </div>
              </fieldset>

              <fieldset className="win-fieldset">
                <legend>Power Profile</legend>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <span>Download mode:</span>
                  <select
                    className="select"
                    value={draft.profile}
                    onChange={(e) => {
                      const next = e.target.value as RizeSettings['profile'];
                      const conns: 4 | 8 | 16 | 32 =
                        next === 'custom' ? 32 : next === 'balanced' ? 8 : 16;
                      setDraft({
                        ...draft,
                        profile: next,
                        defaultConnections: conns,
                        focusModeEnabled: next !== 'balanced',
                      });
                    }}
                  >
                    <option value="turbo">Full Turbo (16 streams + Focus)</option>
                    <option value="custom">Max Overdrive (32 streams + Focus)</option>
                    <option value="balanced">Balanced (8 streams)</option>
                  </select>
                </div>
              </fieldset>

            </div>
          )}

          {tab === 'save' && (
            <div className="win-tab-pane">
              <fieldset className="win-fieldset">
                <legend>Download Folder</legend>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8 }}>
                  <input
                    className="input mono"
                    value={draft.downloadDir}
                    onChange={(e) => setDraft({ ...draft, downloadDir: e.target.value })}
                  />
                  <button type="button" className="btn" onClick={handleBrowse}>
                    <FolderOpen size={13} aria-hidden="true" />
                    Browse...
                  </button>
                </div>
              </fieldset>

              {drives.length > 0 && (
                <fieldset className="win-fieldset">
                  <legend>PC Drives</legend>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {drives.map((d) => (
                      <div
                        key={d.letter}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                      >
                        <span className="mono">
                          {d.letter} {d.label} ({d.freeGb} GB free / {d.totalGb} GB)
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            setDraft({ ...draft, downloadDir: `${d.letter}\\Rize Downloads` })
                          }
                        >
                          Use {d.letter}
                        </button>
                      </div>
                    ))}
                  </div>
                </fieldset>
              )}
            </div>
          )}

          {tab === 'speed' && (() => {
            const samples = telemetryHistory.slice(-28);
            const peak = Math.max(1024 * 128, ...samples.map((s) => Math.max(s.rxBps, s.txBps)));
            const rxPath =
              samples.length >= 2
                ? samples
                    .map((s, i) => {
                      const x = (i / (samples.length - 1)) * 420;
                      const y = 40 - (s.rxBps / peak) * 34;
                      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                    })
                    .join(' ')
                : '';

            const PROTECTED_PROCS = new Set([
              'system',
              'svchost',
              'explorer',
              'node',
              'rize',
              'antigravity',
              'language_server',
              'lsass',
              'services',
            ]);

            return (
              <div className="win-tab-pane">
                <fieldset className="win-fieldset">
                  <legend>Live Throughput & Turbo Focus</legend>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <div className="mono">
                      DN: <strong>{formatSpeed(latest?.rxBps ?? 0)}</strong> ({formatMbps(latest?.rxBps ?? 0)})
                      &nbsp;·&nbsp; UP: <strong>{formatSpeed(latest?.txBps ?? 0)}</strong>
                    </div>
                    <button
                      type="button"
                      className={`btn btn-sm ${systemStatus?.focusModeActive ? '' : 'btn-primary'}`}
                      onClick={async () => {
                        setNotice(await onToggleFocus(!(systemStatus?.focusModeActive ?? false)));
                      }}
                    >
                      {systemStatus?.focusModeActive ? 'Disable Turbo' : 'Enable Turbo'}
                    </button>
                  </div>

                  <div className="win-mini-chart">
                    <svg viewBox="0 0 420 44" width="100%" height="44" preserveAspectRatio="none">
                      <line x1="0" y1="40" x2="420" y2="40" stroke="var(--win-border)" />
                      {rxPath && (
                        <path
                          d={rxPath}
                          fill="none"
                          stroke="var(--accent-brand)"
                          strokeWidth="2"
                        />
                      )}
                    </svg>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={async () => {
                        if (!window.confirm('Close background apps that are using the network?')) return;
                        const result = await api.stopBackgroundApps();
                        setNotice(result.message);
                        await loadProcesses();
                      }}
                    >
                      Stop Background Apps
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={async () => setNotice(await onFlushDns())}
                    >
                      Flush DNS
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={async () => setNotice(await onRestoreDefaults())}
                    >
                      Restore Defaults
                    </button>
                  </div>
                </fieldset>

                <fieldset className="win-fieldset">
                  <legend>Active Network Processes</legend>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 5 }}>
                    <button type="button" className="btn btn-sm" onClick={loadProcesses} disabled={loadingProcs}>
                      <RefreshCw size={11} aria-hidden="true" /> Refresh
                    </button>
                  </div>
                  <div style={{ maxHeight: 112, overflowY: 'auto', border: '1px solid var(--win-border)', borderRadius: 4 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Process</th>
                          <th>PID</th>
                          <th>Conn.</th>
                          <th style={{ textAlign: 'right' }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {processes.map((p) => {
                          const isProtected = PROTECTED_PROCS.has(p.name.toLowerCase());
                          return (
                            <tr key={p.pid}>
                              <td>{p.name}</td>
                              <td className="mono">{p.pid}</td>
                              <td className="mono">{p.connections}</td>
                              <td style={{ textAlign: 'right' }}>
                                {isProtected ? (
                                  <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>Protected</span>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-danger"
                                    onClick={async () => {
                                      // Optimistic instant removal if kill succeeds
                                      const res = await api.terminateProcess(p.pid);
                                      setNotice(res.message);
                                      if (res.ok) {
                                        setProcesses((prev) => prev.filter((item) => item.pid !== p.pid));
                                      }
                                    }}
                                  >
                                    Stop
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </fieldset>
              </div>
            );
          })()}

          {tab === 'dns' && (
            <div className="win-tab-pane">
              <fieldset className="win-fieldset">
                <legend>DNS Benchmark & Switcher</legend>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <span className="mono" style={{ fontSize: 11.5 }}>
                    Active DNS: {systemStatus?.currentDns?.join(', ') || 'Automatic (DHCP)'}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="btn btn-primary btn-sm" disabled={dnsTesting} onClick={handleBenchmarkDns}>
                      {dnsTesting ? 'Testing...' : 'Test Speed'}
                    </button>
                    <button type="button" className="btn btn-sm" onClick={handleResetDns}>
                      Reset Auto
                    </button>
                  </div>
                </div>

                <div style={{ border: '1px solid var(--win-border)' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Server</th>
                        <th>Address</th>
                        <th>Ping</th>
                        <th style={{ textAlign: 'right' }}>Set</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dnsProviders.map((p) => (
                        <tr key={p.id}>
                          <td>{p.name}</td>
                          <td className="mono">{p.primary}</td>
                          <td className="mono">
                            {p.status === 'testing'
                              ? '...'
                              : p.latencyMs !== null
                              ? `${p.latencyMs} ms`
                              : '--'}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => handleApplyDns(p.primary, p.secondary)}
                            >
                              Apply
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </fieldset>
            </div>
          )}
        </div>

        {/* Classic Windows Dialog OK / Cancel Footer */}
        <div className="win-dialog-footer">
          <button type="button" className="btn btn-primary" style={{ minWidth: 74 }} onClick={handleOk}>
            OK
          </button>
          <button type="button" className="btn" style={{ minWidth: 74 }} onClick={handleClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
