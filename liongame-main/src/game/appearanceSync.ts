import { ANIMAL_MARBLE_OPTIONS, loadMarbleAppearance, saveMarbleAppearance, type MarbleAppearance } from "./settings";
import { supabase } from "./supabaseClient";

const BUCKET = "marble-appearances";
const OBJECT_NAME = "marble";

type SavedAppearance =
  | { kind: "animal"; animal: string }
  | { kind: "custom"; objectPath: string };

function isAnimalId(value: unknown): value is Extract<MarbleAppearance, { kind: "animal" }>['animal'] {
  return typeof value === "string" && ANIMAL_MARBLE_OPTIONS.some((animal) => animal.id === value);
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("이미지를 읽지 못했습니다."));
    reader.onerror = () => reject(new Error("이미지를 읽지 못했습니다."));
    reader.readAsDataURL(blob);
  });
}

export async function loadAccountMarbleAppearance() {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    const saved = data.user.user_metadata?.marble_appearance as SavedAppearance | undefined;
    if (!saved) {
      const localAppearance = loadMarbleAppearance();
      await saveAccountMarbleAppearance(localAppearance);
      return localAppearance;
    }
    if (saved?.kind === "animal" && isAnimalId(saved.animal)) {
      const appearance = { kind: "animal" as const, animal: saved.animal };
      saveMarbleAppearance(appearance);
      return appearance;
    }
    if (saved?.kind !== "custom" || saved.objectPath !== `${data.user.id}/${OBJECT_NAME}`) return null;
    const { data: image, error: downloadError } = await supabase.storage.from(BUCKET).download(saved.objectPath);
    if (downloadError || !image) return null;
    const dataUrl = await blobToDataUrl(image);
    const appearance = { kind: "custom" as const, dataUrl };
    if (!saveMarbleAppearance(appearance)) return null;
    return appearance;
  } catch {
    return null;
  }
}

/** Returns null when the player is not signed in, true when synced, and false on a sync failure. */
export async function saveAccountMarbleAppearance(appearance: MarbleAppearance): Promise<boolean | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    const objectPath = `${data.user.id}/${OBJECT_NAME}`;
    if (appearance.kind === "animal") {
      const { error: updateError } = await supabase.auth.updateUser({
        data: { marble_appearance: { kind: "animal", animal: appearance.animal } },
      });
      if (updateError) return false;
      await supabase.storage.from(BUCKET).remove([objectPath]);
      return true;
    }

    const response = await fetch(appearance.dataUrl);
    const image = await response.blob();
    if (image.size > 200 * 1024) return false;
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(objectPath, image, {
      contentType: image.type,
      upsert: true,
      cacheControl: "3600",
    });
    if (uploadError) return false;
    const { error: updateError } = await supabase.auth.updateUser({
      data: { marble_appearance: { kind: "custom", objectPath } },
    });
    if (updateError) {
      await supabase.storage.from(BUCKET).remove([objectPath]);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
