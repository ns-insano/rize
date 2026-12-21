import React, { useState } from 'react';
import { ChevronDown, ChevronRight, ExternalLink, FolderOpen, Play, X } from 'lucide-react';
import type { DownloadItem } from '../../shared/types';
import { downloadStatusText } from '../utils/downloadStatus';
import { canPlayFile } from '../utils/downloadActions';
import { formatBytes, formatEta, formatSpeed } from '../utils/format';
import { RizeLogo } from './RizeLogo';
import { useDraggableDialog } from '../hooks/useDraggableDialog';

export interface CompletionOptions {
  openFile: boolean;
  openFolder: boolean;
  closeDialog: boolean;
}

interface DownloadProgressModalProps {
  initialCompletionOptions?: CompletionOptions;
  onCompletionOptionsChange: (options: CompletionOptions) => void;
  item: DownloadItem;
  onPause: (id: string) => Promise<void>;
  onResume: (id: string) => Promise<void>;
  onSetSpeedLimit: (id: string, limitBps: number) => Promise<void>;
  onCancel: (id: string) => Promise<void>;
  onOpenFile: (id: string) => Promise<void>;
  onShowInFolder: (id: string) => Promise<void>;
  onClose: () => void;
}

type ProgressTab = 'status' | 'limiter' | 'completion';

