import { Scene } from "phaser";
import { GAME_TOP_MARGIN, GAME_WIDTH, GAME_WINDOW_WIDTH } from "../../constants";
import { clearSavedProgress, System, type RenderArgs } from "../../system";
import type { AiDifficulty } from "../ai";
import { OnlineRoom, type OnlinePlayer, type OnlineRestartInfo, type OnlineShot } from "../online";
import { playSoundEffect, startBackgroundMusic, updateBackgroundMusic } from "../audio";
import { loadMarbleAppearance, loadObstaclesEnabled, loadPlayerBoxBackgroundImage, loadPlayerBoxImage, loadSoundSettings, saveSoundSettings, type MarbleAppearance } from "../settings";
import { marbleAppearanceTextureId, marbleTextureKey } from "../marbleArtwork";
import type { PlayerProfile } from "../profile";
import { GAME_ITEM_DETAILS, type GameItemType } from "../items";
import { recordAccountGame } from "../records";
import { SCORE_RULES } from "../Marble";
import { openGameGuide } from "../gameGuide";
import {
  addButton,
  addPanel,
  addScrim,
  addSlider,
  addText,
  ClayToggle,
  drawIcon,
  drawSavannaBackdrop,
  fitText,
  type ClayButton,
  type ClayPanel,
  type IconKind,
} from "../uiKit";
import { PALETTE, PLAYER_COLORS, PLAYER_COLOR_SHADES, TYPE, hex, shiftColor } from "../theme";
import { PhaserBoardRenderer } from "../render/PhaserBoardRenderer";
import type { AimQuality, BoardRenderer } from "../render/BoardRenderer";

type GameLaunchData = {
  initialMapIndex?: number;
  initialPlayerCount?: number;
  resumeSavedGame?: boolean;
  initialScores?: number[];
  obstacleSeed?: number;
  obstaclesEnabled?: boolean;
  onlineRoom?: OnlineRoom;
  onlinePlayerIds?: string[];
  onlinePlayerProfiles?: PlayerProfile[];
  computerPlayerIds?: number[];
  aiDifficulty?: AiDifficulty;
  marbleAppearances?: MarbleAppearance[];
};

const CX = GAME_WINDOW_WIDTH / 2;
const RAIL_LEFT_X = 102;
const RAIL_RIGHT_X = GAME_WINDOW_WIDTH - 102;
const ITEM_ICONS: Record<GameItemType, IconKind> = {
  "stability-lens": "gear",
  "obstacle-kit": "plus",
  "phase-shot": "play",
  magnet: "magnet",
};
const DEFAULT_AVATARS = ["🦁", "🐱", "🐶", "🐰"];

type Scorecard = {
  container: Phaser.GameObjects.Container;
  panel: ClayPanel;
  name: Phaser.GameObjects.Text;
  score: Phaser.GameObjects.Text;
  chip: Phaser.GameObjects.Graphics;
  chipText: Phaser.GameObjects.Text;
  width: number;
  height: number;
};

export class Game extends Scene {
  private initialMapIndex = 0;
  private initialPlayerCount = 4;
  private resumeSavedGame = false;
  private initialScores: number[] | undefined;
  private obstacleSeed: number | undefined;
  private manuallyEnded = false;
  private devEndQKey?: Phaser.Input.Keyboard.Key;
  private devEndWKey?: Phaser.Input.Keyboard.Key;
  private devEndHoldStartedAt: number | null = null;
  private requestEndGame: (() => void) | null = null;
  private devLionEKey?: Phaser.Input.Keyboard.Key;
  private devLionHoldStartedAt: number | null = null;
  private requestDevLion: (() => void) | null = null;
  private onlineRoom: OnlineRoom | null = null;
  private onlinePlayerIds: string[] = [];
  private onlinePlayerProfiles: PlayerProfile[] = [];
  private playerBoxImages: Array<string | undefined> = [];
  private playerBoxBackgroundImages: Array<string | undefined> = [];
  private onlineLocalShotPending = false;
  private onlineObstaclesEnabled = true;
  private computerPlayerIds: number[] = [];
  private aiDifficulty: AiDifficulty = "normal";
  private marbleAppearances: MarbleAppearance[] = [];
  private aiTurnScheduled: number | null = null;

  constructor() {
    super("Game");
  }

  init(data: GameLaunchData = {}) {
    this.initialMapIndex = data.initialMapIndex ?? 0;
    this.initialPlayerCount = Math.max(2, Math.min(4, Math.floor(data.initialPlayerCount ?? 4)));
    this.resumeSavedGame = data.resumeSavedGame ?? false;
    this.initialScores = data.initialScores;
    this.obstacleSeed = data.obstacleSeed;
    this.onlineRoom = data.onlineRoom ?? null;
    this.onlinePlayerIds = data.onlinePlayerIds ?? [];
    this.onlinePlayerProfiles = data.onlinePlayerProfiles ?? [];
    this.playerBoxImages = this.onlinePlayerProfiles.length > 0
      ? this.onlinePlayerProfiles.map((profile) => profile.boxImage)
      : [loadPlayerBoxImage() ?? undefined];
    this.playerBoxBackgroundImages = this.onlinePlayerProfiles.length > 0
      ? this.onlinePlayerProfiles.map((profile) => profile.boxBackgroundImage)
      : [loadPlayerBoxBackgroundImage() ?? undefined];
    this.onlineLocalShotPending = false;
    this.onlineObstaclesEnabled = data.obstaclesEnabled ?? true;
    this.computerPlayerIds = data.computerPlayerIds ?? [];
    this.aiDifficulty = data.aiDifficulty ?? "normal";
    const defaultAnimals = ["cat", "dog", "rabbit", "fox"] as const;
    this.marbleAppearances = Array.from({ length: this.initialPlayerCount }, (_, index) =>
      data.marbleAppearances?.[index] ?? (index === 0
        ? loadMarbleAppearance()
        : { kind: "animal", animal: defaultAnimals[(index - 1) % defaultAnimals.length] }),
    );
    this.aiTurnScheduled = null;
    this.manuallyEnded = false;
    this.devEndHoldStartedAt = null;
    this.requestEndGame = null;
    this.devLionHoldStartedAt = null;
    this.requestDevLion = null;
  }

  update(time: number) {
    this.updateDevLionShortcut(time);
    if (!this.devEndQKey || !this.devEndWKey || !this.requestEndGame || this.manuallyEnded) {
      return;
    }

    if (this.devEndQKey.isDown && this.devEndWKey.isDown) {
      if (this.devEndHoldStartedAt === null) {
        this.devEndHoldStartedAt = time;
      } else if (time - this.devEndHoldStartedAt >= 3000) {
        this.manuallyEnded = true;
        this.requestEndGame();
      }
    } else {
      this.devEndHoldStartedAt = null;
    }
  }

