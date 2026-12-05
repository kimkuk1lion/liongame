/**
 * Built-in backgrounds for the player profile box. They are drawn on a canvas
 * at runtime and saved as "preset:<id>", so the account only stores a short name.
 */

export type ProfileBackgroundId = "sunset" | "meadow" | "night" | "dunes" | "oasis" | "flowers";

export const PROFILE_BACKGROUNDS: Array<{ id: ProfileBackgroundId; name: string }> = [
  { id: "sunset", name: "사바나 노을" },
  { id: "meadow", name: "초원" },
  { id: "night", name: "별밤" },
  { id: "dunes", name: "모래 언덕" },
  { id: "oasis", name: "오아시스" },
  { id: "flowers", name: "꽃밭" },
];

const PREFIX = "preset:";
const WIDTH = 720;
const HEIGHT = 224;
const cache = new Map<string, string>();

export function presetBackgroundValue(id: ProfileBackgroundId) {
  return `${PREFIX}${id}`;
}

export function isPresetBackground(value: unknown): boolean {
  return typeof value === "string" && value.startsWith(PREFIX) &&
    PROFILE_BACKGROUNDS.some((background) => `${PREFIX}${background.id}` === value);
}

/** Turns a saved background value (preset name or uploaded data URL) into an image URL. */
export function resolveBoxBackground(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.startsWith("data:image/")) return value;
  if (!isPresetBackground(value)) return null;
  const cached = cache.get(value);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) return null;
  DRAW[value.slice(PREFIX.length) as ProfileBackgroundId](context);
  const url = canvas.toDataURL("image/png");
  cache.set(value, url);
  return url;
}

/* ------------------------------------------------------------- drawing */

type Ctx = CanvasRenderingContext2D;

function sky(ctx: Ctx, stops: string[]) {
  const gradient = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  stops.forEach((color, index) => gradient.addColorStop(index / (stops.length - 1), color));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

/** A soft rolling hill line from left to right, filled to the bottom. */
function hill(ctx: Ctx, color: string, base: number, amplitude: number, waves: number, phase: number) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, HEIGHT);
  for (let x = 0; x <= WIDTH; x += 8) {
    ctx.lineTo(x, base - Math.sin((x / WIDTH) * Math.PI * waves + phase) * amplitude);
  }
  ctx.lineTo(WIDTH, HEIGHT);
  ctx.closePath();
  ctx.fill();
}

