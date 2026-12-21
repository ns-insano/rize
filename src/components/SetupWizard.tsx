import React, { useState } from 'react';
import { FolderOpen, Gauge, ShieldCheck, Sliders } from 'lucide-react';
import { RizeLogo } from './RizeLogo';
import type { PowerProfile, RizeSettings } from '../../shared/types';

interface SetupWizardProps {
  settings: RizeSettings;
  onComplete: (updates: Partial<RizeSettings>) => Promise<void>;
  onPickFolder: () => Promise<string | null>;
}

export const SetupWizard: React.FC<SetupWizardProps> = ({
  settings,
  onComplete,
  onPickFolder,
}) => {
  const [profile, setProfile] = useState<PowerProfile>(settings.profile || 'turbo');
  const [connections, setConnections] = useState<4 | 8 | 16 | 32>(settings.defaultConnections || 16);
  const [focusMode, setFocusMode] = useState<boolean>(true);
  const [downloadDir, setDownloadDir] = useState<string>(settings.downloadDir);
  const [saving, setSaving] = useState(false);

  const selectProfile = (next: PowerProfile) => {
    setProfile(next);
    if (next === 'turbo') {
      setConnections(16);
      setFocusMode(true);
    } else if (next === 'balanced') {
      setConnections(8);
      setFocusMode(false);
    } else {
      setConnections(32);
      setFocusMode(true);
    }
  };

  const handleBrowse = async () => {
    const picked = await onPickFolder();
    if (picked) setDownloadDir(picked);
  };

  const handleStart = async () => {
    setSaving(true);
    try {
      await onComplete({
        setupCompleted: true,
        profile,
        defaultConnections: connections,
        focusModeEnabled: focusMode,
        downloadDir,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="setup-title">
      <div className="modal-card">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <RizeLogo size={30} />
            <span className="brand-name">Rize Turbo Setup</span>
          </div>
          <h2 id="setup-title" className="page-title" style={{ fontSize: 22 }}>
            Choose your download power mode
          </h2>
          <p className="page-subtitle">
            Rize splits files into parallel streams and clears Windows background congestion so your
            connection runs at full available speed.
          </p>
        </div>

        <div className="profile-grid">
          <button
            type="button"
            className={`profile-option ${profile === 'turbo' ? 'selected' : ''}`}
            onClick={() => selectProfile('turbo')}
          >
            <Gauge size={18} color="var(--accent-turbo)" aria-hidden="true" />
            <div className="profile-option-title">Full Turbo</div>
            <div className="profile-option-desc">
              16 parallel streams + Focus Mode on. Dedicates maximum bandwidth to downloads.
            </div>
          </button>

          <button
            type="button"
            className={`profile-option ${profile === 'custom' ? 'selected' : ''}`}
            onClick={() => selectProfile('custom')}
          >
            <Sliders size={18} color="var(--accent-turbo)" aria-hidden="true" />
            <div className="profile-option-title">Max 32-Stream</div>
            <div className="profile-option-desc">
              32 parallel streams + Focus Mode on. Best for large ISOs, games, and high-speed fiber.
            </div>
          </button>

          <button
            type="button"
            className={`profile-option ${profile === 'balanced' ? 'selected' : ''}`}
            onClick={() => selectProfile('balanced')}
          >
            <ShieldCheck size={18} color="var(--signal-live)" aria-hidden="true" />
            <div className="profile-option-title">Balanced</div>
            <div className="profile-option-desc">
              8 parallel streams. Fast downloads while keeping browsing and video calls smooth.
            </div>
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10, alignItems: 'end' }}>
          <div>
            <label htmlFor="wizard-dir" className="metric-label" style={{ display: 'block', marginBottom: 6 }}>
              Download folder
            </label>
            <input
              id="wizard-dir"
              className="input mono"
              value={downloadDir}
              readOnly
            />
          </div>
          <button type="button" className="btn" onClick={handleBrowse}>
            <FolderOpen size={15} aria-hidden="true" />
            Browse
          </button>
        </div>

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 12px',
            borderRadius: 8,
            background: 'var(--inset)',
            border: '1px solid var(--border)',
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={focusMode}
            onChange={(e) => setFocusMode(e.target.checked)}
          />
          <span style={{ fontSize: 13 }}>
            Enable <strong>Full-Power Focus Mode</strong> on launch (elevate Rize priority, flush DNS,
            and pause Windows background update sharing when running as Admin)
          </span>
        </label>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleStart}
            disabled={saving}
          >
            {saving ? 'Applying...' : 'Launch Rize'}
          </button>
        </div>
      </div>
    </div>
  );
};
