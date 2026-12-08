import { GAME_HEIGHT, GAME_WIDTH } from "../constants";

export type GameItemType = "stability-lens" | "obstacle-kit" | "phase-shot" | "magnet";

export type GameItemSpawn = {
  id: string;
  type: GameItemType;
  x: number;
  y: number;
};

export type GameItemPickup = GameItemSpawn & { collected: boolean };

export const GAME_ITEM_DETAILS: Record<GameItemType, { name: string; icon: string; color: number }> = {
  "stability-lens": { name: "안정화 렌즈", icon: "◉", color: 0x63b8d7 },
  "obstacle-kit": { name: "장애물 키트", icon: "▰", color: 0xd99a52 },
  "phase-shot": { name: "장애물 관통", icon: "➤", color: 0x9a82d8 },
  magnet: { name: "자석", icon: "U", color: 0xe5534b },
};

const baseSpawns: GameItemSpawn[][] = [
  [
    { id: "grass-lens", type: "stability-lens", x: 82, y: 640 },
    { id: "grass-obstacle-kit", type: "obstacle-kit", x: 530, y: 900 },
    { id: "grass-phase-shot", type: "phase-shot", x: 350, y: 200 },
    { id: "grass-magnet", type: "magnet", x: 470, y: 470 },
  ],
  [
    { id: "stone-lens", type: "stability-lens", x: 300, y: 1150 },
    { id: "stone-obstacle-kit", type: "obstacle-kit", x: 300, y: 420 },
    { id: "stone-phase-shot", type: "phase-shot", x: 300, y: 70 },
    { id: "stone-magnet", type: "magnet", x: 130, y: 760 },
  ],
  [
    { id: "canyon-lens", type: "stability-lens", x: 520, y: 1100 },
    { id: "canyon-obstacle-kit", type: "obstacle-kit", x: 70, y: 700 },
    { id: "canyon-phase-shot", type: "phase-shot", x: 330, y: 350 },
    { id: "canyon-magnet", type: "magnet", x: 450, y: 560 },
  ],
  [
    { id: "practice-lens", type: "stability-lens", x: 160, y: 830 },
    { id: "practice-obstacle-kit", type: "obstacle-kit", x: 520, y: 620 },
    { id: "practice-phase-shot", type: "phase-shot", x: 150, y: 640 },
    { id: "practice-magnet", type: "magnet", x: 500, y: 960 },
  ],
];

const scaleX = GAME_WIDTH / 618;
const scaleY = GAME_HEIGHT / 1339;

export const GAME_ITEM_SPAWNS = baseSpawns.map((spawns) => spawns.map((spawn) => ({
  ...spawn,
  x: spawn.x * scaleX,
  y: spawn.y * scaleY,
})));
