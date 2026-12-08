import { Scene } from "phaser";
import { GAME_HEIGHT, GAME_WIDTH, GAME_WINDOW_HEIGHT, GAME_WINDOW_WIDTH } from "../../constants";
import { clearSavedProgress, hasSavedProgress } from "../../system";
import { SELECTABLE_MAPS, TUTORIAL_MAP_INDEX } from "../maps";
import type { AiDifficulty } from "../ai";
import {
  isOnlineConfigured,
  OnlineDirectory,
  OnlineRoom,
  type OnlinePlayer,
  type OnlineRoomListing,
  type OnlineRoomSettings,
  type OnlineStartInfo,
} from "../online";
import { playSoundEffect, startBackgroundMusic, updateBackgroundMusic } from "../audio";
import {
  ANIMAL_MARBLE_OPTIONS,
  loadMapSelection,
  loadMarbleAppearance,
  loadPlayerBoxImage,
  loadPlayerBoxBackgroundImage,
  loadObstaclesEnabled,
  loadSoundSettings,
  saveMarbleAppearance,
  savePlayerBoxImage,
  savePlayerBoxBackgroundImage,
  saveObstaclesEnabled,
  saveMapSelection,
  saveSoundSettings,
} from "../settings";
import { isGuestMode, isSignedIn, setGuestMode, setSignedIn, supabase } from "../supabaseClient";
import { loadSignedInPlayerProfile, saveSignedInPlayerProfile, type PlayerProfile } from "../profile";
import { loadPlayerRecords } from "../records";
import { deleteAccountUpload, loadAccountUploads, saveAccountBackgroundUpload, saveAccountMarbleAppearance } from "../appearanceSync";
import { PROFILE_BACKGROUNDS, presetBackgroundValue, resolveBoxBackground } from "../profileBackgrounds";
import {
  getFriendRecords,
  getFriends,
  getIncomingFriendRequests,
  getMyFriendCode,
  getMyUserId,
  type FriendSummary,
  removeFriend,
  respondToFriendRequest,
  sendFriendRequest,
} from "../friends";
import {
  addButton,
  addPanel,
  addScrim,
  addSlider,
  addText,
  attachViewportOverlay,
  ClayToggle,
  drawIcon,
  drawSavannaBackdrop,
  fitText,
  type ButtonOptions,
  type TextOptions,
} from "../uiKit";
import { PALETTE, PLAYER_COLORS, PLAYER_COLOR_SHADES, TYPE } from "../theme";
import { addLogo, addMascot, marblePreviewTexture } from "../brand";
import { openGameGuide } from "../gameGuide";
import { isTutorialDone, resetTutorial } from "../tutorial";
import { gameAlert, gameChoose, gameConfirm, gameCropImage, gameInviteFriends, gamePrompt } from "../dialogs";
import { InviteInbox, sendRoomInvite, type RoomInvite } from "../invites";
import type { PlayerRecords } from "../records";

const CX = GAME_WINDOW_WIDTH / 2;
const CONTENT_WIDTH = 940;
const MAP_TEXTURES = { moss: "map-bg-grass", stone: "map-bg-stone", sandstone: "map-bg-sandstone" } as const;

export class Lobby extends Scene {
  private viewObjects: Phaser.GameObjects.GameObject[] = [];
  private viewCleanups: Array<() => void> = [];
  private selectedMap = 0;
  private playerCount = 4;
  private playMode: "local" | "pve" = "local";
  private aiDifficulty: AiDifficulty = "normal";
  private marbleAppearance = loadMarbleAppearance();
  private playerBoxImage = loadPlayerBoxImage();
  private playerBoxBackgroundImage = loadPlayerBoxBackgroundImage();
  private playerProfile: PlayerProfile = { name: "플레이어", avatar: "🦁" };
  private customizationMessage = "";
  private obstaclesEnabled = true;
  private soundSettings = loadSoundSettings();
  private onlineRoom: OnlineRoom | null = null;
  private onlineMessage = "";
  private onlineDirectory: OnlineDirectory | null = null;
  private onlineListings: OnlineRoomListing[] = [];
  private onlineScreenActive = false;
  private onlineDirectoryConnecting = false;
  /** Signed-in account id, or null for guests. Friends and invites only work with an account. */
  private accountUserId: string | null = null;
  private inviteInbox: InviteInbox | null = null;
  /** Redraws the open friend page when rooms open or close. */
  private friendPageRefresh: (() => void) | null = null;
  private inWaitingRoom = false;

  constructor() {
    super("Lobby");
  }

  preload() {
    this.load.setPath("assets");
    this.load.image("map-bg-grass", "kenney/background_grass.png");
    this.load.image("map-bg-stone", "kenney/background_stone.png");
    this.load.image("map-bg-sandstone", "kenney/background_sandstone.png");
    this.load.image("map-hole", "kenney/hole.png");
  }

  create() {
    // Any match that brought us back here has already left its room.
    this.onlineRoom = null;
    this.selectedMap = loadMapSelection(SELECTABLE_MAPS.length);
    this.obstaclesEnabled = loadObstaclesEnabled();
    this.soundSettings = loadSoundSettings();
    this.marbleAppearance = loadMarbleAppearance();
    this.playerBoxImage = loadPlayerBoxImage();
    this.playerBoxBackgroundImage = loadPlayerBoxBackgroundImage();
    startBackgroundMusic("lobby");
    drawSavannaBackdrop(this, { sunY: 330 });
    this.showMenu();
    void this.linkAccount();
  }

  /**
   * Starts listening for friends' room invites for the signed-in account.
   * The Lobby scene object lives for the whole page, so this runs once per account.
   */
  private async linkAccount() {
    const userId = isGuestMode() ? null : await getMyUserId();
    if (userId === this.accountUserId && (this.inviteInbox || !userId)) return;
    this.accountUserId = userId;
    await this.inviteInbox?.disconnect();
    this.inviteInbox = null;
    if (this.onlineDirectory && this.onlineDirectory.userId !== userId && !this.onlineRoom) {
      void this.onlineDirectory.disconnect();
      this.onlineDirectory = null;
      this.onlineListings = [];
    }
    if (!userId) return;
    const inbox = new InviteInbox(userId, (invite) => this.receiveInvite(invite));
    this.inviteInbox = inbox;
    await inbox.connect();
  }

  /* ------------------------------------------------------------ helpers */

  private clearView() {
    this.onlineScreenActive = false;
    this.inWaitingRoom = false;
    this.friendPageRefresh = null;
    this.viewCleanups.forEach((cleanup) => cleanup());
    this.viewCleanups = [];
    this.tweens.killTweensOf(this.viewObjects);
    this.viewObjects.forEach((object) => object.destroy());
    this.viewObjects = [];
  }

  private keep<T extends Phaser.GameObjects.GameObject>(object: T): T {
    this.viewObjects.push(object);
    return object;
  }

  private text(x: number, y: number, content: string | string[], options: TextOptions = {}) {
    return this.keep(addText(this, x, y, content, options));
  }

  private button(x: number, y: number, width: number, height: number, label: string, action: () => void, options: ButtonOptions = {}) {
    return this.keep(addButton(this, x, y, width, height, label, action, { sound: () => playSoundEffect("ui"), ...options }));
  }

  private panel(x: number, y: number, width: number, height: number, options: Parameters<typeof addPanel>[5] = {}) {
    return this.keep(addPanel(this, x, y, width, height, options));
  }

  /** Shared sub-screen header: round back button + title ribbon. */
  private addHeader(title: string, back: () => void = () => this.showMenu()) {
    const ribbon = this.panel(CX + 50, 112, 720, 128, { fill: PALETTE.paper, radius: 64, depth: 10 });
    ribbon.setDepth(1);
    fitText(this.text(CX + 50, 106, title, { size: TYPE.h2, display: true }).setDepth(2), 600);
    this.button(100, 112, 132, 128, "", back, { tone: "neutral", icon: "back", iconSize: 56, radius: 64 }).setDepth(2);
  }

  private sectionLabel(y: number, label: string, hint?: string) {
    this.text(70, y, label, { size: TYPE.title, originX: 0 });
    if (hint) this.text(GAME_WINDOW_WIDTH - 70, y + 4, hint, { size: TYPE.small, bold: false, color: PALETTE.inkSoft, originX: 1 });
  }

  /* --------------------------------------------------------------- menu */

  private showMenu() {
    this.clearView();
    const mascot = addMascot(this, CX, 340, 250, { kind: "animal", animal: "lion" });
    this.keep(mascot.shadow);
    this.keep(mascot.marble);
    addLogo(this, CX, 600).forEach((object) => this.keep(object));

    const account = this.button(GAME_WINDOW_WIDTH - 150, 76, 250, 100, isGuestMode() ? "게스트" : "계정", async () => {
      const { data } = await supabase?.auth.getSession() ?? { data: { session: null } };
      if (data.session?.user) {
        const confirmed = await gameConfirm("이 기기에서 로그아웃할까요?", { title: "로그아웃", okLabel: "로그아웃" });
        if (!confirmed) return;
        await supabase?.auth.signOut();
        setGuestMode(false);
        setSignedIn(false);
        this.scene.start("Auth");
      } else {
        this.scene.start("Auth", { forceLogin: true });
      }
    }, { tone: "neutral", size: TYPE.small, icon: "profile", iconSize: 44, radius: 50 });
    if (supabase) {
      void supabase.auth.getSession().then(({ data }) => {
        if (!account.active) return;
        account.setText(data.session?.user ? "내 계정" : "게스트");
      });
    }

    // The very first solo match is the guided one against an easy computer.
    this.button(CX, 900, 860, 200, "혼자 플레이", () => (isTutorialDone() ? this.showStart() : this.startTutorial()), {
      tone: "primary", size: TYPE.h1, icon: "play", iconSize: 84, radius: 50,
    });
    this.button(CX, 1118, 860, 176, "온라인 대전", () => this.showOnline(), {
      tone: "secondary", size: TYPE.h2, icon: "globe", iconSize: 74, radius: 46,
    });
    this.button(CX - 218, 1316, 424, 152, "게임 방법", () => openGameGuide(this), {
      tone: "gold", size: TYPE.label, icon: "book", iconSize: 52,
    });
    this.button(CX + 218, 1316, 424, 152, "튜토리얼 다시 보기", () => {
      resetTutorial();
      this.startTutorial();
    }, { tone: "gold", size: TYPE.small });

    this.panel(CX, 1600, CONTENT_WIDTH, 230, { fill: PALETTE.cream, radius: 56 });
    const dock: Array<{ label: string; icon: "trophy" | "friends" | "profile" | "sound"; action: () => void }> = [
      { label: "기록", icon: "trophy", action: () => { void this.showPlayerRecords(); } },
      { label: "친구", icon: "friends", action: () => { void this.showFriends(); } },
      { label: "프로필", icon: "profile", action: () => { void this.showProfileCustomization(); } },
      { label: "설정", icon: "sound", action: () => this.showSound() },
    ];
    dock.forEach(({ label, icon, action }, index) => {
      this.button(CX - 330 + index * 220, 1592, 196, 176, label, action, {
        tone: "neutral", layout: "stack", icon, iconSize: 64, size: TYPE.label, radius: 36,
      });
    });
  }

  /* -------------------------------------------------------------- start */

