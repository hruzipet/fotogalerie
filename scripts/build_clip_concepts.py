#!/usr/bin/env python3
"""Regenerate src/lib/clip-concepts.json after changing tags or prompts.

Run with .venv-ai/bin/python, then bump CLIP_TAGS_VERSION in src/lib/clip-tags.ts.
"""

import base64
import json
from pathlib import Path

import numpy as np
from sentence_transformers import SentenceTransformer

CONCEPTS: dict[str, list[str]] = {
    "pes": ["a photo of a dog"],
    "kočka": ["a photo of a cat"],
    "moře": ["a photo of the sea", "a photo of the ocean and coast"],
    "pláž": ["a photo of a beach"],
    "západ slunce": ["a photo of a sunset"],
    "hory": ["a photo of mountains"],
    "sníh": ["a photo of snow", "a snowy winter landscape"],
    "les": ["a photo of a forest"],
    "jezero": ["a photo of a lake or pond"],
    "jezírko": ["a photo of a small garden pond"],
    "ryby": ["a photo of fish"],
    "zahrada": ["a photo of a garden"],
    "vánoce": ["a photo of a christmas tree", "christmas decorations"],
    "oslava": ["a photo of a birthday party celebration"],
    "rodina": ["a photo of a family group posing together"],
    "děti": ["a photo of a child", "a photo of children playing"],
    "jídlo": ["a photo of food on a plate"],
    "zmrzlina": ["a photo of ice cream"],
    "auto": ["a photo of a car"],
    "kolo": ["a photo of a bicycle"],
    "loď": ["a photo of a boat or ship"],
    "člun": ["a photo of an inflatable boat or kayak"],
    "rybaření": ["a photo of a person fishing with a fishing rod"],
    "bazén": ["a photo of a swimming pool"],
    "koupání": ["a photo of people swimming in water"],
    "lyžování": ["a photo of people skiing"],
    "stan": ["a photo of a camping tent"],
    "kemp": ["a photo of a campsite with caravans"],
    "dort": ["a photo of a cake"],
    "grilování": ["a photo of a barbecue grill"],
    "fotbal": ["a photo of a soccer game"],
    "květiny": ["a close-up photo of flowers"],
    "duha": ["a photo of a rainbow in the sky"],
    "letadlo": ["a photo of an airplane"],
    "vlak": ["a photo of a train"],
    "kůň": ["a photo of a horse"],
    "portrét": ["a close-up portrait of a face", "a selfie"],
    "město": ["a photo of a city street"],
    "hrad": ["a photo of a castle"],
    "noc": ["a photo taken outdoors at night"],
    "sport": ["a photo of people doing sports"],
    "dovolená": ["a vacation travel photo"],
    "svatba": ["a photo of a wedding bride and groom"],
    "dokument": ["a photo of a paper document with text", "a screenshot of a phone app"],
}

# Classes that absorb photos showing none of the concepts above.
BACKGROUND = [
    "a photo", "a blurry photo", "a photo of an indoor room", "a photo of a person",
    "a photo of an object", "a photo of a house", "a photo of a landscape",
    "a photo of furniture", "a photo of a wall", "a photo of a toy",
    "a photo of clothes", "a photo of tools and machines", "a photo of an animal",
    "a photo of a zoo animal such as a deer, elephant or antelope", "a photo of bread and pastry",
    "a photo of a finger covering the camera lens", "a photo of a church or a tower",
]

# Tags that can describe the same photo must not compete with each other.
GROUPS = [
    ["moře", "pláž", "jezero", "koupání", "bazén", "jezírko", "dovolená"],
    ["děti", "rodina", "oslava", "portrét", "svatba", "dort", "vánoce"],
    ["hory", "sníh", "lyžování", "les", "západ slunce", "duha"],
    ["loď", "člun", "rybaření", "jezero", "moře", "ryby", "jezírko"],
    ["stan", "kemp"],
    ["jídlo", "dort", "zmrzlina", "grilování"],
    ["město", "hrad", "noc"],
    ["sport", "fotbal", "lyžování", "kolo"],
    ["zahrada", "květiny"],
]


def main() -> None:
    model = SentenceTransformer("clip-ViT-B-32", device="cpu")

    def encode(prompts: list[str]) -> np.ndarray:
        mean = model.encode(prompts, normalize_embeddings=True).mean(axis=0)
        return mean / np.linalg.norm(mean)

    matrix = np.stack(
        [encode(p) for p in CONCEPTS.values()] + [encode([p]) for p in BACKGROUND]
    ).astype("<f4")
    out = Path(__file__).resolve().parent.parent / "src/lib/clip-concepts.json"
    data = {
        "tags": list(CONCEPTS),
        "groups": GROUPS,
        "vectors": base64.b64encode(matrix.tobytes()).decode("ascii"),
    }
    out.write_text(json.dumps(data, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{out}: {len(CONCEPTS)} tags + {len(BACKGROUND)} background classes")


if __name__ == "__main__":
    main()
