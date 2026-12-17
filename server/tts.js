// Voix de synthèse Supertonic 3 (Supertone Inc.), calculées sur notre serveur : ni compte, ni clé, ni quota.
// Adapté de l'exemple Node.js officiel, licence MIT. Modèle sous licence OpenRAIL-M : voir MODELE.md.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as ort from 'onnxruntime-node';
import { Mp3Encoder } from '@breezystack/lamejs';

export const VOICES = { f: ['F1', 'F2', 'F3', 'F4', 'F5'], m: ['M1', 'M2', 'M3', 'M4', 'M5'] };

const clean = text => {
  let t = text.normalize('NFKD').replace(/[–—‑]/g, '-').replace(/[“”«»]/g, '"').replace(/[‘’´`]/g, "'").replace(/[_[\]|/#→←♥☆♡©\\<>]/g, ' ')
    .replace(/\s+([,.!?;:])/g, '$1').replace(/\s+/g, ' ').trim();
  if (!/[.!?;:,'")}…]$/.test(t)) t += '.';
  return `<fr>${t}</fr>`;
};

// Le modèle est plus juste sur des passages de moins de 300 caractères.
export function chunks(text, max = 260) {
  const out = [];
  for (const s of text.match(/[^.!?…]+[.!?…"»)]*\s*|[.!?…]+\s*/g) || [text]) {
    const last = out.length - 1;
    if (last >= 0 && out[last].length + s.length <= max) { out[last] += s; continue; }
    let rest = s;
    while (rest.length > max) {
      let cut = Math.max(rest.lastIndexOf(',', max), rest.lastIndexOf(';', max)) + 1;
      if (cut < 40) cut = rest.lastIndexOf(' ', max);
      if (cut < 1) cut = max;
      out.push(rest.slice(0, cut)); rest = rest.slice(cut);
    }
    out.push(rest);
  }
  return out.map(s => s.trim()).filter(s => /[\p{L}\p{N}]/u.test(s));
}

const noise = n => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()); return a; };

export async function loadTts(dir, { threads = 1, gpu = false } = {}) {
  const o = { executionProviders: gpu ? ['dml'] : ['cpu'], intraOpNumThreads: threads, interOpNumThreads: 1, enableCpuMemArena: false, enableMemPattern: false };
  const cfg = JSON.parse(await readFile(join(dir, 'onnx/tts.json'), 'utf8'));
  const index = JSON.parse(await readFile(join(dir, 'onnx/unicode_indexer.json'), 'utf8'));
  const net = {};
  // L'un après l'autre, pour limiter le pic de mémoire.
  for (const n of ['vector_estimator', 'vocoder', 'text_encoder', 'duration_predictor']) net[n] = await ort.InferenceSession.create(join(dir, `onnx/${n}.onnx`), o);
  const rate = cfg.ae.sample_rate, chunk = cfg.ae.base_chunk_size * cfg.ttl.chunk_compress_factor, dim = cfg.ttl.latent_dim * cfg.ttl.chunk_compress_factor;
  const styles = new Map();
  const style = async v => {
    if (!styles.has(v)) {
      const s = JSON.parse(await readFile(join(dir, `voice_styles/${v}.json`), 'utf8'));
      const t = x => new ort.Tensor('float32', Float32Array.from(x.data.flat(Infinity)), x.dims);
      styles.set(v, { ttl: t(s.style_ttl), dp: t(s.style_dp) });
    }
    return styles.get(v);
  };
  const ones = (n, dims) => new ort.Tensor('float32', new Float32Array(n).fill(1), dims);

  async function say(text, st, steps, speed) {
    const ids = BigInt64Array.from([...clean(text)], c => BigInt(Math.max(0, index[c.charCodeAt(0)] ?? 0))), n = ids.length;
    const text_ids = new ort.Tensor('int64', ids, [1, n]), text_mask = ones(n, [1, 1, n]);
    const { duration } = await net.duration_predictor.run({ text_ids, style_dp: st.dp, text_mask });
    const samples = Math.floor(duration.data[0] / speed * rate), L = Math.ceil(samples / chunk);
    const { text_emb } = await net.text_encoder.run({ text_ids, style_ttl: st.ttl, text_mask });
    let latent = new ort.Tensor('float32', noise(dim * L), [1, dim, L]);
    const latent_mask = ones(L, [1, 1, L]), total_step = new ort.Tensor('float32', [steps], [1]);
    for (let i = 0; i < steps; i++) latent = (await net.vector_estimator.run({ noisy_latent: latent, text_emb, style_ttl: st.ttl, text_mask, latent_mask, total_step, current_step: new ort.Tensor('float32', [i], [1]) })).denoised_latent;
    const { wav_tts } = await net.vocoder.run({ latent });
    return wav_tts.data.subarray(0, samples);
  }

  return {
    rate,
    async synth(text, voice, { steps = 8, speed = 1.05 } = {}) {
      const st = await style(voice), parts = [];
      for (const c of chunks(text)) { if (parts.length) parts.push(new Float32Array(rate * 0.22)); parts.push(await say(c, st, steps, speed)); }
      const pcm = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
      let at = 0; for (const p of parts) { pcm.set(p, at); at += p.length; }
      return pcm;
    },
  };
}

/** Niveau harmonisé puis compression MP3. */
export function toMp3(pcm, rate, kbps = 64) {
  let peak = 0, sum = 0, n = 0;
  for (const x of pcm) { const a = Math.abs(x); if (a > peak) peak = a; if (a > 0.01) { sum += x * x; n++; } }
  const rms = Math.sqrt(sum / (n || 1)), gain = Math.min(0.12 / (rms || 1), 0.95 / (peak || 1), 6);
  const s = new Int16Array(pcm.length);
  for (let i = 0; i < s.length; i++) s[i] = Math.max(-1, Math.min(1, pcm[i] * gain)) * 32767;
  const enc = new Mp3Encoder(1, rate, kbps), out = [];
  for (let i = 0; i < s.length; i += 1152) out.push(Buffer.from(enc.encodeBuffer(s.subarray(i, i + 1152))));
  out.push(Buffer.from(enc.flush()));
  return Buffer.concat(out);
}
