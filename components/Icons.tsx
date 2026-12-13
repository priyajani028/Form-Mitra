/**
 * The app's line icons: 24 x 24 strokes in the current text colour, hidden from screen readers (the button around an
 * icon carries the label). Each takes an optional `size` in pixels (24 by default).
 */
import type { ReactNode } from 'react';

const S = (p: { size?: number; children: ReactNode; vb?: string; fill?: string }) => (
  <svg width={p.size ?? 24} height={p.size ?? 24} viewBox={p.vb ?? '0 0 24 24'} fill={p.fill ?? 'none'} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {p.children}
  </svg>
);
type P = { size?: number };

export const MicIcon = ({ size }: P) => (
  <S size={size}><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></S>
);
export const GridIcon = ({ size }: P) => (
  <S size={size} fill="currentColor"><circle cx="6" cy="6" r="1.6" /><circle cx="12" cy="6" r="1.6" /><circle cx="18" cy="6" r="1.6" /><circle cx="6" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="18" cy="12" r="1.6" /><circle cx="6" cy="18" r="1.6" /><circle cx="12" cy="18" r="1.6" /><circle cx="18" cy="18" r="1.6" /></S>
);
export const KeyboardIcon = ({ size }: P) => (
  <S size={size}><rect x="2.5" y="6" width="19" height="12" rx="2.5" /><path d="M6.5 10h.01M10.5 10h.01M14.5 10h.01M18 10h.01M7 14h10" /></S>
);
export const XIcon = ({ size }: P) => <S size={size}><path d="M6 6l12 12M18 6L6 18" strokeWidth="3" /></S>;
export const CheckIcon = ({ size }: P) => <S size={size}><path d="M5 12.5l4.5 4.5L19 7.5" strokeWidth="3.2" /></S>;
export const SpeakerIcon = ({ size }: P) => (
  <S size={size}><path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4z" fill="currentColor" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" /></S>
);
export const PrintIcon = ({ size }: P) => (
  <S size={size}><path d="M7 9V4h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" /><rect x="7" y="14" width="10" height="6" rx="1" /></S>
);
export const RestartIcon = ({ size }: P) => (
  <S size={size}><path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5" /></S>
);
export const SendIcon = ({ size }: P) => <S size={size}><path d="M4 12l16-8-6 17-3-7-7-2z" /><path d="M11 14l4-4" /></S>;
export const BackIcon = ({ size }: P) => <S size={size}><path d="M15 5l-7 7 7 7" strokeWidth="3" /></S>;
export const ChevronDownIcon = ({ size }: P) => <S size={size}><path d="M5 9l7 7 7-7" strokeWidth="3" /></S>;
export const SearchIcon = ({ size }: P) => <S size={size}><circle cx="11" cy="11" r="6.5" /><path d="M16 16l5 5" /></S>;
export const HashIcon = ({ size }: P) => <S size={size}><path d="M5 9h14M5 15h14M10 4L8 20M16 4l-2 16" /></S>;
export const PersonIcon = ({ size }: P) => <S size={size}><circle cx="12" cy="8" r="3.6" /><path d="M5 20a7 7 0 0 1 14 0" /></S>;
export const CalendarIcon = ({ size }: P) => <S size={size}><rect x="4" y="5.5" width="16" height="15" rx="2.5" /><path d="M4 10h16M9 3.5v4M15 3.5v4" /></S>;
export const DocIcon = ({ size }: P) => <S size={size}><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4M10 12h5M10 16h5" /></S>;
export const QrIcon = ({ size }: P) => (
  <S size={size}><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><path d="M14 14h2v2h-2zM18 14h2v2M14 18h2M18 18h2v2" /></S>
);
export const ChevronRightIcon = ({ size }: P) => <S size={size}><path d="M9 5l7 7-7 7" strokeWidth="3" /></S>;
/* the welcome screen's categories (skills/index.json names them; components/Catalogue.tsx maps the names) */
export const CertificateIcon = ({ size }: P) => (
  <S size={size}><path d="M13 20.5H6.5A1.5 1.5 0 0 1 5 19V4.5A1.5 1.5 0 0 1 6.5 3h10A1.5 1.5 0 0 1 18 4.5V9" /><path d="M8.5 7.5h6M8.5 11h4" /><circle cx="17" cy="14.5" r="3" /><path d="M15.5 17.2l-.8 3.8 2.3-1.2 2.3 1.2-.8-3.8" /></S>
);
export const HouseIcon = ({ size }: P) => (
  <S size={size}><path d="M3 11.5L12 4l9 7.5" /><path d="M5.5 9.5V20h13V9.5" /><path d="M10 20v-5.5h4V20" /></S>
);
export const DropIcon = ({ size }: P) => (
  <S size={size}><path d="M12 3c-3.3 4-6 7.4-6 11a6 6 0 0 0 12 0c0-3.6-2.7-7-6-11z" /><path d="M9.2 14.6a2.9 2.9 0 0 0 2.6 2.6" /></S>
);
export const ShopIcon = ({ size }: P) => (
  <S size={size}><path d="M3 7.5v-2L4.5 3h15L21 5.5v2a2.25 2.25 0 0 1-4.5 0 2.25 2.25 0 0 1-4.5 0 2.25 2.25 0 0 1-4.5 0A2.25 2.25 0 0 1 3 7.5z" /><path d="M4.5 10.5V20h15v-9.5" /><path d="M10 20v-5h4v5" /></S>
);
export const RingsIcon = ({ size }: P) => (
  <S size={size}><circle cx="9" cy="14.5" r="5.5" /><circle cx="15" cy="14.5" r="5.5" /><path d="M13.4 5.6L15 3.5l1.6 2.1L15 7.5z" /></S>
);
export const CareIcon = ({ size }: P) => (
  <S size={size}><path d="M12 11.5c-2.6-1.6-4-3-4-4.7a2 2 0 0 1 4-.9 2 2 0 0 1 4 .9c0 1.7-1.4 3.1-4 4.7z" /><path d="M2.5 14h3l3.5 1.5h3.5a1.5 1.5 0 0 1 0 3H9" /><path d="M5.5 20.5l2 .5H13l6.6-4.4a1.6 1.6 0 0 0-1.8-2.6L14 16" /></S>
);
export const GovernmentIcon = ({ size }: P) => (
  <S size={size}><path d="M3 9.5h18L12 4z" /><path d="M6 12.5v5M10 12.5v5M14 12.5v5M18 12.5v5" /><path d="M3.5 20.5h17" /></S>
);
/* the hand-offs (components/Handoffs.tsx): the desk helper, another language, going back */
export const HandIcon = ({ size }: P) => (
  <S size={size}><circle cx="10" cy="8" r="3.4" /><path d="M3.5 20a6.5 6.5 0 0 1 11-4.7" /><path d="M16 14l2.6-8.6" /><circle cx="19" cy="4" r="1.4" fill="currentColor" /></S>
);
export const GlobeIcon = ({ size }: P) => (
  <S size={size}><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.6 2.4 3.8 5.3 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.3-3.8-8.5s1.2-6.1 3.8-8.5z" /></S>
);
export const BackArrowIcon = ({ size }: P) => <S size={size}><path d="M10 6l-6 6 6 6M4 12h16" /></S>;
