import { GAME_HEIGHT, GAME_SCALE, GAME_WIDTH } from "../constants";
import type { MapObstacle } from "./maps";

const RADIUS = (25 / 2) * GAME_SCALE;
const FRICTION = 0.975;
const STOP_SPEED = 0.15 * GAME_SCALE;
export const MAGNET_RADIUS = 90 * GAME_SCALE;
const MAGNET_STRENGTH = 0.07 * GAME_SCALE;
const MAX_SPEED = 24 * GAME_SCALE;
const SPEED_PER_PULL_DISTANCE = 0.08 * GAME_SCALE;

export const SCORE_RULES = {
  holeEntry: 100,
  lionCapture: 30,
} as const;

export class Marble {
  private velocityX = 0;
  private velocityY = 0;

  constructor(
    readonly id: number,
    public x: number,
    public y: number,
    public lion: boolean,
    public hole: number,
    public alive: boolean,
    public inHole: boolean,
    public score = 0,
  ) {}

  launchFromPull(directionX: number, directionY: number, spreadRadians = 0, randomUnit = Math.random()) {
    const pullDistance = Math.hypot(directionX, directionY);
    if (pullDistance === 0) {
      return false;
    }

    const speed = Math.min(pullDistance * SPEED_PER_PULL_DISTANCE, MAX_SPEED);
    const intendedAngle = Math.atan2(directionY, directionX);
    const randomAngle = intendedAngle + (randomUnit * 2 - 1) * spreadRadians;
    this.velocityX = Math.cos(randomAngle) * speed;
    this.velocityY = Math.sin(randomAngle) * speed;
    return true;
  }

  step(
    obstacles: readonly MapObstacle[] = [],
    onBounce?: (type: "wall" | "obstacle") => void,
    phaseThroughObstacles = false,
    magnetTarget?: { x: number; y: number },
    fieldTop = 0,
  ) {
    if (!this.alive || this.inHole) {
      return false;
    }
    if (magnetTarget) this.applyMagnet(magnetTarget);

    this.x += this.velocityX;
    this.y += this.velocityY;
    const hitWall = this.bounceAtWalls(fieldTop);
    const hitObstacle = phaseThroughObstacles ? false : this.bounceAtObstacles(obstacles);
    if (hitWall) onBounce?.("wall");
    if (hitObstacle) onBounce?.("obstacle");

    this.velocityX *= FRICTION;
    this.velocityY *= FRICTION;

    if (Math.hypot(this.velocityX, this.velocityY) < STOP_SPEED) {
      this.velocityX = 0;
      this.velocityY = 0;
      return false;
    }
    return true;
  }

  /** Magnet item: a gentle pull toward the target once the marble is close. Not a guaranteed hole-in. */
  private applyMagnet(target: { x: number; y: number }) {
    const dx = target.x - this.x;
    const dy = target.y - this.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 1 || distance > MAGNET_RADIUS) return;
    const pull = MAGNET_STRENGTH * (1 - distance / MAGNET_RADIUS);
    this.velocityX += (dx / distance) * pull;
    this.velocityY += (dy / distance) * pull;
  }

  private bounceAtWalls(fieldTop: number) {
    let bounced = false;
    const minX = RADIUS;
    const maxX = GAME_WIDTH - RADIUS;
    if (this.x < minX) {
      this.x = minX + (minX - this.x);
      this.velocityX = Math.abs(this.velocityX);
      bounced = true;
    } else if (this.x > maxX) {
      this.x = maxX - (this.x - maxX);
      this.velocityX = -Math.abs(this.velocityX);
      bounced = true;
    }

    const minY = fieldTop + RADIUS;
    const maxY = GAME_HEIGHT - RADIUS;
    if (this.y < minY) {
      this.y = minY + (minY - this.y);
      this.velocityY = Math.abs(this.velocityY);
      bounced = true;
    } else if (this.y > maxY) {
      this.y = maxY - (this.y - maxY);
      this.velocityY = -Math.abs(this.velocityY);
      bounced = true;
    }
    return bounced;
  }

  private bounceAtObstacles(obstacles: readonly MapObstacle[]) {
    let bounced = false;
    for (const obstacle of obstacles) {
      const angle = obstacle.rotation ?? 0;
      const localVertices = obstacle.kind === "corner"
        ? [[-obstacle.width / 2, -obstacle.height / 2], [-obstacle.width / 2, obstacle.height / 2], [obstacle.width / 2, obstacle.height / 2]]
        : [[-obstacle.width / 2, -obstacle.height / 2], [obstacle.width / 2, -obstacle.height / 2], [obstacle.width / 2, obstacle.height / 2], [-obstacle.width / 2, obstacle.height / 2]];
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const vertices = localVertices.map(([x, y]) => ({
        x: obstacle.x + x * cos - y * sin,
        y: obstacle.y + x * sin + y * cos,
      }));
      const resolution = circlePolygonOverlap(this.x, this.y, RADIUS, vertices);
      if (!resolution) continue;
      this.x += resolution.x * resolution.depth;
      this.y += resolution.y * resolution.depth;
      const normalSpeed = this.velocityX * resolution.x + this.velocityY * resolution.y;
      if (normalSpeed < 0) {
        this.velocityX -= 2 * normalSpeed * resolution.x;
        this.velocityY -= 2 * normalSpeed * resolution.y;
      }
      bounced = true;
    }
    return bounced;
  }
}

function circlePolygonOverlap(x: number, y: number, radius: number, vertices: Array<{ x: number; y: number }>) {
  const center = { x, y };
  const centroid = vertices.reduce((sum, point) => ({ x: sum.x + point.x / vertices.length, y: sum.y + point.y / vertices.length }), { x: 0, y: 0 });
  const axes: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < vertices.length; i += 1) {
    const first = vertices[i];
    const second = vertices[(i + 1) % vertices.length];
    const dx = second.x - first.x;
    const dy = second.y - first.y;
    const length = Math.hypot(dx, dy) || 1;
    axes.push({ x: -dy / length, y: dx / length });
  }
  const nearest = vertices.reduce((best, point) => Math.hypot(point.x - x, point.y - y) < Math.hypot(best.x - x, best.y - y) ? point : best, vertices[0]);
  const nearestDx = nearest.x - x;
  const nearestDy = nearest.y - y;
  const nearestLength = Math.hypot(nearestDx, nearestDy);
  if (nearestLength > 0) axes.push({ x: nearestDx / nearestLength, y: nearestDy / nearestLength });

  let minDepth = Number.POSITIVE_INFINITY;
  let minAxis = axes[0];
  for (const axis of axes) {
    const projections = vertices.map((point) => point.x * axis.x + point.y * axis.y);
    const min = Math.min(...projections);
    const max = Math.max(...projections);
    const circleCenter = center.x * axis.x + center.y * axis.y;
    const overlap = Math.min(max, circleCenter + radius) - Math.max(min, circleCenter - radius);
    if (overlap <= 0) return null;
    if (overlap < minDepth) {
      minDepth = overlap;
      minAxis = axis;
    }
  }
  if ((center.x - centroid.x) * minAxis.x + (center.y - centroid.y) * minAxis.y < 0) {
    minAxis = { x: -minAxis.x, y: -minAxis.y };
  }
  return { x: minAxis.x, y: minAxis.y, depth: minDepth };
}

/** Whether a lion can catch this marble: anywhere on the board, or in any hole except the last one. */
export function lionCanReach(marble: { inHole: boolean; hole: number }, holeCount: number) {
  return !marble.inHole || marble.hole < holeCount;
}
