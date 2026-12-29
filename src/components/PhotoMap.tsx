"use client";

import React, { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { GpsCluster } from "@/lib/db";

interface PhotoMapProps {
  clusters: GpsCluster[];
  selected: { lat: number; lng: number } | null;
  focusLocation?: { lat: number; lng: number } | null;
  onSelect: (loc: { lat: number; lng: number } | null) => void;
}

export function PhotoMap({
  clusters,
  selected,
  focusLocation,
  onSelect,
}: PhotoMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [49.8, 16.5],
      zoom: 6,
      zoomControl: true,
    });

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
      // OSM blocks tile requests without a referrer; send the origin only, despite the app-wide no-referrer.
      referrerPolicy: "origin",
    }).addTo(map);

    const layer = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = layer;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusLocation) return;
    map.setView([focusLocation.lat, focusLocation.lng], 12, { animate: true });
  }, [focusLocation]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    for (const c of clusters) {
      const isSelected =
        selected &&
        Math.abs(selected.lat - c.lat) < 0.005 &&
        Math.abs(selected.lng - c.lng) < 0.005;

      const size = c.count > 100 ? 38 : c.count > 20 ? 32 : 26;
      const icon = L.divIcon({
        className: "",
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
        html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,0.45);border:2px solid ${
          isSelected ? "#ffffff" : "#09090b"
        };background:${isSelected ? "#10b981" : "#f59e0b"};color:#09090b;">${
          c.count > 999 ? "1k+" : c.count
        }</div>`,
      });

      const marker = L.marker([c.lat, c.lng], { icon });
      marker.on("click", () => {
        onSelect({ lat: c.lat, lng: c.lng });
      });
      marker.addTo(layer);
    }
  }, [clusters, selected, onSelect]);

  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-xl sm:rounded-2xl border border-zinc-800 bg-zinc-900">
        <div ref={containerRef} className="h-64 md:h-[520px] lg:h-[600px] w-full z-10" />
        {selected && (
          <button
            onClick={() => onSelect(null)}
            className="absolute top-2.5 right-2.5 z-[400] rounded-full bg-zinc-950/90 px-3 py-1.5 text-xs font-semibold text-amber-400 shadow-lg border border-zinc-700 hover:bg-zinc-900"
          >
            Zobrazit všechna místa ×
          </button>
        )}
      </div>
      <p className="text-[11px] text-zinc-400 px-1">
        Klepni na oranžové kolečko na mapě pro zobrazení fotek z daného místa (
        {clusters.length} lokalit).
      </p>
    </div>
  );
}
