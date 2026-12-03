import { GAME_WINDOW_HEIGHT, GAME_WINDOW_WIDTH } from "../constants";
import { addGameText, fitGameText } from "./uiText";

/** Opens the compact rules and controls overlay used from the lobby and match. */
export function openGameGuide(scene: Phaser.Scene) {
  const layer = scene.add.container(0, 0).setDepth(10_000);
  const centerX = GAME_WINDOW_WIDTH / 2;
  const centerY = GAME_WINDOW_HEIGHT / 2;
  const panelWidth = 820;
  const panelHeight = 940;
  const panelLeft = centerX - panelWidth / 2;
  const panelTop = centerY - panelHeight / 2;
  const add = <T extends Phaser.GameObjects.GameObject>(object: T) => {
    layer.add(object);
    return object;
  };

  add(scene.add.rectangle(centerX, centerY, GAME_WINDOW_WIDTH, GAME_WINDOW_HEIGHT, 0x12231d, 0.78)
    .setInteractive());
  const panel = scene.add.graphics();
  panel.fillStyle(0xf8faf5, 1).fillRoundedRect(panelLeft, panelTop, panelWidth, panelHeight, 28);
  panel.lineStyle(2, 0xd5e2d9, 1).strokeRoundedRect(panelLeft, panelTop, panelWidth, panelHeight, 28);
  add(panel);

  add(fitGameText(addGameText(scene, centerX, panelTop + 65, "게임 방법", {
    color: "#24443b", fontSize: 31, fontStyle: "bold",
  }).setOrigin(0.5), 650, 58));
  add(fitGameText(addGameText(scene, centerX, panelTop + 112, "조작 · 점수 · 아이템 규칙", {
    color: "#73786f", fontSize: 15,
  }).setOrigin(0.5), 680, 34));

  const sections = [
    {
      title: "게임 목표",
      body: "구슬 하나만 남을 때까지 살아남으면 승리!",
    },
    {
      title: "구슬 조작",
      body: "구슬을 뒤로 당겨 놓으세요. 멀리 당길수록 세게 나가고, 타이밍이 빗나가면 방향이 퍼집니다.",
    },
    {
      title: "홀과 점수",
      body: "목표 홀 진입은 100점. 일반 구슬끼리 부딪히면 점수 없이 목표 홀로 이동합니다.",
    },
    {
      title: "사자 구슬",
      body: "마지막 홀을 통과하면 사자 구슬! 상대를 잡으면 30점, 잡힌 구슬은 탈락합니다.",
    },
    {
      title: "아이템",
      body: "안정화 렌즈: 방향 편차 감소\n장애물 키트: 설치 후 계속 유지\n장애물 관통: 선택한 발사 1회 적용",
    },
  ];

  const sectionTop = panelTop + 164;
  const sectionHeight = 137;
  sections.forEach((section, index) => {
    const top = sectionTop + index * sectionHeight;
    if (index > 0) {
      const divider = scene.add.graphics();
      divider.lineStyle(1, 0xdce5dc, 1).lineBetween(panelLeft + 58, top - 20, panelLeft + panelWidth - 58, top - 20);
      add(divider);
    }
    add(fitGameText(addGameText(scene, panelLeft + 58, top, section.title, {
      color: "#315b46", fontSize: 18, fontStyle: "bold",
    }).setOrigin(0, 0), 700, 34));
    add(fitGameText(addGameText(scene, panelLeft + 58, top + 36, section.body, {
      color: "#43534a", fontSize: 14, lineSpacing: 4, wordWrap: { width: 700 },
    }).setOrigin(0, 0), 700, 78));
  });

  const closeButton = scene.add.rectangle(centerX, panelTop + panelHeight - 43, 190, 52, 0x345640, 1)
    .setStrokeStyle(1, 0x24443b, 0.2)
    .setInteractive({ useHandCursor: true });
  add(closeButton);
  add(addGameText(scene, centerX, panelTop + panelHeight - 43, "확인", {
    color: "#ffffff", fontSize: 16, fontStyle: "bold",
  }).setOrigin(0.5));

  const close = () => {
    layer.destroy(true);
    scene.input.keyboard?.off("keydown-ESC", close);
  };
  closeButton.on("pointerdown", close);
  layer.once("destroy", () => scene.input.keyboard?.off("keydown-ESC", close));
  scene.input.keyboard?.on("keydown-ESC", close);
  return layer;
}