  /** Admin shortcut: hold W+E for 3 seconds to make player 1 the lion on the top hole. */
  private updateDevLionShortcut(time: number) {
    if (!this.devLionEKey || !this.devEndWKey || !this.requestDevLion) return;
    if (this.devEndWKey.isDown && this.devLionEKey.isDown) {
      if (this.devLionHoldStartedAt === null) {
        this.devLionHoldStartedAt = time;
      } else if (time - this.devLionHoldStartedAt >= 3000) {
        this.devLionHoldStartedAt = Number.POSITIVE_INFINITY; // fire once per hold
        this.requestDevLion();
      }
    } else {
      this.devLionHoldStartedAt = null;
    }
  }

  preload() {
    this.load.setPath("assets");
    this.load.image("kenney-hole", "kenney/hole.png");
    this.load.image("game-background-grass", "kenney/background_grass.png");
    this.load.image("game-background-stone", "kenney/background_stone.png");
    this.load.image("game-background-sandstone", "kenney/background_sandstone.png");
    this.marbleAppearances.forEach((appearance) => {
      if (appearance.kind !== "custom") return;
      const key = `uploaded-marble-${marbleAppearanceTextureId(appearance)}`;
      if (!this.textures.exists(key)) this.load.image(key, appearance.dataUrl);
    });
    this.playerBoxImages.forEach((image, index) => {
      if (!image) return;
      const key = playerBoxImageTextureKey(index, image);
      if (image && !this.textures.exists(key)) this.load.image(key, image);
    });
    this.playerBoxBackgroundImages.forEach((image, index) => {
      if (!image) return;
      const key = playerBoxBackgroundTextureKey(index, image);
      if (image && !this.textures.exists(key)) this.load.image(key, image);
    });
  }

  private playerName(index: number) {
    const profile = this.onlinePlayerProfiles[index];
    if (this.onlineRoom && profile) {
      return profile.name === "플레이어" ? `플레이어 ${index + 1}` : profile.name.slice(0, 10);
    }
    if (this.computerPlayerIds.length === 0) return `플레이어 ${index + 1}`;
    return index === 0 ? "나" : `컴퓨터 ${this.computerPlayerIds.indexOf(index) + 1}`;
  }

