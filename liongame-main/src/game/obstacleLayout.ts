import { GAME_HEIGHT, GAME_SCALE, GAME_WIDTH } from "../constants";
import type { GameMap, MapObstacle } from "./maps";
import type { GameItemType } from "./items";

/** Distance from every starting marble to the first hole. */
const START_DISTANCE = 255 * GAME_SCALE;
const START_SPACING = 105 * GAME_SCALE;
/** Free lane around the straight line from each start to the first hole. */
const START_LANE = 60 * GAME_SCALE;

/**
 * Starting spots for `count` marbles: side by side on an arc centred on the first hole,
 * so every player is exactly START_DISTANCE away from it.
 */
export function startPositions(map: GameMap, count: number) {
  const hole = map.holes[0];
  return Array.from({ length: count }, (_, index) => {
    const dx = (index - (count - 1) / 2) * START_SPACING;
    return { x: hole.x + dx, y: hole.y + Math.sqrt(START_DISTANCE ** 2 - dx ** 2) };
  });
}

/** True when the point is inside the opening lane of any player count (2–4 players). */
function inStartLane(x: number, y: number, extra: number, map: GameMap) {
  const hole = map.holes[0];
  for (const count of [2, 3, 4]) {
    for (const start of startPositions(map, count)) {
      if (distanceToSegment(x, y, start.x, start.y, hole.x, hole.y) < START_LANE + extra) return true;
    }
  }
  return false;
}

function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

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
    for (const start of startPositions(map, playerCount)) {
      if (segmentHitsExpandedRect(start.x, start.y, map.holes[0].x, map.holes[0].y, candidate, START_LANE)) return false;
      if (Math.hypot(candidate.x - start.x, candidate.y - start.y) < radius + 60 * GAME_SCALE) return false;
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

type ItemSpot = { id: string; type: GameItemType; x: number; y: number };

const ITEM_ROUTE_BANDS: Record<GameItemType, number[]> = {
  // Which hole-to-hole stretches each item may appear on (0 = hole 1 to hole 2).
  // Nothing goes between the start and hole 1: the opening shot stays clear.
  "stability-lens": [0, 1],
  "obstacle-kit": [1, 2, 3],
  "phase-shot": [2, 3, 4],
  magnet: [0, 1, 2, 3],
};

/**
 * Places item pickups at random but sensible spots: near the route between holes (so they are
 * worth detouring for), clear of holes, the start line, obstacles and each other. Seeded from the
 * obstacle seed, so every player in an online match gets the same layout.
 */
export function createItemLayout(
  map: GameMap,
  obstacles: readonly MapObstacle[],
  seed: number,
  fallback: readonly ItemSpot[],
): ItemSpot[] {
  const random = seededRandom((seed ^ 0x9e3779b9) >>> 0);
  const placed: ItemSpot[] = [];
  const allBands = Array.from({ length: map.holes.length - 1 }, (_, index) => index);
  for (const item of fallback) {
    const preferred = ITEM_ROUTE_BANDS[item.type].filter((band) => band < map.holes.length - 1);
    // Try the item's own stretch of the route first, then anywhere along the route.
    const spot = pickItemSpot(preferred, map, obstacles, placed, random)
      ?? pickItemSpot(allBands, map, obstacles, placed, random);
    placed.push(spot ? { ...item, x: spot.x, y: spot.y } : { ...item });
  }
  return placed;
}

function pickItemSpot(
  bands: number[],
  map: GameMap,
  obstacles: readonly MapObstacle[],
  placed: readonly ItemSpot[],
  random: () => number,
) {
  const S = GAME_SCALE;
  let best: { x: number; y: number; score: number } | null = null;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const band = bands[Math.floor(random() * bands.length)] ?? 0;
    const from = map.holes[band];
    const to = map.holes[band + 1];
    const progress = 0.25 + random() * 0.5;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy) || 1;
    // Off to one side of the straight line: a small detour, not a free pickup.
    const side = random() < 0.5 ? -1 : 1;
    const offset = side * (45 + random() * 85) * S;
    const x = from.x + dx * progress - (dy / length) * offset;
    const y = from.y + dy * progress + (dx / length) * offset;
    if (!isGoodItemSpot(x, y, map, obstacles, placed)) continue;
    const spread = placed.length === 0 ? 300 * S : Math.min(...placed.map((other) => Math.hypot(x - other.x, y - other.y)));
    const score = Math.min(spread, 420 * S) + random() * 40 * S;
    if (!best || score > best.score) best = { x, y, score };
  }
  return best;
}

function isGoodItemSpot(x: number, y: number, map: GameMap, obstacles: readonly MapObstacle[], placed: readonly ItemSpot[]) {
  const S = GAME_SCALE;
  const margin = 40 * S;
  if (x < margin || x > GAME_WIDTH - margin || y < (map.fieldTop ?? 0) + margin || y > GAME_HEIGHT - margin) return false;
  if (inStartLane(x, y, 30 * S, map)) return false; // not on the opening shot or the start line
  if (startPositions(map, 4).some((start) => Math.hypot(x - start.x, y - start.y) < 90 * S)) return false;
  if (map.holes.some((hole) => Math.hypot(x - hole.x, y - hole.y) < 80 * S)) return false;
  if (obstacles.some((obstacle) => Math.hypot(x - obstacle.x, y - obstacle.y) < Math.hypot(obstacle.width, obstacle.height) / 2 + 42 * S)) return false;
  if (placed.some((other) => Math.hypot(x - other.x, y - other.y) < 190 * S)) return false;
  return true;
}
