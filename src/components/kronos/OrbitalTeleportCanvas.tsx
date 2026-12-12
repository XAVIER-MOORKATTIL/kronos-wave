"use client";
import { useEffect, useRef } from "react";
import type { StationSatelliteResult } from "./types";
import { STATIONS, fmt } from "./types";

function proj(lat: number, lon: number, w: number, h: number) {
  return { x: ((lon + 180) / 360) * w, y: ((90 - lat) / 180) * h };
}

export default function OrbitalTeleportCanvas({ track, selected, onSelect }: {
  track: StationSatelliteResult[]; selected: string; onSelect: (s: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const trackRef = useRef(track);
  const selRef = useRef(selected);
  useEffect(() => { trackRef.current = track; selRef.current = selected; }, [track, selected]);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const c = canvasRef.current;
      if (c) {
        const ctx = c.getContext("2d");
        if (ctx) {
          const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
          if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);
          ctx.fillStyle = "#020617"; ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = "rgba(56,189,248,0.12)"; ctx.lineWidth = 1;
          for (let lon = -180; lon <= 180; lon += 30) { const a = proj(0, lon, w, h), b = proj(85, lon, w, h); ctx.beginPath(); ctx.moveTo(a.x, b.y); ctx.lineTo(a.x, h - b.y); ctx.stroke(); }
          for (let lat = -60; lat <= 60; lat += 30) { const p = proj(lat, 0, w, h); ctx.beginPath(); ctx.moveTo(0, p.y); ctx.lineTo(w, p.y); ctx.stroke(); }
          ctx.strokeStyle = "rgba(56,189,248,0.35)"; ctx.strokeRect(4, 4, w - 8, h - 8);
          const sel = selRef.current;
          for (const r of trackRef.current) {
            const sp = proj(r.satGeodetic.lat, r.satGeodetic.lon, w, h);
            const st = proj(r.station.lat, r.station.lon, w, h);
            const active = r.station.name === sel;
            ctx.strokeStyle = active ? "#22d3ee" : "rgba(148,163,184,0.5)";
            ctx.setLineDash(active ? [] : [4, 4]);
            ctx.beginPath(); ctx.moveTo(st.x, st.y);
            ctx.quadraticCurveTo((st.x + sp.x) / 2, Math.min(st.y, sp.y) - 24, sp.x, sp.y); ctx.stroke();
            ctx.setLineDash([]);
            ctx.strokeStyle = "rgba(250,204,21,0.45)";
            ctx.beginPath(); ctx.arc(sp.x, sp.y, 7, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = "#facc15"; ctx.beginPath(); ctx.arc(sp.x, sp.y, 2.5, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#e2e8f0"; ctx.font = "9px monospace";
            if (active) ctx.fillText(r.satelliteName, sp.x + 9, sp.y - 6);
            ctx.fillStyle = active ? "#22d3ee" : "#94a3b8";
            ctx.beginPath(); ctx.arc(st.x, st.y, active ? 5 : 3.5, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#e2e8f0"; ctx.fillText(r.station.name, st.x + 7, st.y + 3);
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const cur = track.find((r) => r.station.name === selected) ?? track[0] ?? null;
  return (
    <section className="kw-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-100">Orbital Teleport <span className="text-cyan-400">· LEO SGP4</span></h2>
        <div className="flex flex-wrap gap-1">
          {STATIONS.map((s) => (
            <button key={s} onClick={() => onSelect(s)} className={`kw-btn ${selected === s ? "kw-btn-active" : ""}`}>{s}</button>
          ))}
        </div>
      </div>
      <canvas ref={canvasRef} className="mt-3 h-[280px] w-full rounded border border-slate-800" />
      {cur ? (
        <div className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-3 lg:grid-cols-6">
          <div className="kw-tile"><p className="kw-label">Satellite</p><p className="kw-val text-[13px]">{cur.satelliteName}</p><p className="text-[9px] text-slate-500">NORAD {cur.noradId ?? "—"}</p></div>
          <div className="kw-tile"><p className="kw-label">Slant Range</p><p className="kw-val">{fmt(cur.rangeKm, 0)} km</p><p className="text-[9px] text-slate-500">rate {fmt(cur.rangeRateKmS, 2)} km/s</p></div>
          <div className="kw-tile"><p className="kw-label">Doppler Shift</p><p className="kw-val text-cyan-300">{fmt(cur.dopplerShiftHz / 1000)} kHz</p><p className="text-[9px] text-slate-500">{fmt(cur.dopplerShiftHz, 0)} Hz @3GHz</p></div>
          <div className="kw-tile"><p className="kw-label">FSPL</p><p className="kw-val">{fmt(cur.fsplDb)} dB</p><p className="text-[9px] text-slate-500">free-space @3GHz</p></div>
          <div className="kw-tile"><p className="kw-label">Einstein Sagnac</p><p className="kw-val text-amber-300">{fmt(cur.sagnacDelayMs * 1e6, 1)} ns</p><p className="text-[9px] text-slate-500">{fmt(cur.sagnacDelayMs, 4)} ms</p></div>
          <div className="kw-tile"><p className="kw-label">Look Angles</p><p className="kw-val text-[13px]">Az {fmt(cur.lookAngles.azimuth, 1)}°</p><p className="text-[9px] text-slate-500">El {fmt(cur.lookAngles.elevation, 1)}° · alt {fmt(cur.satGeodetic.height, 0)} km</p></div>
        </div>
      ) : <p className="mt-3 text-xs text-slate-500">Awaiting orbital track…</p>}
    </section>
  );
}
