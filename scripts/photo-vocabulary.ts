/**
 * Computes the text embeddings of the photo vocabulary (src/lib/photoSuggestions/vocabulary.ts)
 * with the text half of MobileCLIP, so the app only needs the image half: the result is
 * src/lib/photoSuggestions/vocabulary.embeddings.json, one int8 vector per entry.
 *
 * Run with `npm run photo-vocabulary`; it installs Transformers.js for the run only (it
 * brings several hundred MB of native code the app does not need).
 */
import { writeFileSync } from 'node:fs';
import { AutoTokenizer, CLIPTextModelWithProjection } from '@huggingface/transformers';
import { VOCABULARY } from '../src/lib/photoSuggestions/vocabulary.ts';
import { MODEL, promptOf } from '../src/lib/photoSuggestions/model.ts';

const tokenizer = await AutoTokenizer.from_pretrained(MODEL.id, { revision: MODEL.revision });
const textModel = await CLIPTextModelWithProjection.from_pretrained(MODEL.id, {
  revision: MODEL.revision,
  dtype: 'fp32',
});

const prompts = VOCABULARY.map((entry) => promptOf(entry.prompt));
const inputs = tokenizer(prompts, { padding: 'max_length', truncation: true });
const { text_embeds } = await textModel(inputs);
const vectors = text_embeds.normalize().tolist() as number[][];

// One scale for all: the vectors are unit length, so their entries stay well below 1
const scale = vectors.flat().reduce((max, value) => Math.max(max, Math.abs(value)), 0) / 127;
const bytes = Int8Array.from(vectors.flat().map((value) => Math.round(value / scale)));

const out = new URL('../src/lib/photoSuggestions/vocabulary.embeddings.json', import.meta.url);
writeFileSync(
  out,
  JSON.stringify(
    {
      model: `${MODEL.id}@${MODEL.revision}`,
      dimensions: vectors[0].length,
      scale,
      prompts,
      vectors: Buffer.from(bytes.buffer).toString('base64'),
    },
    null,
    2
  ) + '\n'
);
console.log(`${prompts.length} embeddings written to ${out.pathname}`);
