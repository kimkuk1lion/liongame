import { GAME_HEIGHT, GAME_WIDTH } from "../constants";

export type Hole = {
  id: number;
  x: number;
  y: number;
};

export type MapObstacle = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  kind?: "fixed" | "corner" | "rotating";
  variant?: "small" | "square" | "large" | "narrow";
  rotation?: number;
  rotationSpeed?: number;
};

export type ObstacleMaterial = "moss" | "stone" | "sandstone";

export type GameMap = {
  name: string;
  backgroundColor: number;
  obstacleColor: number;
  obstacleHighlight: number;
  obstacleMaterial: ObstacleMaterial;
  holes: Hole[];
  obstacles: MapObstacle[];
  /** Top edge of the playable field (a wall across the board); 0 = the whole board. */
  fieldTop?: number;
};

// Every map's first hole sits at the same spot, centred above the start line,
// so the opening shot is the same length on every map (see startPositions).
const BASE_GAME_MAPS: GameMap[] = [
  {
    name: "초원",
    backgroundColor: 0x596d59,
    obstacleColor: 0x66784f,
    obstacleHighlight: 0xc0c792,
    obstacleMaterial: "moss",
    holes: [
      { id: 0, x: 300, y: 950 },
      { id: 1, x: 300, y: 700 },
      { id: 2, x: 300, y: 400 },
      { id: 3, x: 500, y: 400 },
      { id: 4, x: 100, y: 400 },
      { id: 5, x: 300, y: 150 },
    ],
    obstacles: [
      { id: "grass-rock-1", x: 180, y: 820, width: 64, height: 18 },
      { id: "grass-rock-3", x: 205, y: 330, width: 64, height: 18 },
      { id: "grass-rock-4", x: 430, y: 1050, width: 64, height: 18 },
      { id: "grass-rock-5", x: 420, y: 610, width: 64, height: 18 },
      { id: "grass-rock-8", x: 520, y: 170, width: 18, height: 64 },
    ],
  },
  {
    name: "돌기둥",
    backgroundColor: 0x626f6a,
    obstacleColor: 0x697873,
    obstacleHighlight: 0xc6ccc0,
    obstacleMaterial: "stone",
    holes: [
      { id: 0, x: 300, y: 950 },
      { id: 1, x: 480, y: 900 },
      { id: 2, x: 120, y: 700 },
      { id: 3, x: 480, y: 500 },
      { id: 4, x: 120, y: 300 },
      { id: 5, x: 480, y: 120 },
    ],
    obstacles: [
      { id: "pillar-1", x: 270, y: 980, width: 24, height: 68 },
      { id: "pillar-2", x: 320, y: 630, width: 24, height: 68 },
      { id: "pillar-5", x: 430, y: 760, width: 72, height: 18 },
      { id: "pillar-6", x: 145, y: 440, width: 72, height: 18 },
      { id: "pillar-7", x: 400, y: 180, width: 18, height: 68 },
    ],
  },
  {
    name: "협곡",
    backgroundColor: 0x75634e,
    obstacleColor: 0x9b7543,
    obstacleHighlight: 0xe0c084,
    obstacleMaterial: "sandstone",
    holes: [
      { id: 0, x: 300, y: 950 },
      { id: 1, x: 150, y: 870 },
      { id: 2, x: 450, y: 650 },
      { id: 3, x: 150, y: 430 },
      { id: 4, x: 450, y: 230 },
      { id: 5, x: 300, y: 100 },
    ],
    obstacles: [
      { id: "canyon-1", x: 200, y: 1000, width: 70, height: 18 },
      { id: "canyon-3", x: 200, y: 500, width: 70, height: 18 },
      { id: "canyon-5", x: 430, y: 760, width: 70, height: 18 },
      { id: "canyon-8", x: 300, y: 150, width: 18, height: 64 },
      { id: "canyon-9", x: 430, y: 300, width: 18, height: 64 },
    ],
  },
  // Practice map for the guided first match only (never listed in map selection):
  // three holes close to the start, so the whole loop (shoot → holes → lion) is quick.
  {
    name: "연습장",
    backgroundColor: 0x596d59,
    obstacleColor: 0x66784f,
    obstacleHighlight: 0xc0c792,
    obstacleMaterial: "moss",
    holes: [
      { id: 0, x: 300, y: 950 },
      { id: 1, x: 470, y: 770 },
      { id: 2, x: 300, y: 590 },
    ],
    obstacles: [],
    // Only the lower part of the board is used: a wall closes off everything above.
    fieldTop: 470,
  },
];
const scaleX = GAME_WIDTH / 618;
const scaleY = GAME_HEIGHT / 1339;

export const GAME_MAPS: GameMap[] = BASE_GAME_MAPS.map((map) => ({
  ...map,
  holes: map.holes.map((hole) => ({ ...hole, x: hole.x * scaleX, y: hole.y * scaleY })),
  fieldTop: (map.fieldTop ?? 0) * scaleY,
  obstacles: map.obstacles.map((obstacle) => ({
    ...obstacle,
    x: obstacle.x * scaleX,
    y: obstacle.y * scaleY,
    width: obstacle.width * scaleX,
    height: obstacle.height * scaleY,
  })),
}));

/** Index of the tutorial-only practice map in GAME_MAPS. */
export const TUTORIAL_MAP_INDEX = 3;
/** Maps players can pick in the lobby and online rooms (the practice map is excluded). */
export const SELECTABLE_MAPS = GAME_MAPS.slice(0, TUTORIAL_MAP_INDEX);
