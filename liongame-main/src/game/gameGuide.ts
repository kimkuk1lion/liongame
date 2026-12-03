import { GAME_WINDOW_HEIGHT, GAME_WINDOW_WIDTH } from "../constants";
import { addGameText, fitGameText } from "./uiText";

/** Opens the compact rules and controls overlay used from the lobby and match. */
export function openGameGuide(scene: Phaser.Scene) {
  const layer = scene.add.container(0, 0).setDepth(10_000);
  const centerX = GAME_WINDOW_WIDTH / 2;
  const centerY = GAME_WINDOW_HEIGHT / 2;
  const panelWidth = 850;
  const panelHeight = 1_230;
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
  add(fitGameText(addGameText(scene, centerX, panelTop + 116, "조작법부터 점수와 아이템 규칙까지", {
    color: "#73786f", fontSize: 15,
  }).setOrigin(0.5), 680, 34));

  const sections = [
    {
      title: "게임 목표",
      body: "목표 홀을 차례로 공략하고, 다른 구슬을 잡아 마지막까지 살아남으세요.",
    },
    {
      title: "구슬 조작",
      body: "내 차례의 구슬을 누른 채 뒤로 당겼다가 놓으세요. 구슬은 당긴 방향의 반대로 발사되며, 더 멀리 당길수록 세집니다. 타이밍이 빗나가면 방향이 부채꼴 범위 안에서 무작위로 흔들립니다.",
    },
    {
      title: "홀과 점수",
      body: "현재 목표 홀에 들어가면 100점을 얻고 다음 홀로 이동합니다. 일반 구슬끼리 부딪히면 움직이던 구슬은 목표 홀로 이동하지만, 이때는 홀 점수를 얻지 않습니다.",
    },
    {
      title: "사자 구슬과 승리",
      body: "맵의 마지막 홀까지 통과하면 사자 구슬이 됩니다. 사자 구슬이 상대 구슬을 잡으면 30점을 얻고 상대는 탈락합니다. 구슬 하나만 남으면 게임이 끝나며, 마지막 생존자가 승리합니다.",
    },
    {
      title: "아이템",
      body: "안정화 렌즈는 발사 방향 편차를 줄여 게임이 끝날 때까지 유지됩니다. 장애물 키트는 내 차례에 설치하며 게임이 끝날 때까지 남습니다. 장애물 관통은 선택한 한 번의 샷에 적용됩니다.",
    },
  ];

  const sectionTop = panelTop + 190;
  const sectionHeight = 184;
  sections.forEach((section, index) => {
    const top = sectionTop + index * sectionHeight;
    if (index > 0) {
      const divider = scene.add.graphics();
      divider.lineStyle(1, 0xdce5dc, 1).lineBetween(panelLeft + 58, top - 20, panelLeft + panelWidth - 58, top - 20);
      add(divider);
    }
    add(fitGameText(addGameText(scene, panelLeft + 62, top, section.title, {
      color: "#315b46", fontSize: 19, fontStyle: "bold",
    }).setOrigin(0, 0), 720, 38));
    add(fitGameText(addGameText(scene, panelLeft + 62, top + 42, section.body, {
      color: "#43534a", fontSize: 15, lineSpacing: 5, wordWrap: { width: 720 },
    }).setOrigin(0, 0), 720, 120));
  });

  const closeButton = scene.add.rectangle(centerX, panelTop + panelHeight - 48, 210, 56, 0x345640, 1)
    .setStrokeStyle(1, 0x24443b, 0.2)
    .setInteractive({ useHandCursor: true });
  add(closeButton);
  add(addGameText(scene, centerX, panelTop + panelHeight - 48, "확인", {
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
