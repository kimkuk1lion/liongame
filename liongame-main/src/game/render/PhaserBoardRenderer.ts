import type { Scene } from "phaser";
import { GAME_HEIGHT, GAME_SCALE, GAME_WIDTH } from "../../constants";
import type { GameImpact, RenderArgs } from "../../system";
import { GAME_ITEM_DETAILS, type GameItemType } from "../items";
import type { MapObstacle, ObstacleMaterial } from "../maps";
import { MAGNET_RADIUS } from "../Marble";
import { createMarbleArtwork, marbleAppearanceTextureId, marbleTextureKey } from "../marbleArtwork";
import type { MarbleAppearance } from "../settings";
import { DISPLAY_FONT_FAMILY, FONT_FAMILY, PALETTE, PLAYER_COLORS, PLAYER_COLOR_SHADES, hex, shiftColor } from "../theme";
import { drawIcon } from "../uiKit";
import { LION_CROWN_KEY, LION_MANE_KEY, ensureLionTextures } from "../lionBadge";
import type { AimPreview, BoardRenderer } from "./BoardRenderer";

const S = GAME_SCALE;
const FRAME = 26;

export const BACKGROUNDS: Record<ObstacleMaterial, string> = {
  moss: "game-background-grass",
  stone: "game-background-stone",
  sandstone: "game-background-sandstone",
};

/**
 * One light, dark-outlined block look on every map: it stands out on green, blue and sand floors alike.
 * Rotating blocks share it and are told apart by the dark pivot bolt in their middle.
 */
const BLOCK = { fill: 0xf6ead2, light: 0xffffff, edge: 0x3d2314 };
export const MATERIALS: Record<ObstacleMaterial | "rotating" | "installed", { fill: number; light: number; edge: number }> = {
  moss: BLOCK,
  stone: BLOCK,
  sandstone: BLOCK,
  rotating: BLOCK,
  installed: { fill: PALETTE.sun, light: 0xfff0b3, edge: PALETTE.ink },
};

export const ITEM_ICONS: Record<GameItemType, "gear" | "plus" | "play" | "magnet"> = {
  "stability-lens": "gear",
  "obstacle-kit": "plus",
  "phase-shot": "play",
  magnet: "magnet",
};

type ObstacleView = { body: Phaser.GameObjects.Graphics; shadow: Phaser.GameObjects.Graphics };

/** Player ring and marble face textures, shared by both board views and the game-over list. */
export function ensureMarbleTextures(scene: Scene, appearances: MarbleAppearance[]) {
  PLAYER_COLORS.forEach((color, index) => {
    const key = `marble-ring-${index}`;
    if (scene.textures.exists(key)) return;
    const texture = scene.textures.createCanvas(key, 96, 96);
    if (!texture) return;
    const context = texture.getContext();
    const gradient = context.createRadialGradient(34, 28, 6, 48, 50, 48);
    gradient.addColorStop(0, hex(shiftColor(color, 0.55)));
    gradient.addColorStop(0.45, hex(color));
    gradient.addColorStop(1, hex(PLAYER_COLOR_SHADES[index]));
    context.fillStyle = gradient;
    context.beginPath();
    context.arc(48, 48, 46, 0, Math.PI * 2);
    context.fill();
    context.lineWidth = 4;
    context.strokeStyle = "rgba(61,35,20,0.85)";
    context.stroke();
    texture.refresh();
  });
  appearances.forEach((appearance, playerIndex) => {
    const uploadedKey = appearance.kind === "custom" ? `uploaded-marble-${marbleAppearanceTextureId(appearance)}` : undefined;
    const customImage = uploadedKey && scene.textures.exists(uploadedKey)
      ? scene.textures.get(uploadedKey).getSourceImage() as CanvasImageSource
      : undefined;
    [false, true].forEach((isLion) => {
      const key = marbleTextureKey(playerIndex, appearance, isLion);
      if (scene.textures.exists(key)) return;
      const texture = scene.textures.createCanvas(key, 96, 96);
      if (!texture) return;
      texture.getContext().drawImage(createMarbleArtwork(appearance, isLion, customImage), 0, 0);
      texture.refresh();
    });
  });
}

/** 2D top-down board drawn with Phaser. Owns every board visual, nothing else. */
export class PhaserBoardRenderer implements BoardRenderer {
  private readonly board: Phaser.GameObjects.Container;
  private readonly background: Phaser.GameObjects.TileSprite;
  private readonly vignette: Phaser.GameObjects.Graphics;
  private readonly holeLayer: Phaser.GameObjects.Container;
  private readonly obstacleLayer: Phaser.GameObjects.Container;
  private readonly pickupLayer: Phaser.GameObjects.Container;
  private readonly marbleLayer: Phaser.GameObjects.Container;
  private readonly aimGraphics: Phaser.GameObjects.Graphics;
  private readonly placementGraphics: Phaser.GameObjects.Graphics;
  private readonly turnRing: Phaser.GameObjects.Arc;
  /** Big "your marble" cue under and above the marble to shoot, shown until the drag starts. */
  private readonly readyGlow: Phaser.GameObjects.Container;
  private readonly readyArrow: Phaser.GameObjects.Container;
  private readonly readyArrowShape: Phaser.GameObjects.Graphics;
  private readyWanted = false;
  private aiming = false;
  private readonly targetRing: Phaser.GameObjects.Arc;

