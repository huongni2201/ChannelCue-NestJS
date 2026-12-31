import fs from 'node:fs';
import path from 'node:path';

/** Thư mục Rust giả, tách biệt bản cài và giọng thật. */
export function fakeVieneu(dir: string) {
  const home = path.join(dir, 'VieNeu thử');
  const bin = path.join(home, 'vieneu.mjs');
  const models = path.join(home, 'models');
  const presets = path.join(models, 'voices_v3_turbo.json');
  const weights = path.join(models, 'vieneu-tts-v3-turbo', 'gguf', 'vieneu-v3-turbo-q8_0.gguf');
  fs.mkdirSync(path.dirname(weights), { recursive: true });
  fs.writeFileSync(weights, 'fake');
  fs.writeFileSync(path.join(models, 'sea_g2p.bin'), 'fake');
  fs.writeFileSync(presets, JSON.stringify({ presets: { 'Trúc Ly': {} } }));
  fs.writeFileSync(bin, 'process.exit(1)');
  delete process.env.VIENEU_HOME;
  process.env.VIENEU_RUST = bin;
  return { bin, presets, weights };
}
