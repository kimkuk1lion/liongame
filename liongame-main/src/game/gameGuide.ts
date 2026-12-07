import { GAME_WINDOW_HEIGHT, GAME_WINDOW_WIDTH } from "../constants";
import { playSoundEffect } from "./audio";
import { addButton, addPanel, addScrim, addText, drawIcon, fitText, type IconKind } from "./uiKit";
import { PALETTE, TYPE } from "./theme";
import { GAME_ITEM_DETAILS, type GameItemType } from "./items";

/** Opens the rules and controls overlay used from the lobby and match. */
export function openGameGuide(scene: Phaser.Scene) {
  const layer = scene.add.container(0, 0).setDepth(10_000);
  const centerX = GAME_WINDOW_WIDTH / 2;
  const panelWidth = 960;
  const panelHeight = 1640;
  const panelTop = GAME_WINDOW_HEIGHT / 2 - panelHeight / 2;
  const left = centerX - panelWidth / 2 + 56;

  layer.add(addScrim(scene, 0.62));
  layer.add(addPanel(scene, centerX, GAME_WINDOW_HEIGHT / 2, panelWidth, panelHeight, { fill: PALETTE.paper, radius: 56 }));
  layer.add(addText(scene, centerX, panelTop + 92, "게임 방법", { size: TYPE.h1, display: true, color: PALETTE.sun, stroke: PALETTE.ink, strokeWidth: 14 }));

  const sections: Array<{ icon: IconKind; color: number; title: string; body: string }> = [
    { icon: "trophy", color: PALETTE.sun, title: "목표", body: "끝까지 살아남는 마지막 구슬이 승리!" },
    { icon: "play", color: PALETTE.orange, title: "구슬 조작", body: "내 구슬을 뒤로 당겼다 놓으면 발사. 멀리 당길수록 세게 나가요. 게이지가 가운데일 때 놓으면 방향이 정확해요." },
    { icon: "map", color: PALETTE.teal, title: "홀과 점수", body: "번호 순서대로 목표 홀에 넣으면 100점. 일반 구슬끼리 부딪혀도 목표 홀로 이동하고 100점을 받아요." },
    { icon: "profile", color: PALETTE.red, title: "사자 구슬", body: "마지막 홀을 지나면 사자 구슬로 변신! 상대를 맞히면 30점, 맞은 구슬은 탈락하고 사자는 계속 굴러가요." },
    { icon: "gear", color: 0xa66bf0, title: "아이템", body: "안정화 렌즈: 방향 흔들림 절반\n장애물 키트: 원하는 곳에 벽 설치\n장애물 관통: 이번 샷은 벽을 통과\n자석: 홀 근처에서 구슬을 끌어당김" },
  ];
  // Rows stack by their real text height so a longer section (items) never runs into the button.
  let top = panelTop + 200;
  sections.forEach((section) => {
    const badge = scene.add.graphics();
    badge.fillStyle(section.color, 1).fillCircle(left + 54, top + 58, 54).lineStyle(5, PALETTE.ink, 0.92).strokeCircle(left + 54, top + 58, 54);
    drawIcon(badge, section.icon, left + 54, top + 58, 58, section.color === PALETTE.sun ? PALETTE.ink : PALETTE.white);
    layer.add(badge);
    layer.add(addText(scene, left + 140, top + 26, section.title, { size: TYPE.title, originX: 0, originY: 0.5 }));
    const body = fitText(addText(scene, left + 140, top + 62, section.body, {
      size: TYPE.small, bold: false, color: PALETTE.inkSoft, originX: 0, originY: 0, align: "left", wrap: 700,
    }), 710, 230);
    layer.add(body);
    top += Math.max(150, 62 + body.displayHeight + 34);
  });

  const close = () => {
    layer.destroy(true);
    scene.input.keyboard?.off("keydown-ESC", close);
  };
  layer.add(addButton(scene, centerX, panelTop + panelHeight - 120, 560, 140, "알겠어요!", close, {
    tone: "primary", size: TYPE.h2, sound: () => playSoundEffect("ui"),
  }));
  layer.once("destroy", () => scene.input.keyboard?.off("keydown-ESC", close));
  scene.input.keyboard?.on("keydown-ESC", close);
  return layer;
}

export const ITEM_GUIDE: Array<{ type: GameItemType; icon: IconKind; how: string; body: string }> = [
  { type: "stability-lens", icon: "gear", how: "먹으면 바로 적용", body: "이 판 내내 발사 방향 흔들림이 절반으로 줄어요." },
  { type: "obstacle-kit", icon: "plus", how: "눌러서 설치", body: "보드를 눌러 원하는 곳에 벽을 하나 세워요. 상대 길을 막을 때 좋아요." },
  { type: "phase-shot", icon: "play", how: "누르고 발사", body: "이번 샷은 장애물을 통과해요. 구슬과는 그대로 부딪혀요." },
  { type: "magnet", icon: "magnet", how: "누르고 발사", body: "목표 홀 근처를 지나면 홀 쪽으로 끌려가요. 사자일 땐 가까운 구슬 쪽으로 끌려가요." },
];

/** Item list overlay: what each pickup looks like and what it does. */
export function openItemGuide(scene: Phaser.Scene) {
  const layer = scene.add.container(0, 0).setDepth(10_000);
  const centerX = GAME_WINDOW_WIDTH / 2;
  const panelWidth = 960;
  const panelHeight = 1220;
  const panelTop = GAME_WINDOW_HEIGHT / 2 - panelHeight / 2;
  const left = centerX - panelWidth / 2 + 56;

  layer.add(addScrim(scene, 0.62));
  layer.add(addPanel(scene, centerX, GAME_WINDOW_HEIGHT / 2, panelWidth, panelHeight, { fill: PALETTE.paper, radius: 56 }));
  layer.add(addText(scene, centerX, panelTop + 92, "아이템 설명", { size: TYPE.h1, display: true, color: PALETTE.sun, stroke: PALETTE.ink, strokeWidth: 14 }));

  let top = panelTop + 200;
  ITEM_GUIDE.forEach((item) => {
    const detail = GAME_ITEM_DETAILS[item.type];
    const badge = scene.add.graphics();
    badge.fillStyle(detail.color, 1).fillCircle(left + 54, top + 58, 54).lineStyle(5, PALETTE.ink, 0.92).strokeCircle(left + 54, top + 58, 54);
    drawIcon(badge, item.icon, left + 54, top + 58, 58, PALETTE.white);
    layer.add(badge);
    const title = addText(scene, left + 140, top + 26, detail.name, { size: TYPE.title, originX: 0, originY: 0.5 });
    layer.add(title);
    layer.add(addText(scene, left + 140 + title.width + 20, top + 28, item.how, {
      size: 26, bold: false, color: PALETTE.tealShade, originX: 0, originY: 0.5,
    }));
    const body = fitText(addText(scene, left + 140, top + 62, item.body, {
      size: TYPE.small, bold: false, color: PALETTE.inkSoft, originX: 0, originY: 0, align: "left", wrap: 700,
    }), 710, 200);
    layer.add(body);
    top += Math.max(150, 62 + body.displayHeight + 40);
  });

  const close = () => {
    layer.destroy(true);
    scene.input.keyboard?.off("keydown-ESC", close);
  };
  layer.add(addButton(scene, centerX, panelTop + panelHeight - 120, 560, 140, "알겠어요!", close, {
    tone: "primary", size: TYPE.h2, sound: () => playSoundEffect("ui"),
  }));
  layer.once("destroy", () => scene.input.keyboard?.off("keydown-ESC", close));
  scene.input.keyboard?.on("keydown-ESC", close);
  return layer;
}
