import concepts from "./clip-concepts.json";

export const CLIP_MODEL = "clip-ViT-B-32";
export const CLIP_TAGS_VERSION = "3";

const dim = 512;
const minProbability = 0.5;
const vectors = new Float32Array(new Uint8Array(Buffer.from(concepts.vectors, "base64")).buffer);
const classCount = vectors.length / dim;

export function clipTags(embedding: Float32Array): string[] {
  if (embedding.length !== dim) return [];
  const logits = new Float64Array(classCount);
  for (let c = 0; c < classCount; c++) {
    let dot = 0;
    for (let i = 0; i < dim; i++) dot += embedding[i] * vectors[c * dim + i];
    logits[c] = 100 * dot;
  }
  const max = Math.max(...logits);
  const weights = logits.map((v) => Math.exp(v - max));
  return concepts.tags.filter((_, j) => {
    let total = 0;
    for (const i of concepts.rivals[j]) total += weights[i];
    return weights[j] / total >= minProbability;
  });
}
