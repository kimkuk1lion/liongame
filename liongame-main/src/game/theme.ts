/**
 * Visual design tokens for 사자 구슬.
 *
 * Direction: chunky "clay" casual-game UI on a warm savanna palette.
 * Every size here is in game-canvas pixels (canvas is 1080 x 1819 and is
 * scaled to fit the screen, so on a ~390px-wide phone 1 CSS px ≈ 2.8 canvas px).
 */

export const PALETTE = {
  ink: 0x3d2314,
  inkSoft: 0x7a5236,
  cream: 0xfff8e7,
  creamShade: 0xe9cf9f,
  paper: 0xfffdf6,
  sand: 0xf7e3b5,
  sun: 0xffc83d,
  sunShade: 0xd69410,
  orange: 0xff8a1f,
  orangeShade: 0xc65a06,
  teal: 0x22b8aa,
  tealShade: 0x137a71,
  red: 0xf2545b,
  redShade: 0xb02f37,
  grass: 0x7cc35a,
  grassShade: 0x4d8f37,
  skyTop: 0xffe7a6,
  skyBottom: 0xffc979,
  hillFar: 0xf4ad5c,
  hillNear: 0xe58f3c,
  board: 0x5a3a22,
  boardShade: 0x3a2414,
  white: 0xffffff,
} as const;

/** Per-player identity colours (scorecards, marble rings, turn markers). */
export const PLAYER_COLORS = [0x3f8cff, 0xf2545b, 0x2fbf71, 0xa66bf0] as const;
export const PLAYER_COLOR_SHADES = [0x1f5fc2, 0xb02f37, 0x1d8a50, 0x7440bd] as const;

export const FONT_FAMILY = '"Gowun Dodum", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';
/** Chunky rounded face for titles, button labels and big numbers. */
export const DISPLAY_FONT_FAMILY = '"Jua", "Gowun Dodum", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';

/** Type scale in canvas px. "small" is the floor for any readable copy. */
export const TYPE = {
  display: 124,
  h1: 76,
  h2: 58,
  title: 50,
  body: 42,
  label: 38,
  small: 33,
} as const;

export const RADIUS = { sm: 20, md: 30, lg: 42, pill: 999 } as const;

export function hex(color: number) {
  return `#${color.toString(16).padStart(6, "0")}`;
}

/** Lightens (amount > 0) or darkens (amount < 0) a 0xRRGGBB colour. */
export function shiftColor(color: number, amount: number) {
  const channel = (shift: number) => {
    const value = (color >> shift) & 0xff;
    const next = amount >= 0 ? value + (255 - value) * amount : value * (1 + amount);
    return Math.max(0, Math.min(255, Math.round(next)));
  };
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

export type Tone = "primary" | "secondary" | "neutral" | "danger" | "gold" | "go";

export const TONES: Record<Tone, { face: number; shade: number; text: number }> = {
  primary: { face: PALETTE.orange, shade: PALETTE.orangeShade, text: PALETTE.white },
  secondary: { face: PALETTE.teal, shade: PALETTE.tealShade, text: PALETTE.white },
  neutral: { face: PALETTE.cream, shade: PALETTE.creamShade, text: PALETTE.ink },
  danger: { face: PALETTE.red, shade: PALETTE.redShade, text: PALETTE.white },
  gold: { face: PALETTE.sun, shade: PALETTE.sunShade, text: PALETTE.ink },
  /** Start / continue: savanna leaf green, deep enough for white text. */
  go: { face: 0x3c9f4a, shade: 0x276d31, text: PALETTE.white },
};
