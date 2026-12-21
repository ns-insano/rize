import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { MediaFormat } from '../../shared/types';
import { RizeLogo } from './RizeLogo';
import { useDraggableDialog } from '../hooks/useDraggableDialog';

interface DownloadInfoModalProps {
  url: string;
  initialFormat: MediaFormat;
  defaultSaveDir: string;
  defaultConnections: 4 | 8 | 16 | 32;
  onPickFolder: (initialDir: string) => Promise<string | null>;
  onConfirm: (opts: {
    url: string;
    saveDir: string;
    fileName?: string;
    format: MediaFormat;
    connections: number;
    description?: string;
    startPaused: boolean;
    rememberPath: boolean;
  }) => Promise<void>;
  onClose: () => void;
}

function guessName(rawUrl: string, fmt: MediaFormat): string {
  try {
    const u = new URL(rawUrl);
    if (/(youtube\.com|youtu\.be)/i.test(u.hostname)) {
      const vid = u.searchParams.get('v') || u.pathname.split('/').pop() || 'video';
      return `${vid}.${fmt === 'mp3' ? 'mp3' : 'mp4'}`;
    }
    const base = u.pathname.split('/').pop();
    if (base && base.length > 0 && base !== '/') return decodeURIComponent(base);
  } catch {
    // ignore
  }
  return 'download';
}

function isVideoSite(raw: string): boolean {
  return /(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|fb\.watch|vimeo\.com|twitch\.tv|soundcloud\.com|x\.com|twitter\.com)/i.test(
    raw
  );
}

export const DownloadInfoModal: React.FC<DownloadInfoModalProps> = ({
  url,
  initialFormat,
  defaultSaveDir,
  defaultConnections,
  onPickFolder,
  onConfirm,
  onClose,
}) => {
  const videoSite = isVideoSite(url);
  const [format, setFormat] = useState<MediaFormat>(videoSite ? (initialFormat === 'mp3' ? 'mp3' : 'mp4') : 'auto');
  const [saveDir, setSaveDir] = useState<string>(defaultSaveDir);
  const [fileName, setFileName] = useState<string>(guessName(url, format));
  const [rememberPath, setRememberPath] = useState<boolean>(false);
  const [description, setDescription] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const onTitleMouseDown = useDraggableDialog();

  const handleClose = () => onClose();

  const handleBrowse = async () => {
    const picked = await onPickFolder(saveDir);
    if (picked) setSaveDir(picked);
  };

  const handleStart = async (startPaused: boolean) => {
    if (busy) return;
    if (!saveDir.trim() || (!videoSite && !fileName.trim())) {
      setError('Enter a download folder and file name.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await onConfirm({
        url,
        saveDir: saveDir.trim(),
        fileName: videoSite ? undefined : fileName.trim() || undefined,
        format: videoSite ? format : 'auto',
        connections: defaultConnections,
        description: description.trim() || undefined,
        startPaused,
        rememberPath,
      });
      handleClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The download could not be started.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="dl-info-title">
      <div className="win-dialog win-info-dialog">
        <div className="win-dialog-titlebar win-draggable" onMouseDown={onTitleMouseDown}>
          <div className="win-dialog-title-left">
            <RizeLogo size={15} />
            <span id="dl-info-title">Save Download</span>
          </div>
          <button type="button" className="win-dialog-close" aria-label="Close" onClick={handleClose}>
            <X size={13} aria-hidden="true" />
          </button>
        </div>

        <div className="win-info-main">
          {videoSite && (
            <div className="win-info-row">
              <label htmlFor="info-format">Format</label>
              <select id="info-format" className="select" value={format}
                onChange={(e) => setFormat(e.target.value as MediaFormat)}>
                <option value="mp4">MP4 video</option>
                <option value="mp3">MP3 audio</option>
              </select>
            </div>
          )}

          {!videoSite && (
            <div className="win-info-row">
              <label htmlFor="info-name">File name</label>
              <input id="info-name" className="input" value={fileName}
                onChange={(e) => setFileName(e.target.value)} />
            </div>
          )}

          <div className="win-info-row">
            <label htmlFor="info-folder">Save to</label>
            <div className="win-info-folder">
              <input id="info-folder" className="input" value={saveDir}
                onChange={(e) => setSaveDir(e.target.value)} />
              <button type="button" className="btn" onClick={handleBrowse}>Browse…</button>
            </div>
          </div>

          <label className="win-info-remember win-check-row">
            <input type="checkbox" checked={rememberPath}
              onChange={(e) => setRememberPath(e.target.checked)} />
            Use this folder for future downloads
          </label>

          <div className="win-info-row">
            <label htmlFor="info-desc">Description</label>
            <input id="info-desc" className="input" value={description}
              onChange={(e) => setDescription(e.target.value)} />
          </div>
          {error && <div className="notice-bar error" role="alert">{error}</div>}
        </div>

        <div className="win-info-footer">
          <button
            type="button"
            className="btn"
            style={{ minWidth: 112 }}
            disabled={busy}
            onClick={() => handleStart(true)}
          >
            Download Later
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ minWidth: 116 }}
            disabled={busy}
            onClick={() => handleStart(false)}
          >
            Start Download
          </button>
          <button type="button" className="btn" style={{ minWidth: 92 }} onClick={handleClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
