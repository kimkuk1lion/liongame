import type { Scene } from "phaser";
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GAME_HEIGHT, GAME_SCALE, GAME_WIDTH } from "../../constants";
import type { GameImpact, RenderArgs } from "../../system";
import { GAME_ITEM_DETAILS, type GameItemType } from "../items";
import type { MapObstacle } from "../maps";
import { MAGNET_RADIUS } from "../Marble";
import { marbleTextureKey } from "../marbleArtwork";
import { LION_CROWN_KEY, LION_MANE_HOLE, LION_MANE_KEY, ensureLionTextures } from "../lionBadge";
import type { MarbleAppearance } from "../settings";
import { FONT_FAMILY, PALETTE, PLAYER_COLORS, PLAYER_COLOR_SHADES, hex, shiftColor } from "../theme";
import { drawIcon } from "../uiKit";
import type { AimPreview, BoardRenderer } from "./BoardRenderer";
import {
  BACKGROUNDS, ITEM_ICONS, MATERIALS, ensureMarbleTextures, playCaptureEffect, playImpactEffect,
} from "./PhaserBoardRenderer";

/*
 * 2.5D board drawn with three.js.
 *
 * The board lies on the XZ plane (board x → X, board y → Z, both centred) and a
 * tilted perspective camera looks at it from the player's side. three.js renders
 * into one offscreen WebGL canvas that Phaser shows as a plain image, so HUD,
 * input and effects stay in Phaser. Rules, physics and online sync are untouched:
 * this class only implements the BoardRenderer contract.
 */

const S = GAME_SCALE;
/** Space around the board inside the 3D image, for the rim and perspective. */
const MARGIN = 64;
const IMAGE_W = GAME_WIDTH + MARGIN * 2;
const IMAGE_H = GAME_HEIGHT + MARGIN * 2;
const TEXTURE_KEY = "board-3d-view";

const RIM = 26;
const RIM_HEIGHT = 30;
const MARBLE_R = 22 * S;
const MARBLE_SETTLE_MS = 300;
const OBSTACLE_HEIGHT = 24 * S;
const TILT_DEGREES = 24;
const FOV = 26;

type Shared = { renderer: THREE.WebGLRenderer; canvas: HTMLCanvasElement; environment: THREE.Texture };
let shared: Shared | null = null;

/** One WebGL context for the whole app; match screens come and go. */
function sharedRenderer(): Shared {
  if (shared) return shared;
  const canvas = document.createElement("canvas");
  const renderer = new THREE.WebGLRenderer({
    canvas, alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance",
  });
  renderer.setPixelRatio(1);
  renderer.setSize(IMAGE_W, IMAGE_H, false);
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Soft studio reflections so glossy marbles read as glass, not plastic.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  shared = { renderer, canvas, environment };
  return shared;
}

/** True when this device can create the 3D view. */
export function canUseThreeBoard() {
  try {
    sharedRenderer();
    return true;
  } catch {
    return false;
  }
}

/** Board coordinates → world. */
function wx(x: number) { return x - GAME_WIDTH / 2; }
function wz(y: number) { return y - GAME_HEIGHT / 2; }

