/**
 * The admin's own line icons, drawn for Harvous HQ (Derek, 2027-01-01, canvas "What if the admin
 * were its own app?": A). 24-unit grid, one stroke weight, in the ink of whatever holds them.
 */
import type { ReactNode } from 'react';

const PATHS = {
  inbox: (
    <>
      <path d="M4 13.5l2.6-7.2A2 2 0 0 1 8.5 5h7a2 2 0 0 1 1.9 1.3L20 13.5V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" /><path d="M4 13.5h4.2a3.8 3.8 0 0 0 7.6 0H20" />
    </>
  ),
  church: (
    <>
      <path d="M12 3v5M10 5h4" /><path d="M6.5 20V12.2L12 8l5.5 4.2V20" /><path d="M3.5 20h17" /><path d="M10 20v-3.5a2 2 0 0 1 4 0V20" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8.5" r="3.2" /><path d="M3 19c0-3.2 2.7-5.3 6-5.3s6 2.1 6 5.3" /><path d="M15.5 5.6a3.2 3.2 0 0 1 0 5.9M17.5 14.2c2.1.6 3.5 2.3 3.5 4.8" />
    </>
  ),
  mail: (
    <>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2.5" /><path d="M4.5 8l6.3 4.6a2 2 0 0 0 2.4 0L19.5 8" />
    </>
  ),
  content: (
    <>
      <rect x="4.5" y="4" width="12" height="16" rx="2.5" /><path d="M8 8.5h5M8 12h5" /><path d="M19.5 7v11" />
    </>
  ),
  chart: (
    <>
      <path d="M5 19v-6M10 19V6M15 19v-9M20 19v-4" />
    </>
  ),
  gear: (
    <>
      <path d="M4.5 8h9M17.5 8h2M4.5 16h2M10.5 16h9" /><circle cx="15.5" cy="8" r="2" /><circle cx="8.5" cy="16" r="2" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.3" /><path d="M15.8 15.8L20 20" />
    </>
  ),
  check: (
    <>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </>
  ),
  down: (
    <>
      <path d="M6.5 9.5l5.5 5.5 5.5-5.5" />
    </>
  ),
  up: (
    <>
      <path d="M6.5 14.5L12 9l5.5 5.5" />
    </>
  ),
  right: (
    <>
      <path d="M9.5 6.5L15 12l-5.5 5.5" />
    </>
  ),
  left: (
    <>
      <path d="M14.5 6.5L9 12l5.5 5.5" />
    </>
  ),
  out: (
    <>
      <path d="M9 6h9v9" /><path d="M18 6L7 17" />
    </>
  ),
  plus: (
    <>
      <path d="M12 5.5v13M5.5 12h13" />
    </>
  ),
  x: (
    <>
      <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
    </>
  ),
  chat: (
    <>
      <path d="M4.5 7a2.5 2.5 0 0 1 2.5-2.5h10A2.5 2.5 0 0 1 19.5 7v7a2.5 2.5 0 0 1-2.5 2.5h-5.5L7.5 20v-3.5H7A2.5 2.5 0 0 1 4.5 14z" />
    </>
  ),
  compass: (
    <>
      <circle cx="12" cy="12" r="8.2" /><path d="M15.3 8.7l-1.9 4.7-4.7 1.9 1.9-4.7z" />
    </>
  ),
  card: (
    <>
      <rect x="3.5" y="6" width="17" height="12" rx="2.5" /><path d="M3.5 10h17" />
    </>
  ),
  alert: (
    <>
      <path d="M12 4.5l8.2 14.5H3.8z" /><path d="M12 10v4M12 16.4v.1" />
    </>
  ),
  dots: (
    <>
      <circle cx="6" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="18" cy="12" r="1" />
    </>
  ),
  family: (
    <>
      <path d="M4 11.5L12 5l8 6.5" /><path d="M6 10.5V19h12v-8.5" /><path d="M12 16.5c-1.6-1.1-2.6-1.9-2.6-3a1.35 1.35 0 0 1 2.6-.5 1.35 1.35 0 0 1 2.6.5c0 1.1-1 1.9-2.6 3z" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type HqIconName = keyof typeof PATHS;

export default function HqIcon({ name, size = 18 }: { name: HqIconName; size?: number }) {
  return (
    <svg
      className="hq-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}

/** The Slack app's icon: the app icon in white with a blue mark (Derek, 2026-12-31: D). */
export function HqLogo({ size = 30 }: { size?: number }) {
  return (
    <span className="hq-logo" style={{ width: size, height: size, borderRadius: Math.round(size * 0.27) }}>
      <svg height={size * 0.72} viewBox="275 174 473 676" aria-hidden="true">
        <defs>
          <linearGradient id="hq-logo-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#3d91ff" />
            <stop offset="1" stopColor="#006bff" />
          </linearGradient>
        </defs>
        <path
          fill="url(#hq-logo-fill)"
          fillRule="evenodd"
          d="M275 174H748V850H275zM384 282V574C440 492 535 415 640 391V282zM427 742H640V504C545 535 462 630 437 710z"
        />
      </svg>
    </span>
  );
}
