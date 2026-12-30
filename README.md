# Rodinná Fotogalerie (Google Drive + Kubernetes)

Mobilní webová fotogalerie s rychlými náhledy, časovou osou, tříděním podle složek z Google Drive, rodinnými alby, sdílením přes odkazy s PINem, stahováním do ZIPu a přípravou na AI vyhledávání.

## Lokální spuštění (ukázkový režim i Drive)

```bash
cp .env.example .env
npm install
npm run dev
```

Aplikace běží na `http://localhost:3000`. Pokud nejsou vyplněny proměnné pro Google Drive, automaticky se spustí ukázkový režim se vzorovými rodinnými fotkami.

## Nasazení do Kubernetes

1. Vytvoř secret z šablony `k8s/secret.yaml.example` (doplň Google OAuth údaje a ID kořenové složky na Drive).
2. Sestav image `docker buildx build --platform linux/amd64 -t ghcr.io/hruzipet/fotogalerie:latest --push .` (nebo uprav `k8s/deployment.yaml`).
3. Aplikuj manifesty:

```bash
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/pvc.yaml
kubectl apply -f k8s/secret.yaml
kubectl apply -f k8s/deployment.yaml
kubectl apply -f k8s/service.yaml
kubectl apply -f k8s/ingress.yaml
```

## Operations

Use Node 24, `npm ci`, `npm test` and `npm run build`. Keep the private application
and all management routes behind an authenticated gateway (including `/api/share`
itself). The application assumes a trusted upstream. Use one replica with a
persistent `DATA_DIR`. The release workflow publishes a commit-specific image tag.

- Run a full Drive sync once to establish the baseline. Incremental sync runs
  30 seconds after startup and every 10 minutes thereafter. It
  queues new images and known content changes, not videos or historical crawls.
  Existing files without a revision establish one on their first update. A size
  change can be detected even before that. If Drive lacks a preview, the gallery
  can build a 480px thumbnail from a JPEG up to 10 MiB and 32 MP. Unreadable
  thumbnails remain pending; rerun the local CLIP indexer after 24 hours.
- Gemini is off by default. For web configuration, provision a Kubernetes
  Secret named `gallery-gemini-settings` containing `GEMINI_SETTINGS_KEY`
  (32 random bytes as 64 lowercase hex digits) and a separate high-entropy
  `GEMINI_ADMIN_CODE` (at least 24 characters). Keep a secure backup outside
  SQLite. Do not replace the encryption key when rotating the admin code.
  Use HTTPS and **Settings → AI → Gemini**. Enter a Google AI Studio API key,
  an image-capable model ID and the admin code. **Verify & save** calls Google's
  model metadata endpoint only; it does not test vision support or send images.
  It saves an encrypted configuration in SQLite and pauses the worker.
  Re-enter the code and choose **Enable** to process queued and future photos.
  Changes take effect without a restart, except for requests already in flight.
  A blank key retains the existing one. **Remove key** disables processing
  and clears the active key; revoke it with Google to invalidate all copies.
  `GEMINI_API_KEY`, `GEMINI_MODEL` and `GEMINI_ENABLED` are used only until
  the first web configuration is written. `GEMINI_EXCLUDE_FOLDERS`
  accepts comma-separated, case-sensitive folder path fragments. Excluded jobs
  stay queued. Only re-encoded JPEG previews up to 1024 px leave the server,
  without EXIF. A pilot allows 100 requests **in total**, including retries
  (three attempts per image). This is not a currency limit. Usage is persisted
  in SQLite, not in the provider account. Use **Pause** to stop new requests.
- Local search matches every query word from the start of a word (not inside it)
  across file and folder names, your tags, automatic tags and Czech descriptions,
  without diacritics. Common Czech inflections of tag words work (`psi`,
  `na pláži`), a four-digit year and a Czech month name filter by capture date,
  and one- or two-letter terms must match a whole word. Saved searches are
  device-local. Only the explicit place mode sends text to Nominatim.
