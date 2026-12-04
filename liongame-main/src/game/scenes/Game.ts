import { Scene } from "phaser";
import {
  GAME_BOTTOM_MARGIN,
  GAME_HEIGHT,
  GAME_SCALE,
  GAME_TOP_MARGIN,
  GAME_WIDTH,
  GAME_WINDOW_HEIGHT,
  GAME_WINDOW_WIDTH,
} from "../../constants";
import { clearSavedProgress, System } from "../../system";
import type { AiDifficulty } from "../ai";
import { OnlineRoom, type OnlinePlayer, type OnlineRestartInfo, type OnlineShot } from "../online";
import { playSoundEffect, startBackgroundMusic, updateBackgroundMusic } from "../audio";
import { loadMarbleAppearance, loadObstaclesEnabled, loadPlayerBoxBackgroundImage, loadPlayerBoxImage, loadSoundSettings, saveSoundSettings, type MarbleAppearance } from "../settings";
import { createMarbleArtwork, marbleAppearanceTextureId, marbleTextureKey } from "../marbleArtwork";
import type { PlayerProfile } from "../profile";
import { GAME_ITEM_DETAILS, type GameItemType } from "../items";
import { recordAccountGame } from "../records";
import { addGameText, fitGameText } from "../uiText";
import { openGameGuide } from "../gameGuide";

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
  }

  update(time: number) {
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

  preload() {
    this.load.setPath("assets");
    this.load.image("marble_red", "marble_red.png");
    this.load.image("marble_green", "marble_green.png");
    this.load.image("kenney-hole", "kenney/hole.png");
    this.load.image("kenney-ball-blue", "kenney/ball_blue.png");
    this.load.image("kenney-ball-red", "kenney/ball_red.png");
    this.load.image("kenney-block", "kenney/block_narrow.png");
    this.load.image("kenney-block-small", "kenney/block_small.png");
    this.load.image("kenney-block-square", "kenney/block_square.png");
    this.load.image("kenney-block-large", "kenney/block_large.png");
    this.load.image("kenney-corner-square", "kenney/block_corner.png");
    this.load.image("kenney-corner-large", "kenney/block_corner_large.png");
    this.load.image("kenney-rotate-narrow", "kenney/block_rotate_narrow.png");
    this.load.image("kenney-rotate-large", "kenney/block_rotate_large.png");
    this.load.image("game-background-grass", "kenney/background_grass.png");
    this.load.image("game-background-stone", "kenney/background_stone.png");
    this.load.image("game-background-sandstone", "kenney/background_sandstone.png");
    this.load.image("game-ui-panel", "kenney/button_neutral.png");
    this.load.image("game-ui-green", "kenney/button_green.png");
    this.load.image("game-ui-blue", "kenney/button_blue.png");
    this.load.image("game-ui-red", "kenney/button_red.png");
    this.load.image("game-ui-yellow", "kenney/button_yellow.png");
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

  create() {
    this.devEndQKey = this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.Q);
    this.devEndWKey = this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.W);
    const soundSettings = loadSoundSettings();
    startBackgroundMusic();
    const boardX = (GAME_WINDOW_WIDTH - GAME_WIDTH) / 2;
    const boardY = GAME_TOP_MARGIN;
    this.add.rectangle(0, 0, GAME_WINDOW_WIDTH, GAME_WINDOW_HEIGHT, 0xeaf2ee).setOrigin(0);
    this.add.rectangle(0, 0, GAME_WINDOW_WIDTH, GAME_TOP_MARGIN - 8, 0xf7fbf8).setOrigin(0);
    const ambient = this.add.graphics();
    ambient.lineStyle(2, 0xb6d9d4, 1).lineBetween(64, GAME_TOP_MARGIN - 8, GAME_WINDOW_WIDTH - 64, GAME_TOP_MARGIN - 8);
    this.add.rectangle(boardX - 12, boardY - 12, GAME_WIDTH + 24, GAME_HEIGHT + 24, 0x9bb3a6, 0.28)
      .setOrigin(0);
    this.add.nineslice(boardX + GAME_WIDTH / 2, boardY + GAME_HEIGHT / 2, "game-ui-panel", undefined,
      GAME_WIDTH + 20, GAME_HEIGHT + 20, 18, 18, 18, 18).setTint(0xf0f6f1);
    this.createMarbleTextures();
    const board = this.add.container(boardX, boardY);
    const background = this.add
      .tileSprite(0, 0, GAME_WIDTH, GAME_HEIGHT, "game-background-grass")
      .setOrigin(0)
      .setDepth(-100);
    const terrain = this.add.graphics().setDepth(-50);
    const descriptionText = addGameText(this, 16, 14, "", {
      color: "#25352d",
      fontSize: 17,
      fontStyle: "bold",
      backgroundColor: "#f8f7f2",
      padding: { x: 12, y: 7 },
    }).setDepth(100);
    const addPanel = (x: number, y: number, width: number, height: number) => this.add
      .nineslice(x, y, "game-ui-panel", undefined, width, height, 18, 18, 18, 18)
      .setTint(0xf5faf7);
    const sideX = GAME_WINDOW_WIDTH - 80;
    const scorecardWidth = this.initialPlayerCount === 4 ? 210 : this.initialPlayerCount === 3 ? 230 : 250;
    const scorecardHeight = 72;
    const scorecardGap = 12;
    const scorecardStartX = (GAME_WINDOW_WIDTH - (this.initialPlayerCount * scorecardWidth + (this.initialPlayerCount - 1) * scorecardGap)) / 2;
    const scorecardY = 74;
    const scorecardBackgrounds: Phaser.GameObjects.NineSlice[] = [];
    const scorecardNames: Phaser.GameObjects.Text[] = [];
    const scorecardScores: Phaser.GameObjects.Text[] = [];
    const scorecardStatuses: Phaser.GameObjects.Text[] = [];
    for (let i = 0; i < this.initialPlayerCount; i += 1) {
      const left = scorecardStartX + i * (scorecardWidth + scorecardGap);
      const scorecardTexture = ["game-ui-green", "game-ui-blue", "game-ui-yellow", "game-ui-red"][i];
      scorecardBackgrounds.push(this.add.nineslice(
        left + scorecardWidth / 2, scorecardY, scorecardTexture, undefined,
        scorecardWidth, scorecardHeight, 16, 16, 16, 16,
      ).setDepth(5));
      const boxBackgroundImage = this.playerBoxBackgroundImages[i];
      if (boxBackgroundImage) {
        const sourceKey = playerBoxBackgroundTextureKey(i, boxBackgroundImage);
        if (this.textures.exists(sourceKey)) {
          const backgroundTexture = this.createRoundedPlayerBoxBackground(sourceKey, i, scorecardWidth, scorecardHeight);
          this.add.image(left + scorecardWidth / 2, scorecardY, backgroundTexture)
            .setDisplaySize(scorecardWidth, scorecardHeight)
            .setAlpha(0.84)
            .setDepth(5.5);
        }
      }
      const profile = this.onlinePlayerProfiles[i];
      const profileImageKey = this.playerBoxImages[i]
        ? playerBoxImageTextureKey(i, this.playerBoxImages[i]!)
        : "";
      this.add.circle(left + 32, scorecardY, 23, 0xffffff, 0.92)
        .setStrokeStyle(2, 0xffffff, 0.9)
        .setDepth(6);
      if (this.playerBoxImages[i] && this.textures.exists(profileImageKey)) {
        const profileImage = this.add.image(left + 32, scorecardY, profileImageKey)
          .setDisplaySize(40, 40)
          .setDepth(7);
        const avatarMaskShape = this.make.graphics({
          x: left + 12,
          y: scorecardY - 20,
        }, false);
        avatarMaskShape.fillStyle(0xffffff).fillCircle(20, 20, 20);
        profileImage.setMask(avatarMaskShape.createGeometryMask());
      } else {
        const defaultAvatars = ["🦁", "🐱", "🐶", "🐰"];
        addGameText(this, left + 32, scorecardY, profile?.avatar ?? defaultAvatars[i], {
          fontSize: 29,
        }).setOrigin(0.5).setDepth(7);
      }
      const aiNumber = this.computerPlayerIds.indexOf(i) + 1;
      const playerName = this.onlineRoom && this.onlinePlayerProfiles[i]
        ? `${this.onlinePlayerProfiles[i].avatar} ${this.onlinePlayerProfiles[i].name === "플레이어" ? `플레이어 ${i + 1}` : this.onlinePlayerProfiles[i].name.slice(0, 10)}`
        : this.computerPlayerIds.length === 0
        ? `플레이어 ${i + 1}`
        : i === 0 ? "나" : `컴퓨터 ${aiNumber}`;
      scorecardNames.push(fitGameText(addGameText(this, left + 60, scorecardY - 17, playerName, {
        color: "#39483d", fontSize: 13, fontStyle: "bold",
      }).setOrigin(0, 0.5).setDepth(6), scorecardWidth - 126, 25));
      scorecardScores.push(fitGameText(addGameText(this, left + 60, scorecardY + 17, "0점", {
        color: "#25352d", fontSize: 23, fontStyle: "bold",
      }).setOrigin(0, 0.5).setDepth(6), scorecardWidth - 74, 34));
      scorecardStatuses.push(fitGameText(addGameText(this, left + scorecardWidth - 10, scorecardY - 17, "대기", {
        color: "#73786f", fontSize: 12, fontStyle: "bold",
      }).setOrigin(1, 0.5).setDepth(6), 48, 25));
    }
    const turnMarker = this.add.graphics().setDepth(3);
    const targetHoleMarker = this.add.graphics().setDepth(2);
    const pullLine = this.add
      .line(0, 0, 0, 0, 0, 0, 0x7897b2, 0.82)
      .setVisible(false)
      .setDepth(4);
    pullLine.setLineWidth(8, 2);
    const launchLine = this.add
      .line(0, 0, 0, 0, 0, 0, 0x84a281, 0.9)
      .setVisible(false)
      .setDepth(4);
    launchLine.setLineWidth(8, 2);
    const aimFan = this.add.graphics().setVisible(false).setDepth(2.5);
    const timingMeter = this.add.container(GAME_WINDOW_WIDTH / 2, GAME_TOP_MARGIN - 32);
    const timingBack = this.add.nineslice(0, 0, "game-ui-panel", undefined, 314, 54, 14, 14, 14, 14)
      .setTint(0xf5faf7);
    const timingTrack = this.add.rectangle(0, 0, 280, 14, 0xe0e3db);
    const timingSweetSpot = this.add.rectangle(0, 0, 32, 24, 0x345640, 1);
    const timingNeedle = this.add.circle(-140, 0, 10, 0x345640).setStrokeStyle(2, 0xffffff);
    const timingCaption = addGameText(this, 0, -30, "타이밍", {
      color: "#39483d",
      fontSize: 15,
      fontStyle: "bold",
      padding: { x: 8, y: 4 },
    }).setOrigin(0.5);
    timingMeter.add([timingBack, timingTrack, timingSweetSpot, timingNeedle, timingCaption]);
    timingMeter.setVisible(false);
    const gameOverOverlay = this.add.container(0, 0).setDepth(200).setVisible(false);
    gameOverOverlay.add([
      this.add.rectangle(GAME_WINDOW_WIDTH / 2, GAME_WINDOW_HEIGHT / 2, GAME_WINDOW_WIDTH, GAME_WINDOW_HEIGHT, 0x1c241f, 0.46),
      this.add.nineslice(GAME_WINDOW_WIDTH / 2, GAME_WINDOW_HEIGHT / 2, "game-ui-panel", undefined,
        650, 570, 22, 22, 22, 22).setTint(0xf6fcf8),
      fitGameText(addGameText(this, GAME_WINDOW_WIDTH / 2, GAME_WINDOW_HEIGHT / 2 - 205, "한 판 끝!", {
        color: "#25352d", fontSize: 38, fontStyle: "bold",
      }).setOrigin(0.5), 560, 60),
    ]);
    const disconnectOverlay = this.add.container(0, 0).setDepth(300).setVisible(false);
    const disconnectMessage = fitGameText(addGameText(this, GAME_WINDOW_WIDTH / 2, GAME_WINDOW_HEIGHT / 2, "", {
      color: "#25352d", fontSize: 22, fontStyle: "bold", align: "center", lineSpacing: 12,
      wordWrap: { width: 540 },
    }).setOrigin(0.5), 530, 158);
    disconnectOverlay.add([
      this.add.rectangle(GAME_WINDOW_WIDTH / 2, GAME_WINDOW_HEIGHT / 2, GAME_WINDOW_WIDTH, GAME_WINDOW_HEIGHT, 0x1c241f, 0.46),
      this.add.graphics().fillStyle(0xf8f7f2, 1)
        .fillRoundedRect(GAME_WINDOW_WIDTH / 2 - 294, GAME_WINDOW_HEIGHT / 2 - 120, 588, 216, 22)
        .lineStyle(1, 0xd8d8cf, 1)
        .strokeRoundedRect(GAME_WINDOW_WIDTH / 2 - 294, GAME_WINDOW_HEIGHT / 2 - 120, 588, 216, 22),
      disconnectMessage,
    ]);
    const gameOverSummary = fitGameText(addGameText(this, GAME_WINDOW_WIDTH / 2, GAME_WINDOW_HEIGHT / 2 - 148, "마지막 구슬만 남았습니다.", {
      color: "#73786f", fontSize: 19, align: "center", lineSpacing: 8, wordWrap: { width: 560 },
    }).setOrigin(0.5), 560, 44);
    gameOverOverlay.add(gameOverSummary);
    const gameOverMarbleImages: Phaser.GameObjects.Image[] = [];
    const gameOverMarbleShellImages: Phaser.GameObjects.Image[] = [];
    const gameOverMarbleNumbers: Phaser.GameObjects.Text[] = [];
    const gameOverScoreTexts: Phaser.GameObjects.Text[] = [];
    const gameOverCenterY = GAME_WINDOW_HEIGHT / 2;
    for (let i = 0; i < this.initialPlayerCount; i += 1) {
      const x = GAME_WINDOW_WIDTH / 2 + (i - (this.initialPlayerCount - 1) / 2) * 145;
      const y = gameOverCenterY - 76;
      const shell = this.add.image(x, y, i % 2 === 0 ? "kenney-ball-blue" : "kenney-ball-red")
        .setDisplaySize(50, 50);
      const image = this.add.image(x, y, marbleTextureKey(i, this.marbleAppearances[i], false)).setDisplaySize(40, 40);
      const number = addGameText(this, x, y - 1, `${i + 1}`, {
        color: "#ffffff", fontSize: 17, fontStyle: "bold", stroke: "#17313b", strokeThickness: 4,
      }).setOrigin(0.5);
      const score = fitGameText(addGameText(this, x, gameOverCenterY - 38, "0점", {
        color: "#25352d", fontSize: 20, fontStyle: "bold",
      }).setOrigin(0.5), 120, 30);
      gameOverMarbleShellImages.push(shell);
      gameOverMarbleImages.push(image);
      gameOverMarbleNumbers.push(number);
      gameOverScoreTexts.push(score);
    }
    gameOverOverlay.add([...gameOverMarbleShellImages, ...gameOverMarbleImages, ...gameOverMarbleNumbers, ...gameOverScoreTexts]);
    const marbleImages: Phaser.GameObjects.Image[] = [];
    const marbleShellImages: Phaser.GameObjects.Image[] = [];
    const marbleShadows: Phaser.GameObjects.Ellipse[] = [];
    const holeImages: Phaser.GameObjects.Image[] = [];
    const obstacleImages: Phaser.GameObjects.Image[] = [];
    const obstacleShadowImages: Phaser.GameObjects.Image[] = [];
    const marbleLabelTexts: Phaser.GameObjects.Text[] = [];
    const installedObstacleImages: Phaser.GameObjects.Image[] = [];
    let renderedObstacleSignature = "";
    const pickupVisuals = new Map<string, { base: Phaser.GameObjects.Arc; icon: Phaser.GameObjects.Text; label: Phaser.GameObjects.Text }>();
    let renderedInstalledObstacleCount = 0;
    let phaseThroughMarbleIndex: number | null = null;
    let renderedMapIndex = -1;

    board.add([background, terrain, pullLine, launchLine, aimFan, descriptionText, targetHoleMarker, turnMarker]);

    let previousState: "wait_move" | "moving" | "game_over" = "wait_move";
    let gameRecordSaved = false;
    let runComputerTurn: ((turn: number) => void) | null = null;
    let resolvePlayerForfeit: () => void = () => {};
    let onlineDeparturePending = false;
    let armedItem: GameItemType | null = null;
    let placementMode = false;
    let refreshItemHud: () => void = () => {};
    const placementPreview = this.add.graphics().setDepth(4).setVisible(false);
    board.add(placementPreview);
    const system = new System(
      this.initialPlayerCount,
      (args) => {
        if (args.state !== "moving") phaseThroughMarbleIndex = null;
        if (marbleImages.length === 0) {
          args.marbles.forEach((marble) => {
            marbleShadows.push(this.add.ellipse(0, 0, 31 * GAME_SCALE, 13 * GAME_SCALE, 0x07100d, 0.42).setDepth(0.4));
            marbleShellImages.push(this.add.image(0, 0, marble.id % 2 === 0 ? "kenney-ball-blue" : "kenney-ball-red")
              .setDisplaySize(42 * GAME_SCALE, 42 * GAME_SCALE).setDepth(0.7));
            marbleImages.push(this.add.image(0, 0, marbleTextureKey(marble.id, this.marbleAppearances[marble.id], marble.lion))
              .setDisplaySize(34 * GAME_SCALE, 34 * GAME_SCALE).setDepth(1));
            marbleLabelTexts.push(
              addGameText(this, 0, 0, "", {
                  color: "#ffffff",
                  fontSize: 16,
                  fontStyle: "bold",
                  stroke: "#17313b",
                  strokeThickness: 4,
                })
                .setDepth(2),
            );
          });
          args.holes.forEach((hole) => {
            holeImages.push(this.add.image(hole.x, hole.y, "kenney-hole").setDisplaySize(68 * GAME_SCALE, 68 * GAME_SCALE));
          });
          board.add([...holeImages, ...marbleShadows, ...marbleShellImages, ...marbleImages, ...marbleLabelTexts]);
        }

        if (pickupVisuals.size === 0) {
          args.itemPickups.forEach((pickup) => {
            const detail = GAME_ITEM_DETAILS[pickup.type];
            const base = this.add.circle(pickup.x, pickup.y, 24 * GAME_SCALE, detail.color, 0.94)
              .setStrokeStyle(3 * GAME_SCALE, 0xffffff, 0.92)
              .setDepth(-20);
            const icon = addGameText(this, pickup.x, pickup.y - 1, detail.icon, {
              color: "#ffffff", fontSize: 27, fontStyle: "bold", stroke: "#26332e", strokeThickness: 3,
            }).setOrigin(0.5).setDepth(-19);
            const label = addGameText(this, pickup.x, pickup.y + 32 * GAME_SCALE, detail.name, {
              color: "#ffffff", fontSize: 11, fontStyle: "bold", backgroundColor: "#243b31",
              padding: { x: 5, y: 3 },
            }).setOrigin(0.5).setDepth(-18);
            pickupVisuals.set(pickup.id, { base, icon, label });
            board.add([base, icon, label]);
          });
        }
        args.itemPickups.forEach((pickup) => {
          const visuals = pickupVisuals.get(pickup.id);
          if (visuals) [visuals.base, visuals.icon, visuals.label].forEach((object) => object.setVisible(!pickup.collected));
        });

        if (args.installedObstacles.length > renderedInstalledObstacleCount) {
          args.installedObstacles.slice(renderedInstalledObstacleCount).forEach((obstacle) => {
            const horizontal = obstacle.width >= obstacle.height;
            const displayWidth = horizontal ? obstacle.height : obstacle.width;
            const displayHeight = horizontal ? obstacle.width : obstacle.height;
            const rotation = horizontal ? Math.PI / 2 : 0;
            const shadow = this.add.image(obstacle.x + 3, obstacle.y + 5, "kenney-block")
              .setDisplaySize(displayWidth, displayHeight)
              .setRotation(rotation)
              .setTint(OBSTACLE_SHADOW_TINT)
              .setAlpha(0.42)
              .setDepth(-40);
            const image = this.add.image(obstacle.x, obstacle.y, "kenney-block")
              .setDisplaySize(displayWidth, displayHeight)
              .setRotation(rotation)
              .setTint(OBSTACLE_TINT)
              .setDepth(-39);
            installedObstacleImages.push(image);
            board.add([shadow, image]);
          });
          renderedInstalledObstacleCount = args.installedObstacles.length;
        }

        const obstacleSignature = args.map.obstacles.map((obstacle) => `${obstacle.id}:${obstacle.x.toFixed(1)}:${obstacle.y.toFixed(1)}:${obstacle.width.toFixed(1)}:${obstacle.height.toFixed(1)}:${obstacle.kind}`).join("|");
        if (renderedMapIndex !== args.mapIndex || renderedObstacleSignature !== obstacleSignature) {
          background.setTexture(args.map.obstacleMaterial === "moss" ? "game-background-grass"
            : args.map.obstacleMaterial === "stone" ? "game-background-stone" : "game-background-sandstone");
          terrain.clear();
          terrain.fillStyle(args.map.backgroundColor, 0.08).fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
          obstacleImages.splice(0).forEach((image) => image.destroy());
          obstacleShadowImages.splice(0).forEach((image) => image.destroy());
          if (args.obstaclesEnabled) {
            args.map.obstacles.forEach((obstacle) => {
              const texture = obstacleTextureKey(obstacle.kind, obstacle.variant);
              const shadow = this.add.image(obstacle.x + 3, obstacle.y + 5, texture)
                .setDisplaySize(obstacle.width, obstacle.height)
                .setRotation(obstacle.rotation ?? 0)
                .setTint(OBSTACLE_SHADOW_TINT)
                .setAlpha(0.42)
                .setDepth(-41);
              const block = this.add.image(obstacle.x, obstacle.y, texture)
                .setDisplaySize(obstacle.width, obstacle.height)
                .setRotation(obstacle.rotation ?? 0)
                .setTint(OBSTACLE_TINT)
                .setDepth(-40);
              obstacleShadowImages.push(shadow);
              obstacleImages.push(block);
            });
          }
          board.add([...obstacleShadowImages, ...obstacleImages]);
          terrain.fillStyle(0xffffff, 0.018).fillEllipse(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH * 0.84, GAME_HEIGHT * 0.72);
          terrain.lineStyle(2, 0x263b31, 0.75);
          terrain.strokeRoundedRect(8, 8, GAME_WIDTH - 16, GAME_HEIGHT - 16, 12);
          terrain.lineStyle(1, 0xe0e3cd, 0.32);
          terrain.strokeRoundedRect(16, 16, GAME_WIDTH - 32, GAME_HEIGHT - 32, 9);
          terrain.lineStyle(1, 0xf1edcf, 0.1);
          terrain.strokeEllipse(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH * 0.58, GAME_HEIGHT * 0.44);
          args.holes.forEach((hole, i) => {
            holeImages[i].setPosition(hole.x, hole.y);
          });
          renderedMapIndex = args.mapIndex;
          renderedObstacleSignature = obstacleSignature;
        }
        args.map.obstacles.forEach((obstacle, index) => {
          obstacleImages[index]?.setRotation(obstacle.rotation ?? 0);
          obstacleShadowImages[index]?.setRotation(obstacle.rotation ?? 0);
        });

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
        previousState = args.state;

        const stateLabel = args.state === "wait_move" ? "구슬을 끌어당겨 보세요"
          : args.state === "moving" ? "구슬 이동 중" : "게임 종료";
        const isComputerTurn = this.computerPlayerIds.includes(args.turn);
        const aiLabel = this.computerPlayerIds.length > 0 && isComputerTurn && args.state === "wait_move"
          ? `컴퓨터 ${this.computerPlayerIds.indexOf(args.turn) + 1} 차례 · 샷을 고르는 중`
          : stateLabel;
        descriptionText.setText(`${args.map.name}  ·  ${aiLabel}${args.obstaclesEnabled ? "" : "  ·  방해물 없음"}`);
        if (this.computerPlayerIds.length > 0 && isComputerTurn && args.state === "wait_move") {
          if (this.aiTurnScheduled !== args.turn) {
            this.aiTurnScheduled = args.turn;
            this.time.delayedCall(650, () => runComputerTurn?.(args.turn));
          }
        } else {
          this.aiTurnScheduled = null;
        }
        args.marbles.forEach((marble, i) => {
          const active = i === args.turn && args.state !== "game_over";
          const card = scorecardBackgrounds[i];
          const darkInk = i === 2;
          card.setScale(active ? 1.035 : 1).setAlpha(marble.alive ? (active ? 1 : 0.86) : 0.48);
          const textColor = darkInk ? "#574000" : i === 0 ? "#064832" : i === 1 ? "#064264" : "#ffffff";
          scorecardNames[i].setColor(textColor).setAlpha(marble.alive ? 1 : 0.6);
          fitGameText(scorecardScores[i].setColor(textColor).setText(`${marble.score}점`), scorecardWidth - 74, 34)
            .setAlpha(marble.alive ? 1 : 0.55);
          scorecardStatuses[i]
            .setText(!marble.alive ? "탈락" : active && isComputerTurn ? "AI 차례" : active ? "차례" : marble.lion ? "사자" : "대기")
            .setColor(textColor)
            .setAlpha(marble.alive ? 1 : 0.68);
          fitGameText(scorecardStatuses[i], 48, 25);
        });
        gameOverSummary.setText(this.manuallyEnded ? "게임 종료" : "마지막 구슬만 남았습니다.");
        args.marbles.forEach((marble, i) => {
          gameOverMarbleImages[i]
            .setTexture(marbleTextureKey(marble.id, this.marbleAppearances[marble.id], marble.lion))
            .setAlpha(marble.alive ? 1 : 0.48);
          gameOverMarbleNumbers[i].setAlpha(marble.alive ? 1 : 0.7);
          fitGameText(gameOverScoreTexts[i].setText(`${marble.score}점`), 120, 30);
        });
        gameOverOverlay.setVisible(args.state === "game_over");
        holeImages.forEach((hole) => hole.setAlpha(0.42));
        targetHoleMarker.clear();
        turnMarker.clear();
        args.marbles.forEach((marble, i) => {
          const myTurn = i === args.turn;
          if (myTurn) {
            const targetHole = !marble.lion ? holeImages[marble.hole] : undefined;
            if (targetHole) {
              targetHole.setAlpha(1);
              targetHoleMarker.lineStyle(4 * GAME_SCALE, 0xffd24a, 0.96);
              targetHoleMarker.strokeCircle(targetHole.x, targetHole.y, 44 * GAME_SCALE);
            }
            turnMarker.lineStyle(4 * GAME_SCALE, 0xffd24a, 0.95);
            turnMarker.strokeCircle(marble.x, marble.y, 24 * GAME_SCALE);
          }

          const image = marbleImages[i];
          marbleShadows[i].setPosition(marble.x + 2 * GAME_SCALE, marble.y + 9 * GAME_SCALE).setAlpha(marble.alive ? 0.48 : 0);
          marbleShellImages[i].setPosition(marble.x, marble.y).setAlpha(marble.alive ? 1 : 0);
          image.setPosition(marble.x, marble.y);
          image.setTexture(marbleTextureKey(marble.id, this.marbleAppearances[marble.id], marble.lion));
          image.setAlpha(marble.alive ? (phaseThroughMarbleIndex === i ? 0.58 : 1) : 0);

          const label = marbleLabelTexts[i];
          label.setPosition(marble.x - 6, marble.y - 8);
          label.setText(`${marble.id + 1}`);
          label.setAlpha(marble.alive ? (myTurn ? 1 : 0.3) : 0);
        });
        refreshItemHud();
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
        onObstacleRotation: (obstacles) => {
          obstacles.forEach((obstacle, index) => {
            obstacleImages[index]?.setRotation(obstacle.rotation ?? 0);
            obstacleShadowImages[index]?.setRotation(obstacle.rotation ?? 0);
          });
        },
      },
    );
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
        phaseThroughMarbleIndex = shot.usedItem === "phase-shot" ? system.getOnlineSnapshot().turn : null;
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
      playSoundEffect("ui");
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
    const addGameOverButton = (y: number, title: string, subtitle: string, action: () => void) => {
      const primary = title === "점수 이어가기";
      const buttonArt = this.add.nineslice(GAME_WINDOW_WIDTH / 2, y, primary ? "game-ui-green" : "game-ui-panel", undefined,
        530, 76, 20, 20, 18, 18).setTint(primary ? 0xffffff : 0xf5faf7);
      const button = this.add.rectangle(GAME_WINDOW_WIDTH / 2, y, 530, 80, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true });
      const titleText = fitGameText(addGameText(this, GAME_WINDOW_WIDTH / 2, y - 12, title, {
        color: primary ? "#064832" : "#24443b", fontSize: 20, fontStyle: "bold",
      }).setOrigin(0.5), 490, 30);
      const subtitleText = fitGameText(addGameText(this, GAME_WINDOW_WIDTH / 2, y + 17, subtitle, {
        color: primary ? "#145d43" : "#61736c", fontSize: 12,
      }).setOrigin(0.5), 490, 22);
      gameOverOverlay.add([buttonArt, button, titleText, subtitleText]);
      button.on("pointerdown", action);
    };
    addGameOverButton(
      GAME_WINDOW_HEIGHT / 2 + 65,
      "점수 이어가기",
      "다음 판에 이어서",
      () => restartWithScoreChoice(true),
    );
    addGameOverButton(
      GAME_WINDOW_HEIGHT / 2 + 145,
      "새 게임",
      "점수 초기화",
      () => restartWithScoreChoice(false),
    );
    addGameOverButton(
      GAME_WINDOW_HEIGHT / 2 + 225,
      "로비로 나가기",
      "경기 마치기",
      () => {
        playSoundEffect("ui");
        system.stop();
        const room = this.onlineRoom;
        if (room) {
          if (room.isHost) void room.close(); else void room.leave();
          this.onlineRoom = null;
        }
        this.scene.start("Lobby");
      },
    );
    addPanel(sideX, 800, 148, 370);
    addGameText(this, sideX - 80, 610, "소리", {
      color: "#39483d", fontSize: 17, fontStyle: "bold",
    });

    const createSoundToggle = (
      y: number,
      label: string,
      setting: "bgmEnabled" | "sfxEnabled",
    ) => {
      const buttonBackground = this.add.graphics();
      const button = addGameText(this, sideX, y, "", {
          color: "#ffffff",
          fontSize: 14,
          fontStyle: "bold",
        })
        .setOrigin(0.5)
        .setPadding(12, 7)
        .setInteractive({ useHandCursor: true });
      const update = () => {
        const enabled = soundSettings[setting];
        button.setText(`${label}  ${enabled ? "켜짐 ●" : "꺼짐 ○"}`);
        buttonBackground.clear();
        buttonBackground.fillStyle(enabled ? 0x345640 : 0x899188, 1)
          .fillRoundedRect(sideX - 66, y - 16, 132, 32, 8);
      };
      button.on("pointerdown", () => {
        soundSettings[setting] = !soundSettings[setting];
        saveSoundSettings(soundSettings);
        update();
        if (setting === "bgmEnabled") updateBackgroundMusic();
        playSoundEffect("ui");
      });
      update();
    };

    createSoundToggle(655, "BGM", "bgmEnabled");
    createSoundToggle(705, "효과음", "sfxEnabled");

    const createVolumeSlider = (y: number, label: string, setting: "bgmVolume" | "sfxVolume") => {
      const centerX = sideX;
      const width = 124;
      const left = centerX - width / 2;
      const valueLabel = addGameText(this, centerX, y - 18, "", {
        color: "#73786f",
        fontSize: 13,
      }).setOrigin(0.5);
      const track = this.add.rectangle(centerX, y + 12, width, 8, 0xd8d8cf);
      const fill = this.add.rectangle(left, y + 12, 0, 8, 0x345640).setOrigin(0, 0.5);
      const knob = this.add.circle(left, y + 12, 8, 0x345640).setStrokeStyle(2, 0xffffff);
      const hitArea = this.add.rectangle(centerX, y + 12, width, 36, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true });
      const update = () => {
        const volume = soundSettings[setting];
        valueLabel.setText(`${label}: ${volume}%`);
        fill.width = width * volume / 100;
        knob.setX(left + width * volume / 100);
      };
      let dragging = false;
      const setVolume = (pointer: Phaser.Input.Pointer) => {
        soundSettings[setting] = Math.round(Math.max(0, Math.min(1, (pointer.x - left) / width)) * 100);
        saveSoundSettings(soundSettings);
        update();
        if (setting === "bgmVolume") updateBackgroundMusic();
      };
      const onMove = (pointer: Phaser.Input.Pointer) => {
        if (dragging) setVolume(pointer);
      };
      const onUp = () => { dragging = false; };
      hitArea.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
        dragging = true;
        setVolume(pointer);
        playSoundEffect("ui");
      });
      this.input.on("pointermove", onMove);
      this.input.on("pointerup", onUp);
      this.input.on("pointerupoutside", onUp);
      this.events.once("shutdown", () => {
        this.input.off("pointermove", onMove);
        this.input.off("pointerup", onUp);
        this.input.off("pointerupoutside", onUp);
      });
      track.setAlpha(0.9);
      update();
    };

    createVolumeSlider(770, "BGM", "bgmVolume");
    createVolumeSlider(840, "효과음", "sfxVolume");

    const lobbyButtonBackground = this.add.graphics();
    lobbyButtonBackground.fillStyle(0x345640, 1).fillRoundedRect(sideX - 66, 905, 132, 42, 8);
    addGameText(this, sideX, 926, "로비로 나가기", {
        color: "#fffaf0", fontSize: 15, fontStyle: "bold",
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true })
      .on("pointerdown", () => {
        playSoundEffect("ui");
        system.stop();
        if (this.onlineRoom) {
          const room = this.onlineRoom;
          if (room.isHost) void room.close(); else void room.leave();
          this.onlineRoom = null;
        }
        this.scene.start("Lobby");
      });

    addPanel(sideX, 548, 148, 48);
    addGameText(this, sideX, 548, "게임 방법", {
      color: "#315b54", fontSize: 13, fontStyle: "bold",
    }).setOrigin(0.5).setInteractive({ useHandCursor: true })
      .on("pointerdown", () => { playSoundEffect("ui"); openGameGuide(this); });

    addPanel(sideX, 390, 148, 200);
    addGameText(this, sideX, 310, "보유 아이템", {
      color: "#39483d", fontSize: 18, fontStyle: "bold",
    }).setOrigin(0.5);
    const itemHint = addGameText(this, sideX, 337, "현재 차례 플레이어", {
      color: "#73786f", fontSize: 10, align: "center", wordWrap: { width: 138 },
    }).setOrigin(0.5);
    const emptyItemsText = addGameText(this, sideX, 405, "보유 아이템 없음", {
      color: "#73786f", fontSize: 12, align: "center",
    }).setOrigin(0.5);
    const itemRows = new Map<GameItemType, {
      background: Phaser.GameObjects.NineSlice;
      icon: Phaser.GameObjects.Text;
      name: Phaser.GameObjects.Text;
      status: Phaser.GameObjects.Text;
      hitArea: Phaser.GameObjects.Rectangle;
    }>();
    const itemRowY: Record<GameItemType, number> = {
      "stability-lens": 363,
      "obstacle-kit": 411,
      "phase-shot": 459,
    };
    (Object.keys(GAME_ITEM_DETAILS) as GameItemType[]).forEach((type) => {
      const detail = GAME_ITEM_DETAILS[type];
      const y = itemRowY[type];
      const background = this.add.nineslice(sideX, y, "game-ui-panel", undefined, 132, 42, 12, 12, 12, 12)
        .setTint(0xf5faf7);
      const icon = addGameText(this, sideX - 48, y, detail.icon, {
        color: `#${detail.color.toString(16).padStart(6, "0")}`, fontSize: 20, fontStyle: "bold",
      }).setOrigin(0.5);
      const name = fitGameText(addGameText(this, sideX + 4, y - 7, detail.name, {
        color: "#25352d", fontSize: 11, fontStyle: "bold",
      }).setOrigin(0, 0.5), 88, 20);
      const status = fitGameText(addGameText(this, sideX + 4, y + 10, "보유 중", {
        color: "#73786f", fontSize: 9, align: "left",
      }).setOrigin(0, 0.5), 88, 16);
      const hitArea = this.add.rectangle(sideX, y, 132, 42, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: type !== "stability-lens" });
      hitArea.on("pointerdown", () => {
        if (type === "stability-lens" || !canUseCurrentTurn()) return;
        if (!system.getCurrentItems().includes(type)) return;
        playSoundEffect("ui");
        if (type === "obstacle-kit") {
          placementMode = !placementMode;
          armedItem = null;
          placementPreview.clear().setVisible(false);
        } else {
          armedItem = armedItem === type ? null : type;
          placementMode = false;
          placementPreview.clear().setVisible(false);
        }
        refreshItemHud();
      });
      itemRows.set(type, { background, icon, name, status, hitArea });
    });

    const canUseCurrentTurn = () => {
      const snapshot = system.getOnlineSnapshot();
      return snapshot.state === "wait_move" && !onlineDeparturePending &&
        !this.computerPlayerIds.includes(snapshot.turn) &&
        (!this.onlineRoom || this.onlinePlayerIds[snapshot.turn] === this.onlineRoom.playerId);
    };
    const cancelItemPlacement = () => {
      if (!placementMode) return;
      placementMode = false;
      placementPreview.clear().setVisible(false);
      refreshItemHud();
    };
    this.input.keyboard?.on("keydown-ESC", cancelItemPlacement);
    this.events.once("shutdown", () => this.input.keyboard?.off("keydown-ESC", cancelItemPlacement));
    refreshItemHud = () => {
      const items = system.getCurrentItems();
      const activeTurn = canUseCurrentTurn();
      const hasLens = system.hasCurrentStabilityLens();
      const lensRow = itemRows.get("stability-lens")!;
      lensRow.status.setText("방향 편차 절반 · 지속");
      lensRow.status.setColor(hasLens ? "#267c59" : "#73786f");
      lensRow.background.setTint(hasLens ? 0xdff3e9 : 0xf5faf7);
      lensRow.background.setVisible(hasLens);
      lensRow.icon.setVisible(hasLens);
      lensRow.name.setVisible(hasLens);
      lensRow.status.setVisible(hasLens);
      lensRow.hitArea.setVisible(hasLens);
      let visibleItems = hasLens ? 1 : 0;
      ( ["obstacle-kit", "phase-shot"] as const).forEach((type) => {
        const row = itemRows.get(type)!;
        const owned = items.includes(type);
        const selected = type === "obstacle-kit" ? placementMode : armedItem === type;
        if (owned) visibleItems += 1;
        row.status.setText(!owned
          ? type === "obstacle-kit" ? "설치 후 계속 유지" : "장애물 통과 · 1회"
          : !activeTurn ? "내 차례에 사용"
            : type === "obstacle-kit"
              ? selected ? "설치할 곳을 누르세요" : "눌러서 설치 위치 선택"
              : selected ? "선택됨 · 이번 샷" : "눌러서 이번 샷에 사용");
        row.status.setColor(selected ? "#176443" : owned ? "#315b54" : "#73786f");
        row.background.setTint(selected ? 0xd0f0df : owned ? 0xe8f3ee : 0xf5faf7);
        row.background.setVisible(owned);
        row.icon.setVisible(owned);
        row.name.setVisible(owned);
        row.status.setVisible(owned);
        row.hitArea.setVisible(owned);
      });
      emptyItemsText.setVisible(visibleItems === 0);
      itemHint.setText(placementMode
        ? "초록 표시가 뜨는 곳을 눌러 설치하세요"
        : armedItem === "phase-shot"
          ? "이번 샷은 장애물을 통과합니다"
          : activeTurn ? "아이템을 눌러 사용하세요" : "현재 차례 플레이어");
      itemHint.setColor(placementMode || armedItem ? "#267c59" : "#73786f");
    };

    addGameText(this,
        GAME_WINDOW_WIDTH / 2,
        boardY + GAME_HEIGHT + GAME_BOTTOM_MARGIN / 2,
        "하단 여백에 놓아도 발사됩니다",
        {
      color: "#73786f",
          fontSize: 18,
        },
      )
      .setOrigin(0.5);
    let dragOrigin: { x: number; y: number } | null = null;
    let lastPointer: { x: number; y: number } | null = null;
    let computerAnimating = false;
    let dragStartedAt = 0;
    const maxSpreadRadians = (43 * Math.PI) / 180;
    const accurateTimingThreshold = 0.32;
    const moderateTimingThreshold = 0.62;
    const timingCycleMs = 1800;
    const toBoardPoint = (pointer: { x: number; y: number }) => ({
      x: pointer.x - boardX,
      y: pointer.y - boardY,
    });

    const getTiming = (now: number, forcedSpread?: number) => {
      const phase = ((now - dragStartedAt) / timingCycleMs) * Math.PI * 2 - Math.PI / 2;
      const position = Math.sin(phase);
      const error = forcedSpread === undefined
        ? Math.abs(position)
        : Math.max(0, Math.min(1, (forcedSpread - (2 * Math.PI) / 180) / maxSpreadRadians));
      timingNeedle.setX((forcedSpread === undefined ? position : error) * 132);
      const accurate = error < accurateTimingThreshold;
      timingNeedle.setFillStyle(
          accurate ? 0x345640 : error < moderateTimingThreshold ? 0xe1c16d : 0xd97b6a,
      );
      timingCaption
        .setText(accurate ? "좋은 타이밍" : error < moderateTimingThreshold ? "조금 늦음" : "방향 편차 큼")
        .setColor(accurate ? "#345640" : error < moderateTimingThreshold ? "#a77a2f" : "#a45f4e");
      return {
        error,
        spread: forcedSpread ?? (2 * Math.PI) / 180 + error * maxSpreadRadians,
      };
    };

    const showDrag = (pointer: { x: number; y: number }, forcedSpread?: number) => {
      if (!dragOrigin) {
        return;
      }
      const point = toBoardPoint(pointer);
      const pullX = point.x - dragOrigin.x;
      const pullY = point.y - dragOrigin.y;
      pullLine.setTo(dragOrigin.x, dragOrigin.y, point.x, point.y);
      launchLine.setTo(dragOrigin.x, dragOrigin.y, dragOrigin.x - pullX, dragOrigin.y - pullY);
      const intendedAngle = Math.atan2(-pullY, -pullX);
      const { error, spread: timingSpread } = getTiming(performance.now(), forcedSpread);
      const spread = system.hasCurrentStabilityLens() ? timingSpread * 0.5 : timingSpread;
      const fanPoints = [{ x: dragOrigin.x, y: dragOrigin.y }];
      const fanRadius = 110;
      const fanSteps = 16;
      for (let step = 0; step <= fanSteps; step += 1) {
        const angle = intendedAngle - spread + (spread * 2 * step) / fanSteps;
        fanPoints.push({
          x: dragOrigin.x + Math.cos(angle) * fanRadius,
          y: dragOrigin.y + Math.sin(angle) * fanRadius,
        });
      }
      aimFan.clear();
      aimFan.fillStyle(
        error < accurateTimingThreshold ? 0x42d985 : error < moderateTimingThreshold ? 0xffc247 : 0xff5757,
        0.28,
      );
      aimFan.fillPoints(fanPoints, true);
    };

    const updateTimingPreview = () => {
      if (dragOrigin && lastPointer) showDrag(lastPointer);
    };
    this.events.on("update", updateTimingPreview);
    this.events.once("shutdown", () => this.events.off("update", updateTimingPreview));

    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      if (onlineDeparturePending) return;
      if (computerAnimating) return;
      if (this.computerPlayerIds.includes(system.getOnlineSnapshot().turn)) return;
      if (this.onlineRoom && this.onlinePlayerIds[system.getOnlineSnapshot().turn] !== this.onlineRoom.playerId) return;
      const point = toBoardPoint(pointer);
      if (placementMode) {
        if (point.x >= 0 && point.x <= GAME_WIDTH && point.y >= 0 && point.y <= GAME_HEIGHT) {
          if (system.placeObstacle(point.x, point.y)) {
            placementMode = false;
            placementPreview.clear().setVisible(false);
            refreshItemHud();
            if (this.onlineRoom) void this.onlineRoom.sendSnapshot(system.getOnlineSnapshot());
          }
        }
        return;
      }
      dragOrigin = system.getDraggableMarblePosition(point.x, point.y);
      if (!dragOrigin) {
        return;
      }
      dragStartedAt = performance.now();
      lastPointer = pointer;
      timingMeter.setVisible(true);
      aimFan.setVisible(true);
      pullLine.setVisible(true);
      launchLine.setVisible(true);
      showDrag(pointer);
    });

    this.input.on("pointermove", (pointer: Phaser.Input.Pointer) => {
      if (onlineDeparturePending) return;
      if (computerAnimating) return;
      if (placementMode) {
        const point = toBoardPoint(pointer);
        placementPreview.clear();
        if (point.x >= 0 && point.x <= GAME_WIDTH && point.y >= 0 && point.y <= GAME_HEIGHT) {
          placementPreview
            .fillStyle(system.canPlaceObstacle(point.x, point.y) ? 0x43df91 : 0xff665a, 0.72)
            .fillRoundedRect(point.x - 31 * GAME_SCALE, point.y - 8 * GAME_SCALE,
              62 * GAME_SCALE, 16 * GAME_SCALE, 6 * GAME_SCALE)
            .setVisible(true);
        } else {
          placementPreview.setVisible(false);
        }
        return;
      }
      if (pointer.isDown) {
        lastPointer = pointer;
        showDrag(pointer);
      }
    });

    const finishDrag = (pointer: Phaser.Input.Pointer) => {
      if (onlineDeparturePending) return;
      if (computerAnimating) return;
      if (!dragOrigin) {
        return;
      }
      const point = toBoardPoint(pointer);
      const launchX = dragOrigin.x - point.x;
      const launchY = dragOrigin.y - point.y;
      const { spread } = getTiming(performance.now());
      dragOrigin = null;
      lastPointer = null;
      pullLine.setVisible(false);
      launchLine.setVisible(false);
      aimFan.clear().setVisible(false);
      timingMeter.setVisible(false);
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
            phaseThroughMarbleIndex = usedItem === "phase-shot" ? system.getOnlineSnapshot().turn : null;
            if (system.launchMarble(launchX, launchY, spread, randomUnit, usedItem ?? undefined)) armedItem = null;
            refreshItemHud();
          } else this.onlineLocalShotPending = false;
        });
      } else {
        phaseThroughMarbleIndex = usedItem === "phase-shot" ? system.getOnlineSnapshot().turn : null;
        if (system.launchMarble(launchX, launchY, spread, Math.random(), usedItem ?? undefined)) armedItem = null;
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
      const usedItem = usePhaseShot ? "phase-shot" : undefined;

      computerAnimating = true;
      dragOrigin = origin;
      dragStartedAt = performance.now();
      timingMeter.setVisible(true);
      aimFan.setVisible(true);
      pullLine.setVisible(true);
      launchLine.setVisible(true);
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
          pullLine.setVisible(false);
          launchLine.setVisible(false);
          aimFan.clear().setVisible(false);
          timingMeter.setVisible(false);
          phaseThroughMarbleIndex = usedItem === "phase-shot" ? turn : null;
          system.launchMarble(shot.directionX, shot.directionY, shot.spreadRadians, shot.randomUnit, usedItem);
        },
      });
    };

    system.render();
  }

  private createMarbleTextures() {
    const create = (key: string, base: string, shadow: string, shine: string) => {
      if (this.textures.exists(key)) return;
      const texture = this.textures.createCanvas(key, 96, 96);
      if (!texture) return;
      const context = texture.getContext();
      const gradient = context.createRadialGradient(30, 25, 4, 48, 50, 48);
      gradient.addColorStop(0, shine);
      gradient.addColorStop(0.22, base);
      gradient.addColorStop(0.78, base);
      gradient.addColorStop(1, shadow);
      context.clearRect(0, 0, 96, 96);
      context.fillStyle = gradient;
      context.beginPath();
      context.arc(48, 48, 45, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "rgba(255,255,255,0.52)";
      context.beginPath();
      context.ellipse(34, 28, 13, 7, -0.55, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = "rgba(255,255,255,0.48)";
      context.lineWidth = 2;
      context.beginPath();
      context.arc(48, 48, 43, 0, Math.PI * 2);
      context.stroke();
      texture.refresh();
    };
    create("marble_red_polished", "#ff796c", "#a93442", "#fff1dc");
    create("marble_green_polished", "#54d0aa", "#16765f", "#f0fff1");
    this.marbleAppearances.forEach((appearance, playerIndex) => {
      const uploadedKey = appearance.kind === "custom"
        ? `uploaded-marble-${marbleAppearanceTextureId(appearance)}`
        : undefined;
      const customImage = uploadedKey && this.textures.exists(uploadedKey)
        ? this.textures.get(uploadedKey).getSourceImage() as CanvasImageSource
        : undefined;
      [false, true].forEach((isLion) => {
        const key = marbleTextureKey(playerIndex, appearance, isLion);
        if (this.textures.exists(key)) return;
        const artwork = createMarbleArtwork(appearance, isLion, customImage);
        const texture = this.textures.createCanvas(key, 96, 96);
        if (!texture) return;
        texture.getContext().drawImage(artwork, 0, 0);
        texture.refresh();
      });
    });
  }

  private createRoundedPlayerBoxBackground(sourceKey: string, playerIndex: number, width: number, height: number) {
    const textureKey = `player-box-background-card-${playerIndex}-${width}x${height}`;
    if (this.textures.exists(textureKey)) return textureKey;
    const texture = this.textures.createCanvas(textureKey, width * 2, height * 2);
    if (!texture) return sourceKey;
    const source = this.textures.get(sourceKey).getSourceImage() as HTMLImageElement;
    const context = texture.getContext();
    const targetWidth = width * 2;
    const targetHeight = height * 2;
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
    context.roundRect(0, 0, targetWidth, targetHeight, 24);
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

function obstacleTextureKey(kind: "fixed" | "corner" | "rotating" | undefined, variant: "small" | "square" | "large" | "narrow" | undefined) {
  if (kind === "corner") return variant === "large" ? "kenney-corner-large" : "kenney-corner-square";
  if (kind === "rotating") return variant === "large" ? "kenney-rotate-large" : "kenney-rotate-narrow";
  if (variant === "small") return "kenney-block-small";
  if (variant === "square") return "kenney-block-square";
  if (variant === "large") return "kenney-block-large";
  return "kenney-block";
}

const OBSTACLE_TINT = 0xcbbd99;
const OBSTACLE_SHADOW_TINT = 0x354039;

function randomObstacleSeed() {
  return (Math.random() * 0xffffffff) >>> 0;
}
