import { GAME_HEIGHT, GAME_SCALE, GAME_WIDTH } from "../constants";
import { Marble, SCORE_RULES, lionCanReach } from "./Marble";
import { type GameMap, type MapObstacle } from "./maps";

export type AiDifficulty = "easy" | "normal" | "hard";

export type AiShot = {
  directionX: number;
  directionY: number;
  spreadRadians: number;
  randomUnit: number;
};

const MARBLE_RADIUS = (25 / 2) * GAME_SCALE;
const HOLE_RADIUS = (35 / 2) * GAME_SCALE;
/** Same hit forgiveness as System.CONTACT_TOLERANCE, so AI predictions match real results. */
const CONTACT_TOLERANCE = MARBLE_RADIUS * 0.08;

export function chooseAiShot(
  marbles: readonly Marble[],
  turn: number,
  map: GameMap,
  obstaclesEnabled: boolean,
  difficulty: AiDifficulty,
): AiShot {
  const settings = {
    easy: {
      directions: 8, powers: [85, 170, 255], spread: 28 * Math.PI / 180,
      randomTop: 0.65, powerVariation: 0.4,
    },
    normal: {
      directions: 16, powers: [85, 155, 245], spread: 17 * Math.PI / 180,
      randomTop: 0.3, powerVariation: 0.2,
    },
    hard: {
      directions: 24, powers: [75, 135, 205, 290], spread: 8 * Math.PI / 180,
      randomTop: 0.08, powerVariation: 0.1,
    },
  }[difficulty];
  const options: Array<AiShot & { value: number; hasBounce: boolean; hasWallBounce: boolean }> = [];
  const obstacles = obstaclesEnabled ? map.obstacles : [];
  const marble = marbles[turn];
  const target = marble && !marble.lion ? map.holes[marble.hole] : undefined;
  const pursuitTarget = marble?.lion
    ? marbles
      .filter((candidate) => candidate.alive && lionCanReach(candidate, map.holes.length) && !candidate.lion && candidate.id !== marble.id)
      .sort((a, b) => Math.hypot(a.x - marble.x, a.y - marble.y) - Math.hypot(b.x - marble.x, b.y - marble.y))[0]
    : undefined;
  const directPathClear = Boolean(target && !obstacles.some((obstacle) =>
    segmentIntersectsObstacle(marble.x, marble.y, target.x, target.y, obstacle),
  ));
  const makeShot = (angle: number, basePower: number): AiShot => {
    const variedPower = basePower * (1 + (Math.random() * 2 - 1) * settings.powerVariation);
    const power = Math.max(50 * GAME_SCALE, Math.min(300 * GAME_SCALE, variedPower));
    return {
      directionX: Math.cos(angle) * power,
      directionY: Math.sin(angle) * power,
      spreadRadians: settings.spread,
      randomUnit: Math.random(),
    };
  };
  const directPowers: number[] = [];

  if (target && directPathClear) {
    const distance = Math.hypot(target.x - marble.x, target.y - marble.y);
    const expectedPull = Math.max(55 * GAME_SCALE, Math.min(300 * GAME_SCALE, distance / (3.2 * GAME_SCALE)));
    directPowers.push(expectedPull * 0.88, expectedPull, expectedPull * 1.12);
    const directAngle = Math.atan2(target.y - marble.y, target.x - marble.x);
    directPowers.forEach((power) => {
      const shot = makeShot(directAngle, power);
      options.push({ ...shot, ...simulateShotValue(marbles, turn, map, obstacles, shot, directPathClear, pursuitTarget?.id) });
    });
  }

  if (target && !directPathClear) {
    const radius = MARBLE_RADIUS;
    const mirroredTargets = [
      { x: radius * 2 - target.x, y: target.y },
      { x: 2 * (GAME_WIDTH - radius) - target.x, y: target.y },
      { x: target.x, y: 2 * ((map.fieldTop ?? 0) + radius) - target.y },
      { x: target.x, y: 2 * (GAME_HEIGHT - radius) - target.y },
    ];
    mirroredTargets.forEach((mirror) => {
      const dx = mirror.x - marble.x;
      const dy = mirror.y - marble.y;
      const angle = Math.atan2(dy, dx);
      const expectedPull = Math.max(55 * GAME_SCALE, Math.min(300 * GAME_SCALE, Math.hypot(dx, dy) / (3.2 * GAME_SCALE)));
      [expectedPull * 0.84, expectedPull, expectedPull * 1.16].forEach((power) => {
        const shot = makeShot(angle, power);
        options.push({ ...shot, ...simulateShotValue(marbles, turn, map, obstacles, shot, false, pursuitTarget?.id) });
      });
    });
  }

  if (marble?.lion && pursuitTarget) {
    const dx = pursuitTarget.x - marble.x;
    const dy = pursuitTarget.y - marble.y;
    const distance = Math.hypot(dx, dy);
    const targetAngle = Math.atan2(dy, dx);
    const expectedPull = Math.max(55 * GAME_SCALE, Math.min(300 * GAME_SCALE, distance / (3.2 * GAME_SCALE)));
    const angleOffsets = [-50, -35, -25, -16, -10, -6, 0, 6, 10, 16, 25, 35, 50];
    const powerScales = [0.68, 0.84, 1, 1.16, 1.34];
    angleOffsets.forEach((offset) => {
      powerScales.forEach((scale) => {
        const shot = makeShot(targetAngle + offset * Math.PI / 180, expectedPull * scale);
        options.push({ ...shot, ...simulateShotValue(marbles, turn, map, obstacles, shot, false, pursuitTarget.id) });
      });
    });
  }

  for (let index = 0; index < settings.directions; index += 1) {
    const angle = (Math.PI * 2 * index) / settings.directions;
    for (const pullDistance of settings.powers.map((power) => power * GAME_SCALE)) {
      const shot = makeShot(angle, pullDistance);
      options.push({ ...shot, ...simulateShotValue(marbles, turn, map, obstacles, shot, directPathClear, pursuitTarget?.id) });
    }
  }

  options.sort((a, b) => b.value - a.value);
  const directOptions = directPathClear
    ? options.filter((option) => !option.hasBounce)
    : options;
  const candidates = directOptions.length > 0 ? directOptions : options;
  const pickCount = Math.max(1, Math.ceil(candidates.length * settings.randomTop));
  const choice = candidates[Math.floor(Math.random() * pickCount)];
  return {
    directionX: choice.directionX,
    directionY: choice.directionY,
    spreadRadians: choice.spreadRadians,
    randomUnit: choice.randomUnit,
  };
}

