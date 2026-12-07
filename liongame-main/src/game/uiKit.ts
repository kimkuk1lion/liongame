import { GameObjects, Geom, type Scene } from "phaser";
import { GAME_WINDOW_HEIGHT, GAME_WINDOW_WIDTH } from "../constants";
import { blockGameInput } from "./domInput";
import { STAGE_BLEED_X, STAGE_BLEED_Y } from "./stage";
import { DISPLAY_FONT_FAMILY, FONT_FAMILY, PALETTE, RADIUS, TONES, TYPE, hex, shiftColor, type Tone } from "./theme";

export { PALETTE, TYPE, PLAYER_COLORS, PLAYER_COLOR_SHADES, hex } from "./theme";
export type { Tone } from "./theme";

const OUTLINE = 5;

/* ------------------------------------------------------------------ text */

export type TextOptions = {
  size?: number;
  color?: number | string;
  bold?: boolean;
  stroke?: number;
  strokeWidth?: number;
  align?: "left" | "center" | "right";
  wrap?: number;
  lineSpacing?: number;
  originX?: number;
  originY?: number;
  shadow?: boolean;
  /** Use the chunky display face (Jua) for titles and big numbers. */
  display?: boolean;
};

/** Text in canvas px (no hidden multipliers), with room for Hangul ascenders. */
export function addText(scene: Scene, x: number, y: number, content: string | string[], options: TextOptions = {}) {
  const size = options.size ?? TYPE.body;
  const color = options.color === undefined ? hex(PALETTE.ink)
    : typeof options.color === "number" ? hex(options.color) : options.color;
  const text = scene.add.text(x, y, content, {
    fontFamily: options.display ? DISPLAY_FONT_FAMILY : FONT_FAMILY,
    fontSize: `${Math.round(size)}px`,
    // Jua is already heavy; faux-bold would smear it.
    fontStyle: options.display || options.bold === false ? "normal" : "bold",
    color,
    align: options.align ?? "center",
    lineSpacing: options.lineSpacing ?? Math.round(size * 0.22),
    padding: { top: Math.round(size * 0.18), bottom: Math.round(size * 0.2), left: 4, right: 4 },
    ...(options.wrap ? { wordWrap: { width: options.wrap, useAdvancedWrap: true } } : {}),
    ...(options.stroke !== undefined ? { stroke: hex(options.stroke), strokeThickness: options.strokeWidth ?? Math.max(6, Math.round(size * 0.16)) } : {}),
  }).setOrigin(options.originX ?? 0.5, options.originY ?? 0.5);
  if (options.shadow) text.setShadow(0, Math.max(3, Math.round(size * 0.07)), "rgba(61,35,20,0.35)", 0, true, true);
  return text;
}

/** Shrinks a text object so it never escapes its slot. */
export function fitText(text: Phaser.GameObjects.Text, maxWidth: number, maxHeight = Number.POSITIVE_INFINITY) {
  text.setScale(1);
  const scale = Math.min(1, maxWidth / Math.max(1, text.width), maxHeight / Math.max(1, text.height));
  text.setScale(scale);
  return text;
}

/* ----------------------------------------------------------------- icons */

export type IconKind =
  | "trophy" | "friends" | "profile" | "sound" | "map" | "book" | "gear" | "home"
  | "play" | "globe" | "back" | "close" | "check" | "lock" | "users" | "robot" | "copy" | "plus" | "magnet" | "marble";

