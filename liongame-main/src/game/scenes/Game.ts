import { Curves, Math as PhaserMath, Scene } from "phaser";
import { GAME_TOP_MARGIN, GAME_WIDTH, GAME_WINDOW_WIDTH } from "../../constants";
import { clearSavedProgress, createTurnOrder, System, type RenderArgs } from "../../system";
import type { AiDifficulty } from "../ai";
import { OnlineRoom, type OnlinePlayer, type OnlineRestartInfo, type OnlineShot } from "../online";
import { playSoundEffect, setMusicIntensity, startBackgroundMusic, updateBackgroundMusic } from "../audio";
import { marblePreviewTexture } from "../brand";
import { resolveBoxBackground } from "../profileBackgrounds";
import { loadMarbleAppearance, loadObstaclesEnabled, loadPlayerBoxBackgroundImage, loadSoundSettings, saveSoundSettings, type MarbleAppearance } from "../settings";
import { marbleAppearanceTextureId, marbleTextureKey } from "../marbleArtwork";
import { LION_CROWN_KEY, LION_MANE_KEY, ensureLionTextures } from "../lionBadge";
import type { PlayerProfile } from "../profile";
import { GAME_ITEM_DETAILS, type GameItemType } from "../items";
import { recordAccountGame } from "../records";
import { SCORE_RULES } from "../Marble";
import { openGameGuide, openItemGuide } from "../gameGuide";
import { TutorialCoach } from "../tutorial";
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
import { createBoardRenderer } from "../render/boardViews";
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
  /** Guided first match: me against one easy computer, with step-by-step bubbles. */
  tutorial?: boolean;
};

const CX = GAME_WINDOW_WIDTH / 2;
const RAIL_LEFT_X = 90;
/** Item slot size: small enough (even when selected and scaled up) to stay left of the board frame. */
const ITEM_SLOT = 128;
const RAIL_RIGHT_X = GAME_WINDOW_WIDTH - 90;
/** Online only: how long a player has to take their shot before the turn passes. */
const ONLINE_TURN_LIMIT_MS = 15000;
/** Extra wait before another device passes the turn of a player whose own device stopped responding. */
const ONLINE_TURN_BACKUP_MS = 5000;
const ITEM_ICONS: Record<GameItemType, IconKind> = {
  "stability-lens": "gear",
  "obstacle-kit": "plus",
  "phase-shot": "play",
  magnet: "magnet",
};

