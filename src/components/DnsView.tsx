import React, { useEffect, useState } from 'react';
import { Check, Gauge, RotateCcw } from 'lucide-react';
import type { DnsProviderResult } from '../../shared/types';
import { getRizeApi } from '../api/rizeBridge';

interface DnsViewProps {
  currentDns: string[];
  onDnsChanged: () => Promise<void>;
}

export const DnsView: React.FC<DnsViewProps> = ({ currentDns, onDnsChanged }) => {
  const [providers, setProviders] = useState<DnsProviderResult[]>([]);
  const [testing, setTesting] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    getRizeApi().getDnsProviders().then(setProviders).catch(() => undefined);
  }, []);

  const handleBenchmark = async () => {
    setTesting(true);
    setNotice(null);
    setProviders((prev) => prev.map((p) => ({ ...p, status: 'testing', latencyMs: null })));
    try {
      const results = await getRizeApi().benchmarkDns();
      setProviders(results);
      const fastest = results.find((r) => r.latencyMs !== null);
      if (fastest) {
        setNotice({
          ok: true,
          text: `Fastest DNS on your connection right now: ${fastest.name} (${fastest.latencyMs} ms).`,
        });
      }
    } finally {
      setTesting(false);
    }
  };

  const handleApply = async (provider: DnsProviderResult) => {
    setApplyingId(provider.id);
    setNotice(null);
    try {
      const res = await getRizeApi().applyDns(provider.primary, provider.secondary);
      setNotice({ ok: res.ok, text: res.message });
      if (res.ok) await onDnsChanged();
    } finally {
      setApplyingId(null);
    }
  };

  const handleApplyFastest = async () => {
    const fastest = providers.find((p) => p.latencyMs !== null);
    if (!fastest) {
      await handleBenchmark();
      return;
    }
    await handleApply(fastest);
  };

  const handleReset = async () => {
    setApplyingId('reset');
    setNotice(null);
    try {
      const res = await getRizeApi().resetDns();
      setNotice({ ok: res.ok, text: res.message });
      if (res.ok) await onDnsChanged();
    } finally {
      setApplyingId(null);
    }
  };

  const fastestTested = providers.find((p) => p.latencyMs !== null);
  const maxLatency = Math.max(
    40,
    ...providers.map((p) => (p.latencyMs !== null ? p.latencyMs : 0))
  );

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">DNS Lab</h1>
          <p className="page-subtitle">
            Measure real DNS lookup latency from your PC and switch to the fastest resolver in one click.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={testing}
            onClick={handleBenchmark}
          >
            <Gauge size={15} aria-hidden="true" />
            {testing ? 'Benchmarking...' : 'Run DNS Benchmark'}
          </button>

          {fastestTested && (
            <button
              type="button"
              className="btn"
              disabled={applyingId !== null}
              onClick={handleApplyFastest}
            >
              Apply Fastest ({fastestTested.name})
            </button>
          )}

          <button
            type="button"
            className="btn"
            disabled={applyingId !== null}
            onClick={handleReset}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Reset to Auto
          </button>
        </div>
      </div>

      <div className="panel-tight" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>Current Active IPv4 DNS:</span>
        <span className="mono" style={{ fontSize: 13, fontWeight: 600 }}>
          {currentDns.length > 0 ? currentDns.join('  /  ') : 'Automatic (DHCP)'}
        </span>
      </div>

      {notice && (
        <div className={`notice-bar ${notice.ok ? '' : 'error'}`}>
          <span>{notice.text}</span>
          <button type="button" className="btn btn-sm" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="panel" style={{ padding: 0, overflow: 'hidden' }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Provider</th>
              <th>Primary / Secondary</th>
              <th>Measured Latency</th>
              <th style={{ textAlign: 'right' }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {providers.map((p, index) => {
              const isActive = currentDns.includes(p.primary);
              const barPct =
                p.latencyMs !== null ? Math.max(8, Math.min(100, (p.latencyMs / maxLatency) * 100)) : 0;

              return (
                <tr key={p.id}>
                  <td>
                    <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span>{p.name}</span>
                      {index === 0 && p.latencyMs !== null && (
                        <span className="status-tag status-completed">Fastest</span>
                      )}
                      {isActive && <span className="status-tag status-downloading">Active</span>}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 2 }}>
                      {p.tagline}
                    </div>
                  </td>
                  <td className="mono" style={{ color: 'var(--ink-secondary)' }}>
                    {p.primary} / {p.secondary}
                  </td>
                  <td className="mono">
                    {p.status === 'testing' ? (
                      <span style={{ color: 'var(--ink-muted)' }}>Testing...</span>
                    ) : p.status === 'timeout' ? (
                      <span style={{ color: 'var(--signal-danger)' }}>Timeout</span>
                    ) : p.latencyMs !== null ? (
                      <>
                        <span className="latency-bar-track">
                          <span className="latency-bar-fill" style={{ width: `${barPct}%` }} />
                        </span>
                        <strong>{p.latencyMs} ms</strong>
                      </>
                    ) : (
                      <span style={{ color: 'var(--ink-muted)' }}>Not tested</span>
                    )}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${isActive ? '' : 'btn-primary'}`}
                      disabled={applyingId !== null}
                      onClick={() => handleApply(p)}
                    >
                      {isActive ? (
                        <>
                          <Check size={13} aria-hidden="true" />
                          Applied
                        </>
                      ) : applyingId === p.id ? (
                        'Applying...'
                      ) : (
                        'Apply DNS'
                      )}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
};