/** Small vector icons drawn with Graphics so they stay crisp at any scale. */
export function drawIcon(g: Phaser.GameObjects.Graphics, kind: IconKind, cx: number, cy: number, size: number, color: number) {
  const s = size / 100;
  const line = Math.max(4, 10 * s);
  g.fillStyle(color, 1);
  g.lineStyle(line, color, 1);
  switch (kind) {
    case "trophy":
      g.fillRoundedRect(cx - 28 * s, cy - 40 * s, 56 * s, 46 * s, { tl: 4 * s, tr: 4 * s, bl: 26 * s, br: 26 * s });
      g.strokeCircle(cx - 32 * s, cy - 22 * s, 14 * s);
      g.strokeCircle(cx + 32 * s, cy - 22 * s, 14 * s);
      g.fillRect(cx - 7 * s, cy + 4 * s, 14 * s, 20 * s);
      g.fillRoundedRect(cx - 26 * s, cy + 22 * s, 52 * s, 16 * s, 5 * s);
      break;
    case "friends":
      g.fillCircle(cx - 18 * s, cy - 18 * s, 16 * s);
      g.fillCircle(cx + 20 * s, cy - 14 * s, 13 * s);
      g.fillRoundedRect(cx - 46 * s, cy + 4 * s, 56 * s, 36 * s, { tl: 26 * s, tr: 26 * s, bl: 6 * s, br: 6 * s });
      g.fillRoundedRect(cx + 2 * s, cy + 6 * s, 44 * s, 32 * s, { tl: 20 * s, tr: 20 * s, bl: 6 * s, br: 6 * s });
      break;
    case "users":
    case "profile":
      g.fillCircle(cx, cy - 18 * s, 20 * s);
      g.fillRoundedRect(cx - 34 * s, cy + 8 * s, 68 * s, 34 * s, { tl: 30 * s, tr: 30 * s, bl: 8 * s, br: 8 * s });
      break;
    case "sound":
      g.fillRect(cx - 40 * s, cy - 14 * s, 20 * s, 28 * s);
      g.fillTriangle(cx - 24 * s, cy - 14 * s, cx + 6 * s, cy - 38 * s, cx + 6 * s, cy + 38 * s);
      g.fillTriangle(cx - 24 * s, cy - 14 * s, cx + 6 * s, cy + 38 * s, cx - 24 * s, cy + 14 * s);
      g.beginPath(); g.arc(cx + 10 * s, cy, 20 * s, -0.9, 0.9); g.strokePath();
      g.beginPath(); g.arc(cx + 10 * s, cy, 38 * s, -0.9, 0.9); g.strokePath();
      break;
    case "map":
      g.fillPoints([
        { x: cx - 42 * s, y: cy - 28 * s }, { x: cx - 14 * s, y: cy - 40 * s }, { x: cx + 14 * s, y: cy - 28 * s },
        { x: cx + 42 * s, y: cy - 40 * s }, { x: cx + 42 * s, y: cy + 28 * s }, { x: cx + 14 * s, y: cy + 40 * s },
        { x: cx - 14 * s, y: cy + 28 * s }, { x: cx - 42 * s, y: cy + 40 * s },
      ], true);
      g.lineStyle(Math.max(3, 6 * s), shiftColor(color, color === PALETTE.white ? -0.35 : 0.45), 1);
      g.lineBetween(cx - 14 * s, cy - 40 * s, cx - 14 * s, cy + 28 * s);
      g.lineBetween(cx + 14 * s, cy - 28 * s, cx + 14 * s, cy + 40 * s);
      break;
    case "book":
      g.fillRoundedRect(cx - 42 * s, cy - 34 * s, 40 * s, 70 * s, 6 * s);
      g.fillRoundedRect(cx + 2 * s, cy - 34 * s, 40 * s, 70 * s, 6 * s);
      break;
    case "gear": {
      for (let i = 0; i < 8; i += 1) {
        const a = (Math.PI / 4) * i;
        g.fillCircle(cx + Math.cos(a) * 34 * s, cy + Math.sin(a) * 34 * s, 11 * s);
      }
      g.fillCircle(cx, cy, 32 * s);
      g.fillStyle(shiftColor(color, color === PALETTE.white ? -0.5 : 0.7), 1);
      g.fillCircle(cx, cy, 13 * s);
      break;
    }
    case "home":
      g.fillTriangle(cx - 44 * s, cy - 2 * s, cx, cy - 42 * s, cx + 44 * s, cy - 2 * s);
      g.fillRect(cx - 30 * s, cy - 6 * s, 60 * s, 44 * s);
      break;
    case "play":
      g.fillTriangle(cx - 26 * s, cy - 38 * s, cx + 38 * s, cy, cx - 26 * s, cy + 38 * s);
      break;
    case "globe":
      g.strokeCircle(cx, cy, 38 * s);
      g.strokeEllipse(cx, cy, 36 * s, 76 * s);
      g.lineBetween(cx - 38 * s, cy, cx + 38 * s, cy);
      break;
    case "back":
      g.lineStyle(Math.max(6, 14 * s), color, 1);
      g.lineBetween(cx + 30 * s, cy, cx - 26 * s, cy);
      g.lineBetween(cx - 30 * s, cy, cx - 4 * s, cy - 26 * s);
      g.lineBetween(cx - 30 * s, cy, cx - 4 * s, cy + 26 * s);
      break;
    case "close":
      g.lineStyle(Math.max(6, 14 * s), color, 1);
      g.lineBetween(cx - 28 * s, cy - 28 * s, cx + 28 * s, cy + 28 * s);
      g.lineBetween(cx + 28 * s, cy - 28 * s, cx - 28 * s, cy + 28 * s);
      break;
    case "check":
      g.lineStyle(Math.max(6, 14 * s), color, 1);
      g.lineBetween(cx - 32 * s, cy + 2 * s, cx - 8 * s, cy + 26 * s);
      g.lineBetween(cx - 8 * s, cy + 26 * s, cx + 34 * s, cy - 24 * s);
      break;
    case "marble":
      // Solid ball with a light glint, like a glass marble.
      g.fillCircle(cx, cy, 38 * s);
      g.lineStyle(8 * s, 0xffffff, 0.9);
      g.beginPath(); g.arc(cx, cy, 25 * s, Math.PI * 1.08, Math.PI * 1.42); g.strokePath();
      g.fillStyle(0xffffff, 0.9).fillCircle(cx + 13 * s, cy - 24 * s, 4.5 * s);
      break;
    case "magnet": {
      // Horseshoe magnet with light tips.
      g.lineStyle(26 * s, color, 1);
      g.beginPath(); g.arc(cx, cy - 2 * s, 26 * s, Math.PI, 0, true); g.strokePath();
      g.lineBetween(cx - 26 * s, cy - 2 * s, cx - 26 * s, cy - 30 * s);
      g.lineBetween(cx + 26 * s, cy - 2 * s, cx + 26 * s, cy - 30 * s);
      g.fillStyle(shiftColor(color, color === PALETTE.white ? -0.25 : 0.6), 1);
      g.fillRect(cx - 39 * s, cy - 44 * s, 26 * s, 14 * s);
      g.fillRect(cx + 13 * s, cy - 44 * s, 26 * s, 14 * s);
      break;
    }
    case "lock":
      g.beginPath(); g.arc(cx, cy - 12 * s, 20 * s, Math.PI, 0); g.strokePath();
      g.lineBetween(cx - 20 * s, cy - 12 * s, cx - 20 * s, cy + 2 * s);
      g.lineBetween(cx + 20 * s, cy - 12 * s, cx + 20 * s, cy + 2 * s);
      g.fillRoundedRect(cx - 32 * s, cy - 2 * s, 64 * s, 44 * s, 8 * s);
      break;
    case "robot":
      g.fillRoundedRect(cx - 36 * s, cy - 24 * s, 72 * s, 56 * s, 14 * s);
      g.lineBetween(cx, cy - 26 * s, cx, cy - 40 * s);
      g.fillCircle(cx, cy - 42 * s, 7 * s);
      g.fillStyle(shiftColor(color, color === PALETTE.white ? -0.6 : 0.8), 1);
      g.fillCircle(cx - 15 * s, cy, 8 * s);
      g.fillCircle(cx + 15 * s, cy, 8 * s);
      break;
    case "copy":
      g.lineStyle(Math.max(4, 9 * s), color, 1);
      g.strokeRoundedRect(cx - 34 * s, cy - 22 * s, 46 * s, 56 * s, 8 * s);
      g.strokeRoundedRect(cx - 12 * s, cy - 40 * s, 46 * s, 56 * s, 8 * s);
      break;
    case "plus":
      g.lineStyle(Math.max(6, 16 * s), color, 1);
      g.lineBetween(cx - 32 * s, cy, cx + 32 * s, cy);
      g.lineBetween(cx, cy - 32 * s, cx, cy + 32 * s);
      break;
  }
}

