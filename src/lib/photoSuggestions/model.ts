/**
 * The model behind the photo suggestions: MobileCLIP-S0 by Apple (ml-mobileclip, Apple
 * sample code licence), as ONNX from Hugging Face. Only its image half runs in the browser;
 * the texts it compares with are embedded ahead of time (scripts/photo-vocabulary.ts).
 * Plain module without browser APIs: the scripts import it too.
 */
export const MODEL = {
  id: 'Xenova/mobileclip_s0',
  revision: '757d59c9c6870a76a4b0306f05f5061bca15c39f',
  /**
   * fp16: half the size of fp32 with the same results. The 12 MB int8 file is useless,
   * quantising this model's image half ruins it.
   */
  file: 'onnx/vision_model_fp16.onnx',
  sha256: '22b1d36ecc6837e8205aee05003440a25e1c1ee0c7e2945dbb9dd597211c59dc',
  size: 22_876_479,
  /** Square input; the photo is scaled to this shortest edge and cut to the centre. */
  inputSize: 256,
  /** CLIP's temperature: similarities times this go into the softmax. */
  logitScale: 100,
} as const;

/** Where scripts/fetch-photo-model.ts puts the file; the app bundles it from there. */
export const MODEL_PATH = 'models/mobileclip-s0-vision-fp16.onnx';

/** The sentence a vocabulary prompt is embedded in; CLIP is trained on photo captions. */
export function promptOf(prompt: string): string {
  return `a photo of ${prompt}.`;
}
