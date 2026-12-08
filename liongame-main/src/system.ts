import { Marble, SCORE_RULES, lionCanReach } from "./game/Marble";
import { chooseAiShot, type AiDifficulty, type AiShot } from "./game/ai";
import { GAME_HEIGHT, GAME_SCALE, GAME_WIDTH } from "./constants";
import type { SoundEffect } from "./game/audio";
import { GAME_MAPS, type GameMap, type Hole } from "./game/maps";
import { GAME_ITEM_SPAWNS, type GameItemPickup, type GameItemType } from "./game/items";
import { createItemLayout, createObstacleLayout, startPositions } from "./game/obstacleLayout";

export type RenderArgs = {
  turn: number;
  marbles: Marble[];
  holes: Hole[];
  map: GameMap;
  mapIndex: number;
  obstaclesEnabled: boolean;
  state: State;
  itemPickups: GameItemPickup[];
  playerItems: GameItemType[][];
  stabilityLensOwners: boolean[];
  installedObstacles: GameMap["obstacles"];
};

export type SavedMarble = Pick<
  Marble,
  "id" | "x" | "y" | "lion" | "hole" | "alive" | "inHole" | "score"
>;

type SavedProgress = {
  version: 1 | 2 | 3 | 4;
  mapIndex: number;
  turn: number;
  hasStarted: boolean;
  marbles: SavedMarble[];
  itemPickups?: GameItemPickup[];
  playerItems?: GameItemType[][];
  stabilityLensOwners?: boolean[];
  installedObstacles?: GameMap["obstacles"];
  obstacleSeed?: number;
  mapObstacles?: GameMap["obstacles"];
  turnOrder?: number[];
};

export type GameSnapshot = {
  turn: number;
  mapIndex: number;
  hasStarted: boolean;
  obstaclesEnabled: boolean;
  state: State;
  marbles: SavedMarble[];
  itemPickups?: GameItemPickup[];
  playerItems?: GameItemType[][];
  stabilityLensOwners?: boolean[];
  installedObstacles?: GameMap["obstacles"];
  obstacleSeed?: number;
  mapObstacles?: GameMap["obstacles"];
  turnOrder?: number[];
  /** Shots launched so far. Online peers use it to drop out-of-date states. */
  shotCount?: number;
};

export type SystemOptions = {
  initialMapIndex?: number;
  resumeSavedGame?: boolean;
  initialScores?: number[];
  obstaclesEnabled?: boolean;
  persistProgress?: boolean;
  onSoundEffect?: (effect: SoundEffect) => void;
  obstacleSeed?: number;
  /** Player indices in the order they take turns; the first one starts. */
  turnOrder?: number[];
  onObstacleRotation?: (obstacles: readonly GameMap["obstacles"][number][]) => void;
  /** Called when the lion swallows a marble, with the victim's board position. */
  /** `final` is true when this catch decides the game (one marble left). */
  onCapture?: (capture: { x: number; y: number; victimId: number; lionId: number; final: boolean }) => void;
  /** Visual-only hit events (positions in board coordinates). */
  onImpact?: (impact: GameImpact) => void;
};

export type GameImpact = {
  kind: "hole" | "marbleHit" | "bounce" | "item";
  x: number;
  y: number;
  marbleId: number;
  points?: number;
};

type RenderFunction = (args: RenderArgs) => void;
type State = "wait_move" | "moving" | "game_over";

const MARBLE_RADIUS = (25 / 2) * GAME_SCALE;
const HOLE_RADIUS = (35 / 2) * GAME_SCALE;
/** Small forgiveness added to hit checks only (marble↔marble, marble↔hole); physics and visuals are unchanged. */
export const CONTACT_TOLERANCE = MARBLE_RADIUS * 0.08;
const PHYSICS_STEP_MS = 1000 / 60;
const DRAG_PICKUP_RADIUS = 30 * GAME_SCALE;
const MIN_PULL_DISTANCE = 5 * GAME_SCALE;
const ITEM_PICKUP_RADIUS = 28 * GAME_SCALE;
const INSTALLED_OBSTACLE_WIDTH = 58 * GAME_SCALE;
const INSTALLED_OBSTACLE_HEIGHT = 14 * GAME_SCALE;
const SAVE_KEY = "liongame.progress.v1";