/* ---------------------------------------------------------------- panels */

export type PanelOptions = {
  fill?: number;
  shade?: number;
  radius?: number;
  depth?: number;
  outline?: number | null;
  outlineWidth?: number;
  alpha?: number;
};

/** A chunky card: soft drop shadow, darker bottom lip, ink outline. */
export class ClayPanel extends GameObjects.Container {
  private graphics: Phaser.GameObjects.Graphics;
  private options: Required<Omit<PanelOptions, "outline">> & { outline: number | null };

  constructor(scene: Scene, x: number, y: number, public panelWidth: number, public panelHeight: number, options: PanelOptions = {}) {
    super(scene, x, y);
    this.options = {
      fill: options.fill ?? PALETTE.paper,
      shade: options.shade ?? PALETTE.creamShade,
      radius: options.radius ?? RADIUS.lg,
      depth: options.depth ?? 10,
      outline: options.outline === undefined ? PALETTE.ink : options.outline,
      outlineWidth: options.outlineWidth ?? OUTLINE,
      alpha: options.alpha ?? 1,
    };
    this.graphics = scene.add.graphics();
    this.add(this.graphics);
    this.setSize(panelWidth, panelHeight);
    this.redraw();
    scene.add.existing(this);
  }

  setFill(fill: number, shade?: number) {
    this.options.fill = fill;
    if (shade !== undefined) this.options.shade = shade;
    return this.redraw();
  }

