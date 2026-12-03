import { ANIMAL_MARBLE_OPTIONS, type MarbleAppearance } from "./settings";

const ANIMAL_COLORS: Record<string, { light: string; base: string; shadow: string }> = {
  lion: { light: "#f8e8b8", base: "#c39a52", shadow: "#6d4931" },
  cat: { light: "#f4dfc5", base: "#b97858", shadow: "#603f3b" },
  dog: { light: "#eadbc2", base: "#967657", shadow: "#4c4038" },
  rabbit: { light: "#f4e8e7", base: "#c58e9b", shadow: "#6c4658" },
  fox: { light: "#f3dfb8", base: "#bd694b", shadow: "#693c34" },
  panda: { light: "#f2f2e9", base: "#91b7aa", shadow: "#405c57" },
  bear: { light: "#edddc4", base: "#956c50", shadow: "#4e382f" },
};

export function createMarbleArtwork(
  appearance: MarbleAppearance,
  isLion = false,
  customImage?: CanvasImageSource,
) {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 96;
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  context.clearRect(0, 0, 96, 96);

  const animal = appearance.kind === "animal"
    ? appearance.animal
    : "lion";
  const colors = ANIMAL_COLORS[animal] ?? ANIMAL_COLORS.lion;
  context.fillStyle = "rgba(5,10,8,0.34)";
  context.beginPath();
  context.ellipse(49, 82, 31, 8, 0, 0, Math.PI * 2);
  context.fill();
  const gradient = context.createRadialGradient(31, 25, 3, 48, 50, 48);
  gradient.addColorStop(0, colors.light);
  gradient.addColorStop(0.28, colors.base);
  gradient.addColorStop(1, colors.shadow);
  context.fillStyle = gradient;
  context.beginPath();
  context.arc(48, 48, 45, 0, Math.PI * 2);
  context.fill();

  context.save();
  const isCustomArtwork = appearance.kind === "custom" && Boolean(customImage);
  context.beginPath();
  context.arc(48, 48, isCustomArtwork ? 45 : 39, 0, Math.PI * 2);
  context.clip();
  if (isCustomArtwork && customImage) {
    const source = customImage as HTMLImageElement;
    const sourceWidth = source.naturalWidth || (customImage as HTMLCanvasElement).width || 1;
    const sourceHeight = source.naturalHeight || (customImage as HTMLCanvasElement).height || 1;
    const squareSize = Math.min(sourceWidth, sourceHeight);
    const sourceX = (sourceWidth - squareSize) / 2;
    const sourceY = (sourceHeight - squareSize) / 2;
    context.drawImage(customImage, sourceX, sourceY, squareSize, squareSize, 0, 0, 96, 96);
  } else {
    const selected = ANIMAL_MARBLE_OPTIONS.find(({ id }) => id === animal) ?? ANIMAL_MARBLE_OPTIONS[0];
    context.font = "62px 'Segoe UI Emoji','Apple Color Emoji',sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.shadowColor = "rgba(42,43,53,0.24)";
    context.shadowBlur = 3;
    context.shadowOffsetY = 2;
    context.fillText(selected.emoji, 48, 51, 74);
    context.shadowColor = "transparent";
    context.shadowBlur = 0;
    context.shadowOffsetY = 0;
  }
  const shade = context.createLinearGradient(0, 50, 0, 91);
  shade.addColorStop(0, "rgba(20,37,36,0)");
  shade.addColorStop(1, isCustomArtwork ? "rgba(20,37,36,0.06)" : "rgba(20,37,36,0.24)");
  context.fillStyle = shade;
  context.fillRect(0, 0, 96, 96);
  context.restore();

  context.fillStyle = "rgba(255,255,255,0.24)";
  context.beginPath();
  context.ellipse(32, 22, 14, 6, -0.55, 0, Math.PI * 2);
  context.fill();
  context.lineWidth = isLion ? 5 : 2;
  context.strokeStyle = isLion ? "#d9c36c" : "rgba(239,238,218,0.62)";
  context.beginPath();
  context.arc(48, 48, isLion ? 43 : 44, 0, Math.PI * 2);
  context.stroke();
  context.strokeStyle = "rgba(250,249,232,0.34)";
  context.lineWidth = 1;
  context.beginPath();
  context.arc(48, 48, 38, Math.PI * 1.1, Math.PI * 1.9);
  context.stroke();

  if (isLion) {
    context.fillStyle = "#e5d47d";
    context.strokeStyle = "#5a4839";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(63, 12);
    context.lineTo(67, 3);
    context.lineTo(72, 9);
    context.lineTo(78, 2);
    context.lineTo(82, 13);
    context.closePath();
    context.fill();
    context.stroke();
  }
  return canvas;
}

export function marbleAppearanceTextureId(appearance: MarbleAppearance) {
  if (appearance.kind === "animal") return `animal-${appearance.animal}`;
  let hash = 2166136261;
  for (let index = 0; index < appearance.dataUrl.length; index += 1) {
    hash = Math.imul(hash ^ appearance.dataUrl.charCodeAt(index), 16777619);
  }
  return `custom-${(hash >>> 0).toString(36)}`;
}

export function marbleTextureKey(playerIndex: number, appearance: MarbleAppearance, isLion: boolean) {
  return `player-marble-${playerIndex}-${marbleAppearanceTextureId(appearance)}-${isLion ? "lion" : "normal"}`;
}