export class System {
  private turn: number = 0;
  private marbles: Marble[];
  private mapIndex = 0;
  private hasStarted = false;
  private state: State = "wait_move";
  private onSoundEffect?: (effect: SoundEffect) => void;
  private onObstacleRotation?: SystemOptions["onObstacleRotation"];
  private onCapture?: SystemOptions["onCapture"];
  private onImpact?: SystemOptions["onImpact"];
  private obstaclesEnabled: boolean;
  private persistProgress: boolean;
  private physicsTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private itemPickups: GameItemPickup[] = [];
  private playerItems: GameItemType[][] = [];
  private stabilityLensOwners: boolean[] = [];
  private installedObstacles: GameMap["obstacles"] = [];
  private obstacleSeed: number;
  private mapObstacles: GameMap["obstacles"] = [];
  private turnOrder: number[] = [];
  private shotCount = 0;

  constructor(
    private marbleCount: number,
    private renderFunction: RenderFunction,
    options: SystemOptions = {},
  ) {
    this.onSoundEffect = options.onSoundEffect;
    this.onObstacleRotation = options.onObstacleRotation;
    this.onCapture = options.onCapture;
    this.onImpact = options.onImpact;
    this.obstaclesEnabled = options.obstaclesEnabled ?? true;
    this.persistProgress = options.persistProgress ?? true;
    this.obstacleSeed = options.obstacleSeed ?? randomSeed();
    this.turnOrder = validTurnOrder(options.turnOrder, marbleCount) ?? Array.from({ length: marbleCount }, (_, index) => index);
    this.turn = this.turnOrder[0];
    const initialMapIndex = options.initialMapIndex ?? 0;
    if (Number.isInteger(initialMapIndex) && initialMapIndex >= 0 && initialMapIndex < GAME_MAPS.length) {
      this.mapIndex = initialMapIndex;
    }
    this.mapObstacles = createObstacleLayout(GAME_MAPS[this.mapIndex], this.obstacleSeed);
    this.marbles = [];
    this.itemPickups = this.createItemPickups();
    this.playerItems = Array.from({ length: marbleCount }, () => []);
    this.stabilityLensOwners = Array.from({ length: marbleCount }, () => false);
    startPositions(GAME_MAPS[this.mapIndex], marbleCount).forEach((start, i) => {
      this.marbles.push(new Marble(i, start.x, start.y, false, 0, true, true));
    });
    options.initialScores?.forEach((score, i) => {
      if (i < this.marbles.length && Number.isInteger(score) && score >= 0) {
        this.marbles[i].score = score;
      }
    });
    if (options.resumeSavedGame) {
      this.restoreProgress();
    }
    if (this.hasStarted && this.aliveMarbleCount <= 1) {
      this.state = "game_over";
    }
  }

  getDraggableMarblePosition(x: number, y: number) {
    if (this.state !== "wait_move") {
      return null;
    }

    const marble = this.marbles[this.turn];
    if (!marble.alive || Math.hypot(x - marble.x, y - marble.y) > DRAG_PICKUP_RADIUS) {
      return null;
    }
    return { x: marble.x, y: marble.y };
  }

  chooseAiShot(difficulty: AiDifficulty, ignoreObstacles = false): AiShot | null {
    if (this.state !== "wait_move" || !this.marbles[this.turn]?.alive) return null;
    const useObstacles = this.obstaclesEnabled && !ignoreObstacles;
    const aiMap = useObstacles
      ? { ...this.currentMap, obstacles: [...this.currentMap.obstacles, ...this.installedObstacles] }
      : this.currentMap;
    return chooseAiShot(this.marbles, this.turn, aiMap, useObstacles, difficulty);
  }

  /** Where the magnet pulls: the next hole, or for the lion the nearest prey. */
  magnetTargetFor(marble: Marble): { x: number; y: number } | undefined {
    if (!marble.lion) return this.currentMap.holes[marble.hole];
    return this.marbles
      .filter((candidate) => candidate.alive && !candidate.lion && lionCanReach(candidate, this.currentMap.holes.length) && candidate.id !== marble.id)
      .sort((a, b) => Math.hypot(a.x - marble.x, a.y - marble.y) - Math.hypot(b.x - marble.x, b.y - marble.y))[0];
  }

  /** Magnet target for the current shooter, for the renderer's field ring. */
  getMagnetTarget() {
    const marble = this.marbles[this.turn];
    return marble ? this.magnetTargetFor(marble) ?? null : null;
  }

