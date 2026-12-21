import React from 'react';

interface TurboIconProps {
  active: boolean;
  spinning?: boolean;
  size?: number;
}

/**
 * Handcrafted mechanical turbocharger snail housing + 6-blade impeller wheel.
 * - OFF: stationary precision turbocharger outline.
 * - ON: impeller spools up (540deg mechanical spin) + 3 boost airflow streaks appear + Boost Amber core.
 * - ON + active download: impeller turns smoothly (gated by prefers-reduced-motion).
 */
export const TurboIcon: React.FC<TurboIconProps> = ({ active, spinning = false, size = 21 }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`turbo-svg ${active ? 'is-active' : ''} ${active && spinning ? 'is-spinning' : ''}`}
    >
      {/* Boost airflow streaks (fade & slide in when Turbo is ON) */}
      <g className="turbo-airflow" stroke="var(--turbo-accent)" strokeWidth="1.6" strokeLinecap="round">
        <line x1="18.2" y1="4.8" x2="22.4" y2="4.8" />
        <line x1="19.6" y1="7.5" x2="22.8" y2="7.5" />
        <line x1="18.8" y1="10.2" x2="21.8" y2="10.2" />
      </g>

      {/* Mechanical turbocharger volute / snail housing + top discharge nozzle */}
      <path
        className="turbo-housing"
        d="M11 4.5H16.8V8.5H15.2C16.7 9.8 17.6 11.7 17.6 13.8C17.6 17.6 14.5 20.6 10.7 20.6C6.9 20.6 3.8 17.5 3.8 13.7C3.8 9.9 6.8 6.8 10.6 6.8H11V4.5Z"
        fill={active ? 'var(--turbo-fill)' : 'none'}
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
      />

      {/* Outlet flange collar */}
      <line
        x1="16.8"
        y1="3.8"
        x2="16.8"
        y2="9.2"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
      />

      {/* Inner compressor intake ring */}
      <circle
        cx="10.7"
        cy="13.7"
        r="4.1"
        stroke={active ? 'var(--turbo-accent)' : 'currentColor'}
        strokeWidth="1.35"
      />

      {/* 6-blade rotating turbine impeller wheel centered at (10.7, 13.7) */}
      <g className="turbo-impeller" style={{ transformOrigin: '10.7px 13.7px' }}>
        <line x1="10.7" y1="10.1" x2="10.7" y2="17.3" stroke={active ? 'var(--turbo-accent)' : 'currentColor'} strokeWidth="1.45" strokeLinecap="round" />
        <line x1="7.6" y1="11.9" x2="13.8" y2="15.5" stroke={active ? 'var(--turbo-accent)' : 'currentColor'} strokeWidth="1.45" strokeLinecap="round" />
        <line x1="13.8" y1="11.9" x2="7.6" y2="15.5" stroke={active ? 'var(--turbo-accent)' : 'currentColor'} strokeWidth="1.45" strokeLinecap="round" />
        <circle cx="10.7" cy="13.7" r="1.45" fill={active ? 'var(--turbo-accent)' : 'currentColor'} />
      </g>
    </svg>
  );
};
