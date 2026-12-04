import { Scene } from "phaser";
import { GAME_WINDOW_HEIGHT, GAME_WINDOW_WIDTH } from "../../constants";
import { clearSavedProgress, hasSavedProgress } from "../../system";
import { GAME_MAPS } from "../maps";
import type { AiDifficulty } from "../ai";
import {
  isOnlineConfigured,
  OnlineDirectory,
  OnlineRoom,
  type OnlinePlayer,
  type OnlineRoomListing,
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
import { createMarbleArtwork, marbleAppearanceTextureId } from "../marbleArtwork";
import { isGuestMode, setGuestMode, supabase } from "../supabaseClient";
import { loadSignedInPlayerProfile, saveSignedInPlayerProfile, type PlayerProfile } from "../profile";
import { loadPlayerRecords } from "../records";
import { saveAccountMarbleAppearance } from "../appearanceSync";
import {
  getFriends,
  getIncomingFriendRequests,
  getMyFriendCode,
  removeFriend,
  respondToFriendRequest,
  sendFriendRequest,
} from "../friends";
import { addGameText, fitGameText } from "../uiText";
import { addUiActionButton, addUiButton, addUiPanel, attachViewportOverlay, UI_COLORS } from "../uiKit";
import { openGameGuide } from "../gameGuide";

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
  private heroMarble?: Phaser.GameObjects.Image;
  private heroDecorations: Phaser.GameObjects.Shape[] = [];
  private heroTitle?: Phaser.GameObjects.Text;
  private heroSubtitle?: Phaser.GameObjects.Text;

  constructor() {
    super("Lobby");
  }

  preload() {
    this.load.setPath("assets");
    this.load.image("ui-button-green", "kenney/button_green.png");
    this.load.image("ui-button-blue", "kenney/button_blue.png");
    this.load.image("ui-button-neutral", "kenney/button_neutral.png");
    this.load.image("ui-button-round", "kenney/button_round.png");
    this.load.image("map-bg-grass", "kenney/background_grass.png");
    this.load.image("map-bg-stone", "kenney/background_stone.png");
    this.load.image("map-bg-sandstone", "kenney/background_sandstone.png");
    this.load.image("map-hole", "kenney/hole.png");
    this.load.image("map-block", "kenney/block_narrow.png");
  }

  create() {
    this.selectedMap = loadMapSelection(GAME_MAPS.length);
    this.obstaclesEnabled = loadObstaclesEnabled();
    this.soundSettings = loadSoundSettings();
    this.marbleAppearance = loadMarbleAppearance();
    this.playerBoxImage = loadPlayerBoxImage();
    this.playerBoxBackgroundImage = loadPlayerBoxBackgroundImage();
    startBackgroundMusic();
    this.drawLobbyBackdrop();
    this.drawMascot(GAME_WINDOW_WIDTH / 2, 230);
    this.heroTitle = fitGameText(addGameText(this, GAME_WINDOW_WIDTH / 2, 392, "사자 구슬 게임", {
      color: "#faf7ef", fontSize: 44, fontStyle: "bold",
    }).setOrigin(0.5), 760, 72);
    this.heroSubtitle = fitGameText(addGameText(this, GAME_WINDOW_WIDTH / 2, 450, "당기고 놓아 구슬을 다음 홀로 보내세요", {
      color: "#d2d8d0", fontSize: 16,
    }).setOrigin(0.5), 820, 36);
    this.drawAccountControl();
    this.showMenu();
  }

  private drawAccountControl() {
    const label = addUiButton(this, GAME_WINDOW_WIDTH - 112, 42, 150, 48,
      isGuestMode() ? "게스트" : "계정", async () => {
      const { data } = await supabase?.auth.getSession() ?? { data: { session: null } };
      if (data.session?.user) {
        const confirmed = window.confirm("로그아웃할까요?");
        if (!confirmed) return;
        await supabase?.auth.signOut();
        setGuestMode(false);
        this.scene.start("Auth");
      } else {
        this.scene.start("Auth", { forceLogin: true });
      }
    }, { tone: "quiet", fontSize: 14, radius: 12, paddingX: 10 });
    if (supabase) {
      void supabase.auth.getSession().then(({ data }) => {
        if (!label.active) return;
        label.setText(data.session?.user ? "계정 연결됨" : "게스트");
      });
    }
  }

  private drawLobbyBackdrop() {
    this.add.rectangle(0, 0, GAME_WINDOW_WIDTH, GAME_WINDOW_HEIGHT, 0xeee9dc).setOrigin(0);
    this.add.rectangle(0, 0, GAME_WINDOW_WIDTH, 620, 0x192723).setOrigin(0);
    const decor = this.add.graphics();
    decor.lineStyle(2, 0xd3a949, 0.72).lineBetween(72, 620, GAME_WINDOW_WIDTH - 72, 620);
  }

  private drawMascot(x: number, y: number) {
    const marbleTexture = this.getMarblePreviewTexture(this.marbleAppearance);
    this.heroDecorations = [
      this.add.ellipse(x, y + 12, 128, 22, 0x101b18, 0.5),
      this.add.circle(x, y, 76, 0x101b18).setStrokeStyle(3, 0xd3a949, 0.9),
      this.add.circle(x, y, 67, 0xfaf7ef, 0.08).setStrokeStyle(1, 0xfaf7ef, 0.42),
    ];
    this.heroMarble = this.add.image(x, y, marbleTexture).setDisplaySize(124, 124);
  }

  private clearView() {
    this.onlineScreenActive = false;
    this.heroMarble?.setVisible(false);
    this.heroDecorations.forEach((decoration) => decoration.setVisible(false));
    this.heroTitle?.setVisible(false);
    this.heroSubtitle?.setVisible(false);
    this.viewCleanups.forEach((cleanup) => cleanup());
    this.viewCleanups = [];
    this.viewObjects.forEach((object) => object.destroy());
    this.viewObjects = [];
  }

  private keep<T extends Phaser.GameObjects.GameObject>(object: T): T {
    this.viewObjects.push(object);
    return object;
  }

  private showMenu() {
    this.clearView();
    if (this.heroMarble?.active) {
      this.heroMarble.setTexture(this.getMarblePreviewTexture(this.marbleAppearance)).setVisible(true);
    }
    this.heroDecorations.forEach((decoration) => decoration.setVisible(true));
    this.heroTitle?.setVisible(true);
    this.heroSubtitle?.setVisible(true);
    this.keep(addUiButton(this, GAME_WINDOW_WIDTH / 2, 550, 380, 82, "게임 방법 · 조작 / 점수 / 아이템", () => {
      playSoundEffect("ui");
      openGameGuide(this);
    }, { tone: "quiet", fontSize: 17, radius: 16 }));
    const mainCard = (x: number, title: string, primary: boolean, action: () => void) => {
      const y = 850;
      this.keep(addUiActionButton(this, x, y, 420, 188,
        title === "플레이" ? "혼자 플레이" : title,
        primary ? "컴퓨터와 대전" : "방을 만들거나 참여하기",
        () => { playSoundEffect("ui"); action(); },
        { tone: primary ? "primary" : "secondary", radius: 18 },
      ));
    };
    mainCard(305, "플레이", true, () => this.showStart());
    mainCard(775, "온라인", false, () => this.showOnline());

    const quickAction = (x: number, label: string, value: string, action: () => void) => {
      const y = 1080;
      const width = 430;
      const height = 88;
      const art = this.keep(addUiPanel(this, x, y, width, height, { fill: UI_COLORS.paper, stroke: UI_COLORS.line }));
      const button = this.keep(this.add.rectangle(x, y, width, height, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true }));
      this.keep(fitGameText(addGameText(this, x - 190, y - 12, label, {
        color: "#39483d", fontSize: 15, fontStyle: "bold",
      }).setOrigin(0, 0.5), 280, 28));
      this.keep(fitGameText(addGameText(this, x - 190, y + 15, value, {
        color: "#777c73", fontSize: 14,
      }).setOrigin(0, 0.5), 300, 26));
      this.keep(addGameText(this, x + 190, y, "→", {
        color: "#596c5d", fontSize: 19,
      }).setOrigin(1, 0.5));
      button.on("pointerdown", () => { playSoundEffect("ui"); action(); });
      button.on("pointerover", () => art.setFillStyle(UI_COLORS.cream, 1));
      button.on("pointerout", () => art.setFillStyle(UI_COLORS.paper, 1));
    };
    quickAction(305, "맵", `${GAME_MAPS[this.selectedMap].name} · 방해물 ${this.obstaclesEnabled ? "있음" : "없음"}`, () => this.showMap());
    quickAction(775, "사운드", "배경음과 효과음 설정", () => this.showSound());

    const utilities = [
      { x: 250, label: "기록", action: () => { void this.showPlayerRecords(); } },
      { x: 540, label: "친구", action: () => { void this.showFriends(); } },
      { x: 830, label: "프로필", action: () => { void this.showProfileCustomization(); } },
    ];
    utilities.forEach(({ x, label, action }) => {
      const y = 1260;
      this.keep(addUiButton(this, x, y, 200, 60, label, () => { playSoundEffect("ui"); action(); }, {
        tone: "quiet", fontSize: 15, radius: 20,
      }));
    });
  }

  private async showFriends() {
    let code: string;
    let requests: Awaited<ReturnType<typeof getIncomingFriendRequests>>;
    let friends: Awaited<ReturnType<typeof getFriends>>;
    try {
      [code, requests, friends] = await Promise.all([
        getMyFriendCode(), getIncomingFriendRequests(), getFriends(),
      ]);
    } catch {
      window.alert("친구 기능은 로그인한 계정에서 사용할 수 있습니다. 로그인 상태와 데이터베이스 설정을 확인해 주세요.");
      return;
    }
    this.clearView();
    this.addHeading("친구");
    this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 770, "내 친구 코드", {
      color: "#34473b", fontSize: 20, fontStyle: "bold",
    }).setOrigin(0.5));
    this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 835, code, {
      color: "#25352d", fontSize: 38, fontStyle: "bold", backgroundColor: "#172a24", padding: { x: 24, y: 12 },
    }).setOrigin(0.5));
    const copyCode = this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 910, "친구 코드 복사", {
      color: "#ffffff", fontSize: 18, fontStyle: "bold", backgroundColor: "#345640", padding: { x: 20, y: 12 },
    }).setOrigin(0.5).setInteractive({ useHandCursor: true }));
    copyCode.on("pointerdown", () => {
      if (!navigator.clipboard) {
        window.alert(`친구 코드: ${code}`);
        return;
      }
      void navigator.clipboard.writeText(code)
        .then(() => window.alert("친구 코드를 복사했습니다."))
        .catch(() => window.alert(`친구 코드: ${code}`));
    });
    this.addActionButton(1050, "친구 코드로 추가", "상대의 친구 코드를 입력해 요청을 보냅니다", () => { void this.addFriendByCode(); });
    this.addActionButton(1210, `받은 요청 ${requests.length}개`, "친구 요청을 확인하고 수락하거나 거절합니다", () => { void this.handleFriendRequests(); });
    this.addActionButton(1370, `친구 목록 ${friends.length}명`, "등록된 친구를 확인합니다", () => { void this.showFriendList(); });
    this.addActionButton(1530, "친구 삭제", "친구 목록에서 번호를 골라 삭제합니다", () => { void this.deleteFriend(); });
    this.addBackButton(1730);
  }

  private async addFriendByCode() {
    const code = window.prompt("추가할 친구의 10자리 코드를 입력하세요.");
    if (code === null) return;
    try {
      await sendFriendRequest(code);
      window.alert("친구 요청을 보냈습니다.");
      await this.showFriends();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "친구 요청을 보내지 못했습니다.");
    }
  }

  private async handleFriendRequests() {
    try {
      const requests = await getIncomingFriendRequests();
      if (requests.length === 0) {
        window.alert("받은 친구 요청이 없습니다.");
        return;
      }
      const options = requests.map((request, index) => `${index + 1}. ${request.avatar} ${request.display_name} (${request.friend_code})`).join("\n");
      const selected = Number(window.prompt(`처리할 요청 번호를 입력하세요.\n${options}`));
      if (!Number.isInteger(selected) || selected < 1 || selected > requests.length) return;
      const request = requests[selected - 1];
      const accepted = window.confirm(`${request.display_name}님의 친구 요청을 수락할까요? 취소를 누르면 거절합니다.`);
      await respondToFriendRequest(request.request_id, accepted);
      window.alert(accepted ? "친구로 추가했습니다." : "친구 요청을 거절했습니다.");
      await this.showFriends();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "친구 요청을 처리하지 못했습니다.");
    }
  }

  private async showFriendList() {
    try {
      const friends = await getFriends();
      window.alert(friends.length === 0
        ? "아직 등록된 친구가 없습니다. 친구 코드로 요청을 보내 보세요."
        : `친구 목록\n${friends.map((friend, index) => `${index + 1}. ${friend.avatar} ${friend.display_name} · ${friend.friend_code}`).join("\n")}`);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "친구 목록을 불러오지 못했습니다.");
    }
  }

  private async deleteFriend() {
    try {
      const friends = await getFriends();
      if (friends.length === 0) {
        window.alert("삭제할 친구가 없습니다.");
        return;
      }
      const options = friends.map((friend, index) => `${index + 1}. ${friend.avatar} ${friend.display_name}`).join("\n");
      const selected = Number(window.prompt(`삭제할 친구 번호를 입력하세요.\n${options}`));
      if (!Number.isInteger(selected) || selected < 1 || selected > friends.length) return;
      const friend = friends[selected - 1];
      if (!window.confirm(`${friend.display_name}님을 친구 목록에서 삭제할까요?`)) return;
      await removeFriend(friend.friend_id);
      window.alert("친구를 삭제했습니다.");
      await this.showFriends();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "친구를 삭제하지 못했습니다.");
    }
  }

  private async showPlayerRecords() {
    const records = await loadPlayerRecords();
    if (!records) {
      window.alert("기록은 로그인한 계정에 저장됩니다. 먼저 계정에 로그인해 주세요.");
      return;
    }
    const winRate = records.gamesPlayed === 0 ? 0 : Math.round((records.wins / records.gamesPlayed) * 100);
    window.alert([
      "내 게임 기록",
      `최고 점수: ${records.bestScore}점`,
      `플레이 횟수: ${records.gamesPlayed}회`,
      `승리 횟수: ${records.wins}회`,
      `승률: ${winRate}%`,
    ].join("\n"));
  }

  private async editPlayerProfile() {
    const profile = await loadSignedInPlayerProfile();
    if (!profile) {
      window.alert("프로필은 로그인한 계정에 저장됩니다. 먼저 계정에 로그인해 주세요.");
      return;
    }
    const name = window.prompt("온라인 대기실과 점수판에 표시할 이름을 입력하세요. (최대 16자)", profile.name);
    if (name === null) return;
    const normalizedName = name.trim().slice(0, 16);
    if (!normalizedName) {
      window.alert("이름을 한 글자 이상 입력해 주세요.");
      return;
    }
    const choices = ANIMAL_MARBLE_OPTIONS.map((animal, index) => `${index + 1}. ${animal.emoji} ${animal.name}`).join("\n");
    const currentIndex = Math.max(0, ANIMAL_MARBLE_OPTIONS.findIndex((animal) => animal.emoji === profile.avatar)) + 1;
    const selection = window.prompt(`프로필 동물을 선택하세요. 번호를 입력하세요.\n${choices}`, String(currentIndex));
    if (selection === null) return;
    const avatar = ANIMAL_MARBLE_OPTIONS[Number(selection) - 1]?.emoji;
    if (!avatar) {
      window.alert("목록에 있는 번호를 입력해 주세요.");
      return;
    }
    const updatedProfile = {
      name: normalizedName,
      avatar,
      boxImage: profile.boxImage,
      boxBackgroundImage: profile.boxBackgroundImage,
    };
    const saved = await saveSignedInPlayerProfile(updatedProfile);
    if (saved) this.playerProfile = updatedProfile;
    window.alert(saved
      ? `${avatar} ${normalizedName} 프로필을 계정에 저장했습니다.`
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
    } else {
      this.playerProfile = {
        ...this.playerProfile,
        boxImage: this.playerBoxImage ?? undefined,
        boxBackgroundImage: this.playerBoxBackgroundImage ?? undefined,
      };
    }
    this.addHeading("프로필 꾸미기");
    const selectedAppearance = this.marbleAppearance;
    const selectedName = selectedAppearance.kind === "animal"
      ? ANIMAL_MARBLE_OPTIONS.find(({ id }) => id === selectedAppearance.animal)?.name ?? "사자"
      : "내 이미지";
    this.keep(addGameText(this, 310, 748, "플레이어 이미지 · 박스 배경", {
      color: "#34473b", fontSize: 20, fontStyle: "bold",
    }).setOrigin(0.5));
    this.keep(addGameText(this, 780, 748, `구슬 이미지 · ${selectedName}`, {
      color: "#34473b", fontSize: 20, fontStyle: "bold",
    }).setOrigin(0.5));
    this.keep(addUiPanel(this, 310, 855, 410, 126, { fill: UI_COLORS.green, stroke: UI_COLORS.greenDark, radius: 18 }));
    if (this.playerBoxBackgroundImage) {
      this.keep(this.add.image(310, 855, this.getPlayerBoxBackgroundPreviewTexture(this.playerBoxBackgroundImage))
        .setDisplaySize(410, 126).setAlpha(0.92).setDepth(1));
    }
    this.keep(this.add.rectangle(310, 855, 410, 126, 0x10231c, 0.22)
      .setInteractive({ useHandCursor: true })
      .on("pointerdown", () => { playSoundEffect("ui"); this.choosePlayerBoxBackgroundImage(); }));
    const playerBoxPreview = this.keep(this.add.image(166, 855, this.getPlayerBoxPreviewTexture(this.playerBoxImage, this.playerProfile.avatar))
      .setDisplaySize(60, 60).setInteractive({ useHandCursor: true }).setDepth(3));
    playerBoxPreview.on("pointerdown", () => { playSoundEffect("ui"); this.choosePlayerBoxImage(); });
    playerBoxPreview.on("pointerover", () => playerBoxPreview.setDisplaySize(66, 66));
    playerBoxPreview.on("pointerout", () => playerBoxPreview.setDisplaySize(60, 60));
    this.keep(fitGameText(addGameText(this, 210, 833, this.playerProfile.name || "플레이어", {
      color: "#ffffff", fontSize: 19, fontStyle: "bold", stroke: "#087a52", strokeThickness: 1,
    }).setOrigin(0, 0.5), 270, 30));
    this.keep(addGameText(this, 210, 878, "120점", {
      color: "#ffffff", fontSize: 24, fontStyle: "bold", stroke: "#087a52", strokeThickness: 1,
    }).setOrigin(0, 0.5));
    this.keep(addGameText(this, 475, 891, "배경 변경", {
      color: "#eafff5", fontSize: 12, fontStyle: "bold",
    }).setOrigin(1, 0.5).setDepth(3));
    this.keep(this.add.circle(780, 855, 68, 0xf8f7f2, 1).setStrokeStyle(2, 0x345640));
    const marblePreview = this.keep(this.add.image(780, 855, this.getMarblePreviewTexture(this.marbleAppearance))
      .setDisplaySize(112, 112).setInteractive({ useHandCursor: true }));
    marblePreview.on("pointerdown", () => { playSoundEffect("ui"); this.chooseMarbleImage(); });
    marblePreview.on("pointerover", () => marblePreview.setDisplaySize(118, 118));
    marblePreview.on("pointerout", () => marblePreview.setDisplaySize(112, 112));
    this.keep(addGameText(this, 780, 934, "눌러서 사진 변경", {
      color: "#61736c", fontSize: 12, fontStyle: "bold",
    }).setOrigin(0.5));
    this.keep(addGameText(this, 310, 934, "얼굴 이미지를 누르면 변경 · 박스를 누르면 배경 변경", {
      color: "#61736c", fontSize: 12, align: "center",
    }).setOrigin(0.5));
    this.keep(addUiButton(this, 545, 960, 340, 58, "이름 · 프로필 동물 변경", () => {
      playSoundEffect("ui");
      void this.editPlayerProfile();
    }, { tone: "quiet", fontSize: 15, radius: 15 }));
    this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 1020, "사용할 구슬을 선택하세요", {
      color: "#73786f", fontSize: 16,
    }).setOrigin(0.5));

    ANIMAL_MARBLE_OPTIONS.forEach((animal, index) => {
      const row = Math.floor(index / 4);
      const column = index % 4;
      const x = 150 + column * 260;
      const y = 1080 + row * 96;
      const selected = this.marbleAppearance.kind === "animal" && this.marbleAppearance.animal === animal.id;
      const art = this.keep(addUiPanel(this, x, y - 4, 210, 86, {
        fill: selected ? UI_COLORS.selected : UI_COLORS.paper,
        stroke: selected ? UI_COLORS.gold : UI_COLORS.line,
        strokeWidth: selected ? 2 : 1,
        radius: 16,
      }));
      this.keep(this.add.image(x - 63, y - 4, this.getMarblePreviewTexture({ kind: "animal", animal: animal.id }))
        .setDisplaySize(58, 58));
      this.keep(addGameText(this, x - 25, y - 4, animal.name, {
        color: "#39483d", fontSize: 17, fontStyle: "bold",
      }).setOrigin(0, 0.5));
      this.keep(this.add.rectangle(x, y - 4, 210, 86, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true })
        .on("pointerover", () => art.setFillStyle(selected ? 0xead9ac : UI_COLORS.raised, 1))
        .on("pointerout", () => art.setFillStyle(selected ? UI_COLORS.selected : UI_COLORS.paper, 1))
        .on("pointerdown", () => { void this.selectAnimalMarble(animal.id); }));
    });
    this.addActionButton(1340, "기본 이미지로 되돌리기", "플레이어 이미지, 박스 배경, 구슬 이미지를 기본값으로 초기화", () => {
      void this.resetProfileImages();
    });
    if (this.customizationMessage) this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 1450, this.customizationMessage, {
      color: "#e0a28d", fontSize: 16, align: "center", wordWrap: { width: 720 },
    }).setOrigin(0.5));
    this.addBackButton(1735);
  }

  private getPlayerBoxPreviewTexture(dataUrl: string | null, avatar: string) {
    const imageKey = dataUrl ?? avatar;
    let hash = 2166136261;
    for (let index = 0; index < imageKey.length; index += 1) {
      hash = Math.imul(hash ^ imageKey.charCodeAt(index), 16777619);
    }
    const key = `player-box-preview-${(hash >>> 0).toString(36)}`;
    if (this.textures.exists(key)) return key;
    const texture = this.textures.createCanvas(key, 96, 96);
    if (!texture) return this.getMarblePreviewTexture({ kind: "animal", animal: "lion" });
    const draw = (image?: HTMLImageElement) => {
      const context = texture.getContext();
      context.clearRect(0, 0, 96, 96);
      context.save();
      context.beginPath();
      context.arc(48, 48, 45, 0, Math.PI * 2);
      context.clip();
      if (image) {
        const size = Math.min(image.naturalWidth, image.naturalHeight);
        context.drawImage(image, (image.naturalWidth - size) / 2, (image.naturalHeight - size) / 2, size, size, 0, 0, 96, 96);
      } else {
        context.fillStyle = "#e8f2eb";
        context.fillRect(0, 0, 96, 96);
        context.font = "60px 'Segoe UI Emoji','Apple Color Emoji',sans-serif";
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(avatar, 48, 51);
      }
      context.restore();
      context.lineWidth = 3;
      context.strokeStyle = "rgba(255,255,255,0.9)";
      context.beginPath();
      context.arc(48, 48, 45, 0, Math.PI * 2);
      context.stroke();
      texture.refresh();
    };
    if (dataUrl) {
      const image = new Image();
      image.onload = () => draw(image);
      image.onerror = () => draw();
      image.src = dataUrl;
    } else {
      draw();
    }
    return key;
  }

  private getPlayerBoxBackgroundPreviewTexture(dataUrl: string) {
    let hash = 2166136261;
    for (let index = 0; index < dataUrl.length; index += 1) {
      hash = Math.imul(hash ^ dataUrl.charCodeAt(index), 16777619);
    }
    const key = `player-box-background-preview-${(hash >>> 0).toString(36)}`;
    if (this.textures.exists(key)) return key;
    const width = 410;
    const height = 126;
    const texture = this.textures.createCanvas(key, width, height);
    if (!texture) return "ui-button-green";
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
      context.roundRect(0, 0, width, height, 18);
      context.clip();
      context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, width, height);
      context.restore();
      texture.refresh();
    };
    image.src = dataUrl;
    return key;
  }

  private getMarblePreviewTexture(appearance: ReturnType<typeof loadMarbleAppearance>) {
    const key = appearance.kind === "animal"
      ? `marble-preview-${appearance.animal}`
      : `marble-preview-${marbleAppearanceTextureId(appearance)}`;
    if (this.textures.exists(key)) return key;
    const texture = this.textures.createCanvas(key, 96, 96);
    if (!texture) return "marble_green_polished";
    const draw = (image?: CanvasImageSource) => {
      const artwork = createMarbleArtwork(appearance, false, image);
      texture.getContext().clearRect(0, 0, 96, 96);
      texture.getContext().drawImage(artwork, 0, 0);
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
        try {
          const square = Math.min(image.naturalWidth, image.naturalHeight);
          const canvas = document.createElement("canvas");
          canvas.width = 160;
          canvas.height = 160;
          const context = canvas.getContext("2d");
          if (!context) throw new Error("이미지를 처리하지 못했습니다.");
          context.drawImage(
            image,
            (image.naturalWidth - square) / 2,
            (image.naturalHeight - square) / 2,
            square,
            square,
            0,
            0,
            160,
            160,
          );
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

  private choosePlayerBoxImage() {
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
        try {
          const square = Math.min(image.naturalWidth, image.naturalHeight);
          const canvas = document.createElement("canvas");
          canvas.width = 128;
          canvas.height = 128;
          const context = canvas.getContext("2d");
          if (!context) throw new Error("이미지를 처리하지 못했습니다.");
          context.drawImage(
            image,
            (image.naturalWidth - square) / 2,
            (image.naturalHeight - square) / 2,
            square,
            square,
            0,
            0,
            128,
            128,
          );
          let dataUrl = canvas.toDataURL("image/webp", 0.74);
          if (!dataUrl.startsWith("data:image/webp")) dataUrl = canvas.toDataURL("image/jpeg", 0.74);
          if (dataUrl.length > 140_000) throw new Error("이미지 용량을 줄이지 못했습니다. 다른 사진을 선택해 주세요.");
          if (!savePlayerBoxImage(dataUrl)) throw new Error("저장 공간이 부족합니다. 다른 이미지를 선택해 주세요.");
          this.playerBoxImage = dataUrl;
          this.playerProfile = { ...this.playerProfile, boxImage: dataUrl };
          const profile = await loadSignedInPlayerProfile();
          const synced = profile
            ? await saveSignedInPlayerProfile({ ...profile, boxImage: dataUrl })
            : null;
          this.customizationMessage = synced === true
            ? "플레이어 박스 이미지를 계정과 이 기기에 저장했습니다."
            : synced === false
              ? "이 기기에는 적용했지만 계정 저장에 실패했습니다."
              : "플레이어 박스 이미지를 이 기기에 저장했습니다.";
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
        try {
          const canvas = document.createElement("canvas");
          canvas.width = 360;
          canvas.height = 112;
          const context = canvas.getContext("2d");
          if (!context) throw new Error("이미지를 처리하지 못했습니다.");
          const targetRatio = canvas.width / canvas.height;
          const sourceRatio = image.naturalWidth / image.naturalHeight;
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
          context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
          let dataUrl = canvas.toDataURL("image/webp", 0.68);
          if (!dataUrl.startsWith("data:image/webp")) dataUrl = canvas.toDataURL("image/jpeg", 0.68);
          if (dataUrl.length > 140_000) throw new Error("이미지 용량을 줄이지 못했습니다. 다른 사진을 선택해 주세요.");
          if (!savePlayerBoxBackgroundImage(dataUrl)) throw new Error("저장 공간이 부족합니다. 다른 이미지를 선택해 주세요.");
          this.playerBoxBackgroundImage = dataUrl;
          this.playerProfile = { ...this.playerProfile, boxBackgroundImage: dataUrl };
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

  private addHeading(title: string) {
    this.keep(addUiPanel(this, GAME_WINDOW_WIDTH / 2, 500, 680, 92, {
      fill: UI_COLORS.ink, stroke: UI_COLORS.green, radius: 12,
    }));
    this.keep(this.add.rectangle(204, 500, 4, 40, UI_COLORS.gold).setOrigin(0.5));
    this.keep(fitGameText(addGameText(this, GAME_WINDOW_WIDTH / 2, 526, title, {
      color: "#faf7ef", fontSize: 30, fontStyle: "bold",
    }).setOrigin(0.5), 580, 48));
  }

  private addBackButton(y = 1450, action: () => void = () => this.showMenu()) {
    const back = addUiButton(this, GAME_WINDOW_WIDTH / 2, y, 220, 62, "← 로비", () => {
      playSoundEffect("ui");
      action();
    }, { tone: "quiet", fontSize: 17, radius: 12 });
    this.keep(back);
  }

  private showStart() {
    this.clearView();
    this.addHeading("게임 시작");
    this.drawModePicker();
    this.drawPlayerCountPicker(990);
    if (this.playMode === "pve") {
      this.drawAiDifficultyPicker();
      this.addActionButton(1410, "대전 시작", `나 1명 · 컴퓨터 ${this.playerCount - 1}명 · ${GAME_MAPS[this.selectedMap].name}`, () => {
        this.scene.start("Game", {
          initialMapIndex: this.selectedMap,
          initialPlayerCount: this.playerCount,
          marbleAppearances: this.getPlayerMarbleAppearances(this.playerCount),
          computerPlayerIds: Array.from({ length: this.playerCount - 1 }, (_, index) => index + 1),
          aiDifficulty: this.aiDifficulty,
        });
      });
    } else {
      const saved = hasSavedProgress(this.playerCount);
      if (saved) {
        this.addActionButton(1230, "이어하기", `${this.playerCount}인 · 저장된 진행 상황`, () => {
          this.scene.start("Game", {
            resumeSavedGame: true,
            initialPlayerCount: this.playerCount,
            marbleAppearances: this.getPlayerMarbleAppearances(this.playerCount),
          });
        });
        this.addActionButton(1380, "새 게임", `${this.playerCount}인 · ${GAME_MAPS[this.selectedMap].name}`, () => {
          this.showNewGameConfirm();
        });
      } else {
        this.addActionButton(1290, "게임 시작", `${this.playerCount}인 · ${GAME_MAPS[this.selectedMap].name}`, () => {
          this.scene.start("Game", {
            initialMapIndex: this.selectedMap,
            initialPlayerCount: this.playerCount,
            marbleAppearances: this.getPlayerMarbleAppearances(this.playerCount),
          });
        });
      }
    }
    this.addBackButton(1650);
  }

  private drawModePicker() {
    this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 750, "플레이 방식", {
      color: "#34473b", fontSize: 19, fontStyle: "bold",
    }).setOrigin(0.5));
    ([
      { mode: "local" as const, x: 355, label: "함께 플레이" },
      { mode: "pve" as const, x: 725, label: "PvE · 컴퓨터 대전" },
    ]).forEach(({ mode, x, label }) => {
      const selected = this.playMode === mode;
      this.keep(addUiButton(this, x, 810, 320, 62, label, () => {
        playSoundEffect("ui");
        this.playMode = mode;
        this.showStart();
      }, { tone: selected ? "primary" : "secondary", fontSize: 18, radius: 14 }));
    });
  }

  private drawAiDifficultyPicker() {
    this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 1130, "컴퓨터 난이도", {
      color: "#34473b", fontSize: 19, fontStyle: "bold",
    }).setOrigin(0.5));
    const choices: Array<{ value: AiDifficulty; label: string }> = [
      { value: "easy", label: "쉬움" },
      { value: "normal", label: "보통" },
      { value: "hard", label: "어려움" },
    ];
    choices.forEach(({ value, label }, index) => {
      const x = GAME_WINDOW_WIDTH / 2 + (index - 1) * 150;
      const selected = this.aiDifficulty === value;
      this.keep(addUiButton(this, x, 1185, 124, 54, label, () => {
        playSoundEffect("ui");
        this.aiDifficulty = value;
        this.showStart();
      }, { tone: selected ? "primary" : "secondary", fontSize: 17, radius: 14 }));
    });
  }

  private showOnline() {
    this.clearView();
    this.onlineScreenActive = true;
    this.addHeading("온라인 대전");
    if (!isOnlineConfigured()) {
      this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 820, "온라인 설정이 아직 연결되지 않았습니다.\n관리자가 배포 설정을 확인해 주세요.", {
        color: "#e0a28d", fontSize: 21, align: "center", lineSpacing: 12,
      }).setOrigin(0.5));
      this.addBackButton();
      return;
    }
    this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 755, "공개 대기실에서 방을 골라 입장할 수 있습니다.", {
      color: "#73786f", fontSize: 18, fontStyle: "bold",
    }).setOrigin(0.5));
    this.addActionButton(865, "방 만들기", "제목과 비밀번호를 한 번에 설정합니다", () => this.showRoomCreateForm());
    this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 965, "참여 가능한 방", {
      color: "#34473b", fontSize: 22, fontStyle: "bold",
    }).setOrigin(0.5));
    if (!this.onlineDirectory) {
      this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 1100, this.onlineMessage || "방 목록을 불러오는 중…", {
        color: "#73786f", fontSize: 18, align: "center", wordWrap: { width: 690 },
      }).setOrigin(0.5));
      void this.connectOnlineDirectory();
    } else if (this.onlineListings.length === 0) {
      this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 1100, "현재 열려 있는 방이 없습니다.\n새 방을 만들어 다른 플레이어를 초대해 보세요.", {
        color: "#73786f", fontSize: 18, align: "center", lineSpacing: 10,
      }).setOrigin(0.5));
    } else {
      this.onlineListings.slice(0, 4).forEach((listing, index) => this.drawOnlineRoomRow(listing, 1030 + index * 104));
    }
    if (this.onlineMessage) this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 1450, this.onlineMessage, {
      color: "#e0a28d", fontSize: 17, align: "center", wordWrap: { width: 720 },
    }).setOrigin(0.5));
    this.addBackButton(1600);
  }

  private async connectOnlineDirectory() {
    if (this.onlineDirectoryConnecting || this.onlineDirectory) return;
    this.onlineDirectoryConnecting = true;
    try {
      const directory = new OnlineDirectory();
      await directory.connect();
      this.onlineDirectory = directory;
      directory.onRoomsChanged((rooms) => {
        this.onlineListings = rooms;
        if (this.onlineScreenActive) this.showOnline();
      });
    } catch (error) {
      this.onlineMessage = error instanceof Error ? error.message : "방 목록을 불러오지 못했습니다.";
      if (this.onlineScreenActive) this.showOnline();
    } finally {
      this.onlineDirectoryConnecting = false;
    }
  }

  private drawOnlineRoomRow(listing: OnlineRoomListing, y: number) {
    const x = GAME_WINDOW_WIDTH / 2;
    const width = 760;
    const height = 88;
    const roomCard = this.keep(addUiPanel(this, x, y, width, height, { fill: UI_COLORS.paper, stroke: UI_COLORS.line }));
    this.keep(fitGameText(addGameText(this, x - width / 2 + 24, y - 15, `${listing.hasPassword ? "비밀번호 · " : ""}${listing.title}`, {
      color: "#25352d", fontSize: 19, fontStyle: "bold", wordWrap: { width: 500 },
    }).setOrigin(0, 0.5), 500, 48));
    this.keep(addGameText(this, x + width / 2 - 24, y - 15, `${listing.playerCount}/4`, {
      color: "#34473b", fontSize: 17, fontStyle: "bold",
    }).setOrigin(1, 0.5));
    this.keep(addGameText(this, x + width / 2 - 24, y + 17, "참가하기 →", {
      color: "#345640", fontSize: 14, fontStyle: "bold",
    }).setOrigin(1, 0.5));
    const hitTarget = this.keep(this.add.rectangle(x, y, width, height, 0xffffff, 0.001)
      .setInteractive({ useHandCursor: true })
      .on("pointerdown", () => { void this.joinOnlineRoom(listing); }));
    hitTarget.on("pointerover", () => roomCard.setScale(1.015));
    hitTarget.on("pointerout", () => roomCard.setScale(1));
  }

  private showRoomCreateForm() {
    this.onlineScreenActive = false;
    this.keep(this.add.rectangle(
      GAME_WINDOW_WIDTH / 2,
      GAME_WINDOW_HEIGHT / 2,
      GAME_WINDOW_WIDTH,
      GAME_WINDOW_HEIGHT,
      0x18231d,
      0.48,
    ).setDepth(100).setInteractive());

    const panel = document.createElement("section");
    panel.setAttribute("aria-labelledby", "room-form-title");
    panel.style.cssText = [
      "box-sizing:border-box", "width:min(700px,90vw)", "padding:34px 38px 30px",
      "border:1px solid #d8d1c2", "border-radius:16px", "background:#faf7ef",
      "box-shadow:0 16px 40px rgba(25,39,35,.24)", "color:#192723",
      "font-family:'Kenney Future Narrow','Gowun Dodum','Trebuchet MS','Malgun Gothic',sans-serif", "line-height:1.5",
    ].join(";");
    panel.innerHTML = `
      <form id="room-create-form" style="margin:0">
        <h2 id="room-form-title" style="margin:0 0 8px;font-size:30px;text-align:center">방 만들기</h2>
        <p style="margin:0 0 26px;color:#6f756f;font-size:18px;text-align:center">방 제목과 비밀번호를 설정하세요.</p>
        <label for="room-title" style="display:block;margin-bottom:8px;font-size:18px;font-weight:700">방 제목</label>
        <input id="room-title" name="title" type="text" minlength="2" maxlength="24" required
          placeholder="2~24자" autocomplete="off"
          style="box-sizing:border-box;width:100%;height:72px;padding:0 20px;border:1px solid #d8d1c2;border-radius:10px;background:#f3efe4;color:#192723;font:inherit;font-size:22px;outline-color:#286047">
        <label for="room-password-enabled" style="display:flex;align-items:center;gap:14px;min-height:120px;margin-top:14px;font-size:19px;font-weight:700;cursor:pointer">
          <input id="room-password-enabled" type="checkbox" style="width:26px;height:26px;accent-color:#d3a949">
          비밀번호 설정
        </label>
        <div id="room-password-row" hidden>
          <label for="room-password" style="display:block;margin:0 0 8px;font-size:18px;font-weight:700">방 비밀번호</label>
          <input id="room-password" name="password" type="password" minlength="4" maxlength="32"
            placeholder="4자 이상" autocomplete="new-password"
          style="box-sizing:border-box;width:100%;height:72px;padding:0 20px;border:1px solid #d8d1c2;border-radius:10px;background:#f3efe4;color:#192723;font:inherit;font-size:22px;outline-color:#286047">
        </div>
        <div id="room-form-message" role="status" aria-live="polite" style="min-height:32px;margin-top:12px;color:#a45f4e;font-size:17px"></div>
        <div style="display:flex;gap:14px;margin-top:8px">
          <button id="room-create-submit" type="submit" style="flex:1;min-height:64px;border:1px solid #194432;border-radius:10px;background:#286047;color:#faf7ef;font:inherit;font-size:19px;font-weight:700;cursor:pointer">방 만들기</button>
          <button id="room-create-cancel" type="button" style="flex:1;min-height:64px;border:1px solid #d8d1c2;border-radius:10px;background:#f3efe4;color:#192723;font:inherit;font-size:19px;font-weight:700;cursor:pointer">취소</button>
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
      void this.createOnlineRoom(title, password, message, submitButton);
    });
  }

  private async createOnlineRoom(
    title: string,
    password: string,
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
      this.onlineRoom = await OnlineRoom.create(title, password, this.onlineDirectory, this.marbleAppearance, profile);
      this.showWaitingRoom();
    } catch (error) {
      message.textContent = error instanceof Error ? error.message : "방을 만들지 못했습니다. 다시 시도해 주세요.";
      submitButton.disabled = false;
      submitButton.textContent = "다시 만들기";
    }
  }

  private async joinOnlineRoom(listing: OnlineRoomListing) {
    if (!this.onlineDirectory) return;
    if (listing.playerCount >= 4) {
      this.onlineMessage = "이미 최대 인원이 참가한 방입니다.";
      this.showOnline();
      return;
    }
    const password = listing.hasPassword ? window.prompt("방 비밀번호를 입력해 주세요.") : "";
    if (password === null) return;
    this.onlineMessage = "방에 참가하고 있습니다…";
    this.showOnline();
    try {
      const profile = await this.getCurrentPlayerProfile();
      this.onlineRoom = await OnlineRoom.join(listing, password, this.onlineDirectory, this.marbleAppearance, profile);
      this.showWaitingRoom();
    } catch (error) {
      this.onlineMessage = error instanceof Error ? error.message : "방에 참가하지 못했습니다.";
      this.showOnline();
    }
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
    this.addHeading("대기실");
    this.keep(fitGameText(addGameText(this, GAME_WINDOW_WIDTH / 2, 770, room.title, {
      color: "#34473b", fontSize: 18, fontStyle: "bold",
    }).setOrigin(0.5), 720, 36));
    this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 825, room.hasPassword ? "비밀번호 설정됨" : "공개 방", {
      color: "#25352d", fontSize: 30, fontStyle: "bold",
    }).setOrigin(0.5));
    const roomInvite = this.keep(fitGameText(addGameText(this, GAME_WINDOW_WIDTH / 2, 875,
      `초대 코드 ${room.code} · 눌러서 복사${room.hasPassword ? " · 비밀번호는 따로 전달하세요" : ""}`, {
        color: "#345640", fontSize: 16, fontStyle: "bold",
      }).setOrigin(0.5), 760, 38).setInteractive({ useHandCursor: true }));
    roomInvite.on("pointerdown", () => {
      if (!navigator.clipboard) {
        window.alert(`방 코드: ${room.code}${room.hasPassword ? "\n방 비밀번호도 따로 전달하세요." : ""}`);
        return;
      }
      void navigator.clipboard.writeText(room.code)
        .then(() => window.alert("방 코드를 복사했습니다. 친구에게 공유해 주세요."))
        .catch(() => window.alert(`방 코드: ${room.code}${room.hasPassword ? "\n방 비밀번호도 따로 전달하세요." : ""}`));
    });
    this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 940, "참가자", {
      color: "#34473b", fontSize: 20, fontStyle: "bold",
    }).setOrigin(0.5));
    this.keep(addUiPanel(this, GAME_WINDOW_WIDTH / 2, 1055, 760, 250, {
      fill: UI_COLORS.paper, stroke: UI_COLORS.line, radius: 20,
    }));
    const roster = this.keep(fitGameText(addGameText(this, GAME_WINDOW_WIDTH / 2, 1035, "연결 중…", {
      color: "#39483d", fontSize: 22, align: "center", lineSpacing: 16,
    }).setOrigin(0.5), 700, 190));
    const updateRoster = (players: OnlinePlayer[]) => {
      if (!roster.active) return;
      roster.setText(players.slice(0, 4).map((player, index) =>
        `${player.profile.avatar} ${player.profile.name === "플레이어" ? `플레이어 ${index + 1}` : player.profile.name}${player.isHost ? " · 방장" : ""}${player.playerId === room.playerId ? " (나)" : ""}`,
      ).join("\n"));
      fitGameText(roster, 700, 190);
      startButton?.setAlpha(room.isHost && players.length >= 2 ? 1 : 0.45);
    };
    let startButton: ReturnType<typeof addUiActionButton> | null = null;
    room.onPlayersChanged(updateRoster);
    room.onClosed(() => {
      void room.leave();
      this.onlineRoom = null;
      this.onlineMessage = "방장이 대기실을 종료했습니다.";
      this.showOnline();
    });
    if (room.isHost) {
      const buttonY = 1260;
      startButton = this.keep(addUiActionButton(this, GAME_WINDOW_WIDTH / 2, buttonY, 570, 116,
        "게임 시작", "2~4명이 모이면 시작할 수 있습니다", () => {
        const players = room.players.slice(0, 4);
        if (players.length < 2 || players.length > 4) return;
        const info: OnlineStartInfo = {
          mapIndex: this.selectedMap,
          obstacleSeed: (Math.random() * 0xffffffff) >>> 0,
          obstaclesEnabled: this.obstaclesEnabled,
          playerIds: players.map((player) => player.playerId),
          playerAppearances: players.map((player) => player.appearance),
          playerProfiles: players.map((player) => player.profile),
        };
        void room.startGame(info).then((sent) => {
          if (sent) this.launchOnlineGame(room, info);
        });
      }, { tone: "primary", radius: 18 }));
    } else {
      this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 1260, "방장이 게임을 시작할 때까지 기다려 주세요.", {
        color: "#73786f", fontSize: 19,
      }).setOrigin(0.5));
      room.onGameStarted((info) => this.launchOnlineGame(room, info));
    }
    updateRoster(room.players);
    this.addBackButton(1530, () => {
      if (room.isHost) void room.close(); else void room.leave();
      this.onlineRoom = null;
      this.showMenu();
    });
  }

  private launchOnlineGame(room: OnlineRoom, info: OnlineStartInfo) {
    if (this.onlineRoom !== room) return;
    if (
      info.playerIds.length < 2 || info.playerIds.length > 4 ||
      !info.playerIds.includes(room.playerId) ||
      !Number.isInteger(info.mapIndex) || info.mapIndex < 0 || info.mapIndex >= GAME_MAPS.length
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

  private getPlayerMarbleAppearances(count: number) {
    const defaults = ["cat", "dog", "rabbit", "fox"] as const;
    return Array.from({ length: count }, (_, index) => index === 0
      ? this.marbleAppearance
      : { kind: "animal" as const, animal: defaults[(index - 1) % defaults.length] });
  }

  private drawPlayerCountPicker(y: number) {
    this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, y - 55, this.playMode === "pve" ? "전체 인원 (나 포함)" : "플레이 인원", {
      color: "#34473b", fontSize: 20, fontStyle: "bold",
    }).setOrigin(0.5));
    for (let count = 2; count <= 4; count += 1) {
      const x = GAME_WINDOW_WIDTH / 2 + (count - 3) * 145;
      const selected = count === this.playerCount;
      this.keep(addUiButton(this, x, y, 116, 60, `${count}인`, () => {
        playSoundEffect("ui");
        this.playerCount = count;
        this.showStart();
      }, { tone: selected ? "primary" : "secondary", fontSize: 21, radius: 12 }));
    }
  }

  private showNewGameConfirm() {
    this.clearView();
    this.addHeading("새 게임을 시작할까요?");
    this.keep(addGameText(this, GAME_WINDOW_WIDTH / 2, 790, "저장된 진행 상황이 삭제됩니다.", {
      color: "#e0a28d", fontSize: 22, fontStyle: "bold",
    }).setOrigin(0.5));
    this.addActionButton(930, "확인하고 새 게임", `${this.playerCount}인 · ${GAME_MAPS[this.selectedMap].name} 맵으로 시작`, () => {
      clearSavedProgress();
      this.scene.start("Game", {
        initialMapIndex: this.selectedMap,
        initialPlayerCount: this.playerCount,
        marbleAppearances: this.getPlayerMarbleAppearances(this.playerCount),
      });
    });
    this.addActionButton(1100, "취소", "이어하기 선택 화면으로 돌아갑니다", () => this.showStart());
  }

  private addActionButton(y: number, title: string, sub: string, action: () => void) {
    const primary = /시작|확인하고 새 게임|방 만들기/.test(title);
    const button = addUiActionButton(this, GAME_WINDOW_WIDTH / 2, y, 610, 112, title, sub, () => {
      playSoundEffect("ui");
      action();
    }, { tone: primary ? "primary" : "secondary", radius: 18 });
    this.keep(button);
  }

  private showSound() {
    this.clearView();
    this.soundSettings = loadSoundSettings();
    this.addHeading("사운드 설정");
    this.addSoundControl(830, "배경음악", "bgmEnabled", "bgmVolume");
    this.addSoundControl(1100, "효과음", "sfxEnabled", "sfxVolume");
    this.addBackButton();
  }

  private addSoundControl(
    y: number,
    label: string,
    enabledSetting: "bgmEnabled" | "sfxEnabled",
    volumeSetting: "bgmVolume" | "sfxVolume",
  ) {
    const centerX = GAME_WINDOW_WIDTH / 2;
    this.keep(addUiPanel(this, centerX, y, 650, 238, {
      fill: UI_COLORS.paper, stroke: UI_COLORS.line, radius: 18,
    }));
    const toggle = this.keep(addUiButton(this, centerX, y - 62, 300, 50, "", () => {
      this.soundSettings[enabledSetting] = !this.soundSettings[enabledSetting];
      saveSoundSettings(this.soundSettings);
      update();
      if (enabledSetting === "bgmEnabled") updateBackgroundMusic();
      playSoundEffect("ui");
    }, { tone: "primary", fontSize: 18, radius: 14 }));
    const volumeText = this.keep(addGameText(this, centerX, y - 8, "", {
      color: "#4b5d50", fontSize: 17, fontStyle: "bold",
    }).setOrigin(0.5));
    const sliderY = y + 58;
    const sliderWidth = 450;
    const left = centerX - sliderWidth / 2;
    const track = this.keep(this.add.rectangle(centerX, sliderY, sliderWidth, 14, 0x53645a));
    const fill = this.keep(this.add.rectangle(left, sliderY, 0, 14, 0x345640).setOrigin(0, 0.5));
    const knob = this.keep(this.add.circle(left, sliderY, 15, 0x345640).setStrokeStyle(2, 0xf2f0df));
    const hitArea = this.keep(this.add.rectangle(centerX, sliderY, sliderWidth, 56, 0xffffff, 0.001)
      .setInteractive({ useHandCursor: true }));
    const update = () => {
      const enabled = this.soundSettings[enabledSetting];
      const volume = this.soundSettings[volumeSetting];
      toggle.setText(`${label}  ${enabled ? "켜짐 ●" : "꺼짐 ○"}`);
      volumeText.setText(`${volume}%`);
      fill.width = sliderWidth * volume / 100;
      knob.setX(left + sliderWidth * volume / 100);
      track.setFillStyle(enabled ? 0x62747a : 0x454d50);
      fill.setFillStyle(enabled ? 0x345640 : 0x858585);
      knob.setAlpha(enabled ? 1 : 0.55);
    };
    let dragging = false;
    const setFromPointer = (pointer: Phaser.Input.Pointer) => {
      this.soundSettings[volumeSetting] = Math.round(
        Math.max(0, Math.min(1, (pointer.x - left) / sliderWidth)) * 100,
      );
      saveSoundSettings(this.soundSettings);
      update();
      if (volumeSetting === "bgmVolume") updateBackgroundMusic();
    };
    const onMove = (pointer: Phaser.Input.Pointer) => {
      if (dragging) setFromPointer(pointer);
    };
    const onUp = () => { dragging = false; };
    hitArea.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      dragging = true;
      setFromPointer(pointer);
      playSoundEffect("ui");
    });
    this.input.on("pointermove", onMove);
    this.input.on("pointerup", onUp);
    this.input.on("pointerupoutside", onUp);
    this.viewCleanups.push(() => {
      this.input.off("pointermove", onMove);
      this.input.off("pointerup", onUp);
      this.input.off("pointerupoutside", onUp);
    });
    update();
  }

  private showMap() {
    this.clearView();
    this.addHeading("맵 선택");
    GAME_MAPS.forEach((map, index) => {
      const x = GAME_WINDOW_WIDTH / 2;
      const y = 800 + index * 205;
      const selected = index === this.selectedMap;
      const cardArt = this.keep(addUiPanel(this, x, y, 590, 165, {
        fill: selected ? UI_COLORS.selected : UI_COLORS.paper,
        stroke: selected ? UI_COLORS.gold : UI_COLORS.line,
        strokeWidth: selected ? 2 : 1,
      }));
      const previewTexture = map.obstacleMaterial === "moss" ? "map-bg-grass"
        : map.obstacleMaterial === "stone" ? "map-bg-stone" : "map-bg-sandstone";
      this.keep(this.add.tileSprite(x + 185, y, 170, 112, previewTexture).setTileScale(1.5));
      const card = this.keep(this.add.rectangle(x, y, 590, 165, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true }));
      this.keep(addGameText(this, x - 215, y - 39, map.name, {
        color: "#25352d", fontSize: 26, fontStyle: "bold",
      }));
      const obstacleDescription = this.obstaclesEnabled ? `방해물 ${map.obstacles.length}개` : "방해물 없이 플레이";
      this.keep(addGameText(this, x - 215, y + 7, selected ? `선택됨 · ${obstacleDescription}` : obstacleDescription, {
        color: selected ? "#345640" : "#73786f", fontSize: 16,
      }));
      const preview = this.keep(this.add.graphics());
      const previewObstacles = map.obstacles.slice(0, 3);
      previewObstacles.forEach((obstacle) => {
        const scale = 0.48;
        const obstacleWidth = Math.max(8, obstacle.width * scale);
        const obstacleHeight = Math.max(8, obstacle.height * scale);
        const obstacleX = x + 185 + (obstacle.x - 300) * 0.32;
        const obstacleY = y + (obstacle.y - 600) * 0.09;
        const horizontal = obstacle.width >= obstacle.height;
        const block = this.keep(this.add.image(obstacleX, obstacleY, "map-block")
          .setDisplaySize(horizontal ? obstacleHeight : obstacleWidth,
            horizontal ? obstacleWidth : obstacleHeight)
          .setRotation(horizontal ? Math.PI / 2 : 0)
          .setTint(map.obstacleMaterial === "moss" ? 0x9bbda5 : map.obstacleMaterial === "stone" ? 0xa4b9c2 : 0xc5a77b));
        block.setAlpha(0.96);
      });
      map.holes.slice(0, 4).forEach((hole) => {
        const holeX = x + 185 + (hole.x - 300) * 0.32;
        const holeY = y + (hole.y - 600) * 0.09;
        this.keep(this.add.image(holeX, holeY, "map-hole").setDisplaySize(20, 20));
      });
      preview.lineStyle(2, selected ? UI_COLORS.gold : UI_COLORS.paper, selected ? 1 : 0.8)
        .strokeRoundedRect(x + 100, y - 56, 170, 112, 7);
      card.on("pointerover", () => cardArt.setFillStyle(selected ? 0xead9ac : UI_COLORS.raised, 1));
      card.on("pointerout", () => cardArt.setFillStyle(selected ? UI_COLORS.selected : UI_COLORS.paper, 1));
      card.on("pointerdown", () => {
        playSoundEffect("ui");
        this.selectedMap = index;
        saveMapSelection(index);
        this.showMap();
      });
    });
    const optionY = 1390;
    this.keep(addUiButton(this, GAME_WINDOW_WIDTH / 2, optionY - 5, 590, 78,
      `방해물 ${this.obstaclesEnabled ? "켜짐" : "꺼짐"}`, () => {
      playSoundEffect("ui");
      this.obstaclesEnabled = !this.obstaclesEnabled;
      saveObstaclesEnabled(this.obstaclesEnabled);
      this.showMap();
    }, { tone: this.obstaclesEnabled ? "primary" : "secondary", fontSize: 20, radius: 16 }));
    this.addBackButton(1555);
  }
}