  /** The AI simply uses a magnet when it holds one and isn't already using the phase shot. */
  shouldAiUseMagnet() {
    return Boolean(this.playerItems[this.turn]?.includes("magnet"));
  }

  shouldAiUsePhaseShot() {
    if (!this.playerItems[this.turn]?.includes("phase-shot")) return false;
    const marble = this.marbles[this.turn];
    if (!marble) return false;
    const target = marble.lion
      ? this.marbles
        .filter((candidate) => candidate.alive && !candidate.lion && lionCanReach(candidate, this.currentMap.holes.length) && candidate.id !== marble.id)
        .sort((a, b) => Math.hypot(a.x - marble.x, a.y - marble.y) - Math.hypot(b.x - marble.x, b.y - marble.y))[0]
      : this.currentMap.holes[marble.hole];
    if (!target) return false;
    const obstacles = this.obstaclesEnabled ? [...this.currentMap.obstacles, ...this.installedObstacles] : [];
    return obstacles.some((obstacle) => segmentIntersectsObstacle(marble.x, marble.y, target.x, target.y, obstacle));
  }

  selectMap(mapIndex: number) {
    if (this.hasStarted || this.state !== "wait_move") {
      return false;
    }
    if (mapIndex < 0 || mapIndex >= GAME_MAPS.length) {
      return false;
    }
    this.mapIndex = mapIndex;
    this.obstacleSeed = randomSeed();
    this.mapObstacles = createObstacleLayout(GAME_MAPS[this.mapIndex], this.obstacleSeed);
    this.itemPickups = this.createItemPickups();
    this.installedObstacles = [];
    this.saveProgress();
    this.render();
    return true;
  }

  launchMarble(
    directionX: number,
    directionY: number,
    spreadRadians = 0,
    randomUnit = Math.random(),
    usedItem?: GameItemType,
  ) {
    if (this.state !== "wait_move") {
      return false;
    }
    if (Math.hypot(directionX, directionY) < MIN_PULL_DISTANCE) {
      return false;
    }

    const marble = this.marbles[this.turn];
    const activeItem = usedItem === "phase-shot" || usedItem === "magnet";
    if (!marble.alive || (usedItem && (!activeItem || !this.playerItems[this.turn]?.includes(usedItem)))) return false;
    const adjustedSpread = this.stabilityLensOwners[this.turn] ? spreadRadians * 0.5 : spreadRadians;
    if (!marble.launchFromPull(directionX, directionY, adjustedSpread, randomUnit)) return false;
    if (usedItem) {
      this.playerItems[this.turn] = this.playerItems[this.turn].filter((item) => item !== usedItem);
      this.onSoundEffect?.("item");
    }
    this.onSoundEffect?.("launch");

    this.state = "moving";
    this.hasStarted = true;
    this.shotCount += 1;
    marble.inHole = false;
    this.saveProgress();
    const f = () => {
      this.physicsTimer = null;
      if (this.stopped) {
        return;
      }
      const obstacles = this.obstaclesEnabled ? [...this.currentMap.obstacles, ...this.installedObstacles] : [];
      const isMoving = marble.step(obstacles, () => {
        this.onSoundEffect?.("bounce");
        this.onImpact?.({ kind: "bounce", x: marble.x, y: marble.y, marbleId: marble.id });
      }, usedItem === "phase-shot", usedItem === "magnet" ? this.magnetTargetFor(marble) : undefined, this.currentMap.fieldTop ?? 0);
      this.collectItems(marble);
      if (this.checkCollision(marble)) {
        this.finishTurn();
        this.saveProgress();
        this.render();
        return;
      }

      if (isMoving) {
        this.render();
        this.physicsTimer = setTimeout(f, PHYSICS_STEP_MS);
        return;
      }
      this.finishTurn();
      this.saveProgress();
      this.render();
    };
    f();
    return true;
  }

  getCurrentItems() {
    return [...(this.playerItems[this.turn] ?? [])];
  }

