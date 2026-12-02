import type { Scene } from "phaser";

export const GAME_FONT_FAMILY = 'system-ui, "Malgun Gothic", sans-serif';

export function addGameText(
  scene: Scene,
  x: number,
  y: number,
  content: string | string[],
  style: Phaser.Types.GameObjects.Text.TextStyle = {},
) {
  return scene.add.text(x, y, content, {
    fontFamily: GAME_FONT_FAMILY,
    ...style,
  });
}
