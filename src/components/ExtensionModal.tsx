import React, { useState } from 'react';
import { Check, Chrome, FolderOpen, Globe, X } from 'lucide-react';
import { RizeLogo } from './RizeLogo';
import { useDraggableDialog } from '../hooks/useDraggableDialog';

interface ExtensionModalProps {
  onClose: () => void;
}

export const ExtensionModal: React.FC<ExtensionModalProps> = ({ onClose }) => {
  const [status, setStatus] = useState<string | null>(null);
  const [openedFolder, setOpenedFolder] = useState(false);
  const onTitleMouseDown = useDraggableDialog();

  const handleOpenFolder = async () => {
    try {
      const response = await fetch('/api/extension/open-folder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (!response.ok) throw new Error('Could not open folder.');
      setOpenedFolder(true);
      setStatus('Extension folder opened in Explorer.');
    } catch {
      setStatus('Could not open folder.');
    }
  };

  const handleInstallInMainBrowser = async (browser: 'chrome' | 'edge') => {
    try {
      const res = await fetch('/api/extension/open-chrome-ext', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ browser }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || 'The browser could not be opened.');
      try {
        await navigator.clipboard.writeText(data.path);
        setStatus('Extensions page opened. The extension folder path was copied.');
      } catch {
        setStatus('Extensions page opened. Select Open Folder to find the extension.');
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not open browser extensions page.');
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ext-title">
      <div className="win-dialog" style={{ maxWidth: 490 }}>
        <div className="win-dialog-titlebar win-draggable" onMouseDown={onTitleMouseDown}>
          <div className="win-dialog-title-left">
            <RizeLogo size={16} />
            <span id="ext-title">Browser Integration</span>
          </div>
          <button type="button" className="win-dialog-close" aria-label="Close" onClick={onClose}>
            <X size={13} aria-hidden="true" />
          </button>
        </div>

        <div className="win-dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <fieldset className="win-fieldset">
            <legend>Chrome and Edge</legend>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => handleInstallInMainBrowser('chrome')}
              >
                <Chrome size={13} aria-hidden="true" />
                Setup in Chrome
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => handleInstallInMainBrowser('edge')}
              >
                <Globe size={13} aria-hidden="true" />
                Setup in Edge
              </button>
              <button type="button" className="btn" onClick={handleOpenFolder}>
                {openedFolder ? <Check size={13} aria-hidden="true" /> : <FolderOpen size={13} aria-hidden="true" />}
                {openedFolder ? 'Folder Opened' : 'Open Folder'}
              </button>
            </div>
            <ol className="ext-steps" style={{ marginTop: 10 }}>
              <li>
                Click <strong>Setup in Chrome</strong> to copy the extension path and open{' '}
                <code className="mono">chrome://extensions</code>.
              </li>
              <li>
                Enable <strong>Developer mode</strong>, click <strong>Load unpacked</strong>, press{' '}
                <code className="mono">Ctrl+V</code>, then press <strong>Enter</strong>.
              </li>
            </ol>
          </fieldset>

          <fieldset className="win-fieldset">
            <legend>Other browsers</legend>
            <p>For Brave, Vivaldi, or Opera, open the browser’s Extensions page and load the Rize folder using Developer mode.</p>
            <p>For Firefox beta testing, open <code>about:debugging</code>, choose <strong>This Firefox</strong>, then <strong>Load Temporary Add-on</strong>. Select <code>manifest.json</code> from the same folder.</p>
          </fieldset>

          {status && (
            <div className="notice-bar">
              <span>{status}</span>
            </div>
          )}
        </div>

        <div className="win-dialog-footer">
          <button type="button" className="btn" style={{ minWidth: 74 }} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