  private showStart() {
    this.clearView();
    this.addHeader("혼자 플레이");
    const pve = this.playMode === "pve";
    const blockBottom = pve ? 990 : 760;
    this.panel(CX, (250 + blockBottom) / 2, CONTENT_WIDTH + 20, blockBottom - 250 + 60, { fill: PALETTE.cream, radius: 50, outline: null, depth: 0, alpha: 0.7 });

    this.sectionLabel(300, "플레이 방식");
    ([
      { mode: "local" as const, x: CX - 232, label: "함께 플레이", icon: "users" as const },
      { mode: "pve" as const, x: CX + 232, label: "컴퓨터 대전", icon: "robot" as const },
    ]).forEach(({ mode, x, label, icon }) => {
      const selected = this.playMode === mode;
      this.button(x, 410, 440, 130, label, () => { this.playMode = mode; this.showStart(); }, {
        tone: selected ? "primary" : "neutral", selected, icon, iconSize: 56, size: TYPE.title,
      });
    });

    this.sectionLabel(540, pve ? "전체 인원" : "플레이 인원", pve ? "나 포함" : undefined);
    for (let count = 2; count <= 4; count += 1) {
      const selected = count === this.playerCount;
      this.button(CX + (count - 3) * 306, 650, 280, 130, `${count}명`, () => { this.playerCount = count; this.showStart(); }, {
        tone: selected ? "primary" : "neutral", selected, size: TYPE.h2,
      });
    }

    if (pve) {
      this.sectionLabel(780, "컴퓨터 난이도");
      ([
        { value: "easy", label: "쉬움" },
        { value: "normal", label: "보통" },
        { value: "hard", label: "어려움" },
      ] as Array<{ value: AiDifficulty; label: string }>).forEach(({ value, label }, index) => {
        const selected = this.aiDifficulty === value;
        this.button(CX + (index - 1) * 306, 890, 280, 130, label, () => { this.aiDifficulty = value; this.showStart(); }, {
          tone: selected ? "secondary" : "neutral", selected, size: TYPE.title,
        });
      });
    }

    const map = SELECTABLE_MAPS[this.selectedMap];
    this.button(CX, blockBottom + 150, 860, 130, `맵 · ${map.name}  ·  ${this.obstaclesEnabled ? "방해물 있음" : "방해물 없음"}`, () => this.showMap(() => this.showStart()), {
      tone: "gold", icon: "map", iconSize: 54, size: TYPE.label,
    });

    if (pve) {
      this.button(CX, 1560, 860, 200, "게임 시작", () => {
        this.scene.start("Game", {
          initialMapIndex: this.selectedMap,
          initialPlayerCount: this.playerCount,
          marbleAppearances: this.getPlayerMarbleAppearances(this.playerCount),
          computerPlayerIds: Array.from({ length: this.playerCount - 1 }, (_, index) => index + 1),
          aiDifficulty: this.aiDifficulty,
        });
      }, { tone: "go", size: TYPE.h1, icon: "play", iconSize: 76, radius: 50 });
      return;
    }
    if (hasSavedProgress(this.playerCount)) {
      this.button(CX, 1400, 860, 180, "이어하기", () => {
        this.scene.start("Game", {
          resumeSavedGame: true,
          initialPlayerCount: this.playerCount,
          marbleAppearances: this.getPlayerMarbleAppearances(this.playerCount),
        });
      }, { tone: "go", size: TYPE.h1, icon: "play", iconSize: 72, radius: 46 });
      this.button(CX, 1610, 860, 140, "새 게임", () => this.showNewGameConfirm(), {
        tone: "neutral", size: TYPE.title,
      });
    } else {
      this.button(CX, 1560, 860, 200, "게임 시작", () => {
        this.scene.start("Game", {
          initialMapIndex: this.selectedMap,
          initialPlayerCount: this.playerCount,
          marbleAppearances: this.getPlayerMarbleAppearances(this.playerCount),
        });
      }, { tone: "go", size: TYPE.h1, icon: "play", iconSize: 76, radius: 50 });
    }
  }

  private showNewGameConfirm() {
    this.clearView();
    this.addHeader("새 게임", () => this.showStart());
    this.panel(CX, 760, CONTENT_WIDTH, 520, { fill: PALETTE.paper });
    const warning = this.keep(this.add.graphics());
    warning.fillStyle(PALETTE.red, 1).fillCircle(CX, 630, 70).lineStyle(5, PALETTE.ink, 0.92).strokeCircle(CX, 630, 70);
    this.text(CX, 626, "!", { size: TYPE.h1, color: PALETTE.white });
    this.text(CX, 770, "저장된 경기가 지워져요", { size: TYPE.h2 });
    this.text(CX, 850, `${this.playerCount}명 · ${SELECTABLE_MAPS[this.selectedMap].name} 맵으로 처음부터 시작합니다.`, {
      size: TYPE.body, bold: false, color: PALETTE.inkSoft, wrap: 820,
    });
    this.button(CX, 1240, 860, 170, "지우고 새 게임", () => {
      clearSavedProgress();
      this.scene.start("Game", {
        initialMapIndex: this.selectedMap,
        initialPlayerCount: this.playerCount,
        marbleAppearances: this.getPlayerMarbleAppearances(this.playerCount),
      });
    }, { tone: "danger", size: TYPE.h2 });
    this.button(CX, 1440, 860, 140, "취소", () => this.showStart(), { tone: "neutral", size: TYPE.title });
  }

  /* ---------------------------------------------------------------- map */

  private showMap(back: () => void = () => this.showMenu()) {
    this.clearView();
    this.addHeader("맵 선택", back);
    SELECTABLE_MAPS.forEach((map, index) => {
      const y = 400 + index * 330;
      const selected = index === this.selectedMap;
      const card = this.panel(CX, y, CONTENT_WIDTH, 300, {
        fill: selected ? PALETTE.sand : PALETTE.paper,
        shade: selected ? PALETTE.sunShade : PALETTE.creamShade,
        outline: PALETTE.ink,
        outlineWidth: selected ? 8 : 5,
      });
      const left = CX - CONTENT_WIDTH / 2 + 60;
      this.text(left, y - 60, map.name, { size: TYPE.h1, originX: 0 });
      this.text(left, y + 20, this.obstaclesEnabled ? `기본 방해물 ${map.obstacles.length}개 + 랜덤 배치` : "방해물 없이 플레이", {
        size: TYPE.small, bold: false, color: PALETTE.inkSoft, originX: 0,
      });
      if (selected) {
        const badge = this.keep(this.add.graphics());
        badge.fillStyle(PALETTE.grass, 1).fillRoundedRect(left, y + 62, 190, 64, 32).lineStyle(4, PALETTE.ink, 0.9).strokeRoundedRect(left, y + 62, 190, 64, 32);
        drawIcon(badge, "check", left + 40, y + 92, 34, PALETTE.white);
        this.text(left + 118, y + 92, "선택됨", { size: TYPE.small, color: PALETTE.white });
      }
      this.drawMapPreview(map, CX + 300, y - 5, 300, 236);
      const hit = this.keep(this.add.rectangle(CX, y, CONTENT_WIDTH, 300, 0xffffff, 0.001).setInteractive({ useHandCursor: true }));
      hit.on("pointerover", () => card.setFill(selected ? PALETTE.sand : PALETTE.cream));
      hit.on("pointerout", () => card.setFill(selected ? PALETTE.sand : PALETTE.paper));
      hit.on("pointerup", () => {
        playSoundEffect("ui");
        this.selectedMap = index;
        saveMapSelection(index);
        this.showMap(back);
      });
    });

    const toggleY = 1420;
    this.panel(CX, toggleY, CONTENT_WIDTH, 190, { fill: PALETTE.paper });
    this.text(CX - CONTENT_WIDTH / 2 + 60, toggleY - 34, "방해물", { size: TYPE.title, originX: 0 });
    this.text(CX - CONTENT_WIDTH / 2 + 60, toggleY + 24, "고정·모서리·회전 블록을 판 위에 놓아요", { size: TYPE.small, bold: false, color: PALETTE.inkSoft, originX: 0 });
    this.keep(new ClayToggle(this, CX + CONTENT_WIDTH / 2 - 130, toggleY - 6, this.obstaclesEnabled, (value) => {
      playSoundEffect("ui");
      this.obstaclesEnabled = value;
      saveObstaclesEnabled(value);
      this.time.delayedCall(180, () => this.showMap(back));
    }));
    this.button(CX, 1630, 860, 140, "확인", back, { tone: "primary", size: TYPE.title, icon: "check", iconSize: 48 });
  }

  /** Mini top-down view of a board: background, holes in order, base obstacles. */
  private drawMapPreview(map: (typeof SELECTABLE_MAPS)[number], x: number, y: number, width: number, height: number) {
    const scale = Math.min(width / GAME_WIDTH, height / GAME_HEIGHT) * 1.0;
    // Board is portrait; render it rotated a quarter turn so it fills the landscape slot.
    const boardW = GAME_HEIGHT * scale;
    const boardH = GAME_WIDTH * scale;
    const fit = Math.min(width / boardW, height / boardH);
    const s = scale * fit;
    const w = GAME_HEIGHT * s;
    const h = GAME_WIDTH * s;
    const frame = this.keep(this.add.graphics());
    frame.fillStyle(PALETTE.board, 1).fillRoundedRect(x - w / 2 - 12, y - h / 2 - 12, w + 24, h + 24, 22);
    frame.lineStyle(5, PALETTE.ink, 0.92).strokeRoundedRect(x - w / 2 - 12, y - h / 2 - 12, w + 24, h + 24, 22);
    this.keep(this.add.tileSprite(x, y, w, h, MAP_TEXTURES[map.obstacleMaterial]).setTileScale(0.7));
    const toPreview = (px: number, py: number) => ({ x: x - w / 2 + py * s, y: y + h / 2 - px * s });
    const g = this.keep(this.add.graphics());
    g.lineStyle(4, 0xffffff, 0.55);
    map.holes.forEach((hole, index) => {
      if (index === 0) return;
      const from = toPreview(map.holes[index - 1].x, map.holes[index - 1].y);
      const to = toPreview(hole.x, hole.y);
      g.lineBetween(from.x, from.y, to.x, to.y);
    });
    if (this.obstaclesEnabled) {
      map.obstacles.forEach((obstacle) => {
        const p = toPreview(obstacle.x, obstacle.y);
        const ow = obstacle.height * s;
        const oh = obstacle.width * s;
        g.fillStyle(0x3d2314, 0.85).fillRoundedRect(p.x - ow / 2, p.y - oh / 2, Math.max(6, ow), Math.max(6, oh), 3);
      });
    }
    map.holes.forEach((hole, index) => {
      const p = toPreview(hole.x, hole.y);
      g.fillStyle(0x1d120a, 1).fillCircle(p.x, p.y, 13);
      g.lineStyle(3, index === map.holes.length - 1 ? PALETTE.sun : 0xffffff, 1).strokeCircle(p.x, p.y, 13);
    });
  }

  /* -------------------------------------------------------------- sound */

  private showSound() {
    this.clearView();
    this.soundSettings = loadSoundSettings();
    this.addHeader("설정");
    this.addSoundControl(470, "배경음악", "잔잔한 사바나 BGM", "bgmEnabled", "bgmVolume");
    this.addSoundControl(860, "효과음", "충돌·홀인·버튼 소리", "sfxEnabled", "sfxVolume");
    this.button(CX, 1600, 860, 140, "확인", () => this.showMenu(), { tone: "primary", size: TYPE.title, icon: "check", iconSize: 48 });
  }

