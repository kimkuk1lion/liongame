import { GAME_WINDOW_HEIGHT, GAME_WINDOW_WIDTH } from "../constants";
import { Game as MainGame } from "./scenes/Game";
import { Auth } from "./scenes/Auth";
import { Lobby } from "./scenes/Lobby";
import { AUTO, Game, Scale, Types } from "phaser";
import RexUIPlugin from "phaser3-rex-plugins/templates/ui/ui-plugin.js";

// Find out more information about the Game Config at:
// https://docs.phaser.io/api-documentation/typedef/types-core#gameconfig
const config: Types.Core.GameConfig = {
  type: AUTO,
  width: GAME_WINDOW_WIDTH,
  height: GAME_WINDOW_HEIGHT,
  parent: "game-container",
  backgroundColor: "#eee9dc",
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

const StartGame = (parent: string) =>
  Promise.all([
    document.fonts.load('16px "Gowun Dodum"'),
    document.fonts.load('16px "Kenney Future Narrow"'),
  ])
    .catch(() => [])
    .then(() => new Game({ ...config, parent }));

export default StartGame;
