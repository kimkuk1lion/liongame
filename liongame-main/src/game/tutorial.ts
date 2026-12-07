import { GAME_WINDOW_HEIGHT, GAME_WINDOW_WIDTH } from "../constants";
import { STAGE_BLEED_X, STAGE_BLEED_Y } from "./stage";
import type { RenderArgs } from "../system";
import { playSoundEffect } from "./audio";
import { GAME_ITEM_DETAILS, type GameItemType } from "./items";
import { SCORE_RULES } from "./Marble";
import type { BoardRenderer } from "./render/BoardRenderer";
import { PALETTE, TYPE } from "./theme";
import { addButton, addPanel, addText, fitText } from "./uiKit";
import { ITEM_GUIDE } from "./gameGuide";

/* ------------------------------------------------------------ saved state */

const TUTORIAL_KEY = "liongame.tutorial.v1";

type TutorialState = {
  /** The guided first match (aim → timing → holes) was finished or skipped. */
  done: boolean;
  /** One-time tips that can show up in any match against the computer. */
  lionTip: boolean;
  itemTip: boolean;
};

function loadState(): TutorialState {
  try {
    const raw = JSON.parse(window.localStorage.getItem(TUTORIAL_KEY) ?? "{}") as Partial<TutorialState>;
    return { done: raw.done === true, lionTip: raw.lionTip === true, itemTip: raw.itemTip === true };
  } catch {
    return { done: false, lionTip: false, itemTip: false };
  }
}

function saveState(state: TutorialState) {
  try {
    window.localStorage.setItem(TUTORIAL_KEY, JSON.stringify(state));
  } catch {
    // Private mode etc.: the tutorial just shows again next time.
  }
}

export function isTutorialDone() {
  return loadState().done;
}

/** "튜토리얼 다시 보기": forget everything so the guided match and tips show again. */
export function resetTutorial() {
  saveState({ done: false, lionTip: false, itemTip: false });
}

/* ----------------------------------------------------------------- coach */

type Spot =
  | { kind: "circle"; x: number; y: number; r: number }
  | { kind: "rect"; x: number; y: number; w: number; h: number };

type BubbleContent = {
  title: string;
  body: string;
  ok?: () => void;
  /** Fixed bubble centre instead of next to the highlight. */
  anchorY?: number;
};

type Step = "aim" | "power" | "hole" | "done";

export type TutorialCoachOptions = {
  /** The guided first match; otherwise only the one-time lion/item tips run. */
  guided: boolean;
  renderer: BoardRenderer;
  playerIndex: number;
  /** Screen position of the timing gauge shown while aiming. */
  meter: { x: number; y: number; w: number; h: number };
  /** Screen position of an item's slot in the left rail. */
  itemSlot: (type: GameItemType) => { x: number; y: number };
};

const DEPTH = 150;
const BUBBLE_WIDTH = 820;

/**
 * Speech-bubble coach for the first match. It only reacts to what the player does:
 * each step waits for its own condition (drag started, shot fired, hole entered),
 * dims the rest of the screen and lights up the part that matters.
 */
export class TutorialCoach {
  private state = loadState();
  private step: Step;
  private holeStart = -1;
  private holeExplained = false;
  private holeScoredEarly = false;
  private lastArgs: RenderArgs | null = null;
  private playerTurn = false;
  private pendingTip: { kind: "lion" } | { kind: "item"; type: GameItemType } | null = null;
  private tipOpen = false;
  private knownItems: Set<GameItemType> | null = null;
  private wasLion = false;
  private finished = false;

  private readonly dim: Phaser.GameObjects.Graphics;
  private readonly ring: Phaser.GameObjects.Graphics;
  private readonly hand: Phaser.GameObjects.Container;
  private bubble: Phaser.GameObjects.Container | null = null;
  private spot: (() => Spot | null) | null = null;
  private dimAlpha = 0.55;
  private ringTarget: (() => { x: number; y: number } | null) | null = null;
  private shownKey = "";
  private readonly onUpdate = () => this.redraw();

