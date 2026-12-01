import { supabase } from "./supabaseClient";

export type FriendSummary = {
  friend_id: string;
  display_name: string;
  avatar: string;
  friend_code: string;
  created_at: string;
};

export type IncomingFriendRequest = {
  request_id: number;
  sender_id: string;
  display_name: string;
  avatar: string;
  friend_code: string;
  created_at: string;
};

async function rpc<T>(name: string, args?: Record<string, unknown>) {
  if (!supabase) throw new Error("로그인 연결 설정을 찾을 수 없습니다.");
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}

export function getMyFriendCode() {
  return rpc<string>("get_my_friend_code");
}

export function sendFriendRequest(code: string) {
  return rpc<null>("send_friend_request", { p_friend_code: code.trim().toUpperCase() });
}

export function getIncomingFriendRequests() {
  return rpc<IncomingFriendRequest[]>("list_incoming_friend_requests");
}

export function getFriends() {
  return rpc<FriendSummary[]>("list_friends");
}

export function respondToFriendRequest(requestId: number, accept: boolean) {
  return rpc<null>("respond_to_friend_request", { p_request_id: requestId, p_accept: accept });
}

export function removeFriend(friendId: string) {
  return rpc<null>("remove_friend", { p_friend_id: friendId });
}
