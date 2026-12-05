/**
 * Phaser also listens for mouse and touch events on the window, so it can catch a
 * release outside the canvas. A tap on an HTML popup would bubble up there and be
 * hit-tested against the game buttons underneath, pressing them too.
 * Stopping those events at the popup keeps taps from leaking through.
 */
const EVENTS = ["mousedown", "mouseup", "touchstart", "touchend", "touchcancel"] as const;

export function blockGameInput(element: HTMLElement) {
  const stop = (event: Event) => event.stopPropagation();
  EVENTS.forEach((name) => element.addEventListener(name, stop));
}
