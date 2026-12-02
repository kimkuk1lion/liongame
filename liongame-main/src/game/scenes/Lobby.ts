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
  loadObstaclesEnabled,
  loadSoundSettings,
  saveMarbleAppearance,
  saveObstaclesEnabled,
  saveMapSelection,
  saveSoundSettings,
} from "../settings";
import { createMarbleArtwork, marbleAppearanceTextureId } from "../marbleArtwork";
import { isGuestMode, setGuestMode, supabase } from "../supabaseClient";
import { loadSignedInPlayerProfile, saveSignedInPlayerProfile } from "../profile";
import { loadPlayerRecords } from "../records";
import { loadAccountMarbleAppearance, saveAccountMarbleAppearance } from "../appearanceSync";
import {
  getFriends,
  getIncomingFriendRequests,
  getMyFriendCode,
  removeFriend,
  respondToFriendRequest,
  sendFriendRequest,
} from "../friends";

export class Lobby extends Scene {
  private viewObjects: Phaser.GameObjects.GameObject[] = [];
  private viewCleanups: Array<() => void> = [];
  private selectedMap = 0;
  private playerCount = 4;
  private playMode: "local" | "pve" = "local";
  private aiDifficulty: AiDifficulty = "normal";
  private marbleAppearance = loadMarbleAppearance();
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

  constructor() {
    super("Lobby");
  }

  preload() {
    // The lobby art is drawn with Phaser primitives, so no external image is needed.
  }

  create() {
    this.selectedMap = loadMapSelection(GAME_MAPS.length);
    this.obstaclesEnabled = loadObstaclesEnabled();
    this.soundSettings = loadSoundSettings();
    this.marbleAppearance = loadMarbleAppearance();
    startBackgroundMusic();
    this.drawLobbyBackdrop();
    this.drawMascot(GAME_WINDOW_WIDTH / 2, 285);
    this.add.text(GAME_WINDOW_WIDTH / 2, 464, "LION MARBLE", {
      color: "#f0f0e5", fontSize: 46, fontStyle: "bold", letterSpacing: 5,
    }).setOrigin(0.5);
    this.add.text(GAME_WINDOW_WIDTH / 2, 516, "ARENA  /  한 번의 샷으로 승부를 가르세요", {
      color: "#99aaa0", fontSize: 15, fontStyle: "bold", letterSpacing: 1,
    }).setOrigin(0.5);
    this.drawAccountControl();
    this.showMenu();
  }

  private drawAccountControl() {
    const label = this.add.text(GAME_WINDOW_WIDTH - 34, 42, isGuestMode() ? "게스트" : "계정", {
      color: "#e4e8d6", fontSize: 14, fontStyle: "bold", backgroundColor: "#203632",
      padding: { x: 17, y: 12 },
    }).setOrigin(1, 0).setInteractive({ useHandCursor: true });
    label.on("pointerdown", async () => {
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
    });
    if (supabase) {
      void supabase.auth.getSession().then(({ data }) => {
        if (!label.active) return;
        label.setText(data.session?.user ? "●  연결됨" : "게스트");
      });
    }
  }

  private drawLobbyBackdrop() {
    this.add.rectangle(0, 0, GAME_WINDOW_WIDTH, GAME_WINDOW_HEIGHT, 0x101817).setOrigin(0);
    this.add.rectangle(0, 0, GAME_WINDOW_WIDTH, 620, 0x192522).setOrigin(0);
    const decor = this.add.graphics();
    decor.fillStyle(0xc4d7a3, 0.035);
    decor.fillPoints([
      new Phaser.Geom.Point(158, 0), new Phaser.Geom.Point(365, 0),
      new Phaser.Geom.Point(635, 620), new Phaser.Geom.Point(512, 620),
    ], true);
    decor.fillStyle(0xc4d7a3, 0.025);
    decor.fillPoints([
      new Phaser.Geom.Point(740, 0), new Phaser.Geom.Point(890, 0),
      new Phaser.Geom.Point(650, 620), new Phaser.Geom.Point(560, 620),
    ], true);
    decor.lineStyle(1, 0x9bb0a0, 0.14);
    for (let index = 0; index < 5; index += 1) {
      decor.strokeCircle(540, 255, 210 + index * 48);
    }
    decor.fillStyle(0x090e0d, 0.28).fillEllipse(540, 601, 1040, 126);
    decor.lineStyle(1, 0xd5dcba, 0.14).strokeEllipse(540, 594, 1040, 126);
    decor.lineStyle(2, 0xc9d66a, 0.6).lineBetween(54, 621, 1026, 621);
    decor.lineStyle(1, 0x9bb0a0, 0.12);
    for (let index = 0; index < 8; index += 1) {
      const y = 1250 + index * 82;
      decor.lineBetween(72, y, 1008, y);
    }
    decor.lineStyle(1, 0x9bb0a0, 0.09);
    for (let index = -4; index <= 4; index += 1) {
      decor.lineBetween(540 + index * 16, 1220, 540 + index * 105, GAME_WINDOW_HEIGHT);
    }
  }

