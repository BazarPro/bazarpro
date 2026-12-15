/**
 * Runs the image model in the browser (ONNX Runtime, WebAssembly): the photo never leaves
 * the device. Loaded on demand only; model and runtime come from the app's own server.
 */
import * as ort from 'onnxruntime-web/wasm';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import modelUrl from '../../../models/mobileclip-s0-vision-fp16.onnx?url';
import { MODEL } from './model';
import { centerSquare, decodeEmbeddings, pixelValues, probabilities } from './suggest';
import embeddings from './vocabulary.embeddings.json';

ort.env.wasm.wasmPaths = { wasm: wasmUrl };
// Several threads need a cross-origin isolated page; one is fast enough for one photo
ort.env.wasm.numThreads = 1;

let session: Promise<ort.InferenceSession> | null = null;
const texts = decodeEmbeddings(embeddings);

function loadSession() {
  session ??= ort.InferenceSession.create(modelUrl, { executionProviders: ['wasm'] });
  // A failed load (e.g. offline) may be tried again
  session.catch(() => (session = null));
  return session;
}

/** Starts loading the model, e.g. as soon as a photo is chosen. */
export function preload(): void {
  void loadSession().catch(() => undefined);
}

async function toPixels(file: Blob): Promise<Float32Array> {
  const bitmap = await createImageBitmap(file);
  try {
    const size = MODEL.inputSize;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('no 2d canvas');
    context.imageSmoothingQuality = 'high';
    const { x, y, side } = centerSquare(bitmap.width, bitmap.height);
    context.drawImage(bitmap, x, y, side, side, 0, 0, size, size);
    return pixelValues(context.getImageData(0, 0, size, size).data, size);
  } finally {
    bitmap.close();
  }
}

/** How much the photo resembles each vocabulary entry, in the vocabulary's order. */
export async function recognize(file: Blob): Promise<number[]> {
  const [model, pixels] = await Promise.all([loadSession(), toPixels(file)]);
  const size = MODEL.inputSize;
  const input = new ort.Tensor('float32', pixels, [1, 3, size, size]);
  const output = await model.run({ [model.inputNames[0]]: input });
  const embedding = output[model.outputNames[0]].data as Float32Array;
  return probabilities(embedding, texts);
}
