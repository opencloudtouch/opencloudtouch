import type { ReactElement } from "react";

const base = (size: number, children: ReactElement | ReactElement[]): ReactElement => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.5}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    {children}
  </svg>
);

/** Icons the player components need and the shared `Icon` set does not have. Same style as `Icon`. */
export const PlayerIcon = {
  Volume: (s = 22) =>
    base(
      s,
      <path d="M11 5 6 9H2v6h4l5 4zM15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14" />
    ),
  Stop: (s = 20) => base(s, <rect x="6" y="6" width="12" height="12" rx="1" />),
  Moon: (s = 16) => base(s, <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />),
};
