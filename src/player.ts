import { CONFIG } from './config';
import { TAU } from './geometry';

/** The small dot that slides around the hub on a fixed-radius ring. */
export class Player {
  angle = -Math.PI / 2; // start at the top
  orbit = 0; // ring radius, set by Game on resize
  /** Recent angles, newest last, for the fading trail. */
  private trail: number[] = [];

  reset(): void {
    this.angle = -Math.PI / 2;
    this.trail.length = 0;
  }

  /** `speedMul` comes from the speed mode (Super Hyper slides a bit faster). */
  update(dt: number, dir: number, speedMul = 1): void {
    this.angle += dir * CONFIG.playerSpeed * speedMul * dt;
    this.angle %= TAU;
    this.trail.push(this.angle);
    if (this.trail.length > CONFIG.trailSamples) this.trail.shift();
  }

  /** Draw in field space (Game has already translated/rotated the context).
   *  `glow` (0..1) is the near-miss highlight; `alpha` dims the dot (used to
   *  blink it while invulnerable after a continue). */
  draw(ctx: CanvasRenderingContext2D, glow: number, alpha = 1): void {
    const r = CONFIG.playerDotRadius;

    // Trail: shrinking, fading dots along the recent path.
    const n = this.trail.length;
    for (let i = 0; i < n - 1; i++) {
      const t = (i + 1) / n;
      const a = this.trail[i];
      ctx.globalAlpha = t * 0.35;
      ctx.fillStyle = CONFIG.colors.player;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * this.orbit, Math.sin(a) * this.orbit, r * (0.35 + 0.55 * t), 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    const x = Math.cos(this.angle) * this.orbit;
    const y = Math.sin(this.angle) * this.orbit;

    if (glow > 0) {
      ctx.strokeStyle = CONFIG.colors.player;
      ctx.globalAlpha = glow * 0.8;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, r + 4 + (1 - glow) * 8, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.globalAlpha = alpha;
    ctx.fillStyle = CONFIG.colors.player;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}