  advanceRotatingObstacles(deltaMs: number) {
    if (this.stopped || deltaMs <= 0) return false;
    const frameScale = Math.min(deltaMs, 50) / PHYSICS_STEP_MS;
    let changed = false;
    this.mapObstacles.forEach((obstacle) => {
      if (obstacle.kind !== "rotating") return;
      obstacle.rotation = (obstacle.rotation ?? 0) + (obstacle.rotationSpeed ?? 0) * frameScale;
      changed = true;
    });
    if (changed) this.onObstacleRotation?.(this.mapObstacles);
    return changed;
  }

  setObstacleRotations(rotations: Array<{ id: string; rotation: number }> = []) {
    if (!rotations.length) return;
    const rotationById = new Map(rotations.map(({ id, rotation }) => [id, rotation]));
    this.mapObstacles.forEach((obstacle) => {
      const rotation = rotationById.get(obstacle.id);
      if (obstacle.kind === "rotating" && Number.isFinite(rotation)) obstacle.rotation = rotation;
    });
    this.onObstacleRotation?.(this.mapObstacles);
  }

  hasCurrentStabilityLens() {
    return this.stabilityLensOwners[this.turn] ?? false;
  }

  getItemsOf(playerIndex: number) {
    return [...(this.playerItems[playerIndex] ?? [])];
  }

  hasStabilityLensOf(playerIndex: number) {
    return this.stabilityLensOwners[playerIndex] ?? false;
  }

  canPlaceObstacle(x: number, y: number) {
    if (this.state !== "wait_move" || !this.obstaclesEnabled || !this.playerItems[this.turn]?.includes("obstacle-kit")) {
      return false;
    }
    const minEdge = 46 * GAME_SCALE;
    if (x < minEdge || x > GAME_WIDTH - minEdge || y < (this.currentMap.fieldTop ?? 0) + minEdge || y > GAME_HEIGHT - minEdge) return false;
    const placed = { x, y, width: INSTALLED_OBSTACLE_WIDTH, height: INSTALLED_OBSTACLE_HEIGHT };
    const obstacles = [...this.currentMap.obstacles, ...this.installedObstacles];
    if (obstacles.some((obstacle) => rectanglesOverlap(placed, obstacle, 12 * GAME_SCALE))) return false;
    if (this.currentMap.holes.some((hole) => Math.hypot(hole.x - x, hole.y - y) < 64 * GAME_SCALE)) return false;
    if (this.marbles.some((marble) => marble.alive && !marble.inHole && Math.hypot(marble.x - x, marble.y - y) < 62 * GAME_SCALE)) return false;
    return true;
  }

  placeObstacle(x: number, y: number) {
    if (!this.canPlaceObstacle(x, y)) return false;
    this.installedObstacles.push({
      id: `player-obstacle-${this.installedObstacles.length + 1}`,
      x,
      y,
      width: INSTALLED_OBSTACLE_WIDTH,
      height: INSTALLED_OBSTACLE_HEIGHT,
    });
    this.playerItems[this.turn] = this.playerItems[this.turn].filter((item) => item !== "obstacle-kit");
    this.onSoundEffect?.("item");
    this.saveProgress();
    this.render();
    return true;
  }

  stop() {
    this.stopped = true;
    if (this.physicsTimer !== null) {
      clearTimeout(this.physicsTimer);
      this.physicsTimer = null;
    }
    this.state = "wait_move";
    this.saveProgress();
  }

  endGame() {
    if (this.state === "game_over") {
      return;
    }
    if (this.physicsTimer !== null) {
      clearTimeout(this.physicsTimer);
      this.physicsTimer = null;
    }
    this.state = "game_over";
    this.onSoundEffect?.("gameOver");
    this.saveProgress();
    this.render();
  }

  forfeitPlayer(playerIndex: number) {
    if (this.state !== "wait_move" || !Number.isInteger(playerIndex) || playerIndex < 0 || playerIndex >= this.marbleCount) {
      return false;
    }
    const marble = this.marbles[playerIndex];
    if (!marble.alive) return true;
    marble.alive = false;
    marble.inHole = false;
    this.playerItems[playerIndex] = [];
    this.stabilityLensOwners[playerIndex] = false;
    if (this.aliveMarbleCount <= 1) {
      this.state = "game_over";
      this.onSoundEffect?.("gameOver");
    } else if (this.turn === playerIndex) {
      this.nextTurn();
    }
    this.saveProgress();
    this.render();
    return true;
  }

