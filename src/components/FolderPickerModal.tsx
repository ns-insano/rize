import React, { useEffect, useState } from 'react';
import { ArrowUp, Folder, FolderPlus, HardDrive, Usb, X } from 'lucide-react';
import type { PcDriveInfo } from '../../shared/types';
import { RizeLogo } from './RizeLogo';
import { useDraggableDialog } from '../hooks/useDraggableDialog';

interface FolderPickerModalProps {
  initialDir: string;
  drives: PcDriveInfo[];
  onSelect: (dir: string) => void;
  onClose: () => void;
}

interface DirListing {
  current: string;
  parent: string | null;
  folders: { name: string; path: string }[];
  quickAccess: { name: string; path: string }[];
}

export const FolderPickerModal: React.FC<FolderPickerModalProps> = ({
  initialDir,
  drives,
  onSelect,
  onClose,
}) => {
  const [listing, setListing] = useState<DirListing | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [creating, setCreating] = useState(false);
  const onTitleMouseDown = useDraggableDialog();

  const loadDir = async (dir: string) => {
    try {
      const res = await fetch('/api/system/list-dir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dir }),
      });
      if (res.ok) {
        setListing(await res.json());
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadDir(initialDir);
  }, [initialDir]);

  const handleCreateFolder = async () => {
    if (!listing || !newFolderName.trim()) return;
    try {
      const res = await fetch('/api/system/mkdir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parentDir: listing.current, name: newFolderName.trim() }),
      });
      const data = await res.json();
      if (data.ok && data.path) {
        setNewFolderName('');
        setCreating(false);
        await loadDir(data.path);
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="modal-backdrop" style={{ zIndex: 140 }} role="dialog" aria-modal="true" aria-labelledby="fp-title">
      <div className="win-dialog win-fp-dialog">
        <div className="win-dialog-titlebar win-draggable" onMouseDown={onTitleMouseDown}>
          <div className="win-dialog-title-left">
            <RizeLogo size={15} />
            <span id="fp-title">Select Download Folder</span>
          </div>
          <button type="button" className="win-dialog-close" aria-label="Close" onClick={onClose}>
            <X size={13} aria-hidden="true" />
          </button>
        </div>

        {/* Path Bar */}
        <div className="win-fp-bar">
          <button
            type="button"
            className="btn btn-sm"
            disabled={!listing?.parent}
            onClick={() => listing?.parent && loadDir(listing.parent)}
            title="Up one level"
          >
            <ArrowUp size={12} aria-hidden="true" />
          </button>
          <input
            className="input mono"
            style={{ height: 24, fontSize: 11.5 }}
            value={listing?.current || initialDir}
            readOnly
          />
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setCreating((v) => !v)}
            title="New folder"
          >
            <FolderPlus size={12} aria-hidden="true" />
          </button>
        </div>

        {creating && (
          <div className="win-fp-bar" style={{ borderTop: 'none', paddingTop: 0 }}>
            <input
              className="input"
              style={{ height: 24, fontSize: 11.5 }}
              autoFocus
              placeholder="New folder name..."
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreateFolder();
                if (e.key === 'Escape') setCreating(false);
              }}
            />
            <button type="button" className="btn btn-sm btn-primary" onClick={handleCreateFolder}>
              Create
            </button>
          </div>
        )}

        {/* Explorer Body */}
        <div className="win-fp-body">
          <div className="win-fp-nav">
            {listing?.quickAccess.map((q) => (
              <button
                key={q.path}
                type="button"
                className={`win-tree-btn ${listing.current.toLowerCase() === q.path.toLowerCase() ? 'selected' : ''}`}
                onClick={() => loadDir(q.path)}
              >
                <Folder size={13} color="#D4A037" aria-hidden="true" />
                <span>{q.name}</span>
              </button>
            ))}

            {drives.length > 0 && <div className="win-tree-divider" />}

            {drives.map((d) => (
              <button
                key={d.letter}
                type="button"
                className={`win-tree-btn ${listing?.current.toUpperCase() === d.path.toUpperCase() ? 'selected' : ''}`}
                onClick={() => loadDir(d.path)}
              >
                {d.driveType === 'removable' ? (
                  <Usb size={13} color="#D97B38" aria-hidden="true" />
                ) : (
                  <HardDrive size={13} color="#6E9ECF" aria-hidden="true" />
                )}
                <span>
                  {d.letter} {d.label}
                </span>
              </button>
            ))}
          </div>

          <div className="win-fp-list">
            {!listing ? (
              <div style={{ padding: 14, color: 'var(--ink-muted)' }}>Loading...</div>
            ) : listing.folders.length === 0 ? (
              <div style={{ padding: 14, color: 'var(--ink-muted)' }}>No subfolders</div>
            ) : (
              listing.folders.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  className="win-fp-row"
                  onClick={() => loadDir(f.path)}
                >
                  <Folder size={14} color="#D4A037" fill="#D4A037" aria-hidden="true" />
                  <span>{f.name}</span>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="win-dialog-footer">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              if (listing?.current) onSelect(listing.current);
              onClose();
            }}
          >
            Select Folder
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
