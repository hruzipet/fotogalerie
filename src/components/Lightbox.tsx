"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  Info,
  MapPin,
  MessageSquare,
  Pause,
  Play,
  Send,
  Sparkles,
  Tag,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { Photo, PhotoComment } from "@/lib/types";
import { LivePhotoIcon } from "./LivePhotoIcon";

// Blurred grid thumbnail (usually already cached) until the sharp copy arrives.
function ProgressiveImage({ thumb, src, alt }: { thumb: string; src: string; alt: string }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <img
        src={thumb}
        alt=""
        aria-hidden
        className={`absolute inset-0 h-full w-full object-contain blur-md transition-opacity delay-500 duration-300 ${loaded ? "opacity-0" : "opacity-100"}`}
      />
      <img
        src={src}
        alt={alt}
        onLoad={() => setLoaded(true)}
        onError={() => setLoaded(true)}
        className={`relative h-full w-full object-contain transition-opacity duration-500 ${loaded ? "opacity-100" : "opacity-0"}`}
      />
    </>
  );
}

interface LightboxProps {
  photos: Photo[];
  initialIndex: number;
  readOnly?: boolean;
  allowOriginals?: boolean;
  onSearch?: (tag: string) => void;
  shareToken?: string;
  onClose: () => void;
  onToggleFavorite?: (photoId: string) => void;
  onUpdateTags?: (photoId: string, tags: string[]) => void;
}