  /** Online turn time ran out: pass the turn on without a shot. */
  skipTurn(expectedTurn: number) {
    if (this.state !== "wait_move" || this.turn !== expectedTurn) return false;
    // Counts as a turn step so peers drop states from before the skip.
    this.shotCount += 1;
    this.finishTurn();
    this.saveProgress();
    this.render();
    return true;
  }

  private nextTurn() {
    let position = Math.max(0, this.turnOrder.indexOf(this.turn));
    for (let checked = 0; checked < this.marbleCount; checked += 1) {
      position = (position + 1) % this.marbleCount;
      this.turn = this.turnOrder[position];
      if (this.marbles[this.turn].alive) {
        this.onSoundEffect?.("turn");
        return;
      }
    }
  }

  private finishTurn() {
    if (this.aliveMarbleCount <= 1) {
      this.state = "game_over";
      this.onSoundEffect?.("gameOver");
      return;
    }
    this.state = "wait_move";
    this.nextTurn();
  }

  private get aliveMarbleCount() {
    return this.marbles.filter((marble) => marble.alive).length;
  }

  private checkCollision(marble: Marble): boolean {
    if (!marble.lion) {
      const targetHole = this.currentMap.holes[marble.hole];

      if (collision(targetHole.x, targetHole.y, marble.x, marble.y, HOLE_RADIUS, MARBLE_RADIUS + CONTACT_TOLERANCE)) {
        this.onSoundEffect?.("hole");
        this.onImpact?.({ kind: "hole", x: targetHole.x, y: targetHole.y, marbleId: marble.id, points: SCORE_RULES.holeEntry });
        this.nextHole(marble, true);
        return true;
      }
    }

    for (const otherMarble of this.marbles) {
      if (otherMarble.id === marble.id || !otherMarble.alive) {
        continue;
      }
      // Marbles resting in a hole are safe from everyone but the lion, and from it too in the last hole.
      if (otherMarble.inHole && (!marble.lion || !lionCanReach(otherMarble, this.currentMap.holes.length))) {
        continue;
      }
      if (
        collision(otherMarble.x, otherMarble.y, marble.x, marble.y, MARBLE_RADIUS, MARBLE_RADIUS + CONTACT_TOLERANCE)
      ) {
        if (marble.lion) {
          // The lion keeps rolling through its prey; the turn only ends early if the game is decided.
          this.captureMarble(marble, otherMarble);
          if (this.aliveMarbleCount <= 1) return true;
          continue;
        }

        if (otherMarble.lion) {
          this.captureMarble(otherMarble, marble);
          return true;
        }

        this.onSoundEffect?.("marbleHit");
        this.onImpact?.({
          kind: "marbleHit", x: (marble.x + otherMarble.x) / 2, y: (marble.y + otherMarble.y) / 2, marbleId: marble.id,
        });
        // Bumping another marble also counts as reaching the target hole, points included.
        const reachedHole = this.currentMap.holes[marble.hole];
        if (reachedHole) {
          this.onImpact?.({ kind: "hole", x: reachedHole.x, y: reachedHole.y, marbleId: marble.id, points: SCORE_RULES.holeEntry });
        }
        this.nextHole(marble, true);

        return true;
      }
    }
    return false;
  }

  private captureMarble(lion: Marble, victim: Marble) {
    victim.alive = false;
    lion.score += SCORE_RULES.lionCapture;
    this.onSoundEffect?.("capture");
    this.onCapture?.({ x: victim.x, y: victim.y, victimId: victim.id, lionId: lion.id, final: this.aliveMarbleCount <= 1 });
  }

  private collectItems(marble: Marble) {
    for (const pickup of this.itemPickups) {
      if (pickup.collected || Math.hypot(marble.x - pickup.x, marble.y - pickup.y) > ITEM_PICKUP_RADIUS) continue;
      if (pickup.type === "stability-lens") {
        if (this.stabilityLensOwners[marble.id]) continue;
        this.stabilityLensOwners[marble.id] = true;
      } else {
        const inventory = this.playerItems[marble.id];
        if (inventory.includes(pickup.type)) continue;
        inventory.push(pickup.type);
      }
      pickup.collected = true;
      this.onSoundEffect?.("item");
      this.onImpact?.({ kind: "item", x: pickup.x, y: pickup.y, marbleId: marble.id });
    }
  }

