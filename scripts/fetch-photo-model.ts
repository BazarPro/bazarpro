/**
 * Downloads the image model of the photo suggestions (src/lib/photoSuggestions/model.ts)
 * once into models/, checked against its SHA-256. The app serves it itself, so photos and
 * visitors never reach a third party. Runs before `dev` and the builds; with `--optional`
 * (dev) a failed download only warns: everything but the suggestions works without it.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL, MODEL_PATH } from '../src/lib/photoSuggestions/model.ts';

const target = fileURLToPath(new URL(`../${MODEL_PATH}`, import.meta.url));
const optional = process.argv.includes('--optional');

const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

async function main() {
  if (existsSync(target) && sha256(readFileSync(target)) === MODEL.sha256) return;

  const url = `https://huggingface.co/${MODEL.id}/resolve/${MODEL.revision}/${MODEL.file}`;
  console.log(`Downloading the photo model (${Math.round(MODEL.size / 1e6)} MB) from ${url}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  const data = new Uint8Array(await response.arrayBuffer());
  const hash = sha256(data);
  if (hash !== MODEL.sha256) throw new Error(`unexpected SHA-256 ${hash}`);

  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(`${target}.part`, data);
  renameSync(`${target}.part`, target);
}

main().catch((error: unknown) => {
  const message = `Photo model could not be fetched: ${error instanceof Error ? error.message : error}`;
  if (!optional) {
    console.error(message);
    process.exit(1);
  }
  console.warn(`${message}. Photo suggestions stay off until it is there.`);
});
