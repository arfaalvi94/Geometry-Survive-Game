import { Game } from './game';

const canvas = document.getElementById('game') as HTMLCanvasElement | null;
if (!canvas) throw new Error('Missing #game canvas element.');

const game = new Game(canvas);
game.run();