  setOutline(color: number | null, width?: number) {
    this.options.outline = color;
    if (width !== undefined) this.options.outlineWidth = width;
    return this.redraw();
  }

  redraw() {
    const { fill, shade, radius, depth, outline, outlineWidth, alpha } = this.options;
    const w = this.panelWidth;
    const h = this.panelHeight;
    const r = Math.min(radius, (h - depth) / 2, w / 2);
    const g = this.graphics.clear();
    g.fillStyle(0x3d2314, 0.16 * alpha).fillRoundedRect(-w / 2 + 6, -h / 2 + 14, w, h, r);
    g.fillStyle(shade, alpha).fillRoundedRect(-w / 2, -h / 2 + depth, w, h - depth, r);
    if (outline !== null) g.lineStyle(outlineWidth, outline, 0.92 * alpha).strokeRoundedRect(-w / 2, -h / 2 + depth, w, h - depth, r);
    g.fillStyle(fill, alpha).fillRoundedRect(-w / 2, -h / 2, w, h - depth, r);
    if (outline !== null) g.lineStyle(outlineWidth, outline, 0.92 * alpha).strokeRoundedRect(-w / 2, -h / 2, w, h - depth, r);
    return this;
  }
}

export function addPanel(scene: Scene, x: number, y: number, width: number, height: number, options: PanelOptions = {}) {
  return new ClayPanel(scene, x, y, width, height, options);
}

/* --------------------------------------------------------------- buttons */

export type ButtonOptions = {
  tone?: Tone;
  size?: number;
  subtitle?: string;
  icon?: IconKind;
  iconSize?: number;
  layout?: "row" | "stack";
  radius?: number;
  depth?: number;
  selected?: boolean;
  disabled?: boolean;
  sound?: () => void;
};

/** Pressable 3D button. Fires on release so a drag-away cancels the tap. */
export class ClayButton extends GameObjects.Container {
  private face: Phaser.GameObjects.Graphics;
  private iconGraphics: Phaser.GameObjects.Graphics;
  private label: Phaser.GameObjects.Text;
  private subtitleText?: Phaser.GameObjects.Text;
  private pressed = false;
  private hovered = false;
  private tone: Tone;
  private enabled: boolean;
  private selected: boolean;

