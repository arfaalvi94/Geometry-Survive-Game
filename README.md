# Spinova

A minimalist twitch-survival game built with vanilla TypeScript + HTML5 Canvas.
Slide a dot around a hub and slip through the gap in each closing shape.

## Quick start

```bash
npm install
npm run dev      # play at http://localhost:5173
```

Build a static bundle:

```bash
npm run build    # outputs to dist/
npm run preview  # serve the built bundle
```

Controls: **←/→** or **A/D** (or hold the left/right half of the screen) to slide, **Space** or tap to start. **S** / **H** switch Shapes (Circles/Mixed) and Speed (Normal → Hyper → Super Hyper) on the menu; **M** mutes. After a crash: **C** continue (watch an ad, 3 per run), **Space** restart, **Esc** main menu.

## Make it yours

- Rename the game: change the title in `index.html` and `src/game.ts`, and the
  `name` in `package.json`.
- All feel/balance lives in `src/config.ts`.
- The full design + roadmap for extending it (ideally with Claude Code) is in
  `CLAUDE.md`.

No image or audio assets are required — everything is drawn from geometry. If you
add music, use your own or royalty-free tracks.
