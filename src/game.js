import { CONFIG, SHAPE_POOL } from './config';
import { TAU, clamp, lerp } from './geometry';
import { Input } from './input';
import { Player } from './player';
import { Obstacle } from './obstacle';
export class Game {
    constructor(canvas) {
        this.canvas = canvas;
        this.input = new Input();
        this.player = new Player();
        this.obstacles = [];
        this.state = 'menu';
        // Layout (CSS pixels; the canvas is scaled for device pixel ratio).
        this.w = 0;
        this.h = 0;
        this.dpr = 1;
        this.cx = 0;
        this.cy = 0;
        this.unit = 0;
        this.hubR = 0;
        this.spawnR = 0;
        // Run state.
        this.elapsed = 0;
        this.best = 0;
        this.spawnTimer = 0;
        this.fieldAngle = 0;
        this.flash = 0;
        this.paletteIx = 0;
        // Fixed-timestep loop.
        this.lastTs = 0;
        this.acc = 0;
        this.step = 1 / 120;
        // --- Main loop ------------------------------------------------------------
        this.loop = (ts) => {
            if (!this.lastTs)
                this.lastTs = ts;
            let dt = (ts - this.lastTs) / 1000;
            this.lastTs = ts;
            dt = Math.min(dt, 0.1); // clamp big tab-switch gaps
            this.acc += dt;
            while (this.acc >= this.step) {
                this.update(this.step);
                this.acc -= this.step;
            }
            this.render();
            requestAnimationFrame(this.loop);
        };
        const ctx = canvas.getContext('2d');
        if (!ctx)
            throw new Error('Canvas 2D is not supported in this browser.');
        this.ctx = ctx;
        this.overlay = document.getElementById('overlay');
        this.titleEl = document.getElementById('title');
        this.msgEl = document.getElementById('message');
        this.best = Number(localStorage.getItem('orbit.best') ?? 0) || 0;
        this.input.onStart = () => this.onStartPressed();
        window.addEventListener('resize', () => this.resize());
        this.canvas.addEventListener('pointerdown', () => this.onStartPressed());
        this.resize();
        this.showMenu();
    }
    // --- Layout ---------------------------------------------------------------
    resize() {
        this.dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.w = window.innerWidth;
        this.h = window.innerHeight;
        this.canvas.width = Math.floor(this.w * this.dpr);
        this.canvas.height = Math.floor(this.h * this.dpr);
        this.canvas.style.width = this.w + 'px';
        this.canvas.style.height = this.h + 'px';
        this.cx = this.w / 2;
        this.cy = this.h / 2;
        this.unit = Math.min(this.w, this.h);
        this.hubR = this.unit * CONFIG.hubFactor;
        this.player.orbit = this.hubR * CONFIG.playerOrbitFactor;
        // Spawn just off the far corner so shapes enter from beyond the screen.
        this.spawnR = Math.hypot(this.w, this.h) / 2 + CONFIG.wallThickness;
    }
    // --- State transitions ----------------------------------------------------
    onStartPressed() {
        if (this.state !== 'playing')
            this.start();
    }
    showMenu() {
        this.state = 'menu';
        this.overlay.style.display = 'flex';
        this.titleEl.textContent = 'ORBIT';
        this.msgEl.innerHTML =
            'Slide with \u2190 / \u2192 or A / D. Line up with the gap.<br>Press Space or tap to begin.' +
                this.bestLine();
    }
    showDead() {
        this.state = 'dead';
        this.overlay.style.display = 'flex';
        this.titleEl.textContent = 'You drifted';
        this.msgEl.innerHTML =
            `Lasted ${this.elapsed.toFixed(2)}s.<br>Space or tap to try again.` + this.bestLine();
    }
    bestLine() {
        return `<div class="best">Best ${this.best.toFixed(2)}s</div>`;
    }
    start() {
        this.obstacles.length = 0;
        this.elapsed = 0;
        this.spawnTimer = 0;
        this.fieldAngle = 0;
        this.flash = 0;
        this.paletteIx = 0;
        this.player.angle = -Math.PI / 2;
        this.state = 'playing';
        this.overlay.style.display = 'none';
    }
    die() {
        this.flash = 0.5;
        if (this.elapsed > this.best) {
            this.best = this.elapsed;
            localStorage.setItem('orbit.best', String(this.best));
        }
        this.showDead();
    }
    // --- Simulation -----------------------------------------------------------
    /** 0 at the start of a run, 1 at full difficulty. */
    difficulty() {
        return clamp(this.elapsed / CONFIG.rampSeconds, 0, 1);
    }
    spawn() {
        const d = this.difficulty();
        const sides = SHAPE_POOL[(Math.random() * SHAPE_POOL.length) | 0];
        const gapSpan = lerp(CONFIG.gapSpanBase, CONFIG.gapSpanMin, d);
        const gapStart = Math.random() * TAU;
        const shrink = lerp(CONFIG.shrinkBase, CONFIG.shrinkMax, d);
        const rotation = Math.random() * TAU;
        const color = CONFIG.colors.palette[this.paletteIx % CONFIG.colors.palette.length];
        this.paletteIx++;
        this.obstacles.push(new Obstacle(sides, rotation, gapStart, gapSpan, shrink, color, this.spawnR));
    }
    update(dt) {
        if (this.flash > 0)
            this.flash -= dt;
        if (this.state !== 'playing') {
            this.fieldAngle += CONFIG.fieldSpin * 0.3 * dt; // gentle idle drift
            return;
        }
        this.elapsed += dt;
        this.fieldAngle += CONFIG.fieldSpin * dt;
        this.player.update(dt, this.input.direction());
        const d = this.difficulty();
        const interval = lerp(CONFIG.spawnIntervalBase, CONFIG.spawnIntervalMin, d);
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
            this.spawn();
            this.spawnTimer += interval;
        }
        for (const o of this.obstacles)
            o.update(dt);
        this.obstacles = this.obstacles.filter((o) => !o.dead);
        for (const o of this.obstacles) {
            if (o.collides(this.player.angle, this.player.orbit)) {
                this.die();
                break;
            }
        }
    }
    // --- Rendering ------------------------------------------------------------
    render() {
        const ctx = this.ctx;
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.fillStyle = CONFIG.colors.bg;
        ctx.fillRect(0, 0, this.w, this.h);
        ctx.save();
        ctx.translate(this.cx, this.cy);
        const pulse = 1 + Math.sin(this.elapsed * 4) * 0.012; // subtle breathing
        ctx.scale(pulse, pulse);
        ctx.rotate(this.fieldAngle);
        this.drawWedges(ctx);
        for (const o of this.obstacles)
            o.draw(ctx);
        this.drawHub(ctx);
        this.player.draw(ctx);
        ctx.restore();
        if (this.flash > 0) {
            ctx.fillStyle = `rgba(255, 59, 107, ${clamp(this.flash, 0, 0.6)})`;
            ctx.fillRect(0, 0, this.w, this.h);
        }
        if (this.state === 'playing')
            this.drawHud(ctx);
    }
    drawWedges(ctx) {
        const n = CONFIG.bgSectors;
        const r = this.spawnR;
        for (let i = 0; i < n; i++) {
            const a0 = (i / n) * TAU;
            const a1 = ((i + 1) / n) * TAU;
            ctx.fillStyle = i % 2 ? CONFIG.colors.bgWedgeA : CONFIG.colors.bgWedgeB;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.arc(0, 0, r, a0, a1);
            ctx.closePath();
            ctx.fill();
        }
    }
    drawHub(ctx) {
        ctx.strokeStyle = CONFIG.colors.hub;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, this.hubR, 0, TAU);
        ctx.stroke();
    }
    drawHud(ctx) {
        ctx.textBaseline = 'top';
        ctx.textAlign = 'right';
        ctx.fillStyle = CONFIG.colors.text;
        ctx.font = '600 34px "Chakra Petch", system-ui, sans-serif';
        ctx.fillText(this.elapsed.toFixed(2), this.w - 20, 16);
        ctx.font = '500 14px "Chakra Petch", system-ui, sans-serif';
        ctx.fillStyle = 'rgba(232, 236, 255, 0.6)';
        ctx.fillText(`best ${this.best.toFixed(2)}`, this.w - 20, 56);
        ctx.textAlign = 'left';
    }
    run() {
        requestAnimationFrame(this.loop);
    }
}