  constructor(private readonly scene: Phaser.Scene, private readonly options: TutorialCoachOptions) {
    this.step = options.guided ? "aim" : "done";
    if (options.guided) {
      // A replay starts fresh; the tips belong to the walkthrough too.
      this.state = { done: false, lionTip: false, itemTip: false };
    }
    this.dim = scene.add.graphics().setDepth(DEPTH);
    this.ring = scene.add.graphics().setDepth(DEPTH + 1);
    this.hand = this.createHand();
    scene.events.on("update", this.onUpdate);
  }

  /** True while a tip card waits for "알겠어요"; the board ignores input meanwhile. */
  get blocking() {
    return this.tipOpen;
  }

  /** Called on every state render from the match. */
  sync(args: RenderArgs, playerTurn: boolean) {
    if (this.finished) return;
    this.lastArgs = args;
    this.playerTurn = playerTurn;
    const me = args.marbles[this.options.playerIndex];

    if (args.state === "game_over") {
      if (this.step !== "done") this.completeGuided(false);
      this.clear();
      return;
    }

    // Watch for first-time events, even mid-roll; the tip waits for the player's turn.
    if (me) {
      const owned = new Set<GameItemType>([
        ...(args.stabilityLensOwners[this.options.playerIndex] ? ["stability-lens" as GameItemType] : []),
        ...(args.playerItems[this.options.playerIndex] ?? []),
      ]);
      if (this.knownItems && !this.state.itemTip && !this.pendingTip) {
        const gained = [...owned].find((type) => !this.knownItems!.has(type));
        if (gained) this.pendingTip = { kind: "item", type: gained };
      }
      this.knownItems = owned;
      const lion = me.lion && me.alive;
      if (lion && !this.wasLion && !this.state.lionTip) this.pendingTip = { kind: "lion" };
      this.wasLion = lion;
      if (this.step === "hole" && this.holeStart >= 0 && (me.hole > this.holeStart || me.lion)) {
        if (this.holeExplained) {
          this.completeGuided(true);
        } else {
          this.holeScoredEarly = true;
        }
      }
    }
    this.present();
  }

  onDragStart() {
    if (this.finished) return;
    if (this.step === "aim") {
      this.step = "power";
      this.present();
    } else if (this.step === "hole" && !this.holeExplained) {
      this.holeExplained = true;
      if (this.holeScoredEarly) this.completeGuided(false);
      this.present();
    }
  }

  onDragEnd(launched: boolean) {
    if (this.finished || this.step !== "power") return;
    if (launched) {
      const me = this.lastArgs?.marbles[this.options.playerIndex];
      this.holeStart = me ? me.hole : 0;
      this.step = "hole";
    } else {
      this.step = "aim";
    }
    this.present();
  }

  destroy() {
    this.finished = true;
    this.scene.events.off("update", this.onUpdate);
    this.clear();
    this.dim.destroy();
    this.ring.destroy();
    this.hand.destroy(true);
  }

  /* ------------------------------------------------------------ flow */

  private skip() {
    this.state = { done: true, lionTip: true, itemTip: true };
    saveState(this.state);
    this.step = "done";
    this.pendingTip = null;
    this.tipOpen = false;
    this.clear();
    this.finished = true;
  }

  private completeGuided(cheer: boolean) {
    this.step = "done";
    this.state.done = true;
    saveState(this.state);
    this.ringTarget = null;
    if (cheer) this.toast("잘했어요! 이렇게 번호 순서대로 넣으면 돼요");
  }