function simulateShotValue(
  originals: readonly Marble[],
  turn: number,
  map: GameMap,
  obstacles: GameMap["obstacles"],
  shot: AiShot,
  directPathClear: boolean,
  pursuitTargetId?: number,
) {
  const marbles = originals.map((marble) => new Marble(
    marble.id, marble.x, marble.y, marble.lion, marble.hole, marble.alive, marble.inHole, marble.score,
  ));
  const moving = marbles[turn];
  const scoreBefore = moving.score;
  const holeBefore = moving.hole;
  const aliveBefore = marbles.map((marble) => marble.alive);
  let hasBounce = false;
  let hasWallBounce = false;
  let reachedTargetHole = false;
  moving.inHole = false;
  moving.launchFromPull(shot.directionX, shot.directionY, shot.spreadRadians, shot.randomUnit);

  for (let step = 0; step < 1800; step += 1) {
    const stillMoving = moving.step(obstacles, (bounceType) => {
      hasBounce = true;
      if (bounceType === "wall") hasWallBounce = true;
    }, false, undefined, map.fieldTop ?? 0);
    if (!moving.lion) {
      const target = map.holes[moving.hole];
      if (target && overlaps(target.x, target.y, moving.x, moving.y, HOLE_RADIUS, MARBLE_RADIUS + CONTACT_TOLERANCE)) {
        moveToNextHole(moving, map);
        reachedTargetHole = true;
        break;
      }
    }

    let collided = false;
    for (const other of marbles) {
      if (other.id === moving.id || !other.alive) continue;
      if (other.inHole && (!moving.lion || !lionCanReach(other, map.holes.length))) continue;
      if (!overlaps(other.x, other.y, moving.x, moving.y, MARBLE_RADIUS, MARBLE_RADIUS + CONTACT_TOLERANCE)) continue;
      if (moving.lion) {
        // Matches System: the lion keeps rolling after a capture.
        other.alive = false;
        moving.score += SCORE_RULES.lionCapture;
        continue;
      } else if (other.lion) {
        moving.alive = false;
        other.score += SCORE_RULES.lionCapture;
      } else {
        // Matches System: a bump moves the marble on to its target hole and scores it.
        if (map.holes[moving.hole]) moving.score += SCORE_RULES.holeEntry;
        moveToNextHole(moving, map);
      }
      collided = true;
      break;
    }
    if (collided || !stillMoving) break;
  }

  let value = (moving.score - scoreBefore) * 5 + (moving.hole - holeBefore) * 180;
  if (!moving.alive) value -= 1200;
  marbles.forEach((marble, index) => {
    if (index !== turn && aliveBefore[index] && !marble.alive) value += 500;
  });
  if (moving.alive && !moving.lion) {
    const target = map.holes[holeBefore];
    if (target && moving.hole === holeBefore) {
      const original = originals[turn];
      const startDistance = Math.hypot(target.x - original.x, target.y - original.y);
      const endDistance = Math.hypot(target.x - moving.x, target.y - moving.y);
      value += (startDistance - endDistance) * 0.55;
    }
  }
  if (pursuitTargetId !== undefined) {
    const pursuitTarget = marbles.find((candidate) => candidate.id === pursuitTargetId);
    const originalTarget = originals.find((candidate) => candidate.id === pursuitTargetId);
    if (pursuitTarget && originalTarget) {
      if (!pursuitTarget.alive) {
        value += 450;
      } else {
        const startDistance = Math.hypot(originalTarget.x - originals[turn].x, originalTarget.y - originals[turn].y);
        const endDistance = Math.hypot(pursuitTarget.x - moving.x, pursuitTarget.y - moving.y);
        value += (startDistance - endDistance) * 1.6;
        if (endDistance < startDistance * 0.75) value += 80;
      }
    }
  }
  if (reachedTargetHole && directPathClear && !hasWallBounce) value += 1800;
  if (reachedTargetHole && !directPathClear && hasWallBounce) value += 1300;
  if (reachedTargetHole && directPathClear && hasWallBounce) value -= 700;
  return { value, hasBounce, hasWallBounce };
}

