import React from 'react';
import rizeIconUrl from '../assets/rize-icon.png';

interface RizeLogoProps {
  size?: number;
}

export const RizeLogo: React.FC<RizeLogoProps> = ({ size = 24 }) => (
  <img
    src={rizeIconUrl}
    alt="Rize"
    width={size}
    height={size}
    style={{
      display: 'block',
      flexShrink: 0,
      objectFit: 'cover',
    }}
  />
);