  constructor(
    scene: Scene,
    x: number,
    y: number,
    private buttonWidth: number,
    private buttonHeight: number,
    labelText: string,
    private action: () => void,
    private options: ButtonOptions = {},
  ) {
    super(scene, x, y);
    this.tone = options.tone ?? "neutral";
    this.enabled = !options.disabled;
    this.selected = options.selected ?? false;
    this.face = scene.add.graphics();
    this.iconGraphics = scene.add.graphics();
    const size = options.size ?? TYPE.label;
    this.label = addText(scene, 0, 0, labelText, { size, color: TONES[this.tone].text, display: true });
    if (options.subtitle) {
      this.subtitleText = addText(scene, 0, 0, options.subtitle, {
        size: Math.max(TYPE.small, Math.round(size * 0.6)), bold: false, color: TONES[this.tone].text,
      }).setAlpha(0.88);
    }
    this.add([this.face, this.iconGraphics, this.label, ...(this.subtitleText ? [this.subtitleText] : [])]);
    this.setSize(buttonWidth, buttonHeight);
    this.setInteractive(new Geom.Rectangle(0, 0, buttonWidth, buttonHeight), Geom.Rectangle.Contains);
    if (this.input) this.input.cursor = "pointer";
    this.on("pointerover", () => { this.hovered = true; this.redraw(); });
    this.on("pointerout", () => { this.hovered = false; this.pressed = false; this.redraw(); });
    this.on("pointerdown", () => { if (this.enabled) { this.pressed = true; this.redraw(); } });
    this.on("pointerup", () => {
      if (!this.pressed || !this.enabled) return;
      this.pressed = false;
      this.redraw();
      this.options.sound?.();
      this.action();
    });
    this.redraw();
    scene.add.existing(this);
  }

  setText(value: string) {
    this.label.setText(value);
    return this.redraw();
  }

  setSubtitle(value: string) {
    this.subtitleText?.setText(value);
    return this.redraw();
  }

  setTone(tone: Tone) {
    this.tone = tone;
    return this.redraw();
  }

  setSelected(selected: boolean) {
    this.selected = selected;
    return this.redraw();
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    return this.redraw();
  }

  redraw() {
    if (!this.scene) return this;
    const w = this.buttonWidth;
    const h = this.buttonHeight;
    const depth = this.options.depth ?? Math.max(7, Math.min(14, Math.round(h * 0.09)));
    const offset = this.pressed ? depth - 3 : 0;
    const colors = TONES[this.tone];
    const faceColor = this.hovered && this.enabled ? shiftColor(colors.face, 0.12) : colors.face;
    const faceHeight = h - depth;
    const r = Math.min(this.options.radius ?? RADIUS.md, faceHeight / 2);
    const left = -w / 2;
    const top = -h / 2;
    const g = this.face.clear();
    g.fillStyle(0x3d2314, 0.18).fillRoundedRect(left + 5, top + depth + 8, w, faceHeight, r);
    g.fillStyle(colors.shade, 1).fillRoundedRect(left, top + depth, w, faceHeight, r);
    g.lineStyle(OUTLINE, PALETTE.ink, 0.92).strokeRoundedRect(left, top + depth, w, faceHeight, r);
    g.fillStyle(faceColor, 1).fillRoundedRect(left, top + offset, w, faceHeight, r);
    g.fillStyle(0xffffff, this.tone === "neutral" ? 0.55 : 0.22)
      .fillRoundedRect(left + 14, top + offset + 9, w - 28, Math.max(8, faceHeight * 0.3), Math.min(r * 0.7, faceHeight * 0.15));
    if (this.selected) {
      g.lineStyle(OUTLINE + 4, PALETTE.sun, 1).strokeRoundedRect(left - 7, top + offset - 7, w + 14, faceHeight + 14, r + 6);
    }
    g.lineStyle(OUTLINE, PALETTE.ink, 0.92).strokeRoundedRect(left, top + offset, w, faceHeight, r);

    const centerY = top + offset + faceHeight / 2;
    const textColor = hex(colors.text);
    this.label.setColor(textColor);
    this.subtitleText?.setColor(textColor);
    const iconSize = this.options.iconSize ?? Math.round(faceHeight * 0.5);
    const stack = this.options.layout === "stack";
    const hasIcon = Boolean(this.options.icon);
    const padding = Math.min(44, w * 0.08);
    this.iconGraphics.clear();
    if (stack) {
      const labelHeight = this.label.height;
      const totalHeight = (hasIcon ? iconSize + 10 : 0) + labelHeight;
      const startY = centerY - totalHeight / 2;
      if (hasIcon) drawIcon(this.iconGraphics, this.options.icon!, 0, startY + iconSize / 2, iconSize, colors.text);
      this.label.setPosition(0, startY + (hasIcon ? iconSize + 10 : 0) + labelHeight / 2);
      fitText(this.label, w - padding);
    } else {
      const iconSpace = hasIcon ? iconSize + 22 : 0;
      const textWidth = w - padding * 2 - iconSpace;
      fitText(this.label, textWidth);
      if (this.subtitleText) fitText(this.subtitleText, textWidth);
      const blockWidth = Math.max(this.label.displayWidth, this.subtitleText?.displayWidth ?? 0);
      const contentWidth = iconSpace + blockWidth;
      const startX = -contentWidth / 2;
      if (hasIcon) drawIcon(this.iconGraphics, this.options.icon!, startX + iconSize / 2, centerY, iconSize, colors.text);
      const textX = startX + iconSpace + blockWidth / 2;
      if (this.subtitleText) {
        const gap = 4;
        const total = this.label.displayHeight + this.subtitleText.displayHeight + gap;
        this.label.setPosition(textX, centerY - total / 2 + this.label.displayHeight / 2);
        this.subtitleText.setPosition(textX, centerY + total / 2 - this.subtitleText.displayHeight / 2);
      } else {
        this.label.setPosition(textX, centerY);
      }
    }
    this.setAlpha(this.enabled ? 1 : 0.5);
    return this;
  }
}

