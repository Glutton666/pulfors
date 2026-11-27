/** Four distinct alternating presses while Ctrl remains held; auto-repeat is ignored. */
export function createBeatResetShortcut() {
  let previous = "";
  let count = 0;
  let at = 0;
  return {
    clear() { previous = ""; count = 0; at = 0; },
    press(code: string, now: number, repeat = false) {
      if (repeat) return false;
      if (!["ArrowLeft", "ArrowRight"].includes(code)) {
        this.clear();
        return false;
      }
      count = now - at > 1000 || previous === code ? 1 : count + 1;
      previous = code;
      at = now;
      return count >= 4;
    },
  };
}
