import React from 'react';
import { FolderOpen, Moon, Sliders, Sun } from 'lucide-react';
import type { RizeSettings } from '../../shared/types';

interface SettingsViewProps {
  settings: RizeSettings;
  onUpdateSettings: (partial: Partial<RizeSettings>) => Promise<void>;
  onPickFolder: () => Promise<string | null>;
  onReopenWizard: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onUpdateSettings,
  onPickFolder,
  onReopenWizard,
}) => {
  const handlePick = async () => {
    const picked = await onPickFolder();
    if (picked) {
      await onUpdateSettings({ downloadDir: picked });
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">
            Configure Rize stream defaults, download location, appearance, and power profiles.
          </p>
        </div>

        <button type="button" className="btn" onClick={onReopenWizard}>
          <Sliders size={14} aria-hidden="true" />
          Open Setup Wizard
        </button>
      </div>

      <div className="panel">
        <div className="settings-row">
          <div>
            <div className="settings-label">Default Parallel Streams</div>
            <div className="settings-desc">
              Number of simultaneous HTTP range connections opened per file when the server supports ranges.
            </div>
          </div>
          <select
            className="select mono"
            aria-label="Default parallel streams"
            value={settings.defaultConnections}
            onChange={(e) =>
              onUpdateSettings({
                defaultConnections: Number(e.target.value) as 4 | 8 | 16 | 32,
              })
            }
          >
            <option value={4}>4 Streams</option>
            <option value={8}>8 Streams (Balanced)</option>
            <option value={16}>16 Streams (Full Turbo)</option>
            <option value={32}>32 Streams (Max Overdrive)</option>
          </select>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Download Folder</div>
            <div className="settings-desc mono">{settings.downloadDir}</div>
          </div>
          <button type="button" className="btn" onClick={handlePick}>
            <FolderOpen size={14} aria-hidden="true" />
            Change Folder
          </button>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Appearance</div>
            <div className="settings-desc">
              Switch between high-contrast Obsidian Dark and crisp Light theme.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className={`btn btn-sm ${settings.theme === 'dark' ? 'btn-primary' : ''}`}
              onClick={() => onUpdateSettings({ theme: 'dark' })}
            >
              <Moon size={13} aria-hidden="true" />
              Dark
            </button>
            <button
              type="button"
              className={`btn btn-sm ${settings.theme === 'light' ? 'btn-primary' : ''}`}
              onClick={() => onUpdateSettings({ theme: 'light' })}
            >
              <Sun size={13} aria-hidden="true" />
              Light
            </button>
          </div>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Automatic Segment Retry</div>
            <div className="settings-desc">
              Automatically recover dropped stream chunks during unstable Wi-Fi or ISP hiccups.
            </div>
          </div>
          <input
            type="checkbox"
            aria-label="Automatic segment retry"
            checked={settings.autoRetry}
            onChange={(e) => onUpdateSettings({ autoRetry: e.target.checked })}
          />
        </div>
      </div>

      <div className="panel">
        <div style={{ fontWeight: 700, fontSize: 15 }}>About Rize</div>
        <p className="page-subtitle" style={{ marginTop: 6 }}>
          Rize v1.0.0 is free, open-source software licensed under the MIT License. Built for transparent,
          verifiable download acceleration and Windows network optimization without telemetry or ads.
        </p>
      </div>
    </>
  );
};
