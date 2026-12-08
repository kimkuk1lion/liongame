import { ANIMAL_MARBLE_OPTIONS, loadPlayerBoxBackgroundImage, savePlayerBoxBackgroundImage, savePlayerBoxImage } from "./settings";
import { supabase } from "./supabaseClient";
import { isPresetBackground } from "./profileBackgrounds";

export type PlayerProfile = {
  name: string;
  avatar: string;
  boxImage?: string;
  boxBackgroundImage?: string;
};

const DEFAULT_AVATAR = "🦁";
const MAX_NAME_LENGTH = 16;

export function getPlayerProfile(user: { email?: string; user_metadata?: Record<string, unknown> }): PlayerProfile {
  const metadata = user.user_metadata ?? {};
  const savedName = typeof metadata.player_name === "string" ? metadata.player_name.trim() : "";
  const name = savedName.slice(0, MAX_NAME_LENGTH) || "플레이어";
  const savedAvatar = typeof metadata.player_avatar === "string" ? metadata.player_avatar : "";
  const avatar = ANIMAL_MARBLE_OPTIONS.some((animal) => animal.emoji === savedAvatar) ? savedAvatar : DEFAULT_AVATAR;
  const savedBoxImage = typeof metadata.player_box_image === "string" && isPlayerBoxImage(metadata.player_box_image)
    ? metadata.player_box_image
    : undefined;
  const savedBoxBackgroundImage = typeof metadata.player_box_background_image === "string" && isPlayerBoxImage(metadata.player_box_background_image)
    ? metadata.player_box_background_image
    : undefined;
  if (savedBoxImage) savePlayerBoxImage(savedBoxImage);
  if (savedBoxBackgroundImage) savePlayerBoxBackgroundImage(savedBoxBackgroundImage);
  // The account chose no background (e.g. the uploaded photo was deleted on another device):
  // drop an uploaded photo still cached here so it does not come back.
  else if (metadata.player_box_background_image === null && loadPlayerBoxBackgroundImage()?.startsWith("data:image/")) {
    savePlayerBoxBackgroundImage(null);
  }
  return { name, avatar, boxImage: savedBoxImage, boxBackgroundImage: savedBoxBackgroundImage };
}

export async function loadSignedInPlayerProfile() {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    return getPlayerProfile(data.user);
  } catch {
    return null;
  }
}

export async function saveSignedInPlayerProfile(profile: PlayerProfile) {
  if (!supabase) return false;
  const name = profile.name.trim().slice(0, MAX_NAME_LENGTH);
  if (!name) return false;
  const avatar = ANIMAL_MARBLE_OPTIONS.some((animal) => animal.emoji === profile.avatar)
    ? profile.avatar
    : DEFAULT_AVATAR;
  try {
    const boxImage = profile.boxImage && isPlayerBoxImage(profile.boxImage) ? profile.boxImage : null;
    const { error } = await supabase.auth.updateUser({
      data: {
        player_name: name,
        player_avatar: avatar,
        player_box_image: boxImage,
        player_box_background_image: profile.boxBackgroundImage && isPlayerBoxImage(profile.boxBackgroundImage)
          ? profile.boxBackgroundImage
          : null,
      },
    });
    return !error;
  } catch {
    return false;
  }
}

function isPlayerBoxImage(value: string) {
  return isPresetBackground(value) || /^data:image\/(png|jpeg|webp);base64,/i.test(value) && value.length <= 150_000;
}