  private addSoundControl(
    y: number,
    label: string,
    description: string,
    enabledSetting: "bgmEnabled" | "sfxEnabled",
    volumeSetting: "bgmVolume" | "sfxVolume",
  ) {
    const left = CX - CONTENT_WIDTH / 2 + 60;
    this.panel(CX, y, CONTENT_WIDTH, 330, { fill: PALETTE.paper });
    this.text(left, y - 96, label, { size: TYPE.h2, originX: 0 });
    this.text(left, y - 36, description, { size: TYPE.small, bold: false, color: PALETTE.inkSoft, originX: 0 });
    const percent = this.text(CX + CONTENT_WIDTH / 2 - 60, y + 74, `${this.soundSettings[volumeSetting]}%`, { size: TYPE.title, originX: 1 });
    const slider = addSlider(this, CX - 70, y + 74, 620, this.soundSettings[volumeSetting], (value) => {
      this.soundSettings[volumeSetting] = value;
      saveSoundSettings(this.soundSettings);
      percent.setText(`${value}%`);
      if (volumeSetting === "bgmVolume") updateBackgroundMusic();
    }, { enabled: () => this.soundSettings[enabledSetting] });
    this.keep(slider.container);
    this.viewCleanups.push(slider.cleanup);
    this.keep(new ClayToggle(this, CX + CONTENT_WIDTH / 2 - 130, y - 72, this.soundSettings[enabledSetting], (value) => {
      this.soundSettings[enabledSetting] = value;
      saveSoundSettings(this.soundSettings);
      slider.redraw();
      if (enabledSetting === "bgmEnabled") updateBackgroundMusic();
      playSoundEffect("ui");
    }));
  }

  /* ------------------------------------------------------------ records */

  private async showPlayerRecords() {
    const records = await loadPlayerRecords();
    if (!records) {
      void gameAlert("기록은 로그인한 계정에 저장됩니다. 먼저 계정에 로그인해 주세요.");
      return;
    }
    const winRate = records.gamesPlayed === 0 ? 0 : Math.round((records.wins / records.gamesPlayed) * 100);
    this.clearView();
    this.addHeader("내 기록");
    const stats: Array<{ label: string; value: string; tone: number }> = [
      { label: "최고 점수", value: `${records.bestScore}점`, tone: PALETTE.sun },
      { label: "승률", value: `${winRate}%`, tone: PALETTE.grass },
      { label: "플레이", value: `${records.gamesPlayed}판`, tone: PALETTE.teal },
      { label: "승리", value: `${records.wins}번`, tone: PALETTE.orange },
    ];
    stats.forEach((stat, index) => {
      const x = CX + (index % 2 === 0 ? -236 : 236);
      const y = 470 + Math.floor(index / 2) * 360;
      this.panel(x, y, 450, 320, { fill: PALETTE.paper });
      const chip = this.keep(this.add.graphics());
      chip.fillStyle(stat.tone, 1).fillRoundedRect(x - 150, y - 120, 300, 70, 35).lineStyle(4, PALETTE.ink, 0.9).strokeRoundedRect(x - 150, y - 120, 300, 70, 35);
      this.text(x, y - 85, stat.label, { size: TYPE.label, color: stat.tone === PALETTE.sun ? PALETTE.ink : PALETTE.white });
      fitText(this.text(x, y + 30, stat.value, { size: TYPE.h1 }), 400);
    });
    this.button(CX, 1600, 860, 140, "확인", () => this.showMenu(), { tone: "primary", size: TYPE.title, icon: "check", iconSize: 48 });
  }

  /* ------------------------------------------------------------ friends */

  private async showFriends() {
    let code: string;
    let requests: Awaited<ReturnType<typeof getIncomingFriendRequests>>;
    let friends: Awaited<ReturnType<typeof getFriends>>;
    try {
      [code, requests, friends] = await Promise.all([
        getMyFriendCode(), getIncomingFriendRequests(), getFriends(),
      ]);
    } catch {
      void gameAlert("친구 기능은 로그인한 계정에서 사용할 수 있습니다. 로그인 상태와 데이터베이스 설정을 확인해 주세요.");
      return;
    }
    this.clearView();
    this.addHeader("친구");
    this.panel(CX, 420, CONTENT_WIDTH, 330, { fill: PALETTE.paper });
    this.text(CX, 320, "내 친구 코드", { size: TYPE.label, color: PALETTE.inkSoft });
    const codeBox = this.keep(this.add.graphics());
    codeBox.fillStyle(PALETTE.sand, 1).fillRoundedRect(CX - 330, 352, 660, 104, 26).lineStyle(4, PALETTE.ink, 0.6).strokeRoundedRect(CX - 330, 352, 660, 104, 26);
    fitText(this.text(CX, 404, code, { size: TYPE.h1 }), 620);
    this.button(CX, 530, 420, 104, "코드 복사", () => {
      if (!navigator.clipboard) {
        void gameAlert(`친구 코드: ${code}`);
        return;
      }
      void navigator.clipboard.writeText(code)
        .then(() => gameAlert("친구 코드를 복사했습니다."))
        .catch(() => gameAlert(`친구 코드: ${code}`));
    }, { tone: "secondary", icon: "copy", iconSize: 46, size: TYPE.label });

    const actions: Array<{ title: string; icon: "plus" | "friends" | "users" | "close"; tone?: "danger"; action: () => void }> = [
      { title: "친구 코드로 추가", icon: "plus", action: () => { void this.addFriendByCode(); } },
      { title: `받은 요청 ${requests.length}개`, icon: "friends", action: () => { void this.handleFriendRequests(); } },
      { title: `친구 목록 ${friends.length}명`, icon: "users", action: () => { void this.showFriendList(); } },
      { title: "친구 삭제", icon: "close", action: () => { void this.deleteFriend(); } },
    ];
    actions.forEach((item, index) => {
      this.button(CX, 790 + index * 200, 860, 170, item.title, item.action, {
        tone: index === 0 ? "primary" : "neutral", icon: item.icon, iconSize: 60, size: TYPE.title,
      });
    });
  }

  private async addFriendByCode() {
    const code = await gamePrompt("", {
      title: "친구 추가", placeholder: "예: AB12CD34EF", maxLength: 10, okLabel: "요청 보내기",
    });
    if (code === null || !code.trim()) return;
    try {
      await sendFriendRequest(code.trim());
      void gameAlert("친구 요청을 보냈어요. 상대가 수락하면 목록에 나타나요.", "요청 완료");
      await this.showFriends();
    } catch (error) {
      void gameAlert(error instanceof Error ? error.message : "친구 요청을 보내지 못했습니다.", "요청 실패");
    }
  }

  private async handleFriendRequests() {
    try {
      const requests = await getIncomingFriendRequests();
      if (requests.length === 0) {
        void gameAlert("받은 친구 요청이 없어요.", "받은 요청");
        return;
      }
      const selected = await gameChoose("받은 요청", requests.map((request) => ({
        label: `${request.avatar} ${request.display_name}`, sub: request.friend_code,
      })));
      if (selected === null) return;
      const request = requests[selected];
      const answer = await gameChoose(`${request.avatar} ${request.display_name}`, [
        { label: "수락하기", tone: "primary" },
        { label: "거절하기", tone: "danger" },
      ], { message: "친구 요청을 수락할까요?", cancelLabel: "나중에" });
      if (answer === null) return;
      const accepted = answer === 0;
      await respondToFriendRequest(request.request_id, accepted);
      void gameAlert(accepted ? "친구로 추가했어요!" : "친구 요청을 거절했어요.", accepted ? "친구 추가" : "거절 완료");
      await this.showFriends();
    } catch (error) {
      void gameAlert(error instanceof Error ? error.message : "친구 요청을 처리하지 못했습니다.", "오류");
    }
  }

  private async showFriendList() {
    let friends: FriendSummary[];
    try {
      friends = await getFriends();
    } catch (error) {
      void gameAlert(error instanceof Error ? error.message : "친구 목록을 불러오지 못했습니다.", "오류");
      return;
    }
    if (friends.length === 0) {
      void gameAlert("아직 등록된 친구가 없어요. 친구 코드로 요청을 보내 보세요.", "친구 목록");
      return;
    }
    // Room status comes from the online room list, so connect to it in the background.
    void this.connectOnlineDirectory();
    const selected = await gameChoose("친구 목록", friends.map((friend) => {
      const room = this.onlineDirectory?.findUserRoom(friend.friend_id);
      return {
        label: `${friend.avatar} ${friend.display_name}`,
        sub: room ? `🟢 '${room.listing.title}' 방에 있어요` : undefined,
      };
    }));
    if (selected === null) return;
    await this.showFriendPage(friends[selected]);
  }