  private restoreProgress() {
    const saved = readSavedProgress(this.marbleCount);
    if (!saved) {
      return;
    }

    this.mapIndex = saved.mapIndex;
    this.obstacleSeed = saved.obstacleSeed ?? 0;
    this.mapObstacles = saved.mapObstacles?.map((obstacle) => ({ ...obstacle }))
      ?? (saved.version <= 3 ? GAME_MAPS[this.mapIndex].obstacles.map((obstacle) => ({ ...obstacle }))
        : createObstacleLayout(GAME_MAPS[this.mapIndex], this.obstacleSeed));
    this.turn = saved.turn;
    this.turnOrder = validTurnOrder(saved.turnOrder, this.marbleCount) ?? this.turnOrder;
    this.hasStarted = saved.hasStarted;
    saved.marbles.forEach((savedMarble, i) => {
      Object.assign(this.marbles[i], savedMarble);
    });
    if (saved.itemPickups) this.itemPickups = saved.itemPickups.map((item) => ({ ...item }));
    if (saved.playerItems?.length === this.marbleCount) this.playerItems = saved.playerItems.map((items) => [...items]);
    if (saved.stabilityLensOwners?.length === this.marbleCount) this.stabilityLensOwners = [...saved.stabilityLensOwners];
    if (saved.installedObstacles) this.installedObstacles = saved.installedObstacles.map((obstacle) => ({ ...obstacle }));
  }

  private saveProgress() {
    if (!this.persistProgress) return;
    try {
      const saved: SavedProgress = {
        version: 4,
        obstacleSeed: this.obstacleSeed,
        mapObstacles: this.mapObstacles.map((obstacle) => ({ ...obstacle })),
        mapIndex: this.mapIndex,
        turn: this.turn,
        turnOrder: [...this.turnOrder],
        hasStarted: this.hasStarted,
        marbles: this.marbles.map(({ id, x, y, lion, hole, alive, inHole, score }) => ({
          id,
          x,
          y,
          lion,
          hole,
          alive,
          inHole,
          score,
        })),
        itemPickups: this.itemPickups.map((item) => ({ ...item })),
        playerItems: this.playerItems.map((items) => [...items]),
        stabilityLensOwners: [...this.stabilityLensOwners],
        installedObstacles: this.installedObstacles.map((obstacle) => ({ ...obstacle })),
      };
      window.localStorage.setItem(SAVE_KEY, JSON.stringify(saved));
    } catch {
      // Keep the current session playable when browser storage is unavailable.
    }
  }

  /** Admin shortcut: turn a player into the lion, parked on the topmost hole. */
  debugMakeLion(playerIndex: number) {
    const marble = this.marbles[playerIndex];
    if (this.state !== "wait_move" || !marble?.alive) return false;
    const topHole = this.currentMap.holes.reduce((top, hole) => (hole.y < top.y ? hole : top));
    marble.x = topHole.x;
    marble.y = topHole.y;
    marble.inHole = true;
    marble.hole = this.currentMap.holes.length;
    marble.lion = true;
    this.saveProgress();
    this.render();
    return true;
  }

  private nextHole(marble: Marble, awardHolePoints = false) {
    const targetHole = this.currentMap.holes[marble.hole];
    if (awardHolePoints) {
      marble.score += SCORE_RULES.holeEntry;
    }
    marble.inHole = true;
    marble.x = targetHole.x;
    marble.y = targetHole.y;
    marble.hole += 1;
    if (marble.hole === this.currentMap.holes.length) {
      marble.lion = true;
    }
  }

  /** Random but sensible item spots for this map, derived from the shared obstacle seed. */
  private createItemPickups(): GameItemPickup[] {
    const spawns = (GAME_ITEM_SPAWNS[this.mapIndex] ?? [])
      .filter((pickup) => this.obstaclesEnabled || pickup.type !== "obstacle-kit");
    const obstacles = this.obstaclesEnabled ? this.mapObstacles : [];
    return createItemLayout(GAME_MAPS[this.mapIndex], obstacles, this.obstacleSeed, spawns)
      .map((pickup) => ({ ...pickup, collected: false }));
  }

  private get currentMap() {
    return { ...GAME_MAPS[this.mapIndex], obstacles: this.mapObstacles };
  }

