/** The logo: an R whose lower half is a doorway, with someone in it. Fills its 96 x 96 box. */
export const LETTER_PATH =
  "M27 26a5 5 0 0 1 10 0V74a5 5 0 0 1-10 0Z" +
  "M32 21H51a19 19 0 0 1 0 38H32V49H51a9 9 0 0 0 0-18H32Z" +
  "M50 49a20 20 0 0 1 20 20V74a5 5 0 0 1-10 0V69a10 10 0 0 0-10-10Z";
export const DOT_PATH = "M43 72a5.5 5.5 0 1 1 11 0a5.5 5.5 0 1 1-11 0Z";

export const BACKGROUNDS = { prod: "#1F2A5C", nightly: "#4A1D6E", dev: "#2563EB" } as const;

/** `inset` leaves a transparent margin, as macOS expects around an app icon. */
export function iconSvg(options: {
  readonly background: string;
  readonly size: number;
  readonly inset?: number;
}): string {
  const { background, size, inset = 0 } = options;
  const box = 96 / (1 - 2 * inset);
  const start = -box * inset;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${start} ${start} ${box} ${box}">
  <rect width="96" height="96" rx="22" fill="${background}"/>
  <g transform="translate(48 48) scale(1.18) translate(-48.5 -50)">
    <path d="${LETTER_PATH}" fill="#FFFFFF"/>
    <path d="${DOT_PATH}" fill="#FFB547"/>
  </g>
</svg>
`;
}
