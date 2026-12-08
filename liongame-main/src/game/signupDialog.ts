import type { AuthError, Session } from "@supabase/supabase-js";
import { playSoundEffect } from "./audio";
import { blockGameInput } from "./domInput";
import { supabase } from "./supabaseClient";

/*
 * Separate sign-up window: 1) email + password  2) email verification (6-digit code or link)  3) done.
 * Uses the same .lg-dialog styles as the other game popups.
 */

type SignupOptions = {
  /** Called when "시작하기" is pressed with a live session. */
  onStart: (session: Session) => void;
  /** Called whenever the window closes without starting; email is set once sign-up got far enough to prefill login. */
  onClose: (email?: string) => void;
};

const RESEND_COOLDOWN = 60;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function redirectUrl() {
  return `${window.location.origin}${window.location.pathname}`;
}

function signupErrorText(error: AuthError) {
  const code = error.code ?? "";
  if (code === "user_already_exists" || code === "email_exists") return "이미 가입된 이메일입니다. 로그인해 주세요.";
  if (code === "weak_password") return "비밀번호가 너무 약합니다. 더 길고 복잡하게 만들어 주세요.";
  if (code === "email_address_invalid") return "사용할 수 없는 이메일 주소입니다.";
  if (code.includes("rate_limit") || error.status === 429) return "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.";
  if (code === "signup_disabled") return "지금은 회원가입을 받지 않고 있습니다.";
  return "가입에 실패했습니다. 이메일과 비밀번호를 확인해 주세요.";
}

function verifyErrorText(error: AuthError) {
  const code = error.code ?? "";
  if (code === "otp_expired") return "인증 코드가 만료되었거나 맞지 않습니다. 메일을 다시 받아 주세요.";
  if (code.includes("rate_limit") || error.status === 429) return "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.";
  return "인증 코드를 확인해 주세요.";
}

