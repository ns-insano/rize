import { useState } from 'react';
import { X } from 'lucide-react';
import type { DownloadItem, QueuePriority, RizeSettings } from '../../shared/types';
import { useDraggableDialog } from '../hooks/useDraggableDialog';
import { RizeLogo } from './RizeLogo';

interface QueueDialogProps {
  settings: RizeSettings;
  items: DownloadItem[];
  onSave: (settings: Partial<RizeSettings>) => Promise<void>;
  onPriority: (id: string, priority: QueuePriority) => Promise<void>;
  onClose: () => void;
}

export function QueueDialog({ settings, items, onSave, onPriority, onClose }: QueueDialogProps) {
  const [limit, setLimit] = useState(settings.maxConcurrentDownloads);
  const [startTime, setStartTime] = useState(() => {
    if (!settings.queueStartAt || settings.queueStartAt <= Date.now()) return '';
    const date = new Date(settings.queueStartAt);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const onTitleMouseDown = useDraggableDialog();
  const waiting = items.filter(item => item.status === 'queued').sort(
    (a, b) => Number(b.priority === 'high') - Number(a.priority === 'high') || a.createdAt - b.createdAt
  );

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The queue could not be updated.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="queue-title">
      <div className="win-dialog win-queue-dialog">
        <div className="win-dialog-titlebar win-draggable" onMouseDown={onTitleMouseDown}>
          <div className="win-dialog-title-left"><RizeLogo size={15} /><span id="queue-title">Download Queue</span></div>
          <button type="button" className="win-dialog-close" aria-label="Close dialog" onClick={onClose}><X size={13} /></button>
        </div>
        <div className="win-dialog-body win-queue-body">
          <label className="win-queue-control">
            Active download limit
            <select className="select" value={limit} onChange={event => setLimit(Number(event.target.value))}>
              {Array.from({ length: 8 }, (_, index) => index + 1).map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label className="win-queue-control">
            Scheduled start
            <input className="input" type="datetime-local" value={startTime}
              onChange={event => setStartTime(event.target.value)} />
          </label>
          <p>Scheduling a start pauses the queue until the selected local time.</p>
          <fieldset className="win-fieldset">
            <legend>Waiting ({waiting.length})</legend>
            {waiting.length ? (
              <ol className="win-queue-list">
                {waiting.map(item => (
                  <li key={item.id}>
                    <span title={item.fileName}>{item.fileName}</span>
                    <select className="select" aria-label={`Priority for ${item.fileName}`} value={item.priority ?? 'normal'}
                      disabled={busy} onChange={event => {
                        const priority = event.target.value as QueuePriority;
                        void run(() => onPriority(item.id, priority));
                      }}>
                      <option value="normal">Normal</option>
                      <option value="high">High</option>
                    </select>
                  </li>
                ))}
              </ol>
            ) : <p>No downloads are waiting.</p>}
          </fieldset>
          {error && <div className="notice-bar error" role="alert">{error}</div>}
        </div>
        <div className="win-dialog-footer">
          <button type="button" className="btn" onClick={onClose}>Close</button>
          <button type="button" className="btn btn-primary" disabled={busy}
            onClick={() => void run(async () => {
              const queueStartAt = startTime ? new Date(startTime).getTime() : 0;
              if (startTime && (!Number.isFinite(queueStartAt) || queueStartAt <= Date.now())) {
                throw new Error('Choose a start time in the future.');
              }
              await onSave({
                maxConcurrentDownloads: limit,
                queueStartAt,
                ...(queueStartAt ? { queuePaused: true } : {}),
              });
              onClose();
            })}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
