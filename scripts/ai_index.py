#!/usr/bin/env python3
"""
Lokální CLIP indexátor pro Rodinnou Fotogalerii (Apple Silicon / CPU).
- Umožňuje kdykoliv přerušit (Ctrl+C) a příště navázat přesně tam, kde skončil.
- Počítá 512-dim CLIP embeddingy + české sémantické štítky (vyhledatelné ihned v galerii).
"""

import io
import os
import signal
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import requests
import torch
from PIL import Image
from sentence_transformers import SentenceTransformer

API_BASE = os.environ.get("GALLERY_API_URL", "http://127.0.0.1:3001").rstrip("/")
API_HOST = os.environ.get("GALLERY_API_HOST", "").strip()
BATCH_SIZE = int(os.environ.get("AI_BATCH_SIZE", "48"))

CONCEPTS_CS = [
    ("pes", "a photo of a dog"),
    ("kočka", "a photo of a cat"),
    ("moře", "sea ocean waves coast"),
    ("pláž", "beach sand summer"),
    ("západ slunce", "sunset golden sky"),
    ("hory", "mountains hiking alpine"),
    ("sníh", "snow winter landscape"),
    ("les", "forest trees nature"),
    ("jezero", "lake pond water"),
    ("jezírko", "garden pond koi pond water"),
    ("ryby", "fish koi pond"),
    ("zahrada", "garden flowers backyard"),
    ("vánoce", "christmas tree gifts lights"),
    ("oslava", "birthday party cake celebration"),
    ("rodina", "family group people smiling"),
    ("děti", "children kids playing"),
    ("jídlo", "food meal dinner restaurant"),
    ("zmrzlina", "ice cream dessert"),
    ("auto", "car vehicle road"),
    ("kolo", "bicycle cycling"),
    ("loď", "boat ship sailing"),
    ("člun", "inflatable boat kayak dinghy raft"),
    ("rybaření", "fishing rod fish lake"),
    ("bazén", "swimming pool water"),
    ("koupání", "swimming water summer"),
    ("lyžování", "skiing snow ski slope"),
    ("stan", "tent camping outdoors"),
    ("kemp", "campsite caravan camping"),
    ("dort", "birthday cake candles"),
    ("grilování", "barbecue grill food outdoors"),
    ("fotbal", "soccer football pitch"),
    ("květiny", "flowers garden blossoms"),
    ("duha", "rainbow sky"),
    ("letadlo", "airplane airport flight"),
    ("vlak", "train railway"),
    ("kůň", "horse riding"),
    ("portrét", "portrait face close-up"),
    ("město", "city street buildings"),
    ("hrad", "castle historical architecture"),
    ("noc", "night dark city lights"),
    ("sport", "sports football running"),
    ("dovolená", "vacation travel hotel pool"),
    ("svatba", "wedding bride groom"),
    ("dokument", "document receipt text screenshot"),
]

stop_requested = False


def handle_sigint(_sig, _frame):
    global stop_requested
    stop_requested = True
    print("\n⏸️  Ukončuji po dokončení aktuální dávky (vše předchozí je uloženo)...")


signal.signal(signal.SIGINT, handle_sigint)
signal.signal(signal.SIGTERM, handle_sigint)


def fetch_thumb(session: requests.Session, photo_id: str):
    try:
        r = session.get(f"{API_BASE}/api/photos/{photo_id}/thumb", timeout=15)
        if r.status_code != 200:
            return photo_id, None
        img = Image.open(io.BytesIO(r.content)).convert("RGB")
        return photo_id, img
    except Exception:
        return photo_id, None


def main():
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    print(f"🚀 Načítám CLIP model na zařízení: {device} (API: {API_BASE})")

    img_model = SentenceTransformer("clip-ViT-B-32", device=device)
    # Pre-encode English/visual concepts with the exact same CLIP text space
    concept_texts = [en for _, en in CONCEPTS_CS]
    concept_embs = img_model.encode(
        concept_texts, convert_to_numpy=True, normalize_embeddings=True
    )

    session = requests.Session()
    if API_HOST:
        session.headers["Host"] = API_HOST
    total_done_session = 0
    t_start = time.time()

    while not stop_requested:
        res = session.get(f"{API_BASE}/api/ai/pending?limit={BATCH_SIZE}", timeout=20)
        res.raise_for_status()
        data = res.json()
        pending = data.get("photos", [])
        total_pending = data.get("totalPending", 0)
        total_indexed = data.get("totalIndexed", 0)
        total_images = data.get("totalImages", 0)

        if not pending:
            if total_pending:
                print(f"CLIP: {total_indexed}/{total_images}. Deferred: {total_pending}. Retry after 24 hours.")
                return
            print(f"✅ Hotovo! Všech {total_indexed}/{total_images} fotek je zaindexováno.")
            break

        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(
                pool.map(lambda p: fetch_thumb(session, p["id"]), pending)
            )

        valid = [(pid, img) for pid, img in results if img is not None]
        skipped = [pid for pid, img in results if img is None]

        payload_items = []
        if valid:
            imgs = [img for _, img in valid]
            embs = img_model.encode(
                imgs,
                batch_size=len(imgs),
                convert_to_numpy=True,
                normalize_embeddings=True,
                show_progress_bar=False,
            )

            # Similarity matrix (N x C)
            sims = embs @ concept_embs.T
            for i, (pid, _) in enumerate(valid):
                top_idx = np.argsort(sims[i])[::-1][:4]
                tags = [
                    CONCEPTS_CS[j][0]
                    for j in top_idx
                    if sims[i][j] >= 0.23
                ]
                payload_items.append(
                    {
                        "id": pid,
                        "embedding": embs[i].tolist(),
                        "tags": tags,
                        "caption": ", ".join(tags) if tags else None,
                    }
                )

        # A zero vector requests a retry instead of recording a successful embedding.
        for pid in skipped:
            payload_items.append(
                {
                    "id": pid,
                    "embedding": [0.0] * 512,
                    "tags": [],
                    "caption": None,
                }
            )

        if payload_items:
            post_res = session.post(
                f"{API_BASE}/api/ai/embeddings",
                json={"model": "clip-ViT-B-32", "items": payload_items},
                timeout=30,
            )
            post_res.raise_for_status()

        total_done_session += len(pending)
        elapsed = max(0.1, time.time() - t_start)
        speed = total_done_session / elapsed
        eta_min = (total_pending / speed) / 60 if speed > 0 else 0
        print(
            f"📦 Zpracováno: {total_indexed + len(valid)}/{total_images} "
            f"| Rychlost: {speed:.1f} fotek/s | Zbývá: ~{eta_min:.1f} min"
        )

    print("👋 Zastaveno čistě. Příště stačí spustit znovu a naváže se.")


if __name__ == "__main__":
    main()