type Scorecard = {
  container: Phaser.GameObjects.Container;
  panel: ClayPanel;
  name: Phaser.GameObjects.Text;
  score: Phaser.GameObjects.Text;
  chip: Phaser.GameObjects.Graphics;
  chipText: Phaser.GameObjects.Text;
  lionMarks: Phaser.GameObjects.Image[];
  items: Phaser.GameObjects.Container;
  itemsKey: string;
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
  private devAimRKey?: Phaser.Input.Keyboard.Key;
  private devAimHoldStartedAt: number | null = null;
  /** Admin toggle (hold W+R for 3s): shots go exactly where aimed, no random spread cone. Resets when the game ends. */
  private devNoSpread = false;
  private onlineRoom: OnlineRoom | null = null;
  private onlinePlayerIds: string[] = [];
  private onlinePlayerProfiles: PlayerProfile[] = [];
  private playerBoxBackgroundImages: Array<string | undefined> = [];
  private onlineLocalShotPending = false;
  private onlineObstaclesEnabled = true;
  private computerPlayerIds: number[] = [];
  private aiDifficulty: AiDifficulty = "normal";
  private marbleAppearances: MarbleAppearance[] = [];
  private aiTurnScheduled: number | null = null;
  private tutorial = false;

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
    this.tutorial = data.tutorial === true && !this.onlineRoom;
    this.manuallyEnded = false;
    this.devEndHoldStartedAt = null;
    this.requestEndGame = null;
    this.devLionHoldStartedAt = null;
    this.requestDevLion = null;
    this.devAimHoldStartedAt = null;
    this.devNoSpread = false;
  }

  update(time: number) {
    this.updateDevLionShortcut(time);
    this.updateDevAimShortcut(time);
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

  /** Admin shortcut: hold W+R for 3 seconds to toggle the aim spread (random direction range) off/on. */
  private updateDevAimShortcut(time: number) {
    if (!this.devAimRKey || !this.devEndWKey) return;
    if (this.devEndWKey.isDown && this.devAimRKey.isDown) {
      if (this.devAimHoldStartedAt === null) {
        this.devAimHoldStartedAt = time;
      } else if (time - this.devAimHoldStartedAt >= 3000) {
        this.devAimHoldStartedAt = Number.POSITIVE_INFINITY; // fire once per hold
        this.devNoSpread = !this.devNoSpread;
        const notice = this.add
          .text(GAME_WINDOW_WIDTH / 2, 40, this.devNoSpread ? "개발자: 조준 범위 끔 (정확히 발사)" : "개발자: 조준 범위 켬", {
            fontFamily: "sans-serif", fontSize: "28px", color: "#ffffff", backgroundColor: "#000000aa", padding: { x: 14, y: 8 },
          })
          .setOrigin(0.5, 0)
          .setDepth(10000);
        this.tweens.add({ targets: notice, alpha: 0, delay: 1500, duration: 500, onComplete: () => notice.destroy() });
      }
    } else {
      this.devAimHoldStartedAt = null;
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
    this.playerBoxBackgroundImages.forEach((image, index) => {
      if (!image) return;
      const key = playerBoxBackgroundTextureKey(index, image);
      const source = resolveBoxBackground(image);
      if (source && !this.textures.exists(key)) this.load.image(key, source);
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
    this.devAimRKey = this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.R);
    const soundSettings = loadSoundSettings();
    startBackgroundMusic("game");
    const boardX = (GAME_WINDOW_WIDTH - GAME_WIDTH) / 2;
    const boardY = GAME_TOP_MARGIN;
    drawSavannaBackdrop(this, { sun: false });
    const renderer: BoardRenderer = createBoardRenderer(this, boardX, boardY, this.marbleAppearances);

    /* ---------------------------------------------------------- scorecards */
    const playerCount = this.initialPlayerCount;
    const cardGap = 44;
    const cardWidth = Math.min(330, (GAME_WINDOW_WIDTH - 40 - (playerCount - 1) * cardGap) / playerCount);
    const cardHeight = 136;
    // Cards are drawn at full size and shown a bit smaller.
    const cardScale = 0.84;
    const cardY = 14 + (cardHeight * cardScale) / 2;
    const cardsLeft = (GAME_WINDOW_WIDTH - (playerCount * cardWidth * cardScale + (playerCount - 1) * cardGap)) / 2;
    ensureLionTextures(this);
    const scorecards: Scorecard[] = [];
    for (let i = 0; i < playerCount; i += 1) {
      const cx = cardsLeft + i * (cardWidth * cardScale + cardGap) + (cardWidth * cardScale) / 2;
      const container = this.add.container(cx, cardY).setDepth(20).setScale(cardScale);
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
      // Lion marks on the card: a spinning golden mane around the badge and a crown on top.
      const mane = this.add.image(avatarX, -4, LION_MANE_KEY).setDisplaySize(140, 140).setVisible(false);
      this.tweens.add({ targets: mane, angle: 360, duration: 6000, repeat: -1 });
      container.add(mane);
      container.add(this.add.circle(avatarX, -4, 38, PALETTE.white).setStrokeStyle(5, PALETTE.ink, 0.92));
      // The round badge shows the player's own marble.
      container.add(this.add.image(avatarX, -4, marblePreviewTexture(this, this.marbleAppearances[i])).setDisplaySize(72, 72));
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
      const crown = this.add.image(avatarX, -60, LION_CROWN_KEY).setDisplaySize(56, 42).setAngle(-12).setVisible(false);
      // Items this player picked up, as small badges under the card.
      const items = this.add.container(0, cardHeight / 2 + 34);
      container.add([name, score, chip, chipText, crown, items]);
      scorecards.push({ container, panel, name, score, chip, chipText, lionMarks: [mane, crown], items, itemsKey: "", width: cardWidth, height: cardHeight });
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
    // Sits at the bottom of the screen, under the board, while aiming.
    const timingMeter = this.add.container(CX, 1745).setDepth(40).setVisible(false);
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
    const itemRows = new Map<GameItemType, { panel: ClayPanel; icon: Phaser.GameObjects.Graphics; container: Phaser.GameObjects.Container }>();
    (Object.keys(GAME_ITEM_DETAILS) as GameItemType[]).forEach((type, index) => {
      const detail = GAME_ITEM_DETAILS[type];
      const y = 400 + index * 168;
      const container = this.add.container(RAIL_LEFT_X, y).setDepth(20);
      const panel = addPanel(this, 0, 0, ITEM_SLOT, ITEM_SLOT, { fill: detail.color, shade: shiftColor(detail.color, -0.35), radius: 34, depth: 10 });
      const icon = this.add.graphics();
      container.add([panel, icon]);
      container.setSize(ITEM_SLOT + 20, ITEM_SLOT + 30).setInteractive({ useHandCursor: type !== "stability-lens" });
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
      itemRows.set(type, { panel, icon, container });
    });

    /* -------------------------------------------------------- right rail */
    let guideLayer: Phaser.GameObjects.Container | null = null;
    addButton(this, RAIL_RIGHT_X, 300, ITEM_SLOT, ITEM_SLOT + 8, "메뉴", () => openMenu(), {
      tone: "neutral", layout: "stack", icon: "gear", iconSize: 48, size: 26, radius: 34, sound: () => playSoundEffect("ui"),
    }).setDepth(20);
    addButton(this, RAIL_RIGHT_X, 500, ITEM_SLOT, ITEM_SLOT + 8, "방법", () => { guideLayer = openGameGuide(this); }, {
      tone: "neutral", layout: "stack", icon: "book", iconSize: 48, size: 26, radius: 34, sound: () => playSoundEffect("ui"),
    }).setDepth(20);
    addButton(this, RAIL_RIGHT_X, 700, ITEM_SLOT, ITEM_SLOT + 8, "아이템", () => { guideLayer = openItemGuide(this); }, {
      tone: "neutral", layout: "stack", icon: "magnet", iconSize: 48, size: 26, radius: 34, sound: () => playSoundEffect("ui"),
    }).setDepth(20);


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
      tone: "go", icon: "play", iconSize: 60, size: TYPE.h2, sound: () => playSoundEffect("ui"),
    }));
    const openMenu = () => menuLayer.setVisible(true);
    // True while the turn-order race plays at the start of a match.
    let introActive = !this.resumeSavedGame;
    let coach: TutorialCoach | null = null;
    const uiBlocked = () => introActive || menuLayer.visible || Boolean(guideLayer?.active) || Boolean(coach?.blocking);

    let previousState: "wait_move" | "moving" | "game_over" = "wait_move";
    let gameRecordSaved = false;
    // The catch that decides the game plays as a slow close-up; the result screen comes up this long after it.
    const FINAL_CATCH_REVEAL_MS = 2000;
    let finalCatchAt: number | null = null;
    let gameOverRevealed = false;
    let lastAlive: boolean[] = [];
    const playFinalCatch = (point: { x: number; y: number }, victimIndex: number) => {
      if (finalCatchAt !== null) return;
      finalCatchAt = this.time.now;
      renderer.playCapture(point, victimIndex, SCORE_RULES.lionCapture, true);
    };
    const untilReveal = () => (finalCatchAt === null ? 0 : Math.max(0, finalCatchAt + FINAL_CATCH_REVEAL_MS - this.time.now));
    const revealGameOver = () => {
      gameOverRevealed = true;
      if (previousState !== "game_over") return;
      menuLayer.setVisible(false);
      gameOverOverlay.setVisible(true).setAlpha(0).setY(90);
      this.tweens.add({ targets: gameOverOverlay, alpha: 1, y: 0, duration: 360, ease: "Back.easeOut" });
    };
    let runComputerTurn: ((turn: number) => void) | null = null;
    let resolvePlayerForfeit: () => void = () => {};
    let onlineDeparturePending = false;
    let armedItem: GameItemType | null = null;
    let placementMode = false;
    let refreshItemHud: () => void = () => {};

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


    // The guided match lets me go first so the first bubble shows right away.
    const turnOrder = this.tutorial
      ? Array.from({ length: this.initialPlayerCount }, (_, index) => index)
      : createTurnOrder(this.initialPlayerCount, this.obstacleSeed ?? randomObstacleSeed());
    const system = new System(
      this.initialPlayerCount,
      (args) => {
        if (args.state !== "moving") {
          renderer.setPhaseThrough(null);
          renderer.setMagnetTarget(null);
        }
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
        if (args.state === "wait_move") {
          finalCatchAt = null;
          gameOverRevealed = false;
        }
        if (args.state === "game_over" && previousState !== "game_over") {
          this.devNoSpread = false; // W+R aim toggle lasts one game only
          buildGameOverRows(args);
          if (finalCatchAt === null && previousState === "moving" && !this.manuallyEnded) {
            // A shared online state can end the game before this device played the catch itself: show it now.
            const victim = args.marbles.findIndex((marble, index) => !marble.alive && lastAlive[index]);
            if (victim >= 0) playFinalCatch({ x: args.marbles[victim].x, y: args.marbles[victim].y }, victim);
          }
          if (finalCatchAt === null) gameOverRevealed = true;
          else this.time.delayedCall(untilReveal(), revealGameOver);
        }
        previousState = args.state;
        lastAlive = args.marbles.map((marble) => marble.alive);

        const isComputerTurn = this.computerPlayerIds.includes(args.turn);
        if (this.computerPlayerIds.length > 0 && isComputerTurn && args.state === "wait_move") {
          if (this.aiTurnScheduled !== args.turn) {
            this.aiTurnScheduled = args.turn;
            this.time.delayedCall(650, () => runComputerTurn?.(args.turn));
          }
        } else {
          this.aiTurnScheduled = null;
        }


        setMusicIntensity(args.marbles.some((marble) => marble.alive && marble.lion));
        args.marbles.forEach((marble, i) => {
          const card = scorecards[i];
          if (!card) return;
          const active = i === args.turn && args.state !== "game_over";
          // Turn = the only fully opaque card; waiting players fade, knocked-out players fade further.
          const alpha = !marble.alive ? 0.3 : active ? 1 : 0.55;
          if (card.container.getData("alpha") !== alpha) {
            card.container.setData("alpha", alpha);
            this.tweens.killTweensOf(card.container);
            this.tweens.add({ targets: card.container, alpha, scale: (active ? 1.06 : 1) * cardScale, duration: 260, ease: "Sine.easeOut" });
          }
          card.container.setDepth(active ? 22 : 20);
          const lion = marble.lion && marble.alive;
          card.panel.setOutline(lion ? PALETTE.sun : PALETTE.ink, lion ? 9 : 5);
          card.lionMarks.forEach((mark) => mark.setVisible(lion));
          const owned = [
            ...(args.stabilityLensOwners[i] ? ["stability-lens" as GameItemType] : []),
            ...(args.playerItems[i] ?? []),
          ];
          const itemsKey = owned.join(",");
          if (card.itemsKey !== itemsKey) {
            const gained = owned.filter((type) => !card.itemsKey.split(",").includes(type));
            card.itemsKey = itemsKey;
            card.items.removeAll(true);
            const size = 50;
            const step = size + 8;
            owned.forEach((type, slot) => {
              const detail = GAME_ITEM_DETAILS[type];
              const badge = this.add.container((slot - (owned.length - 1) / 2) * step, 0);
              const g = this.add.graphics();
              g.fillStyle(PALETTE.ink, 0.3).fillCircle(0, 4, size / 2);
              g.fillStyle(detail.color, 1).fillCircle(0, 0, size / 2);
              g.lineStyle(4, PALETTE.ink, 1).strokeCircle(0, 0, size / 2);
              drawIcon(g, ITEM_ICONS[type], 0, 0, size * 0.62, PALETTE.white);
              badge.add(g);
              card.items.add(badge);
              if (gained.includes(type)) {
                // New pickup pops in.
                badge.setScale(0);
                this.tweens.add({ targets: badge, scale: 1, duration: 380, ease: "Back.easeOut" });
              }
            });
          }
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
        gameOverOverlay.setVisible(args.state === "game_over" && gameOverRevealed);
        if (args.state === "game_over") menuLayer.setVisible(false);
        refreshItemHud();
        resolvePlayerForfeit();
        coach?.sync(args, args.turn === 0 && args.state === "wait_move" && !introActive && !menuLayer.visible);
      },
      {
        initialMapIndex: this.initialMapIndex,
        resumeSavedGame: this.resumeSavedGame,
        initialScores: this.initialScores,
        obstaclesEnabled: this.onlineRoom ? this.onlineObstaclesEnabled : this.tutorial ? false : loadObstaclesEnabled(),
        persistProgress: !this.onlineRoom && this.computerPlayerIds.length === 0,
        onSoundEffect: (effect) => {
          // The end jingle waits for the result screen after a slow-motion final catch.
          if (effect === "gameOver" && finalCatchAt !== null) this.time.delayedCall(untilReveal(), () => playSoundEffect(effect));
          else playSoundEffect(effect);
        },
        obstacleSeed: this.obstacleSeed,
        // Online players share the seed, so everyone gets the same order.
        turnOrder,
        onObstacleRotation: (obstacles) => renderer.updateObstacleRotations(obstacles),
        onCapture: ({ x, y, victimId, final }) => {
          if (final) playFinalCatch({ x, y }, victimId);
          else renderer.playCapture({ x, y }, victimId, SCORE_RULES.lionCapture);
        },
        onImpact: (impact) => renderer.playImpact(impact),
      },
    );
    if (import.meta.env.DEV) (this as unknown as { debugSystem: System }).debugSystem = system;
    if (import.meta.env.DEV) (this as unknown as { debugRenderer: BoardRenderer }).debugRenderer = renderer;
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
        if (shot.playerId === room.playerId) return;
        const local = system.getOnlineSnapshot();
        if (shot.before) {
          // Start from the shooter's state, even if this device is still playing out the last shot.
          if ((shot.before.shotCount ?? 0) < (local.shotCount ?? 0)) return;
          if (this.onlinePlayerIds[shot.before.turn] !== shot.playerId) return;
          this.onlineLocalShotPending = false;
          if (!system.applyOnlineSnapshot(shot.before)) return;
        } else if (this.onlinePlayerIds[local.turn] !== shot.playerId) return;
        system.setObstacleRotations(shot.obstacleRotations);
        renderer.setPhaseThrough(shot.usedItem === "phase-shot" ? system.getOnlineSnapshot().turn : null);
        renderer.setMagnetTarget(shot.usedItem === "magnet" ? system.getMagnetTarget() : null);
        system.launchMarble(shot.directionX, shot.directionY, shot.spreadRadians, shot.randomUnit, shot.usedItem);
      });
      room.onSnapshot((snapshot) => {
        // A late state from before a newer shot would rewind the game and its turn.
        if ((snapshot.shotCount ?? 0) < (system.getOnlineSnapshot().shotCount ?? 0)) return;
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
          // After the practice match, the next one is a normal game on the first real map.
          initialMapIndex: this.tutorial ? 0 : this.initialMapIndex,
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
        tone: "go", size: TYPE.h2, icon: "play", iconSize: 60, disabled: hostOnly, sound: () => playSoundEffect("ui"),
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
    // The item rail shows one player's own items: online, always this device's player;
    // locally, whoever is playing now (or the last person who played, during an AI turn).
    let lastHumanTurn = 0;
    const itemHudPlayer = () => {
      const turn = system.getOnlineSnapshot().turn;
      if (this.onlineRoom) {
        const mine = this.onlinePlayerIds.indexOf(this.onlineRoom.playerId);
        return mine >= 0 ? mine : turn;
      }
      if (!this.computerPlayerIds.includes(turn)) lastHumanTurn = turn;
      return lastHumanTurn;
    };
    refreshItemHud = () => {
      const hudPlayer = itemHudPlayer();
      const items = system.getItemsOf(hudPlayer);
      const activeTurn = canUseCurrentTurn();
      const hasLens = system.hasStabilityLensOf(hudPlayer);
      (Object.keys(GAME_ITEM_DETAILS) as GameItemType[]).forEach((type) => {
        const row = itemRows.get(type)!;
        const detail = GAME_ITEM_DETAILS[type];
        const owned = type === "stability-lens" ? hasLens : items.includes(type);
        const selected = type === "obstacle-kit" ? placementMode : armedItem === type;
        const fill = owned ? detail.color : 0xe6d6b8;
        row.panel.setFill(fill, owned ? shiftColor(detail.color, -0.35) : 0xc9b48f);
        row.panel.setOutline(selected ? PALETTE.sun : owned ? PALETTE.ink : 0xb69c76, selected ? 10 : 5);
        row.icon.clear();
        drawIcon(row.icon, ITEM_ICONS[type], 0, -4, 56, owned ? PALETTE.white : 0xb69c76);
        row.container.setAlpha(owned && (activeTurn || type === "stability-lens") ? 1 : owned ? 0.8 : 0.6);
        row.container.setScale(selected ? 1.08 : 1);
      });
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
        ? (this.devNoSpread ? 0 : Math.abs(position))
        : Math.max(0, Math.min(1, (forcedSpread - (2 * Math.PI) / 180) / maxSpreadRadians));
      timingNeedle.setX((forcedSpread === undefined ? position : error) * meterHalf);
      const quality: AimQuality = error < accurateTimingThreshold ? "good" : error < moderateTimingThreshold ? "ok" : "bad";
      timingCaption
        .setText(quality === "good" ? "좋은 타이밍!" : quality === "ok" ? "조금 빗나감" : "방향이 크게 흔들려요")
        .setColor(hex(quality === "good" ? 0x1f8a50 : quality === "ok" ? PALETTE.sunShade : PALETTE.redShade));
      return {
        error,
        quality,
        spread: forcedSpread ?? (this.devNoSpread ? 0 : (2 * Math.PI) / 180 + error * maxSpreadRadians),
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
      coach?.onDragStart();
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
          before: system.getOnlineSnapshot(),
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
        const launched = system.launchMarble(launchX, launchY, spread, Math.random(), usedItem ?? undefined);
        if (launched) armedItem = null;
        else { renderer.setMagnetTarget(null); renderer.setPhaseThrough(null); }
        refreshItemHud();
        coach?.onDragEnd(launched);
      }
    };

    this.input.on("pointerup", finishDrag);
    this.input.on("pointerupoutside", finishDrag);

    runComputerTurn = (turn: number) => {
      if (this.computerPlayerIds.length === 0 || this.aiTurnScheduled !== turn || introActive) return;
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
      // Pull back on the board, converted to the screen each frame (the 3D view is tilted).
      const pull = { x: origin.x, y: origin.y };
      const dragProxy = renderer.boardToScreen(pull);
      lastPointer = dragProxy;
      this.tweens.add({
        targets: pull,
        x: origin.x - shot.directionX,
        y: origin.y - shot.directionY,
        duration: 620,
        ease: "Sine.easeInOut",
        onUpdate: () => {
          Object.assign(dragProxy, renderer.boardToScreen(pull));
          showDrag(dragProxy, shot.spreadRadians);
        },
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

    // Online turn time limit: the player whose turn it is has ONLINE_TURN_LIMIT_MS to shoot, or the turn passes.
    // Their own device passes it; if that device has gone quiet (closed tab, lost focus), the first connected
    // player passes it a little later so the match never stalls.
    if (this.onlineRoom) {
      const room = this.onlineRoom;
      const badge = this.add.container(RAIL_RIGHT_X, 920).setDepth(20);
      const badgePanel = addPanel(this, 0, 0, ITEM_SLOT, ITEM_SLOT + 40, { fill: PALETTE.paper, radius: 34, depth: 10 });
      const badgeLabel = addText(this, 0, -46, "남은 시간", { size: 22 });
      const badgeValue = addText(this, 0, 14, "", { size: 66, display: true });
      badge.add([badgePanel, badgeLabel, badgeValue]);
      const timeoutToast = addText(this, CX, 960, "", {
        size: TYPE.h2, display: true, color: PALETTE.white, stroke: PALETTE.ink, strokeWidth: 14, shadow: true,
      }).setDepth(150).setAlpha(0);
      const showTimeoutToast = (label: string) => {
        this.tweens.killTweensOf(timeoutToast);
        timeoutToast.setText(label).setAlpha(1).setScale(0.7);
        this.tweens.add({ targets: timeoutToast, scale: 1, duration: 260, ease: "Back.easeOut" });
        this.tweens.add({ targets: timeoutToast, alpha: 0, delay: 1400, duration: 400 });
      };
      let turnKey = "";
      let turnStartedAt = Date.now();
      let lastWarnSecond = -1;
      let timeoutShownFor = "";
      const isFirstConnectedPlayer = () => {
        const connectedIds = new Set(room.players.map((player) => player.playerId));
        return this.onlinePlayerIds.find((playerId) => connectedIds.has(playerId)) === room.playerId;
      };
      const passTurn = (turn: number) => {
        if (dragOrigin) {
          dragOrigin = null;
          lastPointer = null;
          hideDrag();
        }
        armedItem = null;
        cancelItemPlacement();
        if (!system.skipTurn(turn)) return;
        refreshItemHud();
        void room.sendSnapshot(system.getOnlineSnapshot());
      };
      const tickTurnTimer = () => {
        if (this.onlineRoom !== room) return;
        const snapshot = system.getOnlineSnapshot();
        const paused = introActive || onlineDeparturePending || snapshot.state !== "wait_move";
        const key = paused ? "" : `${snapshot.turn}:${snapshot.shotCount ?? 0}`;
        const now = Date.now();
        if (key !== turnKey) {
          turnKey = key;
          turnStartedAt = now;
          lastWarnSecond = -1;
        }
        badge.setVisible(snapshot.state !== "game_over");
        if (paused) {
          badge.setAlpha(0.55);
          badgeValue.setText("-").setColor(hex(PALETTE.ink));
          return;
        }
        const remainingMs = ONLINE_TURN_LIMIT_MS - (now - turnStartedAt);
        const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
        const urgent = seconds <= 5;
        badge.setAlpha(1);
        badgeValue.setText(String(seconds)).setColor(hex(urgent ? PALETTE.red : PALETTE.ink));
        const mine = this.onlinePlayerIds[snapshot.turn] === room.playerId;
        if (urgent && seconds > 0 && seconds !== lastWarnSecond) {
          lastWarnSecond = seconds;
          badge.setScale(1.15);
          this.tweens.add({ targets: badge, scale: 1, duration: 300, ease: "Sine.easeOut" });
          if (mine) playSoundEffect("ui");
        }
        if (remainingMs > 0) return;
        if (timeoutShownFor !== key) {
          timeoutShownFor = key;
          showTimeoutToast(mine ? "시간 초과! 차례가 넘어가요" : `${this.playerName(snapshot.turn)} 시간 초과!`);
        }
        // A shot already on its way wins over the clock.
        if (this.onlineLocalShotPending) return;
        if (mine) passTurn(snapshot.turn);
        else if (remainingMs <= -ONLINE_TURN_BACKUP_MS && isFirstConnectedPlayer()) passTurn(snapshot.turn);
      };
      this.events.on("update", tickTurnTimer);
      this.events.once("shutdown", () => this.events.off("update", tickTurnTimer));
    }

    // Step-by-step bubbles in the guided match; one-time lion/item tips in any match against the computer.
    if (!this.onlineRoom && (this.tutorial || this.computerPlayerIds.length > 0)) {
      const itemTypes = Object.keys(GAME_ITEM_DETAILS) as GameItemType[];
      coach = new TutorialCoach(this, {
        guided: this.tutorial,
        renderer,
        playerIndex: 0,
        meter: { x: CX, y: 1745, w: 580, h: 150 },
        itemSlot: (type) => ({ x: RAIL_LEFT_X, y: 400 + itemTypes.indexOf(type) * 168 }),
      });
      this.events.once("shutdown", () => { coach?.destroy(); coach = null; });
    }
    system.render();
    this.events.once("shutdown", () => renderer.destroy());
    if (introActive) {
      const spawns = system.getOnlineSnapshot().marbles.map((marble) => ({ x: marble.x, y: marble.y }));
      this.playTurnLottery(turnOrder, renderer, spawns, () => system.render(), () => {
        introActive = false;
        playSoundEffect("turn");
        // Let a computer player whose turn it is start now.
        this.aiTurnScheduled = null;
        system.render();
      });
    }
  }

  /**
   * Lottery-style start: the marbles tumble inside a glass ball, then drop one by one
   * down a chute and jump to their spots. Drop order = turn order (already decided,
   * so every device shows the same). Tapping skips it.
   */
  private playTurnLottery(order: number[], renderer: BoardRenderer, spawns: Array<{ x: number; y: number }>, redraw: () => void, onDone: () => void) {
    const count = order.length;
    const layer = this.add.container(0, 0).setDepth(450);
    const scrim = addScrim(this, 0.35);
    layer.add(scrim);
    const center = { x: CX, y: 560 };
    const radius = 200;
    const title = addText(this, CX, 300, "누가 먼저 칠까?", {
      size: TYPE.h2, display: true, color: PALETTE.white, stroke: PALETTE.ink, strokeWidth: 12,
    });
    const hint = addText(this, CX, 1740, "탭하면 건너뛰기", { size: TYPE.small, color: PALETTE.white, stroke: PALETTE.ink, strokeWidth: 8 });

    // Chute: from the bottom of the ball, zig-zagging down.
    const hole = { x: center.x, y: center.y + radius - 34 };
    const chutePoints = [
      new PhaserMath.Vector2(hole.x, hole.y),
      new PhaserMath.Vector2(center.x, center.y + radius + 60),
      new PhaserMath.Vector2(center.x + 230, center.y + radius + 150),
      new PhaserMath.Vector2(center.x - 230, center.y + radius + 290),
      new PhaserMath.Vector2(center.x, center.y + radius + 400),
    ];
    const chute = new Curves.Spline(chutePoints);
    const chuteEnd = chutePoints[chutePoints.length - 1];
    const tube = this.add.graphics();
    const tubePoints = chute.getPoints(80);
    tube.lineStyle(84, PALETTE.ink, 0.55).strokePoints(tubePoints);
    tube.lineStyle(70, PALETTE.white, 0.4).strokePoints(tubePoints);
    tube.lineStyle(10, PALETTE.white, 0.7).strokePoints(tubePoints.map((p) => ({ x: p.x - 18, y: p.y - 6 })));

    // Glass ball on a gold stand.
    const stand = this.add.graphics();
    stand.fillStyle(PALETTE.sun, 1).fillRoundedRect(center.x - 120, center.y + radius - 40, 240, 70, 24);
    stand.lineStyle(6, PALETTE.ink, 1).strokeRoundedRect(center.x - 120, center.y + radius - 40, 240, 70, 24);
    const glassBack = this.add.graphics();
    glassBack.fillStyle(PALETTE.white, 0.22).fillCircle(center.x, center.y, radius);
    const glassFront = this.add.graphics();
    glassFront.lineStyle(10, PALETTE.white, 0.95).strokeCircle(center.x, center.y, radius);
    glassFront.lineStyle(5, PALETTE.ink, 0.7).strokeCircle(center.x, center.y, radius + 7);
    glassFront.lineStyle(16, PALETTE.white, 0.55).beginPath()
      .arc(center.x, center.y, radius - 34, Math.PI * 1.08, Math.PI * 1.42).strokePath();
    glassFront.fillStyle(PALETTE.white, 0.75).fillCircle(center.x - 92, center.y - 118, 12);
    layer.add([tube, stand, glassBack]);

    type Ball = { view: Phaser.GameObjects.Container; phase: number; speed: number; mode: "mix" | "drop" | "done" };
    const balls: Ball[] = [];
    for (let player = 0; player < count; player += 1) {
      const view = this.add.container(center.x, center.y);
      view.add([
        this.add.image(0, 0, `marble-ring-${player % PLAYER_COLORS.length}`).setDisplaySize(84, 84),
        this.add.image(0, 0, marbleTextureKey(player, this.marbleAppearances[player], false)).setDisplaySize(66, 66),
      ]);
      layer.add(view);
      balls.push({ view, phase: (player / count) * Math.PI * 2, speed: 2.2 + player * 0.45, mode: "mix" });
    }
    layer.add([glassFront, title, hint]);
    for (const player of order) renderer.setMarbleHidden(player, true);
    redraw();

    const started = this.time.now;
    const tumble = () => {
      const t = (this.time.now - started) / 1000;
      balls.forEach((ball, index) => {
        if (ball.mode !== "mix") return;
        const direction = index % 2 ? -1 : 1;
        const angle = ball.phase + t * ball.speed * direction;
        const r = (radius - 52) * (0.45 + 0.55 * Math.abs(Math.sin(t * 1.7 + index * 1.3)));
        ball.view.setPosition(center.x + Math.cos(angle) * r, center.y + Math.sin(angle) * r * 0.9);
        ball.view.setRotation(t * ball.speed * 2 * direction);
      });
    };
    this.events.on("update", tumble);

    let finished = false;
    const counters: object[] = [];
    const finish = () => {
      if (finished) return;
      finished = true;
      this.events.off("update", tumble);
      counters.forEach((counter) => this.tweens.killTweensOf(counter));
      for (const player of order) renderer.setMarbleHidden(player, false);
      redraw();
      this.tweens.add({ targets: layer, alpha: 0, duration: 220, onComplete: () => layer.destroy(true) });
      onDone();
    };
    scrim.on("pointerup", finish);
    this.events.once("shutdown", () => this.events.off("update", tumble));

    const land = (player: number, place: number) => {
      const spot = renderer.boardToScreen(spawns[player]);
      renderer.setMarbleHidden(player, false);
      redraw();
      playSoundEffect("hole");
      const ring = this.add.circle(spot.x, spot.y, 30).setStrokeStyle(8, PLAYER_COLORS[player % PLAYER_COLORS.length], 1);
      layer.add(ring);
      this.tweens.add({ targets: ring, scale: 2.4, alpha: 0, duration: 500, onComplete: () => ring.destroy() });
      const badge = this.add.container(spot.x, spot.y - 64);
      const disc = this.add.graphics();
      disc.fillStyle(place === 0 ? PALETTE.sun : PALETTE.white, 1).fillCircle(0, 0, 32);
      disc.lineStyle(5, PALETTE.ink, 0.92).strokeCircle(0, 0, 32);
      badge.add([disc, addText(this, 0, -2, `${place + 1}`, { size: TYPE.h2, display: true })]);
      badge.setScale(0);
      layer.add(badge);
      this.tweens.add({ targets: badge, scale: 1, duration: 260, ease: "Back.easeOut" });
      if (place === count - 1) {
        title.setText(`${this.playerName(order[0])}부터 시작!`);
        hint.setVisible(false);
        this.time.delayedCall(1000, finish);
      }
    };

    order.forEach((player, place) => {
      this.time.delayedCall(1500 + place * 700, () => {
        if (finished) return;
        const ball = balls[player];
        ball.mode = "drop";
        playSoundEffect("ui");
        const spot = renderer.boardToScreen(spawns[player]);
        const path = new Curves.Path(ball.view.x, ball.view.y);
        path.lineTo(hole.x, hole.y);
        path.add(chute);
        path.quadraticBezierTo(spot.x, spot.y, (chuteEnd.x + spot.x) / 2, Math.min(chuteEnd.y, spot.y) - 140);
        const counter = { t: 0 };
        counters.push(counter);
        const point = new PhaserMath.Vector2();
        this.tweens.add({
          targets: counter,
          t: 1,
          duration: 1300,
          ease: "Sine.easeIn",
          onUpdate: () => {
            path.getPoint(counter.t, point);
            ball.view.setPosition(point.x, point.y).setRotation(counter.t * 18);
            ball.view.setScale(1 - counter.t * 0.35);
          },
          onComplete: () => {
            if (finished) return;
            ball.mode = "done";
            ball.view.setVisible(false);
            land(player, place);
          },
        });
      });
    });
  }

  private createRoundedPlayerBoxBackground(sourceKey: string, playerIndex: number, width: number, height: number) {
    // Keyed by the source image too: textures outlive the scene, so a key without it would keep showing an old background.
    const textureKey = `${sourceKey}-card-${playerIndex}-${Math.round(width)}x${Math.round(height)}`;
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