export function addButton(
  scene: Scene,
  x: number,
  y: number,
  width: number,
  height: number,
  label: string,
  action: () => void,
  options: ButtonOptions = {},
) {
  return new ClayButton(scene, x, y, width, height, label, action, options);
}

/* --------------------------------------------------------------- toggles */

export class ClayToggle extends GameObjects.Container {
  private graphics: Phaser.GameObjects.Graphics;
  private knob: Phaser.GameObjects.Arc;

  constructor(scene: Scene, x: number, y: number, private value: boolean, private onChange: (value: boolean) => void) {
    super(scene, x, y);
    this.graphics = scene.add.graphics();
    this.knob = scene.add.circle(0, 0, 32, PALETTE.white).setStrokeStyle(OUTLINE, PALETTE.ink, 0.92);
    this.add([this.graphics, this.knob]);
    this.setSize(170, 90);
    this.setInteractive(new Geom.Rectangle(0, 0, 170, 90), Geom.Rectangle.Contains);
    if (this.input) this.input.cursor = "pointer";
    this.on("pointerup", () => {
      this.value = !this.value;
      this.redraw(true);
      this.onChange(this.value);
    });
    this.redraw(false);
    scene.add.existing(this);
  }

  private redraw(animate: boolean) {
    this.graphics.clear()
      .fillStyle(this.value ? PALETTE.grass : 0xcab79a, 1)
      .fillRoundedRect(-80, -38, 160, 76, 38)
      .lineStyle(OUTLINE, PALETTE.ink, 0.92)
      .strokeRoundedRect(-80, -38, 160, 76, 38);
    const target = this.value ? 42 : -42;
    if (animate) this.scene.tweens.add({ targets: this.knob, x: target, duration: 140, ease: "Back.easeOut" });
    else this.knob.setX(target);
  }
}

/* --------------------------------------------------------------- sliders */

