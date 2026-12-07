// Calmplay soft-duotone icon set (24px grid, 1.75 stroke). Paths match the design system's Icons card.
// Tone layers read --icon-tone so buttons can deepen them on hover / when on.
const TONE = { fillOpacity: 'var(--icon-tone, .18)' };

function Svg({ size = 20, strokeWidth = 1.75, children, ...rest }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" focusable="false" {...rest}>
      {children}
    </svg>
  );
}

export const HomeIcon = (p) => <Svg {...p}><path d="M5 10.2 12 4.5l7 5.7V19a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19z" fill="currentColor" stroke="none" style={TONE}/><path d="M5 10.2 12 4.5l7 5.7V19a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19z"/><path d="M10 20.5v-5h4v5"/></Svg>;
export const HistoryIcon = (p) => <Svg {...p}><circle cx="12" cy="12" r="8" fill="currentColor" stroke="none" style={TONE}/><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4.5V8h3.5"/><path d="M12 8v4.2l2.8 1.8"/></Svg>;
export const SettingsIcon = (p) => <Svg {...p}><path d="M4 8h7.5M16.5 8H20M4 16h3.5M12.5 16H20"/><circle cx="14" cy="8" r="2.5" fill="currentColor" stroke="none" style={TONE}/><circle cx="14" cy="8" r="2.5"/><circle cx="10" cy="16" r="2.5" fill="currentColor" stroke="none" style={TONE}/><circle cx="10" cy="16" r="2.5"/></Svg>;
export const SearchIcon = (p) => <Svg {...p}><circle cx="11" cy="11" r="6.5" fill="currentColor" stroke="none" style={TONE}/><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></Svg>;
export const LinkIcon = (p) => <Svg {...p}><path d="M13.2 6.3l.8-.8a3.5 3.5 0 0 1 5 5l-3 3a3.5 3.5 0 0 1-5 0z" fill="currentColor" stroke="none" style={TONE}/><path d="M10.5 13.5a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-.8.8"/><path d="M13.5 10.5a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l.8-.8"/></Svg>;
export const FocusIcon = (p) => <Svg {...p}><path d="M4 8.5V6a2 2 0 0 1 2-2h2.5M15.5 4H18a2 2 0 0 1 2 2v2.5M20 15.5V18a2 2 0 0 1-2 2h-2.5M8.5 20H6a2 2 0 0 1-2-2v-2.5"/><rect x="8.5" y="8.5" width="7" height="7" rx="2" fill="currentColor" stroke="none" style={TONE}/><rect x="8.5" y="8.5" width="7" height="7" rx="2"/></Svg>;
export const PanelIcon = (p) => <Svg {...p}><path d="M14.5 4.5h2.5a3.5 3.5 0 0 1 3.5 3.5v8a3.5 3.5 0 0 1-3.5 3.5h-2.5z" fill="currentColor" stroke="none" style={TONE}/><rect x="3.5" y="4.5" width="17" height="15" rx="3.5"/><path d="M14.5 4.5v15"/></Svg>;
export const PreviousIcon = (p) => <Svg {...p}><path d="M18 6.5v11a1 1 0 0 1-1.6.8l-7.2-5.5a1 1 0 0 1 0-1.6l7.2-5.5A1 1 0 0 1 18 6.5z" fill="currentColor" stroke="none" style={TONE}/><path d="M18 6.5v11a1 1 0 0 1-1.6.8l-7.2-5.5a1 1 0 0 1 0-1.6l7.2-5.5A1 1 0 0 1 18 6.5z"/><path d="M6 5.5v13"/></Svg>;
export const NextIcon = (p) => <Svg {...p}><path d="M6 6.5v11a1 1 0 0 0 1.6.8l7.2-5.5a1 1 0 0 0 0-1.6L7.6 5.7A1 1 0 0 0 6 6.5z" fill="currentColor" stroke="none" style={TONE}/><path d="M6 6.5v11a1 1 0 0 0 1.6.8l7.2-5.5a1 1 0 0 0 0-1.6L7.6 5.7A1 1 0 0 0 6 6.5z"/><path d="M18 5.5v13"/></Svg>;
export const LoopIcon = (p) => <Svg {...p}><path d="M8 8.5h8a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2z" fill="currentColor" stroke="none" style={TONE}/><path d="M17 2.5l3 3-3 3"/><path d="M20 5.5H8a4 4 0 0 0-4 4v1"/><path d="M7 21.5l-3-3 3-3"/><path d="M4 18.5h12a4 4 0 0 0 4-4v-1"/></Svg>;
export const RepeatOneIcon = (p) => <Svg {...p}><path d="M17 2.5l3 3-3 3"/><path d="M20 5.5H8a4 4 0 0 0-4 4v1"/><path d="M7 21.5l-3-3 3-3"/><path d="M4 18.5h12a4 4 0 0 0 4-4v-1"/><path d="M11 10.8l1.5-.8v5"/></Svg>;
export const ShuffleIcon = (p) => <Svg {...p}><path d="M3.5 7h3.2a4 4 0 0 1 3.3 1.8l4 6.4a4 4 0 0 0 3.3 1.8h3.2"/><path d="M3.5 17h3.2a4 4 0 0 0 3.3-1.8l.6-1"/><path d="M13.4 9.8l.6-1A4 4 0 0 1 17.3 7h3.2"/><path d="M18 4.5l2.5 2.5-2.5 2.5"/><path d="M18 14.5l2.5 2.5-2.5 2.5"/></Svg>;
export const AutoplayIcon = (p) => <Svg {...p}><path d="M3.5 7.2v9.6a1 1 0 0 0 1.5.8l6.4-4.8a1 1 0 0 0 0-1.6L5 6.4a1 1 0 0 0-1.5.8z" fill="currentColor" stroke="none" style={TONE}/><path d="M12.5 7.2v9.6a1 1 0 0 0 1.5.8l6.4-4.8a1 1 0 0 0 0-1.6L14 6.4a1 1 0 0 0-1.5.8z" fill="currentColor" stroke="none" style={TONE}/><path d="M3.5 7.2v9.6a1 1 0 0 0 1.5.8l6.4-4.8a1 1 0 0 0 0-1.6L5 6.4a1 1 0 0 0-1.5.8z"/><path d="M12.5 7.2v9.6a1 1 0 0 0 1.5.8l6.4-4.8a1 1 0 0 0 0-1.6L14 6.4a1 1 0 0 0-1.5.8z"/></Svg>;
export const PlusIcon = (p) => <Svg {...p}><path d="M12 5v14M5 12h14"/></Svg>;
export const AddSquareIcon = (p) => <Svg {...p}><rect x="4" y="4" width="16" height="16" rx="5" fill="currentColor" stroke="none" style={TONE}/><rect x="4" y="4" width="16" height="16" rx="5"/><path d="M12 8.5v7M8.5 12h7"/></Svg>;
export const DeleteIcon = (p) => <Svg {...p}><path d="M6.5 8h11l-.8 10.6a2 2 0 0 1-2 1.9H9.3a2 2 0 0 1-2-1.9z" fill="currentColor" stroke="none" style={TONE}/><path d="M6.5 8h11l-.8 10.6a2 2 0 0 1-2 1.9H9.3a2 2 0 0 1-2-1.9z"/><path d="M4.5 8h15"/><path d="M9.5 8V5.8a1.3 1.3 0 0 1 1.3-1.3h2.4a1.3 1.3 0 0 1 1.3 1.3V8"/><path d="M10.5 11.5v5M13.5 11.5v5"/></Svg>;
export const CopyIcon = (p) => <Svg {...p}><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="3" fill="currentColor" stroke="none" style={TONE}/><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="3"/><path d="M15.5 8.5V7a3 3 0 0 0-3-3H7a3 3 0 0 0-3 3v5.5a3 3 0 0 0 3 3h1.5"/></Svg>;
export const ExternalIcon = (p) => <Svg {...p}><rect x="4" y="5" width="15" height="15" rx="3" fill="currentColor" stroke="none" style={TONE}/><path d="M10 5H7a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-3"/><path d="M14 4h6v6"/><path d="M20 4l-8.5 8.5"/></Svg>;
export const CloseIcon = (p) => <Svg {...p}><path d="M7 7l10 10M17 7L7 17"/></Svg>;
export const DragIcon = (p) => <Svg {...p}><g fill="currentColor" stroke="none"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></g></Svg>;
export const MoonIcon = (p) => <Svg {...p}><path d="M20 14.2A8 8 0 1 1 9.8 4a6.5 6.5 0 0 0 10.2 10.2z" fill="currentColor" stroke="none" style={TONE}/><path d="M20 14.2A8 8 0 1 1 9.8 4a6.5 6.5 0 0 0 10.2 10.2z"/></Svg>;
export const SunIcon = (p) => <Svg {...p}><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" style={TONE}/><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></Svg>;
export const CheckIcon = (p) => <Svg {...p}><path d="M6 12.5l4 4L18 8"/></Svg>;
export const InfoIcon = (p) => <Svg {...p}><path d="M12 11v5"/><circle cx="12" cy="7.8" r="1.1" fill="currentColor" stroke="none"/></Svg>;
export const AlertIcon = (p) => <Svg {...p}><path d="M10.3 5.2a2 2 0 0 1 3.4 0l6.6 11.5a2 2 0 0 1-1.7 3H5.4a2 2 0 0 1-1.7-3z" fill="currentColor" stroke="none" style={TONE}/><path d="M10.3 5.2a2 2 0 0 1 3.4 0l6.6 11.5a2 2 0 0 1-1.7 3H5.4a2 2 0 0 1-1.7-3z"/><path d="M12 10v3.5"/><circle cx="12" cy="16.5" r="1.05" fill="currentColor" stroke="none"/></Svg>;
export const ErrorIcon = (p) => <Svg {...p}><path d="M8.5 8.5l7 7M15.5 8.5l-7 7"/></Svg>;
export const PauseIcon = (p) => <Svg {...p}><rect x="6.5" y="5" width="4" height="14" rx="1.5" fill="currentColor" stroke="none" style={TONE}/><rect x="6.5" y="5" width="4" height="14" rx="1.5"/><rect x="13.5" y="5" width="4" height="14" rx="1.5" fill="currentColor" stroke="none" style={TONE}/><rect x="13.5" y="5" width="4" height="14" rx="1.5"/></Svg>;
export const PlayIcon = (p) => <Svg {...p}><path d="M8 5.8v12.4a1.2 1.2 0 0 0 1.8 1l10-6.2a1.2 1.2 0 0 0 0-2l-10-6.2A1.2 1.2 0 0 0 8 5.8z" fill="currentColor" stroke="none"/></Svg>;
export const BarsIcon = (p) => <Svg {...p}><g fill="currentColor" stroke="none"><rect x="3" y="9" width="4" height="12" rx="2"/><rect x="10" y="3" width="4" height="18" rx="2"/><rect x="17" y="12" width="4" height="9" rx="2"/></g></Svg>;
export const WaveIcon = (p) => <Svg strokeWidth={2.4} {...p}><path d="M3 12c2-3 4-3 6 0s4 3 6 0 4-3 6 0"/></Svg>;
export const BackIcon = (p) => <Svg {...p}><path d="M14.5 6l-6 6 6 6"/></Svg>;
export const ChevronRightIcon = (p) => <Svg {...p}><path d="M9.5 6l6 6-6 6"/></Svg>;
export const DownloadIcon = (p) => <Svg {...p}><path d="M5 15.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2.5" style={TONE} fill="currentColor" stroke="none"/><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 15.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2.5"/></Svg>;
export const KeyboardIcon = (p) => <Svg {...p}><rect x="3" y="6" width="18" height="12" rx="3" style={TONE} fill="currentColor" stroke="none"/><rect x="3" y="6" width="18" height="12" rx="3"/><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8"/></Svg>;
export const UserIcon = (p) => <Svg {...p}><circle cx="12" cy="8.5" r="3.6" fill="currentColor" stroke="none" style={TONE}/><circle cx="12" cy="8.5" r="3.6"/><path d="M5 19.6a7 7 0 0 1 14 0" fill="currentColor" stroke="none" style={TONE}/><path d="M5 19.6a7 7 0 0 1 14 0"/></Svg>;
export const OfflineIcon = (p) => <Svg {...p}><path d="M4 4l16 16M8.5 16.5a5 5 0 0 1 7 0M5 12.5a10 10 0 0 1 4.2-2.4M19 12.5a10 10 0 0 0-2.8-1.9M2 9a14 14 0 0 1 4.3-2.6M22 9a14 14 0 0 0-10-3.9"/><circle cx="12" cy="20" r="1" fill="currentColor" stroke="none"/></Svg>;
