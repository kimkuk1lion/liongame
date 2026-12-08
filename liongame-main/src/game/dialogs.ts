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

export type CropRect = { sx: number; sy: number; sw: number; sh: number };

/**
 * Lets the player choose which part of a photo to use: drag to move, slider / wheel / pinch to zoom.
 * `aspect` is the output width / height; `round` shows a circular preview (marble skins).
 * Resolves with the chosen region in the image's own pixels, or null when cancelled.
 */
export function gameCropImage(image: HTMLImageElement, options: { aspect: number; round?: boolean; title?: string; message?: string }) {
  const iw = image.naturalWidth;
  const ih = image.naturalHeight;
  const aspect = options.aspect;
  const MAX_ZOOM = 5;
  let zoom = 1;
  let cx = iw / 2;
  let cy = ih / 2;
  const rect = (): CropRect => {
    // Size of the visible region in image pixels at the current zoom (zoom 1 = just covers the frame).
    const coverW = Math.min(iw, ih * aspect);
    const sw = coverW / zoom;
    const sh = sw / aspect;
    cx = Math.min(Math.max(cx, sw / 2), iw - sw / 2);
    cy = Math.min(Math.max(cy, sh / 2), ih - sh / 2);
    return { sx: cx - sw / 2, sy: cy - sh / 2, sw, sh };
  };

  return showDialog<CropRect | null>(options.title ?? "사진 범위 정하기", options.message ?? "끌어서 옮기고, 막대나 두 손가락으로 크기를 바꿔 보세요.", (card, done) => {
    const stage = el("div", `lg-crop-stage${options.round ? " lg-crop-round" : ""}`);
    stage.style.aspectRatio = String(aspect);
    stage.style.setProperty("--lg-crop-aspect", String(aspect));
    const canvas = el("canvas", "lg-crop-canvas");
    stage.append(canvas);

    const zoomRow = el("label", "lg-crop-zoom");
    zoomRow.append(el("span", undefined, "−"));
    const slider = el("input", "lg-crop-slider");
    slider.type = "range";
    slider.min = "1";
    slider.max = String(MAX_ZOOM);
    slider.step = "0.01";
    slider.value = "1";
    slider.setAttribute("aria-label", "확대");
    zoomRow.append(slider, el("span", undefined, "+"));

    const draw = () => {
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      if (!width || !height) return;
      const ratio = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
      }
      const context = canvas.getContext("2d");
      if (!context) return;
      const { sx, sy, sw, sh } = rect();
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      if (options.round) {
        const r = Math.min(canvas.width, canvas.height) / 2;
        context.fillStyle = "rgba(61, 35, 20, 0.55)";
        context.beginPath();
        context.rect(0, 0, canvas.width, canvas.height);
        context.arc(canvas.width / 2, canvas.height / 2, r - ratio, 0, Math.PI * 2);
        context.fill("evenodd");
        context.strokeStyle = "#fffdf6";
        context.lineWidth = 3 * ratio;
        context.beginPath();
        context.arc(canvas.width / 2, canvas.height / 2, r - 2 * ratio, 0, Math.PI * 2);
        context.stroke();
      }
    };

    const setZoom = (next: number, anchorX = 0.5, anchorY = 0.5) => {
      // Keep the point under the anchor (0..1 of the frame) still while zooming.
      const before = rect();
      const px = before.sx + before.sw * anchorX;
      const py = before.sy + before.sh * anchorY;
      zoom = Math.min(Math.max(next, 1), MAX_ZOOM);
      const after = rect();
      cx = px - after.sw * (anchorX - 0.5);
      cy = py - after.sh * (anchorY - 0.5);
      slider.value = String(zoom);
      draw();
    };

    const pointers = new Map<number, { x: number; y: number }>();
    let pinchStart: { dist: number; zoom: number } | null = null;
    const pinchDistance = () => {
      const [a, b] = [...pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    stage.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      stage.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 2) pinchStart = { dist: pinchDistance(), zoom };
    });
    stage.addEventListener("pointermove", (event) => {
      const last = pointers.get(event.pointerId);
      if (!last) return;
      const box = stage.getBoundingClientRect();
      if (pointers.size === 1) {
        const { sw } = rect();
        const scale = sw / box.width;
        cx -= (event.clientX - last.x) * scale;
        cy -= (event.clientY - last.y) * scale;
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        draw();
        return;
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 2 && pinchStart && pinchStart.dist > 0) {
        const [a, b] = [...pointers.values()];
        setZoom(
          pinchStart.zoom * (pinchDistance() / pinchStart.dist),
          ((a.x + b.x) / 2 - box.left) / box.width,
          ((a.y + b.y) / 2 - box.top) / box.height,
        );
      }
    });
    const release = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      pinchStart = pointers.size === 2 ? { dist: pinchDistance(), zoom } : null;
    };
    stage.addEventListener("pointerup", release);
    stage.addEventListener("pointercancel", release);
    stage.addEventListener("wheel", (event) => {
      event.preventDefault();
      const box = stage.getBoundingClientRect();
      setZoom(zoom * Math.exp(-event.deltaY * 0.0015), (event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
    }, { passive: false });
    slider.addEventListener("input", () => setZoom(Number(slider.value)));

    const onResize = () => (stage.isConnected ? draw() : window.removeEventListener("resize", onResize));
    window.addEventListener("resize", onResize);
    const finish = (value: CropRect | null) => {
      window.removeEventListener("resize", onResize);
      done(value);
    };

    const row = el("div", "lg-row");
    row.append(button("취소", "neutral", () => finish(null)), button("적용", "primary", () => finish(rect())));
    card.append(stage, zoomRow, row);
    requestAnimationFrame(draw);
  }, null);
}