/** Horizontal volume slider; returns a cleanup for its scene-level listeners. */
export function addSlider(
  scene: Scene,
  x: number,
  y: number,
  width: number,
  value: number,
  onChange: (value: number) => void,
  options: { color?: number; enabled?: () => boolean } = {},
) {
  const container = scene.add.container(x, y);
  const track = scene.add.graphics();
  const knob = scene.add.circle(0, 0, 30, PALETTE.white).setStrokeStyle(OUTLINE, PALETTE.ink, 0.92);
  const hit = scene.add.rectangle(0, 0, width + 60, 96, 0xffffff, 0.001).setInteractive({ useHandCursor: true });
  container.add([track, knob, hit]);
  const left = -width / 2;
  let current = value;
  const draw = () => {
    const enabled = options.enabled?.() ?? true;
    const fill = enabled ? options.color ?? PALETTE.orange : 0xb8a88d;
    track.clear()
      .fillStyle(0xe6d3b0, 1).fillRoundedRect(left, -14, width, 28, 14)
      .fillStyle(fill, 1).fillRoundedRect(left, -14, Math.max(28, width * current / 100), 28, 14)
      .lineStyle(4, PALETTE.ink, 0.85).strokeRoundedRect(left, -14, width, 28, 14);
    knob.setX(left + width * current / 100).setAlpha(enabled ? 1 : 0.7);
  };
  let dragging = false;
  const setFromPointer = (pointer: Phaser.Input.Pointer) => {
    const local = pointer.worldX - (container.x + (container.parentContainer?.x ?? 0));
    current = Math.round(Math.max(0, Math.min(1, (local - left) / width)) * 100);
    draw();
    onChange(current);
  };
  const onMove = (pointer: Phaser.Input.Pointer) => { if (dragging) setFromPointer(pointer); };
  const onUp = () => { dragging = false; };
  hit.on("pointerdown", (pointer: Phaser.Input.Pointer) => { dragging = true; setFromPointer(pointer); });
  scene.input.on("pointermove", onMove);
  scene.input.on("pointerup", onUp);
  scene.input.on("pointerupoutside", onUp);
  const cleanup = () => {
    scene.input.off("pointermove", onMove);
    scene.input.off("pointerup", onUp);
    scene.input.off("pointerupoutside", onUp);
  };
  scene.events.once("shutdown", cleanup);
  container.once("destroy", cleanup);
  draw();
  return { container, redraw: draw, cleanup };
}

/* -------------------------------------------------------------- backdrop */

/** Flat-topped acacia, the savanna's silhouette, drawn with its trunk base at (x, y). */
function drawAcacia(g: Phaser.GameObjects.Graphics, x: number, y: number, size: number, color: number) {
  const s = size / 100;
  g.fillStyle(color, 1);
  g.fillTriangle(x - 7 * s, y, x + 7 * s, y, x + 2 * s, y - 70 * s);
  g.lineStyle(7 * s, color, 1);
  g.lineBetween(x + 1 * s, y - 46 * s, x - 34 * s, y - 78 * s);
  g.lineBetween(x + 2 * s, y - 52 * s, x + 38 * s, y - 80 * s);
  g.fillEllipse(x - 40 * s, y - 86 * s, 88 * s, 26 * s);
  g.fillEllipse(x + 30 * s, y - 92 * s, 104 * s, 30 * s);
  g.fillEllipse(x - 2 * s, y - 100 * s, 120 * s, 28 * s);
}

/** A rolling ridge across the whole bleed width, filled down to the bottom of the bleed. */
function fillRidge(g: Phaser.GameObjects.Graphics, color: number, baseY: number, amplitude: number, wavelength: number, phase: number) {
  const left = -STAGE_BLEED_X;
  const right = GAME_WINDOW_WIDTH + STAGE_BLEED_X;
  const bottom = GAME_WINDOW_HEIGHT + STAGE_BLEED_Y;
  const points: Array<{ x: number; y: number }> = [{ x: left, y: bottom }];
  for (let x = left; x <= right; x += 40) {
    points.push({ x, y: baseY - Math.sin((x / wavelength) * Math.PI * 2 + phase) * amplitude });
  }
  points.push({ x: right, y: bottom });
  g.fillStyle(color, 1).fillPoints(points, true);
}

/**
 * Warm savanna sky with a slow-turning sun, drifting clouds and a horizon of
 * dunes and acacias. It reaches past the stage on every side, so whatever
 * shape the screen is, the scene runs edge to edge.
 */
