import React, { useEffect, useState } from 'react';
import {
  Activity,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  NetworkProcessInfo,
  NetworkTelemetry,
  SystemOptimizationStatus,
} from '../../shared/types';
import { formatMbps, formatSpeed } from '../utils/format';
import { getRizeApi } from '../api/rizeBridge';

interface FocusViewProps {
  telemetryHistory: NetworkTelemetry[];
  systemStatus: SystemOptimizationStatus | null;
  onToggleFocus: (enable: boolean) => Promise<string>;
  onFlushDns: () => Promise<string>;
  onRestoreDefaults: () => Promise<string>;
  onRelaunchAdmin: () => Promise<void>;
  onRefreshStatus: () => Promise<void>;
}

export const FocusView: React.FC<FocusViewProps> = ({
  telemetryHistory,
  systemStatus,
  onToggleFocus,
  onFlushDns,
  onRestoreDefaults,
  onRelaunchAdmin,
  onRefreshStatus,
}) => {
  const [processes, setProcesses] = useState<NetworkProcessInfo[]>([]);
  const [loadingProcs, setLoadingProcs] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const latest = telemetryHistory[telemetryHistory.length - 1];

  const loadProcesses = async () => {
    setLoadingProcs(true);
    try {
      const list = await getRizeApi().getNetworkProcesses();
      setProcesses(list);
    } finally {
      setLoadingProcs(false);
    }
  };

  useEffect(() => {
    loadProcesses();
    onRefreshStatus();
  }, []);

  const handleToggle = async () => {
    setBusy(true);
    try {
      const msg = await onToggleFocus(!(systemStatus?.focusModeActive ?? false));
      setFeedback(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleFlush = async () => {
    setBusy(true);
    try {
      const msg = await onFlushDns();
      setFeedback(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async () => {
    setBusy(true);
    try {
      const msg = await onRestoreDefaults();
      setFeedback(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleKillProcess = async (proc: NetworkProcessInfo) => {
    const res = await getRizeApi().terminateProcess(proc.pid);
    setFeedback(res.message);
    await loadProcesses();
  };

  // Build SVG sparkline path from last 30 samples
  const samples = telemetryHistory.slice(-30);
  const maxBps = Math.max(1024 * 100, ...samples.map((s) => Math.max(s.rxBps, s.txBps)));
  const buildPath = (selector: (s: NetworkTelemetry) => number) => {
    if (samples.length < 2) return '';
    return samples
      .map((s, idx) => {
        const x = (idx / (samples.length - 1)) * 600;
        const y = 115 - (selector(s) / maxBps) * 105;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const focusActive = systemStatus?.focusModeActive ?? false;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Speed & Focus Mode</h1>
          <p className="page-subtitle">
            Monitor live adapter throughput, clear Windows background traffic, and dedicate bandwidth to Rize.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          {systemStatus && !systemStatus.isAdmin && (
            <button type="button" className="btn btn-sm" onClick={onRelaunchAdmin}>
              <ShieldAlert size={14} aria-hidden="true" />
              Relaunch as Admin
            </button>
          )}
          <button type="button" className="btn btn-sm" disabled={busy} onClick={handleFlush}>
            Flush DNS Cache
          </button>
          <button type="button" className="btn btn-sm" disabled={busy} onClick={handleRestore}>
            <RotateCcw size={13} aria-hidden="true" />
            Restore Defaults
          </button>
        </div>
      </div>

      {feedback && (
        <div className="notice-bar">
          <span>{feedback}</span>
          <button type="button" className="btn btn-sm" onClick={() => setFeedback(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* Full-Power Focus Banner */}
      <div className={`focus-banner ${focusActive ? 'active' : ''}`}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Zap size={17} color="var(--accent-turbo)" aria-hidden="true" />
            <strong style={{ fontSize: 16 }}>
              Full-Power Focus Mode: {focusActive ? 'ACTIVE' : 'OFF'}
            </strong>
          </div>
          <p className="page-subtitle" style={{ marginTop: 4 }}>
            Elevates Rize process scheduling, enables Windows TCP Auto-Tuning & RSS, flushes stale DNS
            entries, and pauses Windows Update Delivery Optimization (when running as Admin).
          </p>
        </div>
        <button
          type="button"
          className={`btn ${focusActive ? '' : 'btn-primary'}`}
          disabled={busy}
          onClick={handleToggle}
        >
          {focusActive ? 'Turn Off Focus Mode' : 'Enable Full-Power Focus'}
        </button>
      </div>

      {/* Live Metrics Strip */}
      <div className="metrics-strip">
        <div className="metric-box">
          <div className="metric-label">Live PC Download</div>
          <div className="metric-value mono" style={{ color: 'var(--signal-live)' }}>
            {formatSpeed(latest?.rxBps ?? 0)}
          </div>
          <div className="metric-sub mono">{formatMbps(latest?.rxBps ?? 0)}</div>
        </div>

        <div className="metric-box">
          <div className="metric-label">Live PC Upload</div>
          <div className="metric-value mono" style={{ color: 'var(--accent-turbo)' }}>
            {formatSpeed(latest?.txBps ?? 0)}
          </div>
          <div className="metric-sub mono">{formatMbps(latest?.txBps ?? 0)}</div>
        </div>

        <div className="metric-box">
          <div className="metric-label">Windows Network State</div>
          <div className="metric-value" style={{ fontSize: 18 }}>
            {systemStatus?.activeAdapter || latest?.adapterName || 'Detecting...'}
          </div>
          <div className="metric-sub mono">
            TCP Auto-Tuning: {systemStatus?.tcpAutoTuning || '...'}
          </div>
        </div>
      </div>

      {/* Live Throughput Chart */}
      <div className="panel">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Activity size={16} color="var(--signal-live)" aria-hidden="true" />
            <strong>Live Adapter Telemetry</strong>
          </div>
          <div className="mono" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
            Green: Download · Amber: Upload · Peak Scale: {formatSpeed(maxBps)}
          </div>
        </div>

        <div className="chart-container">
          <svg viewBox="0 0 600 125" width="100%" height="100%" preserveAspectRatio="none">
            <line x1="0" y1="30" x2="600" y2="30" stroke="var(--border)" strokeDasharray="3 4" />
            <line x1="0" y1="70" x2="600" y2="70" stroke="var(--border)" strokeDasharray="3 4" />
            <line x1="0" y1="115" x2="600" y2="115" stroke="var(--border)" />
            {samples.length >= 2 && (
              <>
                <path
                  d={buildPath((s) => s.txBps)}
                  fill="none"
                  stroke="var(--accent-turbo)"
                  strokeWidth="2"
                />
                <path
                  d={buildPath((s) => s.rxBps)}
                  fill="none"
                  stroke="var(--signal-live)"
                  strokeWidth="2.4"
                />
              </>
            )}
          </svg>
        </div>
      </div>

      {/* Active Network Processes */}
      <div className="panel">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 12,
          }}
        >
          <div>
            <strong>Active Network Applications</strong>
            <div className="settings-desc">
              Processes holding open TCP connections right now. Stop unneeded background apps to free bandwidth.
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={loadProcesses} disabled={loadingProcs}>
            <RefreshCw size={13} aria-hidden="true" />
            {loadingProcs ? 'Scanning...' : 'Refresh'}
          </button>
        </div>

        {processes.length === 0 ? (
          <div style={{ padding: '16px 0', color: 'var(--ink-muted)', fontSize: 13 }}>
            {loadingProcs ? 'Scanning active TCP sockets...' : 'No active external TCP processes detected.'}
          </div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Process</th>
                <th>PID</th>
                <th>Active Connections</th>
                <th>Memory</th>
                <th style={{ textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {processes.map((proc) => (
                <tr key={proc.pid}>
                  <td style={{ fontWeight: 600 }}>{proc.name}</td>
                  <td className="mono" style={{ color: 'var(--ink-secondary)' }}>
                    {proc.pid}
                  </td>
                  <td className="mono">{proc.connections}</td>
                  <td className="mono" style={{ color: 'var(--ink-secondary)' }}>
                    {proc.memoryMb} MB
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => handleKillProcess(proc)}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                      Stop
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
};
