import { Scene } from "phaser";
import { GAME_WINDOW_WIDTH } from "../../constants";
import { centerStage, stageFromClient, visibleStage } from "../stage";
import { playSoundEffect } from "../audio";
import { setGuestMode, setSignedIn, isGuestMode, supabase } from "../supabaseClient";
import { loadAccountMarbleAppearance } from "../appearanceSync";
import { attachViewportOverlay, drawSavannaBackdrop } from "../uiKit";
import { addLogo, addMascot } from "../brand";

type AuthLaunchData = { forceLogin?: boolean };

export class Auth extends Scene {
  private forceLogin = false;
  private busy = false;
  private brand?: Phaser.GameObjects.Container;
  private panel?: HTMLElement;

  constructor() {
    super("Auth");
  }

  init(data: AuthLaunchData = {}) {
    this.forceLogin = data.forceLogin ?? false;
    this.busy = false;
    this.panel = undefined;
  }

  async create() {
    drawSavannaBackdrop(this, { sunY: 330 });
    // Mascot + wordmark as one block (local y 0 = top of the block, 560 tall),
    // so it can be fitted into whatever space the login card leaves above it.
    const brand = this.add.container(GAME_WINDOW_WIDTH / 2, 0);
    const mascot = addMascot(this, 0, 130, 230, { kind: "animal", animal: "lion" });
    brand.add([mascot.shadow, mascot.marble, ...addLogo(this, 0, 390, { subtitle: "당기고, 놓고, 홀인!" })]);
    this.brand = brand;
    centerStage(this, () => this.layoutBrand());
    if (!this.forceLogin) {
      try {
        const { data } = await supabase?.auth.getSession() ?? { data: { session: null } };
        if (data.session?.user) {
          setGuestMode(false);
          setSignedIn(true);
          await loadAccountMarbleAppearance();
          this.scene.start("Lobby");
          return;
        }
      } catch {
        // Authentication can still be bypassed with guest play.
      }
      if (isGuestMode()) {
        setSignedIn(false);
        this.scene.start("Lobby");
        return;
      }
    }
    this.showLoginPanel();
  }

  private showLoginPanel() {
    const panel = document.createElement("div");
    panel.className = "lg-card lg-auth";
    panel.innerHTML = `
      <form id="email-form">
        <label class="lg-label" for="email">이메일</label>
        <input class="lg-input" id="email" type="email" autocomplete="email" placeholder="you@example.com" required>
        <label class="lg-label" for="password">비밀번호</label>
        <input class="lg-input" id="password" type="password" autocomplete="current-password" placeholder="6자 이상" minlength="6" required>
        <button class="lg-btn lg-btn-primary" id="email-login" type="submit">이메일 로그인</button>
        <button class="lg-link" id="email-signup" type="button">처음이신가요? 이메일로 회원가입</button>
      </form>
      <div class="lg-divider">또는</div>
      <button class="lg-btn" id="google-login" type="button">Google 계정으로 로그인</button>
      <button class="lg-btn lg-btn-gold" id="guest-play" type="button">게스트로 바로 플레이</button>
      <div class="lg-message" id="auth-message" role="status" aria-live="polite"></div>
      <p class="lg-note">게스트 기록은 이 기기에만 남아요</p>
    `;
    attachViewportOverlay(this, panel);
    // Sit at the bottom of the screen; the lion and the title use the space above.
    Object.assign(panel.style, {
      top: "auto",
      bottom: "max(16px, env(safe-area-inset-bottom))",
      transform: "translateX(-50%)",
      maxHeight: "calc(100dvh - 32px)",
    });
    this.panel = panel;
    this.layoutBrand();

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
      setSignedIn(false);
      this.scene.start("Lobby");
    });
  }

  /** Fits the lion and title into the space between the top of the screen and the login card. */
  private layoutBrand() {
    if (!this.brand) return;
    const view = visibleStage(this);
    const cardTop = this.panel?.isConnected
      ? stageFromClient(this, 0, this.panel.getBoundingClientRect().top).y
      : view.bottom;
    const room = cardTop - view.top - 40;
    const scale = Math.max(0.45, Math.min(1, room / 560));
    this.brand.setScale(scale);
    this.brand.setY(view.top + Math.max(10, (room - 560 * scale) / 2));
  }

  private async signIn(email: string, password: string, message: HTMLElement) {
    if (!this.beginRequest(message)) return;
    if (!email || !password) return this.finishRequest(message, "이메일과 비밀번호를 입력해 주세요.");
    if (!supabase) return this.finishRequest(message, "로그인 연결 설정이 없습니다. 게스트로 플레이할 수 있습니다.");
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) return this.finishRequest(message, "이메일 또는 비밀번호를 확인해 주세요.");
      setGuestMode(false);
      setSignedIn(true);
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
      setSignedIn(true);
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
