import { Scene } from "phaser";
import { GAME_WINDOW_HEIGHT, GAME_WINDOW_WIDTH } from "../../constants";
import { playSoundEffect } from "../audio";
import { setGuestMode, isGuestMode, supabase } from "../supabaseClient";
import { loadAccountMarbleAppearance } from "../appearanceSync";
import { addGameText } from "../uiText";
import { scaleDomOverlay } from "../uiKit";

type AuthLaunchData = { forceLogin?: boolean };

export class Auth extends Scene {
  private forceLogin = false;
  private busy = false;

  constructor() {
    super("Auth");
  }

  init(data: AuthLaunchData = {}) {
    this.forceLogin = data.forceLogin ?? false;
    this.busy = false;
  }

  async create() {
    this.add.rectangle(0, 0, GAME_WINDOW_WIDTH, GAME_WINDOW_HEIGHT, 0xf0f1e9).setOrigin(0);
    this.add.rectangle(0, 0, GAME_WINDOW_WIDTH, 710, 0xfaf9f3).setOrigin(0);
    const decor = this.add.graphics();
    decor.lineStyle(2, 0xd9ddd5, 1).lineBetween(72, 710, GAME_WINDOW_WIDTH - 72, 710);
    const mark = this.add.graphics();
    mark.lineStyle(5, 0x315f4b, 0.92).lineBetween(GAME_WINDOW_WIDTH / 2 - 42, 320, GAME_WINDOW_WIDTH / 2 + 20, 320);
    mark.lineStyle(3, 0x758078, 0.8).strokeCircle(GAME_WINDOW_WIDTH / 2 + 30, 320, 19);
    mark.fillStyle(0x315f4b, 1).fillCircle(GAME_WINDOW_WIDTH / 2 - 42, 320, 8);
    addGameText(this, GAME_WINDOW_WIDTH / 2, 440, "사자 구슬 게임", {
      color: "#26352f", fontSize: 42, fontStyle: "bold",
    }).setOrigin(0.5);
    if (!this.forceLogin) {
      try {
        const { data } = await supabase?.auth.getSession() ?? { data: { session: null } };
        if (data.session?.user) {
          setGuestMode(false);
          await loadAccountMarbleAppearance();
          this.scene.start("Lobby");
          return;
        }
      } catch {
        // Authentication can still be bypassed with guest play.
      }
      if (isGuestMode()) {
        this.scene.start("Lobby");
        return;
      }
    }
    this.showLoginPanel();
  }