export function drawSavannaBackdrop(scene: Scene, options: { sunX?: number; sunY?: number; sun?: boolean; hills?: boolean } = {}) {
  const width = GAME_WINDOW_WIDTH;
  const height = GAME_WINDOW_HEIGHT;
  const left = -STAGE_BLEED_X;
  const top = -STAGE_BLEED_Y;
  const fullWidth = width + STAGE_BLEED_X * 2;
  const layer = scene.add.container(0, 0).setDepth(-1000);
  const sky = scene.add.graphics();
  sky.fillStyle(PALETTE.skyTop, 1).fillRect(left, top, fullWidth, STAGE_BLEED_Y);
  sky.fillGradientStyle(PALETTE.skyTop, PALETTE.skyTop, PALETTE.skyBottom, PALETTE.skyBottom, 1);
  sky.fillRect(left, 0, fullWidth, height);
  sky.fillStyle(PALETTE.skyBottom, 1).fillRect(left, height, fullWidth, STAGE_BLEED_Y);
  layer.add(sky);

  if (options.sun !== false) {
    const sunX = options.sunX ?? width / 2;
    const sunY = options.sunY ?? 360;
    const rays = scene.add.graphics({ x: sunX, y: sunY });
    rays.fillStyle(0xffffff, 0.22);
    const reach = 2600;
    for (let index = 0; index < 14; index += 1) {
      const a = (Math.PI * 2 * index) / 14;
      const spread = 0.11;
      rays.fillTriangle(0, 0,
        Math.cos(a - spread) * reach, Math.sin(a - spread) * reach,
        Math.cos(a + spread) * reach, Math.sin(a + spread) * reach);
    }
    const glow = scene.add.graphics();
    glow.fillStyle(0xfff3c8, 0.55).fillCircle(sunX, sunY, 250);
    glow.fillStyle(0xffe08a, 0.8).fillCircle(sunX, sunY, 190);
    layer.add([rays, glow]);
    scene.tweens.add({ targets: rays, rotation: Math.PI * 2, duration: 90_000, repeat: -1 });
  }

  const cloud = (x: number, y: number, scale: number, drift: number) => {
    const g = scene.add.graphics({ x, y });
    g.fillStyle(0xffffff, 0.75);
    g.fillEllipse(0, 0, 170 * scale, 70 * scale);
    g.fillEllipse(-60 * scale, 10 * scale, 110 * scale, 54 * scale);
    g.fillEllipse(62 * scale, 12 * scale, 120 * scale, 50 * scale);
    layer.add(g);
    scene.tweens.add({ targets: g, x: x + drift, duration: 14_000, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
  };
  cloud(170, 170, 1, 60);
  cloud(900, 120, 0.8, -50);
  cloud(860, 700, 0.6, -40);
  // Only seen on taller or wider screens.
  cloud(300, -220, 0.9, 50);
  cloud(-420, 260, 1.2, 70);
  cloud(1520, 420, 1.1, -60);
  cloud(-760, 900, 0.8, 40);
  cloud(1820, 980, 0.7, -40);

  if (options.hills !== false) {
    const hills = scene.add.graphics();
    fillRidge(hills, PALETTE.hillFar, height - 150, 34, 900, 0.6);
    [-880, -420, 1460, 1900].forEach((x, index) => {
      drawAcacia(hills, x, height - 150 - Math.sin((x / 900) * Math.PI * 2 + 0.6) * 34 + 6, index % 2 ? 120 : 150, 0xd9873b);
    });
    fillRidge(hills, PALETTE.hillNear, height - 40, 26, 1300, 2.1);
    fillRidge(hills, 0xd47a2e, height + 170, 18, 700, 4);
    layer.add(hills);
  }
  return layer;
}

/* ----------------------------------------------------------------- modal */

/** Dim layer that swallows clicks, for in-canvas dialogs. */
export function addScrim(scene: Scene, alpha = 0.55) {
  return scene.add.rectangle(GAME_WINDOW_WIDTH / 2, GAME_WINDOW_HEIGHT / 2,
    GAME_WINDOW_WIDTH + STAGE_BLEED_X * 2, GAME_WINDOW_HEIGHT + STAGE_BLEED_Y * 2, 0x2a160b, alpha)
    .setInteractive();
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
  blockGameInput(element);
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

