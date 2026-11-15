export const SHAPE_POOL = [0, 3, 4, 5, 6];
/**
 * All gameplay tuning lives here. Everything that affects feel is a number in
 * this object, so balancing never means hunting through logic.
 */
export const CONFIG = {
    // --- Player -------------------------------------------------------------
    playerSpeed: 3.4, // radians per second
    playerDotRadius: 7, // px
    playerOrbitFactor: 1.8, // player ring radius = hubRadius * this
    // --- Hub / field sizing (fractions of the shorter viewport edge) --------
    hubFactor: 0.05,
    // --- Obstacles ----------------------------------------------------------
    wallThickness: 16, // px, stroke width of each shape
    gapSpanBase: 0.95, // radians, gap width at the start of a run
    gapSpanMin: 0.7, // radians, gap width at full difficulty
    shrinkBase: 200, // px/s inward speed at the start
    shrinkMax: 460, // px/s inward speed at full difficulty
    spawnIntervalBase: 1.15, // seconds between spawns at the start
    spawnIntervalMin: 0.55, // seconds between spawns at full difficulty
    rampSeconds: 60, // time to reach full difficulty
    // --- Field --------------------------------------------------------------
    bgSectors: 6, // alternating background wedges
    fieldSpin: 0.35, // radians/s baseline rotation of the whole field
    colors: {
        bg: '#0d0f1e',
        bgWedgeA: '#12152b',
        bgWedgeB: '#0a0c18',
        hub: '#e8ecff',
        player: '#ffd23f',
        text: '#e8ecff',
        death: '#ff3b6b',
        // Obstacles cycle through this palette as they spawn.
        palette: ['#4cc9f0', '#f72585', '#7cff6b', '#ff9f1c', '#b57bff'],
    },
};
