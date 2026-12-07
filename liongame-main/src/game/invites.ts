import type { RealtimeChannel } from "@supabase/supabase-js";
import type { OnlineRoomSettings } from "./online";
import { createId } from "./online";
import { supabase } from "./supabaseClient";

/*
 * Room invites between friends.
 * Every signed-in player listens on a personal Realtime topic named after their account id.
 * Only friends see that id (it comes from list_friends), and the invited player also checks
 * that the sender is on their own friend list before showing anything.
 * The invite carries the room password, so a friend can join a locked room without typing it.
 */

export type RoomInvite = {
  inviteId: string;
  roomCode: string;
  title: string;
  hasPassword: boolean;
  settings?: OnlineRoomSettings;
  password: string;
  fromUserId: string;
  fromName: string;
  fromAvatar: string;
  sentAt: number;
};

/** What the invited player's game answered: it showed the popup, or they were busy in a game or another room. */
export type InviteDelivery = "shown" | "busy" | "no-answer";

type InviteReply = { inviteId: string; status: "shown" | "busy" };

const INVITE_MAX_AGE_MS = 2 * 60 * 1000;
const REPLY_WAIT_MS = 2500;

function inviteTopic(userId: string) {
  return `lion-invite:${userId}`;
}

function isInvite(value: unknown): value is RoomInvite {
  if (!value || typeof value !== "object") return false;
  const invite = value as Partial<RoomInvite>;
  return typeof invite.inviteId === "string"
    && typeof invite.roomCode === "string" && /^[A-HJ-NP-Z2-9]{8}$/.test(invite.roomCode)
    && typeof invite.title === "string" && invite.title.length <= 40
    && typeof invite.hasPassword === "boolean"
    && typeof invite.password === "string" && invite.password.length <= 64
    && typeof invite.fromUserId === "string"
    && typeof invite.fromName === "string"
    && typeof invite.fromAvatar === "string"
    && typeof invite.sentAt === "number";
}

function subscribe(channel: RealtimeChannel) {
  return new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error("초대 연결 시간이 초과됐습니다.")), 8000);
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        window.clearTimeout(timeout);
        resolve();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        window.clearTimeout(timeout);
        reject(new Error("초대를 보내지 못했습니다."));
      }
    });
  });
}

/** Listens for invites sent to the signed-in player while the game is open. */
export class InviteInbox {
  private channel: RealtimeChannel | null = null;

  constructor(
    readonly userId: string,
    /** Returns whether the popup was shown (false when the player is busy). */
    private readonly onInvite: (invite: RoomInvite) => boolean,
  ) {}

  async connect() {
    if (!supabase || this.channel) return;
    const channel = supabase.channel(inviteTopic(this.userId), {
      config: { broadcast: { self: false, ack: true }, private: false },
    });
    this.channel = channel;
    channel.on("broadcast", { event: "room-invite" }, ({ payload }) => {
      if (!isInvite(payload)) return;
      if (Math.abs(Date.now() - payload.sentAt) > INVITE_MAX_AGE_MS) return;
      const shown = this.onInvite(payload);
      const reply: InviteReply = { inviteId: payload.inviteId, status: shown ? "shown" : "busy" };
      void channel.send({ type: "broadcast", event: "invite-reply", payload: reply });
    });
    try {
      await subscribe(channel);
    } catch {
      await this.disconnect();
    }
  }

  async disconnect() {
    const channel = this.channel;
    this.channel = null;
    if (channel && supabase) await supabase.removeChannel(channel);
  }
}

/** Sends one invite and waits briefly for the friend's game to say it arrived. */
export async function sendRoomInvite(toUserId: string, invite: Omit<RoomInvite, "inviteId" | "sentAt">): Promise<InviteDelivery> {
  if (!supabase) throw new Error("온라인 연결 설정을 찾을 수 없습니다.");
  const client = supabase;
  const full: RoomInvite = { ...invite, inviteId: createId(), sentAt: Date.now() };
  const channel = client.channel(`${inviteTopic(toUserId)}`, {
    config: { broadcast: { self: false, ack: true }, private: false },
  });
  let replied: ((status: InviteDelivery) => void) | null = null;
  const reply = new Promise<InviteDelivery>((resolve) => { replied = resolve; });
  channel.on("broadcast", { event: "invite-reply" }, ({ payload }) => {
    const answer = payload as Partial<InviteReply>;
    if (answer?.inviteId !== full.inviteId) return;
    replied?.(answer.status === "busy" ? "busy" : "shown");
  });
  try {
    await subscribe(channel);
    const result = await channel.send({ type: "broadcast", event: "room-invite", payload: full });
    if (result !== "ok") throw new Error("초대를 보내지 못했습니다.");
    const timeout = new Promise<InviteDelivery>((resolve) => window.setTimeout(() => resolve("no-answer"), REPLY_WAIT_MS));
    return await Promise.race([reply, timeout]);
  } finally {
    void client.removeChannel(channel);
  }
}