export const DownloadProgressModal: React.FC<DownloadProgressModalProps> = ({
  item,
  initialCompletionOptions,
  onCompletionOptionsChange,
  onPause,
  onResume,
  onSetSpeedLimit,
  onCancel,
  onOpenFile,
  onShowInFolder,
  onClose,
}) => {
  const [tab, setTab] = useState<ProgressTab>('status');
  const [showDetails, setShowDetails] = useState(false);
  const [limitEnabled, setLimitEnabled] = useState(Boolean(item.speedLimitBps && item.speedLimitBps > 0));
  const [limitKbps, setLimitKbps] = useState(
    item.speedLimitBps && item.speedLimitBps > 0 ? Math.round(item.speedLimitBps / 1024) : 500
  );
  const [completionOptions, setCompletionOptions] = useState(initialCompletionOptions ?? {
    openFile: false, openFolder: false, closeDialog: false,
  });
  const updateCompletionOption = (key: keyof CompletionOptions, value: boolean) => {
    const next = { ...completionOptions, [key]: value };
    setCompletionOptions(next);
    onCompletionOptionsChange(next);
  };
  const onTitleMouseDown = useDraggableDialog();

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionPending, setActionPending] = useState(false);

  const runAction = async (action: () => Promise<void>) => {
    if (actionPending) return;
    setActionPending(true);
    setActionError(null);
    try {
      await action();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The action could not be completed.');
    } finally {
      setActionPending(false);
    }
  };

  const handleClose = () => onClose();
  const playable = canPlayFile(item.fileName);


  const pct =
    item.totalBytes > 0
      ? Math.min(100, (item.downloadedBytes / item.totalBytes) * 100)
      : item.status === 'completed'
      ? 100
      : 0;

  const mediaDownload = item.format === 'mp4' || item.format === 'mp3';

  const statusText = item.status === 'error' ? item.error || 'Download failed' : downloadStatusText(item);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="prog-title">
      <div className="win-dialog win-prog-dialog">
        <div className="win-dialog-titlebar win-draggable" onMouseDown={onTitleMouseDown}>
          <div className="win-dialog-title-left" style={{ minWidth: 0 }}>
            <RizeLogo size={15} />
            <span id="prog-title" className="win-stream-name">
              {item.status === 'downloading' ? `${Math.floor(pct)}% ` : ''}
              {item.fileName}
            </span>
          </div>
          <button type="button" className="win-dialog-close" aria-label="Close" onClick={handleClose}>
            <X size={13} aria-hidden="true" />
          </button>
        </div>

        <div className="win-dialog-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'status' || item.status === 'completed' || item.status === 'cancelled'}
            className={`win-dialog-tab ${tab === 'status' ? 'active' : ''}`}
            onClick={() => setTab('status')}
          >
            Download status
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'limiter'}
            className={`win-dialog-tab ${tab === 'limiter' ? 'active' : ''}`}
            disabled={mediaDownload || item.status === 'completed' || item.status === 'cancelled'}
            title={mediaDownload ? "Speed limits are available for direct file downloads" : undefined}
            onClick={() => setTab('limiter')}
          >
            Speed Limiter
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'completion'}
            className={`win-dialog-tab ${tab === 'completion' ? 'active' : ''}`}
            disabled={item.status === 'completed' || item.status === 'cancelled'}
            onClick={() => setTab('completion')}
          >
            Options on completion
          </button>
        </div>

        <div className="win-prog-body">
          {actionError && <div className="notice-bar error" role="alert">{actionError}</div>}
          {(tab === 'status' || item.status === 'completed' || item.status === 'cancelled') && (
            <>
              <div className="win-prog-info-box">
                <div className="win-prog-url" title={item.url}>
                  {item.url}
                </div>
                <div className="win-prog-kv">
                  <span>Status</span>
                  <span style={{ color: item.status === 'error' ? 'var(--signal-danger)' : undefined }}>
                    {statusText}
                  </span>

                  <span>File size</span>
                  <span className="mono">
                    {item.totalBytes > 0 ? formatBytes(item.totalBytes) : '(unknown)'}
                  </span>

                  <span>Downloaded</span>
                  <span className="mono">
                    {formatBytes(item.downloadedBytes)} ({pct.toFixed(1)}%)
                  </span>

                  <span>Transfer rate</span>
                  <span className="mono">
                    {item.speedBps > 0 ? formatSpeed(item.speedBps) : item.peakSpeedBps > 0 ? `Peak ${formatSpeed(item.peakSpeedBps)}` : ''}
                  </span>

                  <span>Time left</span>
                  <span className="mono">
                    {item.status === 'downloading'
                      ? formatEta(item.etaSeconds)
                      : item.status === 'completed'
                      ? '0 sec'
                      : '(unknown)'}
                  </span>

                  {!mediaDownload && <>
                  <span>Active connections</span>
                  <span>{item.activeConnections ?? 0}</span>
                  </>}
                  <span>Resume capability</span>
                  <span>{mediaDownload ? 'Depends on source' : item.supportsRanges && item.validator ? 'Yes' : item.status === 'probing' ? 'Checking' : 'Restart required'}</span>
                </div>
              </div>

              {/* Main Overall Progress Bar */}
              <div className="win-prog-bar" role="progressbar" aria-label="Download progress"
                aria-valuenow={item.totalBytes > 0 || item.status === 'completed' ? Math.round(pct) : undefined}>
                <div
                  className={`win-prog-bar-fill ${
                    item.status === 'completed' ? 'done' : item.status === 'downloading' ? 'active' : ''
                  }`}
                  style={{ transform: `scaleX(${pct / 100})` }}
                />
              </div>

              {/* Action Buttons Row */}
              <div className="win-prog-actions">
                <div>
                  {item.segments.length > 0 && (
                    <button type="button" className="btn" aria-expanded={showDetails}
                      onClick={() => setShowDetails(value => !value)}>
                      {showDetails ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      Details
                    </button>
                  )}
                </div>

                <div className="win-prog-buttons">
                  {item.status === 'cancelled' ? (
                    <button type="button" className="btn" onClick={handleClose}>Close</button>
                  ) : item.status === 'completed' ? (
                    <>
                      <button type="button" className="btn btn-primary" disabled={actionPending} onClick={() => runAction(() => onOpenFile(item.id))}>
                        {playable ? <Play size={13} aria-hidden="true" /> : <ExternalLink size={12} aria-hidden="true" />}
                        {playable ? 'Play' : 'Open file'}
                      </button>
                      <button type="button" className="btn" disabled={actionPending} onClick={() => runAction(() => onShowInFolder(item.id))}>
                        <FolderOpen size={12} aria-hidden="true" /> Open folder
                      </button>
                      <button type="button" className="btn" onClick={handleClose}>
                        Close
                      </button>
                    </>
                  ) : (
                    <>
                      {['downloading', 'probing', 'queued'].includes(item.status) ? (
                        <button type="button" className="btn" style={{ minWidth: 74 }} disabled={actionPending} onClick={() => runAction(() => onPause(item.id))}>
                          Pause
                        </button>
                      ) : (
                        <button type="button" className="btn btn-primary" style={{ minWidth: 74 }} disabled={actionPending} onClick={() => runAction(() => onResume(item.id))}>
                          {item.status === 'error' ? 'Retry' : 'Resume'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn"
                        style={{ minWidth: 74 }}
                        disabled={actionPending}
                        onClick={() => runAction(async () => {
                          await onCancel(item.id);
                          handleClose();
                        })}
                      >
                        Cancel
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Expandable Per-Connection Details (Exact IDM Signature!) */}
              {showDetails && item.segments.length > 0 && (
                <div className="win-prog-details">
                  <div className="win-prog-details-title">
                    Progress by connection
                  </div>

                  <div
                    className="segment-strip"
                    style={{
                      height: 11,
                      gridTemplateColumns: `repeat(${Math.max(1, Math.min(32, item.segments.length))}, minmax(0, 1fr))`,
                    }}
                  >
                    {item.segments.slice(0, 32).map((seg) => {
                      const segLen = seg.end >= seg.start ? seg.end - seg.start + 1 : 0;
                      const segPct =
                        seg.status === 'done'
                          ? 100
                          : segLen > 0
                          ? Math.min(100, (seg.downloaded / segLen) * 100)
                          : 0;
                      return (
                        <div key={seg.id} className="segment-cell">
                          <div
                            className={`segment-fill ${
                              seg.status === 'done' ? 'done' : seg.status === 'error' ? 'error' : ''
                            }`}
                            style={{ transform: `scaleX(${segPct / 100})` }}
                          />
                        </div>
                      );
                    })}
                  </div>

                  <div className="win-prog-conn-table-wrap">
                    <table className="win-table">
                      <thead>
                        <tr>
                          <th style={{ width: '12%' }}>N.</th>
                          <th style={{ width: '28%' }}>Downloaded</th>
                          <th style={{ width: '60%' }}>Info</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(item.segments.length > 0
                          ? item.segments
                          : [{ id: 0, start: 0, end: -1, downloaded: item.downloadedBytes, status: 'pending' as const }]
                        ).map((seg) => (
                          <tr key={seg.id}>
                            <td className="mono">{seg.id + 1}</td>
                            <td className="mono">
                              {seg.downloaded > 0 ? formatBytes(seg.downloaded) : ''}
                            </td>
                            <td>
                              {seg.status === 'done'
                                ? 'Complete'
                                : seg.status === 'active'
                                ? 'Receiving data...'
                                : seg.status === 'paused'
                                ? 'Paused'
                                : seg.status === 'error'
                                ? 'Error'
                                : 'Connecting...'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'limiter' && item.status !== 'completed' && item.status !== 'cancelled' && (
            <div className="win-tab-pane" style={{ padding: '4px 0' }}>
              <fieldset className="win-fieldset">
                <legend>Speed Limiter Settings</legend>
                <div className="win-check-list">
                  <label className="win-check-row">
                    <input
                      type="checkbox"
                      checked={limitEnabled}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setLimitEnabled(checked);
                        onSetSpeedLimit(item.id, checked ? Math.max(10, limitKbps) * 1024 : 0);
                      }}
                    />
                    <span>Use speed limiter</span>
                  </label>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                    <span>Maximum download speed:</span>
                    <input
                      type="number"
                      min={10}
                      max={100000}
                      className="input mono"
                      style={{ width: 92 }}
                      disabled={!limitEnabled}
                      value={limitKbps}
                      onChange={(e) => setLimitKbps(Number(e.target.value) || 50)}
                    />
                    <span>KB/s</span>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={!limitEnabled}
                      onClick={() => onSetSpeedLimit(item.id, Math.max(10, limitKbps) * 1024)}
                    >
                      Apply
                    </button>
                  </div>
                </div>
              </fieldset>
            </div>
          )}

          {tab === 'completion' && item.status !== 'completed' && item.status !== 'cancelled' && (
            <div className="win-tab-pane" style={{ padding: '4px 0' }}>
              <fieldset className="win-fieldset">
                <legend>When download completes</legend>
                <div className="win-check-list">
                  <label className="win-check-row">
                    <input
                      type="checkbox"
                      checked={completionOptions.openFile}
                      onChange={(e) => updateCompletionOption('openFile', e.target.checked)}
                    />
                    <span>Open file automatically</span>
                  </label>
                  <label className="win-check-row">
                    <input
                      type="checkbox"
                      checked={completionOptions.openFolder}
                      onChange={(e) => updateCompletionOption('openFolder', e.target.checked)}
                    />
                    <span>Open download folder</span>
                  </label>
                  <label className="win-check-row">
                    <input
                      type="checkbox"
                      checked={completionOptions.closeDialog}
                      onChange={(e) => updateCompletionOption('closeDialog', e.target.checked)}
                    />
                    <span>Close this dialog</span>
                  </label>
                </div>
              </fieldset>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
