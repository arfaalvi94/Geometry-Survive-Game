import { CONFIG } from './config';
import { TAU } from './geometry';
/** The small dot that slides around the hub on a fixed-radius ring. */
export class Player {
    constructor() {
        this.angle = -Math.PI / 2; // start at the top
        this.orbit = 0; // ring radius, set by Game on resize
    }
    update(dt, dir) {
        this.angle += dir * CONFIG.playerSpeed * dt;
        this.angle %= TAU;
    }
    /** Draw in field space (Game has already translated/rotated the context). */
    draw(ctx) {
        const x = Math.cos(this.angle) * this.orbit;
        const y = Math.sin(this.angle) * this.orbit;
        ctx.fillStyle = CONFIG.colors.player;
        ctx.beginPath();
        ctx.arc(x, y, CONFIG.playerDotRadius, 0, TAU);
        ctx.fill();
    }
}
