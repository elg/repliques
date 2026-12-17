// Récupère le modèle de voix depuis sa source officielle, une fois par démarrage du serveur.
import { createWriteStream } from 'node:fs';
import { mkdir, stat, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const SOURCE = 'https://huggingface.co/Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323/';
const FILES = ['onnx/tts.json', 'onnx/unicode_indexer.json', 'onnx/duration_predictor.onnx', 'onnx/text_encoder.onnx', 'onnx/vector_estimator.onnx', 'onnx/vocoder.onnx', ...['F', 'M'].flatMap(g => [1, 2, 3, 4, 5].map(n => `voice_styles/${g}${n}.json`))];

export async function ensureModel(dir) {
  await Promise.all(FILES.map(async f => {
    const to = join(dir, f);
    if (await stat(to).catch(() => null)) return;
    await mkdir(dirname(to), { recursive: true });
    const r = await fetch(SOURCE + f);
    if (!r.ok) throw new Error(`Modèle indisponible : ${f} (${r.status})`);
    await pipeline(Readable.fromWeb(r.body), createWriteStream(to + '.part'));
    await rename(to + '.part', to);
  }));
  return dir;
}