/** Opens the sign-up window; returns a function that closes it (e.g. when the scene shuts down). */
export function openSignupDialog(options: SignupOptions) {
  const overlay = el("div", "lg-dialog-backdrop");
  const card = el("section", "lg-card lg-dialog lg-signup");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-label", "이메일 회원가입");
  const closeButton = el("button", "lg-dialog-close", "×");
  closeButton.type = "button";
  closeButton.setAttribute("aria-label", "닫기");
  const body = el("div");
  card.append(closeButton, body);
  overlay.append(card);
  blockGameInput(overlay);

  let email = "";
  let session: Session | null = null;
  let step: "form" | "verify" | "done" = "form";
  let busy = false;
  let closed = false;
  let cooldownTimer = 0;

  const { data: authListener } = supabase?.auth.onAuthStateChange((event, next) => {
    if (event === "SIGNED_IN" && next && step === "verify") {
      session = next;
      showDone();
    }
  }) ?? { data: null };

  const close = (started = false) => {
    if (closed) return;
    closed = true;
    window.clearInterval(cooldownTimer);
    authListener?.subscription.unsubscribe();
    document.removeEventListener("keydown", onKey, true);
    overlay.classList.add("lg-dialog-leave");
    window.setTimeout(() => overlay.remove(), 140);
    if (!started) options.onClose(step === "form" ? undefined : email);
  };
  const onKey = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Escape") close();
  };
  overlay.addEventListener("pointerdown", (event) => {
    if (event.target === overlay) close();
  });
  closeButton.addEventListener("click", () => {
    playSoundEffect("ui");
    close();
  });
  document.addEventListener("keydown", onKey, true);

  const render = (title: string, sub: string | undefined, ...nodes: HTMLElement[]) => {
    body.replaceChildren(el("h2", undefined, title));
    if (sub) body.append(el("p", "lg-dialog-message", sub));
    body.append(...nodes);
    (body.querySelector("input, button") as HTMLElement | null)?.focus();
  };

  const field = (label: string, id: string, input: Partial<HTMLInputElement>) => {
    const wrap = el("div");
    const labelNode = el("label", "lg-label", label);
    labelNode.htmlFor = id;
    const inputNode = el("input", "lg-input");
    inputNode.id = id;
    Object.assign(inputNode, input);
    wrap.append(labelNode, inputNode);
    return { wrap, input: inputNode };
  };

  function showForm() {
    step = "form";
    const form = el("form");
    const emailField = field("이메일", "signup-email", { type: "email", autocomplete: "email", placeholder: "you@example.com", required: true, value: email });
    const passwordField = field("비밀번호", "signup-password", { type: "password", autocomplete: "new-password", placeholder: "6자 이상", minLength: 6, required: true });
    const confirmField = field("비밀번호 확인", "signup-password-confirm", { type: "password", autocomplete: "new-password", placeholder: "한 번 더 입력", minLength: 6, required: true });
    const submit = el("button", "lg-btn lg-btn-primary", "인증 메일 보내기");
    submit.type = "submit";
    const message = el("div", "lg-message");
    message.setAttribute("role", "status");
    message.setAttribute("aria-live", "polite");
    form.append(emailField.wrap, passwordField.wrap, confirmField.wrap, submit, message);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void sendSignup(emailField.input.value.trim(), passwordField.input.value, confirmField.input.value, message, submit);
    });
    render("이메일 회원가입", "가입하면 기록과 프로필이 계정에 저장돼요", form);
  }

  async function sendSignup(nextEmail: string, password: string, confirm: string, message: HTMLElement, submit: HTMLButtonElement) {
    if (busy) return;
    if (!EMAIL_PATTERN.test(nextEmail)) return void (message.textContent = "올바른 이메일 주소를 입력해 주세요.");
    if (password.length < 6) return void (message.textContent = "비밀번호는 6자 이상 입력해 주세요.");
    if (password !== confirm) return void (message.textContent = "비밀번호가 서로 다릅니다.");
    if (!supabase) return void (message.textContent = "가입 연결 설정이 없습니다. 게스트로 플레이할 수 있습니다.");
    busy = true;
    submit.disabled = true;
    message.textContent = "처리 중입니다…";
    try {
      const { data, error } = await supabase.auth.signUp({ email: nextEmail, password, options: { emailRedirectTo: redirectUrl() } });
      if (closed) return;
      if (error) return void (message.textContent = signupErrorText(error));
      // With email confirmation on, an already-registered address comes back as a user with no identities.
      if (data.user && data.user.identities?.length === 0) return void (message.textContent = "이미 가입된 이메일입니다. 로그인해 주세요.");
      email = nextEmail;
      playSoundEffect("ui");
      if (data.session) {
        session = data.session;
        showDone();
      } else {
        showVerify();
      }
    } catch {
      if (!closed) message.textContent = "가입 연결에 실패했습니다. 인터넷 연결을 확인해 주세요.";
    } finally {
      busy = false;
      submit.disabled = false;
    }
  }

  function showVerify() {
    step = "verify";
    const form = el("form");
    const codeField = field("인증 코드 6자리", "signup-code", {
      type: "text",
      inputMode: "numeric",
      autocomplete: "one-time-code",
      placeholder: "123456",
      maxLength: 6,
      pattern: "[0-9]{6}",
      required: true,
    });
    codeField.input.classList.add("lg-code-input");
    const submit = el("button", "lg-btn lg-btn-primary", "인증 완료");
    submit.type = "submit";
    const resend = el("button", "lg-btn", "메일 다시 보내기");
    resend.type = "button";
    const message = el("div", "lg-message");
    message.setAttribute("role", "status");
    message.setAttribute("aria-live", "polite");
    const back = el("button", "lg-link", "이메일 주소 바꾸기");
    back.type = "button";
    form.append(codeField.wrap, submit, resend, message, back);

    codeField.input.addEventListener("input", () => {
      codeField.input.value = codeField.input.value.replace(/\D/g, "").slice(0, 6);
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void verifyCode(codeField.input.value, message, submit);
    });
    resend.addEventListener("click", () => void resendMail(message, resend));
    back.addEventListener("click", () => {
      playSoundEffect("ui");
      window.clearInterval(cooldownTimer);
      showForm();
    });

    render(
      "이메일 인증",
      `${email}로 인증 메일을 보냈습니다.\n메일에 적힌 6자리 코드를 입력하거나, 메일의 인증 링크를 눌러 주세요.`,
      form,
    );
    startCooldown(resend);
  }

  async function verifyCode(code: string, message: HTMLElement, submit: HTMLButtonElement) {
    if (busy) return;
    if (!/^\d{6}$/.test(code)) return void (message.textContent = "메일에 적힌 6자리 숫자를 입력해 주세요.");
    if (!supabase) return;
    busy = true;
    submit.disabled = true;
    message.textContent = "확인 중입니다…";
    try {
      const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: "signup" });
      if (closed) return;
      if (error) return void (message.textContent = verifyErrorText(error));
      session = data.session;
      playSoundEffect("ui");
      showDone();
    } catch {
      if (!closed) message.textContent = "인증 연결에 실패했습니다. 인터넷 연결을 확인해 주세요.";
    } finally {
      busy = false;
      submit.disabled = false;
    }
  }

  async function resendMail(message: HTMLElement, resend: HTMLButtonElement) {
    if (busy || resend.disabled || !supabase) return;
    busy = true;
    resend.disabled = true;
    message.textContent = "메일을 보내는 중입니다…";
    try {
      const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: redirectUrl() } });
      if (closed) return;
      if (error) {
        message.textContent = signupErrorText(error).replace("가입에 실패했습니다. 이메일과 비밀번호를 확인해 주세요.", "메일을 다시 보내지 못했습니다.");
        resend.disabled = false;
        return;
      }
      message.textContent = "인증 메일을 다시 보냈습니다.";
      startCooldown(resend);
    } catch {
      if (!closed) {
        message.textContent = "메일 연결에 실패했습니다. 인터넷 연결을 확인해 주세요.";
        resend.disabled = false;
      }
    } finally {
      busy = false;
    }
  }

  function startCooldown(resend: HTMLButtonElement) {
    window.clearInterval(cooldownTimer);
    let left = RESEND_COOLDOWN;
    const tick = () => {
      if (left <= 0) {
        window.clearInterval(cooldownTimer);
        resend.disabled = false;
        resend.textContent = "메일 다시 보내기";
        return;
      }
      resend.disabled = true;
      resend.textContent = `메일 다시 보내기 (${left}초)`;
      left -= 1;
    };
    tick();
    cooldownTimer = window.setInterval(tick, 1000);
  }

  function showDone() {
    step = "done";
    window.clearInterval(cooldownTimer);
    const start = el("button", "lg-btn lg-btn-gold", "시작하기");
    start.type = "button";
    start.addEventListener("click", async () => {
      playSoundEffect("ui");
      start.disabled = true;
      const current = session ?? (await supabase?.auth.getSession())?.data.session ?? null;
      if (closed) return;
      if (current) {
        close(true);
        options.onStart(current);
      } else {
        close();
      }
    });
    render("회원가입 완료!", session ? "이제 사자 구슬 게임을 시작해 볼까요?" : "인증이 끝났어요. 가입한 이메일로 로그인해 주세요.", start);
  }

  showForm();
  document.body.append(overlay);
  playSoundEffect("ui");
  return () => close();
}
