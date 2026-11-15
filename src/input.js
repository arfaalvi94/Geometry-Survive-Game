/**
 * Tracks held direction keys and fires an onStart callback for Space/Enter.
 * Touch/click "start" is wired up in the Game itself against the canvas.
 */
export class Input {
    constructor(target = window) {
        this.left = false;
        this.right = false;
        this.onStart = null;
        target.addEventListener('keydown', (e) => this.set(e.code, true, e));
        target.addEventListener('keyup', (e) => this.set(e.code, false, e));
    }
    set(code, down, e) {
        switch (code) {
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
                if (down && this.onStart) {
                    this.onStart();
                    e.preventDefault();
                }
                break;
        }
    }
    /** -1 = counter-clockwise, +1 = clockwise, 0 = idle. */
    direction() {
        return (this.right ? 1 : 0) - (this.left ? 1 : 0);
    }
}
