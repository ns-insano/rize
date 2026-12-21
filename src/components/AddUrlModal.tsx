import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { MediaFormat, MediaQuality } from '../../shared/types';
import { RizeLogo } from './RizeLogo';
import { useDraggableDialog } from '../hooks/useDraggableDialog';

interface AddUrlModalProps {
  defaultConnections: 4 | 8 | 16 | 32;
  onAdd: (
    url: string,
    connections: number,
    format: MediaFormat,
    askFolderFirst: boolean,
    quality: MediaQuality
  ) => Promise<void>;
  onClose: () => void;
}

function isVideoSite(raw: string): boolean {
  return /(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|fb\.watch|vimeo\.com|twitch\.tv|soundcloud\.com|x\.com|twitter\.com)/i.test(
    raw
  );
}

export const AddUrlModal: React.FC<AddUrlModalProps> = ({
  defaultConnections,
  onAdd,
  onClose,
}) => {
  const [url, setUrl] = useState('');
  const [format, setFormat] = useState<MediaFormat>('auto');
  const [quality, setQuality] = useState<MediaQuality>('best');
  const [askFolderFirst, setAskFolderFirst] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onTitleMouseDown = useDraggableDialog();

  const videoDetected = isVideoSite(url);

  const handleClose = () => onClose();

  const startImmediate = async (rawUrl: string, chosenFmt: MediaFormat, chosenQual: MediaQuality) => {
    if (submitting) return;
    const trimmed = rawUrl.trim();
    if (!/^https?:\/\/[^\s]+$/i.test(trimmed)) {
      setError('Enter a complete HTTP or HTTPS link.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onAdd(
        trimmed,
        defaultConnections,
        isVideoSite(trimmed) ? chosenFmt : 'auto',
        askFolderFirst,
        chosenQual
      );
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start download.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUrlChange = (val: string) => {
    setUrl(val);
    if (isVideoSite(val) && format === 'auto') setFormat('mp4');
    else if (!isVideoSite(val) && format !== 'auto') setFormat('auto');
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData?.getData('text')?.trim() || '';
    if (!/^https?:\/\/\S+/i.test(pasted)) return;
    e.preventDefault();
    const isVid = isVideoSite(pasted);
    const nextFmt: MediaFormat = isVid ? (format === 'mp3' ? 'mp3' : 'mp4') : 'auto';
    setUrl(pasted);
    setFormat(nextFmt);
    // Direct file links start immediately on paste; video links let user pick Quality / MP3 if they want, or click OK
    if (!askFolderFirst && !isVid) {
      void startImmediate(pasted, nextFmt, quality);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) {
      setError('Enter a valid http:// or https:// address.');
      return;
    }
    await startImmediate(url, videoDetected ? format : 'auto', quality);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="add-url-title">
      <div className="win-dialog win-dialog-compact">
        <div className="win-dialog-titlebar win-draggable" onMouseDown={onTitleMouseDown}>
          <div className="win-dialog-title-left">
            <RizeLogo size={15} />
            <span id="add-url-title">Add Download</span>
          </div>
          <button type="button" className="win-dialog-close" aria-label="Close" onClick={handleClose}>
            <X size={13} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="win-addurl-form" autoComplete="off">
          <div className="win-addurl-grid">
            <label htmlFor="idm-url-input" className="win-addurl-label">
              Address
            </label>
            <input
              id="idm-url-input"
              type="url"
              name="rize_dl_addr"
              autoComplete="off"
              spellCheck={false}
              className="input"
              autoFocus
              placeholder="Paste a download link"
              value={url}
              onPaste={handlePaste}
              onChange={(e) => handleUrlChange(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" style={{ minWidth: 74 }} disabled={submitting}>
              {submitting ? 'Starting…' : askFolderFirst ? 'Next' : 'Download'}
            </button>

            <div />
            <div className="win-addurl-sub" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              {videoDetected && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <select
                    className="select"
                    aria-label="Download Format"
                    style={{ height: 25, fontSize: 11.5 }}
                    value={format === 'mp3' ? 'mp3' : 'mp4'}
                    onChange={(e) => setFormat(e.target.value as MediaFormat)}
                  >
                    <option value="mp4">MP4 Video</option>
                    <option value="mp3">MP3 Audio</option>
                  </select>
                  {format !== 'mp3' && (
                    <select
                      className="select"
                      aria-label="Video Quality"
                      style={{ height: 25, fontSize: 11.5 }}
                      value={quality}
                      onChange={(e) => setQuality(e.target.value as MediaQuality)}
                    >
                      <option value="best">Best available</option>
                      <option value="2160p">4K (2160p)</option>
                      <option value="1080p">1080p</option>
                      <option value="720p">720p</option>
                      <option value="480p">480p</option>
                      <option value="360p">360p</option>
                    </select>
                  )}
                </div>
              )}
              <label className="win-check-row" style={{ color: 'var(--ink-secondary)' }}>
                <input
                  type="checkbox"
                  checked={askFolderFirst}
                  onChange={(e) => setAskFolderFirst(e.target.checked)}
                />
                <span>Choose save location</span>
              </label>
            </div>
            <button type="button" className="btn" style={{ minWidth: 74 }} onClick={handleClose}>
              Cancel
            </button>
          </div>

          {error && (
            <div className="notice-bar error" style={{ marginTop: 8 }}>
              <span>{error}</span>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