function moveToNextHole(marble: Marble, map: GameMap) {
  const hole = map.holes[marble.hole];
  if (!hole) return;
  marble.inHole = true;
  marble.x = hole.x;
  marble.y = hole.y;
  marble.hole += 1;
  if (marble.hole === map.holes.length) marble.lion = true;
}

function overlaps(x1: number, y1: number, x2: number, y2: number, radius1: number, radius2: number) {
  return Math.hypot(x1 - x2, y1 - y2) <= radius1 + radius2;
}

function segmentIntersectsObstacle(x1: number, y1: number, x2: number, y2: number, obstacle: MapObstacle) {
  const minX = obstacle.x - obstacle.width / 2 - MARBLE_RADIUS;
  const maxX = obstacle.x + obstacle.width / 2 + MARBLE_RADIUS;
  const minY = obstacle.y - obstacle.height / 2 - MARBLE_RADIUS;
  const maxY = obstacle.y + obstacle.height / 2 + MARBLE_RADIUS;
  let near = 0;
  let far = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;

  for (const [origin, delta, min, max] of [
    [x1, dx, minX, maxX],
    [y1, dy, minY, maxY],
  ]) {
    if (Math.abs(delta) < 0.0001) {
      if (origin < min || origin > max) return false;
      continue;
    }
    const first = (min - origin) / delta;
    const second = (max - origin) / delta;
    near = Math.max(near, Math.min(first, second));
    far = Math.min(far, Math.max(first, second));
    if (near > far) return false;
  }
  return far > 0 && near < 1;
}
