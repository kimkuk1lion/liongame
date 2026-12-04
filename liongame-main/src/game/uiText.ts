import type { Scene } from "phaser";

export const GAME_FONT_FAMILY = '"Kenney Future Narrow", "Gowun Dodum", "Trebuchet MS", "Malgun Gothic", sans-serif';

const GAME_TEXT_COLORS: Record<string, string> = {
  "#25352d": "#192723",
  "#26352f": "#192723",
  "#172a24": "#192723",
  "#39483d": "#31463c",
  "#34473b": "#31463c",
  "#4d5a52": "#4e5b53",
  "#596c5d": "#53665b",
  "#73786f": "#6f756f",
  "#758078": "#6f756f",
  "#777c73": "#74796f",
  "#315f4b": "#286047",
  "#345640": "#286047",
  "#61736c": "#6f756f",
  "#e0a28d": "#b95645",
};

export function addGameText(
  scene: Scene,
  x: number,
  y: number,
  content: string | string[],
  style: Phaser.Types.GameObjects.Text.TextStyle = {},
) {
  const { fontSize, ...otherStyle } = style;
  const color = typeof style.color === "string"
    ? GAME_TEXT_COLORS[style.color.toLowerCase()] ?? style.color
    : style.color;
  return scene.add.text(x, y, content, {
    fontFamily: GAME_FONT_FAMILY,
    padding: { top: 4, right: 2, bottom: 4, left: 2 },
    ...otherStyle,
    ...(color === undefined ? {} : { color }),
    ...(fontSize === undefined ? {} : { fontSize: typeof fontSize === "number" ? Math.round(fontSize * 1.7) : fontSize }),
  });
}

/** Wraps long copy and scales it down before it can escape its UI slot. */
export function fitGameText(
  text: Phaser.GameObjects.Text,
  maxWidth: number,
  maxHeight: number,
) {
  text.setScale(1);
  text.setWordWrapWidth(maxWidth, true);

  if (text.width > maxWidth || text.height > maxHeight) {
    text.setScale(Math.min(maxWidth / text.width, maxHeight / text.height, 1));
  }

  return text;
}
