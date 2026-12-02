import type { Scene } from "phaser";

export const GAME_FONT_FAMILY = '"Gowun Dodum", "Trebuchet MS", "Malgun Gothic", sans-serif';

export function addGameText(
  scene: Scene,
  x: number,
  y: number,
  content: string | string[],
  style: Phaser.Types.GameObjects.Text.TextStyle = {},
) {
  const { fontSize, ...otherStyle } = style;
  return scene.add.text(x, y, content, {
    fontFamily: GAME_FONT_FAMILY,
    padding: { top: 7, right: 2, bottom: 8, left: 2 },
    ...otherStyle,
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
