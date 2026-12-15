/**
 * From the model's view of a photo to suggestions for the item form: which entries of the
 * vocabulary it resembles, and in which of the instance's categories they belong.
 * Pure functions; the model itself runs in recognize.ts.
 */
import { MODEL } from './model';
import type { VocabularyEntry } from './vocabulary';

export interface VocabularyEmbeddings {
  model: string;
  dimensions: number;
  scale: number;
  prompts: string[];
  /** int8 vectors, one after another, base64 */
  vectors: string;
}

export interface Suggestion {
  /** German name, suggested as the title */
  title: string;
  /** English name, for the English app */
  en: string;
  /** How sure the model is, 0–1 */
  confidence: number;
  /** The first of the entry's default categories this instance has and the bazaars take */
  categoryId?: string;
}

interface CategoryLike {
  _id: string;
  label: string;
  translations?: { en?: string } | undefined;
}

/** Below this nothing is suggested: the photo shows none of the known things clearly. */
export const MIN_CONFIDENCE = 0.15;
/** Further suggestions need at least this, so a clear result does not drag noise along. */
export const MIN_ALTERNATIVE = 0.08;

/** The text embeddings as one Float32Array per vocabulary entry. */
export function decodeEmbeddings(data: VocabularyEmbeddings): Float32Array[] {
  const binary = atob(data.vectors);
  const bytes = new Int8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = (binary.charCodeAt(i) << 24) >> 24;
  const vectors: Float32Array[] = [];
  for (let start = 0; start < bytes.length; start += data.dimensions) {
    const vector = new Float32Array(data.dimensions);
    for (let i = 0; i < data.dimensions; i++) vector[i] = bytes[start + i] * data.scale;
    vectors.push(vector);
  }
  return vectors;
}

function normalize(vector: ArrayLike<number>): Float32Array {
  let sum = 0;
  for (let i = 0; i < vector.length; i++) sum += vector[i] * vector[i];
  const length = Math.sqrt(sum) || 1;
  return Float32Array.from(vector, (value) => value / length);
}

/** How much the image resembles each text, as probabilities (softmax over the cosines). */
export function probabilities(image: ArrayLike<number>, texts: Float32Array[]): number[] {
  const unit = normalize(image);
  const logits = texts.map((text) => {
    const textUnit = normalize(text);
    let dot = 0;
    for (let i = 0; i < unit.length; i++) dot += unit[i] * textUnit[i];
    return dot * MODEL.logitScale;
  });
  const max = Math.max(...logits);
  const exps = logits.map((logit) => Math.exp(logit - max));
  const total = exps.reduce((a, b) => a + b, 0);
  return exps.map((value) => value / total);
}

/**
 * Up to `limit` suggestions, most likely first; one per title (the same name may stand for
 * two things, e.g. a baby's and a camping sleeping bag). The category is matched by its
 * English name (the label of English instances, the translation of German ones); instances
 * with categories of their own still get the title.
 */
export function suggestionsFrom(
  probs: number[],
  vocabulary: VocabularyEntry[],
  categories: readonly CategoryLike[],
  isAllowed: (categoryId: string) => boolean = () => true,
  limit = 3
): Suggestion[] {
  const byName = new Map<string, CategoryLike>();
  for (const category of categories) {
    for (const name of [category.translations?.en, category.label]) {
      const key = name?.trim().toLowerCase();
      if (key && !byName.has(key)) byName.set(key, category);
    }
  }
  const ranked = probs
    .map((confidence, index) => ({ confidence, entry: vocabulary[index] }))
    .sort((a, b) => b.confidence - a.confidence);

  const suggestions: Suggestion[] = [];
  for (const { confidence, entry } of ranked) {
    if (suggestions.length >= limit) break;
    const threshold = suggestions.length === 0 ? MIN_CONFIDENCE : MIN_ALTERNATIVE;
    if (confidence < threshold) break;
    if (suggestions.some((suggestion) => suggestion.title === entry.title)) continue;
    const category = entry.categories
      .map((name) => byName.get(name.toLowerCase()))
      .find((found) => found !== undefined && isAllowed(found._id));
    suggestions.push({
      title: entry.title,
      en: entry.en,
      confidence,
      ...(category ? { categoryId: category._id } : {}),
    });
  }
  return suggestions;
}

/**
 * The model's input from the RGBA pixels of the photo, already scaled and cut to a square:
 * channels first (all red, then green, blue), 0–1, as MobileCLIP expects (no mean/std).
 */
export function pixelValues(rgba: ArrayLike<number>, size: number): Float32Array {
  const plane = size * size;
  const values = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    values[i] = rgba[i * 4] / 255;
    values[plane + i] = rgba[i * 4 + 1] / 255;
    values[2 * plane + i] = rgba[i * 4 + 2] / 255;
  }
  return values;
}

/** Where to cut the photo: the centred square of its shorter side. */
export function centerSquare(width: number, height: number) {
  const side = Math.min(width, height);
  return { x: (width - side) / 2, y: (height - side) / 2, side };
}
