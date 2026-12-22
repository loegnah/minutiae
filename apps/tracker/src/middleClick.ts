const MIDDLE_MOUSE_BUTTON = 1;

export function bindMiddleClick(el: HTMLElement, onMiddleClick: (event: MouseEvent) => void): void {
  // Pressing the middle button starts autoscroll inside a scrollable area.
  el.addEventListener("mousedown", (event) => {
    if (event.button === MIDDLE_MOUSE_BUTTON) event.preventDefault();
  });
  el.addEventListener("auxclick", (event) => {
    if (event.button !== MIDDLE_MOUSE_BUTTON) return;
    event.preventDefault();
    onMiddleClick(event);
  });
}