  private drawMascot(x: number, y: number) {
    const stage = this.add.graphics();
    stage.fillStyle(0x070c0b, 0.52).fillEllipse(x, y + 116, 210, 34);
    stage.fillStyle(0x32433b, 1).fillPoints([
      new Phaser.Geom.Point(x - 75, y + 91), new Phaser.Geom.Point(x + 75, y + 91),
      new Phaser.Geom.Point(x + 52, y + 111), new Phaser.Geom.Point(x - 52, y + 111),
    ], true);
    stage.fillStyle(0x4b5b4b, 1).fillEllipse(x, y + 91, 152, 34);
    stage.lineStyle(2, 0xcbd66e, 0.82).strokeEllipse(x, y + 91, 152, 34);
    stage.fillStyle(0xd4df90, 0.055).fillCircle(x, y - 2, 132);
    stage.lineStyle(1, 0xd8e0bd, 0.24).strokeCircle(x, y - 2, 103);
    stage.lineStyle(1, 0xcbd66e, 0.72).strokeCircle(x, y - 2, 94);
    const marbleTexture = this.getMarblePreviewTexture(this.marbleAppearance);
    this.heroMarble = this.add.image(x, y - 3, marbleTexture).setDisplaySize(152, 152);
    const glint = this.add.graphics();
    glint.fillStyle(0xffffff, 0.7).fillEllipse(x - 27, y - 57, 25, 8);
    glint.lineStyle(2, 0xffffff, 0.45).beginPath()
      .arc(x, y - 2, 74, Phaser.Math.DegToRad(208), Phaser.Math.DegToRad(290), false)
      .strokePath();
  }

  private clearView() {
    this.onlineScreenActive = false;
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
    if (this.heroMarble?.active) this.heroMarble.setTexture(this.getMarblePreviewTexture(this.marbleAppearance));
    const mainCard = (x: number, title: string, icon: string, color: number, action: () => void) => {
      const y = 855;
      const width = 430;
      const height = 280;
      const shadow = this.keep(this.add.graphics());
      shadow.fillStyle(0x070c0b, 0.45).fillRoundedRect(x - width / 2, y - height / 2 + 10, width, height, 18);
      const art = this.keep(this.add.graphics());
      const primary = color === 0x38a888;
      art.fillStyle(primary ? 0xd4df72 : 0x253530, 1).fillRoundedRect(x - width / 2, y - height / 2, width, height, 18);
      art.lineStyle(1, primary ? 0xf3f0d2 : 0x778a7d, 0.72).strokeRoundedRect(x - width / 2, y - height / 2, width, height, 18);
      art.fillStyle(primary ? 0xffffff : 0xd7e2d6, primary ? 0.12 : 0.045)
        .fillRoundedRect(x - width / 2 + 2, y - height / 2 + 2, width - 4, 5, 2);
      const plate = this.keep(this.add.rectangle(x, y, width, height, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true }));
      const iconPlate = this.keep(this.add.circle(x, y - 48, 51, primary ? 0x25382c : 0x344a40).setStrokeStyle(1, primary ? 0xede9c7 : 0x91a295, 0.58));
      this.drawIcon(icon, x, y - 48, 0.72);
      this.keep(this.add.text(x, y + 50, title, {
        color: primary ? "#18251d" : "#f0f0e5", fontSize: 30, fontStyle: "bold",
      }).setOrigin(0.5));
      this.keep(this.add.text(x, y + 91, primary ? "로컬 플레이 · PvE" : "공개 방 찾기 · 친구와 대전", {
        color: primary ? "#3b4a32" : "#aab8ac", fontSize: 14,
      }).setOrigin(0.5));
      plate.on("pointerover", () => { iconPlate.setScale(1.06); });
      plate.on("pointerout", () => { iconPlate.setScale(1); });
      plate.on("pointerdown", () => { playSoundEffect("ui"); action(); });
    };
    mainCard(305, "플레이", "play", 0x38a888, () => this.showStart());
    mainCard(775, "온라인", "online", 0x598dcc, () => this.showOnline());

