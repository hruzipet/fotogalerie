# onnxruntime-node ships glibc binaries only, so Alpine cannot be used.
FROM node:24-bookworm-slim AS base

FROM base AS model
ADD --chmod=644 --checksum=sha256:fbc8fbeaa5237d96bd1bf430057c70d34de8334a463e933a5faa305f6caeed9c \
  https://huggingface.co/sentence-transformers/clip-ViT-B-32-multilingual-v1/resolve/58edf8cada9e398793dca955574a48cbb7f18be2/onnx/model_quint8_avx2.onnx /model/model.onnx
ADD --chmod=644 --checksum=sha256:d12568dc7300970a4d3dbb49068ad16cd89b99840b74b026f8e48071e9414f74 \
  https://huggingface.co/sentence-transformers/clip-ViT-B-32-multilingual-v1/resolve/58edf8cada9e398793dca955574a48cbb7f18be2/2_Dense/model.safetensors /model/dense.safetensors
ADD --chmod=644 --checksum=sha256:5b4e1a8171c81dfd666ae40265b9530c6e0b3d53923fe8ac493dcc84229adf81 \
  https://huggingface.co/sentence-transformers/clip-ViT-B-32-multilingual-v1/resolve/58edf8cada9e398793dca955574a48cbb7f18be2/tokenizer.json /model/tokenizer.json
ADD --chmod=644 --checksum=sha256:8f66d0ad85be46afc77e0bbf48312cff326ddb9e7290926df96a8228d69a814e \
  https://huggingface.co/sentence-transformers/clip-ViT-B-32-multilingual-v1/resolve/58edf8cada9e398793dca955574a48cbb7f18be2/tokenizer_config.json /model/tokenizer_config.json

FROM base AS deps
WORKDIR /app
ENV ONNXRUNTIME_NODE_INSTALL=skip
COPY package.json package-lock.json* ./
RUN npm ci

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ARG GIT_SHA=dev
ARG BUILD_TIME=
ENV NEXT_PUBLIC_GIT_SHA=$GIT_SHA
ENV NEXT_PUBLIC_BUILD_TIME=$BUILD_TIME
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV DATA_DIR=/data
ENV SEMANTIC_MODEL_DIR=/app/model
ENV ORT_DISABLE_TELEMETRY=1

RUN groupadd --system --gid 1001 nodejs \
 && useradd --system --uid 1001 --gid nogroup nextjs \
 && mkdir -p /data/cache/thumbs \
 && chown -R nextjs:nodejs /data

COPY --from=model /model ./model
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000
VOLUME ["/data"]

CMD ["node", "server.js"]
