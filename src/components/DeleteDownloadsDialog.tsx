import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { DownloadItem } from '../../shared/types';
import { RizeLogo } from './RizeLogo';

interface DeleteDownloadsDialogProps {
  items: DownloadItem[];
  onDelete: (id: string) => Promise<void>;
  onClose: () => void;
}

export function DeleteDownloadsDialog({ items, onDelete, onClose }: DeleteDownloadsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const single = items.length === 1;

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    cancelRef.current?.focus();
    return () => dialog?.close();
  }, []);

  const deleteFiles = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    const outcomes = await Promise.allSettled(items.map(item => onDelete(item.id)));
    if (outcomes.every(outcome => outcome.status === 'fulfilled')) {
      onClose();
    } else {
      setError(single ? 'The file could not be deleted. Close any app using it and try again.'
        : 'Some files could not be deleted. Close any apps using them and try again.');
      setPending(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="win-dialog win-delete-dialog"
      aria-labelledby="delete-title"
      aria-describedby="delete-description"
      onCancel={event => {
        event.preventDefault();
        if (!pending) onClose();
      }}
      onKeyDown={event => event.stopPropagation()}
    >
      <div className="win-dialog-titlebar">
        <div className="win-dialog-title-left">
          <RizeLogo size={15} />
          <span id="delete-title">{single ? 'Delete file from disk?' : `Delete ${items.length} files from disk?`}</span>
        </div>
        <button type="button" className="win-dialog-close" aria-label="Close" disabled={pending} onClick={onClose}>
          <X size={13} aria-hidden="true" />
        </button>
      </div>
      <div className="win-delete-body">
        {single && <strong title={items[0].fileName}>{items[0].fileName}</strong>}
        <p id="delete-description">{single ? 'This permanently deletes the file.' : 'This permanently deletes the selected files.'}</p>
        {error && <div className="notice-bar error" role="alert">{error}</div>}
      </div>
      <div className="win-dialog-footer">
        <button type="button" className="btn" ref={cancelRef} disabled={pending} onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-danger" disabled={pending} onClick={deleteFiles}>
          {pending ? 'Deleting…' : single ? 'Delete file' : 'Delete files'}
        </button>
      </div>
    </dialog>
  );
}
