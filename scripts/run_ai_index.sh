#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

VENV_DIR=".venv-ai"
if [ ! -d "$VENV_DIR" ]; then
  echo "📦 Vytvářím Python prostředí $VENV_DIR..."
  python3 -m venv "$VENV_DIR"
  "$VENV_DIR/bin/pip" install --upgrade pip
  "$VENV_DIR/bin/pip" install torch sentence-transformers pillow requests numpy
fi

echo "🔌 Otevírám port-forward do Kubernetes (fotogalerie -> 127.0.0.1:3001)..."
kubectl port-forward -n fotogalerie svc/fotogalerie 3001:80 >/dev/null 2>&1 &
PF_PID=$!
trap 'kill $PF_PID 2>/dev/null || true' EXIT

sleep 2
export GALLERY_API_URL="http://127.0.0.1:3001"
"$VENV_DIR/bin/python" scripts/ai_index.py
