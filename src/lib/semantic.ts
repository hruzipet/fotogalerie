import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Czech free-text search by image content: multilingual CLIP text tower (512-dim, same space as clip-ViT-B-32).
const hiddenSize = 768;
const dim = 512;
const minSimilarity = 0.26;
const minBestSimilarity = 0.27;
const maxBelowBest = 0.035;
const minProbability = 0.6;
const backgroundTexts = [
  "a photo", "a blurry photo", "a photo of something", "a photo of a person", "a photo of people",
  "a photo of an indoor room", "a photo outdoors", "a photo of an object", "a close-up photo",
];

type Embed = (text: string) => Promise<Float32Array>;
let model: Promise<{ embed: Embed; background: Float32Array[] }> | undefined;

export function semanticModelDir(): string | undefined {
  const dir = process.env.SEMANTIC_MODEL_DIR;
  return dir && existsSync(join(dir, "model.onnx")) ? dir : undefined;
}

async function load(dir: string) {
  // Must be set before the native library loads, otherwise it reports usage to Microsoft.
  process.env.ORT_DISABLE_TELEMETRY = "1";
  const { InferenceSession, Tensor } = await import("onnxruntime-node");
  const { Tokenizer } = await import("@huggingface/tokenizers");
  const json = (name: string) => JSON.parse(readFileSync(join(dir, name), "utf8"));
  const tokenizer = new Tokenizer(json("tokenizer.json"), json("tokenizer_config.json"));
  const weights = readFileSync(join(dir, "dense.safetensors"));
  const dense = new Float32Array(new Uint8Array(weights.subarray(8 + Number(weights.readBigUInt64LE(0)))).buffer);
  const session = await InferenceSession.create(join(dir, "model.onnx"), { intraOpNumThreads: 1 });

  const embed: Embed = async (text) => {
    const ids = tokenizer.encode(text).ids;
    const tensor = (values: number[]) => new Tensor("int64", BigInt64Array.from(values, BigInt), [1, values.length]);
    const output = await session.run({ input_ids: tensor(ids), attention_mask: tensor(ids.map(() => 1)) });
    const hidden = output[session.outputNames[0]].data as Float32Array;
    const pooled = new Float32Array(hiddenSize);
    for (let t = 0; t < ids.length; t++) {
      for (let i = 0; i < hiddenSize; i++) pooled[i] += hidden[t * hiddenSize + i] / ids.length;
    }
    const result = new Float32Array(dim);
    for (let o = 0; o < dim; o++) {
      for (let i = 0; i < hiddenSize; i++) result[o] += dense[o * hiddenSize + i] * pooled[i];
    }
    const norm = Math.hypot(...result) || 1;
    return result.map((v) => v / norm);
  };

  const background: Float32Array[] = [];
  for (const text of backgroundTexts) background.push(await embed(text));
  return { embed, background };
}

function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < dim; i++) sum += a[i] * b[i];
  return sum;
}

/** Photos that match the query clearly better than generic captions and nearly as well as the best hit. */
export function rankPhotos(
  query: Float32Array,
  background: Float32Array[],
  photos: Iterable<{ id: string; embedding: Float32Array }>
): string[] {
  const rivals = background.filter((b) => dot(b, query) < 0.9);
  const hits: { id: string; score: number }[] = [];
  let best = 0;
  for (const { id, embedding } of photos) {
    const score = dot(embedding, query);
    if (score < minSimilarity) continue;
    const odds = rivals.reduce((sum, b) => sum + Math.exp(100 * (dot(embedding, b) - score)), 0);
    if (1 / (1 + odds) < minProbability) continue;
    hits.push({ id, score });
    best = Math.max(best, score);
  }
  if (best < minBestSimilarity) return [];
  return hits.filter((h) => h.score >= best - maxBelowBest).map((h) => h.id);
}

const recent = new Map<string, { expires: number; ids: string[] }>();

export async function semanticSearch(
  text: string,
  photos: () => Iterable<{ id: string; embedding: Float32Array }>
): Promise<string[]> {
  const dir = semanticModelDir();
  if (!dir) return [];
  // Cached so that paging through results does not rescan the library.
  const cached = recent.get(text);
  if (cached && cached.expires > Date.now()) return cached.ids;
  model ??= load(dir);
  const { embed, background } = await model;
  const ids = rankPhotos(await embed(text), background, photos());
  recent.set(text, { expires: Date.now() + 10 * 60 * 1000, ids });
  if (recent.size > 20) recent.delete(recent.keys().next().value!);
  return ids;
}