    const quickAction = (x: number, y: number, label: string, icon: string, action: () => void) => {
      const width = 430;
      const height = 94;
      const art = this.keep(this.add.graphics());
      art.fillStyle(0x202d28, 1).fillRoundedRect(x - width / 2, y - height / 2, width, height, 14);
      art.lineStyle(1, 0x63766a, 0.6).strokeRoundedRect(x - width / 2, y - height / 2, width, height, 14);
      const button = this.keep(this.add.rectangle(x, y, width, height, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true }));
      this.keep(this.add.circle(x - 145, y, 27, 0x3a4d40, 0.96));
      this.drawIcon(icon, x - 145, y, 0.36);
      this.keep(this.add.text(x - 92, y, label, {
        color: "#eeeede", fontSize: 20, fontStyle: "bold",
      }).setOrigin(0, 0.5));
      button.on("pointerdown", () => { playSoundEffect("ui"); action(); });
      button.on("pointerover", () => art.setAlpha(0.78));
      button.on("pointerout", () => art.setAlpha(1));
    };
    quickAction(305, 1065, GAME_MAPS[this.selectedMap].name, "map", () => this.showMap());
    quickAction(775, 1065, "사운드", "sound", () => this.showSound());

    const utilities = [
      { x: 170, label: "기록", icon: "record", action: () => { void this.showPlayerRecords(); } },
      { x: 415, label: "친구", icon: "friends", action: () => { void this.showFriends(); } },
      { x: 660, label: "프로필", icon: "profile", action: () => { void this.editPlayerProfile(); } },
      { x: 905, label: "구슬", icon: "marble", action: () => this.showMarbleCustomization() },
    ];
    utilities.forEach(({ x, label, icon, action }) => {
      const y = 1260;
      const art = this.keep(this.add.graphics());
      art.fillStyle(0x202d28, 1).fillRoundedRect(x - 105, y - 58, 210, 116, 14);
      art.lineStyle(1, 0x63766a, 0.52).strokeRoundedRect(x - 105, y - 58, 210, 116, 14);
      const button = this.keep(this.add.rectangle(x, y, 210, 116, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true }));
      this.keep(this.add.circle(x, y - 13, 27, 0x3a4d40));
      this.drawIcon(icon, x, y - 13, 0.34);
      this.keep(this.add.text(x, y + 31, label, {
        color: "#e7e7d6", fontSize: 18, fontStyle: "bold",
      }).setOrigin(0.5));
      button.on("pointerdown", () => { playSoundEffect("ui"); action(); });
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
    this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 770, "내 친구 코드", {
      color: "#d7dfcf", fontSize: 20, fontStyle: "bold",
    }).setOrigin(0.5));
    this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 835, code, {
      color: "#eef0dc", fontSize: 38, fontStyle: "bold", backgroundColor: "#172a24", padding: { x: 24, y: 12 },
    }).setOrigin(0.5));
    const copyCode = this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 910, "친구 코드 복사", {
      color: "#1c2b21", fontSize: 18, fontStyle: "bold", backgroundColor: "#c8d66c", padding: { x: 20, y: 12 },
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
    const saved = await saveSignedInPlayerProfile({ name: normalizedName, avatar });
    window.alert(saved
      ? `${avatar} ${normalizedName} 프로필을 계정에 저장했습니다.`
      : "프로필을 저장하지 못했습니다. 인터넷 연결을 확인해 주세요.");
  }

  private showMarbleCustomization() {
    this.clearView();
    this.marbleAppearance = loadMarbleAppearance();
    this.addHeading("구슬 커스터마이징");
    const currentAppearance = this.marbleAppearance;
    const selectedName = currentAppearance.kind === "animal"
      ? ANIMAL_MARBLE_OPTIONS.find(({ id }) => id === currentAppearance.animal)?.name ?? "사자"
      : "내 이미지";
    this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 755, `현재 구슬 · ${selectedName}`, {
      color: "#d7dfcf", fontSize: 20, fontStyle: "bold",
    }).setOrigin(0.5));
    this.keep(this.add.circle(GAME_WINDOW_WIDTH / 2, 865, 68, 0x263c35, 1).setStrokeStyle(2, 0xc8d66c));
    this.keep(this.add.image(GAME_WINDOW_WIDTH / 2, 865, this.getMarblePreviewTexture(this.marbleAppearance))
      .setDisplaySize(112, 112));
    this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 955, "사용할 구슬을 선택하세요", {
      color: "#b3c0ae", fontSize: 17,
    }).setOrigin(0.5));

    ANIMAL_MARBLE_OPTIONS.forEach((animal, index) => {
      const row = Math.floor(index / 4);
      const column = index % 4;
      const x = 150 + column * 260;
      const y = 1055 + row * 112;
      const selected = this.marbleAppearance.kind === "animal" && this.marbleAppearance.animal === animal.id;
      const art = this.keep(this.add.graphics());
      art.fillStyle(0x111f1b, 0.5).fillRoundedRect(x - 105, y - 43, 210, 86, 16);
      art.fillStyle(selected ? 0x45553b : 0x263c35, 1).fillRoundedRect(x - 105, y - 47, 210, 86, 16);
      art.lineStyle(selected ? 2 : 1, selected ? 0xc8d66c : 0x71867a, 0.9).strokeRoundedRect(x - 105, y - 47, 210, 86, 16);
      this.keep(this.add.image(x - 63, y - 4, this.getMarblePreviewTexture({ kind: "animal", animal: animal.id }))
        .setDisplaySize(58, 58));
      this.keep(this.add.text(x - 25, y - 4, animal.name, {
        color: "#e7e7d6", fontSize: 17, fontStyle: "bold",
      }).setOrigin(0, 0.5));
      this.keep(this.add.rectangle(x, y - 4, 210, 86, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true })
        .on("pointerdown", () => { void this.selectAnimalMarble(animal.id); }));
    });
    this.addActionButton(1320, "내 이미지 선택", "PNG · JPG · WebP · 사진 중앙을 동그랗게 잘라 적용", () => this.chooseMarbleImage());
    if (this.marbleAppearance.kind === "custom") {
      this.addActionButton(1475, "기본 동물로 바꾸기", "동물 구슬 목록에서 다시 선택할 수 있습니다", () => {
        void this.selectAnimalMarble("lion");
      });
    }
    if (this.customizationMessage) this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 1580, this.customizationMessage, {
      color: "#e0a28d", fontSize: 16, align: "center", wordWrap: { width: 720 },
    }).setOrigin(0.5));
    this.addBackButton(1710);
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
        this.showMarbleCustomization();
        return;
      }
      if (file.size > 8 * 1024 * 1024) {
        this.customizationMessage = "이미지는 8MB 이하 파일을 선택해 주세요.";
        this.showMarbleCustomization();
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
          this.showMarbleCustomization();
        }
      };
      image.onerror = () => {
        URL.revokeObjectURL(sourceUrl);
        this.customizationMessage = "이미지를 열지 못했습니다. 다른 파일을 선택해 주세요.";
        this.showMarbleCustomization();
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
    this.showMarbleCustomization();
  }

  private drawIcon(kind: string, x: number, y: number, scale = 1) {
    const g = this.keep(this.add.graphics());
    g.setScale(scale);
    g.setPosition(x * (1 - scale), y * (1 - scale));
    g.fillStyle(0xe6dcab, 1);
    if (kind === "play") {
      g.fillTriangle(x - 23, y - 34, x - 23, y + 34, x + 34, y);
    } else if (kind === "sound") {
      g.fillPoints([
        new Phaser.Geom.Point(x - 38, y - 16), new Phaser.Geom.Point(x - 18, y - 16),
        new Phaser.Geom.Point(x + 8, y - 37), new Phaser.Geom.Point(x + 8, y + 37),
        new Phaser.Geom.Point(x - 18, y + 16), new Phaser.Geom.Point(x - 38, y + 16),
      ], true);
      g.lineStyle(7, 0xe6dcab, 1).beginPath().arc(x + 7, y, 31, -0.85, 0.85, false).strokePath();
      g.lineStyle(6, 0xe6dcab, 0.8).beginPath().arc(x + 7, y, 48, -0.75, 0.75, false).strokePath();
    } else if (kind === "online") {
      g.lineStyle(8, 0xe6dcab, 1).strokeCircle(x - 18, y, 28);
      g.lineStyle(8, 0xe6dcab, 1).strokeCircle(x + 18, y, 28);
      g.lineBetween(x - 2, y - 18, x + 2, y - 18);
      g.lineBetween(x - 2, y + 18, x + 2, y + 18);
    } else if (kind === "record") {
      g.lineStyle(7, 0xe6dcab, 1).strokeRoundedRect(x - 32, y - 40, 64, 80, 10);
      g.lineStyle(5, 0xe6dcab, 1).lineBetween(x - 17, y - 15, x + 17, y - 15);
      g.lineBetween(x - 17, y, x + 17, y);
      g.lineBetween(x - 17, y + 15, x + 8, y + 15);
    } else if (kind === "friends") {
      g.fillCircle(x - 17, y - 11, 17).fillCircle(x + 19, y - 7, 14);
      g.fillEllipse(x - 12, y + 25, 44, 27).fillEllipse(x + 25, y + 24, 32, 24);
    } else if (kind === "profile") {
      g.fillCircle(x, y - 20, 19);
      g.fillEllipse(x, y + 22, 52, 34);
    } else if (kind === "marble") {
      g.lineStyle(7, 0xe6dcab, 1).strokeCircle(x, y, 39);
      g.fillStyle(0xe6dcab, 0.9).fillCircle(x - 12, y - 11, 8).fillCircle(x + 13, y - 9, 7);
      g.fillEllipse(x, y + 15, 25, 14);
    } else {
      g.lineStyle(7, 0xe6dcab, 1).beginPath().moveTo(x - 43, y - 28).lineTo(x - 8, y - 38)
        .lineTo(x + 12, y - 24).lineTo(x + 43, y - 34).lineTo(x + 43, y + 29)
        .lineTo(x + 12, y + 39).lineTo(x - 8, y + 25).lineTo(x - 43, y + 35).closePath().strokePath();
      g.lineStyle(5, 0xe6dcab, 0.85).beginPath().moveTo(x - 8, y - 38).lineTo(x - 8, y + 25)
        .moveTo(x + 12, y - 24).lineTo(x + 12, y + 39).strokePath();
    }
  }

  private addHeading(title: string) {
    const panel = this.keep(this.add.graphics());
    panel.fillStyle(0x192522, 0.94).fillRoundedRect(72, 604, GAME_WINDOW_WIDTH - 144, 92, 12);
    panel.lineStyle(1, 0x687a70, 0.68).strokeRoundedRect(72, 604, GAME_WINDOW_WIDTH - 144, 92, 12);
    panel.fillStyle(0xd4df72, 1).fillRoundedRect(72, 604, 5, 92, 2);
    this.keep(this.add.text(105, 630, "LION MARBLE   /   ARENA", {
      color: "#98aa9e", fontSize: 11, fontStyle: "bold", letterSpacing: 1,
    }).setOrigin(0, 0.5));
    this.keep(this.add.text(105, 662, title, {
      color: "#f0f0e5", fontSize: 25, fontStyle: "bold",
    }).setOrigin(0, 0.5));
  }

  private addBackButton(y = 1450, action: () => void = () => this.showMenu()) {
    const art = this.keep(this.add.graphics());
    art.fillStyle(0x253530, 1).fillRoundedRect(GAME_WINDOW_WIDTH / 2 - 135, y - 28, 270, 56, 10);
    art.lineStyle(1, 0x74867a, 0.8).strokeRoundedRect(GAME_WINDOW_WIDTH / 2 - 135, y - 28, 270, 56, 10);
    const back = this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, y, "← 로비", {
      color: "#e4e9dd", fontSize: 16, fontStyle: "bold",
    }).setOrigin(0.5).setInteractive({ useHandCursor: true }));
    back.on("pointerdown", () => {
      playSoundEffect("ui");
      action();
    });
  }

  private showStart() {
    this.clearView();
    this.addHeading("게임을 시작합니다");
    this.drawModePicker();
    this.drawPlayerCountPicker(855);
    if (this.playMode === "pve") {
      this.drawAiDifficultyPicker();
      this.addActionButton(1230, "PvE 시작", `나 1명 · 컴퓨터 ${this.playerCount - 1}명 · ${GAME_MAPS[this.selectedMap].name}`, () => {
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
        this.addActionButton(1070, "이어하기", `${this.playerCount}인 · 저장된 진행 상황`, () => {
          this.scene.start("Game", {
            resumeSavedGame: true,
            initialPlayerCount: this.playerCount,
            marbleAppearances: this.getPlayerMarbleAppearances(this.playerCount),
          });
        });
        this.addActionButton(1230, "새 게임", `${this.playerCount}인 · ${GAME_MAPS[this.selectedMap].name}`, () => {
          this.showNewGameConfirm();
        });
      } else {
        this.addActionButton(1150, "게임 시작", `${this.playerCount}인 · ${GAME_MAPS[this.selectedMap].name}`, () => {
          this.scene.start("Game", {
            initialMapIndex: this.selectedMap,
            initialPlayerCount: this.playerCount,
            marbleAppearances: this.getPlayerMarbleAppearances(this.playerCount),
          });
        });
      }
    }
    this.addBackButton();
  }

  private drawModePicker() {
    this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 715, "플레이 방식", {
      color: "#d7dfcf", fontSize: 19, fontStyle: "bold",
    }).setOrigin(0.5));
    ([
      { mode: "local" as const, x: 355, label: "함께 플레이" },
      { mode: "pve" as const, x: 725, label: "PvE · 컴퓨터 대전" },
    ]).forEach(({ mode, x, label }) => {
      const selected = this.playMode === mode;
      const art = this.keep(this.add.graphics());
      const draw = (active: boolean) => {
        art.clear();
        art.fillStyle(active ? 0xd4df72 : 0x202d28, 1).fillRoundedRect(x - 160, 735, 320, 62, 12);
        art.lineStyle(1, active ? 0xf3f0d2 : 0x63766a, 0.9).strokeRoundedRect(x - 160, 735, 320, 62, 12);
      };
      draw(selected);
      const button = this.keep(this.add.rectangle(x, 766, 320, 62, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true }));
      const text = this.keep(this.add.text(x, 766, label, {
        color: selected ? "#1c2b21" : "#e7e7d6", fontSize: 18, fontStyle: "bold",
      }).setOrigin(0.5));
      button.on("pointerdown", () => {
        playSoundEffect("ui");
        this.playMode = mode;
        this.showStart();
      });
      button.on("pointerover", () => { if (!selected) draw(true); text.setColor("#1c2b21"); });
      button.on("pointerout", () => {
        if (!selected) draw(false);
        text.setColor(selected ? "#1c2b21" : "#e7e7d6");
      });
    });
  }

  private drawAiDifficultyPicker() {
    this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 975, "컴퓨터 난이도", {
      color: "#d7dfcf", fontSize: 19, fontStyle: "bold",
    }).setOrigin(0.5));
    const choices: Array<{ value: AiDifficulty; label: string }> = [
      { value: "easy", label: "쉬움" },
      { value: "normal", label: "보통" },
      { value: "hard", label: "어려움" },
    ];
    choices.forEach(({ value, label }, index) => {
      const x = GAME_WINDOW_WIDTH / 2 + (index - 1) * 150;
      const selected = this.aiDifficulty === value;
      const art = this.keep(this.add.graphics());
      const draw = (active: boolean) => {
        art.clear();
        art.fillStyle(active ? 0xd4df72 : 0x202d28, 1).fillRoundedRect(x - 62, 1000, 124, 54, 11);
        art.lineStyle(1, active ? 0xf3f0d2 : 0x63766a, 0.9).strokeRoundedRect(x - 62, 1000, 124, 54, 11);
      };
      draw(selected);
      const button = this.keep(this.add.rectangle(x, 1027, 124, 54, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true }));
      const text = this.keep(this.add.text(x, 1027, label, {
        color: selected ? "#1c2b21" : "#e7e7d6", fontSize: 17, fontStyle: "bold",
      }).setOrigin(0.5));
      button.on("pointerdown", () => {
        playSoundEffect("ui");
        this.aiDifficulty = value;
        this.showStart();
      });
      button.on("pointerover", () => { if (!selected) draw(true); text.setColor("#1c2b21"); });
      button.on("pointerout", () => {
        if (!selected) draw(false);
        text.setColor(selected ? "#1c2b21" : "#e7e7d6");
      });
    });
  }

  private showOnline() {
    this.clearView();
    this.onlineScreenActive = true;
    this.addHeading("온라인 대전");
    if (!isOnlineConfigured()) {
      this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 820, "온라인 설정이 아직 연결되지 않았습니다.\n관리자가 배포 설정을 확인해 주세요.", {
        color: "#e0a28d", fontSize: 21, align: "center", lineSpacing: 12,
      }).setOrigin(0.5));
      this.addBackButton();
      return;
    }
    this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 755, "공개 대기실에서 방을 골라 입장할 수 있습니다.", {
      color: "#b3c0ae", fontSize: 18, fontStyle: "bold",
    }).setOrigin(0.5));
    this.addActionButton(865, "방 만들기", "제목과 비밀번호를 정해 대기실을 엽니다", () => { void this.createOnlineRoom(); });
    this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 965, "참여 가능한 방", {
      color: "#d7dfcf", fontSize: 22, fontStyle: "bold",
    }).setOrigin(0.5));
    if (!this.onlineDirectory) {
      this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 1100, this.onlineMessage || "방 목록을 불러오는 중…", {
        color: "#b3c0ae", fontSize: 18, align: "center", wordWrap: { width: 690 },
      }).setOrigin(0.5));
      void this.connectOnlineDirectory();
    } else if (this.onlineListings.length === 0) {
      this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 1100, "현재 열려 있는 방이 없습니다.\n새 방을 만들어 다른 플레이어를 초대해 보세요.", {
        color: "#b3c0ae", fontSize: 18, align: "center", lineSpacing: 10,
      }).setOrigin(0.5));
    } else {
      this.onlineListings.slice(0, 4).forEach((listing, index) => this.drawOnlineRoomRow(listing, 1030 + index * 104));
    }
    if (this.onlineMessage) this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 1450, this.onlineMessage, {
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
    this.keep(this.add.graphics()).fillStyle(0x07110f, 0.3)
      .fillRoundedRect(x - width / 2, y - height / 2 + 4, width, height, 14);
    this.keep(this.add.graphics()).fillStyle(0x202d28, 1).fillRoundedRect(x - width / 2, y - height / 2, width, height, 12)
      .lineStyle(1, 0x63766a, 0.74).strokeRoundedRect(x - width / 2, y - height / 2, width, height, 12);
    this.keep(this.add.text(x - width / 2 + 24, y - 15, `${listing.hasPassword ? "🔒 " : ""}${listing.title}`, {
      color: "#edf0dc", fontSize: 19, fontStyle: "bold", wordWrap: { width: 500 },
    }).setOrigin(0, 0.5));
    this.keep(this.add.text(x + width / 2 - 24, y - 15, `${listing.playerCount}/4`, {
      color: "#d7dfcf", fontSize: 17, fontStyle: "bold",
    }).setOrigin(1, 0.5));
    this.keep(this.add.text(x + width / 2 - 24, y + 17, "참가하기 →", {
      color: "#c8d66c", fontSize: 14, fontStyle: "bold",
    }).setOrigin(1, 0.5));
    this.keep(this.add.rectangle(x, y, width, height, 0xffffff, 0.001)
      .setInteractive({ useHandCursor: true })
      .on("pointerdown", () => { void this.joinOnlineRoom(listing); }));
  }

  private async createOnlineRoom() {
    if (!this.onlineDirectory) return;
    const titleInput = window.prompt("방 제목을 입력해 주세요. (2~24자)");
    if (titleInput === null) return;
    const title = titleInput.trim().slice(0, 24);
    if (title.length < 2) {
      this.onlineMessage = "방 제목은 2자 이상 입력해 주세요.";
      this.showOnline();
      return;
    }
    const hasPassword = window.confirm("비밀번호가 있는 방으로 만들까요?");
    let password = "";
    if (hasPassword) {
      const input = window.prompt("방 비밀번호를 입력해 주세요. (4자 이상)");
      if (input === null) return;
      password = input.trim();
      if (password.length < 4) {
        this.onlineMessage = "비밀번호는 4자 이상 입력해 주세요.";
        this.showOnline();
        return;
      }
    }
    this.onlineMessage = "방을 만들고 있습니다…";
    this.showOnline();
    try {
      const profile = await loadSignedInPlayerProfile();
      this.onlineRoom = await OnlineRoom.create(title, password, this.onlineDirectory, this.marbleAppearance, profile ?? { name: "게스트", avatar: "🦁" });
      this.showWaitingRoom();
    } catch (error) {
      this.onlineMessage = error instanceof Error ? error.message : "방을 만들지 못했습니다.";
      this.showOnline();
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
      const profile = await loadSignedInPlayerProfile();
      this.onlineRoom = await OnlineRoom.join(listing, password, this.onlineDirectory, this.marbleAppearance, profile ?? { name: "게스트", avatar: "🦁" });
      this.showWaitingRoom();
    } catch (error) {
      this.onlineMessage = error instanceof Error ? error.message : "방에 참가하지 못했습니다.";
      this.showOnline();
    }
  }

  private showWaitingRoom() {
    const room = this.onlineRoom;
    if (!room) return;
    this.clearView();
    this.addHeading("대기실");
    this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 770, room.title, {
      color: "#d7dfcf", fontSize: 18, fontStyle: "bold",
    }).setOrigin(0.5));
    this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 825, room.hasPassword ? "🔒 비밀번호 방" : "🔓 공개 방", {
      color: "#edf0dc", fontSize: 30, fontStyle: "bold",
    }).setOrigin(0.5));
    const roomInvite = this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 875,
      `초대 코드 ${room.code} · 눌러서 복사${room.hasPassword ? " · 비밀번호는 따로 전달하세요" : ""}`, {
        color: "#c8d66c", fontSize: 16, fontStyle: "bold",
      }).setOrigin(0.5).setInteractive({ useHandCursor: true }));
    roomInvite.on("pointerdown", () => {
      if (!navigator.clipboard) {
        window.alert(`방 코드: ${room.code}${room.hasPassword ? "\n방 비밀번호도 따로 전달하세요." : ""}`);
        return;
      }
      void navigator.clipboard.writeText(room.code)
        .then(() => window.alert("방 코드를 복사했습니다. 친구에게 공유해 주세요."))
        .catch(() => window.alert(`방 코드: ${room.code}${room.hasPassword ? "\n방 비밀번호도 따로 전달하세요." : ""}`));
    });
    this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 940, "참가자", {
      color: "#d7dfcf", fontSize: 20, fontStyle: "bold",
    }).setOrigin(0.5));
    const roster = this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 1035, "연결 중…", {
      color: "#e7e7d6", fontSize: 22, align: "center", lineSpacing: 16,
    }).setOrigin(0.5));
    const updateRoster = (players: OnlinePlayer[]) => {
      if (!roster.active) return;
      roster.setText(players.slice(0, 4).map((player) =>
        `${player.profile.avatar} ${player.profile.name === "플레이어" ? `플레이어 ${index + 1}` : player.profile.name}${player.isHost ? " · 방장" : ""}${player.playerId === room.playerId ? " (나)" : ""}`,
      ).join("\n"));
      startButton?.setAlpha(room.isHost && players.length >= 2 ? 1 : 0.45);
    };
    let startButton: Phaser.GameObjects.Rectangle | null = null;
    room.onPlayersChanged(updateRoster);
    room.onClosed(() => {
      void room.leave();
      this.onlineRoom = null;
      this.onlineMessage = "방장이 대기실을 종료했습니다.";
      this.showOnline();
    });
    if (room.isHost) {
      const buttonY = 1260;
      this.keep(this.add.graphics()).fillStyle(0xc8d66c, 1).fillRoundedRect(255, buttonY - 58, 570, 116, 18);
      startButton = this.keep(this.add.rectangle(GAME_WINDOW_WIDTH / 2, buttonY, 570, 116, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true }));
      this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, buttonY - 12, "게임 시작", {
        color: "#1c2b21", fontSize: 28, fontStyle: "bold",
      }).setOrigin(0.5));
      this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, buttonY + 25, "2~4명이 모이면 시작할 수 있습니다", {
        color: "#344430", fontSize: 15,
      }).setOrigin(0.5));
      startButton.on("pointerdown", () => {
        const players = room.players.slice(0, 4);
        if (players.length < 2 || players.length > 4) return;
        const info: OnlineStartInfo = {
          mapIndex: this.selectedMap,
          obstaclesEnabled: this.obstaclesEnabled,
          playerIds: players.map((player) => player.playerId),
          playerAppearances: players.map((player) => player.appearance),
          playerProfiles: players.map((player) => player.profile),
        };
        void room.startGame(info).then((sent) => {
          if (sent) this.launchOnlineGame(room, info);
        });
      });
    } else {
      this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 1260, "방장이 게임을 시작할 때까지 기다려 주세요.", {
        color: "#b3c0ae", fontSize: 19,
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
    this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, y - 55, this.playMode === "pve" ? "전체 인원 (나 포함)" : "플레이 인원", {
      color: "#d7dfcf", fontSize: 20, fontStyle: "bold",
    }).setOrigin(0.5));
    for (let count = 2; count <= 4; count += 1) {
      const x = GAME_WINDOW_WIDTH / 2 + (count - 3) * 145;
      const selected = count === this.playerCount;
      const art = this.keep(this.add.graphics());
      const draw = (active: boolean) => {
        art.clear();
        art.fillStyle(active ? 0xc8d66c : 0x263c35, 1).fillRoundedRect(x - 58, y - 30, 116, 60, 15);
        art.lineStyle(1, active ? 0xe8efb0 : 0x71867a, 0.9).strokeRoundedRect(x - 58, y - 30, 116, 60, 15);
      };
      draw(selected);
      const button = this.keep(this.add.rectangle(x, y, 116, 60, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true }));
      const label = this.keep(this.add.text(x, y, `${count}인`, {
        color: selected ? "#1c2b21" : "#e7e7d6", fontSize: 21, fontStyle: "bold",
      }).setOrigin(0.5));
      button.on("pointerdown", () => {
        playSoundEffect("ui");
        this.playerCount = count;
        this.showStart();
      });
      button.on("pointerover", () => { if (!selected) draw(true); label.setColor("#1c2b21"); });
      button.on("pointerout", () => {
        if (!selected) draw(false);
        label.setColor(selected ? "#1c2b21" : "#e7e7d6");
      });
    }
  }

  private showNewGameConfirm() {
    this.clearView();
    this.addHeading("새 게임을 시작할까요?");
    this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, 790, "저장된 진행 상황이 삭제됩니다.", {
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
    this.keep(this.add.graphics()).fillStyle(0x07110f, 0.3)
      .fillRoundedRect(GAME_WINDOW_WIDTH / 2 - 285, y - 61, 570, 138, 22);
    const face = this.keep(this.add.graphics());
    const drawFace = (color: number) => {
      face.clear();
      face.fillStyle(color, 1).fillRoundedRect(GAME_WINDOW_WIDTH / 2 - 285, y - 69, 570, 138, 12);
      face.lineStyle(1, color === 0xd4df72 ? 0xf1efcf : 0x687a70, 0.72)
        .strokeRoundedRect(GAME_WINDOW_WIDTH / 2 - 285, y - 69, 570, 138, 12);
    };
    drawFace(0x253530);
    this.keep(this.add.rectangle(GAME_WINDOW_WIDTH / 2, y, 570, 138, 0xffffff, 0.001)
      .setInteractive({ useHandCursor: true })).on("pointerdown", () => {
        playSoundEffect("ui");
        action();
      }).on("pointerover", () => drawFace(0x34463b)).on("pointerout", () => drawFace(0x253530));
    this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, y - 18, title, {
      color: "#edf0dc", fontSize: 25, fontStyle: "bold",
    }).setOrigin(0.5));
    this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, y + 27, sub, {
      color: "#b3c0ae", fontSize: 14,
    }).setOrigin(0.5));
  }

  private showSound() {
    this.clearView();
    this.soundSettings = loadSoundSettings();
    this.addHeading("사운드 설정");
    this.addSoundControl(790, "BGM", "bgmEnabled", "bgmVolume");
    this.addSoundControl(1060, "효과음", "sfxEnabled", "sfxVolume");
    this.addBackButton();
  }

  private addSoundControl(
    y: number,
    label: string,
    enabledSetting: "bgmEnabled" | "sfxEnabled",
    volumeSetting: "bgmVolume" | "sfxVolume",
  ) {
    const centerX = GAME_WINDOW_WIDTH / 2;
    const row = this.keep(this.add.graphics());
    row.fillStyle(0x202d28, 1).fillRoundedRect(centerX - 325, y - 119, 650, 238, 14);
    row.lineStyle(1, 0x63766a, 0.7).strokeRoundedRect(centerX - 325, y - 119, 650, 238, 14);
    const toggle = this.keep(this.add.text(centerX, y - 62, "", {
      color: "#fffaf0", fontSize: 22, fontStyle: "bold", backgroundColor: "#34566a",
    }).setOrigin(0.5).setPadding(16, 9).setInteractive({ useHandCursor: true }));
    const volumeText = this.keep(this.add.text(centerX, y - 8, "", {
      color: "#e4e8d6", fontSize: 17, fontStyle: "bold",
    }).setOrigin(0.5));
    const sliderY = y + 58;
    const sliderWidth = 450;
    const left = centerX - sliderWidth / 2;
    const track = this.keep(this.add.rectangle(centerX, sliderY, sliderWidth, 14, 0x53645a));
    const fill = this.keep(this.add.rectangle(left, sliderY, 0, 14, 0xc8d66c).setOrigin(0, 0.5));
    const knob = this.keep(this.add.circle(left, sliderY, 15, 0xd6e57d).setStrokeStyle(2, 0xf2f0df));
    const hitArea = this.keep(this.add.rectangle(centerX, sliderY, sliderWidth, 56, 0xffffff, 0.001)
      .setInteractive({ useHandCursor: true }));
    const update = () => {
      const enabled = this.soundSettings[enabledSetting];
      const volume = this.soundSettings[volumeSetting];
      toggle.setText(`${label}  ${enabled ? "켜짐 ●" : "꺼짐 ○"}`);
      toggle.setStyle({ backgroundColor: enabled ? "#718644" : "#65716b" });
      volumeText.setText(`${volume}%`);
      fill.width = sliderWidth * volume / 100;
      knob.setX(left + sliderWidth * volume / 100);
      track.setFillStyle(enabled ? 0x62747a : 0x454d50);
      fill.setFillStyle(enabled ? 0xc8d66c : 0x858585);
      knob.setAlpha(enabled ? 1 : 0.55);
    };
    toggle.on("pointerdown", () => {
      this.soundSettings[enabledSetting] = !this.soundSettings[enabledSetting];
      saveSoundSettings(this.soundSettings);
      update();
      if (enabledSetting === "bgmEnabled") updateBackgroundMusic();
      playSoundEffect("ui");
    });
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
      this.keep(this.add.graphics()).fillStyle(0x080e0c, 0.42)
        .fillRoundedRect(x - 295, y - 74, 590, 165, 14);
      const cardArt = this.keep(this.add.graphics());
      cardArt.fillStyle(0x202d28, 1).fillRoundedRect(x - 295, y - 82, 590, 165, 14);
      cardArt.lineStyle(selected ? 2 : 1, selected ? 0xd4df72 : 0x56695f, 0.95)
        .strokeRoundedRect(x - 295, y - 82, 590, 165, 14);
      cardArt.fillStyle(selected ? 0xd4df72 : map.obstacleHighlight, 1)
        .fillRoundedRect(x - 295, y - 82, 5, 165, 2);
      cardArt.fillStyle(map.backgroundColor, 1).fillRoundedRect(x + 100, y - 56, 170, 112, 9);
      cardArt.lineStyle(1, 0xdfe3d1, 0.25).strokeRoundedRect(x + 100, y - 56, 170, 112, 9);
      const card = this.keep(this.add.rectangle(x, y, 590, 165, 0xffffff, 0.001)
        .setInteractive({ useHandCursor: true }));
      this.keep(this.add.text(x - 215, y - 39, map.name, {
        color: "#f0f0e5", fontSize: 26, fontStyle: "bold",
      }));
      const obstacleDescription = this.obstaclesEnabled ? `방해물 ${map.obstacles.length}개` : "방해물 없이 플레이";
      this.keep(this.add.text(x - 215, y + 7, selected ? `선택됨 ✓ · ${obstacleDescription}` : obstacleDescription, {
        color: selected ? "#dce886" : "#9faea3", fontSize: 16,
      }));
      const preview = this.keep(this.add.graphics());
      preview.fillStyle(map.obstacleColor, 1);
      const previewObstacles = map.obstacles.slice(0, 3);
      previewObstacles.forEach((obstacle) => {
        const scale = 0.48;
        const obstacleWidth = Math.max(8, obstacle.width * scale);
        const obstacleHeight = Math.max(8, obstacle.height * scale);
        const obstacleX = x + 185 + (obstacle.x - 300) * 0.32;
        const obstacleY = y + (obstacle.y - 600) * 0.09;
        preview.fillStyle(0x111a16, 0.48).fillRoundedRect(
          obstacleX - obstacleWidth / 2 + 1, obstacleY - obstacleHeight / 2 + 3,
          obstacleWidth, obstacleHeight, 3,
        );
        preview.fillStyle(map.obstacleColor, 1).fillRoundedRect(
          obstacleX - obstacleWidth / 2, obstacleY - obstacleHeight / 2,
          obstacleWidth, obstacleHeight, 3,
        );
        preview.lineStyle(1, map.obstacleHighlight, 0.8)
          .lineBetween(obstacleX - obstacleWidth / 2 + 2, obstacleY - obstacleHeight / 2 + 1,
            obstacleX + obstacleWidth / 2 - 2, obstacleY - obstacleHeight / 2 + 1);
      });
      map.holes.slice(0, 4).forEach((hole) => {
        const holeX = x + 185 + (hole.x - 300) * 0.32;
        const holeY = y + (hole.y - 600) * 0.09;
        preview.fillStyle(0x142019, 0.9).fillCircle(holeX, holeY + 2, 8);
        preview.lineStyle(2, 0xc4bc8c, 0.85).strokeCircle(holeX, holeY, 8);
        preview.fillStyle(0x080d0b, 1).fillCircle(holeX, holeY, 5);
      });
      card.on("pointerdown", () => {
        playSoundEffect("ui");
        this.selectedMap = index;
        saveMapSelection(index);
        this.showMap();
      });
    });
    const optionY = 1390;
    this.keep(this.add.graphics()).fillStyle(0x080e0c, 0.42)
      .fillRoundedRect(205, optionY - 42, 590, 90, 12);
    this.keep(this.add.graphics()).fillStyle(0x202d28, 1)
      .fillRoundedRect(205, optionY - 50, 590, 90, 12)
      .lineStyle(1, 0x63766a, 0.8).strokeRoundedRect(205, optionY - 50, 590, 90, 12);
    const obstacleToggle = this.keep(this.add.rectangle(GAME_WINDOW_WIDTH / 2, optionY - 5, 590, 90, 0xffffff, 0.001)
      .setInteractive({ useHandCursor: true }));
    this.keep(this.add.text(GAME_WINDOW_WIDTH / 2, optionY - 21, `방해물 ${this.obstaclesEnabled ? "켜짐 ●" : "꺼짐 ○"}`, {
      color: this.obstaclesEnabled ? "#dce886" : "#aeb9af", fontSize: 20, fontStyle: "bold",
    }).setOrigin(0.5));
    obstacleToggle.on("pointerdown", () => {
      playSoundEffect("ui");
      this.obstaclesEnabled = !this.obstaclesEnabled;
      saveObstaclesEnabled(this.obstaclesEnabled);
      this.showMap();
    });
    this.addBackButton(1555);
  }
}
