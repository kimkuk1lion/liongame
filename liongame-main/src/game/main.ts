import { Game as MainGame } from "./scenes/Game";
import { Auth } from "./scenes/Auth";
import { Lobby } from "./scenes/Lobby";
import { CANVAS, Game, Scale, Types } from "phaser";
import RexUIPlugin from "phaser3-rex-plugins/templates/ui/ui-plugin.js";
import { preloadThreeBoard } from "./render/boardViews";
import { viewportGameSize } from "./stage";

// Find out more information about the Game Config at:
// https://docs.phaser.io/api-documentation/typedef/types-core#gameconfig
const config: Types.Core.GameConfig = {
  type: CANVAS,
  // The canvas takes the screen's shape; scenes keep their 1080 x 1819 stage centred (see stage.ts).
  ...viewportGameSize(),
  parent: "game-container",
  backgroundColor: "#ffd98f",
  scale: {
    mode: Scale.FIT,
    autoCenter: Scale.CENTER_BOTH,
  },
  dom: { createContainer: true },
  scene: [Auth, Lobby, MainGame],
  plugins: {
    scene: [{ key: "rexUI", plugin: RexUIPlugin, mapping: "rexUI" }],
  },
};

/** Re-shapes the canvas when the window or phone orientation changes. */
function followViewport(game: Game) {
  let timer = 0;
  const update = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      // The on-screen keyboard is not a new screen shape: keep the layout while typing.
      if (document.activeElement instanceof HTMLInputElement) return;
      const { width, height } = viewportGameSize();
      if (width !== game.scale.gameSize.width || height !== game.scale.gameSize.height) game.scale.setGameSize(width, height);
    }, 120);
  };
  window.addEventListener("resize", update);
  window.addEventListener("orientationchange", update);
  return game;
}

const StartGame = (parent: string) =>
  Promise.all([
    document.fonts.load('16px "Gowun Dodum"'),
    document.fonts.load('16px "Jua"'),
  ])
    .catch(() => [])
    .then(() => {
      // Fetch the 3D board in the background so the menu shows up first.
      void preloadThreeBoard();
      const game = followViewport(new Game({ ...config, parent }));
      game.events.once("ready", () => {
        const boot = document.getElementById("boot");
        boot?.classList.add("lg-boot-done");
        window.setTimeout(() => boot?.remove(), 400);
      });
      return game;
    });

export default StartGame;
