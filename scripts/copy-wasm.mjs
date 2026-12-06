// Copies build outputs into app/: engine.wasm (from Rust) and three.js (from npm).
import { copyFileSync, mkdirSync } from 'node:fs';
mkdirSync('app/vendor', { recursive: true });
copyFileSync('engine/target/wasm32-unknown-unknown/release/vlab_engine.wasm', 'app/engine.wasm');
copyFileSync('node_modules/three/build/three.module.min.js', 'app/vendor/three.module.min.js');
console.log('engine.wasm + three.js -> app/');
