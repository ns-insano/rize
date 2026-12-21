import React from 'react';

interface IconProps {
  size?: number;
}

export const IconAddUrl: React.FC<IconProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect
      x="3.5"
      y="3.5"
      width="17"
      height="17"
      rx="4"
      fill="var(--accent-brand-soft)"
      stroke="currentColor"
      strokeWidth="1.65"
    />
    <path d="M12 7.5V16.5M7.5 12H16.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const IconResume: React.FC<IconProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="8.5" fill="var(--signal-live-soft)" stroke="currentColor" strokeWidth="1.6" />
    <path d="M10.2 8.6L16.2 12L10.2 15.4V8.6Z" fill="var(--signal-live)" stroke="var(--signal-live)" strokeWidth="1" strokeLinejoin="round" />
  </svg>
);

export const IconStop: React.FC<IconProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.6" />
    <rect x="8.8" y="8.8" width="6.4" height="6.4" rx="1.2" fill="currentColor" />
  </svg>
);

export const IconStopAll: React.FC<IconProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <polygon
      points="8.2,3.5 15.8,3.5 20.5,8.2 20.5,15.8 15.8,20.5 8.2,20.5 3.5,15.8 3.5,8.2"
      fill="var(--signal-danger-soft)"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <line x1="8.5" y1="12" x2="15.5" y2="12" stroke="var(--signal-danger)" strokeWidth="2.1" strokeLinecap="round" />
  </svg>
);

export const IconDelete: React.FC<IconProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M4.5 7H19.5" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
    <path d="M9.2 7V5.2C9.2 4.5 9.8 4 10.4 4H13.6C14.2 4 14.8 4.5 14.8 5.2V7" stroke="currentColor" strokeWidth="1.6" />
    <path d="M6.8 7L7.6 18.8C7.7 19.6 8.3 20.2 9.1 20.2H14.9C15.7 20.2 16.3 19.6 16.4 18.8L17.2 7" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    <line x1="10.2" y1="10.5" x2="10.2" y2="16.8" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" />
    <line x1="13.8" y1="10.5" x2="13.8" y2="16.8" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" />
  </svg>
);

export const IconClearDone: React.FC<IconProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M4.5 7H14.5M4.5 11.5H12M4.5 16H9.5" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
    <path d="M12.5 15.8L15.2 18.5L20.2 12.2" stroke="var(--signal-live)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconBrowser: React.FC<IconProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" stroke="currentColor" strokeWidth="1.6" />
    <line x1="3.5" y1="8.8" x2="20.5" y2="8.8" stroke="currentColor" strokeWidth="1.5" />
    <path d="M12 11.4V16.6M9.6 14.5L12 16.9L14.4 14.5" stroke="var(--accent-brand)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IconOptions: React.FC<IconProps> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 14.8C13.55 14.8 14.8 13.55 14.8 12C14.8 10.45 13.55 9.2 12 9.2C10.45 9.2 9.2 10.45 9.2 12C9.2 13.55 10.45 14.8 12 14.8Z"
      stroke="currentColor"
      strokeWidth="1.65"
    />
    <path
      d="M19.2 13.2V10.8L17.3 10.2C17.1 9.6 16.9 9 16.5 8.5L17.4 6.7L15.7 5L13.9 5.9C13.4 5.5 12.8 5.3 12.2 5.1L11.6 3.2H9.2L8.6 5.1C8 5.3 7.4 5.5 6.9 5.9L5.1 5L3.4 6.7L4.3 8.5C3.9 9 3.7 9.6 3.5 10.2L1.6 10.8V13.2L3.5 13.8C3.7 14.4 3.9 15 4.3 15.5L3.4 17.3L5.1 19L6.9 18.1C7.4 18.5 8 18.7 8.6 18.9L9.2 20.8H11.6L12.2 18.9C12.8 18.7 13.4 18.5 13.9 18.1L15.7 19L17.4 17.3L16.5 15.5C16.9 15 17.1 14.4 17.3 13.8L19.2 13.2Z"
      transform="translate(1.6, 0)"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
  </svg>
);
