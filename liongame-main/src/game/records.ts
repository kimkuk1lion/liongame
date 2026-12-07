import { supabase } from "./supabaseClient";

export type PlayerRecords = {
  gamesPlayed: number;
  wins: number;
  bestScore: number;
};

const EMPTY_RECORDS: PlayerRecords = { gamesPlayed: 0, wins: 0, bestScore: 0 };

export function parseRecords(value: unknown): PlayerRecords {
  if (!value || typeof value !== "object") return { ...EMPTY_RECORDS };
  const record = value as Partial<PlayerRecords>;
  const gamesPlayed = integerOrZero(record.gamesPlayed);
  return {
    gamesPlayed,
    wins: Math.min(gamesPlayed, integerOrZero(record.wins)),
    bestScore: integerOrZero(record.bestScore),
  };
}

function integerOrZero(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

export async function loadPlayerRecords() {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    return parseRecords(data.user.user_metadata?.player_records);
  } catch {
    return null;
  }
}

export async function recordAccountGame(score: number, won: boolean) {
  if (!supabase) return false;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return false;
    const previous = parseRecords(data.user.user_metadata?.player_records);
    const records: PlayerRecords = {
      gamesPlayed: previous.gamesPlayed + 1,
      wins: previous.wins + (won ? 1 : 0),
      bestScore: Math.max(previous.bestScore, integerOrZero(score)),
    };
    const result = await supabase.auth.updateUser({ data: { player_records: records } });
    return !result.error;
  } catch {
    return false;
  }
}