function canvasTexture(canvas: HTMLCanvasElement) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Number badge drawn like the 2D labels (white with a dark outline). */
function labelTexture(text: string, stroke: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.font = `bold 40px ${FONT_FAMILY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = 10;
  ctx.strokeStyle = stroke;
  ctx.strokeText(text, 32, 34);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, 32, 34);
  return canvasTexture(canvas);
}

/** Rounded-rectangle or corner-triangle outline, exactly the polygon the physics uses. */
function obstacleShape(obstacle: MapObstacle, inset: number) {
  const w = obstacle.width / 2 - inset;
  const h = obstacle.height / 2 - inset;
  const shape = new THREE.Shape();
  if (obstacle.kind === "corner") {
    shape.moveTo(-w, -h);
    shape.lineTo(-w, h);
    shape.lineTo(w, h);
    shape.closePath();
    return shape;
  }
  const r = Math.max(0, Math.min(8 - inset, Math.min(w, h) - 1));
  shape.moveTo(-w + r, -h);
  shape.lineTo(w - r, -h);
  shape.quadraticCurveTo(w, -h, w, -h + r);
  shape.lineTo(w, h - r);
  shape.quadraticCurveTo(w, h, w - r, h);
  shape.lineTo(-w + r, h);
  shape.quadraticCurveTo(-w, h, -w, h - r);
  shape.lineTo(-w, -h + r);
  shape.quadraticCurveTo(-w, -h, -w + r, -h);
  return shape;
}

/** Sphere whose top half shows a flat picture (planar projection from above). */
function marbleGeometry() {
  const geometry = new THREE.SphereGeometry(MARBLE_R, 40, 28);
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < position.count; i += 1) {
    uv.setXY(i, position.getX(i) / (2 * MARBLE_R) + 0.5, 0.5 - position.getZ(i) / (2 * MARBLE_R));
  }
  uv.needsUpdate = true;
  return geometry;
}

/**
 * The marble sphere cut into curved glass pieces (triangles grouped by the nearest of a
 * few fixed directions). Each piece is centred on its own middle and remembers the
 * direction it flies off in. Built once and shared by every capture.
 */
type ShardShape = { geometry: THREE.BufferGeometry; offset: THREE.Vector3 };
let shardShapes: ShardShape[] | null = null;
function marbleShardShapes(): ShardShape[] {
  if (shardShapes) return shardShapes;
  const sphere = marbleGeometry().toNonIndexed();
  const position = sphere.getAttribute("position");
  const normal = sphere.getAttribute("normal");
  const uv = sphere.getAttribute("uv");
  // Fixed, evenly spread seed directions (golden-angle spiral) so pieces look alike on every device.
  const count = 10;
  const seeds = Array.from({ length: count }, (_, i) => {
    const y = 1 - ((i + 0.5) / count) * 2;
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.399963;
    return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
  });
  const buckets: number[][] = seeds.map(() => []);
  const center = new THREE.Vector3();
  for (let tri = 0; tri < position.count; tri += 3) {
    center.set(0, 0, 0);
    for (let k = 0; k < 3; k += 1) center.add(new THREE.Vector3().fromBufferAttribute(position, tri + k));
    center.normalize();
    let best = 0;
    seeds.forEach((seed, index) => { if (seed.dot(center) > seeds[best].dot(center)) best = index; });
    buckets[best].push(tri);
  }
  sphere.dispose();
  shardShapes = buckets.filter((tris) => tris.length > 0).map((tris) => {
    const pos = new Float32Array(tris.length * 9);
    const nor = new Float32Array(tris.length * 9);
    const uvs = new Float32Array(tris.length * 6);
    const middle = new THREE.Vector3();
    tris.forEach((tri, t) => {
      for (let k = 0; k < 3; k += 1) {
        const i = tri + k;
        pos.set([position.getX(i), position.getY(i), position.getZ(i)], (t * 3 + k) * 3);
        nor.set([normal.getX(i), normal.getY(i), normal.getZ(i)], (t * 3 + k) * 3);
        uvs.set([uv.getX(i), uv.getY(i)], (t * 3 + k) * 2);
        middle.x += position.getX(i); middle.y += position.getY(i); middle.z += position.getZ(i);
      }
    });
    middle.divideScalar(tris.length * 3);
    for (let i = 0; i < pos.length; i += 3) { pos[i] -= middle.x; pos[i + 1] -= middle.y; pos[i + 2] -= middle.z; }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    return { geometry, offset: middle };
  });
  return shardShapes;
}

type FlyingShard = {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  velocity: THREE.Vector3;
  spinAxis: THREE.Vector3;
  spinSpeed: number;
};

type MarbleView = {
  group: THREE.Group;
  ball: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  label: THREE.Sprite;
  mane: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  crown: THREE.Sprite;
  spin: THREE.Quaternion;
  last: { x: number; y: number } | null;
  /** When the ball last rolled; its picture turns back up only once it has been still for a moment. */
  movedAt: number;
};

type ObstacleView = { mesh: THREE.Object3D; born: number };

export class ThreeBoardRenderer implements BoardRenderer {
  private readonly scene3d = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, IMAGE_W / IMAGE_H, 50, 6000);
  private readonly image: Phaser.GameObjects.Image;
  private readonly imageX: number;
  private readonly imageY: number;
  private readonly disposables: Array<{ dispose(): void }> = [];

  private readonly floorCanvas = document.createElement("canvas");
  private readonly floorTexture: THREE.CanvasTexture;
  private readonly overlayCanvas = document.createElement("canvas");
  private readonly overlayTexture: THREE.CanvasTexture;
  private readonly overlay: THREE.Mesh;
  private readonly obstacleGroup = new THREE.Group();
  private readonly pickupGroup = new THREE.Group();
  private readonly turnRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  /** Big "your marble" cue (glow on the floor and a bouncing arrow), shown until the drag starts. */
  private readonly ready = new THREE.Group();
  private readonly readyFill: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  private readonly readyWave: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly readyArrow: THREE.Sprite;
  private readonly arrowTextures = new Map<number, THREE.Texture>();
  private readyWanted = false;
  private aiming = false;
  private readonly targetRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly magnet: THREE.Group;
  private readonly magnetWave: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;

  private marbles: MarbleView[] = [];
  private readonly hiddenMarbles = new Set<number>();
  private marbleTextures = new Map<string, THREE.Texture>();
  private obstacleViews: ObstacleView[] = [];
  /** Wooden block over the unused part of a smaller map (tutorial). */
  private fieldCover: THREE.Mesh | null = null;
  private installedViews: ObstacleView[] = [];
  private pickupViews = new Map<string, THREE.Group>();
  private holes: Array<{ x: number; y: number }> = [];
  private renderedSignature = "";
  private phaseThroughIndex: number | null = null;
  private readonly fxClock = { lastBounce: 0 };
  private readonly raycaster = new THREE.Raycaster();
  private readonly pickPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -MARBLE_R);
  private readonly onPrerender = () => this.draw();
  /** `speed` < 1 plays the burst in slow motion. */
  private shatters: Array<{ born: number; shards: FlyingShard[]; material: THREE.MeshStandardMaterial; speed: number }> = [];
  private lastDraw = 0;
  private destroyed = false;

  constructor(
    private readonly scene: Scene,
    boardX: number,
    boardY: number,
    private readonly appearances: MarbleAppearance[],
  ) {
    const { canvas } = sharedRenderer();
    ensureMarbleTextures(scene, appearances);
    ensureLionTextures(scene);
    this.imageX = boardX - MARGIN;
    this.imageY = boardY - MARGIN;
    if (!scene.textures.exists(TEXTURE_KEY)) scene.textures.addImage(TEXTURE_KEY, canvas as unknown as HTMLImageElement);
    this.image = scene.add.image(this.imageX, this.imageY, TEXTURE_KEY).setOrigin(0).setDepth(0);

    this.setupCamera();
    this.setupLights();
    this.setupRim();

    // Floor: the map's ground tiles, vignette, holes and hole numbers painted into one texture.
    this.floorCanvas.width = GAME_WIDTH;
    this.floorCanvas.height = GAME_HEIGHT;
    this.floorTexture = this.track(canvasTexture(this.floorCanvas));
    const floor = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(GAME_WIDTH, GAME_HEIGHT)),
      this.track(new THREE.MeshStandardMaterial({ map: this.floorTexture, roughness: 0.95 })),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene3d.add(floor);

    // Aim and placement guides are drawn flat on the floor through a canvas.
    this.overlayCanvas.width = Math.round(GAME_WIDTH / 2);
    this.overlayCanvas.height = Math.round(GAME_HEIGHT / 2);
    this.overlayTexture = this.track(canvasTexture(this.overlayCanvas));
    this.overlay = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(GAME_WIDTH, GAME_HEIGHT)),
      this.track(new THREE.MeshBasicMaterial({ map: this.overlayTexture, transparent: true, depthWrite: false })),
    );
    this.overlay.rotation.x = -Math.PI / 2;
    this.overlay.position.y = 1.2;
    this.overlay.visible = false;
    this.overlay.renderOrder = 2;

    const ring = (inner: number, outer: number, value: number) => {
      const mesh = new THREE.Mesh(
        this.track(new THREE.RingGeometry(inner, outer, 48)),
        this.track(new THREE.MeshBasicMaterial({ color: value, transparent: true, depthWrite: false })),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.renderOrder = 1;
      mesh.visible = false;
      return mesh;
    };
    this.targetRing = ring(41 * S, 47 * S, PALETTE.sun);
    this.targetRing.position.y = 0.8;
    this.turnRing = ring(24 * S, 29 * S, PALETTE.sun);
    this.turnRing.position.y = 1;

    this.readyFill = new THREE.Mesh(
      this.track(new THREE.CircleGeometry(50 * S, 40)),
      this.track(new THREE.MeshBasicMaterial({ color: PALETTE.white, transparent: true, opacity: 0.45, depthWrite: false })),
    );
    this.readyFill.rotation.x = -Math.PI / 2;
    this.readyFill.position.y = 0.7;
    this.readyWave = ring(38 * S, 47 * S, PALETTE.white);
    this.readyWave.visible = true;
    this.readyWave.position.y = 0.9;
    this.readyArrow = new THREE.Sprite(this.track(new THREE.SpriteMaterial({ depthTest: false, transparent: true })));
    this.readyArrow.scale.set(62 * S, 62 * S, 1);
    this.readyArrow.renderOrder = 11;
    this.ready.add(this.readyFill, this.readyWave, this.readyArrow);
    this.ready.visible = false;

    // Magnet pull area with an inward wave.
    this.magnet = new THREE.Group();
    const area = new THREE.Mesh(
      this.track(new THREE.CircleGeometry(MAGNET_RADIUS, 48)),
      this.track(new THREE.MeshBasicMaterial({ color: 0xe5534b, transparent: true, opacity: 0.14, depthWrite: false })),
    );
    area.rotation.x = -Math.PI / 2;
    const edge = ring(MAGNET_RADIUS - 4, MAGNET_RADIUS, 0xe5534b);
    edge.visible = true;
    edge.material.opacity = 0.6;
    this.magnetWave = ring(MAGNET_RADIUS - 5, MAGNET_RADIUS, 0xffffff);
    this.magnetWave.visible = true;
    this.magnet.add(area, edge, this.magnetWave);
    this.magnet.position.y = 1.4;
    this.magnet.visible = false;

    this.scene3d.add(this.overlay, this.targetRing, this.turnRing, this.ready, this.magnet, this.obstacleGroup, this.pickupGroup);
    scene.game.events.on("prerender", this.onPrerender);
  }

  /** Down arrow in the player's colour with white and dark outlines, like the 2D one. */
  private arrowTexture(tone: number) {
    let texture = this.arrowTextures.get(tone);
    if (texture) return texture;
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d")!;
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(20, 30);
    ctx.lineTo(108, 30);
    ctx.lineTo(64, 104);
    ctx.closePath();
    ctx.lineWidth = 22;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.fillStyle = hex(tone);
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = hex(PALETTE.ink);
    ctx.stroke();
    texture = this.track(canvasTexture(canvas));
    this.arrowTextures.set(tone, texture);
    return texture;
  }

  private track<T extends { dispose(): void }>(item: T) {
    this.disposables.push(item);
    return item;
  }

  /* -------------------------------------------------------------- setup */

  /** Tilted camera from the bottom edge; distance and aim fitted so the whole rim fits the image. */
  private setupCamera() {
    const tilt = THREE.MathUtils.degToRad(TILT_DEGREES);
    const direction = new THREE.Vector3(0, Math.cos(tilt), Math.sin(tilt));
    const halfW = GAME_WIDTH / 2 + RIM;
    const halfH = GAME_HEIGHT / 2 + RIM;
    const corners = [
      new THREE.Vector3(-halfW, RIM_HEIGHT, -halfH), new THREE.Vector3(halfW, RIM_HEIGHT, -halfH),
      new THREE.Vector3(-halfW, RIM_HEIGHT, halfH), new THREE.Vector3(halfW, RIM_HEIGHT, halfH),
      new THREE.Vector3(-halfW, -12, halfH), new THREE.Vector3(halfW, -12, halfH),
    ];
    const limit = 1 - 10 / (IMAGE_W / 2);
    let distance = 3200;
    let targetZ = 0;
    const point = new THREE.Vector3();
    for (let pass = 0; pass < 60; pass += 1) {
      const target = new THREE.Vector3(0, 0, targetZ);
      this.camera.position.copy(target).addScaledVector(direction, distance);
      this.camera.lookAt(target);
      this.camera.updateMatrixWorld();
      let minY = Infinity;
      let maxY = -Infinity;
      let maxX = 0;
      corners.forEach((corner) => {
        point.copy(corner).project(this.camera);
        minY = Math.min(minY, point.y);
        maxY = Math.max(maxY, point.y);
        maxX = Math.max(maxX, Math.abs(point.x));
      });
      targetZ -= ((maxY + minY) / 2) * halfH * 0.5;
      const extent = Math.max(maxX, (maxY - minY) / 2);
      distance *= 1 + (extent / limit - 1) * 0.8;
    }
    this.camera.near = distance * 0.4;
    this.camera.far = distance * 2;
    this.camera.updateProjectionMatrix();
  }

  private setupLights() {
    this.scene3d.add(new THREE.HemisphereLight(0xfff4e0, 0x6b5a45, 1.25));
    const sun = new THREE.DirectionalLight(0xffffff, 1.9);
    sun.position.set(-420, 1100, -520);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 2048);
    const camera = sun.shadow.camera;
    camera.left = -GAME_WIDTH / 2 - 80;
    camera.right = GAME_WIDTH / 2 + 80;
    camera.top = GAME_HEIGHT / 2 + 80;
    camera.bottom = -GAME_HEIGHT / 2 - 80;
    camera.near = 200;
    camera.far = 2600;
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 1.5;
    this.scene3d.add(sun, sun.target);
  }

  /** Chunky wooden frame with gold corner studs, like the 2D frame but solid. */
  private setupRim() {
    const wood = this.track(new THREE.MeshStandardMaterial({ color: PALETTE.board, roughness: 0.75 }));
    const shade = this.track(new THREE.MeshStandardMaterial({ color: PALETTE.boardShade, roughness: 0.85 }));
    const lip = this.track(new THREE.MeshStandardMaterial({ color: 0x2a160b, roughness: 0.9 }));
    const gold = this.track(new THREE.MeshStandardMaterial({ color: PALETTE.sun, roughness: 0.35, metalness: 0.35 }));
    const outerW = GAME_WIDTH + RIM * 2;
    const outerH = GAME_HEIGHT + RIM * 2;
    const box = (w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(this.track(new THREE.BoxGeometry(w, h, d)), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene3d.add(mesh);
      return mesh;
    };
    // Base slab under the floor.
    box(outerW + 8, 26, outerH + 8, shade, 0, -14, 4);
    // Rails.
    box(outerW, RIM_HEIGHT, RIM, wood, 0, RIM_HEIGHT / 2, -GAME_HEIGHT / 2 - RIM / 2);
    box(outerW, RIM_HEIGHT, RIM, wood, 0, RIM_HEIGHT / 2, GAME_HEIGHT / 2 + RIM / 2);
    box(RIM, RIM_HEIGHT, GAME_HEIGHT, wood, -GAME_WIDTH / 2 - RIM / 2, RIM_HEIGHT / 2, 0);
    box(RIM, RIM_HEIGHT, GAME_HEIGHT, wood, GAME_WIDTH / 2 + RIM / 2, RIM_HEIGHT / 2, 0);
    // Dark inner lip where the rails meet the floor.
    box(GAME_WIDTH, 6, 5, lip, 0, 3, -GAME_HEIGHT / 2 + 2.5).castShadow = false;
    box(GAME_WIDTH, 6, 5, lip, 0, 3, GAME_HEIGHT / 2 - 2.5).castShadow = false;
    box(5, 6, GAME_HEIGHT, lip, -GAME_WIDTH / 2 + 2.5, 3, 0).castShadow = false;
    box(5, 6, GAME_HEIGHT, lip, GAME_WIDTH / 2 - 2.5, 3, 0).castShadow = false;
    // Corner studs.
    const stud = this.track(new THREE.CylinderGeometry(10, 11, 8, 20));
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
      const mesh = new THREE.Mesh(stud, gold);
      mesh.position.set(sx * (outerW / 2 - RIM / 2), RIM_HEIGHT + 4, sz * (outerH / 2 - RIM / 2));
      mesh.castShadow = true;
      this.scene3d.add(mesh);
    });
  }

  /** Paints ground tiles, vignette, holes and numbers for the current map. */
  private paintFloor(state: RenderArgs) {
    const ctx = this.floorCanvas.getContext("2d")!;
    const ground = this.scene.textures.get(BACKGROUNDS[state.map.obstacleMaterial]).getSourceImage() as CanvasImageSource & { width: number; height: number };
    ctx.save();
    ctx.scale(1.1, 1.1);
    const pattern = ctx.createPattern(ground, "repeat");
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, GAME_WIDTH / 1.1 + 1, GAME_HEIGHT / 1.1 + 1);
    }
    ctx.restore();
    for (let index = 0; index < 6; index += 1) {
      ctx.lineWidth = 18;
      ctx.strokeStyle = `rgba(0,0,0,${0.05 + index * 0.012})`;
      ctx.strokeRect(index * 8, index * 8, GAME_WIDTH - index * 16, GAME_HEIGHT - index * 16);
    }
    const hole = this.scene.textures.get("kenney-hole").getSourceImage() as CanvasImageSource;
    state.holes.forEach((point, index) => {
      ctx.fillStyle = "rgba(42,22,11,0.22)";
      ctx.beginPath();
      ctx.arc(point.x, point.y, 37 * S, 0, Math.PI * 2);
      ctx.fill();
      ctx.drawImage(hole, point.x - 34 * S, point.y - 34 * S, 68 * S, 68 * S);
      ctx.font = `bold 30px ${FONT_FAMILY}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      ctx.lineWidth = 8;
      ctx.strokeStyle = hex(PALETTE.ink);
      ctx.strokeText(`${index + 1}`, point.x + 30 * S, point.y - 30 * S);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(`${index + 1}`, point.x + 30 * S, point.y - 30 * S);
    });
    this.floorTexture.needsUpdate = true;
    this.holes = state.holes.map((h) => ({ x: h.x, y: h.y }));
  }

  /* ------------------------------------------------------------- render */

  render(state: RenderArgs) {
    if (this.marbles.length === 0) this.createMarbles(state);
    this.syncPickups(state);
    this.syncInstalledObstacles(state.installedObstacles);
    this.syncMap(state);
    this.updateObstacleRotations(state.map.obstacles);
    this.syncMarbles(state);
  }

  private marbleTexture(index: number, lion: boolean) {
    const key = `${marbleTextureKey(index, this.appearances[index], lion)}|${index}`;
    let texture = this.marbleTextures.get(key);
    if (texture) return texture;
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d")!;
    const ring = this.scene.textures.get(`marble-ring-${index % PLAYER_COLORS.length}`).getSourceImage() as CanvasImageSource;
    const art = this.scene.textures.get(marbleTextureKey(index, this.appearances[index], lion)).getSourceImage() as CanvasImageSource;
    ctx.fillStyle = hex(PLAYER_COLOR_SHADES[index % PLAYER_COLOR_SHADES.length]);
    ctx.fillRect(0, 0, 128, 128);
    ctx.drawImage(ring, 0, 0, 128, 128);
    const inner = 128 * (34 / 44);
    ctx.drawImage(art, (128 - inner) / 2, (128 - inner) / 2, inner, inner);
    texture = this.track(canvasTexture(canvas));
    this.marbleTextures.set(key, texture);
    return texture;
  }

  private createMarbles(state: RenderArgs) {
    const geometry = this.track(marbleGeometry());
    const maneTexture = this.track(canvasTexture(this.scene.textures.get(LION_MANE_KEY).getSourceImage() as HTMLCanvasElement));
    const crownTexture = this.track(canvasTexture(this.scene.textures.get(LION_CROWN_KEY).getSourceImage() as HTMLCanvasElement));
    const maneGeometry = this.track(new THREE.PlaneGeometry(MARBLE_R * 2 / LION_MANE_HOLE * 1.05, MARBLE_R * 2 / LION_MANE_HOLE * 1.05));
    state.marbles.forEach((marble, index) => {
      const group = new THREE.Group();
      const material = this.track(new THREE.MeshStandardMaterial({
        map: this.marbleTexture(index, marble.lion), roughness: 0.2, metalness: 0.05, transparent: true,
        envMap: sharedRenderer().environment, envMapIntensity: 0.7,
      }));
      const ball = new THREE.Mesh(geometry, material);
      ball.castShadow = true;
      ball.position.y = MARBLE_R;
      const stroke = hex(PLAYER_COLOR_SHADES[index % PLAYER_COLOR_SHADES.length]);
      const label = new THREE.Sprite(this.track(new THREE.SpriteMaterial({
        map: this.track(labelTexture(`${index + 1}`, stroke)), depthTest: false, transparent: true,
      })));
      label.scale.set(42, 42, 1);
      label.position.set(17 * S, MARBLE_R * 2 + 4, 17 * S);
      label.renderOrder = 10;
      // Lion marks: golden mane on the floor around the ball and a crown floating above it.
      const mane = new THREE.Mesh(maneGeometry, this.track(new THREE.MeshBasicMaterial({
        map: maneTexture, transparent: true, depthWrite: false,
      })));
      mane.rotation.x = -Math.PI / 2;
      mane.position.y = 1.2;
      mane.renderOrder = 2;
      mane.visible = false;
      const crown = new THREE.Sprite(this.track(new THREE.SpriteMaterial({ map: crownTexture, depthTest: false, transparent: true })));
      crown.scale.set(40, 30, 1);
      crown.position.set(0, MARBLE_R * 2 + 22, -MARBLE_R * 0.6);
      crown.renderOrder = 9;
      crown.visible = false;
      group.add(mane, ball, label, crown);
      this.scene3d.add(group);
      this.marbles.push({ group, ball, label, mane, crown, spin: new THREE.Quaternion(), last: null, movedAt: 0 });
    });
  }

  private syncPickups(state: RenderArgs) {
    if (this.pickupViews.size === 0) {
      state.itemPickups.forEach((pickup) => {
        const detail = GAME_ITEM_DETAILS[pickup.type];
        const group = new THREE.Group();
        group.position.set(wx(pickup.x), 0, wz(pickup.y));
        const coin = new THREE.Group();
        const side = this.track(new THREE.MeshStandardMaterial({ color: PALETTE.white, roughness: 0.45 }));
        // Unlit face so the token stays bright whatever the light angle.
        const face = this.track(new THREE.MeshBasicMaterial({ map: this.iconTexture(pickup.type, detail.color) }));
        const body = new THREE.Mesh(this.track(new THREE.CylinderGeometry(29 * S, 29 * S, 10, 32)), [side, face, side]);
        body.castShadow = true;
        coin.add(body);
        coin.position.y = 18;
        // Expanding white ring on the floor so the token is easy to spot.
        const glow = new THREE.Mesh(
          this.track(new THREE.RingGeometry(31 * S, 36 * S, 40)),
          this.track(new THREE.MeshBasicMaterial({ color: PALETTE.white, transparent: true, opacity: 0.9, depthWrite: false })),
        );
        glow.rotation.x = -Math.PI / 2;
        glow.position.y = 0.6;
        group.add(glow, coin);
        group.userData = { coin, glow, phase: Math.random() * Math.PI * 2 };
        this.pickupGroup.add(group);
        this.pickupViews.set(pickup.id, group);
      });
    }
    state.itemPickups.forEach((pickup) => {
      const view = this.pickupViews.get(pickup.id);
      if (view) view.visible = !pickup.collected;
    });
  }

  /** Item disc face: the same icon art as the 2D view, drawn once with Phaser. */
  private iconTexture(type: GameItemType, fill: number) {
    const key = `pickup-face-${type}`;
    if (!this.scene.textures.exists(key)) {
      const g = this.scene.make.graphics({ x: 0, y: 0 }, false);
      // White token, dark rim, item colour in the middle (same as the 2D view).
      g.fillStyle(PALETTE.white, 1).fillCircle(64, 64, 64);
      g.lineStyle(9, PALETTE.ink, 1).strokeCircle(64, 64, 59);
      g.fillStyle(fill, 1).fillCircle(64, 64, 46);
      g.lineStyle(5, shiftColor(fill, -0.45), 1).strokeCircle(64, 64, 46);
      drawIcon(g, ITEM_ICONS[type], 64, 64, 62, PALETTE.white);
      g.generateTexture(key, 128, 128);
      g.destroy();
    }
    const source = this.scene.textures.get(key).getSourceImage() as HTMLCanvasElement;
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    canvas.getContext("2d")!.drawImage(source, 0, 0);
    return this.track(canvasTexture(canvas));
  }

  private obstacleMesh(obstacle: MapObstacle, material: { fill: number; light: number; edge: number }) {
    const bevel = 3;
    const geometry = new THREE.ExtrudeGeometry(obstacleShape(obstacle, bevel), {
      depth: OBSTACLE_HEIGHT - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4,
    });
    geometry.rotateX(Math.PI / 2);
    geometry.translate(0, OBSTACLE_HEIGHT - bevel, 0);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      color: material.fill, roughness: 0.6,
    }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Dark outline along the block's edges, like the 2D view.
    const outline = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry, 35),
      new THREE.LineBasicMaterial({ color: material.edge }),
    );
    const group = new THREE.Group();
    group.add(mesh, outline);
    if (obstacle.kind === "rotating") {
      // Pivot bolt on top: dark disc with a light centre.
      const r = Math.max(8, Math.min(obstacle.width, obstacle.height) * 0.55);
      const bolt = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, 3, 24),
        new THREE.MeshStandardMaterial({ color: material.edge, roughness: 0.5 }),
      );
      bolt.position.y = OBSTACLE_HEIGHT + 1.5;
      const dot = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 0.4, r * 0.4, 1.5, 16),
        new THREE.MeshStandardMaterial({ color: material.light, roughness: 0.4 }),
      );
      dot.position.y = OBSTACLE_HEIGHT + 3.5;
      group.add(bolt, dot);
    }
    group.position.set(wx(obstacle.x), 0, wz(obstacle.y));
    group.rotation.y = -(obstacle.rotation ?? 0);
    this.obstacleGroup.add(group);
    return group;
  }

  private disposeObject(object: THREE.Object3D) {
    object.traverse((child) => {
      if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
        child.geometry.dispose();
        (Array.isArray(child.material) ? child.material : [child.material]).forEach((m: THREE.Material) => m.dispose());
      }
    });
    object.removeFromParent();
  }

  private syncInstalledObstacles(installed: readonly MapObstacle[]) {
    if (installed.length <= this.installedViews.length) return;
    installed.slice(this.installedViews.length).forEach((obstacle) => {
      const mesh = this.obstacleMesh(obstacle, MATERIALS.installed);
      mesh.scale.setScalar(0.2);
      this.installedViews.push({ mesh, born: performance.now() });
    });
  }

  private syncMap(state: RenderArgs) {
    const signature = state.mapIndex + "/" + state.map.obstacles
      .map((o) => `${o.id}:${o.x.toFixed(1)}:${o.y.toFixed(1)}:${o.width.toFixed(1)}:${o.height.toFixed(1)}:${o.kind}`)
      .join("|") + (state.obstaclesEnabled ? "" : "#off") + state.holes.map((h) => `${h.x},${h.y}`).join(";");
    if (this.renderedSignature === signature) return;
    this.paintFloor(state);
    this.syncFieldCover(state.map.fieldTop ?? 0);
    this.obstacleViews.splice(0).forEach(({ mesh }) => this.disposeObject(mesh));
    if (state.obstaclesEnabled) {
      state.map.obstacles.forEach((obstacle) => {
        const material = obstacle.kind === "rotating" ? MATERIALS.rotating : MATERIALS[state.map.obstacleMaterial];
        this.obstacleViews.push({ mesh: this.obstacleMesh(obstacle, material), born: 0 });
      });
    }
    this.renderedSignature = signature;
  }

  private syncFieldCover(fieldTop: number) {
    if (this.fieldCover) this.disposeObject(this.fieldCover);
    this.fieldCover = null;
    if (fieldTop <= 0) return;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(GAME_WIDTH, RIM_HEIGHT, fieldTop),
      new THREE.MeshStandardMaterial({ color: PALETTE.board, roughness: 0.75 }),
    );
    mesh.position.set(0, RIM_HEIGHT / 2, wz(fieldTop / 2));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene3d.add(mesh);
    this.fieldCover = mesh;
  }

  updateObstacleRotations(obstacles: readonly MapObstacle[]) {
    obstacles.forEach((obstacle, index) => {
      const view = this.obstacleViews[index];
      if (view) view.mesh.rotation.y = -(obstacle.rotation ?? 0);
    });
  }

  private syncMarbles(state: RenderArgs) {
    this.turnRing.visible = false;
    this.targetRing.visible = false;
    this.readyWanted = false;
    state.marbles.forEach((marble, index) => {
      const view = this.marbles[index];
      if (!view) return;
      const myTurn = index === state.turn && state.state !== "game_over";
      if (myTurn && marble.alive && !this.hiddenMarbles.has(index)) {
        const playerColor = PLAYER_COLORS[index % PLAYER_COLORS.length];
        this.turnRing.visible = true;
        this.turnRing.position.x = wx(marble.x);
        this.turnRing.position.z = wz(marble.y);
        this.turnRing.material.color.set(marble.lion ? PALETTE.sun : playerColor);
        if (state.state === "wait_move") {
          const tone = marble.lion ? PALETTE.sun : playerColor;
          this.readyWanted = true;
          this.ready.position.set(wx(marble.x), 0, wz(marble.y));
          const map = this.arrowTexture(tone);
          if (this.readyArrow.material.map !== map) {
            this.readyArrow.material.map = map;
            this.readyArrow.material.needsUpdate = true;
          }
        }
        const target = !marble.lion ? this.holes[marble.hole] : undefined;
        if (target) {
          this.targetRing.visible = true;
          this.targetRing.position.x = wx(target.x);
          this.targetRing.position.z = wz(target.y);
          this.targetRing.material.color.set(playerColor);
        }
      }
      view.group.visible = marble.alive && !this.hiddenMarbles.has(index);
      if (!marble.alive) {
        view.last = null;
        return;
      }
      // Roll the ball along its path.
      if (view.last) {
        const dx = marble.x - view.last.x;
        const dz = marble.y - view.last.y;
        const distance = Math.hypot(dx, dz);
        if (distance > 0.01 && distance < 200) {
          const axis = new THREE.Vector3(dz, 0, -dx).normalize();
          view.spin.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, distance / MARBLE_R));
          view.movedAt = performance.now();
        }
      }
      view.last = { x: marble.x, y: marble.y };
      view.group.position.set(wx(marble.x), 0, wz(marble.y));
      const material = view.ball.material;
      const texture = this.marbleTexture(index, marble.lion);
      if (material.map !== texture) {
        material.map = texture;
        material.needsUpdate = true;
      }
      material.opacity = this.phaseThroughIndex === index ? 0.55 : 1;
      view.mane.visible = marble.lion;
      view.crown.visible = marble.lion;
      (view.label.material as THREE.SpriteMaterial).opacity = myTurn ? 1 : 0.75;
    });
  }

  setMagnetTarget(point: { x: number; y: number } | null) {
    this.magnet.visible = Boolean(point);
    if (point) this.magnet.position.set(wx(point.x), 1.4, wz(point.y));
  }

  setMarbleHidden(marbleIndex: number, hidden: boolean) {
    if (hidden) this.hiddenMarbles.add(marbleIndex);
    else this.hiddenMarbles.delete(marbleIndex);
  }

  setPhaseThrough(marbleIndex: number | null) {
    this.phaseThroughIndex = marbleIndex;
  }

  /* --------------------------------------------------------- per frame */

  private draw() {
    if (this.destroyed) return;
    const now = performance.now();
    const t = now / 1000;
    const dt = Math.min(0.05, this.lastDraw ? (now - this.lastDraw) / 1000 : 0.016);
    this.lastDraw = now;
    if (this.shatters.length) this.updateShatters(now, dt);
    // Lion manes spin slowly; crowns bob.
    this.marbles.forEach((view) => {
      if (!view.mane.visible) return;
      view.mane.rotation.z = t * 1.05;
      view.crown.position.y = MARBLE_R * 2 + 22 + Math.sin(t * 3) * 4;
    });
    // Pulsing rings.
    const pulse = (Math.sin(t * Math.PI * 2 / 1.3) + 1) / 2;
    this.targetRing.scale.setScalar(1 + pulse * 0.18);
    this.targetRing.material.opacity = 1 - pulse * 0.45;
    const turn = (Math.sin(t * Math.PI * 2 / 1.04) + 1) / 2;
    this.turnRing.scale.setScalar(1 + turn * 0.25);
    this.turnRing.material.opacity = 1 - turn * 0.55;
    // "Your marble" cue: breathing glow, outward wave, bouncing arrow.
    this.ready.visible = this.readyWanted && !this.aiming;
    if (this.ready.visible) {
      const wave = (t % 0.9) / 0.9;
      this.readyWave.scale.setScalar(1 + (1 - (1 - wave) ** 3) * 0.7);
      this.readyWave.material.opacity = 1 - wave;
      this.readyFill.material.opacity = 0.35 + 0.12 * Math.sin(t * Math.PI * 2 / 1.2);
      // Floats above the marble on screen (towards the top of the board), bouncing.
      this.readyArrow.position.set(0, MARBLE_R * 2 + 10, -(52 * S + Math.abs(Math.sin(t * Math.PI / 0.84)) * 18 * S));
    }
    // Magnet wave pulls inward.
    if (this.magnet.visible) {
      const phase = (t % 0.7) / 0.7;
      this.magnetWave.scale.setScalar(1 - phase * 0.8);
      this.magnetWave.material.opacity = 0.7 * (1 - phase);
    }
    // Item discs bob and turn.
    this.pickupViews.forEach((view) => {
      const { coin, glow, phase } = view.userData as { coin: THREE.Group; glow: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>; phase: number };
      coin.position.y = 18 + Math.sin(t * 2.8 + phase) * 5;
      coin.rotation.y = t * 1.2 + phase;
      const g = ((t + phase) % 1.1) / 1.1;
      glow.scale.setScalar(1 + (1 - (1 - g) ** 3) * 0.45);
      glow.material.opacity = 0.9 * (1 - g);
    });
    // Installed obstacles pop in.
    this.installedViews.forEach((view) => {
      const p = Math.min(1, (now - view.born) / 260);
      const back = 1 + 2.7 * Math.pow(p - 1, 3) + 1.7 * Math.pow(p - 1, 2);
      view.mesh.scale.setScalar(0.2 + 0.8 * back);
    });
    // Resting marbles turn their picture back up, but only after they have fully stopped.
    this.marbles.forEach((view) => {
      if (now - view.movedAt > MARBLE_SETTLE_MS) view.spin.slerp(new THREE.Quaternion(), 0.08);
      view.ball.quaternion.copy(view.spin);
    });
    sharedRenderer().renderer.render(this.scene3d, this.camera);
  }

  /* ---------------------------------------------------------------- aim */

  showAim({ origin, pointer, spread, quality }: AimPreview) {
    this.aiming = true;
    const ctx = this.overlayCanvas.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
    ctx.setTransform(this.overlayCanvas.width / GAME_WIDTH, 0, 0, this.overlayCanvas.height / GAME_HEIGHT, 0, 0);
    const pullX = pointer.x - origin.x;
    const pullY = pointer.y - origin.y;
    const distance = Math.hypot(pullX, pullY);
    const angle = Math.atan2(-pullY, -pullX);
    const fill = hex(quality === "good" ? 0x4ee08f : quality === "ok" ? PALETTE.sun : PALETTE.red);
    const ink = hex(PALETTE.ink);

    // Rubber band back to the finger.
    const dots = Math.max(1, Math.floor(distance / 26));
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    for (let index = 1; index <= dots; index += 1) {
      const t = index / (dots + 1);
      ctx.beginPath();
      ctx.arc(origin.x + pullX * t, origin.y + pullY * t, 5 + 2 * (1 - t), 0, Math.PI * 2);
      ctx.fill();
    }

    // Launch cone.
    const radius = 150 + Math.min(220, distance * 0.9);
    ctx.beginPath();
    ctx.moveTo(origin.x, origin.y);
    ctx.arc(origin.x, origin.y, radius, angle - spread, angle + spread);
    ctx.closePath();
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 4;
    ctx.strokeStyle = fill;
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Direction arrow.
    const length = Math.min(radius - 10, 60 + distance * 1.1);
    const tipX = origin.x + Math.cos(angle) * length;
    const tipY = origin.y + Math.sin(angle) * length;
    ctx.lineCap = "round";
    ctx.lineWidth = 16;
    ctx.strokeStyle = ink;
    ctx.beginPath();
    ctx.moveTo(origin.x, origin.y);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    ctx.lineWidth = 9;
    ctx.strokeStyle = fill;
    ctx.stroke();
    const head = 30;
    ctx.beginPath();
    ctx.moveTo(tipX + Math.cos(angle) * 12, tipY + Math.sin(angle) * 12);
    ctx.lineTo(tipX - Math.cos(angle - 0.5) * head, tipY - Math.sin(angle - 0.5) * head);
    ctx.lineTo(tipX - Math.cos(angle + 0.5) * head, tipY - Math.sin(angle + 0.5) * head);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.lineJoin = "round";
    ctx.strokeStyle = ink;
    ctx.stroke();

    this.overlayTexture.needsUpdate = true;
    this.overlay.visible = true;
  }

  hideAim() {
    this.overlay.visible = false;
    this.aiming = false;
  }

  showPlacement(point: { x: number; y: number } | null, valid: boolean) {
    if (!point) {
      this.overlay.visible = false;
      return;
    }
    const ctx = this.overlayCanvas.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
    ctx.setTransform(this.overlayCanvas.width / GAME_WIDTH, 0, 0, this.overlayCanvas.height / GAME_HEIGHT, 0, 0);
    const w = 58 * S;
    const h = 14 * S;
    ctx.beginPath();
    ctx.roundRect(point.x - w / 2, point.y - h / 2, w, h, 6);
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = hex(valid ? 0x4ee08f : PALETTE.red);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 4;
    ctx.strokeStyle = hex(PALETTE.ink);
    ctx.stroke();
    this.overlayTexture.needsUpdate = true;
    this.overlay.visible = true;
  }

  /* ------------------------------------------------------------ effects */

  /** Phaser effect container placed over the projected board point, sized for its depth. */
  private effectAt(point: { x: number; y: number }) {
    const screen = this.boardToScreen(point, MARBLE_R);
    const fx = this.scene.add.container(screen.x, screen.y).setDepth(6);
    fx.setScale(this.depthScale(point));
    return fx;
  }

  /** How large one board pixel looks at this point, relative to the 2D view. */
  private depthScale(point: { x: number; y: number }) {
    const a = this.boardToScreen({ x: point.x - 20, y: point.y }, MARBLE_R);
    const b = this.boardToScreen({ x: point.x + 20, y: point.y }, MARBLE_R);
    return Math.hypot(b.x - a.x, b.y - a.y) / 40;
  }

  playImpact(impact: GameImpact) {
    playImpactEffect(this.scene, this.effectAt(impact), impact, this.fxClock);
  }

  playCapture(point: { x: number; y: number }, victimIndex: number, points: number, final = false) {
    playCaptureEffect(this.scene, this.effectAt(point), victimIndex, points, false, final);
    // The game-deciding catch breaks the marble in slow motion.
    this.shatterMarble(point, victimIndex, final ? 0.32 : 1);
  }

  /** The caught marble bursts into curved glass pieces of itself that spin, drop and fade. */
  private shatterMarble(point: { x: number; y: number }, victimIndex: number, speed = 1) {
    // Keep at most two bursts alive so a multi-catch stays light on phones.
    while (this.shatters.length >= 2) this.removeShatter(this.shatters[0]);
    const view = this.marbles[victimIndex];
    const material = new THREE.MeshStandardMaterial({
      map: this.marbleTexture(victimIndex, false), roughness: 0.15, metalness: 0.05,
      envMap: sharedRenderer().environment, envMapIntensity: 0.9,
      transparent: true, side: THREE.DoubleSide,
    });
    const orientation = view ? view.ball.quaternion.clone() : new THREE.Quaternion();
    const origin = new THREE.Vector3(wx(point.x), MARBLE_R, wz(point.y));
    const shards = marbleShardShapes().map(({ geometry, offset }) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      const direction = offset.clone().applyQuaternion(orientation);
      mesh.position.copy(origin).add(direction);
      mesh.quaternion.copy(orientation);
      this.scene3d.add(mesh);
      const out = direction.clone().normalize();
      const speed = 260 + Math.random() * 200;
      const velocity = new THREE.Vector3(out.x * speed, 220 + Math.max(0, out.y) * 260 + Math.random() * 120, out.z * speed);
      const spinAxis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      return { mesh, velocity, spinAxis, spinSpeed: 8 + Math.random() * 14 };
    });
    this.shatters.push({ born: performance.now(), shards, material, speed });
  }

  private removeShatter(shatter: { shards: FlyingShard[]; material: THREE.MeshStandardMaterial }) {
    shatter.shards.forEach(({ mesh }) => mesh.removeFromParent());
    shatter.material.dispose();
    this.shatters = this.shatters.filter((item) => item !== shatter);
  }

  /** Moves the flying glass pieces: gravity, a small bounce on the floor, then fade out. */
  private updateShatters(now: number, frameDt: number) {
    const life = 1100;
    [...this.shatters].forEach((shatter) => {
      const age = (now - shatter.born) * shatter.speed;
      const dt = frameDt * shatter.speed;
      if (age > life) {
        this.removeShatter(shatter);
        return;
      }
      shatter.material.opacity = age < 650 ? 1 : 1 - (age - 650) / (life - 650);
      const turn = new THREE.Quaternion();
      shatter.shards.forEach((shard) => {
        shard.velocity.y -= 1500 * dt;
        shard.mesh.position.addScaledVector(shard.velocity, dt);
        if (shard.mesh.position.y < 3) {
          shard.mesh.position.y = 3;
          shard.velocity.y = Math.abs(shard.velocity.y) * 0.35;
          shard.velocity.x *= 0.6;
          shard.velocity.z *= 0.6;
          shard.spinSpeed *= 0.6;
        }
        turn.setFromAxisAngle(shard.spinAxis, shard.spinSpeed * dt);
        shard.mesh.quaternion.premultiply(turn);
      });
    });
  }

  /* -------------------------------------------------------------- utils */

  screenToBoard(x: number, y: number) {
    const ndc = new THREE.Vector2(((x - this.imageX) / IMAGE_W) * 2 - 1, -(((y - this.imageY) / IMAGE_H) * 2 - 1));
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.pickPlane, hit)) return { x: -9999, y: -9999 };
    return { x: hit.x + GAME_WIDTH / 2, y: hit.z + GAME_HEIGHT / 2 };
  }

  boardToScreen(point: { x: number; y: number }, height = MARBLE_R) {
    const v = new THREE.Vector3(wx(point.x), height, wz(point.y)).project(this.camera);
    return { x: this.imageX + ((v.x + 1) / 2) * IMAGE_W, y: this.imageY + ((1 - v.y) / 2) * IMAGE_H };
  }

  isInsideBoard(point: { x: number; y: number }) {
    return point.x >= 0 && point.x <= GAME_WIDTH && point.y >= 0 && point.y <= GAME_HEIGHT;
  }

  destroy() {
    this.destroyed = true;
    this.scene.game.events.off("prerender", this.onPrerender);
    this.image.destroy();
    [...this.obstacleViews, ...this.installedViews].forEach(({ mesh }) => this.disposeObject(mesh));
    this.pickupViews.forEach((view) => view.removeFromParent());
    [...this.shatters].forEach((shatter) => this.removeShatter(shatter));
    this.disposables.forEach((item) => item.dispose());
    this.scene3d.clear();
    // Leave a clear canvas behind for the next match.
    const { renderer } = sharedRenderer();
    renderer.clear();
  }
}
