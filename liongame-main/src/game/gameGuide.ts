import { GAME_WINDOW_HEIGHT, GAME_WINDOW_WIDTH } from "../constants";
import { playSoundEffect } from "./audio";
import { addButton, addPanel, addScrim, addText, drawIcon, fitText, type IconKind } from "./uiKit";
import { PALETTE, PLAYER_COLORS, TYPE } from "./theme";
import { GAME_ITEM_DETAILS, type GameItemType } from "./items";

type GuidePage = {
  icon: IconKind;
  color: number;
  title: string;
  body: string;
  /** Prefix of the captured gameplay frames in public/assets/guide (`<media>-<n>.webp`). */
  media: string;
  /** Pulsing highlight drawn over the clip, in media-box coordinates (box is 840 x 620). */
  highlight?: { x: number; y: number; w: number; h: number };
};

const GUIDE_PAGES: GuidePage[] = [
  {
    icon: "trophy", color: PALETTE.sun, title: "목표", media: "goal",
    body: "끝까지 살아남는 마지막 구슬이 승리!\n차례대로 한 번씩 내 구슬을 굴려요.",
  },
  {
    icon: "play", color: PALETTE.orange, title: "구슬 조작", media: "aim",
    body: "내 구슬을 뒤로 당겼다 놓으면 발사!\n멀리 당길수록 세게 나가요.",
  },
  {
    icon: "check", color: PALETTE.teal, title: "게이지와 흔들림", media: "gauge",
    body: "당기는 동안 아래 게이지 바늘이 좌우로 움직여요.\n바늘이 가운데(초록)일 때 놓으면 방향이 정확해요.",
    highlight: { x: 419, y: 566, w: 230, h: 84 },
  },
  {
    icon: "map", color: PALETTE.grassShade, title: "홀과 점수", media: "hole",
    body: "번호 순서대로 목표 홀에 넣으면 100점!\n일반 구슬끼리 부딪혀도 목표 홀로 이동하고 100점을 받아요.",
  },
  {
    icon: "profile", color: PALETTE.red, title: "사자 구슬", media: "lion",
    body: "마지막 홀을 지나면 사자 구슬로 변신!\n상대를 맞히면 30점, 맞은 구슬은 탈락하고 사자는 계속 굴러가요.",
  },
  {
    icon: "gear", color: 0xa66bf0, title: "아이템", media: "items",
    body: "굴러가서 아이템을 먹으면 왼쪽 칸에 모여요.\n안정화 렌즈 · 방향 흔들림 절반\n장애물 키트 · 원하는 곳에 벽 설치\n장애물 관통 · 이번 샷은 벽을 통과\n자석 · 홀 근처에서 구슬을 끌어당김",
  },
];

const GUIDE_FRAME_COUNT = 6;
const GUIDE_HOLD_MS = 900;
const GUIDE_FADE_MS = 260;
const MEDIA_W = 840;
const MEDIA_H = 620;

const guideFrameKey = (media: string, index: number) => `guide-${media}-${index}`;