  /** Decides what to show for the current state. */
  private present() {
    const args = this.lastArgs;
    if (!args || this.finished) return;
    const me = args.marbles[this.options.playerIndex];
    const { renderer } = this.options;

    // The glowing ring on the next target hole stays for the whole hole step on my turns.
    if (this.step === "hole" && this.playerTurn && me && me.hole < args.holes.length) {
      const hole = args.holes[me.hole];
      this.ringTarget = () => renderer.boardToScreen(hole);
    } else {
      this.ringTarget = null;
    }

    if (this.tipOpen) return;
    if (!this.playerTurn && this.step !== "power") {
      this.show("", null);
      return;
    }

    if (this.step === "aim" && me) {
      const fresh = this.show("aim", () => {
        const p = renderer.boardToScreen(me);
        return { kind: "circle", x: p.x, y: p.y, r: 95 };
      }, {
        title: "1. 구슬 쏘기",
        body: "내 구슬을 꾹 누른 채로\n뒤로 당겨 보세요.\n당긴 반대쪽으로 날아가요!",
        // Keep the path to the first hole visible.
        anchorY: 640,
      }, 0.55);
      if (fresh) this.playHand(me, args);
      return;
    }
    if (this.step === "power") {
      const { meter } = this.options;
      this.show("power", () => ({ kind: "rect", x: meter.x, y: meter.y, w: meter.w + 30, h: meter.h + 30 }), {
        title: "2. 세기와 흔들림",
        body: "멀리 당길수록 세게 나가요.\n바늘이 가운데 초록색일 때 손을 떼면\n방향이 흔들리지 않고 똑바로 가요!",
      }, 0.3);
      this.pulseMeter = true;
      return;
    }
    if (this.step === "hole" && !this.holeExplained && me && me.hole < args.holes.length) {
      const hole = args.holes[me.hole];
      this.show(`hole-${me.hole}-${this.holeScoredEarly}`, () => {
        const p = renderer.boardToScreen(hole);
        return { kind: "circle", x: p.x, y: p.y, r: 90 };
      }, {
        title: this.holeScoredEarly ? "첫 구멍 성공!" : "3. 구멍 넣기",
        body: this.holeScoredEarly
          ? `구멍에 들어가면 ${SCORE_RULES.holeEntry}점! 반짝이는 다음 구멍도\n번호 순서대로 넣어 보세요.\n마지막 구멍까지 지나면 사자가 돼요!`
          : `반짝이는 구멍이 다음 목표예요.\n번호 순서대로 넣을 때마다 ${SCORE_RULES.holeEntry}점,\n마지막 구멍까지 지나면 사자가 돼요!`,
      }, 0.5);
      return;
    }
    if (this.pendingTip && args.state === "wait_move") {
      this.openTip(this.pendingTip);
      return;
    }
    this.show("", null);
  }

  private openTip(tip: { kind: "lion" } | { kind: "item"; type: GameItemType }) {
    this.pendingTip = null;
    this.tipOpen = true;
    const me = this.lastArgs?.marbles[this.options.playerIndex];
    const close = () => {
      this.tipOpen = false;
      if (tip.kind === "lion") this.state.lionTip = true; else this.state.itemTip = true;
      saveState(this.state);
      this.show("", null);
      this.present();
    };
    if (tip.kind === "lion") {
      this.state.lionTip = true;
      this.show("tip-lion", () => {
        if (!me) return null;
        const p = this.options.renderer.boardToScreen(me);
        return { kind: "circle", x: p.x, y: p.y, r: 100 };
      }, {
        title: "사자로 변신했어요!",
        body: `이제 다른 구슬을 맞히면 잡을 수 있어요.\n잡힌 구슬은 탈락하고 나는 ${SCORE_RULES.lionCapture}점!\n잡아도 내 구슬은 계속 굴러가요.`,
        ok: close,
      }, 0.6);
      return;
    }
    this.state.itemTip = true;
    const detail = GAME_ITEM_DETAILS[tip.type];
    const guide = ITEM_GUIDE.find((item) => item.type === tip.type);
    const slot = this.options.itemSlot(tip.type);
    this.show(`tip-item-${tip.type}`, () => ({ kind: "circle", x: slot.x, y: slot.y, r: 92 }), {
      title: `아이템 획득: ${detail.name}`,
      body: `${guide?.body ?? ""}\n${tip.type === "stability-lens" ? "따로 누를 필요 없이 바로 적용돼요." : "왼쪽 칸을 눌러 쓰고 발사하세요."}`,
      ok: close,
    }, 0.6);
  }

  /* ---------------------------------------------------------- drawing */

  private pulseMeter = false;

  private clear() {
    this.show("", null);
    this.ringTarget = null;
    this.ring.clear();
  }

  private show(
    key: string,
    spot: (() => Spot | null) | null,
    content?: BubbleContent,
    dimAlpha = 0.55,
  ) {
    if (key === this.shownKey) return false;
    this.shownKey = key;
    this.spot = spot;
    this.dimAlpha = dimAlpha;
    this.pulseMeter = false;
    this.bubble?.destroy(true);
    this.bubble = null;
    this.stopHand();
    this.dim.clear();
    if (!spot || !content) return false;
    const target = spot();
    if (!target) return false;
    this.bubble = this.createBubble(target, content);
    this.bubble.setAlpha(0).setScale(0.92);
    this.scene.tweens.add({ targets: this.bubble, alpha: 1, scale: 1, duration: 260, ease: "Back.easeOut" });
    this.redraw();
    return true;
  }

