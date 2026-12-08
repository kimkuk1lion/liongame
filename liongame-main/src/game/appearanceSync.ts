import { ANIMAL_MARBLE_OPTIONS, loadMarbleAppearance, loadUploadedImage, saveMarbleAppearance, saveUploadedImage, type MarbleAppearance, type UploadKind } from "./settings";
import { supabase } from "./supabaseClient";

const BUCKET = "marble-appearances";
const OBJECT_NAME = "marble";
const UPLOAD_OBJECTS: Record<UploadKind, string> = { marble: OBJECT_NAME, background: "box-background" };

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
      // The uploaded picture stays in the account so it can be picked again later.
      return !updateError;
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
    if (updateError) return false;
    saveUploadedImage("marble", appearance.dataUrl);
    return true;
  } catch {
    return false;
  }
}

/**
 * The pictures this account has uploaded (marble and profile box background).
 * Falls back to the copy cached on this device when the account cannot be reached.
 */
export async function loadAccountUploads(): Promise<Record<UploadKind, string | null>> {
  const result: Record<UploadKind, string | null> = {
    marble: loadUploadedImage("marble"),
    background: loadUploadedImage("background"),
  };
  if (!supabase) return result;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return result;
    const userId = data.user.id;
    // A picture deleted on another device must not come back from this device's cache.
    const { data: files, error: listError } = await supabase.storage.from(BUCKET).list(userId);
    if (!listError && files) {
      (Object.keys(UPLOAD_OBJECTS) as UploadKind[]).forEach((kind) => {
        if (files.some((file) => file.name === UPLOAD_OBJECTS[kind])) return;
        saveUploadedImage(kind, null);
        result[kind] = null;
      });
    }
    await Promise.all((Object.keys(UPLOAD_OBJECTS) as UploadKind[]).filter((kind) => result[kind] !== null || listError).map(async (kind) => {
      const { data: image, error: downloadError } = await supabase!.storage.from(BUCKET).download(`${userId}/${UPLOAD_OBJECTS[kind]}`);
      if (downloadError || !image) return;
      const dataUrl = await blobToDataUrl(image);
      saveUploadedImage(kind, dataUrl);
      result[kind] = dataUrl;
    }));
  } catch {
    // Keep the cached copies.
  }
  return result;
}

/** Keeps an uploaded profile box background in the account. Null when signed out. */
export async function saveAccountBackgroundUpload(dataUrl: string): Promise<boolean | null> {
  saveUploadedImage("background", dataUrl);
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    const image = await (await fetch(dataUrl)).blob();
    if (image.size > 200 * 1024) return false;
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(`${data.user.id}/${UPLOAD_OBJECTS.background}`, image, {
      contentType: image.type,
      upsert: true,
      cacheControl: "3600",
    });
    return !uploadError;
  } catch {
    return false;
  }
}

/**
 * Deletes an uploaded picture from this device and from the account's storage.
 * A deleted marble photo is also cleared from the account's marble choice.
 * Null when signed out, true when the account copy is gone, false on a sync failure.
 */
export async function deleteAccountUpload(kind: UploadKind): Promise<boolean | null> {
  saveUploadedImage(kind, null);
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    const { error: removeError } = await supabase.storage.from(BUCKET).remove([`${data.user.id}/${UPLOAD_OBJECTS[kind]}`]);
    if (removeError) return false;
    if (kind === "marble" && (data.user.user_metadata?.marble_appearance as SavedAppearance | undefined)?.kind === "custom") {
      const { error: updateError } = await supabase.auth.updateUser({
        data: { marble_appearance: { kind: "animal", animal: ANIMAL_MARBLE_OPTIONS[0].id } },
      });
      if (updateError) return false;
    }
    return true;
  } catch {
    return false;
  }
}
