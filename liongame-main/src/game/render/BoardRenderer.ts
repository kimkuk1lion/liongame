import type { GameImpact, RenderArgs } from "../../system";
import type { MapObstacle } from "../maps";

/** Feedback quality of the current aim, from the timing gauge. */
export type AimQuality = "good" | "ok" | "bad";

export type AimPreview = {
  /** Marble position the drag started from (board coordinates). */
  origin: { x: number; y: number };
  /** Current finger position (board coordinates). */
  pointer: { x: number; y: number };
  /** Half-angle of the possible launch cone, in radians. */
  spread: number;
  quality: AimQuality;
};

/**
 * Everything the match screen needs from a board view.
 *
 * The Phaser 2D view implements it today; a three.js 3D view can implement the
 * same contract later without touching game rules, input or online sync.
 * All positions are board coordinates (0..GAME_WIDTH, 0..GAME_HEIGHT).
 */
export interface BoardRenderer {
  /** Draws the authoritative state pushed by `System` after every change. */
  render(state: RenderArgs): void;
  /** Re-applies rotating obstacle angles between full renders. */
  updateObstacleRotations(obstacles: readonly MapObstacle[]): void;
  /** Marks the marble that is phasing through obstacles this shot. */
  setPhaseThrough(marbleIndex: number | null): void;
  /** Hides a marble while the start intro carries it to its spot (takes effect on the next render). */
  setMarbleHidden(marbleIndex: number, hidden: boolean): void;
  /** Show the magnet's pull area around its target while a magnet shot rolls (null hides it). */
  setMagnetTarget(point: { x: number; y: number } | null): void;
  showAim(aim: AimPreview): void;
  hideAim(): void;
  /** Burst effect where the lion swallowed a marble (board coordinates). */
  /** Small hit effects: bounce dust, marble clack sparks, hole sparkle with score pop, item pickup. */
  playImpact(impact: GameImpact): void;
  /** `final`: the catch that ends the game, played as a big slow-motion close-up (about one second). */
  playCapture(point: { x: number; y: number }, victimIndex: number, points: number, final?: boolean): void;
  /** Ghost of an obstacle about to be installed; `null` hides it. */
  showPlacement(point: { x: number; y: number } | null, valid: boolean): void;
  /** Converts a screen (canvas) point to board coordinates. */
  screenToBoard(x: number, y: number): { x: number; y: number };
  /** Converts a board point to screen (canvas) coordinates. */
  boardToScreen(point: { x: number; y: number }): { x: number; y: number };
  isInsideBoard(point: { x: number; y: number }): boolean;
  destroy(): void;
}
