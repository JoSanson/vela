/**
 * The hover sidebar closes when the pointer leaves it. A window or a native menu opened from it
 * (an extension's popup, a context menu) takes the pointer away while the user is still working
 * in the sidebar: whoever opens one holds the sidebar until it is gone.
 */
export class HoverHold {
  private count = 0;

  /** `released` runs when the last hold is gone. */
  constructor(private readonly released: () => void) {}

  get held(): boolean {
    return this.count > 0;
  }

  /** Returns the release; calling it more than once is harmless. */
  hold(): () => void {
    this.count++;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.count--;
      if (this.count === 0) this.released();
    };
  }
}
