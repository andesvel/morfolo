/** A small PNG drawn on the spot, so tests carry no binary fixtures. */
export async function pngFixture(width = 8, height = 6): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2D context");
  ctx.fillStyle = "#2f3cff";
  ctx.fillRect(0, 0, width, height);
  return canvas.convertToBlob({ type: "image/png" });
}

/** Image size as decoded by the browser. */
export async function imageSize(blob: Blob): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(blob);
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
}

/** A 16-bit PCM WAV with the same sine tone on every channel, built byte by byte. */
export function wavFixture(seconds = 0.5, sampleRate = 8000, channels = 1): Blob {
  const samples = Math.round(seconds * sampleRate);
  const frameBytes = channels * 2;
  const dataBytes = samples * frameBytes;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * frameBytes, true);
  view.setUint16(32, frameBytes, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples; i++) {
    const value = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 12000);
    for (let channel = 0; channel < channels; channel++) {
      view.setInt16(44 + i * frameBytes + channel * 2, value, true);
    }
  }
  return new Blob([buffer], { type: "audio/wav" });
}

/** A short silent WEBM, recorded from a canvas. */
export async function webmFixture(width = 160, height = 120, ms = 400): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2D context");
  const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: "video/webm" });
  const chunks: Blob[] = [];
  recorder.ondataavailable = ({ data }) => chunks.push(data);
  const stopped = new Promise((resolve) => (recorder.onstop = resolve));
  recorder.start();
  // The stream only emits a frame when the canvas changes.
  let frame = 0;
  const timer = setInterval(() => {
    ctx.fillStyle = `hsl(${(frame * 30) % 360} 80% 50%)`;
    ctx.fillRect((frame * 7) % width, 0, width / 2, height);
    frame++;
  }, 33);
  await new Promise((resolve) => setTimeout(resolve, ms));
  clearInterval(timer);
  recorder.stop();
  await stopped;
  return new Blob(chunks, { type: "video/webm" });
}
