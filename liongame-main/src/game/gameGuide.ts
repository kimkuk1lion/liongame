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
