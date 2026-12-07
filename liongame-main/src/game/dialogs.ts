import { playSoundEffect } from "./audio";
import { blockGameInput } from "./domInput";

/*
 * Game-styled popups that replace window.alert / confirm / prompt.
 * They reuse the .lg-card styles from public/style.css so they match the login card.
 */

type Choice = { label: string; sub?: string; tone?: "primary" | "secondary" | "gold" | "danger" };

let open: (() => void) | null = null;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Builds the overlay + card and wires Escape / backdrop to cancel. */
function showDialog<T>(title: string, message: string | undefined, build: (card: HTMLElement, done: (value: T) => void) => void, cancelValue: T) {
  open?.();
  return new Promise<T>((resolve) => {
    const overlay = el("div", "lg-dialog-backdrop");
    const card = el("section", "lg-card lg-dialog");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.append(el("h2", undefined, title));
    if (message) card.append(el("p", "lg-dialog-message", message));
    overlay.append(card);
    blockGameInput(overlay);

    let finished = false;
    const done = (value: T) => {
      if (finished) return;
      finished = true;
      open = null;
      document.removeEventListener("keydown", onKey, true);
      overlay.classList.add("lg-dialog-leave");
      window.setTimeout(() => overlay.remove(), 140);
      resolve(value);
    };
    const onKey = (event: KeyboardEvent) => {
      event.stopPropagation();
      if (event.key === "Escape") done(cancelValue);
    };
    overlay.addEventListener("pointerdown", (event) => {
      if (event.target === overlay) done(cancelValue);
    });
    document.addEventListener("keydown", onKey, true);
    open = () => done(cancelValue);

    build(card, done);
    document.body.append(overlay);
    playSoundEffect("ui");
    (card.querySelector("input, button") as HTMLElement | null)?.focus();
  });
}

function button(label: string, tone: Choice["tone"] | "neutral", onClick: () => void) {
  const node = el("button", `lg-btn${tone && tone !== "neutral" ? ` lg-btn-${tone}` : ""}`, label);
  node.type = "button";
  node.addEventListener("click", () => {
    playSoundEffect("ui");
    onClick();
  });
  return node;
}

export function gameAlert(message: string, title = "알림") {
  return showDialog<void>(title, message, (card, done) => {
    card.append(button("확인", "primary", () => done()));
  }, undefined);
}

export function gameConfirm(message: string, options: { title?: string; okLabel?: string; cancelLabel?: string; danger?: boolean } = {}) {
  return showDialog<boolean>(options.title ?? "확인", message, (card, done) => {
    const row = el("div", "lg-row");
    row.append(
      button(options.cancelLabel ?? "취소", "neutral", () => done(false)),
      button(options.okLabel ?? "확인", options.danger ? "danger" : "primary", () => done(true)),
    );
    card.append(row);
  }, false);
}

export function gamePrompt(message: string, options: { title?: string; value?: string; placeholder?: string; maxLength?: number; okLabel?: string; type?: string } = {}) {
  return showDialog<string | null>(options.title ?? "입력", message, (card, done) => {
    const form = el("form");
    const input = el("input", "lg-input");
    input.type = options.type ?? "text";
    input.value = options.value ?? "";
    if (options.placeholder) input.placeholder = options.placeholder;
    if (options.maxLength) input.maxLength = options.maxLength;
    input.autocomplete = "off";
    const row = el("div", "lg-row");
    const ok = button(options.okLabel ?? "확인", "primary", () => undefined);
    ok.type = "submit";
    row.append(button("취소", "neutral", () => done(null)), ok);
    form.append(input, row);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      done(input.value);
    });
    card.append(form);
    window.setTimeout(() => input.select(), 30);
  }, null);
}

/** A list of big choice buttons; resolves with the picked index, or null when cancelled. */
export function gameChoose(title: string, choices: Choice[], options: { message?: string; cancelLabel?: string } = {}) {
  return showDialog<number | null>(title, options.message, (card, done) => {
    const list = el("div", "lg-dialog-list");
    choices.forEach((choice, index) => {
      const item = button(choice.label, choice.tone ?? "neutral", () => done(index));
      if (choice.sub) item.append(el("span", "lg-dialog-sub", choice.sub));
      list.append(item);
    });
    card.append(list, el("hr", "lg-dialog-rule"), button(options.cancelLabel ?? "닫기", "neutral", () => done(null)));
  }, null);
}

export type InviteCandidate = {
  id: string;
  label: string;
  /** Shown under the name; when set together with disabled, the + button is hidden. */
  sub?: string;
  disabled?: boolean;
};

/**
 * Friend picker for room invites: each friend has a + button that sends an invite right away.
 * `invite` resolves with the line to show under that friend afterwards, or throws on failure.
 */
export function gameInviteFriends(
  candidates: InviteCandidate[],
  invite: (id: string) => Promise<string>,
  options: { title?: string; message?: string } = {},
) {
  return showDialog<void>(options.title ?? "친구 초대", options.message, (card, done) => {
    const list = el("div", "lg-dialog-list lg-invite-list");
    if (candidates.length === 0) {
      list.append(el("p", "lg-dialog-message", "아직 등록된 친구가 없어요.\n로비의 친구 메뉴에서 친구 코드로 추가해 보세요."));
    }
    candidates.forEach((candidate) => {
      const row = el("div", "lg-invite-row");
      const info = el("div", "lg-invite-info");
      info.append(el("span", "lg-invite-name", candidate.label));
      const sub = el("span", "lg-dialog-sub", candidate.sub ?? "");
      info.append(sub);
      row.append(info);
      if (!candidate.disabled) {
        const add = el("button", "lg-btn lg-btn-secondary lg-invite-add", "+");
        add.type = "button";
        add.setAttribute("aria-label", `${candidate.label} 초대하기`);
        add.addEventListener("click", () => {
          playSoundEffect("ui");
          add.disabled = true;
          add.textContent = "…";
          sub.textContent = "초대를 보내는 중…";
          invite(candidate.id)
            .then((line) => {
              add.textContent = "✓";
              add.classList.add("lg-invite-sent");
              sub.textContent = line;
              // A second invite is allowed after a short pause, e.g. when the friend missed the popup.
              window.setTimeout(() => {
                add.disabled = false;
                add.textContent = "+";
                add.classList.remove("lg-invite-sent");
              }, 6000);
            })
            .catch((error: unknown) => {
              add.disabled = false;
              add.textContent = "+";
              sub.textContent = error instanceof Error ? error.message : "초대를 보내지 못했어요.";
            });
        });
        row.append(add);
      }
      list.append(row);
    });
    card.append(list, el("hr", "lg-dialog-rule"), button("닫기", "neutral", () => done()));
  }, undefined);
}
