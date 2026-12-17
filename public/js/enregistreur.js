// Enregistrement de sa propre voix, partagé par l'écran de répétition et la page d'enregistrement.
export const canRecord = !!(globalThis.MediaRecorder && navigator.mediaDevices?.getUserMedia);

/** Démarre l'enregistrement. Renvoie { stop(): Promise<Blob>, cancel() }. */
export async function startRecording(device = '') {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { ...(device ? { deviceId: { ideal: device } } : {}), echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
  } catch { throw new Error('Micro non autorisé. L’autoriser dans les réglages du navigateur.'); }
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 40000 }), parts = [];
  rec.ondataavailable = e => parts.push(e.data);
  rec.start();
  const release = () => stream.getTracks().forEach(t => t.stop());
  return {
    async stop() {
      await new Promise(r => setTimeout(r, 150)); // ne pas couper la dernière syllabe
      const ended = new Promise(r => { rec.onstop = r; });
      rec.stop(); await ended; release();
      return new Blob(parts, { type: rec.mimeType.split(';')[0] });
    },
    cancel() { if (rec.state !== 'inactive') rec.stop(); release(); },
  };
}
