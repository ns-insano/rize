import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { RizeVersions } from '../../shared/types';
import { getRizeApi } from '../api/rizeBridge';
import { RizeLogo } from './RizeLogo';
import { useDraggableDialog } from '../hooks/useDraggableDialog';

export function VersionsDialog({ onClose }: { onClose: () => void }) {
  const [versions, setVersions] = useState<RizeVersions | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const onTitleMouseDown = useDraggableDialog();

  useEffect(() => {
    let current = true;
    setError('');
    setVersions(null);
    getRizeApi().getVersions().then(result => {
      if (current) setVersions(result);
    }).catch(() => {
      if (current) setError('Version information is unavailable.');
    });
    return () => { current = false; };
  }, [revision]);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="versions-title">
      <div className="win-dialog win-help-dialog">
        <div className="win-dialog-titlebar win-draggable" onMouseDown={onTitleMouseDown}>
          <div className="win-dialog-title-left"><RizeLogo size={15} /><span id="versions-title">Versions</span></div>
          <button type="button" className="win-dialog-close" aria-label="Close dialog" onClick={onClose}><X size={13} /></button>
        </div>
        <div className="win-dialog-body">
          {versions ? (
            <dl className="win-versions-grid">
              <dt>Rize</dt><dd>{versions.app} {versions.app.includes('-beta') && '(Beta)'}</dd>
              <dt>Extension files</dt><dd>{versions.availableExtension}</dd>
              <dt>Connected extension</dt><dd>{versions.connectedExtension ?? 'Not reported this session'}</dd>
              <dt>yt-dlp</dt><dd>{versions.ytDlp ?? 'Not found'}</dd>
              <dt>FFmpeg</dt><dd>{versions.ffmpeg ?? 'Not found'}</dd>
            </dl>
          ) : <p role="status">{error || 'Reading versions…'}</p>}
          {versions?.connectedExtension && versions.availableExtension !== versions.connectedExtension && (
            <p>Reload Rize on the browser’s Extensions page, then refresh the video tab.</p>
          )}
          {versions && (!versions.ytDlp || !versions.ffmpeg) && (
            <p>Put the Windows media tools in <code>%USERPROFILE%\.rize\bin</code> or install them on PATH.</p>
          )}
        </div>
        <div className="win-dialog-footer">
          <button type="button" className="btn" onClick={() => setRevision(value => value + 1)}>Refresh</button>
          <button type="button" className="btn" autoFocus onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
