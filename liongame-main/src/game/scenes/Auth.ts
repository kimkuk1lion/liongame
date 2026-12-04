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
    this.add.rectangle(0, 0, GAME_WINDOW_WIDTH, GAME_WINDOW_HEIGHT, 0xf2ca36).setOrigin(0);
    const court = this.add.graphics();
    court.fillStyle(0x231f1a, 0.12).fillRoundedRect(204, 372, 672, 236, 22);
    court.fillStyle(0xfffae9, 1).fillRoundedRect(196, 360, 672, 236, 22);
    court.lineStyle(5, 0x211e19, 1).strokeRoundedRect(196, 360, 672, 236, 22);
    court.lineStyle(3, 0x211e19, 0.82).lineBetween(GAME_WINDOW_WIDTH / 2, 374, GAME_WINDOW_WIDTH / 2, 582);
    court.lineStyle(2, 0x211e19, 0.34).strokeCircle(GAME_WINDOW_WIDTH / 2, 478, 70);
    court.fillStyle(0x211e19, 1).fillCircle(282, 478, 19).fillCircle(798, 478, 19);
    court.lineStyle(3, 0xfffae9, 1).strokeCircle(282, 478, 24).strokeCircle(798, 478, 24);
    court.fillStyle(0xd54e36, 1).fillCircle(GAME_WINDOW_WIDTH / 2, 478, 31);
    court.lineStyle(4, 0x211e19, 1).strokeCircle(GAME_WINDOW_WIDTH / 2, 478, 31);
    addGameText(this, GAME_WINDOW_WIDTH / 2, 206, "사자구슬게임", {
      color: "#211e19", fontSize: 52, fontStyle: "bold",
    }).setOrigin(0.5);
    addGameText(this, GAME_WINDOW_WIDTH / 2, 270, "한 번의 샷으로 승부하세요", {
      color: "#39342b", fontSize: 18,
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
      "box-sizing:border-box", "width:min(500px,90vw)", "padding:28px 32px 24px",
      "border:3px solid #211e19", "border-radius:20px", "background:#fffaf0",
      "box-shadow:7px 7px 0 #211e19", "color:#211e19",
      "font-family:'Gowun Dodum','Trebuchet MS','Malgun Gothic',sans-serif", "text-align:center", "line-height:1.45",
    ].join(";");
    panel.innerHTML = `
      <div style="font-size:26px;font-weight:700;margin-bottom:5px">계정으로 이어하기</div>
      <div style="font-size:14px;color:#665d4a;margin-bottom:18px">계정에 저장하거나 게스트로 시작하세요</div>
      <form id="email-form" style="margin:0;text-align:left">
        <label for="email" style="display:block;font-size:13px;font-weight:700;margin:0 0 5px">이메일</label>
        <input id="email" type="email" autocomplete="email" placeholder="이메일 주소" aria-label="이메일 주소" required
          style="box-sizing:border-box;width:100%;height:48px;padding:0 13px;margin:0 0 12px;border:2px solid #211e19;border-radius:10px;background:#ffffff;font-size:16px;color:#211e19;outline-color:#d54e36">
        <label for="password" style="display:block;font-size:13px;font-weight:700;margin:0 0 5px">비밀번호</label>
        <input id="password" type="password" autocomplete="current-password" placeholder="6자 이상" aria-label="비밀번호" minlength="6" required
          style="box-sizing:border-box;width:100%;height:48px;padding:0 13px;margin:0 0 12px;border:2px solid #211e19;border-radius:10px;background:#ffffff;font-size:16px;color:#211e19;outline-color:#d54e36">
        <button id="email-login" type="submit" style="width:100%;height:50px;border:2px solid #211e19;border-radius:10px;background:#211e19;color:#fffaf0;font-weight:700;font-size:16px;cursor:pointer">이메일 로그인</button>
        <button id="email-signup" type="button" style="display:block;margin:8px auto 0;padding:4px 10px;border:0;background:transparent;color:#211e19;font-weight:700;font-size:14px;text-decoration:underline;cursor:pointer">이메일 회원가입</button>
      </form>
      <div style="display:flex;align-items:center;gap:12px;margin:10px 0;color:#665d4a;font-size:12px"><span style="height:1px;background:#cfc6b3;flex:1"></span>또는<span style="height:1px;background:#cfc6b3;flex:1"></span></div>
      <button id="google-login" type="button" style="width:100%;height:48px;border:2px solid #211e19;border-radius:10px;background:#fffaf0;color:#211e19;font-weight:700;font-size:15px;cursor:pointer">Google로 계속</button>
      <button id="guest-play" type="button" style="width:100%;height:48px;margin-top:10px;border:2px solid #211e19;border-radius:10px;background:#f2ca36;color:#211e19;font-weight:700;font-size:15px;cursor:pointer">게스트로 플레이</button>
      <div id="auth-message" role="status" style="min-height:20px;margin-top:8px;color:#8d3426;font-size:13px;line-height:1.45"></div>
      <div style="margin-top:2px;color:#665d4a;font-size:12px">게스트 기록은 계정에 저장되지 않습니다</div>
    `;
    this.add.dom(GAME_WINDOW_WIDTH / 2, 1040, panel).setOrigin(0.5).setDepth(10);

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
