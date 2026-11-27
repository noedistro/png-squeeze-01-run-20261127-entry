# png-squeeze-01 — lossless PNG squeezer

Entry for make.fun competition `png-squeeze-01-run-20261127`: one program
that reads 8 screenshots (1280×720 RGBA) from `/input/<id>/image.png` and
writes each back as a lossless PNG in as few bytes as it can, to
`/output/<id>/image.png`, in a single run.

## How it works

- Decode the stored input PNG to RGBA.
- Screen candidate forms — palette (by count / by luminance) when the image
  has at most 256 colours, grey / grey+alpha / RGB / RGBA channel forms,
  plus tRNS-key forms when one fully transparent value applies — each with
  fixed, minsum, pairs and brute-force per-row filter choices, weighed by
  zlib level 6. Fully transparent pixels keep their exact RGB.
- Write the winning form with an optimal-parsing (zopfli-style) DEFLATE
  encoder: hash-chain match finding, shortest-path parse over literal /
  match options with an iterated Huffman cost model, and the smallest of
  stored / fixed / dynamic Huffman encodings per block. The final stream is
  the smaller of the optimal parse and zlib level 9, by exact byte count.
- Deterministic: fixed work quotas only, no clock, no randomness, no
  environment as a source of variation. Per-image failures fall back to a
  verbatim copy of the input; the run never aborts on one bad instance and
  never removes the output directory (it only creates directories and
  writes files).

## Run locally

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Requires Node 22 (the grader runs Node 22.23.4; the program uses erasable-
syntax TypeScript only and Node built-in modules). No dependencies to
install.

## Layout

- `main.ts` — entrypoint: list instances, screen, encode, write.
- `src/png.ts` — PNG codec: CRC-32, chunk writer, strict decoder, filters.
- `src/analyse.ts` — image analysis, palette / channel / tRNS-key forms.
- `src/filter.ts` — per-row filter choice (fixed, minsum, pairs, brute).
- `src/deflate.ts` — optimal-parsing DEFLATE encoder.

## Licence

MIT. The PNG codec / filter logic is derived from make.fun's kit code (MIT)
and pngjs (MIT) via the baseline; see the attribution comments in the
sources. The DEFLATE encoder was written fresh for this entry.