  /** One friend's records, plus the waiting room they are in so you can jump straight in. */
  private async showFriendPage(friend: FriendSummary) {
    this.clearView();
    this.addHeader("친구 정보", () => { void this.showFriends(); });

    this.panel(CX, 340, CONTENT_WIDTH, 220, { fill: PALETTE.paper });
    this.text(CX - CONTENT_WIDTH / 2 + 110, 340, friend.avatar, { size: TYPE.h1 });
    fitText(this.text(CX - CONTENT_WIDTH / 2 + 200, 310, friend.display_name, { size: TYPE.h2, originX: 0 }), 640);
    this.text(CX - CONTENT_WIDTH / 2 + 200, 378, `친구 코드 ${friend.friend_code}`, { size: TYPE.small, bold: false, color: PALETTE.inkSoft, originX: 0 });

    this.sectionLabel(520, "기록");
    const loading = this.text(CX, 760, "기록을 불러오는 중…", { size: TYPE.body, color: PALETTE.inkSoft });
    const drawRecords = (records: PlayerRecords | null) => {
      if (!loading.active) return;
      loading.destroy();
      if (!records) {
        this.panel(CX, 760, CONTENT_WIDTH, 300, { fill: PALETTE.paper });
        this.text(CX, 760, "친구의 기록을 불러오지 못했어요.\n잠시 후 다시 열어 보세요.", { size: TYPE.body, color: PALETTE.inkSoft, wrap: 840 });
        return;
      }
      const winRate = records.gamesPlayed === 0 ? 0 : Math.round((records.wins / records.gamesPlayed) * 100);
      const stats: Array<{ label: string; value: string; tone: number }> = [
        { label: "최고 점수", value: `${records.bestScore}점`, tone: PALETTE.sun },
        { label: "승률", value: `${winRate}%`, tone: PALETTE.grass },
        { label: "플레이", value: `${records.gamesPlayed}판`, tone: PALETTE.teal },
        { label: "승리", value: `${records.wins}번`, tone: PALETTE.orange },
      ];
      stats.forEach((stat, index) => {
        const x = CX + (index % 2 === 0 ? -236 : 236);
        const y = 680 + Math.floor(index / 2) * 250;
        this.panel(x, y, 450, 220, { fill: PALETTE.paper });
        const chip = this.keep(this.add.graphics());
        chip.fillStyle(stat.tone, 1).fillRoundedRect(x - 130, y - 86, 260, 60, 30).lineStyle(4, PALETTE.ink, 0.9).strokeRoundedRect(x - 130, y - 86, 260, 60, 30);
        this.text(x, y - 56, stat.label, { size: TYPE.label, color: stat.tone === PALETTE.sun ? PALETTE.ink : PALETTE.white });
        fitText(this.text(x, y + 36, stat.value, { size: TYPE.h1 }), 400);
      });
    };
    getFriendRecords(friend.friend_id).then(drawRecords, () => drawRecords(null));

    this.sectionLabel(1060, "친구의 방");
    let roomObjects: Phaser.GameObjects.GameObject[] = [];
    const drawRoom = () => {
      roomObjects.forEach((object) => object.destroy());
      roomObjects = [];
      const directory = this.onlineDirectory;
      const found = directory?.findUserRoom(friend.friend_id) ?? null;
      const add = <T extends Phaser.GameObjects.GameObject>(object: T) => { roomObjects.push(object); return object; };
      add(addPanel(this, CX, 1290, CONTENT_WIDTH, 380, { fill: found ? PALETTE.paper : PALETTE.cream, radius: 44 }));
      if (!directory) {
        add(addText(this, CX, 1290, this.onlineDirectoryConnecting ? "방 목록을 확인하는 중…" : "온라인에 연결하지 못해 방을 확인할 수 없어요.", {
          size: TYPE.body, color: PALETTE.inkSoft, wrap: 840,
        }));
        return;
      }
      if (!found) {
        add(addText(this, CX, 1290, "지금 들어갈 수 있는 방이 없어요", { size: TYPE.title, color: PALETTE.inkSoft }));
        return;
      }
      const { listing, isHost } = found;
      const full = listing.playerCount >= 4;
      const left = CX - CONTENT_WIDTH / 2 + 50;
      const chip = add(this.add.graphics());
      chip.fillStyle(isHost ? PALETTE.sun : PALETTE.teal, 1).fillRoundedRect(left, 1132, 240, 58, 29)
        .lineStyle(4, PALETTE.ink, 0.9).strokeRoundedRect(left, 1132, 240, 58, 29);
      add(addText(this, left + 120, 1161, isHost ? "친구가 만든 방" : "친구가 참가한 방", { size: TYPE.small, color: isHost ? PALETTE.ink : PALETTE.white }));
      add(addText(this, CX + CONTENT_WIDTH / 2 - 50, 1161, `${listing.playerCount}/4`, { size: TYPE.label, color: PALETTE.tealShade, originX: 1 }));
      add(fitText(addText(this, left, 1236, `${listing.hasPassword ? "🔒 " : ""}${listing.title}`, { size: TYPE.title, originX: 0 }), 840));
      add(addText(this, left, 1296, this.describeRoomSettings(listing.settings), { size: TYPE.small, bold: false, color: PALETTE.inkSoft, originX: 0 }));
      add(addButton(this, CX, 1400, 840, 120, full ? "방이 가득 찼어요" : "이 방에 들어가기", () => {
        this.onlineMessage = "";
        void this.joinOnlineRoom(listing);
      }, { tone: "go", icon: "play", iconSize: 48, size: TYPE.title, sound: () => playSoundEffect("ui") })).setEnabled(!full);
    };
    this.viewCleanups.push(() => roomObjects.forEach((object) => object.destroy()));
    this.friendPageRefresh = drawRoom;
    drawRoom();
    if (!this.onlineDirectory) {
      await this.connectOnlineDirectory();
      if (this.friendPageRefresh === drawRoom) drawRoom();
    }
  }

  private async deleteFriend() {
    try {
      const friends = await getFriends();
      if (friends.length === 0) {
        void gameAlert("삭제할 친구가 없어요.", "친구 삭제");
        return;
      }
      const selected = await gameChoose("친구 삭제", friends.map((friend) => ({
        label: `${friend.avatar} ${friend.display_name}`, sub: friend.friend_code,
      })), { cancelLabel: "취소" });
      if (selected === null) return;
      const friend = friends[selected];
      const confirmed = await gameConfirm(`${friend.display_name}님을 친구 목록에서 삭제할까요?`, {
        title: "친구 삭제", okLabel: "삭제", danger: true,
      });
      if (!confirmed) return;
      await removeFriend(friend.friend_id);
      void gameAlert("친구를 삭제했어요.", "삭제 완료");
      await this.showFriends();
    } catch (error) {
      void gameAlert(error instanceof Error ? error.message : "친구를 삭제하지 못했습니다.", "오류");
    }
  }

  /* ------------------------------------------------------------ profile */

  private async editPlayerProfile() {
    const profile = await loadSignedInPlayerProfile();
    if (!profile) {
      void gameAlert("프로필은 로그인한 계정에 저장됩니다. 먼저 계정에 로그인해 주세요.");
      return;
    }
    const name = await gamePrompt("온라인 대기실과 점수판에 표시할 이름이에요. (최대 16자)", {
      title: "닉네임 바꾸기", value: profile.name, maxLength: 16, okLabel: "저장",
    });
    if (name === null) return;
    const normalizedName = name.trim().slice(0, 16);
    if (!normalizedName) {
      void gameAlert("이름을 한 글자 이상 입력해 주세요.");
      return;
    }
    // The profile picture is the player's marble, so the name is all this changes.
    const updatedProfile = {
      name: normalizedName,
      avatar: profile.avatar,
      boxImage: profile.boxImage,
      boxBackgroundImage: profile.boxBackgroundImage,
    };
    const saved = await saveSignedInPlayerProfile(updatedProfile);
    if (saved) this.playerProfile = updatedProfile;
    void gameAlert(saved
      ? `닉네임을 "${normalizedName}"(으)로 바꿨어요.`
      : "프로필을 저장하지 못했습니다. 인터넷 연결을 확인해 주세요.");
    if (saved) void this.showProfileCustomization();
  }

  private async showProfileCustomization() {
    this.clearView();
    this.marbleAppearance = loadMarbleAppearance();
    this.playerBoxImage = loadPlayerBoxImage();
    this.playerBoxBackgroundImage = loadPlayerBoxBackgroundImage();
    const signedInProfile = await loadSignedInPlayerProfile();
    if (signedInProfile) {
      this.playerProfile = signedInProfile;
      if (signedInProfile.boxImage) this.playerBoxImage = signedInProfile.boxImage;
      if (signedInProfile.boxBackgroundImage) this.playerBoxBackgroundImage = signedInProfile.boxBackgroundImage;
      else this.playerBoxBackgroundImage = loadPlayerBoxBackgroundImage();
    } else {
      this.playerProfile = {
        ...this.playerProfile,
        boxImage: this.playerBoxImage ?? undefined,
        boxBackgroundImage: this.playerBoxBackgroundImage ?? undefined,
      };
    }
    this.addHeader("프로필 꾸미기");
    // Guests keep the default marble and scorecard; everything else unlocks with an account.
    const unlocked = isSignedIn();

    // Big live preview of the in-game scorecard: the round badge is the player's marble.
    const cardX = CX;
    const cardY = 470;
    const cardW = CONTENT_WIDTH;
    const cardH = 380;
    const locked = () => { void this.askLoginForCustomization(); };
    const scorecard = this.panel(cardX, cardY, cardW, cardH, { fill: PLAYER_COLORS[0], shade: PLAYER_COLOR_SHADES[0], radius: 72 });
    if (this.playerBoxBackgroundImage) {
      this.keep(this.add.image(cardX, cardY - 7, this.getPlayerBoxBackgroundPreviewTexture(this.playerBoxBackgroundImage, cardW - 14, cardH - 28, 64))
        .setDisplaySize(cardW - 14, cardH - 28).setAlpha(0.9));
    }
    this.keep(this.add.rectangle(cardX, cardY, cardW, cardH, 0x000000, 0.001)
      .setInteractive({ useHandCursor: true })
      .on("pointerup", () => { playSoundEffect("ui"); if (unlocked) void this.chooseProfileChange(); else locked(); }));
    scorecard.setDepth(0);
    const avatarX = cardX - cardW / 2 + 190;
    this.keep(this.add.circle(avatarX, cardY - 7, 132, PALETTE.white).setStrokeStyle(9, PALETTE.ink, 0.92));
    const marble = this.keep(this.add.image(avatarX, cardY - 7, marblePreviewTexture(this, this.marbleAppearance))
      .setDisplaySize(248, 248).setInteractive({ useHandCursor: true }));
    marble.on("pointerup", () => { playSoundEffect("ui"); if (unlocked) void this.showMarblePicker(); else locked(); });
    fitText(this.text(avatarX + 170, cardY - 80, this.playerProfile.name || "플레이어", {
      size: TYPE.title, color: PALETTE.white, stroke: PALETTE.ink, strokeWidth: 10, originX: 0,
    }), 470);
    this.text(avatarX + 170, cardY + 50, "120점", { size: TYPE.h1, color: PALETTE.white, stroke: PALETTE.ink, strokeWidth: 12, originX: 0, display: true });

    // Main controls, 2 x 2 under the card.
    const buttonW = (CONTENT_WIDTH - 30) / 2;
    const leftX = CX - (buttonW + 30) / 2;
    const rightX = CX + (buttonW + 30) / 2;
    const guard = (action: () => void) => () => { if (unlocked) action(); else locked(); };
    this.button(leftX, 790, buttonW, 140, "구슬", guard(() => { void this.showMarblePicker(); }), {
      tone: "neutral", icon: "marble", iconSize: 48, size: TYPE.label,
    });
    this.button(rightX, 790, buttonW, 140, "닉네임", guard(() => { void this.editPlayerProfile(); }), {
      tone: "neutral", icon: "profile", iconSize: 48, size: TYPE.label,
    });
    this.button(leftX, 955, buttonW, 140, "배경", guard(() => { void this.showBackgroundPicker(); }), {
      tone: "neutral", icon: "map", iconSize: 48, size: TYPE.label,
    });
    this.button(rightX, 955, buttonW, 140, "기본으로 되돌리기", guard(() => { void this.resetProfileImages(); }), {
      tone: "neutral", size: TYPE.label,
    });

    if (this.customizationMessage) {
      fitText(this.text(CX, 1110, this.customizationMessage, { size: TYPE.small, color: PALETTE.redShade, wrap: 900 }), 940, 110);
    }
    if (!unlocked) {
      if (!this.customizationMessage) {
        fitText(this.text(CX, 1110, ["게스트는 기본 사자 구슬과 기본 배경만 쓸 수 있어요.", "로그인하면 모든 구슬과 사진 꾸미기가 열려요."], {
          size: TYPE.small, bold: false, color: PALETTE.inkSoft, wrap: 900, align: "center",
        }), 940, 110);
      }
      this.button(CX, 1260, 860, 130, "로그인하고 꾸미기", () => { this.scene.start("Auth", { forceLogin: true }); }, {
        tone: "primary", icon: "lock", iconSize: 48, size: TYPE.label,
      });
    }
  }

  /** The profile card's own tap: pick which part of the profile to change. */
  private async chooseProfileChange() {
    const choice = await gameChoose("프로필 바꾸기", [
      { label: "닉네임" },
      { label: "박스 배경" },
    ], { message: "무엇을 바꿀까요?", cancelLabel: "취소" });
    if (choice === 0) void this.editPlayerProfile();
    else if (choice === 1) void this.showBackgroundPicker();
  }