  private redraw() {
    this.dim.clear();
    const spot = this.spot?.();
    if (spot && this.bubble) {
      const alpha = this.dimAlpha;
      const W = GAME_WINDOW_WIDTH;
      const H = GAME_WINDOW_HEIGHT;
      if (spot.kind === "circle") {
        // A huge stroke around the circle darkens everything except its inside.
        const band = 2400;
        this.dim.lineStyle(band, 0x000000, alpha).strokeCircle(spot.x, spot.y, spot.r + band / 2);
        const pulse = 0.5 + 0.5 * Math.sin(this.scene.time.now / 220);
        this.dim.lineStyle(8, PALETTE.sun, 0.6 + 0.4 * pulse).strokeCircle(spot.x, spot.y, spot.r + 2 * pulse);
      } else {
        const left = spot.x - spot.w / 2;
        const top = spot.y - spot.h / 2;
        this.dim.fillStyle(0x000000, alpha);
        // Reach past the stage so taller and wider screens are dimmed edge to edge.
        const L = -STAGE_BLEED_X;
        const T = -STAGE_BLEED_Y;
        this.dim.fillRect(L, T, W - 2 * L, top - T);
        this.dim.fillRect(L, top + spot.h, W - 2 * L, H - T - top - spot.h);
        this.dim.fillRect(L, top, left - L, spot.h);
        this.dim.fillRect(left + spot.w, top, W - L - left - spot.w, spot.h);
        const pulse = this.pulseMeter ? 0.5 + 0.5 * Math.sin(this.scene.time.now / 160) : 1;
        this.dim.lineStyle(8 + 4 * pulse, PALETTE.sun, 0.55 + 0.45 * pulse).strokeRoundedRect(left, top, spot.w, spot.h, 44);
      }
    }

    this.ring.clear();
    const ringAt = this.ringTarget?.();
    if (ringAt) {
      const t = this.scene.time.now / 1000;
      const wave = (t % 1.2) / 1.2;
      this.ring.lineStyle(10, PALETTE.sun, 0.95).strokeCircle(ringAt.x, ringAt.y, 52 + 6 * Math.sin(t * 5));
      this.ring.lineStyle(6, PALETTE.white, 0.8 * (1 - wave)).strokeCircle(ringAt.x, ringAt.y, 56 + 60 * wave);
    }
  }

  private createBubble(target: Spot, content: BubbleContent) {
    const container = this.scene.add.container(0, 0).setDepth(DEPTH + 3);
    const title = addText(this.scene, 0, 0, content.title, {
      size: TYPE.title, display: true, color: PALETTE.orange, stroke: PALETTE.ink, strokeWidth: 8, originX: 0.5, originY: 0,
    });
    fitText(title, BUBBLE_WIDTH - 280);
    const body = addText(this.scene, 0, 0, content.body, {
      size: TYPE.small + 1, bold: false, color: PALETTE.ink, originX: 0.5, originY: 0, wrap: BUBBLE_WIDTH - 80, lineSpacing: 8,
    });
    fitText(body, BUBBLE_WIDTH - 70, 360);
    const footer = content.ok ? 120 : 30;
    const height = 50 + title.displayHeight + 22 + body.displayHeight + footer;

    // Above the highlight when it sits low on the screen, below it otherwise.
    const spotY = target.y;
    const spotHalf = target.kind === "circle" ? target.r : target.h / 2;
    const below = spotY < GAME_WINDOW_HEIGHT * 0.45;
    const gap = 44;
    let centerY = below ? spotY + spotHalf + gap + height / 2 : spotY - spotHalf - gap - height / 2;
    if (content.anchorY !== undefined) centerY = content.anchorY;
    centerY = Math.max(height / 2 + 150, Math.min(GAME_WINDOW_HEIGHT - height / 2 - 20, centerY));
    const centerX = GAME_WINDOW_WIDTH / 2;
    const top = centerY - height / 2;

    const panel = addPanel(this.scene, centerX, centerY, BUBBLE_WIDTH, height, { fill: PALETTE.paper, radius: 44, depth: 10 });
    // Tail pointing at the highlight.
    const tail = this.scene.add.graphics();
    const tailX = Math.max(centerX - BUBBLE_WIDTH / 2 + 70, Math.min(centerX + BUBBLE_WIDTH / 2 - 70, target.x));
    const edgeY = below ? top + 4 : top + height - 4;
    const tipY = below ? edgeY - 34 : edgeY + 34;
    tail.fillStyle(PALETTE.paper, 1).lineStyle(5, PALETTE.ink, 0.92);
    tail.fillTriangle(tailX - 26, edgeY, tailX + 26, edgeY, tailX, tipY);
    tail.lineBetween(tailX - 26, edgeY, tailX, tipY).lineBetween(tailX + 26, edgeY, tailX, tipY);
    container.add(panel);
    if (content.anchorY === undefined) container.add(tail); else tail.destroy();

    title.setPosition(centerX, top + 36);
    body.setPosition(centerX, top + 36 + title.displayHeight + 22);
    container.add([title, body]);

    if (content.ok) {
      container.add(addButton(this.scene, centerX, top + height - 70, 360, 96, "알겠어요!", content.ok, {
        tone: "primary", size: TYPE.label, sound: () => playSoundEffect("ui"),
      }));
    }
    if (this.options.guided && this.step !== "done") {
      container.add(addButton(this.scene, centerX + BUBBLE_WIDTH / 2 - 110, top + 50, 180, 70, "건너뛰기", () => this.skip(), {
        tone: "neutral", size: 28, radius: 35, sound: () => playSoundEffect("ui"),
      }));
    }
    return container;
  }

