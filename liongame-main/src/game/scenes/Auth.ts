import { Scene } from "phaser";
import { GAME_WINDOW_HEIGHT, GAME_WINDOW_WIDTH } from "../../constants";
import { playSoundEffect } from "../audio";
import { setGuestMode, isGuestMode, supabase } from "../supabaseClient";
import { loadAccountMarbleAppearance } from "../appearanceSync";
import { addGameText } from "../uiText";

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
    this.add.rectangle(0, 0, GAME_WINDOW_WIDTH, GAME_WINDOW_HEIGHT, 0xeaf2ee).setOrigin(0);
    this.add.rectangle(0, 0, GAME_WINDOW_WIDTH, 710, 0xf7fbf8).setOrigin(0);
    const decor = this.add.graphics();
    decor.lineStyle(2, 0xb6d9d4, 1).lineBetween(72, 710, GAME_WINDOW_WIDTH - 72, 710);
    const mark = this.add.graphics();
    mark.lineStyle(5, 0x345640, 0.92).lineBetween(GAME_WINDOW_WIDTH / 2 - 42, 320, GAME_WINDOW_WIDTH / 2 + 20, 320);
    mark.lineStyle(3, 0x879588, 0.8).strokeCircle(GAME_WINDOW_WIDTH / 2 + 30, 320, 19);
    mark.fillStyle(0x345640, 1).fillCircle(GAME_WINDOW_WIDTH / 2 - 42, 320, 8);
    addGameText(this, GAME_WINDOW_WIDTH / 2, 440, "사자 구슬 게임", {
      color: "#25352d", fontSize: 42, fontStyle: "bold",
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
      "box-sizing:border-box", "width:min(520px,90vw)", "padding:34px 38px 30px",
      "border:2px solid #bfd9ce", "border-radius:22px", "background:#f7fcf9",
      "box-shadow:0 6px 0 #d5e5dc,0 18px 42px rgba(30,73,61,.14)", "color:#23483d",
      "font-family:'Gowun Dodum','Trebuchet MS','Malgun Gothic',sans-serif", "text-align:center", "line-height:1.55",
    ].join(";");
    panel.innerHTML = `
      <div style="font-size:24px;font-weight:600;margin-bottom:8px">로그인</div>
      <div style="font-size:14px;color:#648077;margin-bottom:22px">기록을 계정에 저장</div>
      <form id="email-form" style="margin:0">
        <input id="email" type="email" autocomplete="email" placeholder="이메일 주소" required
          style="box-sizing:border-box;width:100%;height:52px;padding:0 15px;margin:0 0 10px;border:2px solid #d2e2dc;border-radius:11px;background:#eff7f3;font-size:16px;color:#23483d;outline-color:#1cba7a">
        <input id="password" type="password" autocomplete="current-password" placeholder="비밀번호 (6자 이상)" minlength="6" required
          style="box-sizing:border-box;width:100%;height:52px;padding:0 15px;margin:0 0 13px;border:2px solid #d2e2dc;border-radius:11px;background:#eff7f3;font-size:16px;color:#23483d;outline-color:#1cba7a">
        <button id="email-login" type="submit" style="width:100%;height:52px;border:2px solid #08a969;border-radius:12px;background:linear-gradient(180deg,#34d796,#16bb79);box-shadow:0 4px 0 #087d56;color:#ffffff;font-weight:700;font-size:16px;cursor:pointer">이메일 로그인</button>
        <button id="email-signup" type="button" style="width:100%;height:48px;margin-top:10px;border:2px solid #d0dce2;border-radius:12px;background:linear-gradient(180deg,#ffffff,#e7eef0);box-shadow:0 3px 0 #c3d1d6;color:#31576b;font-weight:700;font-size:15px;cursor:pointer">회원가입</button>
      </form>
      <div style="display:flex;align-items:center;gap:12px;margin:20px 0;color:#7f9890;font-size:12px"><span style="height:2px;background:#d7e6df;flex:1"></span>또는<span style="height:2px;background:#d7e6df;flex:1"></span></div>
      <button id="google-login" type="button" style="width:100%;height:50px;border:2px solid #d0dce2;border-radius:12px;background:linear-gradient(180deg,#ffffff,#edf3f4);box-shadow:0 3px 0 #c3d1d6;color:#31576b;font-weight:700;font-size:15px;cursor:pointer">Google 로그인</button>
      <button id="guest-play" type="button" style="width:100%;height:48px;margin-top:18px;border:2px solid #d2e2dc;border-radius:12px;background:linear-gradient(180deg,#f3faf6,#e4f0ea);box-shadow:0 3px 0 #c8dcd1;color:#315b54;font-weight:700;font-size:15px;cursor:pointer">게스트 플레이</button>
      <div id="auth-message" role="status" style="min-height:22px;margin-top:13px;color:#a45f4e;font-size:13px;line-height:1.5"></div>
      <div style="margin-top:7px;color:#73786f;font-size:11px">게스트 기록은 계정에 저장되지 않아요</div>
    `;
    this.add.dom(GAME_WINDOW_WIDTH / 2, 1005, panel).setOrigin(0.5).setDepth(10);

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