  /* ------------------------------------------------------------ pickers */

  /** In-canvas window with a grid of choices. Picking a tile closes it. */
  private openPicker(title: string, columns: number, tileWidth: number, tileHeight: number, tiles: Array<{
    label: string;
    selected: boolean;
    draw: (x: number, y: number, add: <T extends Phaser.GameObjects.GameObject>(object: T) => T) => void;
    pick: () => void;
    /** Only uploaded pictures can be removed; built-in choices leave this out. */
    remove?: () => void;
  }>) {
    const objects: Phaser.GameObjects.GameObject[] = [];
    const add = <T extends Phaser.GameObjects.GameObject>(object: T): T => {
      objects.push(this.keep(object));
      (object as unknown as { setDepth?: (depth: number) => void }).setDepth?.(60);
      return object;
    };
    const close = () => objects.forEach((object) => object.destroy());
    const gap = 24;
    const rows = Math.ceil(tiles.length / columns);
    const gridWidth = columns * tileWidth + (columns - 1) * gap;
    const gridHeight = rows * tileHeight + (rows - 1) * gap;
    const panelHeight = gridHeight + 330;
    const panelY = GAME_WINDOW_HEIGHT / 2;
    const top = panelY - panelHeight / 2;
    add(addScrim(this, 0.6));
    add(addPanel(this, CX, panelY, CONTENT_WIDTH, panelHeight, { fill: PALETTE.paper, radius: 56 }));
    add(addText(this, CX, top + 80, title, { size: TYPE.h2, display: true }));
    tiles.forEach((tile, index) => {
      const x = CX - gridWidth / 2 + tileWidth / 2 + (index % columns) * (tileWidth + gap);
      const y = top + 160 + tileHeight / 2 + Math.floor(index / columns) * (tileHeight + gap);
      const panel = add(addPanel(this, x, y, tileWidth, tileHeight, {
        fill: tile.selected ? PALETTE.sand : PALETTE.cream,
        shade: tile.selected ? PALETTE.sunShade : PALETTE.creamShade,
        outlineWidth: tile.selected ? 8 : 5,
        radius: 32,
      }));
      tile.draw(x, y - 22, add);
      fitText(add(addText(this, x, y + tileHeight / 2 - 34, tile.label, { size: TYPE.small })), tileWidth - 24);
      if (tile.selected) {
        const check = add(this.add.graphics());
        check.fillStyle(PALETTE.ink, 0.9).fillCircle(x + tileWidth / 2 - 30, y - tileHeight / 2 + 30, 22);
        drawIcon(check, "check", x + tileWidth / 2 - 30, y - tileHeight / 2 + 30, 26, PALETTE.white);
      }
      add(this.add.rectangle(x, y, tileWidth, tileHeight, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true })
        .on("pointerover", () => panel.setFill(tile.selected ? PALETTE.sand : PALETTE.paper))
        .on("pointerout", () => panel.setFill(tile.selected ? PALETTE.sand : PALETTE.cream))
        .on("pointerup", () => { playSoundEffect("ui"); close(); tile.pick(); }));
      const remove = tile.remove;
      if (remove) {
        // Delete badge in the corner the check mark does not use. Added after the tile's hit area,
        // so it sits on top and a tap here never also picks the tile. The hit box is 96 units
        // (about 35 px on a phone) while the drawn badge stays small.
        const bx = x - tileWidth / 2 + 30;
        const by = y - tileHeight / 2 + 30;
        const badge = add(this.add.graphics());
        const drawBadge = (hover: boolean) => {
          badge.clear();
          badge.fillStyle(hover ? PALETTE.redShade : PALETTE.ink, 0.9).fillCircle(bx, by, 24);
          drawIcon(badge, "close", bx, by, 24, PALETTE.white);
        };
        drawBadge(false);
        add(this.add.rectangle(bx, by, 96, 96, 0xffffff, 0.001)
          .setInteractive({ useHandCursor: true })
          .on("pointerover", () => drawBadge(true))
          .on("pointerout", () => drawBadge(false))
          .on("pointerup", (_pointer: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
            event.stopPropagation();
            playSoundEffect("ui");
            close();
            remove();
          }));
      }
    });
    add(addButton(this, CX, top + panelHeight - 90, 560, 110, "닫기", close, {
      tone: "neutral", size: TYPE.label, sound: () => playSoundEffect("ui"),
    }));
  }

  private uploadTileArt(x: number, y: number, add: <T extends Phaser.GameObjects.GameObject>(object: T) => T) {
    const art = add(this.add.graphics());
    art.fillStyle(PALETTE.white, 1).fillCircle(x, y, 52);
    art.lineStyle(5, PALETTE.ink, 0.5).strokeCircle(x, y, 52);
    drawIcon(art, "plus", x, y, 56, PALETTE.ink);
  }

  private async showMarblePicker() {
    const uploads = await loadAccountUploads();
    const current = this.marbleAppearance;
    const uploaded = uploads.marble ?? (current.kind === "custom" ? current.dataUrl : null);
    const tiles: Parameters<Lobby["openPicker"]>[4] = ANIMAL_MARBLE_OPTIONS.map((animal) => ({
      label: animal.name,
      selected: current.kind === "animal" && current.animal === animal.id,
      draw: (x, y, add) => { add(this.add.image(x, y, marblePreviewTexture(this, { kind: "animal", animal: animal.id })).setDisplaySize(118, 118)); },
      pick: () => { void this.selectAnimalMarble(animal.id); },
    }));
    if (uploaded) {
      tiles.push({
        label: "내 사진",
        selected: current.kind === "custom",
        draw: (x, y, add) => { add(this.add.image(x, y, marblePreviewTexture(this, { kind: "custom", dataUrl: uploaded })).setDisplaySize(118, 118)); },
        pick: () => { void this.selectUploadedMarble(uploaded); },
        remove: () => { void this.deleteUploadedMarble(); },
      });
    }
    tiles.push({
      label: uploaded ? "새 사진 올리기" : "사진 올리기",
      selected: false,
      draw: (x, y, add) => this.uploadTileArt(x, y, add),
      pick: () => this.chooseMarbleImage(),
    });
    this.openPicker("구슬 고르기", 3, 272, 220, tiles);
  }

  private async showBackgroundPicker() {
    const uploads = await loadAccountUploads();
    const current = this.playerBoxBackgroundImage;
    const uploaded = uploads.background ?? (current?.startsWith("data:image/") ? current : null);
    const preview = (value: string) => (x: number, y: number, add: <T extends Phaser.GameObjects.GameObject>(object: T) => T) => {
      add(this.add.image(x, y, this.getPlayerBoxBackgroundPreviewTexture(value)).setDisplaySize(372, 110));
    };
    const tiles: Parameters<Lobby["openPicker"]>[4] = [{
      label: "기본 색",
      selected: !current,
      draw: (x, y, add) => {
        const swatch = add(this.add.graphics());
        swatch.fillStyle(PLAYER_COLORS[0], 1).fillRoundedRect(x - 186, y - 55, 372, 110, 28);
      },
      pick: () => { void this.applyBoxBackground(null); },
    }];
    PROFILE_BACKGROUNDS.forEach((background) => {
      const value = presetBackgroundValue(background.id);
      tiles.push({ label: background.name, selected: current === value, draw: preview(value), pick: () => { void this.applyBoxBackground(value); } });
    });
    if (uploaded) {
      tiles.push({
        label: "내 사진",
        selected: current === uploaded,
        draw: preview(uploaded),
        pick: () => { void this.applyBoxBackground(uploaded); },
        remove: () => { void this.deleteUploadedBackground(); },
      });
    }
    tiles.push({
      label: uploaded ? "새 사진 올리기" : "사진 올리기",
      selected: false,
      draw: (x, y, add) => this.uploadTileArt(x, y, add),
      pick: () => this.choosePlayerBoxBackgroundImage(),
    });
    this.openPicker("박스 배경 고르기", 2, 420, 186, tiles);
  }

  private async deleteUploadedMarble() {
    const confirmed = await gameConfirm("올린 구슬 사진을 지울까요? 지운 사진은 되돌릴 수 없어요.", {
      title: "사진 지우기", okLabel: "지우기", cancelLabel: "취소",
    });
    if (!confirmed) {
      void this.showMarblePicker();
      return;
    }
    const wasSelected = this.marbleAppearance.kind === "custom";
    const deleted = await deleteAccountUpload("marble");
    let synced = deleted;
    if (wasSelected) {
      const fallback = { kind: "animal" as const, animal: ANIMAL_MARBLE_OPTIONS[0].id };
      saveMarbleAppearance(fallback);
      this.marbleAppearance = fallback;
      const marbleSynced = await saveAccountMarbleAppearance(fallback);
      if (marbleSynced === false) synced = false;
    }
    this.customizationMessage = synced === false
      ? "이 기기에서는 지웠지만 계정에서 지우지 못했습니다. 인터넷 연결을 확인해 주세요."
      : wasSelected ? "구슬 사진을 지우고 기본 사자 구슬로 바꿨어요." : "구슬 사진을 지웠어요.";
    void this.showProfileCustomization();
  }

  private async deleteUploadedBackground() {
    const confirmed = await gameConfirm("올린 배경 사진을 지울까요? 지운 사진은 되돌릴 수 없어요.", {
      title: "사진 지우기", okLabel: "지우기", cancelLabel: "취소",
    });
    if (!confirmed) {
      void this.showBackgroundPicker();
      return;
    }
    const deleted = await deleteAccountUpload("background");
    let synced = deleted;
    const wasSelected = !!this.playerBoxBackgroundImage?.startsWith("data:image/");
    if (wasSelected) {
      savePlayerBoxBackgroundImage(null);
      this.playerBoxBackgroundImage = null;
      this.playerProfile = { ...this.playerProfile, boxBackgroundImage: undefined };
      const profile = await loadSignedInPlayerProfile();
      const profileSynced = profile ? await saveSignedInPlayerProfile({ ...profile, boxBackgroundImage: undefined }) : null;
      if (profileSynced === false) synced = false;
    }
    this.customizationMessage = synced === false
      ? "이 기기에서는 지웠지만 계정에서 지우지 못했습니다. 인터넷 연결을 확인해 주세요."
      : wasSelected ? "배경 사진을 지우고 기본 배경으로 바꿨어요." : "배경 사진을 지웠어요.";
    void this.showProfileCustomization();
  }

  private async selectUploadedMarble(dataUrl: string) {
    const appearance = { kind: "custom" as const, dataUrl };
    if (!saveMarbleAppearance(appearance)) {
      this.customizationMessage = "저장 공간이 부족해 사진을 적용하지 못했습니다.";
      void this.showProfileCustomization();
      return;
    }
    this.marbleAppearance = appearance;
    const synced = await saveAccountMarbleAppearance(appearance);
    this.customizationMessage = synced === false
      ? "이 기기에는 적용했지만 계정 동기화에 실패했습니다."
      : "내 사진 구슬로 바꿨어요.";
    void this.showProfileCustomization();
  }

  private async applyBoxBackground(value: string | null) {
    savePlayerBoxBackgroundImage(value);
    this.playerBoxBackgroundImage = value;
    this.playerProfile = { ...this.playerProfile, boxBackgroundImage: value ?? undefined };
    const profile = await loadSignedInPlayerProfile();
    const synced = profile ? await saveSignedInPlayerProfile({ ...profile, boxBackgroundImage: value ?? undefined }) : null;
    this.customizationMessage = synced === false
      ? "이 기기에는 적용했지만 계정 저장에 실패했습니다."
      : "프로필 박스 배경을 바꿨어요.";
    void this.showProfileCustomization();
  }

  private async askLoginForCustomization() {
    const goLogin = await gameConfirm("게스트는 기본 사자 구슬과 기본 배경만 쓸 수 있어요. 로그인하면 다른 동물 구슬과 사진 꾸미기를 쓸 수 있어요.", {
      title: "로그인이 필요해요", okLabel: "로그인하기", cancelLabel: "나중에",
    });
    if (goLogin) this.scene.start("Auth", { forceLogin: true });
  }

  private getPlayerBoxBackgroundPreviewTexture(value: string, width = 510, height = 150, radius = 32) {
    let hash = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
      hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
    }
    const dataUrl = resolveBoxBackground(value);
    const key = `player-box-background-preview-${(hash >>> 0).toString(36)}-${width}x${height}`;
    if (this.textures.exists(key)) return key;
    const texture = this.textures.createCanvas(key, width, height);
    if (!texture || !dataUrl) return "map-bg-grass";
    const image = new Image();
    image.onload = () => {
      const context = texture.getContext();
      const sourceRatio = image.naturalWidth / image.naturalHeight;
      const targetRatio = width / height;
      let sourceX = 0;
      let sourceY = 0;
      let sourceWidth = image.naturalWidth;
      let sourceHeight = image.naturalHeight;
      if (sourceRatio > targetRatio) {
        sourceWidth = image.naturalHeight * targetRatio;
        sourceX = (image.naturalWidth - sourceWidth) / 2;
      } else {
        sourceHeight = image.naturalWidth / targetRatio;
        sourceY = (image.naturalHeight - sourceHeight) / 2;
      }
      context.clearRect(0, 0, width, height);
      context.save();
      context.beginPath();
      context.roundRect(0, 0, width, height, radius);
      context.clip();
      context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, width, height);
      context.restore();
      texture.refresh();
    };
    image.src = dataUrl;
    return key;
  }

  private chooseMarbleImage() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
        this.customizationMessage = "PNG, JPG 또는 WebP 이미지 파일을 선택해 주세요.";
        void this.showProfileCustomization();
        return;
      }
      if (file.size > 8 * 1024 * 1024) {
        this.customizationMessage = "이미지는 8MB 이하 파일을 선택해 주세요.";
        void this.showProfileCustomization();
        return;
      }
      const sourceUrl = URL.createObjectURL(file);
      const image = new Image();
      image.onload = async () => {
        const crop = await gameCropImage(image, { aspect: 1, round: true, title: "구슬 사진 범위" });
        if (!crop) {
          URL.revokeObjectURL(sourceUrl);
          return;
        }
        try {
          const canvas = document.createElement("canvas");
          canvas.width = 160;
          canvas.height = 160;
          const context = canvas.getContext("2d");
          if (!context) throw new Error("이미지를 처리하지 못했습니다.");
          context.drawImage(image, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, 160, 160);
          let dataUrl = canvas.toDataURL("image/webp", 0.82);
          if (!dataUrl.startsWith("data:image/webp")) dataUrl = canvas.toDataURL("image/jpeg", 0.82);
          const appearance = { kind: "custom" as const, dataUrl };
          if (!saveMarbleAppearance(appearance)) throw new Error("저장 공간이 부족합니다. 다른 이미지를 선택해 주세요.");
          this.marbleAppearance = appearance;
          const synced = await saveAccountMarbleAppearance(appearance);
          this.customizationMessage = synced === true
            ? "이미지를 계정과 이 기기에 저장했습니다."
            : synced === false
              ? "이 기기에는 적용했지만 계정 동기화에 실패했습니다. Supabase 이미지 저장 설정을 확인해 주세요."
              : "이미지를 이 기기에 적용했습니다. 로그인하면 다른 기기와 동기화할 수 있습니다.";
        } catch (error) {
          this.customizationMessage = error instanceof Error ? error.message : "이미지를 적용하지 못했습니다.";
        } finally {
          URL.revokeObjectURL(sourceUrl);
          void this.showProfileCustomization();
        }
      };
      image.onerror = () => {
        URL.revokeObjectURL(sourceUrl);
        this.customizationMessage = "이미지를 열지 못했습니다. 다른 파일을 선택해 주세요.";
        void this.showProfileCustomization();
      };
      image.src = sourceUrl;
    };
    input.click();
  }

  private async selectAnimalMarble(animal: (typeof ANIMAL_MARBLE_OPTIONS)[number]["id"]) {
    this.marbleAppearance = { kind: "animal", animal };
    saveMarbleAppearance(this.marbleAppearance);
    const synced = await saveAccountMarbleAppearance(this.marbleAppearance);
    this.customizationMessage = synced === true
      ? "선택한 동물을 계정과 이 기기에 저장했습니다."
      : synced === false
        ? "이 기기에는 적용했지만 계정 동기화에 실패했습니다. Supabase 이미지 저장 설정을 확인해 주세요."
        : "선택한 동물을 이 기기에 적용했습니다. 로그인하면 다른 기기와 동기화할 수 있습니다.";
    playSoundEffect("ui");
    void this.showProfileCustomization();
  }

  private choosePlayerBoxBackgroundImage() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
        this.customizationMessage = "PNG, JPG 또는 WebP 이미지 파일을 선택해 주세요.";
        void this.showProfileCustomization();
        return;
      }
      if (file.size > 8 * 1024 * 1024) {
        this.customizationMessage = "이미지는 8MB 이하 파일을 선택해 주세요.";
        void this.showProfileCustomization();
        return;
      }
      const sourceUrl = URL.createObjectURL(file);
      const image = new Image();
      image.onload = async () => {
        const crop = await gameCropImage(image, { aspect: 320 / 117, title: "배경 사진 범위" });
        if (!crop) {
          URL.revokeObjectURL(sourceUrl);
          return;
        }
        try {
          const canvas = document.createElement("canvas");
          canvas.width = 320;
          canvas.height = 117;
          const context = canvas.getContext("2d");
          if (!context) throw new Error("이미지를 처리하지 못했습니다.");
          context.drawImage(image, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, canvas.width, canvas.height);
          let dataUrl = canvas.toDataURL("image/webp", 0.68);
          if (!dataUrl.startsWith("data:image/webp")) dataUrl = canvas.toDataURL("image/jpeg", 0.68);
          if (dataUrl.length > 140_000) throw new Error("이미지 용량을 줄이지 못했습니다. 다른 사진을 선택해 주세요.");
          if (!savePlayerBoxBackgroundImage(dataUrl)) throw new Error("저장 공간이 부족합니다. 다른 이미지를 선택해 주세요.");
          this.playerBoxBackgroundImage = dataUrl;
          this.playerProfile = { ...this.playerProfile, boxBackgroundImage: dataUrl };
          await saveAccountBackgroundUpload(dataUrl);
          const profile = await loadSignedInPlayerProfile();
          const synced = profile
            ? await saveSignedInPlayerProfile({ ...profile, boxBackgroundImage: dataUrl })
            : null;
          this.customizationMessage = synced === true
            ? "플레이어 박스 배경을 계정과 이 기기에 저장했습니다."
            : synced === false
              ? "이 기기에는 적용했지만 계정 저장에 실패했습니다."
              : "플레이어 박스 배경을 이 기기에 저장했습니다.";
        } catch (error) {
          this.customizationMessage = error instanceof Error ? error.message : "배경 이미지를 적용하지 못했습니다.";
        } finally {
          URL.revokeObjectURL(sourceUrl);
          void this.showProfileCustomization();
        }
      };
      image.onerror = () => {
        URL.revokeObjectURL(sourceUrl);
        this.customizationMessage = "이미지를 열지 못했습니다. 다른 파일을 선택해 주세요.";
        void this.showProfileCustomization();
      };
      image.src = sourceUrl;
    };
    input.click();
  }

  private async resetProfileImages() {
    this.marbleAppearance = { kind: "animal", animal: "lion" };
    this.playerBoxImage = null;
    this.playerBoxBackgroundImage = null;
    saveMarbleAppearance(this.marbleAppearance);
    savePlayerBoxImage(null);
    savePlayerBoxBackgroundImage(null);
    const marbleSynced = await saveAccountMarbleAppearance(this.marbleAppearance);
    const profile = await loadSignedInPlayerProfile();
    const profileSynced = profile
      ? await saveSignedInPlayerProfile({ ...profile, boxImage: undefined, boxBackgroundImage: undefined })
      : null;
    this.customizationMessage = marbleSynced === false || profileSynced === false
      ? "기본 이미지로 바꿨지만 계정 저장에 실패했습니다."
      : "구슬, 플레이어, 박스 배경 이미지를 기본값으로 되돌렸습니다.";
    void this.showProfileCustomization();
  }

  /* ------------------------------------------------------------- online */

  private showOnline() {
    this.clearView();
    this.onlineScreenActive = true;
    this.addHeader("온라인 대전");
    if (!isOnlineConfigured()) {
      this.panel(CX, 600, CONTENT_WIDTH, 360, { fill: PALETTE.paper });
      this.text(CX, 600, "온라인 설정이 아직 연결되지 않았습니다.\n관리자가 배포 설정을 확인해 주세요.", {
        size: TYPE.body, color: PALETTE.redShade, wrap: 840,
      });
      return;
    }
    this.button(CX, 330, 860, 170, "방 만들기", () => this.showRoomCreateForm(), {
      tone: "primary", size: TYPE.h2, icon: "plus", iconSize: 64,
    });
    this.sectionLabel(500, "참여 가능한 방", this.onlineDirectory ? `${this.onlineListings.length}개 열림` : undefined);
    if (!this.onlineDirectory) {
      this.panel(CX, 720, CONTENT_WIDTH, 300, { fill: PALETTE.paper });
      this.text(CX, 720, this.onlineMessage || "방 목록을 불러오는 중…", { size: TYPE.body, color: PALETTE.inkSoft, wrap: 840 });
      void this.connectOnlineDirectory();
    } else if (this.onlineListings.length === 0) {
      this.panel(CX, 720, CONTENT_WIDTH, 300, { fill: PALETTE.paper });
      this.text(CX, 690, "지금 열린 방이 없어요", { size: TYPE.title });
      this.text(CX, 760, "새 방을 만들어 친구를 불러 보세요!", { size: TYPE.small, bold: false, color: PALETTE.inkSoft });
    } else {
      this.onlineListings.slice(0, 5).forEach((listing, index) => this.drawOnlineRoomRow(listing, 650 + index * 175));
    }
    if (this.onlineMessage && this.onlineDirectory) {
      fitText(this.text(CX, 1560, this.onlineMessage, { size: TYPE.small, color: PALETTE.redShade, wrap: 900 }), 940, 110);
    }
  }

  private directoryConnection: Promise<void> | null = null;

  /** Connects the online room list once; callers that arrive while it is connecting wait for the same attempt. */
  private connectOnlineDirectory() {
    if (this.onlineDirectory) return Promise.resolve();
    this.directoryConnection ??= this.openOnlineDirectory().finally(() => { this.directoryConnection = null; });
    return this.directoryConnection;
  }

  private async openOnlineDirectory() {
    this.onlineDirectoryConnecting = true;
    try {
      const directory = new OnlineDirectory(isGuestMode() ? null : await getMyUserId());
      await directory.connect();
      this.onlineDirectory = directory;
      directory.onRoomsChanged((rooms) => {
        this.onlineListings = rooms;
        if (this.onlineScreenActive) this.showOnline();
        this.friendPageRefresh?.();
      });
    } catch (error) {
      this.onlineMessage = error instanceof Error ? error.message : "방 목록을 불러오지 못했습니다.";
      if (this.onlineScreenActive) this.showOnline();
    } finally {
      this.onlineDirectoryConnecting = false;
    }
  }

  private drawOnlineRoomRow(listing: OnlineRoomListing, y: number) {
    const full = listing.playerCount >= 4;
    const card = this.panel(CX, y, CONTENT_WIDTH, 150, { fill: PALETTE.paper, radius: 36 });
    const left = CX - CONTENT_WIDTH / 2 + 46;
    const icons = this.keep(this.add.graphics());
    let titleX = left;
    if (listing.hasPassword) {
      drawIcon(icons, "lock", left + 24, y - 6, 46, PALETTE.inkSoft);
      titleX += 62;
    }
    fitText(this.text(titleX, y - 26, listing.title, { size: TYPE.title, originX: 0 }), 520);
    this.text(left, y + 32, this.describeRoomSettings(listing.settings), { size: TYPE.small, bold: false, color: PALETTE.inkSoft, originX: 0 });
    const badgeX = CX + CONTENT_WIDTH / 2 - 250;
    icons.fillStyle(full ? 0xcab79a : PALETTE.teal, 1).fillRoundedRect(badgeX - 70, y - 38, 140, 64, 32)
      .lineStyle(4, PALETTE.ink, 0.9).strokeRoundedRect(badgeX - 70, y - 38, 140, 64, 32);
    this.text(badgeX, y - 6, `${listing.playerCount}/4`, { size: TYPE.label, color: PALETTE.white });
    this.text(CX + CONTENT_WIDTH / 2 - 50, y - 6, full ? "가득" : "참가 ›", { size: TYPE.label, color: full ? PALETTE.inkSoft : PALETTE.tealShade, originX: 1 });
    const hit = this.keep(this.add.rectangle(CX, y, CONTENT_WIDTH, 150, 0xffffff, 0.001).setInteractive({ useHandCursor: true }));
    hit.on("pointerover", () => card.setFill(PALETTE.cream));
    hit.on("pointerout", () => card.setFill(PALETTE.paper));
    hit.on("pointerup", () => { playSoundEffect("ui"); void this.joinOnlineRoom(listing); });
  }

  private showRoomCreateForm() {
    this.onlineScreenActive = false;
    this.keep(this.add.rectangle(CX, 1819 / 2, GAME_WINDOW_WIDTH, 1819, 0x2a160b, 0.55).setDepth(100).setInteractive());

    const panel = document.createElement("section");
    panel.className = "lg-card";
    panel.setAttribute("aria-labelledby", "room-form-title");
    panel.innerHTML = `
      <form id="room-create-form">
        <h2 id="room-form-title" style="text-align:center">방 만들기</h2>
        <p class="lg-sub" style="text-align:center">방 제목과 함께 할 맵을 정해 주세요</p>
        <label class="lg-label" for="room-title">방 제목</label>
        <input class="lg-input" id="room-title" name="title" type="text" minlength="2" maxlength="24" required
          placeholder="예: 사자 구슬 한 판!" autocomplete="off">
        <label class="lg-check" for="room-password-enabled">
          <input id="room-password-enabled" type="checkbox">
          비밀번호 걸기
        </label>
        <span class="lg-label" id="room-map-label">맵</span>
        <div class="lg-seg" role="radiogroup" aria-labelledby="room-map-label">
          ${SELECTABLE_MAPS.map((map, index) => `
          <label class="lg-seg-item">
            <input type="radio" name="room-map" value="${index}"${index === this.selectedMap ? " checked" : ""}>
            <span>${map.name}</span>
          </label>`).join("")}
        </div>
        <label class="lg-check" for="room-obstacles">
          <input id="room-obstacles" type="checkbox"${this.obstaclesEnabled ? " checked" : ""}>
          방해물 넣기
        </label>
        <div id="room-password-row" hidden>
          <label class="lg-label" for="room-password">방 비밀번호</label>
          <input class="lg-input" id="room-password" name="password" type="password" minlength="4" maxlength="32"
            placeholder="4자 이상" autocomplete="new-password">
        </div>
        <div class="lg-message" id="room-form-message" role="status" aria-live="polite"></div>
        <div class="lg-row">
          <button class="lg-btn" id="room-create-cancel" type="button">취소</button>
          <button class="lg-btn lg-btn-primary" id="room-create-submit" type="submit">방 만들기</button>
        </div>
      </form>
    `;
    this.viewCleanups.push(attachViewportOverlay(this, panel));

    const form = panel.querySelector<HTMLFormElement>("#room-create-form")!;
    const titleInput = panel.querySelector<HTMLInputElement>("#room-title")!;
    const passwordEnabled = panel.querySelector<HTMLInputElement>("#room-password-enabled")!;
    const passwordRow = panel.querySelector<HTMLDivElement>("#room-password-row")!;
    const passwordInput = panel.querySelector<HTMLInputElement>("#room-password")!;
    const message = panel.querySelector<HTMLDivElement>("#room-form-message")!;
    const submitButton = panel.querySelector<HTMLButtonElement>("#room-create-submit")!;
    titleInput.focus();
    passwordEnabled.addEventListener("change", () => {
      passwordRow.hidden = !passwordEnabled.checked;
      passwordInput.required = passwordEnabled.checked;
      if (!passwordEnabled.checked) passwordInput.value = "";
    });
    panel.querySelector<HTMLButtonElement>("#room-create-cancel")!.addEventListener("click", () => {
      playSoundEffect("ui");
      this.showOnline();
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const title = titleInput.value.trim();
      const password = passwordEnabled.checked ? passwordInput.value.trim() : "";
      const checkedMap = panel.querySelector<HTMLInputElement>('input[name="room-map"]:checked');
      const mapIndex = Math.max(0, Math.min(SELECTABLE_MAPS.length - 1, Number(checkedMap?.value ?? this.selectedMap) || 0));
      const obstaclesEnabled = panel.querySelector<HTMLInputElement>("#room-obstacles")!.checked;
      if (title.length < 2 || title.length > 24) {
        message.textContent = "방 제목은 2~24자로 입력해 주세요.";
        titleInput.focus();
        return;
      }
      if (passwordEnabled.checked && password.length < 4) {
        message.textContent = "비밀번호는 4자 이상 입력해 주세요.";
        passwordInput.focus();
        return;
      }
      this.selectedMap = mapIndex;
      this.obstaclesEnabled = obstaclesEnabled;
      saveMapSelection(mapIndex);
      saveObstaclesEnabled(obstaclesEnabled);
      void this.createOnlineRoom(title, password, { mapIndex, obstaclesEnabled }, message, submitButton);
    });
  }

  private async createOnlineRoom(
    title: string,
    password: string,
    settings: OnlineRoomSettings,
    message: HTMLElement,
    submitButton: HTMLButtonElement,
  ) {
    if (!this.onlineDirectory) {
      message.textContent = "온라인 연결 중입니다. 잠시 후 다시 시도해 주세요.";
      return;
    }
    message.textContent = "방을 만들고 있습니다…";
    submitButton.disabled = true;
    submitButton.textContent = "만드는 중…";
    try {
      const profile = await this.getCurrentPlayerProfile();
      this.onlineRoom = await OnlineRoom.create(title, password, settings, this.onlineDirectory, this.marbleAppearance, profile);
      this.showWaitingRoom();
    } catch (error) {
      message.textContent = error instanceof Error ? error.message : "방을 만들지 못했습니다. 다시 시도해 주세요.";
      submitButton.disabled = false;
      submitButton.textContent = "다시 만들기";
    }
  }

  /** Joins a listed room. An invite passes the room password along so the friend does not have to type it. */
  private async joinOnlineRoom(listing: OnlineRoomListing, invitedPassword?: string) {
    if (!this.onlineDirectory) return;
    if (listing.playerCount >= 4) {
      this.onlineMessage = "이미 최대 인원이 참가한 방입니다.";
      this.showOnline();
      return;
    }
    const password = invitedPassword !== undefined
      ? invitedPassword
      : listing.hasPassword
      ? await gamePrompt("방장이 알려 준 비밀번호를 입력해 주세요.", { title: "비밀번호 방", type: "password", okLabel: "참가" })
      : "";
    if (password === null) return;
    this.onlineMessage = "방에 참가하고 있습니다…";
    this.showOnline();
    try {
      const profile = await this.getCurrentPlayerProfile();
      this.onlineRoom = await OnlineRoom.join(listing, password, this.onlineDirectory, this.marbleAppearance, profile);
      this.onlineMessage = "";
      this.showWaitingRoom();
    } catch (error) {
      this.onlineMessage = error instanceof Error ? error.message : "방에 참가하지 못했습니다.";
      this.showOnline();
    }
  }

  /** Room settings from the listing, clamped to known maps; old rooms fall back to this device's choice. */
  private resolveRoomSettings(settings: OnlineRoomSettings | undefined): OnlineRoomSettings {
    if (!settings) return { mapIndex: this.selectedMap, obstaclesEnabled: this.obstaclesEnabled };
    const mapIndex = settings.mapIndex >= 0 && settings.mapIndex < SELECTABLE_MAPS.length ? settings.mapIndex : 0;
    return { mapIndex, obstaclesEnabled: settings.obstaclesEnabled };
  }

  private describeRoomSettings(settings: OnlineRoomSettings | undefined) {
    if (!settings) return "맵 정보 없음";
    const { mapIndex, obstaclesEnabled } = this.resolveRoomSettings(settings);
    return `${SELECTABLE_MAPS[mapIndex].name} 맵 · ${obstaclesEnabled ? "방해물 있음" : "방해물 없음"}`;
  }

  private async getCurrentPlayerProfile(): Promise<PlayerProfile> {
    const signedInProfile = await loadSignedInPlayerProfile();
    if (signedInProfile) {
      return {
        ...signedInProfile,
        boxImage: signedInProfile.boxImage ?? this.playerBoxImage ?? undefined,
        boxBackgroundImage: signedInProfile.boxBackgroundImage ?? this.playerBoxBackgroundImage ?? undefined,
      };
    }
    return {
      name: "게스트",
      avatar: "🦁",
      boxImage: this.playerBoxImage ?? undefined,
      boxBackgroundImage: this.playerBoxBackgroundImage ?? undefined,
    };
  }

  private showWaitingRoom() {
    const room = this.onlineRoom;
    if (!room) return;
    this.clearView();
    this.inWaitingRoom = true;
    this.addHeader("대기실", () => {
      if (room.isHost) void room.close(); else void room.leave();
      this.onlineRoom = null;
      this.showMenu();
    });

    this.panel(CX, 400, CONTENT_WIDTH, 290, { fill: PALETTE.paper });
    const icons = this.keep(this.add.graphics());
    if (room.hasPassword) drawIcon(icons, "lock", CX - CONTENT_WIDTH / 2 + 80, 320, 50, PALETTE.inkSoft);
    fitText(this.text(CX, 320, room.title, { size: TYPE.h2 }), 720);
    this.text(CX, 384, `${this.describeRoomSettings(room.settings)} · ${room.hasPassword ? "비밀번호 방" : "공개 방"}`, {
      size: TYPE.small, bold: false, color: PALETTE.inkSoft,
    });
    const canInvite = room.isHost && Boolean(this.accountUserId);
    this.button(canInvite ? CX - 230 : CX, 470, canInvite ? 440 : 620, 110, `초대 코드 ${room.code}`, () => {
      if (!navigator.clipboard) {
        void gameAlert(`방 코드: ${room.code}${room.hasPassword ? "\n방 비밀번호도 따로 전달하세요." : ""}`);
        return;
      }
      void navigator.clipboard.writeText(room.code)
        .then(() => gameAlert("방 코드를 복사했습니다. 친구에게 공유해 주세요."))
        .catch(() => gameAlert(`방 코드: ${room.code}${room.hasPassword ? "\n방 비밀번호도 따로 전달하세요." : ""}`));
    }, { tone: "gold", icon: "copy", iconSize: 44, size: TYPE.label });
    if (canInvite) {
      this.button(CX + 240, 470, 420, 110, "친구 초대", () => { void this.openInviteFriends(room); }, {
        tone: "secondary", icon: "friends", iconSize: 48, size: TYPE.label,
      });
    }

    this.sectionLabel(630, "참가자");
    const countText = this.text(GAME_WINDOW_WIDTH - 70, 634, "", { size: TYPE.label, color: PALETTE.inkSoft, originX: 1 });
    let rosterObjects: Phaser.GameObjects.GameObject[] = [];
    let startButton: ReturnType<typeof addButton> | null = null;
    const updateRoster = (players: OnlinePlayer[]) => {
      if (!countText.active) return;
      rosterObjects.forEach((object) => object.destroy());
      rosterObjects = [];
      const list = players.slice(0, 4);
      countText.setText(`${list.length}/4`);
      for (let index = 0; index < 4; index += 1) {
        const y = 760 + index * 160;
        const player = list[index];
        const slot = addPanel(this, CX, y, CONTENT_WIDTH, 140, {
          fill: player ? PALETTE.paper : PALETTE.cream, outline: player ? PALETTE.ink : 0xcab79a, radius: 36, alpha: player ? 1 : 0.8,
        });
        rosterObjects.push(slot);
        const dotX = CX - CONTENT_WIDTH / 2 + 80;
        const dot = this.add.circle(dotX, y - 5, 42, player ? PLAYER_COLORS[index] : 0xe9d9b8)
          .setStrokeStyle(5, player ? PALETTE.ink : 0xcab79a, 0.92);
        const number = addText(this, dotX, y - 5, `${index + 1}`, { size: TYPE.label, color: player ? PALETTE.white : 0xb69c76 });
        rosterObjects.push(dot, number);
        if (player) {
          const name = player.profile.name === "플레이어" ? `플레이어 ${index + 1}` : player.profile.name;
          const label = fitText(addText(this, dotX + 70, y - 5, `${player.profile.avatar} ${name}`, { size: TYPE.title, originX: 0 }), 520);
          rosterObjects.push(label);
          const tags = [player.isHost ? "방장" : "", player.playerId === room.playerId ? "나" : ""].filter(Boolean);
          tags.forEach((tag, tagIndex) => {
            const tagX = CX + CONTENT_WIDTH / 2 - 90 - tagIndex * 140;
            const chip = this.add.graphics();
            chip.fillStyle(tag === "방장" ? PALETTE.sun : PALETTE.teal, 1).fillRoundedRect(tagX - 60, y - 36, 120, 62, 31)
              .lineStyle(4, PALETTE.ink, 0.9).strokeRoundedRect(tagX - 60, y - 36, 120, 62, 31);
            rosterObjects.push(chip, addText(this, tagX, y - 5, tag, { size: TYPE.small, color: tag === "방장" ? PALETTE.ink : PALETTE.white }));
          });
        } else {
          rosterObjects.push(addText(this, dotX + 70, y - 5, "빈 자리 · 친구를 기다리는 중", { size: TYPE.label, bold: false, color: 0xa88c66, originX: 0 }));
        }
      }
      startButton?.setEnabled(room.isHost && list.length >= 2);
    };
    this.viewCleanups.push(() => rosterObjects.forEach((object) => object.destroy()));
    room.onPlayersChanged(updateRoster);
    room.onClosed(() => {
      void room.leave();
      this.onlineRoom = null;
      this.onlineMessage = "방장이 대기실을 종료했습니다.";
      this.showOnline();
    });
    const roomSettings = this.resolveRoomSettings(room.settings);
    if (room.isHost) {
      startButton = this.button(CX, 1500, 860, 190, "게임 시작", () => {
        const players = room.players.slice(0, 4);
        if (players.length < 2 || players.length > 4) return;
        const info: OnlineStartInfo = {
          mapIndex: roomSettings.mapIndex,
          obstacleSeed: (Math.random() * 0xffffffff) >>> 0,
          obstaclesEnabled: roomSettings.obstaclesEnabled,
          playerIds: players.map((player) => player.playerId),
          playerAppearances: players.map((player) => player.appearance),
          playerProfiles: players.map((player) => player.profile),
        };
        void room.startGame(info).then((sent) => {
          if (sent) this.launchOnlineGame(room, info);
        });
      }, { tone: "go", size: TYPE.h1, icon: "play", iconSize: 72, radius: 50 });
    } else {
      this.panel(CX, 1500, CONTENT_WIDTH, 170, { fill: PALETTE.cream, radius: 50 });
      const waiting = this.text(CX, 1492, "방장이 시작하기를 기다리는 중", { size: TYPE.title, color: PALETTE.inkSoft });
      this.tweens.add({ targets: waiting, alpha: 0.45, duration: 800, yoyo: true, repeat: -1 });
      room.onGameStarted((info) => this.launchOnlineGame(room, info));
    }
    updateRoster(room.players);
  }

  /* ------------------------------------------------------------ invites */

  /** Host only: friend list with a + button per friend that sends a room invite. */
  private async openInviteFriends(room: OnlineRoom) {
    const details = room.inviteDetails;
    if (!details) return;
    let friends: FriendSummary[];
    let me: PlayerProfile;
    try {
      [friends, me] = await Promise.all([getFriends(), this.getCurrentPlayerProfile()]);
    } catch (error) {
      void gameAlert(error instanceof Error ? error.message : "친구 목록을 불러오지 못했습니다.", "오류");
      return;
    }
    const fromUserId = this.accountUserId;
    if (!fromUserId || this.onlineRoom !== room) return;
    const inRoom = new Set(room.players.map((player) => player.userId).filter(Boolean));
    await gameInviteFriends(friends.map((friend) => ({
      id: friend.friend_id,
      label: `${friend.avatar} ${friend.display_name}`,
      sub: inRoom.has(friend.friend_id) ? "이미 이 방에 있어요" : undefined,
      disabled: inRoom.has(friend.friend_id),
    })), async (friendId) => {
      if (this.onlineRoom !== room) throw new Error("이미 닫힌 방이에요.");
      if (room.players.length >= 4) throw new Error("방이 가득 차서 더 초대할 수 없어요.");
      const delivery = await sendRoomInvite(friendId, {
        ...details,
        fromUserId,
        fromName: me.name,
        fromAvatar: me.avatar,
      });
      if (delivery === "shown") return "초대를 보냈어요! 친구 화면에 초대 창이 떴어요.";
      if (delivery === "busy") return "친구가 지금 게임 중이에요. 끝나면 다시 초대해 보세요.";
      return "초대를 보냈어요. 친구가 게임을 켜 두지 않았다면 받지 못할 수 있어요.";
    });
  }

  /**
   * An invite arrived. Shows a popup when the player is free in the lobby; returns false when they
   * are busy in a match or another room, so the host's game can tell them.
   */
  private receiveInvite(invite: RoomInvite) {
    if (!this.scene.isActive() || this.inWaitingRoom || this.onlineRoom) return false;
    void (async () => {
      // Only friends may invite: the sender must be on my friend list.
      try {
        const friends = await getFriends();
        if (!friends.some((friend) => friend.friend_id === invite.fromUserId)) return;
      } catch {
        return;
      }
      playSoundEffect("ui");
      const details = [
        invite.settings ? this.describeRoomSettings(invite.settings) : "",
        invite.hasPassword ? "🔒 비밀번호 방이지만 초대로 바로 들어가요" : "",
      ].filter(Boolean).join("\n");
      const accept = await gameConfirm(
        `${invite.fromAvatar} ${invite.fromName}님이 '${invite.title}' 방에 초대했어요!${details ? `\n${details}` : ""}`,
        { title: "방 초대", okLabel: "참가하기", cancelLabel: "거절" },
      );
      if (!accept || !this.scene.isActive() || this.inWaitingRoom || this.onlineRoom) return;
      await this.acceptInvite(invite);
    })();
    return true;
  }

  private async acceptInvite(invite: RoomInvite) {
    this.showOnline();
    await this.connectOnlineDirectory();
    if (!this.onlineDirectory) {
      void gameAlert("온라인에 연결하지 못해 초대받은 방에 들어가지 못했어요.", "참가 실패");
      return;
    }
    const listed = this.onlineDirectory.rooms.find((room) => room.code === invite.roomCode);
    const listing: OnlineRoomListing = listed ?? {
      code: invite.roomCode, title: invite.title, hasPassword: invite.hasPassword, playerCount: 1, settings: invite.settings,
    };
    await this.joinOnlineRoom(listing, invite.password);
  }

  private launchOnlineGame(room: OnlineRoom, info: OnlineStartInfo) {
    if (this.onlineRoom !== room) return;
    if (
      info.playerIds.length < 2 || info.playerIds.length > 4 ||
      !info.playerIds.includes(room.playerId) ||
      !Number.isInteger(info.mapIndex) || info.mapIndex < 0 || info.mapIndex >= SELECTABLE_MAPS.length
    ) return;
    this.scene.start("Game", {
      initialMapIndex: info.mapIndex,
      obstacleSeed: info.obstacleSeed,
      initialPlayerCount: info.playerIds.length,
      obstaclesEnabled: info.obstaclesEnabled,
      onlineRoom: room,
      onlinePlayerIds: info.playerIds,
      marbleAppearances: info.playerAppearances,
      onlinePlayerProfiles: info.playerProfiles,
    });
  }

  /** Guided first match: me against one easy computer on the small 3-hole practice map, no extra obstacles. */
  private startTutorial() {
    this.scene.start("Game", {
      initialMapIndex: TUTORIAL_MAP_INDEX,
      initialPlayerCount: 2,
      marbleAppearances: this.getPlayerMarbleAppearances(2),
      computerPlayerIds: [1],
      aiDifficulty: "easy",
      tutorial: true,
    });
  }

  private getPlayerMarbleAppearances(count: number) {
    const defaults = ["cat", "dog", "rabbit", "fox"] as const;
    return Array.from({ length: count }, (_, index) => index === 0
      ? this.marbleAppearance
      : { kind: "animal" as const, animal: defaults[(index - 1) % defaults.length] });
  }
}
