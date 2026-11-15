/**
 * Held direction from keys and touch, plus one-shot callbacks.
 *
 * Touch / mouse: holding a pointer on the left half of the screen slides
 * counter-clockwise, right half clockwise (both halves held = no movement).
 * UI buttons stop propagation of their pointerdown, so they never steer.
 */
export class Input {
  private left = false;
  private right = false;
  /** Active pointers -> which half they are on (-1 left, +1 right). */
  private pointers = new Map<number, number>();

  onStart: (() => void) | null = null;
  onToggleShapes: (() => void) | null = null;
  onToggleSpeed: (() => void) | null = null;
  onToggleMute: (() => void) | null = null;
  onContinue: (() => void) | null = null;
  onBack: (() => void) | null = null;

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => this.key(e, true));
    target.addEventListener('keyup', (e) => this.key(e, false));

    target.addEventListener('pointerdown', (e) => this.pointers.set(e.pointerId, this.side(e)));
    target.addEventListener('pointermove', (e) => {
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, this.side(e));
    });
    const lift = (e: PointerEvent) => this.pointers.delete(e.pointerId);
    target.addEventListener('pointerup', lift);
    target.addEventListener('pointercancel', lift);

    // Losing focus would otherwise leave keys "held".
    target.addEventListener('blur', () => {
      this.left = this.right = false;
      this.pointers.clear();
    });
    // Long-press on mobile must not open a context menu mid-run.
    target.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private side(e: PointerEvent): number {
    return e.clientX < window.innerWidth / 2 ? -1 : 1;
  }

  private key(e: KeyboardEvent, down: boolean): void {
    // A focused button handles its own Space/Enter; don't also fire game actions.
    if ((e.code === 'Space' || e.code === 'Enter') && e.target instanceof HTMLButtonElement) return;
    switch (e.code) {
      case 'ArrowLeft':
      case 'KeyA':
        this.left = down;
        e.preventDefault();
        break;
      case 'ArrowRight':
      case 'KeyD':
        this.right = down;
        e.preventDefault();
        break;
      case 'Space':
      case 'Enter':
        if (down && !e.repeat) this.onStart?.();
        e.preventDefault();
        break;
      case 'KeyS':
        if (down && !e.repeat) this.onToggleShapes?.();
        break;
      case 'KeyH':
        if (down && !e.repeat) this.onToggleSpeed?.();
        break;
      case 'KeyM':
        if (down && !e.repeat) this.onToggleMute?.();
        break;
      case 'KeyC':
        if (down && !e.repeat) this.onContinue?.();
        break;
      case 'Escape':
        if (down && !e.repeat) this.onBack?.();
        break;
    }
  }

  /** -1 = counter-clockwise, +1 = clockwise, 0 = idle. */
  direction(): number {
    let dir = (this.right ? 1 : 0) - (this.left ? 1 : 0);
    if (dir === 0 && this.pointers.size) {
      let sum = 0;
      for (const s of this.pointers.values()) sum += s;
      dir = Math.sign(sum);
    }
    return dir;
  }
}
