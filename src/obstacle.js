import { CONFIG } from './config';
import { TAU, polygonEdgeRadius, angleInGap } from './geometry';
/**
 * A single shape (circle / triangle / square / pentagon / hexagon) that spawns
 * at the edge and shrinks toward the center, with one angular gap to slip through.
 */
export class Obstacle {
    constructor(sides, rotation, gapStart, gapSpan, shrink, // px/s
    color, spawnRadius) {
        this.sides = sides;
        this.rotation = rotation;
        this.gapStart = gapStart;
        this.gapSpan = gapSpan;
        this.shrink = shrink;
        this.color = color;
        this.radius = spawnRadius;
    }
    get dead() {
        return this.radius <= 0;
    }
    update(dt) {
        this.radius -= this.shrink * dt;
    }
    /**
     * The player (a point on its ring) collides when it sits within the wall's
     * radial band AND its angle is outside the gap.
     *
     * NOTE: this is a simple per-frame band test. At very high shrink speeds a
     * thin wall could tunnel past between frames — see CLAUDE.md "swept collision"
     * for the upgrade.
     */
    collides(playerAngle, playerOrbit) {
        const rEdge = polygonEdgeRadius(this.sides, this.radius, this.rotation, playerAngle);
        const halfBand = CONFIG.wallThickness / 2 + CONFIG.playerDotRadius;
        if (Math.abs(playerOrbit - rEdge) > halfBand)
            return false;
        return !angleInGap(playerAngle, this.gapStart, this.gapSpan);
    }
    /** Draw in field space. Points sit exactly on the true perimeter, so polygon
     *  edges render straight; the gap arc is simply skipped. */
    draw(ctx) {
        const segs = 180;
        ctx.lineWidth = CONFIG.wallThickness;
        ctx.strokeStyle = this.color;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        let drawing = false;
        for (let i = 0; i <= segs; i++) {
            const theta = (i / segs) * TAU;
            if (angleInGap(theta, this.gapStart, this.gapSpan)) {
                drawing = false;
                continue;
            }
            const r = polygonEdgeRadius(this.sides, this.radius, this.rotation, theta);
            const x = Math.cos(theta) * r;
            const y = Math.sin(theta) * r;
            if (!drawing) {
                ctx.moveTo(x, y);
                drawing = true;
            }
            else {
                ctx.lineTo(x, y);
            }
        }
        ctx.stroke();
    }
}