  private showLoginPanel() {
    const panel = document.createElement("div");
    panel.style.cssText = [
      "box-sizing:border-box", "width:min(520px,90vw)", "padding:32px 36px 28px",
      "border:1px solid #d9ddd5", "border-radius:22px", "background:#fffdf8",
      "box-shadow:0 12px 34px rgba(38,53,47,.12)", "color:#26352f",
      "font-family:'Gowun Dodum','Trebuchet MS','Malgun Gothic',sans-serif", "text-align:center", "line-height:1.55",
    ].join(";");
    panel.innerHTML = `
      <div style="font-size:25px;font-weight:700;margin-bottom:7px">로그인</div>
      <div style="font-size:14px;color:#758078;margin-bottom:20px">기록을 계정에 저장하고 이어서 플레이하세요</div>
      <form id="email-form" style="margin:0;text-align:left">
        <label for="email" style="display:block;margin:0 0 5px;font-size:13px;font-weight:700">이메일</label>
        <input id="email" type="email" autocomplete="email" placeholder="이메일 주소" required
          style="box-sizing:border-box;width:100%;height:52px;padding:0 15px;margin:0 0 10px;border:1px solid #cfd5cc;border-radius:12px;background:#f4f3ed;font-size:16px;color:#26352f;outline-color:#315f4b">
        <label for="password" style="display:block;margin:0 0 5px;font-size:13px;font-weight:700">비밀번호</label>
        <input id="password" type="password" autocomplete="current-password" placeholder="비밀번호 (6자 이상)" minlength="6" required
          style="box-sizing:border-box;width:100%;height:52px;padding:0 15px;margin:0 0 13px;border:1px solid #cfd5cc;border-radius:12px;background:#f4f3ed;font-size:16px;color:#26352f;outline-color:#315f4b">
        <button id="email-login" type="submit" style="width:100%;height:52px;border:1px solid #244b3b;border-radius:12px;background:#315f4b;color:#fffdf8;font-weight:700;font-size:16px;cursor:pointer">이메일 로그인</button>
        <button id="email-signup" type="button" style="display:block;margin:10px auto 0;padding:7px 12px;border:0;background:transparent;color:#315f4b;font-weight:700;font-size:14px;text-decoration:underline;cursor:pointer">이메일 회원가입</button>
      </form>
      <div style="display:flex;align-items:center;gap:12px;margin:18px 0;color:#758078;font-size:12px"><span style="height:1px;background:#d9ddd5;flex:1"></span>또는<span style="height:1px;background:#d9ddd5;flex:1"></span></div>
      <button id="google-login" type="button" style="width:100%;height:50px;border:1px solid #cfd5cc;border-radius:12px;background:#fffdf8;color:#26352f;font-weight:700;font-size:15px;cursor:pointer">Google 로그인</button>
      <button id="guest-play" type="button" style="width:100%;height:50px;margin-top:12px;border:1px solid #c69c3e;border-radius:12px;background:#e4b64f;color:#26352f;font-weight:700;font-size:15px;cursor:pointer">게스트로 플레이</button>
      <div id="auth-message" role="status" style="min-height:22px;margin-top:12px;color:#a84b3a;font-size:13px;line-height:1.5"></div>
      <div style="margin-top:7px;color:#758078;font-size:12px">게스트 기록은 계정에 저장되지 않습니다</div>
    `;
    scaleDomOverlay(this, this.add.dom(GAME_WINDOW_WIDTH / 2, 1005, panel).setOrigin(0.5).setDepth(10));

    const byId = <T extends HTMLElement>(id: string) => panel.querySelector<T>(`#${id}`)!;
    const email = byId<HTMLInputElement>("email");
    const password = byId<HTMLInputElement>("password");
    const message = byId<HTMLDivElement>("auth-message");
    const form = byId<HTMLFormElement>("email-form");
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.signIn(email.value.trim(), password.value, message);
    });
    byId("email-signup").addEventListener("click", () => {
      void this.signUp(email.value.trim(), password.value, message);
    });
    byId("google-login").addEventListener("click", () => void this.signInWithGoogle(message));
    byId("guest-play").addEventListener("click", () => {
      playSoundEffect("ui");
      setGuestMode(true);
      this.scene.start("Lobby");
    });
  }

  private async signIn(email: string, password: string, message: HTMLElement) {
    if (!this.beginRequest(message)) return;
    if (!email || !password) return this.finishRequest(message, "이메일과 비밀번호를 입력해 주세요.");
    if (!supabase) return this.finishRequest(message, "로그인 연결 설정이 없습니다. 게스트로 플레이할 수 있습니다.");
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) return this.finishRequest(message, "이메일 또는 비밀번호를 확인해 주세요.");
      setGuestMode(false);
      await loadAccountMarbleAppearance();
      playSoundEffect("ui");
      this.scene.start("Lobby");
    } catch {
      this.finishRequest(message, "로그인 연결에 실패했습니다. 인터넷 연결을 확인해 주세요.");
    }
  }

  private async signUp(email: string, password: string, message: HTMLElement) {
    if (!this.beginRequest(message)) return;
    if (!email.includes("@")) return this.finishRequest(message, "올바른 이메일 주소를 입력해 주세요.");
    if (!supabase) return this.finishRequest(message, "가입 연결 설정이 없습니다. 게스트로 플레이할 수 있습니다.");
    if (password.length < 6) return this.finishRequest(message, "비밀번호는 6자 이상 입력해 주세요.");
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: `${window.location.origin}${window.location.pathname}` },
      });
      if (error) return this.finishRequest(message, "가입에 실패했습니다. 이메일과 비밀번호를 확인해 주세요.");
      if (!data.session) {
        return this.finishRequest(message, "가입 확인 이메일을 보냈습니다. 메일의 확인 링크를 누른 뒤 로그인해 주세요.");
      }
      setGuestMode(false);
      await loadAccountMarbleAppearance();
      this.scene.start("Lobby");
    } catch {
      this.finishRequest(message, "가입 연결에 실패했습니다. 인터넷 연결을 확인해 주세요.");
    }
  }

  private async signInWithGoogle(message: HTMLElement) {
    if (!this.beginRequest(message)) return;
    if (!supabase) return this.finishRequest(message, "로그인 연결 설정이 없습니다. 게스트로 플레이할 수 있습니다.");
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}${window.location.pathname}` },
      });
      if (error) this.finishRequest(message, "Google 로그인을 시작하지 못했습니다. Supabase 제공자 설정을 확인해 주세요.");
    } catch {
      this.finishRequest(message, "Google 로그인 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.");
    }
  }

  private beginRequest(message: HTMLElement) {
    if (this.busy) return false;
    this.busy = true;
    message.textContent = "처리 중입니다…";
    return true;
  }

  private finishRequest(message: HTMLElement, text: string) {
    this.busy = false;
    message.textContent = text;
  }
}
