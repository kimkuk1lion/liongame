import type { Scene } from "phaser";

// Visual direction adapted with unslop by Damir Sokolovsky (CC BY 4.0).

export const UI_COLORS = {
  ink: 0x192723,
  green: 0x286047,
  greenDark: 0x194432,
  cream: 0xeee9dc,
  paper: 0xfaf7ef,
  raised: 0xf3efe4,
  selected: 0xf2e3bd,
  line: 0xd8d1c2,
  muted: 0x6f756f,
  gold: 0xd3a949,
  red: 0xb95645,
} as const;

export type UiButtonTone = "primary" | "secondary" | "quiet" | "danger";

function uiTextScale(scene: Scene) {
  // Phaser reports the inverse of the canvas' on-screen scale here.
  const measuredScale = Math.max(scene.scale.displayScale.x, scene.scale.displayScale.y);
  const canvasScale = Number.isFinite(measuredScale) && measuredScale > 0 ? 1 / measuredScale : 0.42;
  return Math.max(1, Math.min(2.5, 0.84 / canvasScale));
}

/** Keep HTML dialogs at normal CSS size instead of shrinking them with the game canvas. */
export function attachViewportOverlay(scene: Scene, element: HTMLElement) {
  Object.assign(element.style, {
    position: "fixed",
    left: "50vw",
    top: "50vh",
    transform: "translate(-50%, -50%)",
    zIndex: "1000",
    pointerEvents: "auto",
    margin: "0",
  });
  document.body.appendChild(element);

  const remove = () => {
    element.remove();
    scene.events.off("shutdown", remove);
    scene.events.off("destroy", remove);
  };
  scene.events.once("shutdown", remove);
  scene.events.once("destroy", remove);
  return remove;
}

export function addUiPanel(
  scene: Scene,
  x: number,
  y: number,
  width: number,
  height: number,
  options: { fill?: number; stroke?: number; radius?: number; strokeWidth?: number } = {},
) {
  const panel = scene.rexUI.add.roundRectangle({
    x,
    y,
    width,
    height,
    radius: options.radius ?? 16,
    color: options.fill ?? UI_COLORS.paper,
    alpha: 1,
    strokeColor: options.stroke ?? UI_COLORS.line,
    strokeAlpha: 1,
    strokeWidth: options.strokeWidth ?? 1,
  });
  return panel;
}

export function addUiButton(
  scene: Scene,
  x: number,
  y: number,
  width: number,
  height: number,
  label: string,
  action: () => void,
  options: {
    tone?: UiButtonTone;
    fontSize?: number;
    radius?: number;
    align?: "left" | "center" | "right";
    paddingX?: number;
  } = {},
) {
  const tone = options.tone ?? "secondary";
  const textScale = uiTextScale(scene);
  const colors = tone === "primary"
    ? { fill: UI_COLORS.green, text: UI_COLORS.paper, stroke: UI_COLORS.greenDark, hover: 0x3c7059 }
    : tone === "danger"
      ? { fill: UI_COLORS.red, text: 0xffffff, stroke: 0xa84b3a, hover: 0xd4755e }
      : tone === "quiet"
        ? { fill: UI_COLORS.cream, text: UI_COLORS.greenDark, stroke: UI_COLORS.line, hover: 0xe5dfd1 }
        : { fill: UI_COLORS.paper, text: UI_COLORS.ink, stroke: UI_COLORS.line, hover: UI_COLORS.raised };
  const background = scene.rexUI.add.roundRectangle({
    x: 0,
    y: 0,
    width,
    height,
    radius: options.radius ?? 12,
    color: colors.fill,
    strokeColor: colors.stroke,
    strokeWidth: 1,
  });
  const text = scene.add.text(0, 0, label, {
    fontFamily: '"Kenney Future Narrow", "Gowun Dodum", "Trebuchet MS", "Malgun Gothic", sans-serif',
    fontSize: Math.round((options.fontSize ?? 20) * textScale),
    fontStyle: "bold",
    color: `#${colors.text.toString(16).padStart(6, "0")}`,
    align: options.align ?? "center",
    lineSpacing: 4,
    wordWrap: { width: width - (options.paddingX ?? 32) * 2 },
  }).setOrigin(0.5);
  const button = scene.rexUI.add.label({
    x,
    y,
    width,
    height,
    orientation: 0,
    background,
    text,
    align: "center",
    space: {
      left: options.paddingX ?? 16,
      right: options.paddingX ?? 16,
      top: 10,
      bottom: 10,
    },
  }).layout();
  button.setInteractive({ useHandCursor: true });
  button.on("pointerover", () => background.setFillStyle(colors.hover, 1));
  button.on("pointerout", () => background.setFillStyle(colors.fill, 1));
  button.on("pointerdown", action);
  return button;
}

export function addUiActionButton(
  scene: Scene,
  x: number,
  y: number,
  width: number,
  height: number,
  title: string,
  subtitle: string,
  action: () => void,
  options: { tone?: UiButtonTone; radius?: number } = {},
) {
  const tone = options.tone ?? "secondary";
  const textScale = uiTextScale(scene);
  const colors = tone === "primary"
    ? { fill: UI_COLORS.green, stroke: UI_COLORS.greenDark, title: UI_COLORS.paper, subtitle: 0xe5eee6, hover: 0x347258 }
    : tone === "danger"
      ? { fill: UI_COLORS.red, stroke: 0xa84b3a, title: 0xffffff, subtitle: 0xffe9e2, hover: 0xd4755e }
      : { fill: UI_COLORS.paper, stroke: UI_COLORS.line, title: UI_COLORS.ink, subtitle: UI_COLORS.muted, hover: UI_COLORS.raised };
  const background = scene.rexUI.add.roundRectangle({
    x: 0,
    y: 0,
    width,
    height,
    radius: options.radius ?? 16,
    color: colors.fill,
    strokeColor: colors.stroke,
    strokeWidth: tone === "primary" || tone === "danger" ? 2 : 1,
  });
  const titleText = scene.add.text(0, 0, title, {
    fontFamily: '"Kenney Future Narrow", "Gowun Dodum", "Trebuchet MS", "Malgun Gothic", sans-serif',
    fontSize: Math.round(22 * textScale),
    fontStyle: "bold",
    color: `#${colors.title.toString(16).padStart(6, "0")}`,
    align: "center",
    wordWrap: { width: width - 48 },
  }).setOrigin(0.5);
  const subtitleText = scene.add.text(0, 0, subtitle, {
    fontFamily: '"Kenney Future Narrow", "Gowun Dodum", "Trebuchet MS", "Malgun Gothic", sans-serif',
    fontSize: Math.round(14 * textScale),
    color: `#${colors.subtitle.toString(16).padStart(6, "0")}`,
    align: "center",
    wordWrap: { width: width - 48 },
  }).setOrigin(0.5);
  const button = scene.rexUI.add.sizer({
    x,
    y,
    width,
    height,
    orientation: "vertical",
    space: { top: 10, bottom: 10, left: 18, right: 18, item: 3 },
  });
  button.addBackground(background);
  button.add(titleText, { proportion: 0, align: "center" });
  button.add(subtitleText, { proportion: 0, align: "center" });
  button.layout();
  button.setInteractive({ useHandCursor: true });
  button.on("pointerover", () => background.setFillStyle(colors.hover, 1));
  button.on("pointerout", () => background.setFillStyle(colors.fill, 1));
  button.on("pointerdown", action);
  return button;
}