- When names, folders and tags find nothing, the words are matched against the
  image content (`dům`, `klavír`, `traktor`) with the local multilingual CLIP
  text model baked into the image ([clip-ViT-B-32-multilingual-v1](https://huggingface.co/sentence-transformers/clip-ViT-B-32-multilingual-v1),
  Apache-2.0). Nothing leaves the server. Results are approximate and need the
  CLIP index; common words may be typed without diacritics. For local
  development set `SEMANTIC_MODEL_DIR` to a folder with `model.onnx`,
  `dense.safetensors`, `tokenizer.json` and `tokenizer_config.json` (URLs in
  `Dockerfile`). Without it only names and tags are searched.
- Automatic tags are computed on the server from stored CLIP embeddings. People,
  place, thing and activity tags are scored separately; a tag is kept only when
  it beats unrelated classes of its kind with at least 50% probability.
  To change tags or prompts, edit `scripts/build_clip_concepts.py`, run it with
  `.venv-ai/bin/python`, add word forms in `src/lib/search.ts` and bump
  `CLIP_TAGS_VERSION` in `src/lib/clip-tags.ts`. Existing photos are retagged on
  the next start without reindexing.
- New links default to still previews with metadata stripped. Allowing originals
  enables videos and ZIP downloads and exposes embedded metadata. Revocation
  stops future server access, not copies already saved.
- With Drive configured and `DATA_DIR` set, three daily SQLite snapshots are kept
  in `DATA_DIR/backups` after a quick integrity check. Copy them off the volume
  separately. Restore only with the app stopped, backing up the current database
  and moving its WAL/SHM files aside first. Verify `PRAGMA integrity_check` before
  restarting. Snapshots do not include the originals on Drive.

Photo grids automatically load more items as you scroll on desktop and mobile.
The map and favorites tab opens on the map. Searching there looks through the
whole library; a place search moves the map to the matched place.
Changing a filter starts a new result list. If a batch fails, retry it at the
bottom of the grid without losing the photos already loaded.

The viewer shows the blurred grid thumbnail at once, then a 2048 px copy. The
original is fetched when you zoom in or download it. Viewed copies are cached in
`DATA_DIR/cache/thumbs` (roughly 0.5 MB each).

## iPhone

Choose **Settings → Appearance → iPhone → View library** for a compact
edge-to-edge grid and floating mobile navigation. On mobile, choose **Settings →
Appearance → Photos per row** (1–6, default 3) in either appearance. The iPhone
header also has a grid shortcut. Desktop density is independent. Tap the
magnifying glass to access search, filters and memories. Switch back
to **Classic** in the same section. Appearance is saved per browser.
The fixed timeline header follows the visible month and year. In iPhone mode
tap either value to jump to that period, then keep scrolling across month and
year boundaries. **All** returns to the beginning. Classic date filters
still restrict results to the selected period.

Add the gallery to the Home Screen in Safari. To import, share selected items
from Apple Photos to the Google Drive app and choose a folder under the configured
root. Run incremental sync or wait for the next check. For Live Photos, preserve
the image and MOV with the same basename in the same folder. Browser access alone
cannot automatically read the iOS photo library. For supported images under 32 MiB,
open Details, prepare the original and use the system share sheet to save it.

Grid previews stay still. Opening a Live Photo plays its muted motion once in
the full-window viewer; tap the concentric rings icon to replay. The viewer fits the complete frame
without cropping. Pairing requires a unique image and MOV with the same stem
in one folder, MOV size up to 15 MiB, and dates within 72 hours. For archived
JPEG/HEIC/HEIF images, uploads within 24 hours also qualify when the MOV has
only a Drive creation date. Pairing never deletes original files.

For automatic uploads from Synology Photos, sync the NAS photo folders to the
configured Drive root or its subfolders. No dedicated iPhone folder is required.
When capture metadata is missing, the gallery uses a trailing `YYYY/MM`
folder path before falling back to the Drive upload date. Month-only dates
do not invent a day or trigger anniversary memories.
Drive deletions are reflected in the gallery; this is not a second copy of the originals.
