import { ANIMAL_MARBLE_OPTIONS } from "./settings";
import { supabase } from "./supabaseClient";

export type PlayerProfile = {
  name: string;
  avatar: string;
};

const DEFAULT_AVATAR = "🦁";
const MAX_NAME_LENGTH = 16;

export function getPlayerProfile(user: { email?: string; user_metadata?: Record<string, unknown> }): PlayerProfile {
  const metadata = user.user_metadata ?? {};
  const savedName = typeof metadata.player_name === "string" ? metadata.player_name.trim() : "";
  const name = savedName.slice(0, MAX_NAME_LENGTH) || "플레이어";
  const savedAvatar = typeof metadata.player_avatar === "string" ? metadata.player_avatar : "";
  const avatar = ANIMAL_MARBLE_OPTIONS.some((animal) => animal.emoji === savedAvatar) ? savedAvatar : DEFAULT_AVATAR;
  return { name, avatar };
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
    const { error } = await supabase.auth.updateUser({ data: { player_name: name, player_avatar: avatar } });
    return !error;
  } catch {
    return false;
  }
}
