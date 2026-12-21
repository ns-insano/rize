import React, { useState } from 'react';
import { X } from 'lucide-react';
import { RizeLogo } from './RizeLogo';
import { useDraggableDialog } from '../hooks/useDraggableDialog';

interface BatchDownloadModalProps {
  onStartBatch: (urls: string[]) => Promise<void>;
  onClose: () => void;
}

export const BatchDownloadModal: React.FC<BatchDownloadModalProps> = ({
  onStartBatch,
  onClose,
}) => {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const onTitleMouseDown = useDraggableDialog();

  const parsedUrls = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^https?:\/\//i.test(l));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedUrls.length === 0) return;
    setBusy(true);
    try {
      await onStartBatch(parsedUrls);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="batch-title">
      <div className="win-dialog" style={{ maxWidth: 480 }}>
        <div className="win-dialog-titlebar win-draggable" onMouseDown={onTitleMouseDown}>
          <div className="win-dialog-title-left">
            <RizeLogo size={15} />
            <span id="batch-title">Add batch download</span>
          </div>
          <button type="button" className="win-dialog-close" aria-label="Close" onClick={onClose}>
            <X size={13} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="win-dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label htmlFor="batch-urls">Paste one URL per line:</label>
            <textarea
              id="batch-urls"
              className="input"
              rows={6}
              style={{ height: 'auto', padding: 8, resize: 'vertical' }}
              autoFocus
              placeholder="https://example.com/file1.zip&#10;https://example.com/file2.zip"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>

          <div className="win-dialog-footer">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || parsedUrls.length === 0}
            >
              {busy ? 'Starting...' : `Start ${parsedUrls.length} Download${parsedUrls.length === 1 ? '' : 's'}`}
            </button>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
