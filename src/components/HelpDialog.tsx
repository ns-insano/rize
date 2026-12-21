import { X } from 'lucide-react';
import { RizeLogo } from './RizeLogo';
import { useDraggableDialog } from '../hooks/useDraggableDialog';

export type HelpTopic = 'guide' | 'shortcuts' | 'about';

export const RIZE_SHORTCUTS = [
  ['Ctrl+N', 'Add a download'],
  ['Ctrl+V', 'Download a copied link from the main window'],
  ['Ctrl+F', 'Find a download by name'],
  ['Enter', 'Open a selected file or show its progress'],
  ['Space', 'Pause or resume the selected download'],
  ['Delete', 'Remove selected downloads from the list'],
  ['Esc', 'Close the current menu or dialog'],
] as const;

export function HelpDialog({ topic, onClose }: { topic: HelpTopic; onClose: () => void }) {
  const onTitleMouseDown = useDraggableDialog();
  const title = topic === 'guide' ? 'Rize Help' : topic === 'shortcuts' ? 'Keyboard Shortcuts' : 'About Rize';

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="rize-help-title">
      <div className="win-dialog win-help-dialog">
        <div className="win-dialog-titlebar win-draggable" onMouseDown={onTitleMouseDown}>
          <div className="win-dialog-title-left">
            <RizeLogo size={16} />
            <span id="rize-help-title">{title}</span>
          </div>
          <button type="button" className="win-dialog-close" aria-label="Close dialog" onClick={onClose}>
            <X size={13} aria-hidden="true" />
          </button>
        </div>
        <div className="win-dialog-body win-help-body">
          {topic === 'guide' && (
            <dl>
              <dt>Add a download</dt>
              <dd>Paste a file link in the main window, or choose Add URL to set the format or save location first.</dd>
              <dt>Manage downloads</dt>
              <dd>Double-click a row to open the file or view its progress. Right-click for file and download actions.</dd>
              <dt>Browser downloads</dt>
              <dd>Open Help → Browser extension to set up Chrome or Edge.</dd>
            </dl>
          )}
          {topic === 'shortcuts' && (
            <dl className="win-help-shortcuts">
              {RIZE_SHORTCUTS.map(([key, description]) => (
                <div key={key}>
                  <dt><kbd>{key}</kbd></dt>
                  <dd>{description}</dd>
                </div>
              ))}
            </dl>
          )}
          {topic === 'about' && (
            <dl>
              <dt>Rize Download Accelerator</dt>
              <dd>An open-source Windows download manager for files, video, and audio.</dd>
              <dt>License</dt>
              <dd>MIT</dd>
            </dl>
          )}
        </div>
        <div className="win-dialog-footer">
          <button type="button" className="btn" autoFocus onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
