import type { Scene } from "phaser";

/*
 * Lion marble marks: a spiky golden mane drawn around the marble and a crown on top.
 * Both are canvas textures so the 2D board, the 3D board and the scorecards share them.
 */

export const LION_MANE_KEY = "lion-mane";
export const LION_CROWN_KEY = "lion-crown";
/** Share of the mane texture's half-width that is the empty middle (where the marble sits). */
export const LION_MANE_HOLE = 0.55;

const INK = "#3d2314";

export function ensureLionTextures(scene: Scene) {
  if (!scene.textures.exists(LION_MANE_KEY)) scene.textures.addCanvas(LION_MANE_KEY, drawMane());
  if (!scene.textures.exists(LION_CROWN_KEY)) scene.textures.addCanvas(LION_CROWN_KEY, drawCrown());
}

function drawMane() {
  const size = 256;
  const c = size / 2;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const hole = c * LION_MANE_HOLE;
  // Soft warm glow.
  const glow = ctx.createRadialGradient(c, c, hole, c, c, c);
  glow.addColorStop(0, "rgba(255,214,90,0.85)");
  glow.addColorStop(1, "rgba(255,170,40,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  // Spiky mane, two tones.
  const spikes = 16;
  for (let layer = 0; layer < 2; layer += 1) {
    const outer = layer === 0 ? c - 6 : c - 26;
    const offset = layer === 0 ? 0 : Math.PI / spikes;
    ctx.beginPath();
    for (let index = 0; index < spikes * 2; index += 1) {
      const radius = index % 2 === 0 ? outer : hole + 6;
      const angle = offset + (index / (spikes * 2)) * Math.PI * 2;
      ctx.lineTo(c + Math.cos(angle) * radius, c + Math.sin(angle) * radius);
    }
    ctx.closePath();
    ctx.fillStyle = layer === 0 ? "#ff8f1f" : "#ffc93a";
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.lineJoin = "round";
    ctx.strokeStyle = INK;
    ctx.stroke();
  }
  // Clear the middle so the marble shows through.
  ctx.globalCompositeOperation = "destination-out";
  ctx.beginPath();
  ctx.arc(c, c, hole, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = "source-over";
  ctx.lineWidth = 6;
  ctx.strokeStyle = "#ffe48a";
  ctx.beginPath();
  ctx.arc(c, c, hole + 2, 0, Math.PI * 2);
  ctx.stroke();
  return canvas;
}

function drawCrown() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(14, 80);
  ctx.lineTo(8, 26);
  ctx.lineTo(38, 50);
  ctx.lineTo(64, 10);
  ctx.lineTo(90, 50);
  ctx.lineTo(120, 26);
  ctx.lineTo(114, 80);
  ctx.closePath();
  ctx.fillStyle = "#ffc93a";
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.fillStyle = "#fff3b0";
  ctx.fillRect(22, 62, 84, 6);
  ([[8, 26], [64, 10], [120, 26]] as const).forEach(([x, y]) => {
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fillStyle = "#ff5a5f";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.stroke();
  });
  return canvas;
}
