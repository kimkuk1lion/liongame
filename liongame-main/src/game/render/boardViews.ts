import type { Scene } from "phaser";
import { loadBoardViewMode, type MarbleAppearance } from "../settings";
import type { BoardRenderer } from "./BoardRenderer";
import { PhaserBoardRenderer } from "./PhaserBoardRenderer";

type ThreeModule = typeof import("./ThreeBoardRenderer");

let threeModule: ThreeModule | null = null;
let loading: Promise<ThreeModule | null> | null = null;

/** Loads the three.js board in its own chunk; resolves null if it can't load. */
export function preloadThreeBoard() {
  loading ??= import("./ThreeBoardRenderer")
    .then((module) => (threeModule = module))
    .catch(() => {
      loading = null;
      return null;
    });
  return loading;
}

/** The 3D board when chosen and available on this device, otherwise the 2D board. */
export function createBoardRenderer(scene: Scene, boardX: number, boardY: number, appearances: MarbleAppearance[]): BoardRenderer {
  if (loadBoardViewMode() === "3d") {
    if (threeModule?.canUseThreeBoard()) {
      try {
        return new threeModule.ThreeBoardRenderer(scene, boardX, boardY, appearances);
      } catch (error) {
        console.warn("3D board failed, using 2D", error);
      }
    } else {
      void preloadThreeBoard();
    }
  }
  return new PhaserBoardRenderer(scene, boardX, boardY, appearances);
}
