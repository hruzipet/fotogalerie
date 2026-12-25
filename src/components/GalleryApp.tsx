"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import {
  Calendar,
  ChevronDown,
  CirclePlay,
  Check,
  CheckSquare,
  Cloud,
  Download,
  Film,
  Folder,
  FolderPlus,
  Heart,
  Image as ImageIcon,
  Link2,
  Lock,
  LogOut,
  MapPin,
  Play,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Share2,
  Sparkles,
  X,
} from "lucide-react";
import type {
  Album,
  FolderSummary,
  GalleryStats,
  Photo,
  ShareLink,
} from "@/lib/types";
import type { GpsCluster, MonthSummary } from "@/lib/db";
import { Lightbox } from "./Lightbox";

const PhotoMap = dynamic(
  () => import("./PhotoMap").then((m) => m.PhotoMap),
  { ssr: false }
);

type Tab = "timeline" | "folders" | "albums" | "curated" | "settings";

const MONTHS_CS = [
  ["01", "Leden"],
  ["02", "Únor"],
  ["03", "Březen"],
  ["04", "Duben"],
  ["05", "Květen"],
  ["06", "Červen"],
  ["07", "Červenec"],
  ["08", "Srpen"],
  ["09", "Září"],
  ["10", "Říjen"],
  ["11", "Listopad"],
  ["12", "Prosinec"],
] as const;

function formatSize(bytes: number): string {
  if (!bytes) return "";
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

function PhotoCard({
  photo,
  compact,
  isSelected,
  selectMode,
  onClick,
}: {
  photo: Photo;
  compact: boolean;
  isSelected: boolean;
  selectMode: boolean;
  onClick: () => void;
}) {
  const [liveActive, setLiveActive] = useState(false);
  const isVideo = photo.mimeType.startsWith("video/");

  return (
    <div
      onClick={onClick}
      onMouseEnter={() => {
        if (photo.liveVideoId) setLiveActive(true);
      }}
      onMouseLeave={() => {
        if (photo.liveVideoId) setLiveActive(false);
      }}
      className={`group relative aspect-square cursor-pointer overflow-hidden ${compact ? "" : "rounded-sm sm:rounded-lg"} bg-zinc-900 ${
        isSelected
          ? "ring-2 ring-amber-400 ring-offset-2 ring-offset-zinc-950"
          : ""
      }`}
    >
      <img
        src={`/api/photos/${photo.id}/thumb`}
        alt={photo.name}
        loading="lazy"
        className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
      />

      {liveActive && photo.liveVideoId && (
        <video
          src={`/api/photos/${photo.liveVideoId}/file`}
          autoPlay
          muted
          loop
          playsInline
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}

      {isVideo && compact && (
        <CirclePlay aria-label="Video" className="absolute right-1.5 bottom-1.5 size-4 text-white drop-shadow-md" />
      )}
      {isVideo && !compact && (
        <div className="absolute top-1.5 right-1.5 flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-amber-300 backdrop-blur-sm">
          <Play className="h-3 w-3 fill-amber-300" />
          Video
        </div>
      )}

      {!isVideo && photo.liveVideoId && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setLiveActive((v) => !v);
          }}
          className={`absolute top-1.5 right-1.5 flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold backdrop-blur-sm transition ${
            liveActive
              ? "bg-amber-500 text-zinc-950"
              : "bg-black/70 text-amber-300"
          }`}
          title="Live Photo – najetím nebo klepnutím přehraješ"
        >
          LIVE
        </button>
      )}

      {compact ? (
        photo.isFavorite && !selectMode && <Heart className="absolute bottom-1.5 left-1.5 size-3.5 fill-white text-white drop-shadow-md" />
      ) : (
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/75 via-black/25 to-transparent px-1 pb-0.5 pt-3 text-[9px] sm:px-1.5 sm:pb-1 sm:pt-4 sm:text-[10px] text-zinc-200">
        <span className="truncate font-medium">
          {formatSize(photo.sizeBytes)}
          {photo.width > 0 ? (
            <span className="hidden sm:inline">{` • ${photo.width}×${photo.height}`}</span>
          ) : null}
        </span>
        {photo.isFavorite && !selectMode && (
          <Heart className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0 fill-rose-500 text-rose-500" />
        )}
      </div>
      )}

      {selectMode && (
        <div
          className={`absolute top-1.5 left-1.5 flex h-6 w-6 items-center justify-center rounded-full border ${
            isSelected
              ? "border-amber-400 bg-amber-400 text-zinc-950"
              : "border-white/70 bg-black/40 text-transparent"
          }`}
        >
          <Check className="h-3.5 w-3.5 stroke-[3]" />
        </div>
      )}
    </div>
  );
}

