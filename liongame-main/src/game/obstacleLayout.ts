import { GAME_HEIGHT, GAME_SCALE, GAME_WIDTH } from "../constants";
import type { GameMap, MapObstacle } from "./maps";

const SPAWN_Y = 1200 * GAME_SCALE;

/** Builds a compact, repeatable layout so every player in a match sees the same obstacles. */
export function createObstacleLayout(map: GameMap, seed: number): MapObstacle[] {
  const random = seededRandom(seed);
  const layout: MapObstacle[] = [];
  const kinds: Array<MapObstacle["kind"]> = [
    "fixed", "corner", "fixed", "rotating", "corner", "fixed", "rotating", "fixed", "rotating", "corner",
  ];
  const variants: Array<NonNullable<MapObstacle["variant"]>> = [
    "narrow", "square", "small", "large", "square", "narrow", "large", "small", "narrow", "square",
  ];
  const zones = shuffle(Array.from({ length: 16 }, (_, index) => ({ column: index % 4, row: Math.floor(index / 4) })), random);

  for (let index = 0; index < kinds.length; index += 1) {
    const kind = kinds[index] ?? "fixed";
    const variant = variants[index] ?? "narrow";
    const scale = variant === "small" ? 0.72 : variant === "square" ? 0.92 : variant === "large" ? 1.16 : 1;
    const width = (kind === "corner" ? 38 : variant === "narrow" ? 78 : 66) * GAME_SCALE * scale;
    const height = (kind === "corner" ? 38 : variant === "narrow" ? 15 : 19) * GAME_SCALE * scale;
    let best: { obstacle: MapObstacle; zoneIndex: number; score: number } | null = null;
    const zonesToCheck = Math.min(zones.length, 16);
    for (let zoneIndex = 0; zoneIndex < zonesToCheck; zoneIndex += 1) {
      const zone = zones[zoneIndex];
      let zoneBest: MapObstacle | null = null;
      let zoneBestScore = Number.NEGATIVE_INFINITY;
      for (let attempt = 0; attempt < 48; attempt += 1) {
        // One obstacle per cell prevents local clumps; maximin selection favors open space
        // far from all previously placed obstacles.
        const point = sampleZonePoint(zone, map, random);
        const x = point.x;
        const y = point.y;
        const rotation = kind === "corner"
          ? Math.floor(random() * 4) * Math.PI / 2
          : (random() - 0.5) * Math.PI;
        const candidate: MapObstacle = {
          id: `random-${index + 1}`,
          x, y, width, height, kind, variant, rotation,
          ...(kind === "rotating" ? { rotationSpeed: (random() < 0.5 ? -1 : 1) * (0.008 + random() * 0.004) } : {}),
        };
        if (!isSafe(candidate, layout, map)) continue;
        const nearestDistance = layout.length === 0
          ? random() * 30 * GAME_SCALE
          : Math.min(...layout.map((other) => Math.hypot(candidate.x - other.x, candidate.y - other.y)));
        const score = nearestDistance + (point.betweenHoles ? 95 * GAME_SCALE : 0);
        if (score > zoneBestScore) {
          zoneBest = candidate;
          zoneBestScore = score;
        }
      }
      if (zoneBest && (!best || zoneBestScore > best.score)) {
        best = { obstacle: zoneBest, zoneIndex, score: zoneBestScore };
      }
    }
    if (best) {
      layout.push(best.obstacle);
      zones.splice(best.zoneIndex, 1);
    }
  }
  return layout;
}

function sampleZonePoint(
  zone: { column: number; row: number },
  map: GameMap,
  random: () => number,
) {
  const left = 52 + zone.column * 128.5;
  const top = 100 + zone.row * 285;
  const withinZone = (x: number, y: number) => x >= left + 12 && x <= left + 116 && y >= top + 12 && y <= top + 275;

  if (random() < 0.72) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const gap = Math.floor(random() * (map.holes.length - 1));
      const from = map.holes[gap];
      const to = map.holes[gap + 1];
      const progress = 0.18 + random() * 0.64;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const length = Math.hypot(dx, dy) || 1;
      const offset = (random() - 0.5) * 210 * GAME_SCALE;
      const x = from.x / GAME_SCALE + dx / GAME_SCALE * progress - dy / length * offset / GAME_SCALE;
      const y = from.y / GAME_SCALE + dy / GAME_SCALE * progress + dx / length * offset / GAME_SCALE;
      if (withinZone(x, y)) return { x: x * GAME_SCALE, y: y * GAME_SCALE, betweenHoles: true };
    }
  }

  return {
    x: (left + 12 + random() * 104) * GAME_SCALE,
    y: (top + 12 + random() * 263) * GAME_SCALE,
    betweenHoles: false,
  };
}

function shuffle<T>(items: T[], random: () => number) {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [items[index], items[swapIndex]] = [items[swapIndex], items[index]];
  }
  return items;
}

function isSafe(candidate: MapObstacle, placed: MapObstacle[], map: GameMap) {
  const radius = Math.hypot(candidate.width, candidate.height) / 2;
  if (placed.some((other) => Math.hypot(candidate.x - other.x, candidate.y - other.y) < radius + Math.hypot(other.width, other.height) / 2 + 20 * GAME_SCALE)) return false;
  if (map.holes.some((hole) => Math.hypot(candidate.x - hole.x, candidate.y - hole.y) < radius + 52 * GAME_SCALE)) return false;

  // Keep every supported player count's opening shot to hole one clear.
  for (const playerCount of [2, 3, 4]) {
    for (let player = 0; player < playerCount; player += 1) {
      const startX = GAME_WIDTH / 2 + (player - (playerCount - 1) / 2) * 105 * GAME_SCALE;
      if (segmentHitsExpandedRect(startX, SPAWN_Y, map.holes[0].x, map.holes[0].y, candidate, 55 * GAME_SCALE)) return false;
    }
  }
  return candidate.x > radius + 18 * GAME_SCALE && candidate.x < GAME_WIDTH - radius - 18 * GAME_SCALE
    && candidate.y > radius + 18 * GAME_SCALE && candidate.y < GAME_HEIGHT - radius - 18 * GAME_SCALE;
}

function segmentHitsExpandedRect(x1: number, y1: number, x2: number, y2: number, obstacle: MapObstacle, margin: number) {
  const angle = obstacle.rotation ?? 0;
  const boundsWidth = Math.abs(Math.cos(angle)) * obstacle.width + Math.abs(Math.sin(angle)) * obstacle.height;
  const boundsHeight = Math.abs(Math.sin(angle)) * obstacle.width + Math.abs(Math.cos(angle)) * obstacle.height;
  const left = obstacle.x - boundsWidth / 2 - margin;
  const right = obstacle.x + boundsWidth / 2 + margin;
  const top = obstacle.y - boundsHeight / 2 - margin;
  const bottom = obstacle.y + boundsHeight / 2 + margin;
  let low = 0;
  let high = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  for (const [p, q] of [[-dx, x1 - left], [dx, right - x1], [-dy, y1 - top], [dy, bottom - y1]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) low = Math.max(low, t); else high = Math.min(high, t);
    if (low > high) return false;
  }
  return true;
}

function seededRandom(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ value >>> 15, value | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}
