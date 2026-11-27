// png-squeeze-01 entry: squeeze 1280x720 RGBA screenshots into the smallest
// lossless PNG. Pipeline: decode the stored PNG, screen palette / grey / RGB /
// RGBA forms with fixed / minsum / pairs / brute-force filter choices at zlib
// level 6, then write the winner with the best final deflate stream.
// No clock, no randomness, no environment as a source of variation: the same
// input bytes always produce the same output bytes. Never removes the output
// directory (the grader mounts /output as a volume): only mkdir + write.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { decodePng, pngOf, ihdrOf } from './src/png.ts';
import { formsOf, chunkBytes } from './src/analyse.ts';
import { filteredAll } from './src/filter.ts';
import { optimalDeflate } from './src/deflate.ts';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const SCREEN = { level: 6, memLevel: 8 };

/**
 * Screen one image: every form, every filter choice, weighed by zlib level 6.
 * Returns the winning {form, choice, data, zlib, bytes}.
 */
export function screenImage(rgba, width, height, brute = true) {
  let best = null;
  for (const form of formsOf(rgba)) {
    const chunks = chunkBytes(form);
    // Fixed filter 3 (Average) whole-image never wins screening on practice
    // (it loses by 25–45% everywhere), so it is not tried at all.
    const choices = [...form.filters];
    const usable = brute ? choices : choices.filter((c) => c !== 'brute');
    // One shared pass over the rows for every choice of this form.
    const datas = filteredAll(form.samples, width, height, form.bpp, usable);
    for (const choice of usable) {
      const data = datas.get(choice);
      const zlib = deflateSync(data, SCREEN);
      const bytes = zlib.length + chunks;
      if (best === null || bytes < best.bytes) {
        best = { form, choice, data, zlib: new Uint8Array(zlib.buffer, zlib.byteOffset, zlib.length), bytes };
      }
    }
  }
  return best;
}

/** The PNG of an image of `form` whose IDAT holds the zlib stream `idat`. */
export function pngOfForm(width, height, form, idat) {
  const chunks = [['IHDR', ihdrOf(width, height, form.colourType)]];
  if (form.plte !== null) chunks.push(['PLTE', form.plte]);
  if (form.trns !== null) chunks.push(['tRNS', form.trns]);
  chunks.push(['IDAT', idat]);
  chunks.push(['IEND', new Uint8Array(0)]);
  return pngOf(chunks);
}

/**
 * Final deflate for a screened winner: the smaller of the optimal-parse
 * stream and zlib level 9, by exact byte count — so the entry is never
 * worse than the level-9 pipeline on any image. The optimal parse runs
 * ONLY when the screening winner's filter choice is adaptive (minsum /
 * pairs / brute): measured on the practice set (Node 22.23.4), a fixed
 * filter-0 winner gains 0 bytes from even a cheap optimal parse
 * (chain 32 / 1 pass) and at most 192–1,654 bytes from the most expensive
 * one, while an adaptive winner gains 7,296–12,321 bytes — the parse is
 * where the filter search found per-row structure worth exploiting, and
 * skipping it elsewhere is what fits the 60 s wall (round 1 timed out at
 * 39.1 s local running the parse on all 8). The rule is a function of the
 * screening outcome, never of the instance id, so it generalises to the
 * scored set. Quotas are fixed by the filtered data's size (the plan's
 * equalisation principle): small data (palette/grey, 922,320 bytes) gets
 * chain 256 and 4 cost-model passes; large channel data (1.8–3.7 MB)
 * gets chain 128, 3 passes and the good-match cut. Pass 0 always seeds
 * from match records.
 */
export function finalDeflate(data, form, choice) {
  const l9 = deflateSync(data, { level: 9 });
  if (typeof choice === 'number') return l9;
  const small = data.length <= 1048576;
  const chain = small ? 256 : 128;
  const passes = small ? 4 : 3;
  // The good-match cut applies on all parsed data: on small data it was
  // measured to save ~1 s a set for +21 bytes (i004, chain 256); on large
  // data it saves ~5.4 s a set for +1,137 bytes at chain 256.
  const goodLen = 64;
  const blockSize = form.colourType === 3 ? data.length : 1048576;
  const opt = optimalDeflate(data, chain, blockSize, passes, goodLen, true);
  return opt.length <= l9.length ? opt : l9;
}

/** Encode one RGBA image (1280x720) to its smallest PNG bytes. */
export function encodeImage(rgba, width, height) {
  const best = screenImage(rgba, width, height, true);
  const stream = finalDeflate(best.data, best.form, best.choice);
  const out = pngOfForm(width, height, best.form, stream);
  if (out.length > 4194304) return null;
  return out;
}

/** Process one instance: decode, encode, write. Falls back to a verbatim copy on any failure. */
function processInstance(id) {
  const inPath = join(I, id, 'image.png');
  const outDir = join(O, id);
  const outPath = join(outDir, 'image.png');
  let input = null;
  try {
    const st = statSync(inPath);
    if (!st.isFile()) return;
    input = readFileSync(inPath);
  } catch {
    return; // input cannot be read at all: skip the instance, keep the run alive
  }
  try {
    mkdirSync(outDir, { recursive: true });
    const dec = decodePng(input, { width: 1280, height: 720 });
    if (!dec.ok) throw new Error(dec.why);
    const out = encodeImage(dec.rgba, dec.width, dec.height);
    if (out === null) throw new Error('encoded answer over 4 MiB');
    writeFileSync(outPath, out);
  } catch (err) {
    // Any failure: write the input bytes verbatim if readable (a valid stored
    // PNG stays a valid 0-point answer; a malformed one stays unanswered),
    // never leave the instance unwritten, never abort the run.
    try {
      mkdirSync(outDir, { recursive: true });
      writeFileSync(outPath, input);
    } catch {
      // nothing more can be done for this instance
    }
    process.stderr.write(`png-squeeze: ${id}: ${err && err.message ? err.message : err}\n`);
  }
}

let ids = [];
try {
  ids = readdirSync(I).sort();
} catch {
  ids = [];
}
for (const id of ids) {
  try {
    if (!existsSync(join(I, id, 'image.png'))) continue;
    processInstance(id);
  } catch {
    // never let one instance kill the run
  }
}
