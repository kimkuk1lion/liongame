import type { Scene } from "phaser";
import { createMarbleArtwork, marbleAppearanceTextureId } from "./marbleArtwork";
import type { MarbleAppearance } from "./settings";
import { addText } from "./uiKit";
import { PALETTE, TYPE } from "./theme";

/** Returns (and caches) a 192px texture of a player's marble artwork. */
export function marblePreviewTexture(scene: Scene, appearance: MarbleAppearance, isLion = false) {
  const key = `brand-marble-${marbleAppearanceTextureId(appearance)}${isLion ? "-lion" : ""}`;
  if (scene.textures.exists(key)) return key;
  const texture = scene.textures.createCanvas(key, 192, 192);
  if (!texture) return key;
  const draw = (image?: CanvasImageSource) => {
    const context = texture.getContext();
    context.clearRect(0, 0, 192, 192);
    context.drawImage(createMarbleArtwork(appearance, isLion, image), 0, 0, 192, 192);
    texture.refresh();
  };
  if (appearance.kind === "custom") {
    const image = new Image();
    image.onload = () => draw(image);
    image.onerror = () => draw();
    image.src = appearance.dataUrl;
  } else {
    draw();
  }
  return key;
}

/** Bouncing mascot marble with a squashing ground shadow. */
export function addMascot(scene: Scene, x: number, y: number, size: number, appearance: MarbleAppearance) {
  const shadow = scene.add.ellipse(x, y + size * 0.55, size * 0.8, size * 0.16, 0x3d2314, 0.22);
  const marble = scene.add.image(x, y, marblePreviewTexture(scene, appearance, true)).setDisplaySize(size, size);
  scene.tweens.add({ targets: marble, y: y - size * 0.12, duration: 900, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
  scene.tweens.add({ targets: shadow, scaleX: 0.82, alpha: 0.14, duration: 900, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
  return { marble, shadow };
}

/** Game wordmark: chunky outlined title with a ribbon subtitle. */
export function addLogo(scene: Scene, x: number, y: number, options: { subtitle?: string; scale?: number } = {}) {
  const scale = options.scale ?? 1;
  const title = addText(scene, x, y, "사자 구슬 게임", {
    size: TYPE.display * scale, display: true, color: PALETTE.sun, stroke: PALETTE.ink, strokeWidth: Math.round(22 * scale), shadow: true,
  });
  const objects: Phaser.GameObjects.GameObject[] = [title];
  if (options.subtitle) {
    const ribbonY = y + 112 * scale;
    const label = addText(scene, x, ribbonY, options.subtitle, { size: TYPE.label * scale, color: PALETTE.white });
    const width = label.width + 90 * scale;
    const ribbon = scene.add.graphics();
    ribbon.fillStyle(PALETTE.orangeShade, 1).fillRoundedRect(x - width / 2, ribbonY - 30 * scale + 8, width, 60 * scale, 30 * scale);
    ribbon.fillStyle(PALETTE.orange, 1).fillRoundedRect(x - width / 2, ribbonY - 30 * scale, width, 60 * scale, 30 * scale);
    ribbon.lineStyle(5, PALETTE.ink, 0.92).strokeRoundedRect(x - width / 2, ribbonY - 30 * scale, width, 60 * scale, 30 * scale);
    label.setDepth(ribbon.depth + 1);
    scene.children.moveBelow(ribbon, label);
    objects.push(ribbon, label);
  }
  return objects;
}