function cloud(ctx: Ctx, x: number, y: number, size: number, alpha = 0.9) {
  ctx.fillStyle = `rgba(255,255,255,${alpha})`;
  ctx.beginPath();
  ctx.arc(x, y, size, 0, Math.PI * 2);
  ctx.arc(x + size * 0.9, y - size * 0.35, size * 0.8, 0, Math.PI * 2);
  ctx.arc(x + size * 1.8, y, size * 0.85, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(x, y - size * 0.1, size * 1.8, size * 0.95);
}

function acacia(ctx: Ctx, x: number, ground: number, size: number, color: string) {
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.lineWidth = size * 0.12;
  ctx.beginPath();
  ctx.moveTo(x, ground);
  ctx.lineTo(x + size * 0.05, ground - size * 0.7);
  ctx.moveTo(x + size * 0.03, ground - size * 0.45);
  ctx.lineTo(x - size * 0.3, ground - size * 0.78);
  ctx.moveTo(x + size * 0.04, ground - size * 0.5);
  ctx.lineTo(x + size * 0.35, ground - size * 0.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x + size * 0.02, ground - size * 0.85, size * 0.62, size * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();
}

function palm(ctx: Ctx, x: number, ground: number, size: number, color: string) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = "round";
  ctx.lineWidth = size * 0.09;
  ctx.beginPath();
  ctx.moveTo(x, ground);
  ctx.quadraticCurveTo(x + size * 0.12, ground - size * 0.5, x + size * 0.05, ground - size);
  ctx.stroke();
  const topX = x + size * 0.05;
  const topY = ground - size;
  for (let index = 0; index < 5; index += 1) {
    const angle = -Math.PI + (index / 4) * Math.PI;
    ctx.beginPath();
    ctx.ellipse(topX + Math.cos(angle) * size * 0.28, topY + Math.sin(angle) * size * 0.12 + size * 0.06,
      size * 0.32, size * 0.07, angle * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
}

function star(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let index = 0; index < 8; index += 1) {
    const radius = index % 2 === 0 ? r : r * 0.4;
    const angle = (index / 8) * Math.PI * 2 - Math.PI / 2;
    ctx.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
  }
  ctx.closePath();
  ctx.fill();
}

const DRAW: Record<ProfileBackgroundId, (ctx: Ctx) => void> = {
  sunset(ctx) {
    sky(ctx, ["#ff9a5a", "#ffc46b", "#ffe3a1"]);
    ctx.fillStyle = "rgba(255,246,214,0.95)";
    ctx.beginPath();
    ctx.arc(520, 150, 70, 0, Math.PI * 2);
    ctx.fill();
    hill(ctx, "#e08a4c", 170, 18, 2, 0.4);
    hill(ctx, "#a85a32", 196, 14, 3, 1.6);
    acacia(ctx, 130, 186, 120, "#6b3a22");
    acacia(ctx, 640, 196, 80, "#6b3a22");
  },
  meadow(ctx) {
    sky(ctx, ["#7cc8f2", "#bfe6ff"]);
    cloud(ctx, 90, 60, 26);
    cloud(ctx, 430, 46, 20, 0.8);
    hill(ctx, "#8fd16a", 150, 22, 2, 0.8);
    hill(ctx, "#5fb34a", 186, 18, 3, 2.2);
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    for (let index = 0; index < 18; index += 1) {
      ctx.fillRect(30 + index * 40, 200 - (index % 3) * 6, 3, 10);
    }
  },
  night(ctx) {
    sky(ctx, ["#1d2350", "#3b3f84", "#6a5aa8"]);
    ctx.fillStyle = "#fff6d6";
    let seed = 7;
    const random = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    for (let index = 0; index < 34; index += 1) {
      star(ctx, random() * WIDTH, random() * 140, 2 + random() * 4);
    }
    ctx.beginPath();
    ctx.arc(600, 60, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#3b3f84";
    ctx.beginPath();
    ctx.arc(586, 50, 30, 0, Math.PI * 2);
    ctx.fill();
    hill(ctx, "#2a2e5e", 182, 20, 2, 1.2);
    acacia(ctx, 200, 186, 100, "#191c3c");
  },
  dunes(ctx) {
    sky(ctx, ["#ffd98f", "#ffeec4"]);
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.beginPath();
    ctx.arc(140, 70, 40, 0, Math.PI * 2);
    ctx.fill();
    hill(ctx, "#f2c27a", 140, 26, 1.5, 0.2);
    hill(ctx, "#e5a95e", 172, 22, 2.2, 2.5);
    hill(ctx, "#cf8f47", 204, 12, 3, 0.9);
  },
  oasis(ctx) {
    sky(ctx, ["#8fd8e8", "#d8f4ee"]);
    cloud(ctx, 520, 50, 22, 0.85);
    hill(ctx, "#f0cf8e", 160, 10, 2, 0.5);
    ctx.fillStyle = "#3fb8c4";
    ctx.beginPath();
    ctx.ellipse(360, 196, 230, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.fillRect(280, 192, 70, 4);
    ctx.fillRect(400, 200, 50, 4);
    palm(ctx, 110, 196, 140, "#3f8a3a");
    palm(ctx, 620, 192, 120, "#3f8a3a");
  },
  flowers(ctx) {
    sky(ctx, ["#ffb3c8", "#ffe0e8"]);
    cloud(ctx, 300, 56, 22, 0.75);
    hill(ctx, "#7cc860", 160, 16, 2, 1.4);
    const colors = ["#ffffff", "#ffd54a", "#ff7aa2", "#ffa94d"];
    let seed = 3;
    const random = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    for (let index = 0; index < 46; index += 1) {
      const x = random() * WIDTH;
      const y = 175 + random() * 45;
      ctx.fillStyle = colors[index % colors.length];
      for (let petal = 0; petal < 5; petal += 1) {
        const angle = (petal / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(x + Math.cos(angle) * 5, y + Math.sin(angle) * 5, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "#8a4b1f";
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  },
};
