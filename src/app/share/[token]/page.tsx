"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Download, Lock } from "lucide-react";
import type { Photo, ShareLink } from "@/lib/types";
import { Lightbox } from "@/components/Lightbox";

export default function ShareAlbumPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token;

  const [pin, setPin] = useState("");
  const [needsPin, setNeedsPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<ShareLink | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const loadShare = async (submittedPin?: string) => {
    setError(null);
    const res = await fetch(`/api/share/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: submittedPin }),
    });
    const data = await res.json();
    if (res.ok && data.valid) {
      setNeedsPin(false);
      setLink(data.link);
      setPhotos(data.photos || []);
    } else if (data.reason === "PIN_REQUIRED") {
      setNeedsPin(true);
      setLink(data.link || null);
      if (submittedPin) setError("Nesprávný PIN.");
    } else {
      setError(data.reason || "Odkaz není platný.");
    }
  };

  useEffect(() => {
    if (token) loadShare();
  }, [token]);

  if (needsPin) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadShare(pin);
          }}
          className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4 text-center"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/15 text-amber-400">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-semibold text-white">
            {link?.title || "Sdílené rodinné album"}
          </h1>
          <p className="text-xs text-zinc-400">
            Zadej PIN pro zobrazení fotek.
          </p>
          <input
            type="password"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="PIN"
            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-center text-white focus:border-amber-500 focus:outline-none"
          />
          {error && <p className="text-xs text-rose-400">{error}</p>}
          <button
            type="submit"
            className="w-full rounded-xl bg-amber-500 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-amber-400"
          >
            Otevřít album
          </button>
        </form>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-4 text-sm text-zinc-400">
        {error}
      </div>
    );
  }

  return (
    <div className="w-full px-3 py-6 sm:px-6 lg:px-8 space-y-5">
      <header className="flex items-center justify-between border-b border-zinc-800 pb-4">
        <div>
          <h1 className="text-lg font-bold text-white">
            {link?.title || "Rodinné album"}
          </h1>
          <p className="text-xs text-zinc-400">{photos.length} fotek</p>
        </div>
        {photos.length > 0 && link?.allowOriginals && (
          <button
            onClick={async () => {
              const res = await fetch(`/api/share/${token}/download-zip`, {
                method: "POST",
              });
              if (!res.ok) {
                alert("Download failed. Please reopen the album.");
              } else {
                const blob = await res.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `${link?.title || "album"}.zip`;
                a.click();
                URL.revokeObjectURL(url);
              }
            }}
            className="flex items-center gap-1.5 rounded-full bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
          >
            <Download className="h-4 w-4" />
            Stáhnout vše (ZIP)
          </button>
        )}
      </header>

      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8 2xl:grid-cols-10 sm:gap-2.5">
        {photos.map((p, idx) => (
          <div
            key={p.id}
            onClick={() => setLightboxIndex(idx)}
            className="aspect-square cursor-pointer overflow-hidden rounded-lg bg-zinc-900"
          >
            <img
              src={`/api/share/${token}/photo/${p.id}/thumb`}
              alt={p.name}
              loading="lazy"
              className="h-full w-full object-cover transition hover:scale-105"
            />
          </div>
        ))}
      </div>

      {lightboxIndex !== null && (
        <Lightbox
          photos={photos}
          initialIndex={lightboxIndex}
          readOnly
          allowOriginals={link?.allowOriginals === true}
          shareToken={token}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </div>
  );
}
