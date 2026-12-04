import StartGame from "./game/main";

document.addEventListener("DOMContentLoaded", () => {
  void StartGame("game-container").then((game) => {
    // Dev-only handle for debugging in the browser console.
    if (import.meta.env.DEV) (window as unknown as { __game: unknown }).__game = game;
  });
});