  private holeImages: Phaser.GameObjects.Image[] = [];
  private holeLabels: Phaser.GameObjects.Text[] = [];
  private obstacleViews: ObstacleView[] = [];
  private installedCount = 0;
  private renderedSignature = "";
  private renderedMapIndex = -1;
  private pickupViews = new Map<string, Phaser.GameObjects.Container>();
  private marbles: Array<{
    shadow: Phaser.GameObjects.Ellipse;
    ring: Phaser.GameObjects.Image;
    art: Phaser.GameObjects.Image;
    mane: Phaser.GameObjects.Image;
    crown: Phaser.GameObjects.Image;
    label: Phaser.GameObjects.Text;
  }> = [];
  private phaseThroughIndex: number | null = null;
  private readonly hiddenMarbles = new Set<number>();
  private readonly fxClock = { lastBounce: 0 };

  constructor(
    private readonly scene: Scene,
    private readonly boardX: number,
    private readonly boardY: number,
    private readonly appearances: MarbleAppearance[],
  ) {
    ensureMarbleTextures(scene, appearances);
    ensureLionTextures(scene);
    this.drawFrame();
    this.board = scene.add.container(boardX, boardY).setDepth(0);
    this.background = scene.add.tileSprite(0, 0, GAME_WIDTH, GAME_HEIGHT, BACKGROUNDS.moss).setOrigin(0).setTileScale(1.1);
    this.vignette = scene.add.graphics();
    this.drawVignette();
    this.holeLayer = scene.add.container(0, 0);
    this.obstacleLayer = scene.add.container(0, 0);
    this.pickupLayer = scene.add.container(0, 0);
    this.aimGraphics = scene.add.graphics().setVisible(false);
    this.placementGraphics = scene.add.graphics().setVisible(false);
    this.targetRing = scene.add.circle(0, 0, 44 * S).setStrokeStyle(6 * S, PALETTE.sun, 1).setVisible(false);
    this.turnRing = scene.add.circle(0, 0, 26 * S).setStrokeStyle(5 * S, PALETTE.sun, 1).setVisible(false);
    this.marbleLayer = scene.add.container(0, 0);
    const glowFill = scene.add.circle(0, 0, 50 * S, 0xffffff, 0.45);
    const glowRing = scene.add.circle(0, 0, 44 * S).setStrokeStyle(9 * S, 0xffffff, 1);
    this.readyGlow = scene.add.container(0, 0, [glowFill, glowRing]).setVisible(false);
    this.readyArrowShape = scene.add.graphics();
    this.readyArrow = scene.add.container(0, 0, [this.readyArrowShape]).setVisible(false);
    this.board.add([
      this.background, this.vignette, this.holeLayer, this.targetRing, this.pickupLayer, this.obstacleLayer,
      this.aimGraphics, this.placementGraphics, this.readyGlow, this.turnRing, this.marbleLayer, this.readyArrow,
    ]);
    scene.tweens.add({ targets: glowRing, scale: 1.7, alpha: 0, duration: 950, repeat: -1, ease: "Cubic.easeOut" });
    scene.tweens.add({ targets: glowFill, scale: 1.15, alpha: 0.25, duration: 600, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    scene.tweens.add({ targets: this.readyArrowShape, y: -18 * S, duration: 420, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    const maskShape = scene.make.graphics({ x: boardX, y: boardY }, false);
    maskShape.fillStyle(0xffffff).fillRoundedRect(0, 0, GAME_WIDTH, GAME_HEIGHT, 22);
    this.board.setMask(maskShape.createGeometryMask());
    scene.tweens.add({ targets: this.targetRing, scale: 1.18, alpha: 0.55, duration: 650, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    scene.tweens.add({ targets: this.turnRing, scale: 1.25, alpha: 0.45, duration: 520, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
  }

  /* -------------------------------------------------------------- setup */

  /** Chunky wooden frame around the play field (outside the board container). */
  private drawFrame() {
    const g = this.scene.add.graphics().setDepth(-1);
    const x = this.boardX - FRAME;
    const y = this.boardY - FRAME;
    const w = GAME_WIDTH + FRAME * 2;
    const h = GAME_HEIGHT + FRAME * 2;
    g.fillStyle(0x3d2314, 0.25).fillRoundedRect(x + 8, y + 18, w, h, 46);
    g.fillStyle(PALETTE.boardShade, 1).fillRoundedRect(x, y + 10, w, h, 46);
    g.fillStyle(PALETTE.board, 1).fillRoundedRect(x, y, w, h, 46);
    g.lineStyle(5, PALETTE.ink, 0.95).strokeRoundedRect(x, y, w, h, 46);
    g.fillStyle(0xffffff, 0.12).fillRoundedRect(x + 12, y + 8, w - 24, 14, 7);
    g.fillStyle(0x2a160b, 1).fillRoundedRect(this.boardX - 6, this.boardY - 6, GAME_WIDTH + 12, GAME_HEIGHT + 12, 26);
    // Corner studs.
    [[x + 22, y + 22], [x + w - 22, y + 22], [x + 22, y + h - 22], [x + w - 22, y + h - 22]].forEach(([cx, cy]) => {
      g.fillStyle(PALETTE.sun, 1).fillCircle(cx, cy, 9).lineStyle(3, PALETTE.ink, 0.9).strokeCircle(cx, cy, 9);
    });
  }

  private drawVignette() {
    const g = this.vignette.clear();
    for (let index = 0; index < 6; index += 1) {
      g.lineStyle(18, 0x000000, 0.05 + index * 0.012).strokeRoundedRect(index * 8, index * 8, GAME_WIDTH - index * 16, GAME_HEIGHT - index * 16, 22);
    }
    g.lineStyle(3, 0xffffff, 0.35).strokeRoundedRect(14, 14, GAME_WIDTH - 28, GAME_HEIGHT - 28, 16);
  }

  /* ------------------------------------------------------------- render */

  render(state: RenderArgs) {
    if (this.marbles.length === 0) this.createMarbles(state);
    if (this.holeImages.length === 0) this.createHoles(state);
    this.syncPickups(state);
    this.syncInstalledObstacles(state.installedObstacles);
    this.syncMapObstacles(state);
    this.updateObstacleRotations(state.map.obstacles);
    this.syncMarbles(state);
  }

  private createHoles(state: RenderArgs) {
    state.holes.forEach((hole, index) => {
      const rim = this.scene.add.circle(hole.x, hole.y, 36 * S, 0x2a160b, 0.18);
      const image = this.scene.add.image(hole.x, hole.y, "kenney-hole").setDisplaySize(68 * S, 68 * S);
      const label = this.scene.add.text(hole.x + 30 * S, hole.y - 30 * S, `${index + 1}`, {
        fontFamily: FONT_FAMILY, fontSize: "30px", fontStyle: "bold", color: "#ffffff",
        stroke: hex(PALETTE.ink), strokeThickness: 8, padding: { top: 6, bottom: 6, left: 2, right: 2 },
      }).setOrigin(0.5);
      this.holeLayer.add([rim, image, label]);
      this.holeImages.push(image);
      this.holeLabels.push(label);
    });
  }

  private createMarbles(state: RenderArgs) {
    state.marbles.forEach((marble) => {
      const shadow = this.scene.add.ellipse(0, 0, 34 * S, 14 * S, 0x1d120a, 0.4);
      const ring = this.scene.add.image(0, 0, `marble-ring-${marble.id % PLAYER_COLORS.length}`).setDisplaySize(44 * S, 44 * S);
      const art = this.scene.add.image(0, 0, marbleTextureKey(marble.id, this.appearances[marble.id], marble.lion)).setDisplaySize(34 * S, 34 * S);
      const label = this.scene.add.text(0, 0, `${marble.id + 1}`, {
        fontFamily: FONT_FAMILY, fontSize: "28px", fontStyle: "bold", color: "#ffffff",
        stroke: hex(PLAYER_COLOR_SHADES[marble.id % PLAYER_COLOR_SHADES.length]), strokeThickness: 8,
        padding: { top: 6, bottom: 6, left: 2, right: 2 },
      }).setOrigin(0.5);
      // Lion marks: a spinning golden mane behind the marble and a crown on top.
      const mane = this.scene.add.image(0, 0, LION_MANE_KEY).setDisplaySize(84 * S, 84 * S).setVisible(false);
      this.scene.tweens.add({ targets: mane, angle: 360, duration: 6000, repeat: -1 });
      const crown = this.scene.add.image(0, 0, LION_CROWN_KEY).setDisplaySize(34 * S, 25 * S).setVisible(false);
      this.marbleLayer.add([mane, shadow, ring, art, label, crown]);
      this.marbles.push({ shadow, ring, art, label, mane, crown });
    });
  }

  private syncPickups(state: RenderArgs) {
    if (this.pickupViews.size === 0) {
      state.itemPickups.forEach((pickup) => {
        const detail = GAME_ITEM_DETAILS[pickup.type];
        const view = this.scene.add.container(pickup.x, pickup.y);
        // White token with a dark rim: reads on green, blue and sand floors alike.
        const glow = this.scene.add.circle(0, 0, 36 * S).setStrokeStyle(5 * S, PALETTE.white, 0.9);
        const base = this.scene.add.graphics();
        base.fillStyle(PALETTE.ink, 0.35).fillCircle(0, 5, 29 * S);
        base.fillStyle(PALETTE.white, 1).fillCircle(0, 0, 29 * S);
        base.lineStyle(5, PALETTE.ink, 1).strokeCircle(0, 0, 29 * S);
        base.fillStyle(detail.color, 1).fillCircle(0, 0, 21 * S);
        base.lineStyle(3, shiftColor(detail.color, -0.45), 1).strokeCircle(0, 0, 21 * S);
        drawIcon(base, ITEM_ICONS[pickup.type], 0, 0, 28 * S, PALETTE.white);
        view.add([glow, base]);
        this.pickupLayer.add(view);
        this.pickupViews.set(pickup.id, view);
        this.scene.tweens.add({ targets: glow, scale: 1.45, alpha: 0, duration: 1100, repeat: -1, ease: "Cubic.easeOut" });
        this.scene.tweens.add({ targets: base, y: -5, duration: 1100, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
      });
    }
    state.itemPickups.forEach((pickup) => this.pickupViews.get(pickup.id)?.setVisible(!pickup.collected));
  }

  private syncInstalledObstacles(installed: readonly MapObstacle[]) {
    if (installed.length <= this.installedCount) return;
    installed.slice(this.installedCount).forEach((obstacle) => {
      const view = this.createObstacleView(obstacle, MATERIALS.installed);
      this.scene.tweens.add({ targets: view.body, scale: { from: 0.2, to: 1 }, duration: 260, ease: "Back.easeOut" });
    });
    this.installedCount = installed.length;
  }

  private syncMapObstacles(state: RenderArgs) {
    const signature = state.map.obstacles
      .map((o) => `${o.id}:${o.x.toFixed(1)}:${o.y.toFixed(1)}:${o.width.toFixed(1)}:${o.height.toFixed(1)}:${o.kind}`)
      .join("|") + (state.obstaclesEnabled ? "" : "#off");
    if (this.renderedMapIndex === state.mapIndex && this.renderedSignature === signature) return;
    this.background.setTexture(BACKGROUNDS[state.map.obstacleMaterial]);
    this.obstacleViews.splice(0).forEach(({ body, shadow }) => { body.destroy(); shadow.destroy(); });
    if (state.obstaclesEnabled) {
      state.map.obstacles.forEach((obstacle) => {
        const material = obstacle.kind === "rotating" ? MATERIALS.rotating : MATERIALS[state.map.obstacleMaterial];
        this.obstacleViews.push(this.createObstacleView(obstacle, material));
      });
    }
    state.holes.forEach((hole, index) => {
      this.holeImages[index]?.setPosition(hole.x, hole.y);
      this.holeLabels[index]?.setPosition(hole.x + 30 * S, hole.y - 30 * S);
    });
    this.renderedMapIndex = state.mapIndex;
    this.renderedSignature = signature;
  }

  /** Draws an obstacle with exactly the polygon the physics uses. */
  private createObstacleView(obstacle: MapObstacle, material: { fill: number; light: number; edge: number }): ObstacleView {
    const w = obstacle.width;
    const h = obstacle.height;
    const points = obstacle.kind === "corner"
      ? [{ x: -w / 2, y: -h / 2 }, { x: -w / 2, y: h / 2 }, { x: w / 2, y: h / 2 }]
      : [{ x: -w / 2, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }];
    const shadow = this.scene.add.graphics({ x: obstacle.x + 5, y: obstacle.y + 8 });
    shadow.fillStyle(0x1d120a, 0.38).fillPoints(points, true);
    const body = this.scene.add.graphics({ x: obstacle.x, y: obstacle.y });
    if (obstacle.kind === "corner") {
      body.fillStyle(material.fill, 1).fillPoints(points, true);
      body.fillStyle(material.light, 0.9).fillTriangle(-w / 2 + 5, -h / 2 + 12, -w / 2 + 5, h / 2 - 5, -w / 2 + 12, h / 2 - 5);
      body.lineStyle(4, material.edge, 1).strokePoints(points, true);
    } else {
      const radius = Math.min(8, Math.min(w, h) / 2 - 1);
      body.fillStyle(material.fill, 1).fillRoundedRect(-w / 2, -h / 2, w, h, radius);
      const long = w >= h;
      body.fillStyle(material.light, 0.85);
      if (long) body.fillRoundedRect(-w / 2 + 6, -h / 2 + 4, w - 12, Math.max(3, h * 0.24), 2);
      else body.fillRoundedRect(-w / 2 + 4, -h / 2 + 6, Math.max(3, w * 0.24), h - 12, 2);
      body.lineStyle(4, material.edge, 1).strokeRoundedRect(-w / 2, -h / 2, w, h, radius);
      if (obstacle.kind === "rotating") {
        // Pivot bolt: dark disc with a light centre, so it reads as "spins around here".
        const r = Math.max(9, Math.min(w, h) * 0.6);
        body.fillStyle(material.edge, 1).fillCircle(0, 0, r);
        body.fillStyle(material.light, 1).fillCircle(0, 0, r * 0.4);
      }
    }
    shadow.setRotation(obstacle.rotation ?? 0);
    body.setRotation(obstacle.rotation ?? 0);
    this.obstacleLayer.add([shadow, body]);
    return { body, shadow };
  }

  updateObstacleRotations(obstacles: readonly MapObstacle[]) {
    obstacles.forEach((obstacle, index) => {
      const view = this.obstacleViews[index];
      if (!view) return;
      view.body.setRotation(obstacle.rotation ?? 0);
      view.shadow.setRotation(obstacle.rotation ?? 0);
    });
  }

  private syncMarbles(state: RenderArgs) {
    this.holeImages.forEach((hole) => hole.setAlpha(0.55));
    this.holeLabels.forEach((label) => label.setAlpha(0.55));
    this.turnRing.setVisible(false);
    this.targetRing.setVisible(false);
    this.readyWanted = false;
    state.marbles.forEach((marble, index) => {
      const view = this.marbles[index];
      if (!view) return;
      const myTurn = index === state.turn && state.state !== "game_over";
      if (myTurn && marble.alive && !this.hiddenMarbles.has(index)) {
        const color = PLAYER_COLORS[index % PLAYER_COLORS.length];
        this.turnRing.setVisible(true).setPosition(marble.x, marble.y).setStrokeStyle(6 * S, marble.lion ? PALETTE.sun : color, 1);
        if (state.state === "wait_move") {
          this.readyWanted = true;
          const tone = marble.lion ? PALETTE.sun : color;
          this.readyGlow.setPosition(marble.x, marble.y);
          // White glow reads on every floor colour; the arrow carries the player's colour.
          this.readyArrow.setPosition(marble.x, marble.y - 34 * S);
          const a = this.readyArrowShape.clear();
          const w = 27 * S;
          const h = 30 * S;
          a.lineStyle(14, PALETTE.white, 1).strokeTriangle(-w, -h, w, -h, 0, 0);
          a.fillStyle(tone, 1).fillTriangle(-w, -h, w, -h, 0, 0);
          a.lineStyle(5, PALETTE.ink, 1).strokeTriangle(-w, -h, w, -h, 0, 0);
        }
        const target = !marble.lion ? this.holeImages[marble.hole] : undefined;
        if (target) {
          target.setAlpha(1);
          this.holeLabels[marble.hole]?.setAlpha(1);
          this.targetRing.setVisible(true).setPosition(target.x, target.y).setStrokeStyle(6 * S, color, 1);
        }
      }
      const visible = marble.alive ? 1 : 0;
      view.shadow.setPosition(marble.x + 3 * S, marble.y + 12 * S).setAlpha(marble.alive ? 0.4 : 0);
      view.ring.setPosition(marble.x, marble.y).setAlpha(visible);
      view.art.setPosition(marble.x, marble.y)
        .setTexture(marbleTextureKey(marble.id, this.appearances[marble.id], marble.lion))
        .setAlpha(marble.alive ? (this.phaseThroughIndex === index ? 0.55 : 1) : 0);
      view.ring.setAlpha(marble.alive ? (this.phaseThroughIndex === index ? 0.55 : 1) : 0);
      view.label.setPosition(marble.x + 17 * S, marble.y + 17 * S).setAlpha(marble.alive ? (myTurn ? 1 : 0.75) : 0);
      const lion = marble.lion && marble.alive;
      view.mane.setVisible(lion).setPosition(marble.x, marble.y);
      view.crown.setVisible(lion).setPosition(marble.x, marble.y - 30 * S);
      if (this.hiddenMarbles.has(index)) [view.shadow, view.ring, view.art, view.label, view.mane, view.crown].forEach((part) => part.setAlpha(0));
      else [view.mane, view.crown].forEach((part) => part.setAlpha(1));
    });
    this.updateReady();
  }

  private magnetField?: Phaser.GameObjects.Container;

  setMagnetTarget(point: { x: number; y: number } | null) {
    this.magnetField?.destroy(true);
    this.magnetField = undefined;
    if (!point) return;
    const { scene } = this;
    const radius = MAGNET_RADIUS;
    const field = scene.add.container(point.x, point.y);
    const area = scene.add.circle(0, 0, radius, 0xe5534b, 0.1).setStrokeStyle(4, 0xe5534b, 0.55);
    const wave = scene.add.circle(0, 0, radius).setStrokeStyle(5, 0xffffff, 0.7);
    field.add([area, wave]);
    this.board.addAt(field, this.board.getIndex(this.marbleLayer));
    scene.tweens.add({ targets: wave, scale: 0.2, alpha: 0, duration: 700, repeat: -1, ease: "Quad.easeIn" });
    this.magnetField = field;
  }

  setMarbleHidden(marbleIndex: number, hidden: boolean) {
    if (hidden) this.hiddenMarbles.add(marbleIndex);
    else this.hiddenMarbles.delete(marbleIndex);
  }

  setPhaseThrough(marbleIndex: number | null) {
    this.phaseThroughIndex = marbleIndex;
  }

  /* ---------------------------------------------------------------- aim */

  showAim({ origin, pointer, spread, quality }: AimPreview) {
    this.aiming = true;
    this.updateReady();
    const g = this.aimGraphics.clear().setVisible(true);
    const pullX = pointer.x - origin.x;
    const pullY = pointer.y - origin.y;
    const distance = Math.hypot(pullX, pullY);
    const angle = Math.atan2(-pullY, -pullX);
    const color = quality === "good" ? 0x4ee08f : quality === "ok" ? PALETTE.sun : PALETTE.red;

    // Rubber band back to the finger.
    const dots = Math.max(1, Math.floor(distance / 26));
    g.fillStyle(0xffffff, 0.85);
    for (let index = 1; index <= dots; index += 1) {
      const t = index / (dots + 1);
      g.fillCircle(origin.x + pullX * t, origin.y + pullY * t, 5 + 2 * (1 - t));
    }

    // Launch cone.
    const radius = 150 + Math.min(220, distance * 0.9);
    const steps = 18;
    const fan = [{ x: origin.x, y: origin.y }];
    for (let step = 0; step <= steps; step += 1) {
      const a = angle - spread + (spread * 2 * step) / steps;
      fan.push({ x: origin.x + Math.cos(a) * radius, y: origin.y + Math.sin(a) * radius });
    }
    g.fillStyle(color, 0.26).fillPoints(fan, true);
    g.lineStyle(3, color, 0.8).strokePoints(fan, true);

    // Direction arrow.
    const length = Math.min(radius - 10, 60 + distance * 1.1);
    const tipX = origin.x + Math.cos(angle) * length;
    const tipY = origin.y + Math.sin(angle) * length;
    g.lineStyle(14, PALETTE.ink, 0.9).lineBetween(origin.x, origin.y, tipX, tipY);
    g.lineStyle(8, color, 1).lineBetween(origin.x, origin.y, tipX, tipY);
    const head = 26;
    const left = { x: tipX - Math.cos(angle - 0.5) * head, y: tipY - Math.sin(angle - 0.5) * head };
    const right = { x: tipX - Math.cos(angle + 0.5) * head, y: tipY - Math.sin(angle + 0.5) * head };
    const tip = { x: tipX + Math.cos(angle) * 10, y: tipY + Math.sin(angle) * 10 };
    g.fillStyle(color, 1).fillTriangle(tip.x, tip.y, left.x, left.y, right.x, right.y);
    g.lineStyle(4, PALETTE.ink, 0.9).strokeTriangle(tip.x, tip.y, left.x, left.y, right.x, right.y);
  }

  hideAim() {
    this.aimGraphics.clear().setVisible(false);
    this.aiming = false;
    this.updateReady();
  }

  private updateReady() {
    const show = this.readyWanted && !this.aiming;
    this.readyGlow.setVisible(show);
    this.readyArrow.setVisible(show);
  }

  playImpact(impact: GameImpact) {
    const fx = this.scene.add.container(impact.x, impact.y);
    this.board.add(fx);
    playImpactEffect(this.scene, fx, impact, this.fxClock);
  }

  playCapture(point: { x: number; y: number }, victimIndex: number, points: number) {
    const fx = this.scene.add.container(point.x, point.y);
    this.board.add(fx);
    playCaptureEffect(this.scene, fx, victimIndex, points, marbleTextureKey(victimIndex, this.appearances[victimIndex], false));
  }

  showPlacement(point: { x: number; y: number } | null, valid: boolean) {
    const g = this.placementGraphics.clear();
    if (!point) {
      g.setVisible(false);
      return;
    }
    const w = 58 * S;
    const h = 14 * S;
    g.setVisible(true)
      .fillStyle(valid ? 0x4ee08f : PALETTE.red, 0.75)
      .fillRoundedRect(point.x - w / 2, point.y - h / 2, w, h, 6)
      .lineStyle(4, PALETTE.ink, 0.8)
      .strokeRoundedRect(point.x - w / 2, point.y - h / 2, w, h, 6);
  }

  /* -------------------------------------------------------------- utils */

  screenToBoard(x: number, y: number) {
    return { x: x - this.boardX, y: y - this.boardY };
  }

  boardToScreen(point: { x: number; y: number }) {
    return { x: point.x + this.boardX, y: point.y + this.boardY };
  }

  isInsideBoard(point: { x: number; y: number }) {
    return point.x >= 0 && point.x <= GAME_WIDTH && point.y >= 0 && point.y <= GAME_HEIGHT;
  }

  destroy() {
    this.board.destroy(true);
  }
}

export function playImpactEffect(scene: Scene, fx: Phaser.GameObjects.Container, impact: GameImpact, clock: { lastBounce: number }) {
  const color = PLAYER_COLORS[impact.marbleId % PLAYER_COLORS.length];
  let life = 500;

  const burst = (count: number, fill: number, distance: number, size: number, duration: number, star = false) => {
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.6;
      const reach = distance * (0.7 + Math.random() * 0.5);
      const piece = star
        ? scene.add.star(0, 0, 4, size * 0.35, size, fill).setStrokeStyle(2, PALETTE.ink, 0.5)
        : scene.add.circle(0, 0, size, fill, 0.9);
      fx.add(piece);
      scene.tweens.add({
        targets: piece,
        x: Math.cos(angle) * reach,
        y: Math.sin(angle) * reach,
        scale: 0.2,
        alpha: 0,
        angle: star ? 180 : 0,
        duration: duration * (0.8 + Math.random() * 0.4),
        ease: "Cubic.easeOut",
      });
    }
  };
  const ring = (fill: number, from: number, to: number, duration: number, width = 6) => {
    const shape = scene.add.circle(0, 0, from * S).setStrokeStyle(width * S, fill, 1);
    fx.add(shape);
    scene.tweens.add({ targets: shape, scale: to / from, alpha: 0, duration, ease: "Cubic.easeOut" });
  };

  switch (impact.kind) {
    case "bounce": {
      // Light dust puff, throttled so fast rattles don't pile up objects.
      const now = scene.time.now;
      if (now - clock.lastBounce < 90) { fx.destroy(); return; }
      clock.lastBounce = now;
      burst(4, 0xffffff, 26 * S, 4 * S, 260);
      life = 320;
      break;
    }
    case "marbleHit": {
      const flash = scene.add.circle(0, 0, 18 * S, 0xffffff, 0.95);
      fx.add(flash);
      scene.tweens.add({ targets: flash, scale: 2, alpha: 0, duration: 160, ease: "Quad.easeOut" });
      burst(8, color, 60 * S, 9 * S, 360, true);
      burst(5, 0xffffff, 40 * S, 4 * S, 280);
      scene.cameras.main.shake(90, 0.003);
      break;
    }
    case "hole": {
      ring(PALETTE.sun, 24, 70, 520, 7);
      ring(0xffffff, 18, 46, 380, 4);
      burst(10, PALETTE.sun, 80 * S, 11 * S, 620, true);
      burst(6, 0xffffff, 55 * S, 5 * S, 480);
      if (impact.points) {
        const label = scene.add.text(0, -24 * S, `+${impact.points}`, {
          fontFamily: DISPLAY_FONT_FAMILY, fontSize: `${Math.round(38 * S)}px`,
          color: hex(PALETTE.sun), stroke: hex(PALETTE.ink), strokeThickness: 9,
        }).setOrigin(0.5).setScale(0.3);
        fx.add(label);
        scene.tweens.add({ targets: label, scale: 1, duration: 220, ease: "Back.easeOut" });
        scene.tweens.add({ targets: label, y: -95 * S, alpha: 0, delay: 520, duration: 420, ease: "Quad.easeIn" });
      }
      life = 1000;
      break;
    }
    case "item": {
      ring(0xffffff, 16, 50, 420, 5);
      burst(7, 0xffffff, 55 * S, 8 * S, 420, true);
      break;
    }
  }
  scene.time.delayedCall(life, () => fx.destroy(true));
}

const SHARD_COUNT = 6;

/** Jagged pie-slice pieces of a marble's own picture, cached per marble look. */
function ensureMarbleShards(scene: Scene, victimIndex: number, artKey: string) {
  const base = `marble-shard-${victimIndex % PLAYER_COLORS.length}-${artKey}`;
  if (scene.textures.exists(`${base}-0`)) return base;
  const size = 128;
  const c = size / 2;
  const ring = scene.textures.get(`marble-ring-${victimIndex % PLAYER_COLORS.length}`).getSourceImage() as CanvasImageSource;
  const art = scene.textures.get(artKey).getSourceImage() as CanvasImageSource;
  // Shared jagged break lines so neighbouring pieces fit together.
  const cuts = Array.from({ length: SHARD_COUNT }, (_, i) => (i / SHARD_COUNT) * Math.PI * 2 + (Math.sin(i * 12.9898) * 0.5) * (Math.PI / SHARD_COUNT));
  for (let i = 0; i < SHARD_COUNT; i += 1) {
    const texture = scene.textures.createCanvas(`${base}-${i}`, size, size);
    if (!texture) continue;
    const ctx = texture.getContext();
    const a0 = cuts[i];
    const a1 = i === SHARD_COUNT - 1 ? cuts[0] + Math.PI * 2 : cuts[i + 1];
    const kink = 0.35 + 0.3 * Math.abs(Math.sin(i * 7.31));
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a0 + 0.2) * 6, c + Math.sin(a0 + 0.2) * 6);
    ctx.lineTo(c + Math.cos(a0 + 0.12) * c * kink, c + Math.sin(a0 + 0.12) * c * kink);
    ctx.lineTo(c + Math.cos(a0) * (c + 4), c + Math.sin(a0) * (c + 4));
    ctx.arc(c, c, c + 4, a0, a1);
    ctx.lineTo(c + Math.cos(a1 + 0.12) * c * (1 - kink * 0.6), c + Math.sin(a1 + 0.12) * c * (1 - kink * 0.6));
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(ring, 0, 0, size, size);
    const inner = size * (34 / 44);
    ctx.drawImage(art, (size - inner) / 2, (size - inner) / 2, inner, inner);
    ctx.restore();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.stroke();
    texture.refresh();
  }
  return base;
}

/**
 * The lion's catch: the victim marble cracks into pieces of its own picture that burst out,
 * spin and drop away, with a flash, glass dust and the score pop.
 */
export function playCaptureEffect(scene: Scene, fx: Phaser.GameObjects.Container, victimIndex: number, points: number, artKey: string) {
  const color = PLAYER_COLORS[victimIndex % PLAYER_COLORS.length];
  const shade = PLAYER_COLOR_SHADES[victimIndex % PLAYER_COLOR_SHADES.length];

  // White flash and an expanding shock ring.
  const flash = scene.add.circle(0, 0, 30 * S, 0xffffff, 0.95);
  const ring = scene.add.circle(0, 0, 20 * S).setStrokeStyle(8 * S, PALETTE.sun, 1);
  fx.add([ring]);

  // The marble itself breaks: pieces of its own picture fly apart.
  const base = scene.textures.exists(artKey) ? ensureMarbleShards(scene, victimIndex, artKey) : null;
  if (base) {
    const marbleSize = 78 * S;
    for (let i = 0; i < SHARD_COUNT; i += 1) {
      const angle = ((i + 0.5) / SHARD_COUNT) * Math.PI * 2;
      const piece = scene.add.image(0, 0, `${base}-${i}`).setDisplaySize(marbleSize, marbleSize);
      fx.add(piece);
      const distance = (80 + Math.random() * 70) * S;
      const spin = (Math.random() - 0.5) * 9;
      const startScale = piece.scaleX;
      const flight = { t: 0 };
      scene.tweens.add({
        targets: flight,
        t: 1,
        delay: 40,
        duration: 620 + Math.random() * 200,
        ease: "Linear",
        onUpdate: () => {
          const t = flight.t;
          const out = 1 - (1 - t) ** 3;
          piece.setPosition(Math.cos(angle) * distance * out, Math.sin(angle) * distance * out + 90 * S * t * t);
          piece.setRotation(spin * out).setScale(startScale * (1 - t * 0.35)).setAlpha(t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4);
        },
      });
    }
  }

  // Glass dust in the victim's colour.
  for (let i = 0; i < 8; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const distance = (60 + Math.random() * 110) * S;
    const size = (6 + Math.random() * 7) * S;
    const shard = scene.add.triangle(0, 0, 0, -size, size * 0.8, size * 0.7, -size * 0.8, size * 0.6, i % 3 === 0 ? 0xffffff : i % 2 ? color : shade)
      .setStrokeStyle(2, PALETTE.ink, 0.6)
      .setRotation(Math.random() * Math.PI);
    fx.add(shard);
    scene.tweens.add({
      targets: shard,
      x: Math.cos(angle) * distance,
      y: Math.sin(angle) * distance + 18 * S,
      rotation: shard.rotation + (Math.random() - 0.5) * 8,
      scale: 0.2,
      alpha: 0,
      duration: 420 + Math.random() * 220,
      ease: "Cubic.easeOut",
    });
  }
  fx.add(flash);
  scene.tweens.add({ targets: flash, scale: 2.2, alpha: 0, duration: 220, ease: "Quad.easeOut" });
  scene.tweens.add({ targets: ring, scale: 4, alpha: 0, duration: 420, ease: "Cubic.easeOut" });

  // Score pop.
  const label = scene.add.text(0, -10 * S, `+${points}`, {
    fontFamily: DISPLAY_FONT_FAMILY, fontSize: `${Math.round(36 * S)}px`,
    color: hex(PALETTE.sun), stroke: hex(PALETTE.ink), strokeThickness: 8,
  }).setOrigin(0.5).setScale(0.4);
  fx.add(label);
  scene.tweens.add({ targets: label, scale: 1, duration: 160, ease: "Back.easeOut" });
  scene.tweens.add({ targets: label, y: -70 * S, alpha: 0, delay: 380, duration: 420, ease: "Quad.easeIn" });

  punchCamera(scene, fx);
  scene.time.delayedCall(1000, () => fx.destroy(true));
}

/** Quick zoom toward the hit, a hard shake, then ease back to the normal view. */
function punchCamera(scene: Scene, fx: Phaser.GameObjects.Container) {
  const camera = scene.cameras.main;
  const world = fx.getWorldTransformMatrix();
  const home = { x: camera.width / 2, y: camera.height / 2 };
  // Lean a third of the way toward the hit so the board stays in view.
  const focus = { x: home.x + (world.tx - home.x) * 0.35, y: home.y + (world.ty - home.y) * 0.35 };
  camera.pan(focus.x, focus.y, 110, "Quad.easeOut", true);
  camera.zoomTo(1.3, 110, "Quad.easeOut", true);
  camera.shake(260, 0.012, true);
  const key = "capture-camera-return";
  const previous = scene.data?.get(key) as Phaser.Time.TimerEvent | undefined;
  previous?.remove(false);
  const back = scene.time.delayedCall(280, () => {
    camera.pan(home.x, home.y, 320, "Sine.easeInOut", true);
    camera.zoomTo(1, 320, "Sine.easeInOut", true);
  });
  scene.data?.set(key, back);
}
