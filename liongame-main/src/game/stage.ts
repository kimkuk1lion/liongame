import type { Scene } from "phaser";
import { GAME_WINDOW_HEIGHT, GAME_WINDOW_WIDTH } from "../constants";

/**
 * The "stage" is the 1080 x 1819 design area every scene is laid out in.
 * The canvas itself grows to the screen's shape (taller on phones, wider on PCs),
 * and each scene's camera keeps the stage centred, so the savanna backdrop
 * fills the whole screen instead of leaving flat bands around the game.
 */

/** How far backdrops and dim layers reach past the stage on every side. */
export const STAGE_BLEED_X = 1100;
export const STAGE_BLEED_Y = 700;

const MAX_WIDTH = GAME_WINDOW_WIDTH + STAGE_BLEED_X * 2;
const MAX_HEIGHT = GAME_WINDOW_HEIGHT + STAGE_BLEED_Y * 2;

/** Canvas size (in game px) that matches the window's shape without cropping the stage. */
export function viewportGameSize() {
  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);
  const scale = Math.min(vw / GAME_WINDOW_WIDTH, vh / GAME_WINDOW_HEIGHT);
  return {
    width: Math.round(Math.min(MAX_WIDTH, Math.max(GAME_WINDOW_WIDTH, vw / scale))),
    height: Math.round(Math.min(MAX_HEIGHT, Math.max(GAME_WINDOW_HEIGHT, vh / scale))),
  };
}

/** The part of the world that is on screen, in stage coordinates. */
export function visibleStage(scene: Scene) {
  const width = scene.scale.gameSize.width;
  const height = scene.scale.gameSize.height;
  const left = -(width - GAME_WINDOW_WIDTH) / 2;
  const top = -(height - GAME_WINDOW_HEIGHT) / 2;
  return { left, top, right: left + width, bottom: top + height, width, height };
}

/**
 * Centres the stage in the scene's main camera now and whenever the canvas is resized.
 * `onResize` lets a scene re-place anything pinned to the screen edges.
 */
export function centerStage(scene: Scene, onResize?: () => void) {
  const apply = () => {
    const view = visibleStage(scene);
    scene.cameras.main.setSize(view.width, view.height).setScroll(view.left, view.top);
    onResize?.();
  };
  apply();
  scene.scale.on("resize", apply);
  scene.events.once("shutdown", () => scene.scale.off("resize", apply));
  scene.events.once("destroy", () => scene.scale.off("resize", apply));
}

/** Stage coordinates of a point given in CSS pixels of the page. */
export function stageFromClient(scene: Scene, clientX: number, clientY: number) {
  const bounds = scene.scale.canvasBounds;
  const view = visibleStage(scene);
  return {
    x: view.left + ((clientX - bounds.left) / Math.max(1, bounds.width)) * view.width,
    y: view.top + ((clientY - bounds.top) / Math.max(1, bounds.height)) * view.height,
  };
}

/** CSS-pixel position on the page of a stage point. */
export function clientFromStage(scene: Scene, x: number, y: number) {
  const bounds = scene.scale.canvasBounds;
  const view = visibleStage(scene);
  return {
    x: bounds.left + ((x - view.left) / view.width) * bounds.width,
    y: bounds.top + ((y - view.top) / view.height) * bounds.height,
    /** CSS px per stage px. */
    scale: bounds.width / view.width,
  };
}