  create() {
    this.devEndQKey = this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.Q);
    this.devEndWKey = this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.W);
    this.devLionEKey = this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.E);
    const soundSettings = loadSoundSettings();
    startBackgroundMusic();
    const boardX = (GAME_WINDOW_WIDTH - GAME_WIDTH) / 2;
    const boardY = GAME_TOP_MARGIN;
    drawSavannaBackdrop(this, { sun: false });
    const renderer: BoardRenderer = new PhaserBoardRenderer(this, boardX, boardY, this.marbleAppearances);

    /* ---------------------------------------------------------- scorecards */
    const playerCount = this.initialPlayerCount;
    const cardGap = 14;
    const cardWidth = Math.min(330, (GAME_WINDOW_WIDTH - 40 - (playerCount - 1) * cardGap) / playerCount);
    const cardHeight = 136;
    const cardY = 82;
    const cardsLeft = (GAME_WINDOW_WIDTH - (playerCount * cardWidth + (playerCount - 1) * cardGap)) / 2;
    const scorecards: Scorecard[] = [];
    for (let i = 0; i < playerCount; i += 1) {
      const cx = cardsLeft + i * (cardWidth + cardGap) + cardWidth / 2;
      const container = this.add.container(cx, cardY).setDepth(20);
      const color = PLAYER_COLORS[i % PLAYER_COLORS.length];
      const panel = addPanel(this, 0, 0, cardWidth, cardHeight, { fill: color, shade: PLAYER_COLOR_SHADES[i % PLAYER_COLOR_SHADES.length], radius: 32, depth: 9 });
      container.add(panel);
      const boxBackgroundImage = this.playerBoxBackgroundImages[i];
      if (boxBackgroundImage) {
        const sourceKey = playerBoxBackgroundTextureKey(i, boxBackgroundImage);
        if (this.textures.exists(sourceKey)) {
          const texture = this.createRoundedPlayerBoxBackground(sourceKey, i, cardWidth - 10, cardHeight - 19);
          container.add(this.add.image(0, -4.5, texture).setDisplaySize(cardWidth - 10, cardHeight - 19).setAlpha(0.8));
        }
      }
      const avatarX = -cardWidth / 2 + 54;
      container.add(this.add.circle(avatarX, -4, 38, PALETTE.white).setStrokeStyle(5, PALETTE.ink, 0.92));
      const imageKey = this.playerBoxImages[i] ? playerBoxImageTextureKey(i, this.playerBoxImages[i]!) : "";
      if (this.playerBoxImages[i] && this.textures.exists(imageKey)) {
        container.add(this.add.image(avatarX, -4, this.createCircleAvatar(imageKey, i)).setDisplaySize(70, 70));
      } else {
        container.add(addText(this, avatarX, -4, this.onlinePlayerProfiles[i]?.avatar ?? DEFAULT_AVATARS[i], { size: 44, bold: false }));
      }
      const textLeft = avatarX + 50;
      const textWidth = cardWidth / 2 - textLeft - 10;
      const name = fitText(addText(this, textLeft, -32, this.playerName(i), {
        size: 30, color: PALETTE.white, stroke: PALETTE.ink, strokeWidth: 7, originX: 0,
      }), textWidth);
      const score = fitText(addText(this, textLeft, 18, "0점", {
        size: 48, color: PALETTE.white, stroke: PALETTE.ink, strokeWidth: 9, originX: 0, display: true,
      }), textWidth);
      const chip = this.add.graphics();
      const chipText = addText(this, cardWidth / 2 - 56, cardHeight / 2 - 6, "", { size: 26 });
      container.add([name, score, chip, chipText]);
      scorecards.push({ container, panel, name, score, chip, chipText, width: cardWidth, height: cardHeight });
    }
    const setChip = (card: Scorecard, label: string, fill: number, textColor: number) => {
      card.chip.clear();
      card.chipText.setText(label).setVisible(label !== "");
      if (!label) return;
      card.chipText.setColor(hex(textColor));
      const w = Math.max(92, card.chipText.width + 26);
      const x = card.width / 2 - 56;
      const y = card.height / 2 - 6;
      card.chip.fillStyle(fill, 1).fillRoundedRect(x - w / 2, y - 22, w, 44, 22)
        .lineStyle(4, PALETTE.ink, 0.92).strokeRoundedRect(x - w / 2, y - 22, w, 44, 22);
    };

    /* ------------------------------------------------------- timing meter */
    const meterHalf = 220;
    const timingMeter = this.add.container(CX, boardY + 92).setDepth(40).setVisible(false);
    const timingBack = addPanel(this, 0, 0, 580, 150, { fill: PALETTE.paper, radius: 40, depth: 8 });
    const timingTrack = this.add.graphics();
    timingTrack.fillStyle(PALETTE.red, 1).fillRoundedRect(-meterHalf, 14, meterHalf * 2, 30, 15);
    timingTrack.fillStyle(PALETTE.sun, 1).fillRect(-meterHalf * 0.62, 14, meterHalf * 1.24, 30);
    timingTrack.fillStyle(0x4ee08f, 1).fillRect(-meterHalf * 0.32, 14, meterHalf * 0.64, 30);
    timingTrack.lineStyle(4, PALETTE.ink, 0.9).strokeRoundedRect(-meterHalf, 14, meterHalf * 2, 30, 15);
    const timingNeedle = this.add.triangle(0, 4, 0, 0, 30, 0, 15, 26, PALETTE.white).setStrokeStyle(4, PALETTE.ink, 0.95);
    const timingCaption = addText(this, 0, -34, "타이밍", { size: TYPE.label });
    timingMeter.add([timingBack, timingTrack, timingNeedle, timingCaption]);

    /* --------------------------------------------------------- left rail */
    addText(this, RAIL_LEFT_X, 290, "아이템", { size: TYPE.label, stroke: PALETTE.cream, strokeWidth: 8 }).setDepth(20);
    const itemRows = new Map<GameItemType, { panel: ClayPanel; icon: Phaser.GameObjects.Graphics; name: Phaser.GameObjects.Text; container: Phaser.GameObjects.Container }>();
    (Object.keys(GAME_ITEM_DETAILS) as GameItemType[]).forEach((type, index) => {
      const detail = GAME_ITEM_DETAILS[type];
      const y = 430 + index * 230;
      const container = this.add.container(RAIL_LEFT_X, y).setDepth(20);
      const panel = addPanel(this, 0, 0, 160, 160, { fill: detail.color, shade: shiftColor(detail.color, -0.35), radius: 40, depth: 10 });
      const icon = this.add.graphics();
      const name = fitText(addText(this, 0, 104, detail.name, { size: 28, stroke: PALETTE.cream, strokeWidth: 7 }), 196);
      container.add([panel, icon, name]);
      container.setSize(160, 170).setInteractive({ useHandCursor: type !== "stability-lens" });
      container.on("pointerup", () => {
        if (type === "stability-lens" || !canUseCurrentTurn() || uiBlocked()) return;
        if (!system.getCurrentItems().includes(type)) return;
        playSoundEffect("ui");
        if (type === "obstacle-kit") {
          placementMode = !placementMode;
          armedItem = null;
          renderer.showPlacement(null, false);
        } else {
          armedItem = armedItem === type ? null : type;
          placementMode = false;
          renderer.showPlacement(null, false);
        }
        refreshItemHud();
      });
      itemRows.set(type, { panel, icon, name, container });
    });

    /* -------------------------------------------------------- right rail */
    let guideLayer: Phaser.GameObjects.Container | null = null;
    addButton(this, RAIL_RIGHT_X, 300, 160, 160, "메뉴", () => openMenu(), {
      tone: "neutral", layout: "stack", icon: "gear", iconSize: 60, size: 30, radius: 40, sound: () => playSoundEffect("ui"),
    }).setDepth(20);
    addButton(this, RAIL_RIGHT_X, 500, 160, 160, "방법", () => { guideLayer = openGameGuide(this); }, {
      tone: "neutral", layout: "stack", icon: "book", iconSize: 60, size: 30, radius: 40, sound: () => playSoundEffect("ui"),
    }).setDepth(20);
    addPanel(this, RAIL_RIGHT_X, 760, 170, 230, { fill: PALETTE.paper, radius: 36 }).setDepth(20);
    const infoMapLabel = addText(this, RAIL_RIGHT_X, 690, this.onlineRoom ? "온라인" : this.computerPlayerIds.length > 0 ? "컴퓨터 대전" : "함께 플레이", {
      size: 24, bold: false, color: PALETTE.inkSoft,
    }).setDepth(21);
    fitText(infoMapLabel, 150);
    const infoMapName = addText(this, RAIL_RIGHT_X, 746, "", { size: TYPE.title }).setDepth(21);
    const infoObstacles = addText(this, RAIL_RIGHT_X, 806, "", { size: 26, bold: false, color: PALETTE.inkSoft }).setDepth(21);

    /* -------------------------------------------------------- status bar */
    const statusY = 1748;
    addPanel(this, CX, statusY, 1010, 128, { fill: PALETTE.paper, radius: 56, depth: 9 }).setDepth(20);
    const statusDot = this.add.circle(108, statusY - 5, 40, PLAYER_COLORS[0]).setStrokeStyle(5, PALETTE.ink, 0.92).setDepth(21);
    const statusDotText = addText(this, 108, statusY - 5, "1", { size: TYPE.label, color: PALETTE.white }).setDepth(22);
    const statusTitle = addText(this, 170, statusY - 26, "", { size: 44, originX: 0 }).setDepth(21);
    const statusHint = addText(this, 170, statusY + 22, "", { size: 30, bold: false, color: PALETTE.inkSoft, originX: 0 }).setDepth(21);

    /* ---------------------------------------------------- game over modal */
    const gameOverOverlay = this.add.container(0, 0).setDepth(200).setVisible(false);
    gameOverOverlay.add(addScrim(this, 0.6));
    let gameOverPanel = addPanel(this, CX, 905, 920, 1420, { fill: PALETTE.paper, radius: 60 });
    gameOverOverlay.add(gameOverPanel);
    const gameOverTitle = addText(this, CX, 330, "경기 종료!", { size: TYPE.h1 * 1.2, display: true, color: PALETTE.sun, stroke: PALETTE.ink, strokeWidth: 16, shadow: true });
    gameOverOverlay.add(gameOverTitle);
    const gameOverSummary = addText(this, CX, 430, "", { size: TYPE.body, bold: false, color: PALETTE.inkSoft });
    gameOverOverlay.add(gameOverSummary);
    const gameOverRows = this.add.container(0, 0);
    gameOverOverlay.add(gameOverRows);
    const hostOnly = Boolean(this.onlineRoom && !this.onlineRoom.isHost);
    const gameOverNote = addText(this, CX, 1090, hostOnly ? "다음 판은 방장이 정해요" : "", { size: TYPE.small, bold: false, color: PALETTE.inkSoft });
    gameOverOverlay.add(gameOverNote);

    const disconnectOverlay = this.add.container(0, 0).setDepth(300).setVisible(false);
    const disconnectMessage = addText(this, CX, 900, "", { size: TYPE.body, wrap: 760, lineSpacing: 16 });
    disconnectOverlay.add([addScrim(this, 0.6), addPanel(this, CX, 900, 880, 440, { fill: PALETTE.paper, radius: 56 }), disconnectMessage]);

    /* ----------------------------------------------------------- menu */
    const menuLayer = this.add.container(0, 0).setDepth(400).setVisible(false);
    menuLayer.add(addScrim(this, 0.6));
    menuLayer.add(addPanel(this, CX, 900, 900, 1300, { fill: PALETTE.paper, radius: 60 }));
    menuLayer.add(addText(this, CX, 340, "메뉴", { size: TYPE.h1, display: true, color: PALETTE.sun, stroke: PALETTE.ink, strokeWidth: 14 }));
    const addMenuSound = (y: number, label: string, enabledKey: "bgmEnabled" | "sfxEnabled", volumeKey: "bgmVolume" | "sfxVolume") => {
      menuLayer.add(addText(this, CX - 360, y, label, { size: TYPE.title, originX: 0 }));
      const percent = addText(this, CX + 380, y + 110, `${soundSettings[volumeKey]}%`, { size: TYPE.label, originX: 1 });
      const slider = addSlider(this, CX - 60, y + 110, 560, soundSettings[volumeKey], (value) => {
        soundSettings[volumeKey] = value;
        saveSoundSettings(soundSettings);
        percent.setText(`${value}%`);
        if (volumeKey === "bgmVolume") updateBackgroundMusic();
      }, { enabled: () => soundSettings[enabledKey] });
      const toggle = new ClayToggle(this, CX + 300, y, soundSettings[enabledKey], (value) => {
        soundSettings[enabledKey] = value;
        saveSoundSettings(soundSettings);
        slider.redraw();
        if (enabledKey === "bgmEnabled") updateBackgroundMusic();
        playSoundEffect("ui");
      });
      menuLayer.add([percent, slider.container, toggle]);
    };
    addMenuSound(480, "배경음악", "bgmEnabled", "bgmVolume");
    addMenuSound(740, "효과음", "sfxEnabled", "sfxVolume");
    const leaveToLobby = () => {
      system.stop();
      if (this.onlineRoom) {
        const room = this.onlineRoom;
        if (room.isHost) void room.close(); else void room.leave();
        this.onlineRoom = null;
      }
      this.scene.start("Lobby");
    };
    menuLayer.add(addButton(this, CX, 1080, 760, 130, "게임 방법", () => { guideLayer = openGameGuide(this); }, {
      tone: "gold", icon: "book", iconSize: 52, size: TYPE.title, sound: () => playSoundEffect("ui"),
    }));
    menuLayer.add(addButton(this, CX, 1240, 760, 130, "로비로 나가기", leaveToLobby, {
      tone: "danger", icon: "home", iconSize: 52, size: TYPE.title, sound: () => playSoundEffect("ui"),
    }));
    menuLayer.add(addButton(this, CX, 1420, 760, 160, "계속하기", () => menuLayer.setVisible(false), {
      tone: "primary", icon: "play", iconSize: 60, size: TYPE.h2, sound: () => playSoundEffect("ui"),
    }));
    const openMenu = () => menuLayer.setVisible(true);
    const uiBlocked = () => menuLayer.visible || Boolean(guideLayer?.active);

    let previousState: "wait_move" | "moving" | "game_over" = "wait_move";
    let gameRecordSaved = false;
    let runComputerTurn: ((turn: number) => void) | null = null;
    let resolvePlayerForfeit: () => void = () => {};
    let onlineDeparturePending = false;
    let armedItem: GameItemType | null = null;
    let placementMode = false;
    let refreshItemHud: () => void = () => {};
    let lastState: RenderArgs | null = null;

    const buildGameOverRows = (args: RenderArgs) => {
      gameOverRows.removeAll(true);
      layoutGameOver(args.marbles.length);
      const ranking = args.marbles
        .map((marble, index) => ({ marble, index }))
        .sort((a, b) => Number(b.marble.alive) - Number(a.marble.alive) || b.marble.score - a.marble.score);
      ranking.forEach(({ marble, index }, rank) => {
        const y = 560 + rank * 140;
        const winner = rank === 0;
        const row = addPanel(this, CX, y, 780, 124, {
          fill: winner ? PALETTE.sand : PALETTE.cream, shade: winner ? PALETTE.sunShade : PALETTE.creamShade, radius: 40, outlineWidth: winner ? 7 : 5,
        });
        const rankText = addText(this, CX - 330, y - 5, `${rank + 1}`, { size: TYPE.h2, color: winner ? PALETTE.orange : PALETTE.inkSoft });
        const ring = this.add.image(CX - 240, y - 5, `marble-ring-${index % PLAYER_COLORS.length}`).setDisplaySize(92, 92);
        const art = this.add.image(CX - 240, y - 5, marbleTextureKey(marble.id, this.marbleAppearances[marble.id], marble.lion))
          .setDisplaySize(72, 72).setAlpha(marble.alive ? 1 : 0.5);
        const name = fitText(addText(this, CX - 170, y - 5, this.playerName(index), { size: TYPE.title, originX: 0 }), 330);
        const score = addText(this, CX + 360, y - 5, `${marble.score}점`, { size: TYPE.h2, originX: 1, display: true });
        gameOverRows.add([row, rankText, ring, art, name, score]);
        if (winner && !this.manuallyEnded) {
          const crown = this.add.graphics();
          crown.fillStyle(PALETTE.sun, 1).fillPoints([
            { x: CX - 272, y: y - 50 }, { x: CX - 262, y: y - 82 }, { x: CX - 248, y: y - 62 },
            { x: CX - 240, y: y - 90 }, { x: CX - 232, y: y - 62 }, { x: CX - 218, y: y - 82 }, { x: CX - 208, y: y - 50 },
          ], true).lineStyle(4, PALETTE.ink, 0.92).strokePoints([
            { x: CX - 272, y: y - 50 }, { x: CX - 262, y: y - 82 }, { x: CX - 248, y: y - 62 },
            { x: CX - 240, y: y - 90 }, { x: CX - 232, y: y - 62 }, { x: CX - 218, y: y - 82 }, { x: CX - 208, y: y - 50 },
          ], true);
          gameOverRows.add(crown);
        }
      });
    };

    const updateStatus = () => {
      if (!lastState) return;
      const args = lastState;
      const turn = args.turn;
      const color = PLAYER_COLORS[turn % PLAYER_COLORS.length];
      statusDot.setFillStyle(color);
      statusDotText.setText(`${turn + 1}`);
      const isComputerTurn = this.computerPlayerIds.includes(turn);
      const isRemoteTurn = Boolean(this.onlineRoom && this.onlinePlayerIds[turn] !== this.onlineRoom.playerId);
      let title = `${this.playerName(turn)} 차례`;
      let hint = "구슬을 뒤로 당겼다 놓아 발사!";
      if (args.state === "game_over") {
        title = "경기 종료";
        hint = "결과를 확인하세요";
      } else if (args.state === "moving") {
        hint = "구슬이 굴러가는 중…";
      } else if (isComputerTurn) {
        hint = "컴퓨터가 샷을 고르는 중…";
      } else if (isRemoteTurn) {
        hint = "상대가 쏘기를 기다리는 중…";
      } else if (placementMode) {
        title = "장애물 설치";
        hint = "판 위 초록색 자리를 눌러 설치 (ESC 취소)";
      } else if (armedItem === "phase-shot") {
        title = "관통 샷 준비!";
        hint = "이번 샷은 장애물을 통과해요";
      } else if (armedItem === "magnet") {
        title = "자석 샷 준비!";
        hint = args.marbles[turn]?.lion ? "가까운 상대 쪽으로 살짝 끌려가요" : "홀 근처에서 구슬을 살짝 끌어당겨요";
      } else if (args.marbles[turn]?.lion) {
        hint = "사자 구슬! 상대를 맞히면 30점";
      }
      fitText(statusTitle.setText(title), 830);
      fitText(statusHint.setText(hint), 830);
    };

    const system = new System(
      this.initialPlayerCount,
      (args) => {
        if (args.state !== "moving") {
          renderer.setPhaseThrough(null);
          renderer.setMagnetTarget(null);
        }
        lastState = args;
        renderer.render(args);

        if (this.onlineRoom && this.onlineLocalShotPending && previousState === "moving" && args.state !== "moving") {
          this.onlineLocalShotPending = false;
          void this.onlineRoom.sendSnapshot(system.getOnlineSnapshot());
        }
        if (args.state === "game_over" && !gameRecordSaved) {
          gameRecordSaved = true;
          if (!this.manuallyEnded) {
            const playerIndex = this.onlineRoom ? this.onlinePlayerIds.indexOf(this.onlineRoom.playerId) : 0;
            const playerMarble = args.marbles[playerIndex];
            const remaining = args.marbles.filter((marble) => marble.alive).length;
            if (playerMarble) {
              void recordAccountGame(playerMarble.score, remaining === 1 && playerMarble.alive);
            }
          }
        }
        if (args.state === "game_over" && previousState !== "game_over") buildGameOverRows(args);
        previousState = args.state;

        const isComputerTurn = this.computerPlayerIds.includes(args.turn);
        if (this.computerPlayerIds.length > 0 && isComputerTurn && args.state === "wait_move") {
          if (this.aiTurnScheduled !== args.turn) {
            this.aiTurnScheduled = args.turn;
            this.time.delayedCall(650, () => runComputerTurn?.(args.turn));
          }
        } else {
          this.aiTurnScheduled = null;
        }

        fitText(infoMapName.setText(args.map.name), 150);
        fitText(infoObstacles.setText(args.obstaclesEnabled ? "방해물 ON" : "방해물 OFF"), 150);

        args.marbles.forEach((marble, i) => {
          const card = scorecards[i];
          if (!card) return;
          const active = i === args.turn && args.state !== "game_over";
          card.container.setScale(active ? 1.06 : 1).setAlpha(marble.alive ? (active ? 1 : 0.88) : 0.45);
          card.container.setDepth(active ? 22 : 20);
          card.panel.setOutline(active ? PALETTE.sun : PALETTE.ink, active ? 9 : 5);
          const scoreLabel = `${marble.score}점`;
          if (card.score.text !== scoreLabel) {
            const previous = Number.parseInt(card.score.text, 10) || 0;
            fitText(card.score.setText(scoreLabel), card.width / 2 - (-card.width / 2 + 104) - 10);
            if (marble.score > previous) {
              // Score bump: the number jumps up and settles.
              const fitted = card.score.scale;
              this.tweens.killTweensOf(card.score);
              card.score.setScale(fitted * 1.35);
              this.tweens.add({ targets: card.score, scale: fitted, duration: 420, ease: "Back.easeOut" });
            }
          }
          if (!marble.alive) setChip(card, "탈락", 0x9b8b78, PALETTE.white);
          else if (active) setChip(card, isComputerTurn ? "AI" : "차례", PALETTE.sun, PALETTE.ink);
          else if (marble.lion) setChip(card, "사자", PALETTE.orange, PALETTE.white);
          else setChip(card, "", 0, 0);
        });
        gameOverSummary.setText(this.manuallyEnded ? "경기를 중간에 끝냈어요" : "마지막까지 남은 구슬이 승리!");
        gameOverOverlay.setVisible(args.state === "game_over");
        if (args.state === "game_over") menuLayer.setVisible(false);
        refreshItemHud();
        updateStatus();
        resolvePlayerForfeit();
      },
      {
        initialMapIndex: this.initialMapIndex,
        resumeSavedGame: this.resumeSavedGame,
        initialScores: this.initialScores,
        obstaclesEnabled: this.onlineRoom ? this.onlineObstaclesEnabled : loadObstaclesEnabled(),
        persistProgress: !this.onlineRoom && this.computerPlayerIds.length === 0,
        onSoundEffect: playSoundEffect,
        obstacleSeed: this.obstacleSeed,
        onObstacleRotation: (obstacles) => renderer.updateObstacleRotations(obstacles),
        onCapture: ({ x, y, victimId }) => renderer.playCapture({ x, y }, victimId, SCORE_RULES.lionCapture),
        onImpact: (impact) => renderer.playImpact(impact),
      },
    );
    if (import.meta.env.DEV) (this as unknown as { debugSystem: System }).debugSystem = system;
    const advanceObstacleRotation = (_time: number, delta: number) => {
      system.advanceRotatingObstacles(delta);
    };
    this.events.on("update", advanceObstacleRotation);
    this.events.once("shutdown", () => this.events.off("update", advanceObstacleRotation));
    if (this.onlineRoom) {
      const room = this.onlineRoom;
      let departureTimer: Phaser.Time.TimerEvent | null = null;
      let pendingForfeitIndex: number | null = null;
      let handlePlayerRosterChange: (players: OnlinePlayer[]) => void = () => {};
      const clearDisconnectWait = () => {
        departureTimer?.remove(false);
        departureTimer = null;
        pendingForfeitIndex = null;
        onlineDeparturePending = false;
        disconnectOverlay.setVisible(false);
        system.render();
      };
      const isGameCoordinator = () => {
        const connectedIds = new Set(room.players.map((player) => player.playerId));
        return this.onlinePlayerIds.find((playerId) => connectedIds.has(playerId)) === room.playerId;
      };
      resolvePlayerForfeit = () => {
        if (pendingForfeitIndex === null || !isGameCoordinator()) return;
        const snapshot = system.getOnlineSnapshot();
        if (snapshot.state !== "wait_move") return;
        const playerIndex = pendingForfeitIndex;
        pendingForfeitIndex = null;
        if (system.forfeitPlayer(playerIndex)) {
          disconnectMessage.setText("참가자가 돌아오지 않아 탈락 처리했습니다.\n남은 플레이어끼리 계속합니다.");
          disconnectOverlay.setVisible(true);
          void room.sendSnapshot(system.getOnlineSnapshot()).then(() => {
            this.time.delayedCall(1100, () => {
              if (this.onlineRoom !== room) return;
              onlineDeparturePending = false;
              disconnectOverlay.setVisible(false);
              system.render();
              handlePlayerRosterChange(room.players);
            });
          });
        }
      };
      room.onShot((shot: OnlineShot) => {
        if (this.onlinePlayerIds[system.getOnlineSnapshot().turn] !== shot.playerId) return;
        if (shot.playerId === room.playerId) return;
        system.setObstacleRotations(shot.obstacleRotations);
        renderer.setPhaseThrough(shot.usedItem === "phase-shot" ? system.getOnlineSnapshot().turn : null);
        renderer.setMagnetTarget(shot.usedItem === "magnet" ? system.getMagnetTarget() : null);
        system.launchMarble(shot.directionX, shot.directionY, shot.spreadRadians, shot.randomUnit, shot.usedItem);
      });
      room.onSnapshot((snapshot) => {
        system.applyOnlineSnapshot(snapshot);
        const absentPlayerAlreadyForfeited = this.onlinePlayerIds.some((playerId, index) =>
          !room.players.some((player) => player.playerId === playerId) && snapshot.marbles[index]?.alive === false,
        );
        if (onlineDeparturePending && absentPlayerAlreadyForfeited) {
          pendingForfeitIndex = null;
          departureTimer?.remove(false);
          departureTimer = null;
          disconnectMessage.setText("참가자가 돌아오지 않아 탈락 처리했습니다.\n남은 플레이어끼리 계속합니다.");
          this.time.delayedCall(1100, () => {
            if (this.onlineRoom !== room) return;
            onlineDeparturePending = false;
            disconnectOverlay.setVisible(false);
            system.render();
            handlePlayerRosterChange(room.players);
          });
        }
      });
      room.onClosed(() => {
        disconnectMessage.setText("방장이 방을 종료했습니다.\n경기를 마치고 로비로 이동합니다.");
        disconnectOverlay.setVisible(true);
        onlineDeparturePending = true;
        this.time.delayedCall(1200, () => {
          if (this.onlineRoom !== room) return;
          system.stop();
          void room.leave();
          this.onlineRoom = null;
          this.scene.start("Lobby");
        });
      });
      handlePlayerRosterChange = (players) => {
        const missingPlayerIndex = this.onlinePlayerIds.findIndex(
          (playerId, index) => !players.some((player) => player.playerId === playerId) && system.getOnlineSnapshot().marbles[index]?.alive,
        );
        if (missingPlayerIndex < 0) {
          if (departureTimer || pendingForfeitIndex !== null) clearDisconnectWait();
          return;
        }
        if (departureTimer || pendingForfeitIndex !== null) return;
        const missingPlayerNumber = missingPlayerIndex + 1;
        onlineDeparturePending = true;
        disconnectMessage.setText(`플레이어 ${missingPlayerNumber}의 연결이 끊겼습니다.\n20초 동안 재접속을 기다립니다…`);
        disconnectOverlay.setVisible(true);
        departureTimer = this.time.delayedCall(20000, () => {
          departureTimer = null;
          if (room.players.some((player) => player.playerId === this.onlinePlayerIds[missingPlayerIndex])) {
            clearDisconnectWait();
            return;
          }
          pendingForfeitIndex = missingPlayerIndex;
          disconnectMessage.setText(`플레이어 ${missingPlayerNumber}가 복귀하지 않았습니다.\n남은 플레이어끼리 계속합니다.`);
          resolvePlayerForfeit();
        });
      };
      room.onPlayersChanged(handlePlayerRosterChange);
    }
    this.requestEndGame = () => {
      if (this.onlineRoom && !this.onlineRoom.isHost) return;
      system.endGame();
      if (this.onlineRoom) void this.onlineRoom.sendSnapshot(system.getOnlineSnapshot());
    };
    this.requestDevLion = () => {
      if (this.onlineRoom && !this.onlineRoom.isHost) return;
      if (!system.debugMakeLion(0)) return;
      playSoundEffect("capture");
      if (this.onlineRoom) void this.onlineRoom.sendSnapshot(system.getOnlineSnapshot());
    };
    const restartOnlineGame = (initialMapIndex: number, initialScores?: number[], obstacleSeed?: number) => {
      system.stop();
      this.scene.restart({
        initialMapIndex,
        initialPlayerCount: this.initialPlayerCount,
        initialScores,
        obstacleSeed,
        obstaclesEnabled: this.onlineRoom ? this.onlineObstaclesEnabled : undefined,
        onlineRoom: this.onlineRoom ?? undefined,
        onlinePlayerIds: this.onlinePlayerIds,
        onlinePlayerProfiles: this.onlinePlayerProfiles,
        computerPlayerIds: this.computerPlayerIds,
        aiDifficulty: this.aiDifficulty,
        marbleAppearances: this.marbleAppearances,
      });
    };
    this.onlineRoom?.onGameRestarted((info: OnlineRestartInfo) => {
      restartOnlineGame(info.initialMapIndex, info.initialScores, info.obstacleSeed);
    });
    const restartWithScoreChoice = (keepScores: boolean) => {
      if (this.onlineRoom && !this.onlineRoom.isHost) return;
      const scores = keepScores ? system.getScores() : undefined;
      if (this.onlineRoom) {
        const info = { initialMapIndex: this.initialMapIndex, initialScores: scores, obstacleSeed: randomObstacleSeed() };
        void this.onlineRoom.restartGame(info).then((sent) => {
          if (sent) restartOnlineGame(info.initialMapIndex, info.initialScores, info.obstacleSeed);
        });
      } else {
        system.stop();
        if (this.computerPlayerIds.length === 0) clearSavedProgress();
        this.scene.restart({
          initialMapIndex: this.initialMapIndex,
          initialPlayerCount: this.initialPlayerCount,
          initialScores: scores,
          computerPlayerIds: this.computerPlayerIds,
          aiDifficulty: this.aiDifficulty,
          marbleAppearances: this.marbleAppearances,
        });
      }
    };
    const gameOverButtons: ClayButton[] = [
      addButton(this, CX, 1210, 780, 160, "점수 이어서 다음 판", () => restartWithScoreChoice(true), {
        tone: "primary", size: TYPE.h2, icon: "play", iconSize: 60, disabled: hostOnly, sound: () => playSoundEffect("ui"),
      }),
      addButton(this, CX, 1365, 780, 120, "새 게임 · 점수 초기화", () => restartWithScoreChoice(false), {
        tone: "neutral", size: TYPE.label, disabled: hostOnly, sound: () => playSoundEffect("ui"),
      }),
      addButton(this, CX, 1500, 780, 120, "로비로 나가기", leaveToLobby, {
        tone: "neutral", size: TYPE.label, icon: "home", iconSize: 44, sound: () => playSoundEffect("ui"),
      }),
    ];
    gameOverOverlay.add(gameOverButtons);

    // Fit the modal to the number of ranking rows so 2-player results don't leave a hole.
    const layoutGameOver = (rowCount: number) => {
      const rowsEnd = 560 + (rowCount - 1) * 140 + 62;
      const firstButtonY = rowsEnd + (hostOnly ? 150 : 110);
      const buttonYs = [firstButtonY, firstButtonY + 155, firstButtonY + 290];
      const top = 195;
      const bottom = buttonYs[2] + 60 + 60;
      const dy = Math.round((1420 - (bottom - top)) / 2);
      gameOverPanel.destroy();
      gameOverPanel = addPanel(this, CX, (top + bottom) / 2 + dy, 920, bottom - top, { fill: PALETTE.paper, radius: 60 });
      gameOverOverlay.addAt(gameOverPanel, 1);
      gameOverTitle.setY(330 + dy);
      gameOverSummary.setY(430 + dy);
      gameOverRows.setY(dy);
      gameOverNote.setY(rowsEnd + 50 + dy);
      gameOverButtons.forEach((button, index) => button.setY(buttonYs[index] + dy));
    };

    const canUseCurrentTurn = () => {
      const snapshot = system.getOnlineSnapshot();
      return snapshot.state === "wait_move" && !onlineDeparturePending &&
        !this.computerPlayerIds.includes(snapshot.turn) &&
        (!this.onlineRoom || this.onlinePlayerIds[snapshot.turn] === this.onlineRoom.playerId);
    };
    const cancelItemPlacement = () => {
      if (!placementMode) return;
      placementMode = false;
      renderer.showPlacement(null, false);
      refreshItemHud();
    };
    this.input.keyboard?.on("keydown-ESC", cancelItemPlacement);
    this.events.once("shutdown", () => this.input.keyboard?.off("keydown-ESC", cancelItemPlacement));
    refreshItemHud = () => {
      const items = system.getCurrentItems();
      const activeTurn = canUseCurrentTurn();
      const hasLens = system.hasCurrentStabilityLens();
      (Object.keys(GAME_ITEM_DETAILS) as GameItemType[]).forEach((type) => {
        const row = itemRows.get(type)!;
        const detail = GAME_ITEM_DETAILS[type];
        const owned = type === "stability-lens" ? hasLens : items.includes(type);
        const selected = type === "obstacle-kit" ? placementMode : armedItem === type;
        const fill = owned ? detail.color : 0xe6d6b8;
        row.panel.setFill(fill, owned ? shiftColor(detail.color, -0.35) : 0xc9b48f);
        row.panel.setOutline(selected ? PALETTE.sun : owned ? PALETTE.ink : 0xb69c76, selected ? 10 : 5);
        row.icon.clear();
        drawIcon(row.icon, ITEM_ICONS[type], 0, -6, 70, owned ? PALETTE.white : 0xb69c76);
        row.container.setAlpha(owned && (activeTurn || type === "stability-lens") ? 1 : owned ? 0.8 : 0.6);
        row.container.setScale(selected ? 1.08 : 1);
        row.name.setText(type === "stability-lens" && owned ? "렌즈 적용 중" : detail.name);
        fitText(row.name, 196);
      });
      updateStatus();
    };

    let dragOrigin: { x: number; y: number } | null = null;
    let lastPointer: { x: number; y: number } | null = null;
    let computerAnimating = false;
    let dragStartedAt = 0;
    const maxSpreadRadians = (43 * Math.PI) / 180;
    const accurateTimingThreshold = 0.32;
    const moderateTimingThreshold = 0.62;
    const timingCycleMs = 1800;

    const getTiming = (now: number, forcedSpread?: number) => {
      const phase = ((now - dragStartedAt) / timingCycleMs) * Math.PI * 2 - Math.PI / 2;
      const position = Math.sin(phase);
      const error = forcedSpread === undefined
        ? Math.abs(position)
        : Math.max(0, Math.min(1, (forcedSpread - (2 * Math.PI) / 180) / maxSpreadRadians));
      timingNeedle.setX((forcedSpread === undefined ? position : error) * meterHalf);
      const quality: AimQuality = error < accurateTimingThreshold ? "good" : error < moderateTimingThreshold ? "ok" : "bad";
      timingCaption
        .setText(quality === "good" ? "좋은 타이밍!" : quality === "ok" ? "조금 빗나감" : "방향이 크게 흔들려요")
        .setColor(hex(quality === "good" ? 0x1f8a50 : quality === "ok" ? PALETTE.sunShade : PALETTE.redShade));
      return {
        error,
        quality,
        spread: forcedSpread ?? (2 * Math.PI) / 180 + error * maxSpreadRadians,
      };
    };

    const showDrag = (pointer: { x: number; y: number }, forcedSpread?: number) => {
      if (!dragOrigin) return;
      const { quality, spread: timingSpread } = getTiming(performance.now(), forcedSpread);
      const spread = system.hasCurrentStabilityLens() ? timingSpread * 0.5 : timingSpread;
      renderer.showAim({ origin: dragOrigin, pointer: renderer.screenToBoard(pointer.x, pointer.y), spread, quality });
    };
    const hideDrag = () => {
      renderer.hideAim();
      timingMeter.setVisible(false);
    };

    const updateTimingPreview = () => {
      if (dragOrigin && lastPointer) showDrag(lastPointer);
    };
    this.events.on("update", updateTimingPreview);
    this.events.once("shutdown", () => this.events.off("update", updateTimingPreview));

    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      if (onlineDeparturePending || computerAnimating || uiBlocked()) return;
      if (this.computerPlayerIds.includes(system.getOnlineSnapshot().turn)) return;
      if (this.onlineRoom && this.onlinePlayerIds[system.getOnlineSnapshot().turn] !== this.onlineRoom.playerId) return;
      const point = renderer.screenToBoard(pointer.x, pointer.y);
      if (placementMode) {
        if (renderer.isInsideBoard(point) && system.placeObstacle(point.x, point.y)) {
          placementMode = false;
          renderer.showPlacement(null, false);
          refreshItemHud();
          if (this.onlineRoom) void this.onlineRoom.sendSnapshot(system.getOnlineSnapshot());
        }
        return;
      }
      dragOrigin = system.getDraggableMarblePosition(point.x, point.y);
      if (!dragOrigin) return;
      dragStartedAt = performance.now();
      lastPointer = pointer;
      timingMeter.setVisible(true);
      showDrag(pointer);
    });

    this.input.on("pointermove", (pointer: Phaser.Input.Pointer) => {
      if (onlineDeparturePending || computerAnimating) return;
      if (placementMode) {
        const point = renderer.screenToBoard(pointer.x, pointer.y);
        renderer.showPlacement(renderer.isInsideBoard(point) ? point : null, system.canPlaceObstacle(point.x, point.y));
        return;
      }
      if (pointer.isDown && dragOrigin) {
        lastPointer = pointer;
        showDrag(pointer);
      }
    });

    const finishDrag = (pointer: Phaser.Input.Pointer) => {
      if (onlineDeparturePending || computerAnimating || !dragOrigin) return;
      const point = renderer.screenToBoard(pointer.x, pointer.y);
      const launchX = dragOrigin.x - point.x;
      const launchY = dragOrigin.y - point.y;
      const { spread } = getTiming(performance.now());
      dragOrigin = null;
      lastPointer = null;
      hideDrag();
      const usedItem = armedItem;
      if (this.onlineRoom) {
        const randomUnit = Math.random();
        const shot: OnlineShot = {
          playerId: this.onlineRoom.playerId,
          directionX: launchX,
          directionY: launchY,
          spreadRadians: spread,
          randomUnit,
          usedItem: usedItem ?? undefined,
          obstacleRotations: system.getOnlineSnapshot().mapObstacles
            ?.filter((obstacle) => obstacle.kind === "rotating")
            .map(({ id, rotation }) => ({ id, rotation: rotation ?? 0 })),
        };
        this.onlineLocalShotPending = true;
        void this.onlineRoom.sendShot(shot).then((sent) => {
          if (sent) {
            renderer.setPhaseThrough(usedItem === "phase-shot" ? system.getOnlineSnapshot().turn : null);
            renderer.setMagnetTarget(usedItem === "magnet" ? system.getMagnetTarget() : null);
            if (system.launchMarble(launchX, launchY, spread, randomUnit, usedItem ?? undefined)) armedItem = null;
            else { renderer.setMagnetTarget(null); renderer.setPhaseThrough(null); }
            refreshItemHud();
          } else this.onlineLocalShotPending = false;
        });
      } else {
        renderer.setPhaseThrough(usedItem === "phase-shot" ? system.getOnlineSnapshot().turn : null);
        renderer.setMagnetTarget(usedItem === "magnet" ? system.getMagnetTarget() : null);
        if (system.launchMarble(launchX, launchY, spread, Math.random(), usedItem ?? undefined)) armedItem = null;
        else { renderer.setMagnetTarget(null); renderer.setPhaseThrough(null); }
        refreshItemHud();
      }
    };

    this.input.on("pointerup", finishDrag);
    this.input.on("pointerupoutside", finishDrag);

    runComputerTurn = (turn: number) => {
      if (this.computerPlayerIds.length === 0 || this.aiTurnScheduled !== turn) return;
      const snapshot = system.getOnlineSnapshot();
      if (snapshot.state !== "wait_move" || snapshot.turn !== turn) return;
      const marble = snapshot.marbles[turn];
      const origin = system.getDraggableMarblePosition(marble.x, marble.y);
      const usePhaseShot = system.shouldAiUsePhaseShot();
      const shot = system.chooseAiShot(this.aiDifficulty, usePhaseShot);
      if (!origin || !shot) return;
      const usedItem: GameItemType | undefined = usePhaseShot ? "phase-shot" : system.shouldAiUseMagnet() ? "magnet" : undefined;

      computerAnimating = true;
      dragOrigin = origin;
      dragStartedAt = performance.now();
      timingMeter.setVisible(true);
      const dragProxy = {
        x: boardX + origin.x,
        y: boardY + origin.y,
      };
      lastPointer = dragProxy;
      this.tweens.add({
        targets: dragProxy,
        x: boardX + origin.x - shot.directionX,
        y: boardY + origin.y - shot.directionY,
        duration: 620,
        ease: "Sine.easeInOut",
        onUpdate: () => showDrag(dragProxy, shot.spreadRadians),
        onComplete: () => {
          computerAnimating = false;
          dragOrigin = null;
          lastPointer = null;
          hideDrag();
          renderer.setPhaseThrough(usedItem === "phase-shot" ? turn : null);
          renderer.setMagnetTarget(usedItem === "magnet" ? system.getMagnetTarget() : null);
          system.launchMarble(shot.directionX, shot.directionY, shot.spreadRadians, shot.randomUnit, usedItem);
        },
      });
    };

    system.render();
    this.events.once("shutdown", () => renderer.destroy());
  }

  /** Crops a profile picture into a circle so it can live inside scaled containers. */
  private createCircleAvatar(sourceKey: string, playerIndex: number) {
    const key = `player-avatar-circle-${playerIndex}-${sourceKey}`;
    if (this.textures.exists(key)) return key;
    const texture = this.textures.createCanvas(key, 128, 128);
    if (!texture) return sourceKey;
    const source = this.textures.get(sourceKey).getSourceImage() as HTMLImageElement;
    const context = texture.getContext();
    const size = Math.min(source.width, source.height);
    context.save();
    context.beginPath();
    context.arc(64, 64, 64, 0, Math.PI * 2);
    context.clip();
    context.drawImage(source, (source.width - size) / 2, (source.height - size) / 2, size, size, 0, 0, 128, 128);
    context.restore();
    texture.refresh();
    return key;
  }

  private createRoundedPlayerBoxBackground(sourceKey: string, playerIndex: number, width: number, height: number) {
    const textureKey = `player-box-background-card-${playerIndex}-${Math.round(width)}x${Math.round(height)}`;
    if (this.textures.exists(textureKey)) return textureKey;
    const texture = this.textures.createCanvas(textureKey, Math.round(width * 2), Math.round(height * 2));
    if (!texture) return sourceKey;
    const source = this.textures.get(sourceKey).getSourceImage() as HTMLImageElement;
    const context = texture.getContext();
    const targetWidth = Math.round(width * 2);
    const targetHeight = Math.round(height * 2);
    const targetRatio = targetWidth / targetHeight;
    const sourceRatio = source.width / source.height;
    let sourceX = 0;
    let sourceY = 0;
    let sourceWidth = source.width;
    let sourceHeight = source.height;
    if (sourceRatio > targetRatio) {
      sourceWidth = source.height * targetRatio;
      sourceX = (source.width - sourceWidth) / 2;
    } else {
      sourceHeight = source.width / targetRatio;
      sourceY = (source.height - sourceHeight) / 2;
    }
    context.clearRect(0, 0, targetWidth, targetHeight);
    context.save();
    context.beginPath();
    context.roundRect(0, 0, targetWidth, targetHeight, 56);
    context.clip();
    context.drawImage(source, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, targetWidth, targetHeight);
    context.restore();
    texture.refresh();
    return textureKey;
  }
}

function playerBoxImageTextureKey(playerIndex: number, dataUrl: string) {
  let hash = 2166136261;
  for (let index = 0; index < dataUrl.length; index += 1) {
    hash = Math.imul(hash ^ dataUrl.charCodeAt(index), 16777619);
  }
  return `player-box-image-${playerIndex}-${(hash >>> 0).toString(36)}`;
}

function playerBoxBackgroundTextureKey(playerIndex: number, dataUrl: string) {
  let hash = 2166136261;
  for (let index = 0; index < dataUrl.length; index += 1) {
    hash = Math.imul(hash ^ dataUrl.charCodeAt(index), 16777619);
  }
  return `player-box-background-image-${playerIndex}-${(hash >>> 0).toString(36)}`;
}

function randomObstacleSeed() {
  return (Math.random() * 0xffffffff) >>> 0;
}
