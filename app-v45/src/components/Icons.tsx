import React from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

const base = (size = 20, className = '') => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.85,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className,
  'aria-hidden': true,
});

export const IconToday: React.FC<IconProps> = ({ size, className }) => (
  <svg {...base(size, className)}><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z" /></svg>
);
export const IconHistory: React.FC<IconProps> = ({ size, className }) => (
  <svg {...base(size, className)}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
);
export const IconPlus: React.FC<IconProps> = ({ size, className }) => (
  <svg {...base(size, className)}><path d="M12 5v14M5 12h14" /></svg>
);
export const IconAnalytics: React.FC<IconProps> = ({ size, className }) => (
  <svg {...base(size, className)}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>
);
export const IconMore: React.FC<IconProps> = ({ size, className }) => (
  <svg {...base(size, className)}><circle cx="5" cy="12" r="1.5" fill="currentColor" /><circle cx="12" cy="12" r="1.5" fill="currentColor" /><circle cx="19" cy="12" r="1.5" fill="currentColor" /></svg>
);
export const IconFeed: React.FC<IconProps> = ({ size, className }) => (
  <svg {...base(size, className)}><path d="M9 3h6M10 3v3l-2.5 3.5A2 2 0 0 0 7 10.7V19a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-8.3a2 2 0 0 0-.5-1.2L14 6V3" /><path d="M8 14h8" /></svg>
);
export const IconDiaper: React.FC<IconProps> = ({ size, className }) => (
  <svg {...base(size, className)}><path d="M4 7h16v3a8 8 0 0 1-16 0V7z" /><path d="M4 10h3a3 3 0 0 1 3 3v4M20 10h-3a3 3 0 0 0-3 3v4" /></svg>
);
export const IconSleep: React.FC<IconProps> = ({ size, className }) => (
  <svg {...base(size, className)}><path d="M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z" /></svg>
);
export const IconGrowth: React.FC<IconProps> = ({ size, className }) => (
  <svg {...base(size, className)}><path d="M3 17l6-6 4 4 8-8" /><path d="M17 7h4v4" /></svg>
);
export const IconHealth: React.FC<IconProps> = ({ size, className }) => (
  <svg {...base(size, className)}><path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" /></svg>
);
export const IconFamily: React.FC<IconProps> = ({ size, className }) => (
  <svg {...base(size, className)}><circle cx="8" cy="8" r="3" /><circle cx="17" cy="9.5" r="2.2" /><path d="M2.5 20c0-3.6 2.4-6 5.5-6s5.5 2.4 5.5 6M14.5 15.2c3.6-1 6.8 1 7 4.8" /></svg>
);
export const IconSun: React.FC<IconProps> = ({ size, className }) => (
  <svg {...base(size, className)}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
);
export const IconMoon: React.FC<IconProps> = ({ size, className }) => (
  <svg {...base(size, className)}><path d="M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z" /></svg>
);
export const IconEdit: React.FC<IconProps> = ({ size, className }) => (
  <svg {...base(size, className)}><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
);
export const IconTrash: React.FC<IconProps> = ({ size, className }) => (
  <svg {...base(size, className)}><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
);
export const IconClose: React.FC<IconProps> = ({ size, className }) => (
  <svg {...base(size, className)}><path d="M18 6 6 18M6 6l12 12" /></svg>
);
