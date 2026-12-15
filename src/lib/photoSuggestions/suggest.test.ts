import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  centerSquare,
  decodeEmbeddings,
  pixelValues,
  probabilities,
  suggestionsFrom,
  type VocabularyEmbeddings,
} from './suggest';
import { MODEL, promptOf } from './model';
import { VOCABULARY, type VocabularyEntry } from './vocabulary';
import embeddings from './vocabulary.embeddings.json';

const entry = (title: string, ...categories: string[]): VocabularyEntry => ({
  title,
  en: title,
  prompt: title,
  categories,
});

describe('vocabulary embeddings', () => {
  it('belong to the current vocabulary (else run npm run photo-vocabulary)', () => {
    expect(embeddings.prompts).toEqual(VOCABULARY.map((e) => promptOf(e.prompt)));
    expect(embeddings.model).toBe(`${MODEL.id}@${MODEL.revision}`);
  });

  it('decode to one unit-length vector per entry', () => {
    const vectors = decodeEmbeddings(embeddings);
    expect(vectors).toHaveLength(VOCABULARY.length);
    for (const vector of vectors) {
      expect(vector).toHaveLength(embeddings.dimensions);
      const length = Math.hypot(...vector);
      expect(length).toBeGreaterThan(0.98);
      expect(length).toBeLessThan(1.02);
    }
  });

  it('decode negative bytes', () => {
    const data: VocabularyEmbeddings = {
      model: '',
      dimensions: 2,
      scale: 0.5,
      prompts: [],
      vectors: btoa(String.fromCharCode(0xfe, 4)),
    };
    expect(Array.from(decodeEmbeddings(data)[0])).toEqual([-1, 2]);
  });

  it('name default categories, the current ones first', () => {
    // English names of the default tree and of the older one (migration 0032)
    const read = (file: string) => readFileSync(file, 'utf8');
    const quoted = (text: string) => [...text.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
    const current = new Set(quoted(read('backend/src/modules/categories.rs')));
    const older = new Set(
      [...read('backend/migrations/0032_more_categories.sql').matchAll(/'((?:[^']|'')*)'/g)].map(
        (m) => m[1].replace("''", "'")
      )
    );
    for (const e of VOCABULARY) {
      expect(e.categories.length, e.title).toBeGreaterThan(0);
      expect(current.has(e.categories[0]), `${e.title}: ${e.categories[0]}`).toBe(true);
      for (const name of e.categories) {
        expect(current.has(name) || older.has(name), `${e.title}: ${name}`).toBe(true);
      }
    }
  });
});

describe('probabilities', () => {
  it('favour the text closest to the image and add up to 1', () => {
    const texts = [Float32Array.of(1, 0), Float32Array.of(0, 1)];
    const probs = probabilities([0.9, 0.1], texts);
    expect(probs[0]).toBeGreaterThan(0.99);
    expect(probs[0] + probs[1]).toBeCloseTo(1);
  });
});

describe('suggestionsFrom', () => {
  const vocabulary = [
    entry('Laufrad', 'Balance bikes', "Children's vehicles"),
    entry('Schlafsack', 'Baby clothes'),
    entry('Schlafsack', 'Camping & outdoor'),
    entry('Puppe', 'Dolls & plush'),
  ];
  // A German instance keeps the English name as translation, an English one as label
  const categories = [
    { _id: 'vehicles', label: 'Kinderfahrzeuge', translations: { en: "Children's vehicles" } },
    { _id: 'baby', label: 'baby clothes' },
  ];

  it('suggests the likely ones with the first category the instance has', () => {
    expect(suggestionsFrom([0.7, 0.2, 0.05, 0.05], vocabulary, categories)).toEqual([
      { title: 'Laufrad', en: 'Laufrad', confidence: 0.7, categoryId: 'vehicles' },
      { title: 'Schlafsack', en: 'Schlafsack', confidence: 0.2, categoryId: 'baby' },
    ]);
  });

  it('names one title only once and leaves out unknown categories', () => {
    const suggestions = suggestionsFrom([0.1, 0.4, 0.45, 0.05], vocabulary, categories);
    expect(suggestions.map((s) => [s.title, s.categoryId])).toEqual([
      ['Schlafsack', undefined],
      ['Laufrad', 'vehicles'],
    ]);
  });

  it('skips categories the bazaars do not take', () => {
    const [first] = suggestionsFrom([0.9, 0, 0, 0.1], vocabulary, categories, () => false);
    expect(first).toEqual({ title: 'Laufrad', en: 'Laufrad', confidence: 0.9 });
  });

  it('suggests nothing when the model is unsure', () => {
    expect(suggestionsFrom([0.12, 0.11, 0.1, 0.1], vocabulary, categories)).toEqual([]);
  });
});

describe('image input', () => {
  it('cuts the centre square', () => {
    expect(centerSquare(400, 300)).toEqual({ x: 50, y: 0, side: 300 });
    expect(centerSquare(300, 500)).toEqual({ x: 0, y: 100, side: 300 });
  });

  it('puts the channels first and scales to 0–1', () => {
    const rgba = [255, 0, 51, 255, 0, 102, 255, 255];
    const one = pixelValues(rgba, 1);
    expect(one).toHaveLength(3);
    expect([one[0], one[1]]).toEqual([1, 0]);
    expect(one[2]).toBeCloseTo(0.2);
    const two = pixelValues([...rgba, ...rgba], 2);
    expect(two).toHaveLength(12);
    expect(Array.from(two.slice(0, 4))).toEqual([1, 0, 1, 0]);
  });
});