/** Opens the paged rules overlay (real gameplay clips + short text) used from the lobby and match. */
export function openGameGuide(scene: Phaser.Scene) {
  const layer = scene.add.container(0, 0).setDepth(10_000);
  const centerX = GAME_WINDOW_WIDTH / 2;
  const panelWidth = 960;
  const panelHeight = 1640;
  const panelTop = GAME_WINDOW_HEIGHT / 2 - panelHeight / 2;
  const mediaLeft = centerX - MEDIA_W / 2;
  const mediaTop = panelTop + 176;

  layer.add(addScrim(scene, 0.62));
  layer.add(addPanel(scene, centerX, GAME_WINDOW_HEIGHT / 2, panelWidth, panelHeight, { fill: PALETTE.paper, radius: 56 }));
  // Swipe surface under the page content; buttons sit above it and still win taps.
  const swipeZone = scene.add.zone(centerX, GAME_WINDOW_HEIGHT / 2, panelWidth, panelHeight).setInteractive();
  layer.add(swipeZone);
  layer.add(addText(scene, centerX, panelTop + 88, "게임 방법", { size: TYPE.h1, display: true, color: PALETTE.sun, stroke: PALETTE.ink, strokeWidth: 14 }));

  let destroyed = false;
  let pageIndex = 0;
  let pageLayer: Phaser.GameObjects.Container | null = null;
  let tick: ((time: number) => void) | null = null;
  const failedKeys = new Set<string>();
  /** Pages whose video could not load or play; they fall back to the frame slideshow. */
  const videoFailed = new Set<string>();

  const close = () => {
    if (destroyed) return;
    layer.destroy(true);
  };

  const closeX = centerX + panelWidth / 2 - 76;
  const closeY = panelTop + 78;
  const closeIcon = scene.add.graphics();
  closeIcon.fillStyle(PALETTE.cream, 1).fillCircle(closeX, closeY, 44).lineStyle(5, PALETTE.ink, 0.92).strokeCircle(closeX, closeY, 44);
  drawIcon(closeIcon, "close", closeX, closeY, 44, PALETTE.ink);
  const closeHit = scene.add.zone(closeX, closeY, 110, 110).setInteractive({ useHandCursor: true });
  closeHit.on("pointerup", () => { playSoundEffect("ui"); close(); });
  layer.add([closeIcon, closeHit]);

  const pageReady = (page: GuidePage) => Array.from({ length: GUIDE_FRAME_COUNT }, (_, i) => guideFrameKey(page.media, i))
    .every((key) => scene.textures.exists(key) && !failedKeys.has(key));

  /** Animated stand-in drawn with shapes, used while frames load or when a frame file is missing. */
  const buildDemo = (target: Phaser.GameObjects.Container, loading: boolean) => {
    const g = scene.add.graphics();
    const boardX = mediaLeft + 40;
    const boardY = mediaTop + 36;
    const hole = { x: centerX + 40, y: mediaTop + 170 };
    const start = { x: centerX - 90, y: mediaTop + 470 };
    const label = addText(scene, hole.x + 46, hole.y - 44, "1", { size: TYPE.label, display: true, color: PALETTE.white, stroke: PALETTE.ink, strokeWidth: 8 });
    const score = addText(scene, hole.x, hole.y - 90, "+100", { size: TYPE.h2, display: true, color: PALETTE.sun, stroke: PALETTE.ink, strokeWidth: 10 }).setAlpha(0);
    const caption = addText(scene, centerX, mediaTop + MEDIA_H - 46, loading ? "화면 불러오는 중…" : "", { size: TYPE.small, color: PALETTE.white, stroke: PALETTE.ink, strokeWidth: 8 });
    target.add([g, label, score, caption]);
    return (time: number) => {
      const t = (time % 3200) / 3200;
      const pull = t < 0.4 ? t / 0.4 : 0;
      const roll = t >= 0.4 && t < 0.7 ? (t - 0.4) / 0.3 : t >= 0.7 ? 1 : 0;
      const dirX = hole.x - start.x;
      const dirY = hole.y - start.y;
      const len = Math.hypot(dirX, dirY);
      const marbleX = roll > 0 ? start.x + dirX * Phaser.Math.Easing.Sine.Out(roll) : start.x - (dirX / len) * 110 * pull;
      const marbleY = roll > 0 ? start.y + dirY * Phaser.Math.Easing.Sine.Out(roll) : start.y - (dirY / len) * 110 * pull;
      const radius = roll >= 1 ? 0 : 30;
      g.clear();
      g.fillStyle(PALETTE.board, 1).fillRoundedRect(boardX - 16, boardY - 16, MEDIA_W - 48, MEDIA_H - 40, 30);
      g.fillStyle(0x2fbf71, 1).fillRoundedRect(boardX, boardY, MEDIA_W - 80, MEDIA_H - 72, 22);
      g.fillStyle(0x1d1209, 1).fillCircle(hole.x, hole.y, 46).lineStyle(6, PALETTE.orange, 1).strokeCircle(hole.x, hole.y, 46);
      if (pull > 0) {
        // Aim arrow points the opposite way of the pull, growing with it.
        const arrow = 60 + 160 * pull;
        const tipX = start.x + (dirX / len) * arrow;
        const tipY = start.y + (dirY / len) * arrow;
        g.lineStyle(12, PALETTE.sun, 1).lineBetween(start.x, start.y, tipX, tipY);
        g.fillStyle(PALETTE.sun, 1).fillCircle(tipX, tipY, 16);
        g.lineStyle(5, PALETTE.white, 0.85).strokeCircle(marbleX, marbleY, 46 + 8 * Math.sin(time / 120));
      }
      if (radius > 0) {
        g.fillStyle(PLAYER_COLORS[0], 1).fillCircle(marbleX, marbleY, radius).lineStyle(5, PALETTE.ink, 0.9).strokeCircle(marbleX, marbleY, radius);
        g.fillStyle(PALETTE.white, 0.7).fillCircle(marbleX - 9, marbleY - 10, 8);
      }
      score.setAlpha(roll >= 1 ? Math.max(0, 1 - (t - 0.7) / 0.3) : 0).setY(hole.y - 90 - (roll >= 1 ? (t - 0.7) * 120 : 0));
    };
  };

  /** Crossfading slideshow of the captured frames, with an optional pulsing highlight. */
  const buildClip = (target: Phaser.GameObjects.Container, page: GuidePage) => {
    const keys = Array.from({ length: GUIDE_FRAME_COUNT }, (_, i) => guideFrameKey(page.media, i));
    const under = scene.add.image(mediaLeft, mediaTop, keys[0]).setOrigin(0).setDisplaySize(MEDIA_W, MEDIA_H);
    const over = scene.add.image(mediaLeft, mediaTop, keys[1]).setOrigin(0).setDisplaySize(MEDIA_W, MEDIA_H).setAlpha(0);
    target.add([under, over]);
    const ring = page.highlight ? scene.add.graphics() : null;
    if (ring) target.add(ring);
    const startedAt = scene.time.now;
    let shown = -1;
    return (time: number) => {
      const elapsed = time - startedAt;
      const step = GUIDE_HOLD_MS + GUIDE_FADE_MS;
      const index = Math.floor(elapsed / step) % keys.length;
      if (index !== shown) {
        shown = index;
        under.setTexture(keys[index]).setDisplaySize(MEDIA_W, MEDIA_H);
        over.setTexture(keys[(index + 1) % keys.length]).setDisplaySize(MEDIA_W, MEDIA_H);
      }
      const into = elapsed % step;
      over.setAlpha(into > GUIDE_HOLD_MS ? (into - GUIDE_HOLD_MS) / GUIDE_FADE_MS : 0);
      if (ring) drawHighlight(ring, page, time);
    };
  };

  /** Looping gameplay video (muted, inline). Any load/play problem switches the page to the frame slideshow. */
  const buildVideo = (target: Phaser.GameObjects.Container, page: GuidePage) => {
    const video = scene.add.video(mediaLeft + MEDIA_W / 2, mediaTop + MEDIA_H / 2);
    target.add(video);
    const ring = page.highlight ? scene.add.graphics() : null;
    if (ring) target.add(ring);
    let playing = false;
    const fail = () => {
      if (destroyed || playing || videoFailed.has(page.media)) return;
      videoFailed.add(page.media);
      if (GUIDE_PAGES[pageIndex] === page) go(pageIndex);
    };
    video.on("created", () => video.setDisplaySize(MEDIA_W, MEDIA_H));
    video.on("playing", () => { playing = true; });
    video.once("error", fail);
    video.once("unsupported", fail);
    video.once("locked", fail);
    video.loadURL(`assets/guide/${page.media}.mp4`, true);
    video.play(true);
    // Some browsers neither play nor report an error; don't leave an empty box.
    const watchdog = scene.time.delayedCall(5000, fail);
    video.once("destroy", () => watchdog.remove());
    return (time: number) => {
      if (video.width > 0 && video.displayWidth !== MEDIA_W) video.setDisplaySize(MEDIA_W, MEDIA_H);
      if (ring) drawHighlight(ring, page, time);
    };
  };

  const drawHighlight = (ring: Phaser.GameObjects.Graphics, page: GuidePage, time: number) => {
    if (!page.highlight) return;
    const { x, y, w, h } = page.highlight;
    const pulse = 0.5 + 0.5 * Math.sin(time / 180);
    const grow = 8 * pulse;
    ring.clear().lineStyle(8, PALETTE.sun, 0.55 + 0.45 * pulse)
      .strokeRoundedRect(mediaLeft + x - w / 2 - grow, mediaTop + y - h / 2 - grow, w + grow * 2, h + grow * 2, 26);
  };

  const renderMedia = (target: Phaser.GameObjects.Container, page: GuidePage) => {
    const frame = scene.add.graphics();
    frame.fillStyle(PALETTE.creamShade, 1).fillRoundedRect(mediaLeft - 6, mediaTop - 6, MEDIA_W + 12, MEDIA_H + 12, 34);
    target.add(frame);
    const media = scene.add.container(0, 0);
    target.add(media);
    const maskShape = scene.make.graphics({}, false);
    maskShape.fillStyle(0xffffff, 1).fillRoundedRect(mediaLeft, mediaTop, MEDIA_W, MEDIA_H, 30);
    media.setMask(maskShape.createGeometryMask());
    media.once("destroy", () => maskShape.destroy());
    const border = scene.add.graphics();
    border.lineStyle(6, PALETTE.ink, 0.92).strokeRoundedRect(mediaLeft, mediaTop, MEDIA_W, MEDIA_H, 30);
    target.add(border);
    if (!videoFailed.has(page.media)) return buildVideo(media, page);
    if (pageReady(page)) return buildClip(media, page);
    loadFrames(page);
    return buildDemo(media, loadingMedia.has(page.media));
  };

  /* ------------------------------------------- fallback frame loading */
  const loadingMedia = new Set<string>();
  const loadFrames = (page: GuidePage) => {
    if (loadingMedia.has(page.media)) return;
    const missing = Array.from({ length: GUIDE_FRAME_COUNT }, (_, i) => ({ key: guideFrameKey(page.media, i), url: `assets/guide/${page.media}-${i}.webp` }))
      .filter(({ key }) => !scene.textures.exists(key) && !failedKeys.has(key));
    if (missing.length === 0) return;
    loadingMedia.add(page.media);
    const previousPath = scene.load.path;
    scene.load.setPath("");
    missing.forEach(({ key, url }) => scene.load.image(key, url));
    scene.load.setPath(previousPath);
    scene.load.once("complete", onLoaded);
    scene.load.start();
  };
  const onLoadError = (file: Phaser.Loader.File) => { failedKeys.add(file.key); };
  const onLoaded = () => {
    loadingMedia.clear();
    // Only redraw when the page on screen is waiting for frames (don't restart a playing video).
    if (!destroyed && videoFailed.has(GUIDE_PAGES[pageIndex].media)) go(pageIndex);
  };
  scene.load.on("loaderror", onLoadError);

  // Nav buttons live for the whole overlay so fast repeated taps always land on a live button.
  const navY = panelTop + panelHeight - 150;
  const prevButton = addButton(scene, centerX - 222, navY, 360, 140, "◀ 이전", () => onLeft(), {
    tone: "neutral", size: TYPE.title, sound: () => playSoundEffect("ui"),
  });
  const nextButton = addButton(scene, centerX + 196, navY, 412, 140, "다음 ▶", () => {
    if (pageIndex === GUIDE_PAGES.length - 1) close(); else go(pageIndex + 1);
  }, { tone: "primary", size: TYPE.title, sound: () => playSoundEffect("ui") });
  layer.add([prevButton, nextButton]);

  const go = (next: number) => {
    if (destroyed) return;
    pageIndex = Phaser.Math.Clamp(next, 0, GUIDE_PAGES.length - 1);
    pageLayer?.destroy(true);
    pageLayer = scene.add.container(0, 0);
    // Page content sits under the persistent nav buttons.
    layer.addAt(pageLayer, layer.getIndex(prevButton));
    const page = GUIDE_PAGES[pageIndex];
    const isLast = pageIndex === GUIDE_PAGES.length - 1;

    tick = renderMedia(pageLayer, page);
    tick(scene.time.now);

    const headY = mediaTop + MEDIA_H + 92;
    const badge = scene.add.graphics();
    const textColor = page.color === PALETTE.sun ? PALETTE.ink : PALETTE.white;
    badge.fillStyle(page.color, 1).fillCircle(0, 0, 46).lineStyle(5, PALETTE.ink, 0.92).strokeCircle(0, 0, 46);
    drawIcon(badge, page.icon, 0, 0, 50, textColor);
    const title = addText(scene, 0, 0, page.title, { size: TYPE.h2, display: true, originX: 0, originY: 0.5 });
    // Center badge + title together as one row.
    const rowWidth = 92 + 22 + title.width;
    badge.setPosition(centerX - rowWidth / 2 + 46, headY);
    title.setPosition(centerX - rowWidth / 2 + 92 + 22, headY);
    pageLayer.add([badge, title]);

    const body = fitText(addText(scene, centerX, headY + 76, page.body, {
      size: TYPE.small + 3, bold: false, color: PALETTE.inkSoft, originY: 0, wrap: 820, lineSpacing: 12,
    }), 840, 300);
    pageLayer.add(body);

    // Page dots: the current page is a wide sun-coloured pill.
    const dotsY = panelTop + 1372;
    const dots = scene.add.graphics();
    const dotGap = 20;
    const dotsWidth = 64 + (GUIDE_PAGES.length - 1) * (24 + dotGap);
    let x = centerX - dotsWidth / 2;
    GUIDE_PAGES.forEach((_, i) => {
      if (i === pageIndex) {
        dots.fillStyle(PALETTE.sun, 1).fillRoundedRect(x, dotsY - 12, 64, 24, 12).lineStyle(4, PALETTE.ink, 0.9).strokeRoundedRect(x, dotsY - 12, 64, 24, 12);
        x += 64 + dotGap;
      } else {
        dots.fillStyle(PALETTE.creamShade, 1).fillCircle(x + 12, dotsY, 12);
        x += 24 + dotGap;
      }
    });
    pageLayer.add(dots);
    pageLayer.add(addText(scene, centerX + panelWidth / 2 - 70, dotsY, `${pageIndex + 1}/${GUIDE_PAGES.length}`, {
      size: TYPE.small, color: PALETTE.inkSoft, originX: 1,
    }));

    prevButton.setEnabled(pageIndex > 0);
    nextButton.setTone(isLast ? "go" : "primary").setText(isLast ? "알겠어요!" : "다음 ▶");
  };

  /* ------------------------------------------------------------- input */
  const onUpdate = (time: number) => tick?.(time);
  scene.events.on("update", onUpdate);
  const onLeft = () => { if (pageIndex > 0) go(pageIndex - 1); };
  const onRight = () => { if (pageIndex < GUIDE_PAGES.length - 1) go(pageIndex + 1); };
  scene.input.keyboard?.on("keydown-ESC", close);
  scene.input.keyboard?.on("keydown-LEFT", onLeft);
  scene.input.keyboard?.on("keydown-RIGHT", onRight);
  let swipeStart: { x: number; y: number } | null = null;
  swipeZone.on("pointerdown", (pointer: Phaser.Input.Pointer) => { swipeStart = { x: pointer.x, y: pointer.y }; });
  const onPointerUp = (pointer: Phaser.Input.Pointer) => {
    if (!swipeStart) return;
    const dx = pointer.x - swipeStart.x;
    const dy = pointer.y - swipeStart.y;
    swipeStart = null;
    if (Math.abs(dx) < 90 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    if (dx < 0) onRight(); else onLeft();
  };
  scene.input.on("pointerup", onPointerUp);

  layer.once("destroy", () => {
    destroyed = true;
    tick = null;
    scene.events.off("update", onUpdate);
    scene.input.keyboard?.off("keydown-ESC", close);
    scene.input.keyboard?.off("keydown-LEFT", onLeft);
    scene.input.keyboard?.off("keydown-RIGHT", onRight);
    scene.input.off("pointerup", onPointerUp);
    scene.load.off("loaderror", onLoadError);
    scene.load.off("complete", onLoaded);
  });

  go(0);
  return layer;
}

export const ITEM_GUIDE: Array<{ type: GameItemType; icon: IconKind; how: string; body: string }> = [
  { type: "stability-lens", icon: "gear", how: "먹으면 바로 적용", body: "이 판 내내 발사 방향 흔들림이 절반으로 줄어요." },
  { type: "obstacle-kit", icon: "plus", how: "눌러서 설치", body: "보드를 눌러 원하는 곳에 벽을 하나 세워요. 상대 길을 막을 때 좋아요." },
  { type: "phase-shot", icon: "play", how: "누르고 발사", body: "이번 샷은 장애물을 통과해요. 구슬과는 그대로 부딪혀요." },
  { type: "magnet", icon: "magnet", how: "누르고 발사", body: "목표 홀 근처를 지나면 홀 쪽으로 끌려가요. 사자일 땐 가까운 구슬 쪽으로 끌려가요." },
];

/* ===================================================== item guide (paged) */

const ITEM_W = 840;
const ITEM_H = 600;
const BLOCK_FILL = 0xf6ead2;
const GRASS = 0x58b548;

type ItemDemo = {
  /** Loop length in ms. */
  period: number;
  /** Draws one frame; t runs 0..1 over the loop. Texts are made once per page in `setup`. */
  draw: (g: Phaser.GameObjects.Graphics, t: number, time: number, ui: ItemDemoUi) => void;
};
type ItemDemoUi = { caption: Phaser.GameObjects.Text; pop: Phaser.GameObjects.Text; labels: Phaser.GameObjects.Text[] };

const ease = Phaser.Math.Easing;
const clamp01 = (v: number) => Phaser.Math.Clamp(v, 0, 1);
const span = (t: number, from: number, to: number) => clamp01((t - from) / (to - from));

function drawField(g: Phaser.GameObjects.Graphics) {
  g.fillStyle(PALETTE.board, 1).fillRect(0, 0, ITEM_W, ITEM_H);
  g.fillStyle(GRASS, 1).fillRoundedRect(20, 20, ITEM_W - 40, ITEM_H - 40, 24);
  g.fillStyle(PALETTE.grassShade, 0.14);
  for (let x = 60; x < ITEM_W - 60; x += 140) g.fillRect(x, 20, 70, ITEM_H - 40);
}
function drawMarble(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number, color: number, alpha = 1) {
  g.fillStyle(PALETTE.ink, 0.25 * alpha).fillEllipse(x + 4, y + r * 0.7, r * 1.8, r * 0.7);
  g.fillStyle(color, alpha).fillCircle(x, y, r).lineStyle(5, PALETTE.ink, 0.9 * alpha).strokeCircle(x, y, r);
  g.fillStyle(PALETTE.white, 0.75 * alpha).fillCircle(x - r * 0.32, y - r * 0.34, r * 0.26);
}
function drawHole(g: Phaser.GameObjects.Graphics, x: number, y: number) {
  g.fillStyle(0x1d1209, 1).fillCircle(x, y, 44).lineStyle(7, PALETTE.orange, 1).strokeCircle(x, y, 44);
}
function drawWall(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, fill: number, alpha = 1, scale = 1) {
  const sw = w * scale;
  const sh = h * scale;
  g.fillStyle(PALETTE.ink, 0.25 * alpha).fillRoundedRect(x - sw / 2 + 4, y - sh / 2 + 7, sw, sh, 10);
  g.fillStyle(fill, alpha).fillRoundedRect(x - sw / 2, y - sh / 2, sw, sh, 10);
  g.lineStyle(5, PALETTE.ink, 0.92 * alpha).strokeRoundedRect(x - sw / 2, y - sh / 2, sw, sh, 10);
}
function drawArrow(g: Phaser.GameObjects.Graphics, x: number, y: number, angle: number, length: number, color: number, alpha = 1) {
  const tipX = x + Math.cos(angle) * length;
  const tipY = y + Math.sin(angle) * length;
  g.lineStyle(14, PALETTE.ink, 0.5 * alpha).lineBetween(x, y, tipX, tipY);
  g.lineStyle(9, color, alpha).lineBetween(x, y, tipX, tipY);
  const head = 30;
  const left = angle + Math.PI * 0.8;
  const right = angle - Math.PI * 0.8;
  g.fillStyle(color, alpha).lineStyle(4, PALETTE.ink, 0.8 * alpha)
    .fillTriangle(tipX + Math.cos(angle) * 12, tipY + Math.sin(angle) * 12, tipX + Math.cos(left) * head, tipY + Math.sin(left) * head, tipX + Math.cos(right) * head, tipY + Math.sin(right) * head)
    .strokeTriangle(tipX + Math.cos(angle) * 12, tipY + Math.sin(angle) * 12, tipX + Math.cos(left) * head, tipY + Math.sin(left) * head, tipX + Math.cos(right) * head, tipY + Math.sin(right) * head);
}
function drawDashed(g: Phaser.GameObjects.Graphics, x1: number, y1: number, x2: number, y2: number, color: number, alpha: number) {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const ux = (x2 - x1) / length;
  const uy = (y2 - y1) / length;
  g.lineStyle(6, color, alpha);
  for (let d = 0; d < length; d += 34) {
    const e = Math.min(length, d + 20);
    g.lineBetween(x1 + ux * d, y1 + uy * d, x1 + ux * e, y1 + uy * e);
  }
}
function drawToken(g: Phaser.GameObjects.Graphics, x: number, y: number, type: GameItemType, r = 30) {
  const detail = GAME_ITEM_DETAILS[type];
  g.fillStyle(PALETTE.white, 1).fillCircle(x, y, r).lineStyle(5, PALETTE.ink, 1).strokeCircle(x, y, r);
  g.fillStyle(detail.color, 1).fillCircle(x, y, r * 0.74);
  drawIcon(g, ITEM_GUIDE.find((item) => item.type === type)!.icon, x, y, r, PALETTE.white);
}
/** "+100" floating up from a spot once the marble drops in. */
function showPop(pop: Phaser.GameObjects.Text, x: number, y: number, k: number) {
  pop.setPosition(x, y - 60 - 60 * k).setAlpha(k <= 0 ? 0 : k < 0.75 ? 1 : (1 - k) / 0.25);
}

const ITEM_DEMOS: Record<GameItemType, ItemDemo> = {
  // Same needle swing on both sides; with the lens the shot direction only wobbles half as far.
  "stability-lens": {
    period: 2600,
    draw: (g, _t, time, ui) => {
      drawField(g);
      drawDashed(g, ITEM_W / 2, 40, ITEM_W / 2, ITEM_H - 40, PALETTE.white, 0.5);
      const swing = Math.sin(time / 300);
      [{ cx: ITEM_W * 0.25, amp: 26 }, { cx: ITEM_W * 0.75, amp: 13 }].forEach(({ cx, amp }, side) => {
        const mx = cx;
        const my = ITEM_H - 200;
        const spread = Phaser.Math.DegToRad(amp);
        // Cone of where the shot can end up.
        g.fillStyle(PALETTE.white, 0.22).slice(mx, my, 280, -Math.PI / 2 - spread, -Math.PI / 2 + spread, false).fillPath();
        drawArrow(g, mx, my, -Math.PI / 2 + spread * swing, 230, side === 0 ? PALETTE.sun : 0x8fe3ff);
        drawMarble(g, mx, my, 34, PLAYER_COLORS[0]);
        // Timing gauge with the needle sweeping across.
        const gy = ITEM_H - 92;
        const half = 140;
        g.fillStyle(PALETTE.white, 1).fillRoundedRect(cx - half, gy, half * 2, 30, 15);
        g.fillStyle(0x4ee08f, 1).fillRect(cx - half * 0.32, gy, half * 0.64, 30);
        g.lineStyle(4, PALETTE.ink, 0.9).strokeRoundedRect(cx - half, gy, half * 2, 30, 15);
        const nx = cx + (half - 16) * swing;
        g.fillStyle(PALETTE.white, 1).fillTriangle(nx - 15, gy - 12, nx + 15, gy - 12, nx, gy + 14)
          .lineStyle(4, PALETTE.ink, 0.95).strokeTriangle(nx - 15, gy - 12, nx + 15, gy - 12, nx, gy + 14);
      });
      drawToken(g, ITEM_W * 0.75 - 110, 68, "stability-lens", 26);
      ui.labels[0].setText("렌즈 없음").setPosition(ITEM_W * 0.25, 68);
      ui.labels[1].setText("렌즈 효과").setPosition(ITEM_W * 0.75 + 20, 68);
    },
  },
  // Tap the board to drop a wall, then the rival's shot bounces off it.
  "obstacle-kit": {
    period: 4200,
    draw: (g, t, time, ui) => {
      drawField(g);
      const hole = { x: ITEM_W / 2 + 10, y: 116 };
      drawHole(g, hole.x, hole.y);
      const wall = { x: ITEM_W / 2, y: 280, w: 260, h: 46 };
      const tapK = span(t, 0.04, 0.2);
      const build = span(t, 0.18, 0.28);
      const fade = span(t, 0.9, 1);
      if (tapK > 0 && build < 1) {
        drawDashed(g, wall.x - wall.w / 2, wall.y, wall.x + wall.w / 2, wall.y, PALETTE.sun, 0.9 * tapK);
      }
      if (build > 0) drawWall(g, wall.x, wall.y, wall.w, wall.h, PALETTE.sun, 1 - fade, ease.Back.Out(build));
      // Finger tap ripple.
      if (t < 0.3) {
        const ring = (time % 700) / 700;
        g.lineStyle(6, PALETTE.white, (1 - ring) * (1 - build)).strokeCircle(wall.x, wall.y, 20 + 50 * ring);
        g.fillStyle(PALETTE.white, 0.9 * (1 - build)).fillCircle(wall.x + 6, wall.y + 30, 18)
          .lineStyle(4, PALETTE.ink, 0.8 * (1 - build)).strokeCircle(wall.x + 6, wall.y + 30, 18);
      }
      // Rival marble rolls up, hits the wall and bounces back.
      const start = { x: ITEM_W / 2 + 20, y: ITEM_H - 150 };
      const contactY = wall.y + wall.h / 2 + 32;
      const up = ease.Quadratic.In(span(t, 0.34, 0.52));
      const back = ease.Cubic.Out(span(t, 0.52, 0.74));
      const y = back > 0 ? contactY + (ITEM_H - 200 - contactY) * back : start.y + (contactY - start.y) * up;
      const x = start.x + (hole.x - start.x) * 0.1 * (back > 0 ? 1 - back : up);
      if (t >= 0.52 && t < 0.62) {
        const k = span(t, 0.52, 0.62);
        g.lineStyle(7, PALETTE.white, 1 - k);
        for (let i = 0; i < 6; i++) {
          const a = -Math.PI + (i / 5) * Math.PI;
          g.lineBetween(x + Math.cos(a) * (40 + 20 * k), contactY - 20 + Math.sin(a) * (30 + 20 * k), x + Math.cos(a) * (60 + 30 * k), contactY - 20 + Math.sin(a) * (45 + 30 * k));
        }
      }
      if (up > 0 && back <= 0) drawDashed(g, start.x, start.y, hole.x, hole.y + 50, PLAYER_COLORS[1], 0.35);
      drawMarble(g, x, y, 32, PLAYER_COLORS[1], 1 - fade);
      drawMarble(g, 130, ITEM_H - 200, 32, PLAYER_COLORS[0]);
      ui.labels[0].setText("상대").setPosition(x, y + 54).setAlpha(1 - fade);
      ui.labels[1].setText("나").setPosition(130, ITEM_H - 146);
      ui.caption.setText(t < 0.3 ? "① 보드를 눌러 벽 설치" : "② 상대 길을 막아요!");
    },
  },
  // The shot glows purple and passes straight through the wall into the hole.
  "phase-shot": {
    period: 3600,
    draw: (g, t, time, ui) => {
      drawField(g);
      const hole = { x: ITEM_W / 2, y: 108 };
      const start = { x: ITEM_W / 2, y: ITEM_H - 150 };
      drawHole(g, hole.x, hole.y);
      const purple = GAME_ITEM_DETAILS["phase-shot"].color;
      const roll = ease.Sine.InOut(span(t, 0.22, 0.7));
      const sink = span(t, 0.7, 0.78);
      const y = start.y + (hole.y - start.y) * roll;
      const wallY = ITEM_H / 2 - 10;
      const inside = Math.abs(y - wallY) < 60 && roll > 0 && roll < 1;
      drawWall(g, ITEM_W / 2, wallY, 420, 44, BLOCK_FILL, inside ? 0.55 : 1);
      if (roll <= 0) drawArrow(g, start.x, start.y, -Math.PI / 2, 170 + 20 * Math.sin(time / 120), purple);
      if (roll > 0 && roll < 1) {
        for (let i = 4; i >= 1; i--) {
          const ty = Math.min(start.y, y + i * 34);
          g.fillStyle(purple, 0.12 * (5 - i)).fillCircle(start.x, ty, 30 - i * 3);
        }
      }
      if (sink < 1) {
        const r = 32 * (1 - ease.Quadratic.In(sink));
        g.fillStyle(purple, 0.3 + 0.15 * Math.sin(time / 90)).fillCircle(start.x, y, r + 16);
        drawMarble(g, start.x, y, r, PLAYER_COLORS[0], inside ? 0.55 : 1);
      }
      showPop(ui.pop, hole.x, hole.y, span(t, 0.74, 1));
      ui.caption.setText(roll <= 0 ? "누르고 발사하면" : "벽을 그대로 통과!");
    },
  },
  // Off-line shot curves into the hole once it gets close; the straight path would have missed.
  magnet: {
    period: 3800,
    draw: (g, t, time, ui) => {
      drawField(g);
      const hole = { x: ITEM_W * 0.42, y: 160 };
      const start = { x: ITEM_W * 0.3, y: ITEM_H - 140 };
      const miss = { x: hole.x + 150, y: hole.y + 10 };
      const red = GAME_ITEM_DETAILS.magnet.color;
      for (let i = 0; i < 3; i++) {
        const k = ((time / 1300) + i / 3) % 1;
        g.lineStyle(6, red, 0.7 * (1 - k)).strokeCircle(hole.x, hole.y, 50 + 150 * k);
      }
      drawHole(g, hole.x, hole.y);
      drawDashed(g, start.x, start.y, start.x + (miss.x - start.x) * 1.35, start.y + (miss.y - start.y) * 1.35, PALETTE.white, 0.55);
      const roll = span(t, 0.12, 0.72);
      const sink = span(t, 0.72, 0.8);
      // Quadratic curve: heads for the miss point, then bends into the hole.
      const k = ease.Sine.Out(roll);
      const bx = (1 - k) * (1 - k) * start.x + 2 * (1 - k) * k * miss.x + k * k * hole.x;
      const by = (1 - k) * (1 - k) * start.y + 2 * (1 - k) * k * miss.y + k * k * hole.y;
      if (roll <= 0) drawArrow(g, start.x, start.y, Math.atan2(miss.y - start.y, miss.x - start.x), 150, PALETTE.sun);
      if (sink < 1) drawMarble(g, bx, by, 32 * (1 - ease.Quadratic.In(sink)), PLAYER_COLORS[0]);
      drawToken(g, hole.x + 96, hole.y - 70, "magnet", 26);
      ui.labels[0].setText("원래 길").setPosition(miss.x + 90, miss.y - 40);
      showPop(ui.pop, hole.x, hole.y, span(t, 0.76, 1));
      ui.caption.setText(roll < 0.55 ? "홀 근처를 지나가면" : "쏙 끌려 들어가요!");
    },
  },
};

/** Paged item guide: one page per item with a looping animation of its effect. */
export function openItemGuide(scene: Phaser.Scene) {
  const layer = scene.add.container(0, 0).setDepth(10_000);
  const centerX = GAME_WINDOW_WIDTH / 2;
  const panelWidth = 960;
  const panelHeight = 1400;
  const panelTop = GAME_WINDOW_HEIGHT / 2 - panelHeight / 2;
  const mediaLeft = centerX - ITEM_W / 2;
  const mediaTop = panelTop + 176;

  layer.add(addScrim(scene, 0.62));
  layer.add(addPanel(scene, centerX, GAME_WINDOW_HEIGHT / 2, panelWidth, panelHeight, { fill: PALETTE.paper, radius: 56 }));
  const swipeZone = scene.add.zone(centerX, GAME_WINDOW_HEIGHT / 2, panelWidth, panelHeight).setInteractive();
  layer.add(swipeZone);
  layer.add(addText(scene, centerX, panelTop + 88, "아이템 설명", { size: TYPE.h1, display: true, color: PALETTE.sun, stroke: PALETTE.ink, strokeWidth: 14 }));

  let destroyed = false;
  let pageIndex = 0;
  let pageLayer: Phaser.GameObjects.Container | null = null;
  let tick: ((time: number) => void) | null = null;
  const close = () => { if (!destroyed) layer.destroy(true); };

  const closeX = centerX + panelWidth / 2 - 76;
  const closeY = panelTop + 78;
  const closeIcon = scene.add.graphics();
  closeIcon.fillStyle(PALETTE.cream, 1).fillCircle(closeX, closeY, 44).lineStyle(5, PALETTE.ink, 0.92).strokeCircle(closeX, closeY, 44);
  drawIcon(closeIcon, "close", closeX, closeY, 44, PALETTE.ink);
  const closeHit = scene.add.zone(closeX, closeY, 110, 110).setInteractive({ useHandCursor: true });
  closeHit.on("pointerup", () => { playSoundEffect("ui"); close(); });
  layer.add([closeIcon, closeHit]);

  const navY = panelTop + panelHeight - 130;
  const prevButton = addButton(scene, centerX - 222, navY, 360, 140, "◀ 이전", () => onLeft(), {
    tone: "neutral", size: TYPE.title, sound: () => playSoundEffect("ui"),
  });
  const nextButton = addButton(scene, centerX + 196, navY, 412, 140, "다음 ▶", () => {
    if (pageIndex === ITEM_GUIDE.length - 1) close(); else go(pageIndex + 1);
  }, { tone: "primary", size: TYPE.title, sound: () => playSoundEffect("ui") });
  layer.add([prevButton, nextButton]);

  const renderDemo = (target: Phaser.GameObjects.Container, type: GameItemType) => {
    const frame = scene.add.graphics();
    frame.fillStyle(PALETTE.creamShade, 1).fillRoundedRect(mediaLeft - 6, mediaTop - 6, ITEM_W + 12, ITEM_H + 12, 34);
    target.add(frame);
    const media = scene.add.container(mediaLeft, mediaTop);
    target.add(media);
    const maskShape = scene.make.graphics({}, false);
    maskShape.fillStyle(0xffffff, 1).fillRoundedRect(mediaLeft, mediaTop, ITEM_W, ITEM_H, 30);
    media.setMask(maskShape.createGeometryMask());
    media.once("destroy", () => maskShape.destroy());
    const g = scene.add.graphics();
    const label = () => addText(scene, 0, 0, "", { size: TYPE.label, color: PALETTE.white, stroke: PALETTE.ink, strokeWidth: 8 });
    const ui: ItemDemoUi = {
      caption: addText(scene, ITEM_W / 2, ITEM_H - 46, "", { size: TYPE.body, display: true, color: PALETTE.white, stroke: PALETTE.ink, strokeWidth: 11 }),
      pop: addText(scene, 0, 0, "+100", { size: TYPE.h2, display: true, color: PALETTE.sun, stroke: PALETTE.ink, strokeWidth: 10 }).setAlpha(0),
      labels: [label(), label()],
    };
    media.add([g, ...ui.labels, ui.pop, ui.caption]);
    const border = scene.add.graphics();
    border.lineStyle(6, PALETTE.ink, 0.92).strokeRoundedRect(mediaLeft, mediaTop, ITEM_W, ITEM_H, 30);
    target.add(border);
    const demo = ITEM_DEMOS[type];
    const startedAt = scene.time.now;
    return (time: number) => {
      const elapsed = time - startedAt;
      g.clear();
      demo.draw(g, (elapsed % demo.period) / demo.period, elapsed, ui);
    };
  };

  const go = (next: number) => {
    if (destroyed) return;
    pageIndex = Phaser.Math.Clamp(next, 0, ITEM_GUIDE.length - 1);
    pageLayer?.destroy(true);
    pageLayer = scene.add.container(0, 0);
    layer.addAt(pageLayer, layer.getIndex(prevButton));
    const item = ITEM_GUIDE[pageIndex];
    const detail = GAME_ITEM_DETAILS[item.type];
    const isLast = pageIndex === ITEM_GUIDE.length - 1;

    tick = renderDemo(pageLayer, item.type);
    tick(scene.time.now);

    const headY = mediaTop + ITEM_H + 90;
    const badge = scene.add.graphics();
    badge.fillStyle(detail.color, 1).fillCircle(0, 0, 46).lineStyle(5, PALETTE.ink, 0.92).strokeCircle(0, 0, 46);
    drawIcon(badge, item.icon, 0, 0, 50, PALETTE.white);
    const title = addText(scene, 0, 0, detail.name, { size: TYPE.h2, display: true, originX: 0, originY: 0.5 });
    const how = addText(scene, 0, 0, item.how, { size: 28, color: PALETTE.tealShade, originX: 0, originY: 0.5 });
    const rowWidth = 92 + 22 + title.width + 24 + how.width;
    const rowLeft = centerX - rowWidth / 2;
    badge.setPosition(rowLeft + 46, headY);
    title.setPosition(rowLeft + 92 + 22, headY);
    how.setPosition(rowLeft + 92 + 22 + title.width + 24, headY + 4);
    pageLayer.add([badge, title, how]);

    pageLayer.add(fitText(addText(scene, centerX, headY + 76, item.body, {
      size: TYPE.small + 3, bold: false, color: PALETTE.inkSoft, originY: 0, wrap: 820, lineSpacing: 12,
    }), 840, 200));

    const dotsY = navY - 130;
    const dots = scene.add.graphics();
    const dotGap = 20;
    const dotsWidth = 64 + (ITEM_GUIDE.length - 1) * (24 + dotGap);
    let x = centerX - dotsWidth / 2;
    ITEM_GUIDE.forEach((_, i) => {
      if (i === pageIndex) {
        dots.fillStyle(PALETTE.sun, 1).fillRoundedRect(x, dotsY - 12, 64, 24, 12).lineStyle(4, PALETTE.ink, 0.9).strokeRoundedRect(x, dotsY - 12, 64, 24, 12);
        x += 64 + dotGap;
      } else {
        dots.fillStyle(PALETTE.creamShade, 1).fillCircle(x + 12, dotsY, 12);
        x += 24 + dotGap;
      }
    });
    pageLayer.add(dots);
    pageLayer.add(addText(scene, centerX + panelWidth / 2 - 70, dotsY, `${pageIndex + 1}/${ITEM_GUIDE.length}`, {
      size: TYPE.small, color: PALETTE.inkSoft, originX: 1,
    }));

    prevButton.setEnabled(pageIndex > 0);
    nextButton.setTone(isLast ? "go" : "primary").setText(isLast ? "알겠어요!" : "다음 ▶");
  };

  const onUpdate = (time: number) => tick?.(time);
  scene.events.on("update", onUpdate);
  const onLeft = () => { if (pageIndex > 0) go(pageIndex - 1); };
  const onRight = () => { if (pageIndex < ITEM_GUIDE.length - 1) go(pageIndex + 1); };
  scene.input.keyboard?.on("keydown-ESC", close);
  scene.input.keyboard?.on("keydown-LEFT", onLeft);
  scene.input.keyboard?.on("keydown-RIGHT", onRight);
  let swipeStart: { x: number; y: number } | null = null;
  swipeZone.on("pointerdown", (pointer: Phaser.Input.Pointer) => { swipeStart = { x: pointer.x, y: pointer.y }; });
  const onPointerUp = (pointer: Phaser.Input.Pointer) => {
    if (!swipeStart) return;
    const dx = pointer.x - swipeStart.x;
    const dy = pointer.y - swipeStart.y;
    swipeStart = null;
    if (Math.abs(dx) < 90 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    if (dx < 0) onRight(); else onLeft();
  };
  scene.input.on("pointerup", onPointerUp);

  layer.once("destroy", () => {
    destroyed = true;
    tick = null;
    scene.events.off("update", onUpdate);
    scene.input.keyboard?.off("keydown-ESC", close);
    scene.input.keyboard?.off("keydown-LEFT", onLeft);
    scene.input.keyboard?.off("keydown-RIGHT", onRight);
    scene.input.off("pointerup", onPointerUp);
  });

  go(0);
  return layer;
}
