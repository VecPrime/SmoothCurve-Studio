/** Plays a flash of light where any button is clicked, including by keyboard. */
export function animatePresses() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const flash = (button: HTMLElement, x: string, y: string) => {
    button.style.setProperty("--px", x);
    button.style.setProperty("--py", y);
    button.animate({ opacity: [0.9, 0] }, { duration: 420, easing: "ease-out", pseudoElement: "::after" });
  };
  const buttonOf = (e: Event) => (e.target as HTMLElement).closest?.<HTMLButtonElement>("button:not(:disabled)");
  addEventListener("pointerdown", (e) => {
    const button = buttonOf(e);
    if (!button) return;
    const r = button.getBoundingClientRect();
    flash(button, `${e.clientX - r.left}px`, `${e.clientY - r.top}px`);
  });
  addEventListener("click", (e) => {
    // A click with no pointer behind it came from Enter or Space.
    const button = e.detail === 0 ? buttonOf(e) : null;
    if (!button) return;
    flash(button, "50%", "50%");
    button.animate({ scale: ["1", "0.95", "1"] }, { duration: 220, easing: "ease-out" });
  });
}