  render() {
    this.renderFunction({
      turn: this.turn,
      holes: this.currentMap.holes,
      marbles: this.marbles,
      map: this.currentMap,
      mapIndex: this.mapIndex,
      obstaclesEnabled: this.obstaclesEnabled,
      state: this.state,
      itemPickups: this.itemPickups.map((item) => ({ ...item })),
      playerItems: this.playerItems.map((items) => [...items]),
      stabilityLensOwners: [...this.stabilityLensOwners],
      installedObstacles: this.installedObstacles.map((obstacle) => ({ ...obstacle })),
    });
  }

  getOnlineSnapshot(): GameSnapshot {
    return {
      turn: this.turn,
      mapIndex: this.mapIndex,
      hasStarted: this.hasStarted,
      obstaclesEnabled: this.obstaclesEnabled,
      state: this.state,
      marbles: this.marbles.map(({ id, x, y, lion, hole, alive, inHole, score }) => ({
        id, x, y, lion, hole, alive, inHole, score,
      })),
      itemPickups: this.itemPickups.map((item) => ({ ...item })),
      playerItems: this.playerItems.map((items) => [...items]),
      stabilityLensOwners: [...this.stabilityLensOwners],
      installedObstacles: this.installedObstacles.map((obstacle) => ({ ...obstacle })),
      obstacleSeed: this.obstacleSeed,
      mapObstacles: this.mapObstacles.map((obstacle) => ({ ...obstacle })),
      turnOrder: [...this.turnOrder],
      shotCount: this.shotCount,
    };
  }

  applyOnlineSnapshot(snapshot: GameSnapshot) {
    if (
      snapshot.marbles.length !== this.marbleCount ||
      snapshot.mapIndex < 0 || snapshot.mapIndex >= GAME_MAPS.length ||
      snapshot.turn < 0 || snapshot.turn >= this.marbleCount
    ) {
      return false;
    }
    if (this.physicsTimer !== null) {
      clearTimeout(this.physicsTimer);
      this.physicsTimer = null;
    }
    this.turn = snapshot.turn;
    this.turnOrder = validTurnOrder(snapshot.turnOrder, this.marbleCount) ?? this.turnOrder;
    if (Number.isInteger(snapshot.shotCount)) this.shotCount = snapshot.shotCount!;
    this.mapIndex = snapshot.mapIndex;
    if (snapshot.mapObstacles) this.mapObstacles = snapshot.mapObstacles.map((obstacle) => ({ ...obstacle }));
    if (snapshot.obstacleSeed !== undefined) this.obstacleSeed = snapshot.obstacleSeed;
    this.hasStarted = snapshot.hasStarted;
    this.obstaclesEnabled = snapshot.obstaclesEnabled;
    this.state = snapshot.state;
    snapshot.marbles.forEach((marble, index) => Object.assign(this.marbles[index], marble));
    if (snapshot.itemPickups) this.itemPickups = snapshot.itemPickups.map((item) => ({ ...item }));
    if (snapshot.playerItems?.length === this.marbleCount) this.playerItems = snapshot.playerItems.map((items) => [...items]);
    if (snapshot.stabilityLensOwners?.length === this.marbleCount) this.stabilityLensOwners = [...snapshot.stabilityLensOwners];
    if (snapshot.installedObstacles) this.installedObstacles = snapshot.installedObstacles.map((obstacle) => ({ ...obstacle }));
    this.render();
    return true;
  }

  getScores() {
    return this.marbles.map((marble) => marble.score);
  }
}

export function hasSavedProgress(marbleCount: number) {
  return readSavedProgress(marbleCount)?.hasStarted ?? false;
}

export function clearSavedProgress() {
  try {
    window.localStorage.removeItem(SAVE_KEY);
  } catch {
    // Keep the game usable when browser storage is unavailable.
  }
}

function randomSeed() {
  return (Math.random() * 0xffffffff) >>> 0;
}

function readSavedProgress(marbleCount: number) {
  try {
    const serialized = window.localStorage.getItem(SAVE_KEY);
    if (!serialized) {
      return null;
    }

    const saved: unknown = JSON.parse(serialized);
    if (!isSavedProgress(saved)) {
      return null;
    }
    if (
      saved.marbles.length !== marbleCount ||
      saved.mapIndex < 0 ||
      saved.mapIndex >= GAME_MAPS.length ||
      saved.turn < 0 ||
      saved.turn >= marbleCount
    ) {
      return null;
    }
    if (
      saved.marbles.some(
        (marble) => marble.hole < 0 || marble.hole > GAME_MAPS[saved.mapIndex].holes.length,
      )
    ) {
      return null;
    }
    if (saved.version === 1) {
      return {
        ...saved,
        version: 2,
        marbles: saved.marbles.map((marble) => ({
          ...marble,
          x: marble.x * GAME_SCALE,
          y: marble.y * GAME_SCALE,
        })),
      };
    }
    return saved;
  } catch {
    return null;
  }
}