export function Lightbox({
  photos,
  initialIndex,
  readOnly = false,
  allowOriginals = true,
  onSearch,
  shareToken,
  onClose,
  onToggleFavorite,
  onUpdateTags,
}: LightboxProps) {
  const [index, setIndex] = useState(initialIndex);
  const [prevPhoto, setPrevPhoto] = useState<Photo | null>(null);
  const [fading, setFading] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [showInfo, setShowInfo] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [slideshow, setSlideshow] = useState(false);
  const [livePlaying, setLivePlaying] = useState(Boolean(photos[initialIndex]?.liveVideoId));
  const [mediaError, setMediaError] = useState("");
  const [comments, setComments] = useState<PhotoComment[]>([]);
  const [commentText, setCommentText] = useState("");
  const [commentAuthor, setCommentAuthor] = useState("Petr");
  const [newTag, setNewTag] = useState("");
  const [prepared, setPrepared] = useState<{ id: string; file: File } | null>(null);
  const [shareError, setShareError] = useState("");

  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const photo = photos[index];
  const [originalId, setOriginalId] = useState("");
  const [pinched, setPinched] = useState(false);
  const mediaUrl = (id: string, kind: "file" | "thumb" = "file") =>
    shareToken ? `/api/share/${shareToken}/photo/${id}/${kind}` : `/api/photos/${id}/${kind}`;

  useEffect(() => {
    const previous = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => { document.documentElement.style.overflow = previous; };
  }, []);

  const transitionTo = (nextIndex: number) => {
    setZoomed(false);
    setLivePlaying(Boolean(photos[nextIndex]?.liveVideoId));
    setMediaError("");
    setShowControls(true);
    if (photos[index] && !photos[index].mimeType.startsWith("video/")) {
      setPrevPhoto(photos[index]);
      setFading(true);
    }
    setIndex(nextIndex);
  };

  const goPrev = () => {
    transitionTo(index > 0 ? index - 1 : photos.length - 1);
  };

  const goNext = () => {
    transitionTo(index < photos.length - 1 ? index + 1 : 0);
  };

  useEffect(() => {
    if (!fading) return;
    const t = setTimeout(() => {
      setFading(false);
      setPrevPhoto(null);
    }, 900);
    return () => clearTimeout(t);
  }, [fading, index]);

  // Preload next photo so slideshow transitions are instant
  useEffect(() => {
    if (photos.length <= 1) return;
    const nextIdx = index < photos.length - 1 ? index + 1 : 0;
    const nextPhoto = photos[nextIdx];
    if (nextPhoto && !nextPhoto.mimeType.startsWith("video/")) {
      const img = new window.Image();
      img.src = `${mediaUrl(nextPhoto.id)}?preview=1`;
    }
  }, [index, photos, shareToken]);

  // The full original is only worth its size once the user zooms in.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const check = () => setPinched(viewport.scale > 1.2);
    viewport.addEventListener("resize", check);
    return () => viewport.removeEventListener("resize", check);
  }, []);

  useEffect(() => {
    if (!photo || photo.mimeType.startsWith("video/") || !(zoomed || pinched)) return;
    const img = new window.Image();
    img.onload = () => setOriginalId(photo.id);
    img.src = mediaUrl(photo.id);
  }, [photo?.id, zoomed, pinched]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") goPrev();
      else if (e.key === "ArrowRight") goNext();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (!slideshow) return;
    const timer = setInterval(() => {
      goNext();
    }, 4500);
    return () => clearInterval(timer);
  });

  useEffect(() => {
    if (!photo || readOnly) return;
    fetch(`/api/photos/${photo.id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.comments) setComments(data.comments);
      })
      .catch(() => {});
  }, [photo?.id, readOnly]);

  if (!photo) return null;

  const isVideo = photo.mimeType.startsWith("video/");
  const fileUrl = mediaUrl(photo.id);
  const downloadUrl = `${fileUrl}?download=1`;
  const shareFile = prepared?.id === photo.id ? prepared.file : null;
  const liveVideoUrl = photo.liveVideoId ? mediaUrl(photo.liveVideoId) : null;

  async function handleAddComment(e: React.FormEvent) {
    e.preventDefault();
    if (!commentText.trim()) return;
    const res = await fetch(`/api/photos/${photo.id}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ author: commentAuthor, text: commentText }),
    });
    if (res.ok) {
      const data = await res.json();
      setComments(data.comments || []);
      setCommentText("");
    }
  }

  function handleAddTag(e: React.FormEvent) {
    e.preventDefault();
    if (!newTag.trim() || !onUpdateTags) return;
    onUpdateTags(photo.id, [...photo.tags, newTag.trim()]);
    setNewTag("");
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={photo.name} className="fixed inset-0 z-50 flex h-dvh w-full bg-black">
      {/* Main Media Area */}
      <div
        className="relative flex flex-1 items-center justify-center overflow-hidden select-none"
        onTouchStart={(e) => {
          if (zoomed || e.touches.length !== 1 || (window.visualViewport?.scale ?? 1) > 1) {
            touchStartX.current = null;
            touchStartY.current = null;
            return;
          }
          touchStartX.current = e.touches[0].clientX;
          touchStartY.current = e.touches[0].clientY;
        }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null || touchStartY.current === null) return;
          const dx = e.changedTouches[0].clientX - touchStartX.current;
          const dy = e.changedTouches[0].clientY - touchStartY.current;
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
            if (dx > 0) goPrev();
            else goNext();
          } else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) {
            onClose();
          } else if (dy < -90 && Math.abs(dy) > Math.abs(dx)) {
            setShowInfo(true);
          }
          touchStartX.current = null;
          touchStartY.current = null;
        }}
        onClick={() => setShowControls((v) => !v)}
      >
        {/* Top Bar */}
        {showControls && (
          <div
            className="absolute inset-x-0 top-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/80 via-black/40 to-transparent px-3 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:px-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={onClose}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                aria-label="Zavřít"
              >
                <X className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-white">
                  {photo.name}
                </p>
                <p className="truncate text-xs text-zinc-300">
                  {new Date(photo.takenAt).toLocaleDateString("cs-CZ", {
                    ...(photo.takenAt.length === 7 ? { timeZone: "UTC" } : { day: "numeric" }),
                    month: "long",
                    year: "numeric",
                  })}{" "}
                  • {index + 1} / {photos.length}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              {photo.liveVideoId && (
                <button
                  onClick={() => {
                    setMediaError("");
                    setZoomed(false);
                    setLivePlaying(v => !v);
                  }}
                  className={`grid size-10 shrink-0 place-items-center rounded-full transition ${
                    livePlaying
                      ? "bg-amber-500 text-zinc-950"
                      : "bg-white/10 text-amber-300 hover:bg-white/20"
                  }`}
                  title={livePlaying ? "Stop Live Photo" : "Play Live Photo"}
                  aria-label={livePlaying ? "Stop Live Photo" : "Play Live Photo"}
                >
                  <LivePhotoIcon className="size-5" />
                </button>
              )}

              <button
                onClick={() => setSlideshow((s) => !s)}
                className={`flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition ${
                  slideshow
                    ? "bg-amber-500 text-zinc-950"
                    : "bg-white/10 text-white hover:bg-white/20"
                }`}
                title="Fotorámeček / Slideshow"
              >
                {slideshow ? (
                  <Pause className="h-4 w-4" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">Slideshow</span>
              </button>

              {!isVideo && (
                <button
                  onClick={() => setZoomed((z) => !z)}
                  className="hidden sm:flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                  title="Přiblížit"
                >
                  {zoomed ? (
                    <ZoomOut className="h-4 w-4" />
                  ) : (
                    <ZoomIn className="h-4 w-4" />
                  )}
                </button>
              )}

              {!readOnly && onToggleFavorite && (
                <button
                  onClick={() => onToggleFavorite(photo.id)}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                  title="Oblíbené"
                >
                  <Heart
                    className={`h-5 w-5 ${
                      photo.isFavorite
                        ? "fill-rose-500 text-rose-500"
                        : "text-white"
                    }`}
                  />
                </button>
              )}

              {allowOriginals && <a
                href={downloadUrl}
                download
                className="flex h-10 items-center gap-1.5 rounded-full bg-amber-500 px-3.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
                title="Stáhnout originál"
              >
                <Download className="h-4 w-4" />
                <span className="hidden sm:inline">Stáhnout</span>
              </a>}

              <button
                onClick={() => setShowInfo((v) => !v)}
                className={`flex h-10 w-10 items-center justify-center rounded-full transition ${
                  showInfo
                    ? "bg-white text-zinc-950"
                    : "bg-white/10 text-white hover:bg-white/20"
                }`}
                title="Informace a komentáře"
              >
                <Info className="h-5 w-5" />
              </button>
            </div>
          </div>
        )}

        {/* Media Content */}
        {isVideo ? (
          <video
            key={photo.id}
            src={fileUrl}
            controls
            autoPlay
            playsInline
            className="h-full w-full object-contain"
            onError={() => setMediaError("Video unavailable. Try downloading the original.")}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <div className="relative flex h-full w-full items-center justify-center">
            {prevPhoto && fading && (
              <img
                key={`prev-${prevPhoto.id}`}
                src={`${mediaUrl(prevPhoto.id)}?preview=1`}
                alt={prevPhoto.name}
                className="pointer-events-none absolute max-h-full max-w-full object-contain opacity-0 transition-opacity duration-1000 ease-in-out"
              />
            )}
            <div
              key={photo.id}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setZoomed((z) => !z);
              }}
              className={`relative h-full w-full transition-transform duration-300 ease-in-out ${
                zoomed ? "scale-150 cursor-zoom-out" : "scale-100 cursor-zoom-in"
              }`}
            >
              <ProgressiveImage
                thumb={mediaUrl(photo.id, "thumb")}
                src={originalId === photo.id ? fileUrl : `${fileUrl}?preview=1`}
                alt={photo.name}
              />
            </div>
            {livePlaying && liveVideoUrl && (
              <video
                key={`${photo.id}-live`}
                src={liveVideoUrl}
                autoPlay
                muted
                playsInline
                className="absolute inset-0 h-full w-full object-contain"
                onPlaying={e => e.currentTarget.classList.add("bg-black")}
                onEnded={() => setLivePlaying(false)}
                onError={() => {
                  setLivePlaying(false);
                  setMediaError("Live playback unavailable. Showing the still photo.");
                }}
                onClick={e => {
                  e.stopPropagation();
                  setLivePlaying(false);
                }}
              />
            )}
          </div>
        )}
        {mediaError && <p role="status" className="absolute bottom-24 rounded-xl bg-black/80 p-3 text-sm text-white">{mediaError}</p>}

        {/* Always-visible Bottom Info Strip */}
        {showControls && !isVideo && !livePlaying && (
          <div
            className="absolute inset-x-0 bottom-0 z-20 flex flex-wrap items-center justify-between gap-2 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-4 py-3 text-xs text-zinc-200 sm:px-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium text-white">
                {photo.width} × {photo.height} px
              </span>
              <span>•</span>
              <span className="font-medium text-amber-300">
                {(photo.sizeBytes / (1024 * 1024)).toFixed(2)} MB
              </span>
              {(photo.cameraMake || photo.cameraModel) && (
                <>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1">
                    <Camera className="h-3.5 w-3.5 text-amber-400" />
                    {[photo.cameraMake, photo.cameraModel].filter(Boolean).join(" ")}
                  </span>
                </>
              )}
              {photo.folderPath && <span className="hidden sm:inline text-zinc-400">
                • {photo.folderPath}
              </span>}
            </div>
            {photo.lat !== null && photo.lng !== null && (
              <a
                href={`https://maps.google.com/?q=${photo.lat},${photo.lng}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-white/20"
              >
                <MapPin className="h-3 w-3" />
                {photo.lat.toFixed(4)}, {photo.lng.toFixed(4)}
              </a>
            )}
          </div>
        )}

        {/* Prev / Next Arrows */}
        {showControls && photos.length > 1 && (
          <>
            <button
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
              className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/80"
              aria-label="Předchozí"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
              className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/80"
              aria-label="Další"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </>
        )}
      </div>

      {/* Info & Comments Drawer */}
      {showInfo && (
        <aside
          className="fixed inset-y-0 right-0 z-30 flex w-full max-w-sm flex-col border-l border-zinc-800 bg-zinc-900/95 p-5 pt-[calc(1.25rem+env(safe-area-inset-top))] backdrop-blur-xl overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-white">
              Detaily snímku
            </h3>
            <button
              onClick={() => setShowInfo(false)}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="space-y-4 text-sm">
            {!readOnly && !isVideo && photo.sizeBytes < 32 * 1024 * 1024 && typeof navigator !== "undefined" && typeof navigator.canShare === "function" && (
              <div>
                <button className="w-full rounded-xl bg-amber-500 p-3 font-medium text-black"
                  onClick={async () => {
                    setShareError("");
                    try {
                      if (shareFile) {
                        await navigator.share({ files: [shareFile] });
                        return;
                      }
                      const res = await fetch(downloadUrl);
                      if (!res.ok) throw new Error("Download failed");
                      const file = new File([await res.blob()], photo.name, { type: photo.mimeType });
                      if (!navigator.canShare({ files: [file] })) throw new Error("Unsupported format");
                      setPrepared({ id: photo.id, file });
                    } catch (error) {
                      if (!(error instanceof DOMException && error.name === "AbortError")) {
                        setShareError("Sharing unavailable. Use Download instead.");
                      }
                    }
                  }}>{shareFile ? "Share original / Save to Photos" : "Prepare original for sharing"}</button>
                <p className="mt-1 text-xs text-zinc-400">Originals may include GPS coordinates.</p>
                {shareError && <p role="alert">{shareError}</p>}
              </div>
            )}
            <div className="rounded-xl bg-zinc-800/60 p-3.5 space-y-2">
              <div className="font-medium text-white break-all">
                {photo.name}
              </div>
              <div className="text-xs text-zinc-400">{photo.folderPath}</div>
              <div className="flex flex-wrap gap-3 pt-1 text-xs text-zinc-300">
                <span>
                  {photo.width} × {photo.height} px
                </span>
                <span>
                  {(photo.sizeBytes / (1024 * 1024)).toFixed(2)} MB
                </span>
              </div>
            </div>

            {(photo.cameraMake || photo.cameraModel) && (
              <div className="flex items-center gap-2.5 rounded-xl bg-zinc-800/60 p-3.5 text-xs text-zinc-200">
                <Camera className="h-4 w-4 text-amber-400 shrink-0" />
                <span>
                  {[photo.cameraMake, photo.cameraModel]
                    .filter(Boolean)
                    .join(" ")}
                </span>
              </div>
            )}

            {photo.lat !== null && photo.lng !== null && (
              <a
                href={`https://maps.google.com/?q=${photo.lat},${photo.lng}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between rounded-xl bg-zinc-800/60 p-3.5 text-xs text-zinc-200 hover:bg-zinc-800"
              >
                <span className="flex items-center gap-2.5">
                  <MapPin className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span>
                    GPS: {photo.lat.toFixed(4)}, {photo.lng.toFixed(4)}
                  </span>
                </span>
                <span className="text-amber-400">Otevřít mapu →</span>
              </a>
            )}

            {photo.aiCaption && (
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3.5">
                <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-amber-400">
                  <Sparkles className="h-3.5 w-3.5" />
                  AI description
                </div>
                <p className="text-xs text-zinc-200">{photo.aiCaption}</p>
              </div>
            )}

            {onSearch && photo.aiObjects.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {photo.aiObjects.map(tag => (
                  <button key={tag} onClick={() => onSearch(tag)}
                    className="rounded-full bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                    {tag}
                  </button>
                ))}
              </div>
            )}

            {!readOnly && (
            <>
            {/* Tags */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                <Tag className="h-3.5 w-3.5" /> Štítky
              </div>
              <div className="flex flex-wrap gap-1.5">
                {photo.tags.map((t) => (
                  <span
                    key={t}
                    className="rounded-full bg-zinc-800 px-2.5 py-1 text-xs text-zinc-200"
                  >
                    #{t}
                  </span>
                ))}
                {photo.tags.length === 0 && (
                  <span className="text-xs text-zinc-500">Zatím bez štítků</span>
                )}
              </div>
              {!readOnly && onUpdateTags && (
                <form onSubmit={handleAddTag} className="flex gap-2 pt-1">
                  <input
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    placeholder="Přidat štítek…"
                    className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-700"
                  >
                    +
                  </button>
                </form>
              )}
            </div>

            {/* Comments */}
            </>
            )}
            {!readOnly && (
              <div className="space-y-2.5 border-t border-zinc-800 pt-4">
                <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                  <MessageSquare className="h-3.5 w-3.5" /> Rodinné poznámky
                </div>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {comments.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl bg-zinc-800/60 p-2.5 text-xs"
                    >
                      <div className="flex justify-between text-zinc-400 mb-0.5">
                        <span className="font-semibold text-zinc-200">
                          {c.author}
                        </span>
                        <span>
                          {new Date(c.createdAt).toLocaleDateString("cs-CZ")}
                        </span>
                      </div>
                      <p className="text-zinc-300">{c.text}</p>
                    </div>
                  ))}
                  {comments.length === 0 && (
                    <p className="text-xs text-zinc-500">
                      Zatím žádné poznámky.
                    </p>
                  )}
                </div>
                <form onSubmit={handleAddComment} className="space-y-2">
                  <input
                    value={commentAuthor}
                    onChange={(e) => setCommentAuthor(e.target.value)}
                    placeholder="Tvé jméno"
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-white focus:border-amber-500 focus:outline-none"
                  />
                  <div className="flex gap-2">
                    <input
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Napsat poznámku k fotce…"
                      className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="flex items-center justify-center rounded-lg bg-amber-500 px-3 text-zinc-950 hover:bg-amber-400"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