export function GalleryApp() {
  const [tab, setTab] = useState<Tab>("timeline");
  const [phoneView, setPhoneView] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [density, setDensity] = useState(3);
  const [viewError, setViewError] = useState(false);
  const showTools = !phoneView || toolsOpen;
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [onThisDayPhotos, setOnThisDayPhotos] = useState<Photo[]>([]);
  const [folders, setFolders] = useState<FolderSummary[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [shareLinks, setShareLinks] = useState<ShareLink[]>([]);
  const [stats, setStats] = useState<GalleryStats | null>(null);
  const [years, setYears] = useState<string[]>([]);
  const [monthSummaries, setMonthSummaries] = useState<MonthSummary[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [mobile, setMobile] = useState(false);
  const nextBatch = React.useRef<HTMLDivElement>(null);
  const loadedQuery = React.useRef("");
  const loadedPage = React.useRef(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [colsPerRow, setColsPerRow] = useState(6);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [savedSearches, setSavedSearches] = useState<string[]>([]);
  const [loadError, setLoadError] = useState("");
  const [placeSearch, setPlaceSearch] = useState(false);
  const [matchedPlace, setMatchedPlace] = useState<{
    displayName: string;
    lat: number;
    lng: number;
  } | null>(null);
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [activeAlbumId, setActiveAlbumId] = useState<string | null>(null);
  const [curatedFilter, setCuratedFilter] = useState<"favorites" | "gps">(
    "favorites"
  );
  const [gpsClusters, setGpsClusters] = useState<GpsCluster[]>([]);
  const [mapLocation, setMapLocation] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [mediaFilter, setMediaFilter] = useState<"all" | "image" | "video">(
    "all"
  );
  const [yearFilter, setYearFilter] = useState<string>("");
  const [monthFilter, setMonthFilter] = useState<string>("");
  const [visibleMonth, setVisibleMonth] = useState("");
  const timeline = React.useRef<HTMLDivElement>(null);
  const header = React.useRef<HTMLElement>(null);
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "largest">(
    "newest"
  );

  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lightboxState, setLightboxState] = useState<{
    items: Photo[];
    index: number;
  } | null>(null);
  const [hideOnThisDay, setHideOnThisDay] = useState(false);

  useEffect(() => {
    try {
      setPhoneView(localStorage.getItem("fg_view") === "iphone");
    } catch {
      setViewError(true);
    }
    try {
      const parsed = JSON.parse(localStorage.getItem("fg_searches") || "[]");
      if (Array.isArray(parsed)) setSavedSearches(parsed.filter(s => typeof s === "string"));
    } catch {
      setLoadError("Saved searches could not be loaded.");
    }
    try {
      if (localStorage.getItem("fg_hide_on_this_day") === "1") {
        setHideOnThisDay(true);
      }
      const savedRows = Number(localStorage.getItem("fg_rows_per_page"));
      if (savedRows > 0) setRowsPerPage(savedRows);
    } catch {}
    const updateCols = () => {
      const w = window.innerWidth;
      setMobile(w < 640);
      if (w < 640) setColsPerRow(3);
      else if (w < 768) setColsPerRow(4);
      else if (w < 1024) setColsPerRow(5);
      else if (w < 1280) setColsPerRow(6);
      else if (w < 1536) setColsPerRow(8);
      else setColsPerRow(10);
    };
    updateCols();
    window.addEventListener("resize", updateCols);
    return () => window.removeEventListener("resize", updateCols);
  }, []);

  const changeRowsPerPage = (rows: number) => {
    setRowsPerPage(rows);
    setPage(1);
    try {
      localStorage.setItem("fg_rows_per_page", String(rows));
    } catch {}
  };

  const toggleHideOnThisDay = () => {
    setHideOnThisDay((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("fg_hide_on_this_day", next ? "1" : "0");
      } catch {}
      return next;
    });
  };

  // Modals / Forms
  const [newAlbumName, setNewAlbumName] = useState("");
  const [newAlbumDesc, setNewAlbumDesc] = useState("");
  const [shareModalAlbum, setShareModalAlbum] = useState<Album | null>(null);
  const [showAddToAlbumModal, setShowAddToAlbumModal] = useState(false);
  const [quickAlbumName, setQuickAlbumName] = useState("");
  const [sharePin, setSharePin] = useState("");
  const [shareDays, setShareDays] = useState("14");
  const [rootFolderInput, setRootFolderInput] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [aiStats, setAiStats] = useState<{
    gemini: { enabled: boolean; pending: number; completed: number; failed: number; requests: number; limit: number };
    totalIndexed: number;
    totalPending: number;
    totalImages: number;
  } | null>(null);
  const [zipLoading, setZipLoading] = useState(false);

  const searchTimeline = (query: string) => {
    setLightboxState(null);
    setTab("timeline");
    setYearFilter("");
    setMonthFilter("");
    setMediaFilter("all");
    setPlaceSearch(false);
    setSearch(query);
    setPage(1);
    window.scrollTo({ top: 0 });
  };

  const pageSize = rowsPerPage * colsPerRow;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const abortRef = React.useRef<AbortController | null>(null);

  // Reset to page 1 when filters change
  useEffect(() => {
    setPage(1);
  }, [
    tab,
    search,
    placeSearch,
    activeFolderId,
    activeAlbumId,
    curatedFilter,
    mapLocation,
    mediaFilter,
    yearFilter,
    monthFilter,
    sortBy,
    pageSize,
    mobile,
  ]);

  const metaLoadedRef = React.useRef(false);

  const loadData = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoadError("");
    const params = new URLSearchParams();
    params.set("limit", String(pageSize));
    params.set("offset", String((page - 1) * pageSize));
    if (metaLoadedRef.current && tab !== "settings") params.set("meta", "0");
    if (tab === "folders") params.set("folders", "1");
    if (search.trim()) params.set("q", search.trim());
    if (placeSearch) params.set("place", "1");
    if (mediaFilter !== "all") params.set("type", mediaFilter);
    if (yearFilter) params.set("year", yearFilter);
    if (monthFilter) params.set("month", monthFilter);
    if (sortBy !== "newest") params.set("sort", sortBy);
    if (tab === "folders" && activeFolderId) {
      params.set("folderId", activeFolderId);
    }
    if (tab === "albums" && activeAlbumId) {
      params.set("albumId", activeAlbumId);
    }
    if (tab === "curated") {
      if (curatedFilter === "favorites") params.set("favorites", "1");
      if (curatedFilter === "gps") {
        params.set("hasGps", "1");
        if (mapLocation) {
          params.set("lat", String(mapLocation.lat));
          params.set("lng", String(mapLocation.lng));
        }
      }
    }

    const filters = new URLSearchParams(params);
    filters.delete("offset");
    filters.delete("meta");
    const queryKey = `${tab}:${filters}`;
    const append = mobile && tab === "timeline" && page > 1 && loadedQuery.current === queryKey;
    setLoading(true);
    if (!append) {
      loadedPage.current = 0;
      setPhotos([]);
    }
    try {
      const pRes = await fetch(`/api/photos?${params.toString()}`, {
        signal: controller.signal,
        cache: "no-store",
      });

      if (controller.signal.aborted) return;

      if (!pRes.ok) {
        setLoadError(`Unable to load photos (${pRes.status}).`);
        setPhotos([]);
        setTotalCount(0);
      } else {
        const pData = await pRes.json();
        if (controller.signal.aborted) return;
        loadedQuery.current = queryKey;
        loadedPage.current = page;
        setPhotos(prev => {
          if (!append) return pData.photos;
          const seen = new Set(prev.map(p => p.id));
          return [...prev, ...pData.photos.filter((p: Photo) => !seen.has(p.id))];
        });
        setTotalCount(Number(pData.totalCount ?? 0));
        setMatchedPlace(pData.matchedPlace || null);
        if (pData.folders) setFolders(pData.folders);
        if (pData.stats) setStats(pData.stats);
        if (pData.years) setYears(pData.years);
        setMonthSummaries(pData.monthSummaries || []);
        setGpsClusters(pData.clusters || []);
        if (pData.onThisDayPhotos) setOnThisDayPhotos(pData.onThisDayPhotos);
        if (pData.stats?.rootFolderId && !rootFolderInput) {
          setRootFolderInput(pData.stats.rootFolderId);
        }
      }
      setLoading(false);

      if (!metaLoadedRef.current || tab === "albums") {
        metaLoadedRef.current = true;
        const [aRes, sRes] = await Promise.all([
          fetch("/api/albums", { signal: controller.signal }),
          fetch("/api/share", { signal: controller.signal }),
        ]);
        if (!controller.signal.aborted) {
          if (aRes.ok) {
            const aData = await aRes.json();
            setAlbums(aData.albums || []);
          }
          if (sRes.ok) {
            const sData = await sRes.json();
            setShareLinks(sData.links || []);
          }
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setLoadError("Unable to load gallery data.");
      setLoading(false);
    }
  }, [
    tab,
    search,
    placeSearch,
    activeFolderId,
    activeAlbumId,
    curatedFilter,
    mapLocation,
    mediaFilter,
    yearFilter,
    monthFilter,
    sortBy,
    page,
    pageSize,
    mobile,
  ]);

  useEffect(() => {
    const delay = search.trim() ? 150 : 0;
    const t = setTimeout(() => {
      loadData();
    }, delay);
    return () => clearTimeout(t);
  }, [loadData, search]);

  useEffect(() => {
    const target = nextBatch.current;
    if (!target || loading || loadError || !mobile || tab !== "timeline" || page !== loadedPage.current || page >= totalPages || lightboxState) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect();
        setPage(page + 1);
      }
    }, { rootMargin: "400px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [loading, loadError, mobile, tab, page, totalPages, lightboxState, photos]);

  useEffect(() => {
    if (tab !== "settings") return;
    let active = true;
    const fetchAi = async () => {
      try {
        const res = await fetch("/api/ai/pending?limit=1", {
          cache: "no-store",
        });
        if (res.ok && active) {
          const data = await res.json();
          setAiStats({
            gemini: data.gemini,
            totalIndexed: Number(data.totalIndexed ?? 0),
            totalPending: Number(data.totalPending ?? 0),
            totalImages: Number(data.totalImages ?? 0),
          });
        }
      } catch {}
    };
    fetchAi();
    const timer = setInterval(fetchAi, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [tab]);

  const photoPositions = useMemo(() => new Map(photos.map((p, i) => [p.id, i])), [photos]);
  const groupedByMonth = useMemo(() => {
    const groups = new Map<string, Photo[]>();
    const format = new Intl.DateTimeFormat("cs-CZ", {
      month: "long", year: "numeric", timeZone: phoneView ? "UTC" : undefined,
    });
    for (const p of photos) {
      const d = new Date(p.takenAt);
      const label = Number.isNaN(d.getTime())
        ? "Neznámé datum"
        : format.format(d);
      const cap = label.charAt(0).toUpperCase() + label.slice(1);
      if (!groups.has(cap)) groups.set(cap, []);
      groups.get(cap)!.push(p);
    }
    return Array.from(groups.entries());
  }, [photos, phoneView]);

  useEffect(() => {
    if (!phoneView || tab !== "timeline" || !timeline.current) return;
    const sections = timeline.current.querySelectorAll<HTMLElement>("[data-month]");
    if (!sections.length) {
      setVisibleMonth("");
      return;
    }
    let current = -1;
    const trackMonth = () => {
      const edge = header.current?.getBoundingClientRect().bottom ?? 0;
      let index = 0;
      let end = sections.length;
      while (index + 1 < end) {
        const mid = Math.floor((index + end) / 2);
        if (sections[mid].getBoundingClientRect().top < edge) index = mid;
        else end = mid;
      }
      if (current === index) return;
      current = index;
      setVisibleMonth(sections[index].dataset.month ?? "");
    };
    trackMonth();
    window.addEventListener("scroll", trackMonth, { passive: true });
    window.addEventListener("resize", trackMonth);
    return () => {
      window.removeEventListener("scroll", trackMonth);
      window.removeEventListener("resize", trackMonth);
    };
  }, [phoneView, tab, groupedByMonth, density, toolsOpen, hideOnThisDay]);

  const shownYear = yearFilter || visibleMonth.slice(0, 4) || years[0] || "";
  const shownMonth = monthFilter || visibleMonth.slice(5, 7);
  const choosePeriod = (year: string, month: string) => {
    setYearFilter(year);
    setMonthFilter(month);
    setPage(1);
    setToolsOpen(false);
    window.scrollTo(0, 0);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleFavorite = async (photoId: string) => {
    const res = await fetch(`/api/photos/${photoId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ toggleFavorite: true }),
    });
    if (res.ok) {
      const { photo } = await res.json();
      setLightboxState(state => state && { ...state, items: state.items.map(p => p.id === photoId ? photo : p) });
      setPhotos((prev) => prev.map((p) => (p.id === photoId ? photo : p)));
      setOnThisDayPhotos((prev) =>
        prev.map((p) => (p.id === photoId ? photo : p))
      );
    }
  };

  const handleUpdateTags = async (photoId: string, tags: string[]) => {
    const res = await fetch(`/api/photos/${photoId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tags }),
    });
    if (res.ok) {
      const { photo } = await res.json();
      setLightboxState(state => state && { ...state, items: state.items.map(p => p.id === photoId ? photo : p) });
      setPhotos((prev) => prev.map((p) => (p.id === photoId ? photo : p)));
    }
  };

  const handleDownloadZip = async () => {
    if (selectedIds.size === 0) return;
    setZipLoading(true);
    try {
      const res = await fetch("/api/download-zip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoIds: Array.from(selectedIds) }),
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `rodinne-fotky-${new Date().toISOString().slice(0, 10)}.zip`;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        alert(`Download failed (${res.status}).`);
      }
    } catch {
      alert("Download interrupted. Try a smaller selection.");
    } finally {
      setZipLoading(false);
    }
  };

  const handleCreateAlbum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAlbumName.trim()) return;
    const res = await fetch("/api/albums", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newAlbumName,
        description: newAlbumDesc,
        photoIds: Array.from(selectedIds),
      }),
    });
    if (res.ok) {
      setNewAlbumName("");
      setNewAlbumDesc("");
      setSelectedIds(new Set());
      setSelectMode(false);
      loadData();
    }
  };

  const handleAddSelectedToAlbum = async (albumId: string) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const res = await fetch("/api/albums", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "addPhotos",
        albumId,
        photoIds: ids,
      }),
    });
    if (res.ok) {
      setShowAddToAlbumModal(false);
      setSelectedIds(new Set());
      setSelectMode(false);
      setSearch("");
      setPlaceSearch(false);
      setMatchedPlace(null);
      setTab("albums");
      setActiveAlbumId(albumId);
    }
  };

  const handleQuickCreateAndAddAlbum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickAlbumName.trim()) return;
    const res = await fetch("/api/albums", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: quickAlbumName,
        photoIds: Array.from(selectedIds),
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setQuickAlbumName("");
      setShowAddToAlbumModal(false);
      setSelectedIds(new Set());
      setSelectMode(false);
      setSearch("");
      setPlaceSearch(false);
      setMatchedPlace(null);
      setTab("albums");
      setActiveAlbumId(data.album?.id || null);
    }
  };

  const handleCreateShareLink = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!shareModalAlbum) return;
    const res = await fetch("/api/share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        allowOriginals: new FormData(e.currentTarget).has("originals"),
        albumId: shareModalAlbum.id,
        title: shareModalAlbum.name,
        pin: sharePin || undefined,
        expiresInDays: shareDays ? Number(shareDays) : undefined,
      }),
    });
    if (res.ok) {
      setSharePin("");
      setShareModalAlbum(null);
      loadData();
    }
  };

  const handleSyncDrive = async (mode: "incremental" | "full") => {
    setSyncing(true);
    setSyncMessage(
      mode === "incremental"
        ? "Kontroluji nové a změněné fotky na Google Drive…"
        : "Spouštím úplnou synchronizaci celé složky z Google Drive…"
    );
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rootFolderId: rootFolderInput, mode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSyncMessage(data.error || "Synchronizace selhala.");
        setSyncing(false);
        return;
      }

      const poll = async () => {
        const pRes = await fetch("/api/sync", { cache: "no-store" });
        if (!pRes.ok) {
          setSyncing(false);
          return;
        }
        const prog = await pRes.json();
        if (prog.running) {
          setSyncMessage(
            `Synchronizuji… ${prog.syncedCount} fotek • ${prog.folderCount} složek (${prog.currentFolder})`
          );
          setTimeout(poll, 2000);
        } else {
          setSyncing(false);
          if (prog.lastError) {
            setSyncMessage(`Chyba: ${prog.lastError}`);
          } else {
            setSyncMessage(
              `Hotovo! Synchronizováno ${prog.syncedCount} položek z ${prog.folderCount} složek.`
            );
          }
          loadData();
        }
      };
      setTimeout(poll, 1500);
    } catch {
      setSyncing(false);
      setSyncMessage("Synchronizace selhala.");
    }
  };

  const renderPhotoCard = (p: Photo, globalIdx: number, list: Photo[] = photos) => (
    <PhotoCard
      key={p.id}
      photo={p}
      compact={phoneView}
      isSelected={selectedIds.has(p.id)}
      selectMode={selectMode}
      onClick={() => {
        if (selectMode) toggleSelect(p.id);
        else setLightboxState({ items: list, index: globalIdx });
      }}
    />
  );

  const gridClass = phoneView ? "phone-grid" : "grid grid-cols-3 gap-0.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8 2xl:grid-cols-10 sm:gap-2";
  const renderPhotoGrid = (items: Photo[]) => (
    <div className={gridClass}>
      {items.map((p, idx) => renderPhotoCard(p, idx, items))}
    </div>
  );

  return (
    <div className={`min-h-dvh pb-24 sm:pb-8 ${phoneView ? "phone-library" : ""}`} data-density={density}>
      {/* Header */}
      <header ref={header} className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-xl">
        {phoneView && (
          <div className="flex h-16 items-center justify-between gap-2 px-4">
            <h1 className="min-w-0 truncate text-[28px] font-bold tracking-tight">
              {{ timeline: "Photos", albums: "Albums", folders: "Folders", curated: "Collections", settings: "Settings" }[tab]}
            </h1>
            {tab !== "settings" && (
              <div className="flex shrink-0 items-center gap-2">
                <button className="rounded-full bg-white/10 px-4 py-2.5 text-sm font-semibold"
                  onClick={() => { setSelectMode(!selectMode); setSelectedIds(new Set()); }}>
                  {selectMode ? "Done" : "Select"}
                </button>
                <button aria-label="Search and filters" aria-expanded={toolsOpen}
                  className="relative grid size-11 place-items-center rounded-full bg-white/10"
                  onClick={() => setToolsOpen(!toolsOpen)}>
                  {toolsOpen ? <X size={20} /> : <Search size={20} />}
                  {!toolsOpen && (search || yearFilter || mediaFilter !== "all") &&
                    <span className="absolute right-0 top-0 size-2.5 rounded-full bg-blue-400" />}
                </button>
              </div>
            )}
          </div>
        )}
        {phoneView && tab === "timeline" && years.length > 0 && (
          <div className="flex items-center gap-1 px-3 pb-2" data-period={`${shownYear}-${shownMonth}`}>
            <label className={`relative flex h-11 items-center gap-1 rounded-full px-3 font-semibold focus-within:ring-2 ${monthFilter ? "bg-blue-500/30" : "bg-white/10"}`}>
              {MONTHS_CS.find(([m]) => m === shownMonth)?.[1] ?? "Month"}
              <ChevronDown size={15} />
              <select aria-label="Month" value={monthFilter} className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                onChange={e => choosePeriod(shownYear, e.target.value)}>
                <option value="">All months</option>
                {MONTHS_CS.map(([m, name]) => <option key={m} value={m}>{name}</option>)}
              </select>
            </label>
            <label className={`relative flex h-11 items-center gap-1 rounded-full px-3 font-semibold focus-within:ring-2 ${yearFilter ? "bg-blue-500/30" : "bg-white/10"}`}>
              {shownYear}
              <ChevronDown size={15} />
              <select aria-label="Year" value={yearFilter} className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                onChange={e => choosePeriod(e.target.value, "")}>
                <option value="">All years</option>
                {years.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
            {yearFilter && (
              <button className="ml-auto h-11 px-3 font-medium text-blue-400" onClick={() => choosePeriod("", "")}>All</button>
            )}
          </div>
        )}
        {showTools && (!phoneView || tab !== "settings") && (
        <div className="flex w-full items-center justify-between gap-2 px-3 py-3 sm:gap-3 sm:px-6 lg:px-8">
          {!phoneView && <div className="hidden sm:flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-600 text-zinc-950 shadow-lg shadow-amber-500/20">
              <ImageIcon className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-white sm:text-base">
                Rodinná Fotogalerie
              </h1>
              <p className="text-[11px] text-zinc-400">
                {stats?.demoMode ? "Ukázkový režim • " : "Google Drive • "}
                {stats?.totalPhotos ?? 0} snímků
              </p>
            </div>
          </div>}

          {/* Search */}
          <div className="relative flex flex-1 max-w-md items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="search"
                maxLength={200}
                aria-label="Search photos"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  placeSearch
                    ? "Hledat místo, obec, adresu (např. Kyjovice)…"
                    : "Search photos, tags, year…"
                }
                className="w-full min-w-0 rounded-full border border-zinc-800 bg-zinc-900 py-2 pl-9 pr-8 text-base sm:text-sm text-white placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
              />
              {search && (
                <button
                  onClick={() => {
                    setSearch("");
                    setMatchedPlace(null);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setPlaceSearch((v) => !v)}
              title="Hledat striktně podle GPS místa / adresy"
              className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-2 text-xs font-medium transition ${
                placeSearch
                  ? "bg-emerald-500 text-zinc-950"
                  : "border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white"
              }`}
            >
              <MapPin className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Místo</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {!phoneView && <button
              onClick={() => {
                setSelectMode((v) => !v);
                setSelectedIds(new Set());
              }}
              className={`flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-medium transition ${
                selectMode
                  ? "bg-amber-500 text-zinc-950"
                  : "bg-zinc-900 text-zinc-200 border border-zinc-800 hover:bg-zinc-800"
              }`}
            >
              <CheckSquare className="h-4 w-4" />
              <span className="hidden sm:inline">
                {selectMode ? "Hotovo" : "Vybrat"}
              </span>
            </button>}
            <a
              href="/cdn-cgi/access/logout"
              title="Odhlásit se z Cloudflare Access"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
        )}

        {/* Desktop Navigation */}
        <nav className="hidden w-full gap-1 px-6 pb-2 sm:flex lg:px-8">
          {(
            [
              ["timeline", "Časová osa", Calendar],
              ["folders", "Složky Drive", Folder],
              ["albums", "Alba & Sdílení", Share2],
              ["curated", "Oblíbené & Mapa", Heart],
              ["settings", "Nastavení & Sync", Settings],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              onClick={() => {
                setTab(key);
                setActiveFolderId(null);
                setActiveAlbumId(null);
              }}
              className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
                tab === key
                  ? "bg-zinc-800 text-amber-400"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </nav>
      </header>

      {/* Main Content */}
      <main className="w-full px-1.5 py-2.5 sm:px-6 sm:py-6 lg:px-8">
        {loadError && <p role="alert" className="p-3 text-rose-300">{loadError}</p>}
        {phoneView && tab !== "settings" && toolsOpen && (
          <div className="mx-3 mb-3 flex items-center justify-between text-sm">
            <span className="flex items-center gap-2"><SlidersHorizontal size={16} /> Grid</span>
            <div role="group" aria-label="Grid density" className="flex rounded-full bg-white/10 p-1">
              {[2, 3, 5].map((columns, i) => (
                <button key={columns} aria-pressed={density === columns} onClick={() => setDensity(columns)}
                  className="rounded-full px-3 py-2 text-xs font-medium aria-pressed:bg-white/20">
                  {["Large", "Medium", "Small"][i]}
                </button>
              ))}
            </div>
          </div>
        )}
        {tab === "timeline" && !placeSearch && showTools && (
          <div className="no-scrollbar flex gap-2 overflow-x-auto text-xs">
            {search.trim() && (
              <button className="mb-2 shrink-0 rounded-full bg-amber-500/15 px-3 py-2 text-amber-300"
                onClick={() => {
                  const q = search.trim();
                  const next = savedSearches.includes(q) ? savedSearches.filter(s => s !== q) : [q, ...savedSearches];
                  try {
                    localStorage.setItem("fg_searches", JSON.stringify(next));
                    setSavedSearches(next);
                  } catch {
                    setLoadError("Cannot save searches on this device.");
                  }
                }}>
                {savedSearches.includes(search.trim()) ? "Remove saved search" : "Save search"}
              </button>
            )}
            {savedSearches.map(q => (
              <button key={q} onClick={() => searchTimeline(q)}
                className="mb-2 shrink-0 rounded-full bg-zinc-800 px-3 py-2">{q}</button>
            ))}
          </div>
        )}
        {tab !== "settings" && showTools && (
          <div className="mb-3 sm:mb-4 space-y-2">
            {/* Row 1: Media type + Sort + Memories */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {(
                [
                  ["all", `Vše (${stats?.totalPhotos ?? 0})`, ImageIcon],
                  [
                    "image",
                    `Fotky (${Math.max(0, (stats?.totalPhotos ?? 0) - (stats?.totalVideos ?? 0))})`,
                    ImageIcon,
                  ],
                  ["video", `Videa (${stats?.totalVideos ?? 0})`, Film],
                ] as const
              ).map(([val, label, Icon]) => (
                <button
                  key={val}
                  onClick={() => setMediaFilter(val)}
                  className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                    mediaFilter === val
                      ? "bg-amber-500 text-zinc-950"
                      : "border border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}

              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as "newest" | "oldest" | "largest")
                }
                className="shrink-0 rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 focus:border-amber-500 focus:outline-none"
              >
                <option value="newest">Nejnovější</option>
                <option value="oldest">Nejstarší</option>
                <option value="largest">Největší</option>
              </select>

              <select
                value={rowsPerPage}
                onChange={(e) => changeRowsPerPage(Number(e.target.value))}
                className="shrink-0 rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 focus:border-amber-500 focus:outline-none"
                title="Počet řádků na stránku"
              >
                <option value={5}>5 řádků</option>
                <option value={10}>10 řádků</option>
                <option value={20}>20 řádků</option>
                <option value={50}>50 řádků</option>
              </select>

              {onThisDayPhotos.length > 0 && tab === "timeline" && hideOnThisDay && (
                <button
                  onClick={toggleHideOnThisDay}
                  className="flex shrink-0 items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300"
                >
                  <Sparkles className="h-3 w-3" />
                  Vzpomínky ({onThisDayPhotos.length})
                </button>
              )}
            </div>

            {/* Row 2: Global Years Bar */}
            {years.length > 0 && !(phoneView && tab === "timeline") && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                <button
                  onClick={() => {
                    setYearFilter("");
                    setMonthFilter("");
                  }}
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                    !yearFilter
                      ? "bg-zinc-100 text-zinc-950"
                      : "border border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:text-white"
                  }`}
                >
                  Všechny roky
                </button>
                {years.map((y) => (
                  <button
                    key={y}
                    onClick={() => {
                      setYearFilter(y === yearFilter ? "" : y);
                      setMonthFilter("");
                    }}
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                      yearFilter === y
                        ? "bg-zinc-100 text-zinc-950"
                        : "border border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:bg-zinc-800"
                    }`}
                  >
                    {y}
                  </button>
                ))}
              </div>
            )}

            {/* Row 3: Matched Place Banner */}
            {matchedPlace && search.trim() && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200">
                <div className="flex items-center gap-1.5 truncate">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span className="truncate">
                    Místo: <strong>{matchedPlace.displayName}</strong> (
                    {totalCount} snímků v okolí)
                  </span>
                </div>
                <button
                  onClick={() => {
                    setSearch("");
                    setPlaceSearch(false);
                    setMatchedPlace(null);
                  }}
                  className="shrink-0 text-emerald-300 hover:text-white"
                >
                  Zrušit
                </button>
              </div>
            )}

            {/* Row 4: Months with Cover Thumbnails when a Year is selected */}
            {yearFilter && monthSummaries.length > 0 && !(phoneView && tab === "timeline") && (
              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                {monthSummaries.map((ms) => {
                  const label =
                    MONTHS_CS.find(([m]) => m === ms.month)?.[1] || ms.month;
                  const isActive = monthFilter === ms.month;
                  return (
                    <button
                      key={ms.month}
                      onClick={() =>
                        setMonthFilter(isActive ? "" : ms.month)
                      }
                      className={`group flex shrink-0 items-center gap-2 rounded-xl border p-1.5 pr-3 text-left transition ${
                        isActive
                          ? "border-amber-400 bg-amber-500/15"
                          : "border-zinc-800 bg-zinc-900/70 hover:border-zinc-700"
                      }`}
                    >
                      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-zinc-800">
                        {ms.coverPhotoIds[0] && (
                          <img
                            src={`/api/photos/${ms.coverPhotoIds[0]}/thumb`}
                            alt=""
                            loading="lazy"
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                            }}
                            className="h-full w-full object-cover"
                          />
                        )}
                      </div>
                      <div>
                        <div
                          className={`text-xs font-semibold ${
                            isActive ? "text-amber-300" : "text-white"
                          }`}
                        >
                          {label}
                        </div>
                        <div className="text-[10px] text-zinc-400">
                          {ms.count} snímků
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Timeline Tab */}
        {tab === "timeline" && (
          <div ref={timeline} className="space-y-4 sm:space-y-6">
            {showTools && onThisDayPhotos.length > 0 && !search && !hideOnThisDay && (
              <section className="rounded-xl sm:rounded-2xl border border-amber-500/20 bg-gradient-to-r from-amber-500/10 via-orange-500/5 to-zinc-900 p-2.5 sm:p-4">
                <div className="mb-2 sm:mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <Sparkles className="h-4 w-4 text-amber-400" />
                    <h2 className="text-xs sm:text-sm font-semibold text-white">
                      Tento den před lety
                    </h2>
                    <span className="text-[11px] text-amber-300/80">
                      ({onThisDayPhotos.length})
                    </span>
                  </div>
                  <button
                    onClick={toggleHideOnThisDay}
                    className="rounded-full bg-zinc-800/80 px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:bg-zinc-700 hover:text-white"
                  >
                    Skrýt
                  </button>
                </div>
                <div className="flex gap-1.5 sm:gap-2.5 overflow-x-auto no-scrollbar pb-0.5">
                  {onThisDayPhotos.map((p, idx) => (
                    <button
                      key={p.id}
                      onClick={() =>
                        setLightboxState({ items: onThisDayPhotos, index: idx })
                      }
                      className="group relative h-20 w-20 sm:h-28 sm:w-28 shrink-0 overflow-hidden rounded-lg sm:rounded-xl bg-zinc-900"
                    >
                      <img
                        src={`/api/photos/${p.id}/thumb`}
                        alt={p.name}
                        className="h-full w-full object-cover transition group-hover:scale-105"
                      />
                      <span className="absolute bottom-1 left-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        {new Date(p.takenAt).getFullYear()}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {loading && photos.length === 0 ? (
              <div className="py-16 text-center text-sm text-zinc-500">
                Načítám galerii…
              </div>
            ) : photos.length === 0 ? (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 py-16 text-center text-sm text-zinc-400">
                Žádné fotky neodpovídají filtru.
              </div>
            ) : (
              groupedByMonth.map(([monthLabel, monthPhotos]) => (
                <section key={monthLabel} data-month={monthPhotos[0].takenAt.slice(0, 7)} className="space-y-2.5">
                  <h2 className="sticky top-[61px] sm:top-[105px] z-20 inline-block rounded-full bg-zinc-950/85 px-3 py-1 text-xs font-semibold text-zinc-200 backdrop-blur-md">
                    {monthLabel}
                  </h2>
                  <div className={gridClass}>
                    {monthPhotos.map((p) => {
                      const globalIdx = photoPositions.get(p.id)!;
                      return renderPhotoCard(p, globalIdx, photos);
                    })}
                  </div>
                </section>
              ))
            )}
            {mobile && page < totalPages && (
              <div ref={nextBatch} className="py-4 text-center text-sm text-zinc-400">
                {loading ? "Loading…" : `${photos.length} / ${totalCount}`}
              </div>
            )}
          </div>
        )}

        {/* Folders Tab */}
        {tab === "folders" && (
          <div className="space-y-4">
            {activeFolderId ? (
              <>
                <button
                  onClick={() => setActiveFolderId(null)}
                  className="text-xs font-medium text-amber-400 hover:underline"
                >
                  ← Zpět na všechny složky
                </button>
                {loading ? (
                  <div className="py-16 text-center text-sm text-zinc-500">
                    Načítám složku…
                  </div>
                ) : (
                  renderPhotoGrid(photos)
                )}
              </>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {folders.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => {
                      setPhotos([]);
                      setLoading(true);
                      setActiveFolderId(f.id);
                    }}
                    className="group flex items-center gap-3.5 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3 text-left transition hover:border-zinc-700 hover:bg-zinc-900"
                  >
                    <img
                      src={`/api/photos/${f.coverPhotoId}/thumb`}
                      alt={f.name}
                      className="h-20 w-20 shrink-0 rounded-xl object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-white group-hover:text-amber-400">
                        {f.name}
                      </div>
                      <div className="truncate text-xs text-zinc-400">
                        {f.path}
                      </div>
                      <div className="mt-1.5 text-xs font-medium text-zinc-300">
                        {f.photoCount} položek
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Albums & Share Tab */}
        {tab === "albums" && (
          <div className="space-y-6">
            {activeAlbumId ? (
              <>
                <button
                  onClick={() => setActiveAlbumId(null)}
                  className="text-xs font-medium text-amber-400 hover:underline"
                >
                  ← Zpět na alba
                </button>
                {loading ? (
                  <div className="py-16 text-center text-sm text-zinc-500">
                    Načítám album…
                  </div>
                ) : (
                  renderPhotoGrid(photos)
                )}
              </>
            ) : (
              <>
                {/* Create Album */}
                <form
                  onSubmit={handleCreateAlbum}
                  className="flex flex-col gap-2.5 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:flex-row"
                >
                  <input
                    value={newAlbumName}
                    onChange={(e) => setNewAlbumName(e.target.value)}
                    placeholder="Název nového rodinného alba…"
                    className="flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
                  />
                  <input
                    value={newAlbumDesc}
                    onChange={(e) => setNewAlbumDesc(e.target.value)}
                    placeholder="Krátký popis (volitelné)"
                    className="flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-amber-400"
                  >
                    <FolderPlus className="h-4 w-4" />
                    Vytvořit album
                  </button>
                </form>

                {/* Albums Grid */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {albums.map((a) => (
                    <div
                      key={a.id}
                      className="flex flex-col justify-between rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3.5"
                    >
                      <div
                        onClick={() => setActiveAlbumId(a.id)}
                        className="flex cursor-pointer items-center gap-3.5"
                      >
                        {a.coverPhotoId ? (
                          <img
                            src={`/api/photos/${a.coverPhotoId}/thumb`}
                            alt={a.name}
                            className="h-20 w-20 shrink-0 rounded-xl object-cover"
                          />
                        ) : (
                          <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-zinc-800 text-zinc-500">
                            <ImageIcon className="h-7 w-7" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-semibold text-white">
                            {a.name}
                          </h3>
                          <p className="line-clamp-2 text-xs text-zinc-400">
                            {a.description || "Rodinné album"}
                          </p>
                          <p className="mt-1 text-xs font-medium text-amber-400">
                            {a.photoCount} fotek
                          </p>
                        </div>
                      </div>
                      <div className="mt-3 flex justify-end border-t border-zinc-800 pt-2.5">
                        <button
                          onClick={() => setShareModalAlbum(a)}
                          className="flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                        >
                          <Link2 className="h-3.5 w-3.5 text-amber-400" />
                          Sdílet odkazem
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Active Share Links */}
                {shareLinks.length > 0 && (
                  <section className="space-y-2.5">
                    <h2 className="text-sm font-semibold text-white">
                      Aktivní sdílené odkazy pro rodinu
                    </h2>
                    <div className="space-y-2">
                      {shareLinks.map((s) => (
                        <div
                          key={s.token}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/50 px-4 py-3 text-xs"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2 font-medium text-white">
                              {s.title}
                              {s.hasPin && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] text-amber-300">
                                  <Lock className="h-3 w-3" /> PIN
                                </span>
                              )}
                            </div>
                            <div className="text-zinc-400">
                              Zobrazení: {s.views}
                              {s.expiresAt &&
                                ` • Vyprší: ${new Date(
                                  s.expiresAt
                                ).toLocaleDateString("cs-CZ")}`}
                            </div>
                          </div>
                          <button className="text-rose-300" onClick={async () => {
                            if (!confirm("Revoke this link?")) return;
                            const res = await fetch("/api/share", {
                              method: "DELETE", headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ token: s.token }),
                            });
                            if (!res.ok) return alert("Unable to revoke link.");
                            setShareLinks((await res.json()).links);
                          }}>Revoke</button>
                          <a
                            href={`/share/${s.token}`}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-lg bg-amber-500/15 px-3 py-1.5 font-medium text-amber-400 hover:bg-amber-500/25"
                          >
                            Otevřít /share/{s.token} →
                          </a>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        )}

        {/* Curated: Favorites & GPS Map */}
        {tab === "curated" && (
          <div className="space-y-4">
            <div className="flex gap-2">
              <button
                onClick={() => {
                  setCuratedFilter("favorites");
                  setMapLocation(null);
                }}
                className={`flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium ${
                  curatedFilter === "favorites"
                    ? "bg-rose-500 text-white"
                    : "bg-zinc-900 text-zinc-300 border border-zinc-800"
                }`}
              >
                <Heart className="h-3.5 w-3.5" /> Oblíbené
              </button>
              <button
                onClick={() => setCuratedFilter("gps")}
                className={`flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium ${
                  curatedFilter === "gps"
                    ? "bg-emerald-500 text-zinc-950"
                    : "bg-zinc-900 text-zinc-300 border border-zinc-800"
                }`}
              >
                <MapPin className="h-3.5 w-3.5" /> Mapa vzpomínek (GPS)
              </button>
            </div>
            {curatedFilter === "gps" && (
              <PhotoMap
                clusters={gpsClusters}
                selected={mapLocation}
                focusLocation={matchedPlace}
                onSelect={(loc) => {
                  setPhotos([]);
                  setLoading(true);
                  setMapLocation(loc);
                }}
              />
            )}
            {loading ? (
              <div className="py-12 text-center text-sm text-zinc-500">
                Načítám fotky…
              </div>
            ) : (
              renderPhotoGrid(photos)
            )}
          </div>
        )}

        {/* Settings & Drive Sync */}
        {tab === "settings" && (
          <div className="grid gap-4 md:grid-cols-2">
            <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 md:col-span-2">
              <h2 className="font-semibold">Appearance</h2>
              <div role="group" aria-label="Gallery appearance" className="flex max-w-sm rounded-full bg-black/40 p-1">
                {(["Classic", "iPhone"] as const).map(label => (
                  <button key={label} aria-pressed={phoneView === (label === "iPhone")}
                    className="min-h-11 flex-1 rounded-full text-sm font-semibold aria-pressed:bg-white/20"
                    onClick={() => {
                      setPhoneView(label === "iPhone");
                      setToolsOpen(false);
                      try {
                        localStorage.setItem("fg_view", label.toLowerCase());
                        setViewError(false);
                      } catch {
                        setViewError(true);
                      }
                    }}>{label}</button>
                ))}
              </div>
              <p className="text-xs text-zinc-400">
                {viewError ? "Storage unavailable. This choice applies to this session only." : "Saved on this device only."}
              </p>
              <button className="text-sm font-medium text-blue-400" onClick={() => { setTab("timeline"); window.scrollTo(0, 0); }}>
                View library →
              </button>
            </section>
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <Cloud className="h-5 w-5 text-amber-400" />
                <h2 className="text-base font-semibold text-white">
                  Google Drive synchronizace
                </h2>
              </div>

              <div className="rounded-xl bg-zinc-950/70 p-3.5 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-zinc-400">Stav připojení:</span>
                  <span
                    className={
                      stats?.driveConfigured
                        ? "text-emerald-400 font-medium"
                        : "text-amber-400 font-medium"
                    }
                  >
                    {stats?.driveConfigured
                      ? "Připojeno (OAuth2)"
                      : "Ukázkový režim (čeká na OAuth Secret)"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Poslední synchronizace:</span>
                  <span className="text-zinc-200">
                    {stats?.lastSyncAt
                      ? new Date(stats.lastSyncAt).toLocaleString("cs-CZ")
                      : "Zatím neproběhla"}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-zinc-300">
                  ID kořenové složky Google Drive
                </label>
                <input
                  value={rootFolderInput}
                  onChange={(e) => setRootFolderInput(e.target.value)}
                  placeholder="např. 1AbCdEf... nebo root"
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                />
              </div>

              <button
                onClick={() => handleSyncDrive("incremental")}
                disabled={syncing}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
                />
                {syncing ? "Synchronizuji…" : "Zkontrolovat nové fotky"}
              </button>
              <button
                onClick={() => handleSyncDrive("full")}
                disabled={syncing}
                className="w-full rounded-xl border border-zinc-700 px-4 py-2 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
              >
                Úplná synchronizace (projde celý Drive)
              </button>

              {syncMessage && (
                <p className="rounded-xl bg-zinc-800 p-3 text-xs text-zinc-200">
                  {syncMessage}
                </p>
              )}
            </section>

            <section className="rounded-2xl border border-amber-500/20 bg-gradient-to-br from-amber-500/10 to-zinc-900 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Sparkles className="h-5 w-5 text-amber-400" />
                  <h2 className="text-base font-semibold text-white">
                    AI · Gemini & CLIP
                  </h2>
                </div>
                {aiStats && aiStats.totalImages > 0 && (
                  <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-300">
                    {Math.round(
                      (aiStats.totalIndexed / aiStats.totalImages) * 100
                    )}{" "}
                    %
                  </span>
                )}
              </div>
              {aiStats?.gemini && (
                <div className="rounded-xl bg-zinc-950/60 p-3 text-sm leading-6">
                  <strong>Gemini · {aiStats.gemini.enabled ? "Enabled" : "Disabled"}</strong>
                  <p>New photos: {aiStats.gemini.pending} queued · {aiStats.gemini.completed} ready · {aiStats.gemini.failed} failed</p>
                  <p>Pilot requests: {aiStats.gemini.requests} / {aiStats.gemini.limit}</p>
                </div>
              )}

              {aiStats && aiStats.totalImages > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-amber-500 transition-all duration-500"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (aiStats.totalIndexed / aiStats.totalImages) * 100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-zinc-400">
                    <span>
                      CLIP:{" "}
                      <strong className="text-white">
                        {aiStats.totalIndexed.toLocaleString("cs-CZ")}
                      </strong>
                    </span>
                    <span>
                      Zbývá:{" "}
                      <strong className="text-zinc-200">
                        {aiStats.totalPending.toLocaleString("cs-CZ")}
                      </strong>
                    </span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 pt-2 text-xs">
                <div className="rounded-xl bg-zinc-950/60 p-3">
                  <div className="text-zinc-400">Celkem položek z Drive</div>
                  <div className="text-lg font-bold text-white">
                    {(stats?.totalPhotos ?? 0).toLocaleString("cs-CZ")}
                  </div>
                </div>
                <div className="rounded-xl bg-zinc-950/60 p-3">
                  <div className="text-zinc-400">Složek / Alb</div>
                  <div className="text-lg font-bold text-white">
                    {stats?.totalFolders ?? 0} / {stats?.totalAlbums ?? 0}
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}
        {/* Pagination Bar */}
        {tab !== "settings" &&
          !(mobile && tab === "timeline") &&
          !(tab === "folders" && !activeFolderId) &&
          !(tab === "albums" && !activeAlbumId) &&
          totalCount > 0 && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 px-3 py-2.5 text-xs">
            <div className="text-zinc-400">
              Stránka <span className="font-semibold text-white">{page}</span> z{" "}
              <span className="font-semibold text-white">{totalPages}</span>{" "}
              <span className="hidden sm:inline">
                ({totalCount.toLocaleString("cs-CZ")} položek)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setPage((p) => Math.max(1, p - 1));
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                disabled={page <= 1}
                className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
              >
                ← Předchozí
              </button>
              <button
                onClick={() => {
                  setPage((p) => Math.min(totalPages, p + 1));
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                disabled={page >= totalPages}
                className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
              >
                Další →
              </button>
            </div>
          </div>
        )}

        {/* Build Footer */}
        <footer className="mt-6 border-t border-zinc-900 pt-3 text-center text-[11px] text-zinc-500">
          Build:{" "}
          <span className="font-mono text-zinc-400">
            {(process.env.NEXT_PUBLIC_GIT_SHA || "dev").slice(0, 7)}
          </span>
          {process.env.NEXT_PUBLIC_BUILD_TIME && (
            <>
              {" • "}
              <span>
                {new Date(process.env.NEXT_PUBLIC_BUILD_TIME).toLocaleString(
                  "cs-CZ"
                )}
              </span>
            </>
          )}
        </footer>
      </main>

      {/* Multi-select Floating Bar */}
      {selectMode && selectedIds.size > 0 && (
        <div className="fixed bottom-20 sm:bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full border border-zinc-700 bg-zinc-900/95 px-4 py-2.5 shadow-2xl backdrop-blur-xl">
          <span className="text-xs font-semibold text-white">
            Vybráno: {selectedIds.size}
          </span>
          <button
            onClick={handleDownloadZip}
            disabled={zipLoading}
            className="flex items-center gap-1.5 rounded-full bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
          >
            <Download className="h-3.5 w-3.5" />
            {zipLoading ? "Balím ZIP…" : "Stáhnout ZIP"}
          </button>
          <button
            onClick={() => setShowAddToAlbumModal(true)}
            className="rounded-full bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
          >
            Do alba
          </button>
        </div>
      )}

      {/* Add to Album Modal */}
      {showAddToAlbumModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">
                Přidat {selectedIds.size} vybraných do alba
              </h3>
              <button
                type="button"
                onClick={() => setShowAddToAlbumModal(false)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {albums.length > 0 && (
              <div className="space-y-1.5 max-h-52 overflow-y-auto">
                <p className="text-xs font-medium text-zinc-400">
                  Vybrat existující album:
                </p>
                {albums.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => handleAddSelectedToAlbum(a.id)}
                    className="flex w-full items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-2.5 text-left text-sm text-white hover:border-amber-500/50 hover:bg-zinc-800"
                  >
                    <span className="truncate font-medium">{a.name}</span>
                    <span className="text-xs text-amber-400">
                      {a.photoCount} fotek
                    </span>
                  </button>
                ))}
              </div>
            )}

            <form
              onSubmit={handleQuickCreateAndAddAlbum}
              className="space-y-2.5 border-t border-zinc-800 pt-3"
            >
              <label className="block text-xs font-medium text-zinc-400">
                Nebo vytvořit nové album:
              </label>
              <div className="flex gap-2">
                <input
                  value={quickAlbumName}
                  onChange={(e) => setQuickAlbumName(e.target.value)}
                  placeholder="Název nového alba…"
                  className="flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-amber-400"
                >
                  Přidat
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Share Modal */}
      {shareModalAlbum && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleCreateShareLink}
            className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">
                Sdílet album „{shareModalAlbum.name}“
              </h3>
              <button
                type="button"
                onClick={() => setShareModalAlbum(null)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3 text-sm">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  PIN pro otevření (volitelné)
                </label>
                <input
                  value={sharePin}
                  onChange={(e) => setSharePin(e.target.value)}
                  placeholder="např. 1234"
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-white focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Platnost odkazu (dny, 0 = neomezeně)
                </label>
                <input
                  type="number"
                  value={shareDays}
                  onChange={(e) => setShareDays(e.target.value)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-white focus:border-amber-500 focus:outline-none"
                />
              </div>
              <label className="flex items-start gap-2 text-xs text-zinc-300">
                <input type="checkbox" name="originals" />
                Allow videos and original downloads, including embedded GPS data. Otherwise only still previews are shared.
              </label>
            </div>
            <button
              type="submit"
              className="w-full rounded-xl bg-amber-500 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-amber-400"
            >
              Vytvořit rodinný odkaz
            </button>
          </form>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-zinc-800 bg-zinc-950/95 py-2 backdrop-blur-xl sm:hidden">
        {(
          [
            ["timeline", "Galerie", Calendar],
            ["folders", "Složky", Folder],
            ["albums", "Alba", Share2],
            ["curated", "Výběry", Heart],
            ["settings", "Nastavení", Settings],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            aria-current={tab === key ? "page" : undefined}
            onClick={() => {
              setTab(key);
              setToolsOpen(false);
              if (phoneView) window.scrollTo(0, 0);
              setActiveFolderId(null);
              setActiveAlbumId(null);
            }}
            className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[10px] font-medium ${
              tab === key ? "text-amber-400" : "text-zinc-400"
            }`}
          >
            <Icon className="h-5 w-5" />
            {label}
          </button>
        ))}
      </nav>

      {/* Lightbox */}
      {lightboxState !== null && (
        <Lightbox
          photos={lightboxState.items}
          initialIndex={lightboxState.index}
          onSearch={searchTimeline}
          onClose={() => setLightboxState(null)}
          onToggleFavorite={handleToggleFavorite}
          onUpdateTags={handleUpdateTags}
        />
      )}
    </div>
  );
}