function isSavedProgress(value: unknown): value is SavedProgress {
  if (!value || typeof value !== "object") {
    return false;
  }

  const saved = value as Partial<SavedProgress>;
  return (
    (saved.version === 1 || saved.version === 2 || saved.version === 3 || saved.version === 4) &&
    Number.isInteger(saved.mapIndex) &&
    Number.isInteger(saved.turn) &&
    typeof saved.hasStarted === "boolean" &&
    Array.isArray(saved.marbles) &&
    saved.marbles.every((marble, index) => {
      if (!marble || typeof marble !== "object") {
        return false;
      }
      const item = marble as Partial<SavedMarble>;
      return (
        item.id === index &&
        Number.isFinite(item.x) &&
        Number.isFinite(item.y) &&
        typeof item.lion === "boolean" &&
        Number.isInteger(item.hole) &&
        typeof item.alive === "boolean" &&
        typeof item.inHole === "boolean" &&
        Number.isInteger(item.score) &&
        (item.score ?? -1) >= 0
      );
    })
  );
}

function collision(x1: number, y1: number, x2: number, y2: number, d1: number, d2: number) {
  const distance = Math.sqrt(Math.pow(x1 - x2, 2) + Math.pow(y1 - y2, 2));
  return distance <= d1 + d2;
}

function rectanglesOverlap(
  first: { x: number; y: number; width: number; height: number; rotation?: number },
  second: { x: number; y: number; width: number; height: number; rotation?: number },
  padding = 0,
) {
  const firstAngle = first.rotation ?? 0;
  const secondAngle = second.rotation ?? 0;
  const firstWidth = Math.abs(Math.cos(firstAngle)) * first.width + Math.abs(Math.sin(firstAngle)) * first.height;
  const firstHeight = Math.abs(Math.sin(firstAngle)) * first.width + Math.abs(Math.cos(firstAngle)) * first.height;
  const secondWidth = Math.abs(Math.cos(secondAngle)) * second.width + Math.abs(Math.sin(secondAngle)) * second.height;
  const secondHeight = Math.abs(Math.sin(secondAngle)) * second.width + Math.abs(Math.cos(secondAngle)) * second.height;
  return Math.abs(first.x - second.x) < (firstWidth + secondWidth) / 2 + padding &&
    Math.abs(first.y - second.y) < (firstHeight + secondHeight) / 2 + padding;
}

function segmentIntersectsObstacle(x1: number, y1: number, x2: number, y2: number, obstacle: GameMap["obstacles"][number]) {
  const left = obstacle.x - obstacle.width / 2;
  const right = obstacle.x + obstacle.width / 2;
  const top = obstacle.y - obstacle.height / 2;
  const bottom = obstacle.y + obstacle.height / 2;
  let min = 0;
  let max = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  for (const [origin, delta, low, high] of [[x1, dx, left, right], [y1, dy, top, bottom]] as const) {
    if (Math.abs(delta) < 1e-4) {
      if (origin < low || origin > high) return false;
      continue;
    }
    const near = (low - origin) / delta;
    const far = (high - origin) / delta;
    min = Math.max(min, Math.min(near, far));
    max = Math.min(max, Math.max(near, far));
    if (min > max) return false;
  }
  return max > 0 && min < 1;
}


function validTurnOrder(order: unknown, count: number): number[] | null {
  if (!Array.isArray(order) || order.length !== count) return null;
  const seen = new Set(order);
  return seen.size === count && order.every((index) => Number.isInteger(index) && index >= 0 && index < count)
    ? [...order]
    : null;
}

/** Shuffled turn order. The same seed gives the same order on every device. */
export function createTurnOrder(count: number, seed: number) {
  let state = (seed ^ 0x9e3779b9) >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const order = Array.from({ length: count }, (_, index) => index);
  for (let index = count - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [order[index], order[swap]] = [order[swap], order[index]];
  }
  return order;
}