  private createHand() {
    const hand = this.scene.add.container(0, 0).setDepth(DEPTH + 2).setVisible(false);
    const g = this.scene.add.graphics();
    g.fillStyle(0x000000, 0.25).fillCircle(4, 8, 40);
    g.fillStyle(PALETTE.white, 0.95).fillCircle(0, 0, 40);
    g.lineStyle(6, PALETTE.ink, 0.95).strokeCircle(0, 0, 40);
    g.fillStyle(PALETTE.orange, 1).fillCircle(0, 0, 16);
    hand.add(g);
    return hand;
  }

  private handTween: Phaser.Tweens.TweenChain | null = null;

  /** A fingertip that presses the marble and pulls back, away from the target hole. */
  private playHand(me: { x: number; y: number; hole: number }, args: RenderArgs) {
    this.stopHand();
    const { renderer } = this.options;
    const target = args.holes[Math.min(me.hole, args.holes.length - 1)] ?? { x: me.x, y: me.y - 100 };
    let dx = me.x - target.x;
    let dy = me.y - target.y;
    const length = Math.hypot(dx, dy) || 1;
    dx /= length;
    dy /= length;
    const start = renderer.boardToScreen(me);
    const end = renderer.boardToScreen({ x: me.x + dx * 170, y: me.y + dy * 170 });
    this.hand.setPosition(start.x, start.y).setAlpha(0).setScale(1).setVisible(true);
    this.handTween = this.scene.tweens.chain({
      targets: this.hand,
      loop: -1,
      tweens: [
        { x: start.x, y: start.y, alpha: 1, scale: 0.85, duration: 300 },
        { x: end.x, y: end.y, duration: 900, ease: "Sine.easeInOut" },
        { alpha: 0, scale: 1, duration: 300, delay: 250 },
      ],
    });
  }

  private stopHand() {
    this.handTween?.stop();
    this.handTween = null;
    this.hand.setVisible(false);
  }

  private toast(message: string) {
    const text = addText(this.scene, GAME_WINDOW_WIDTH / 2, 230, message, {
      size: TYPE.label, color: PALETTE.white, stroke: PALETTE.ink, strokeWidth: 10, display: true,
    }).setDepth(DEPTH + 4).setAlpha(0);
    fitText(text, GAME_WINDOW_WIDTH - 80);
    this.scene.tweens.chain({
      targets: text,
      tweens: [
        { alpha: 1, y: 250, duration: 300, ease: "Back.easeOut" },
        { alpha: 0, duration: 400, delay: 2600 },
      ],
      onComplete: () => text.destroy(),
    });
  }
}
