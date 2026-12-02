import { Scene } from "phaser";
import {
  GAME_BOTTOM_MARGIN,
  GAME_HEIGHT,
  GAME_TOP_MARGIN,
  GAME_WIDTH,
  GAME_WINDOW_HEIGHT,
  GAME_WINDOW_WIDTH,
} from "../../constants";
import { clearSavedProgress, System } from "../../system";
import type { AiDifficulty } from "../ai";
import { OnlineRoom, type OnlineRestartInfo, type OnlineShot } from "../online";
import { playSoundEffect, startBackgroundMusic, updateBackgroundMusic } from "../audio";
import { loadMarbleAppearance, loadObstaclesEnabled, loadSoundSettings, saveSoundSettings, type MarbleAppearance } from "../settings";
import { createMarbleArtwork, marbleAppearanceTextureId, marbleTextureKey } from "../marbleArtwork";
import type { PlayerProfile } from "../profile";
import { recordAccountGame } from "../records";

type GameLaunchData = {
  initialMapIndex?: number;
  initialPlayerCount?: number;
  resumeSavedGame?: boolean;
  initialScores?: number[];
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
  private manuallyEnded = false;
  private devEndQKey?: Phaser.Input.Keyboard.Key;
  private devEndWKey?: Phaser.Input.Keyboard.Key;
  private devEndHoldStartedAt: number | null = null;
  private requestEndGame: (() => void) | null = null;
  private onlineRoom: OnlineRoom | null = null;
  private onlinePlayerIds: string[] = [];
  private onlinePlayerProfiles: PlayerProfile[] = [];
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
    this.onlineRoom = data.onlineRoom ?? null;
    this.onlinePlayerIds = data.onlinePlayerIds ?? [];
    this.onlinePlayerProfiles = data.onlinePlayerProfiles ?? [];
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
    this.marbleAppearances.forEach((appearance) => {
      if (appearance.kind !== "custom") return;
      const key = `uploaded-marble-${marbleAppearanceTextureId(appearance)}`;
      if (!this.textures.exists(key)) this.load.image(key, appearance.dataUrl);
    });
  }

  create() {
    this.devEndQKey = this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.Q);
    this.devEndWKey = this.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.W);
    const soundSettings = loadSoundSettings();
    startBackgroundMusic();
    const boardX = (GAME_WINDOW_WIDTH - GAME_WIDTH) / 2;
    const boardY = GAME_TOP_MARGIN;
    this.add.rectangle(0, 0, GAME_WINDOW_WIDTH, GAME_WINDOW_HEIGHT, 0x101817).setOrigin(0);
    this.add.rectangle(0, 0, GAME_WINDOW_WIDTH, GAME_TOP_MARGIN - 8, 0x192522).setOrigin(0);
    const ambient = this.add.graphics();
    ambient.lineStyle(1, 0x8ca18d, 0.09);
    for (let index = 0; index < 5; index += 1) ambient.strokeCircle(1040, 260, 150 + index * 55);
    ambient.lineStyle(2, 0xc8d66c, 0.6).lineBetween(0, GAME_TOP_MARGIN - 8, GAME_WINDOW_WIDTH, GAME_TOP_MARGIN - 8);
    this.add.rectangle(boardX - 20, boardY - 4, GAME_WIDTH + 40, GAME_HEIGHT + 40, 0x080e0c, 0.75)
      .setOrigin(0).setStrokeStyle(2, 0x080e0c, 0.95);
    this.add.rectangle(boardX - 15, boardY - 13, GAME_WIDTH + 30, GAME_HEIGHT + 34, 0x1a2420)
      .setOrigin(0).setStrokeStyle(1, 0x65756b, 0.82);
    this.add.rectangle(boardX - 10, boardY - 10, GAME_WIDTH + 20, GAME_HEIGHT + 20, 0x26332d)
      .setOrigin(0).setStrokeStyle(2, 0xb7c28a, 0.62);
    this.createMarbleTextures();
    this.createHoleTexture();
    const board = this.add.container(boardX, boardY);
    const background = this.add
      .rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0xffffdd)
      .setOrigin(0)
      .setDepth(-100);
    const terrain = this.add.graphics().setDepth(-50);
    const descriptionText = this.add.text(16, 14, "", {
      color: "#f0f0e5",
      fontSize: 17,
      fontStyle: "bold",
      backgroundColor: "#192522",
      padding: { x: 12, y: 7 },
    }).setDepth(100);
    const addPanel = (x: number, y: number, width: number, height: number) => {
      const panel = this.add.graphics();
      panel.fillStyle(0x192522, 0.98).fillRoundedRect(x - width / 2, y - height / 2, width, height, 12);
      panel.lineStyle(1, 0x73847a, 0.68).strokeRoundedRect(x - width / 2, y - height / 2, width, height, 12);
      return panel;
    };
    const sideX = GAME_WINDOW_WIDTH - 90;
    addPanel(sideX, 390, 174, 220);
    this.add.text(sideX, 310, "샷", {
      color: "#cfdbd0", fontSize: 16, fontStyle: "bold",
    }).setOrigin(0.5);
    this.add.text(sideX - 66, 350, "당겨서 놓기\n반대 방향 발사\n\n파랑 · 당김\n초록 · 발사", {
      color: "#aab9af", fontSize: 13, lineSpacing: 7, wordWrap: { width: 140 },
    });
    const scorecardWidth = this.initialPlayerCount === 4 ? 210 : this.initialPlayerCount === 3 ? 230 : 250;
      const scorecardHeight = 78;
    const scorecardGap = 12;
    const scorecardStartX = (GAME_WINDOW_WIDTH - (this.initialPlayerCount * scorecardWidth + (this.initialPlayerCount - 1) * scorecardGap)) / 2;
    const scorecardY = 118;
    const scorecardBackgrounds: Phaser.GameObjects.Graphics[] = [];
    const scorecardNames: Phaser.GameObjects.Text[] = [];
    const scorecardScores: Phaser.GameObjects.Text[] = [];
    const scorecardStatuses: Phaser.GameObjects.Text[] = [];
    for (let i = 0; i < this.initialPlayerCount; i += 1) {
      const left = scorecardStartX + i * (scorecardWidth + scorecardGap);
      scorecardBackgrounds.push(this.add.graphics().setDepth(5));
      const aiNumber = this.computerPlayerIds.indexOf(i) + 1;
      const playerName = this.onlineRoom && this.onlinePlayerProfiles[i]
        ? `${this.onlinePlayerProfiles[i].avatar} ${this.onlinePlayerProfiles[i].name === "플레이어" ? `플레이어 ${i + 1}` : this.onlinePlayerProfiles[i].name.slice(0, 10)}`
        : this.computerPlayerIds.length === 0
        ? `플레이어 ${i + 1}`
        : i === 0 ? "나" : `컴퓨터 ${aiNumber}`;
      scorecardNames.push(this.add.text(left + 23, scorecardY - 14, playerName, {
        color: "#d7dfcf", fontSize: 14, fontStyle: "bold",
      }).setOrigin(0, 0.5).setDepth(6));
      scorecardScores.push(this.add.text(left + 23, scorecardY + 14, "0점", {
        color: "#f0efdf", fontSize: 22, fontStyle: "bold",
      }).setOrigin(0, 0.5).setDepth(6));
      scorecardStatuses.push(this.add.text(left + scorecardWidth - 13, scorecardY - 14, "대기", {
        color: "#a8b7a9", fontSize: 12, fontStyle: "bold",
      }).setOrigin(1, 0.5).setDepth(6));
    }
    const turnMarker = this.add.graphics().setDepth(3);
    const targetHoleMarker = this.add.graphics().setDepth(2);
    const targetHolePulse = this.add.circle(0, 0, 48)
      .setStrokeStyle(5, 0xd8e978, 0.98)
      .setDepth(2.5)
      .setVisible(false);
    this.tweens.add({
      targets: targetHolePulse,
      scale: { from: 0.8, to: 1.22 },
      alpha: { from: 1, to: 0.12 },
      duration: 1000,
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
    });
    const pullLine = this.add
      .line(0, 0, 0, 0, 0, 0, 0x2774d8, 0.85)
      .setVisible(false)
      .setDepth(4);
    pullLine.setLineWidth(8, 2);
    const launchLine = this.add
      .line(0, 0, 0, 0, 0, 0, 0x18a558, 0.9)
      .setVisible(false)
      .setDepth(4);
    launchLine.setLineWidth(8, 2);
    const aimFan = this.add.graphics().setVisible(false).setDepth(2.5);
    const timingMeter = this.add.container(GAME_WINDOW_WIDTH / 2, GAME_TOP_MARGIN - 42);
    const timingBack = this.add.rectangle(0, 0, 314, 54, 0x192522).setStrokeStyle(1, 0x73847a);
    const timingTrack = this.add.rectangle(0, 0, 280, 14, 0x45544b);
    const timingSweetSpot = this.add.rectangle(0, 0, 32, 24, 0xd4df72, 1);
    const timingNeedle = this.add.circle(-140, 0, 10, 0xd8e978).setStrokeStyle(2, 0xf0efdf);
    const timingCaption = this.add.text(0, -30, "타이밍", {
      color: "#e4e8d6",
      fontSize: 15,
      fontStyle: "bold",
      padding: { x: 8, y: 4 },
    }).setOrigin(0.5);
    timingMeter.add([timingBack, timingTrack, timingSweetSpot, timingNeedle, timingCaption]);
    timingMeter.setVisible(false);
    const gameOverOverlay = this.add.container(0, 0).setDepth(200).setVisible(false);
    gameOverOverlay.add([
      this.add.rectangle(GAME_WINDOW_WIDTH / 2, GAME_WINDOW_HEIGHT / 2, GAME_WINDOW_WIDTH, GAME_WINDOW_HEIGHT, 0x08110f, 0.78),
      this.add.graphics().fillStyle(0x080e0c, 0.7).fillRoundedRect(
        GAME_WINDOW_WIDTH / 2 - 330, GAME_WINDOW_HEIGHT / 2 - 248, 660, 520, 24,
      ),
      this.add.graphics().fillStyle(0x192522, 1)
        .fillRoundedRect(GAME_WINDOW_WIDTH / 2 - 325, GAME_WINDOW_HEIGHT / 2 - 258, 650, 510, 24)
        .lineStyle(2, 0xc8d66c, 1)
        .strokeRoundedRect(GAME_WINDOW_WIDTH / 2 - 325, GAME_WINDOW_HEIGHT / 2 - 258, 650, 510, 24),
      this.add.text(GAME_WINDOW_WIDTH / 2, GAME_WINDOW_HEIGHT / 2 - 190, "한 판 끝!", {
        color: "#eff0de", fontSize: 42, fontStyle: "bold",
      }).setOrigin(0.5),
    ]);
    const disconnectOverlay = this.add.container(0, 0).setDepth(300).setVisible(false);
    const disconnectMessage = this.add.text(GAME_WINDOW_WIDTH / 2, GAME_WINDOW_HEIGHT / 2, "", {
      color: "#eff0de", fontSize: 22, fontStyle: "bold", align: "center", lineSpacing: 12,
      wordWrap: { width: 540 },
    }).setOrigin(0.5);
    disconnectOverlay.add([
      this.add.rectangle(GAME_WINDOW_WIDTH / 2, GAME_WINDOW_HEIGHT / 2, GAME_WINDOW_WIDTH, GAME_WINDOW_HEIGHT, 0x08110f, 0.78),
      this.add.graphics().fillStyle(0x080e0c, 0.7).fillRoundedRect(
        GAME_WINDOW_WIDTH / 2 - 300, GAME_WINDOW_HEIGHT / 2 - 112, 600, 224, 22,
      ),
      this.add.graphics().fillStyle(0x192522, 1)
        .fillRoundedRect(GAME_WINDOW_WIDTH / 2 - 294, GAME_WINDOW_HEIGHT / 2 - 120, 588, 216, 22)
        .lineStyle(2, 0xc8d66c, 0.9)
        .strokeRoundedRect(GAME_WINDOW_WIDTH / 2 - 294, GAME_WINDOW_HEIGHT / 2 - 120, 588, 216, 22),
      disconnectMessage,
    ]);
    const gameOverSummary = this.add.text(GAME_WINDOW_WIDTH / 2, GAME_WINDOW_HEIGHT / 2 - 120, "마지막 구슬만 남았습니다.", {
      color: "#c0cbb8", fontSize: 19, align: "center", lineSpacing: 8, wordWrap: { width: 560 },
    }).setOrigin(0.5);
    gameOverOverlay.add(gameOverSummary);
    const gameOverMarbleImages: Phaser.GameObjects.Image[] = [];
    const gameOverMarbleNumbers: Phaser.GameObjects.Text[] = [];
    const gameOverScoreTexts: Phaser.GameObjects.Text[] = [];
    const gameOverCenterY = GAME_WINDOW_HEIGHT / 2;
    for (let i = 0; i < this.initialPlayerCount; i += 1) {
      const x = GAME_WINDOW_WIDTH / 2 + (i - (this.initialPlayerCount - 1) / 2) * 145;
      const y = gameOverCenterY - 48;
      const image = this.add.image(x, y, marbleTextureKey(i, this.marbleAppearances[i], false)).setDisplaySize(44, 44);
      const number = this.add.text(x, y - 1, `${i + 1}`, {
        color: "#ffffff", fontSize: 17, fontStyle: "bold", stroke: "#17313b", strokeThickness: 4,
      }).setOrigin(0.5);
      const score = this.add.text(x, gameOverCenterY - 8, "0점", {
        color: "#eff0de", fontSize: 20, fontStyle: "bold",
      }).setOrigin(0.5);
      gameOverMarbleImages.push(image);
      gameOverMarbleNumbers.push(number);
      gameOverScoreTexts.push(score);
    }
    gameOverOverlay.add([...gameOverMarbleImages, ...gameOverMarbleNumbers, ...gameOverScoreTexts]);
    const marbleImages: Phaser.GameObjects.Image[] = [];
    const marbleShadows: Phaser.GameObjects.Ellipse[] = [];
    const holeImages: Phaser.GameObjects.Image[] = [];
    const marbleLabelTexts: Phaser.GameObjects.Text[] = [];
    let renderedMapIndex = -1;

    board.add([background, terrain, pullLine, launchLine, aimFan, descriptionText, targetHoleMarker, targetHolePulse, turnMarker]);

    let previousState: "wait_move" | "moving" | "game_over" = "wait_move";
    let gameRecordSaved = false;
    let runComputerTurn: ((turn: number) => void) | null = null;
    let onlineDeparturePending = false;
    const system = new System(
      this.initialPlayerCount,
      (args) => {
        if (marbleImages.length === 0) {
          args.marbles.forEach((marble) => {
            marbleShadows.push(this.add.ellipse(0, 0, 31, 13, 0x07100d, 0.42).setDepth(0.4));
            marbleImages.push(this.add.image(0, 0, marbleTextureKey(marble.id, this.marbleAppearances[marble.id], marble.lion))
              .setDisplaySize(34, 34).setDepth(1));
            marbleLabelTexts.push(
              this.add
                .text(0, 0, "", {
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
            holeImages.push(this.add.image(hole.x, hole.y, "hole_polished").setDisplaySize(68, 68));
          });
          board.add([...holeImages, ...marbleShadows, ...marbleImages, ...marbleLabelTexts]);
        }

        if (renderedMapIndex !== args.mapIndex) {
          background.setFillStyle(args.map.backgroundColor);
          terrain.clear();
          terrain.fillStyle(0xe7eadc, 0.025);
          for (let row = 0; row < 26; row += 1) {
            if (row % 2 === 0) terrain.fillRect(0, row * 50, GAME_WIDTH, 24);
          }
          terrain.lineStyle(1, 0xf0efdf, 0.055);
          for (let row = 0; row < 26; row += 1) {
            terrain.lineBetween(20, row * 50, GAME_WIDTH - 20, row * 50);
          }
          terrain.fillStyle(args.map.obstacleColor, 1);
          terrain.lineStyle(4, args.map.obstacleHighlight, 1);
          if (args.obstaclesEnabled) {
            args.map.obstacles.forEach((obstacle) => {
              const x = obstacle.x - obstacle.width / 2;
              const y = obstacle.y - obstacle.height / 2;
              terrain.fillStyle(0x101613, 0.48);
              terrain.fillRoundedRect(x + 2, y + 8, obstacle.width, obstacle.height, 5);
              terrain.fillStyle(0x111a16, 0.72);
              terrain.fillRoundedRect(x, y + 4, obstacle.width, obstacle.height, 5);
              terrain.fillStyle(args.map.obstacleColor, 1);
              terrain.fillRoundedRect(x, y, obstacle.width, obstacle.height, 5);
              terrain.lineStyle(2, args.map.obstacleHighlight, 0.7);
              terrain.lineBetween(x + 7, y + 1, x + obstacle.width - 7, y + 1);
              terrain.lineStyle(1, 0x17211b, 0.72);
              terrain.strokeRoundedRect(x, y, obstacle.width, obstacle.height, 5);
              terrain.lineStyle(1, 0xffffff, 0.13);
              terrain.lineBetween(x + 6, y + obstacle.height - 2, x + obstacle.width - 6, y + obstacle.height - 2);
            });
          }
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
        }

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
          const left = scorecardStartX + i * (scorecardWidth + scorecardGap);
          const top = scorecardY - scorecardHeight / 2;
          const card = scorecardBackgrounds[i];
          card.clear();
          card.fillStyle(0x07110f, 0.34).fillRoundedRect(left + 2, top + 4, scorecardWidth, scorecardHeight, 14);
          card.fillStyle(active ? 0x344238 : 0x192522, 1).fillRoundedRect(left, top, scorecardWidth, scorecardHeight, 11);
          card.lineStyle(active ? 2 : 1, active ? 0xd4df72 : 0x586a60, 0.95)
            .strokeRoundedRect(left, top, scorecardWidth, scorecardHeight, 11);
          if (active) {
            card.fillStyle(0xd4df72, 1).fillRoundedRect(left + 9, top + 15, 4, 48, 2);
          }
          scorecardNames[i].setColor(active ? "#f1f0e4" : "#c2cec4").setAlpha(marble.alive ? 1 : 0.55);
          scorecardScores[i].setColor(active ? "#dce886" : "#f0efdf").setText(`${marble.score}점`).setAlpha(marble.alive ? 1 : 0.55);
          scorecardStatuses[i]
            .setText(!marble.alive ? "탈락" : active && isComputerTurn ? "컴퓨터 차례" : active ? "내 차례" : marble.lion ? "사자 구슬" : "대기")
            .setColor(!marble.alive ? "#849187" : active ? "#dce886" : "#9eaea0")
            .setAlpha(marble.alive ? 1 : 0.68);
        });
        gameOverSummary.setText(this.manuallyEnded ? "게임 종료" : "마지막 구슬만 남았습니다.");
        args.marbles.forEach((marble, i) => {
          gameOverMarbleImages[i]
            .setTexture(marbleTextureKey(marble.id, this.marbleAppearances[marble.id], marble.lion))
            .setAlpha(marble.alive ? 1 : 0.48);
          gameOverMarbleNumbers[i].setAlpha(marble.alive ? 1 : 0.7);
          gameOverScoreTexts[i].setText(`${marble.score}점`);
        });
        gameOverOverlay.setVisible(args.state === "game_over");
        holeImages.forEach((hole) => hole.setAlpha(0.42));
        targetHoleMarker.clear();
        targetHolePulse.setVisible(false);
        turnMarker.clear();
        args.marbles.forEach((marble, i) => {
          const myTurn = i === args.turn;
          if (myTurn) {
            const targetHole = !marble.lion ? holeImages[marble.hole] : undefined;
            if (targetHole) {
              targetHole.setAlpha(1);
              targetHolePulse.setPosition(targetHole.x, targetHole.y).setVisible(true);
              targetHoleMarker.lineStyle(12, 0xd8e978, 1);
              targetHoleMarker.strokeCircle(targetHole.x, targetHole.y, 36);
              targetHoleMarker.lineStyle(4, 0xffffff, 1);
              targetHoleMarker.strokeCircle(targetHole.x, targetHole.y, 45);
              // Four short ticks make the next destination stand out even on bright maps.
              targetHoleMarker.lineStyle(7, 0xd8e978, 1);
              for (let tick = 0; tick < 4; tick += 1) {
                const angle = tick * Math.PI / 2;
                const inner = 50;
                const outer = 58;
                targetHoleMarker.lineBetween(
                  targetHole.x + Math.cos(angle) * inner,
                  targetHole.y + Math.sin(angle) * inner,
                  targetHole.x + Math.cos(angle) * outer,
                  targetHole.y + Math.sin(angle) * outer,
                );
              }
            }
            // A bright double ring marks the marble that can be dragged now.
            turnMarker.fillStyle(0xd8e978, 0.24);
            turnMarker.fillCircle(marble.x, marble.y, 28);
            turnMarker.lineStyle(5, 0xd8e978, 1);
            turnMarker.strokeCircle(marble.x, marble.y, 29);
            turnMarker.lineStyle(2, 0xffffff, 0.95);
            turnMarker.strokeCircle(marble.x, marble.y, 35);
          }

          const image = marbleImages[i];
          marbleShadows[i].setPosition(marble.x + 2, marble.y + 9).setAlpha(marble.alive ? 0.48 : 0);
          image.setPosition(marble.x, marble.y);
          image.setTexture(marbleTextureKey(marble.id, this.marbleAppearances[marble.id], marble.lion));
          image.setAlpha(marble.alive ? 1 : 0);

          const label = marbleLabelTexts[i];
          label.setPosition(marble.x - 6, marble.y - 8);
          label.setText(`${marble.id + 1}`);
          label.setAlpha(marble.alive ? (myTurn ? 1 : 0.3) : 0);
        });
      },
      {
        initialMapIndex: this.initialMapIndex,
        resumeSavedGame: this.resumeSavedGame,
        initialScores: this.initialScores,
        obstaclesEnabled: this.onlineRoom ? this.onlineObstaclesEnabled : loadObstaclesEnabled(),
        persistProgress: !this.onlineRoom && this.computerPlayerIds.length === 0,
        onSoundEffect: playSoundEffect,
      },
    );
    if (this.onlineRoom) {
      const room = this.onlineRoom;
      let onlineDepartureHandled = false;
      let departureTimer: Phaser.Time.TimerEvent | null = null;
      const returnToLobby = (message: string, closeRoom: boolean) => {
        if (onlineDepartureHandled) return;
        onlineDepartureHandled = true;
        onlineDeparturePending = true;
        departureTimer?.remove(false);
        departureTimer = null;
        disconnectMessage.setText(message);
        disconnectOverlay.setVisible(true);
        this.time.delayedCall(1200, () => {
          if (this.onlineRoom !== room) return;
          system.stop();
          if (closeRoom && room.isHost) void room.close(); else void room.leave();
          this.onlineRoom = null;
          this.scene.start("Lobby");
        });
      };
      room.onShot((shot: OnlineShot) => {
        if (this.onlinePlayerIds[system.getOnlineSnapshot().turn] !== shot.playerId) return;
        if (shot.playerId === room.playerId) return;
        system.launchMarble(shot.directionX, shot.directionY, shot.spreadRadians, shot.randomUnit);
      });
      room.onSnapshot((snapshot) => { system.applyOnlineSnapshot(snapshot); });
      room.onClosed(() => {
        returnToLobby("방이 종료되었습니다.\n로비로 이동합니다.", false);
      });
      room.onPlayersChanged((players) => {
        const missingPlayerId = this.onlinePlayerIds.find(
          (playerId) => !players.some((player) => player.playerId === playerId),
        );
        if (!missingPlayerId) {
          if (departureTimer) {
            departureTimer.remove(false);
            departureTimer = null;
            onlineDeparturePending = false;
            disconnectOverlay.setVisible(false);
            system.render();
          }
          return;
        }
        if (onlineDepartureHandled || departureTimer) return;
        const missingPlayerNumber = this.onlinePlayerIds.indexOf(missingPlayerId) + 1;
        onlineDeparturePending = true;
        disconnectMessage.setText(`플레이어 ${missingPlayerNumber}의 연결이 끊겼습니다.\n6초 동안 재접속을 기다립니다…`);
        disconnectOverlay.setVisible(true);
        departureTimer = this.time.delayedCall(6000, () => {
          departureTimer = null;
          const stillMissing = !room.players.some((player) => player.playerId === missingPlayerId);
          if (!stillMissing) {
            onlineDeparturePending = false;
            disconnectOverlay.setVisible(false);
            system.render();
            return;
          }
          returnToLobby("참가자가 돌아오지 않아 게임을 종료합니다.\n로비로 이동합니다.", room.isHost);
        });
      });
    }
    this.requestEndGame = () => {
      if (this.onlineRoom && !this.onlineRoom.isHost) return;
      system.endGame();
      if (this.onlineRoom) void this.onlineRoom.sendSnapshot(system.getOnlineSnapshot());
    };
    const restartOnlineGame = (initialMapIndex: number, initialScores?: number[]) => {
      system.stop();
      this.scene.restart({
        initialMapIndex,
        initialPlayerCount: this.initialPlayerCount,
        initialScores,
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
      restartOnlineGame(info.initialMapIndex, info.initialScores);
    });
    const restartWithScoreChoice = (keepScores: boolean) => {
      if (this.onlineRoom && !this.onlineRoom.isHost) return;
      playSoundEffect("ui");
      const scores = keepScores ? system.getScores() : undefined;
      if (this.onlineRoom) {
        const info = { initialMapIndex: this.initialMapIndex, initialScores: scores };
        void this.onlineRoom.restartGame(info).then((sent) => {
          if (sent) restartOnlineGame(info.initialMapIndex, info.initialScores);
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
      const buttonArt = this.add.graphics();
      const buttonColor = title.includes("새 게임") ? 0x48666a : 0x718644;
      buttonArt.fillStyle(buttonColor, 1).fillRoundedRect(GAME_WINDOW_WIDTH / 2 - 265, y - 52, 530, 104, 18);
      buttonArt.lineStyle(1, 0xdce7a1, 0.72).strokeRoundedRect(GAME_WINDOW_WIDTH / 2 - 265, y - 52, 530, 104, 18);
      const button = this.add.rectangle(GAME_WINDOW_WIDTH / 2, y, 530, 104, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true });
      const titleText = this.add.text(GAME_WINDOW_WIDTH / 2, y - 15, title, {
        color: "#f2efdf", fontSize: 24, fontStyle: "bold",
      }).setOrigin(0.5);
      const subtitleText = this.add.text(GAME_WINDOW_WIDTH / 2, y + 23, subtitle, {
        color: "#d4dfce", fontSize: 15,
      }).setOrigin(0.5);
      gameOverOverlay.add([buttonArt, button, titleText, subtitleText]);
      button.on("pointerdown", action);
    };
    addGameOverButton(
      GAME_WINDOW_HEIGHT / 2 + 75,
      "점수 이어가기",
      "다음 판에 이어서",
      () => restartWithScoreChoice(true),
    );
    addGameOverButton(
      GAME_WINDOW_HEIGHT / 2 + 175,
      "새 게임",
      "점수 초기화",
      () => restartWithScoreChoice(false),
    );
    addPanel(sideX, 800, 174, 395);
    this.add.text(sideX - 80, 610, "소리", {
      color: "#d8dfcc", fontSize: 17, fontStyle: "bold",
    });

    const createSoundToggle = (
      y: number,
      label: string,
      setting: "bgmEnabled" | "sfxEnabled",
    ) => {
      const buttonBackground = this.add.graphics();
      const button = this.add
        .text(sideX, y, "", {
          color: "#fffaf0",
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
        buttonBackground.fillStyle(enabled ? 0x617b3b : 0x68736d, 1)
          .fillRoundedRect(sideX - 79, y - 17, 158, 34, 12);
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
      const width = 145;
      const left = centerX - width / 2;
      const valueLabel = this.add.text(centerX, y - 18, "", {
        color: "#bec8b8",
        fontSize: 13,
      }).setOrigin(0.5);
      const track = this.add.rectangle(centerX, y + 12, width, 8, 0x56665b);
      const fill = this.add.rectangle(left, y + 12, 0, 8, 0xc8d66c).setOrigin(0, 0.5);
      const knob = this.add.circle(left, y + 12, 9, 0xd8e978).setStrokeStyle(2, 0xf0efdf);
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
    lobbyButtonBackground.fillStyle(0x263d35, 1).fillRoundedRect(sideX - 76, 905, 152, 42, 12);
    this.add
      .text(sideX, 926, "로비로 나가기", {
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

    this.add
      .text(
        GAME_WINDOW_WIDTH / 2,
        boardY + GAME_HEIGHT + GAME_BOTTOM_MARGIN / 2,
        "하단 여백에 놓아도 발사됩니다",
        {
      color: "#aebdab",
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
          accurate ? 0xd8e978 : error < moderateTimingThreshold ? 0xe1c16d : 0xd97b6a,
      );
      timingCaption
        .setText(accurate ? "좋은 타이밍" : error < moderateTimingThreshold ? "조금 늦음" : "방향 편차 큼")
        .setColor(accurate ? "#d8e978" : error < moderateTimingThreshold ? "#e1c16d" : "#e69a87");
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
      const { error, spread } = getTiming(performance.now(), forcedSpread);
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
      if (this.onlineRoom) {
        const randomUnit = Math.random();
        const shot: OnlineShot = {
          playerId: this.onlineRoom.playerId,
          directionX: launchX,
          directionY: launchY,
          spreadRadians: spread,
          randomUnit,
        };
        this.onlineLocalShotPending = true;
        void this.onlineRoom.sendShot(shot).then((sent) => {
          if (sent) system.launchMarble(launchX, launchY, spread, randomUnit);
          else this.onlineLocalShotPending = false;
        });
      } else {
        system.launchMarble(launchX, launchY, spread);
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
      const shot = system.chooseAiShot(this.aiDifficulty);
      if (!origin || !shot) return;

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
          system.launchMarble(shot.directionX, shot.directionY, shot.spreadRadians, shot.randomUnit);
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

  private createHoleTexture() {
    const key = "hole_polished";
    if (this.textures.exists(key)) return;
    const texture = this.textures.createCanvas(key, 128, 128);
    if (!texture) return;
    const context = texture.getContext();
    context.clearRect(0, 0, 128, 128);
    context.fillStyle = "rgba(5,10,8,0.62)";
    context.beginPath();
    context.ellipse(64, 77, 49, 25, 0, 0, Math.PI * 2);
    context.fill();
    const rim = context.createRadialGradient(43, 34, 7, 64, 64, 63);
    rim.addColorStop(0, "#7c8973");
    rim.addColorStop(0.37, "#49574b");
    rim.addColorStop(0.47, "#c0b986");
    rim.addColorStop(0.54, "#7c805d");
    rim.addColorStop(0.65, "#34453a");
    rim.addColorStop(0.79, "#26352d");
    rim.addColorStop(0.91, "rgba(28,45,36,0.78)");
    rim.addColorStop(1, "rgba(28,45,36,0)");
    context.fillStyle = rim;
    context.beginPath();
    context.arc(64, 62, 62, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = "rgba(242,235,195,0.64)";
    context.lineWidth = 2.5;
    context.beginPath();
    context.ellipse(64, 64, 46, 38, 0, Math.PI * 1.12, Math.PI * 1.88);
    context.stroke();
    const opening = context.createRadialGradient(52, 47, 1, 64, 65, 43);
    opening.addColorStop(0, "#050807");
    opening.addColorStop(0.7, "#0b100e");
    opening.addColorStop(0.91, "#121a15");
    opening.addColorStop(1, "#26352c");
    context.fillStyle = opening;
    context.beginPath();
    context.ellipse(64, 64, 34, 28, 0, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = "rgba(245,241,214,0.72)";
    context.lineWidth = 2;
    context.beginPath();
    context.ellipse(64, 64, 35, 29, 0, Math.PI * 1.08, Math.PI * 1.92);
    context.stroke();
    texture.refresh();
  }
}
