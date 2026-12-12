"use client";
import { useEffect, useRef } from "react";
import type { UPTTelemetry, SpaceWeatherSnapshot } from "./types";
import { fmt } from "./types";

export default function UptSpaceWeatherHeader({ telemetry, spaceWeather }: { telemetry: UPTTelemetry | null; spaceWeather: SpaceWeatherSnapshot | null }) {
  const tickRef = useRef<HTMLSpanElement>(null);
  const gridRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const now = Date.now();
      if (tickRef.current) tickRef.current.textContent = `GPS ticks: ${now} ms`;
      const c = gridRef.current;
      if (c) {
        const ctx = c.getContext("2d");
        if (ctx) {
          const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
          if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);
          const t = now / 1000;
          const draw = (cx: number, cy: number, r: number, phase: number, color: string, label: string) => {
            ctx.strokeStyle = color; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
            const x = cx + Math.cos(phase) * r, y = cy + Math.sin(phase) * r;
            ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.stroke();
            ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#94a3b8"; ctx.font = "10px monospace"; ctx.fillText(label, cx - 22, cy + r + 13);
          };
          const p50 = telemetry?.gridPhase.hz50 ?? (2 * Math.PI * 50 * t) % (2 * Math.PI);
          const p60 = telemetry?.gridPhase.hz60 ?? (2 * Math.PI * 60 * t) % (2 * Math.PI);
          draw(w * 0.27, h * 0.42, Math.min(w, h) * 0.3, p50, "#22d3ee", "50Hz IN/EU");
          draw(w * 0.73, h * 0.42, Math.min(w, h) * 0.3, p60, "#f472b6", "60Hz N.AMERICA");
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [telemetry]);

  const sw = spaceWeather ?? telemetry?.spaceWeather ?? null;
  const osc = telemetry?.oscillator;
  const flare = sw?.flareClass ?? "—";
  const flareColor = flare.startsWith("X") ? "text-red-400" : flare.startsWith("M") ? "text-orange-400" : flare.startsWith("C") ? "text-yellow-300" : "text-cyan-300";
  const kp = sw?.planetaryKIndex;
  return (
    <header className="kw-panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[10px] tracking-[0.3em] text-cyan-400">PROJECT KRONOS-WAVE // MISSION CONTROL</p>
          <h1 className="text-lg font-bold text-slate-100">Universal Physical Time (UPT) <span className="text-cyan-400">Master Clock</span></h1>
          <span ref={tickRef} className="font-mono text-[10px] text-slate-500">GPS ticks: —</span>
        </div>
        <div className="text-right font-mono">
          <p className="text-[10px] text-slate-500">UTC</p>
          <p className="text-xl text-white">{telemetry?.utc?.slice(11, 23) ?? "—"} <span className="text-xs text-slate-500">Z</span></p>
          <p className="text-[11px] text-slate-400">TAI (UTC+37s): <span className="text-cyan-300">{telemetry?.tai?.slice(11, 23) ?? "—"}</span></p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="kw-tile"><p className="kw-label">GPS Epoch Ticks</p><p className="kw-val">{telemetry ? telemetry.gpsEpochTicks.toLocaleString() : "—"}</p><p className="text-[10px] text-slate-500">Week {telemetry?.gpsWeek ?? "—"} · TOW {telemetry ? Math.round(telemetry.gpsTOW).toLocaleString() : "—"} ms</p></div>
        <div className="kw-tile"><p className="kw-label">PTP Grandmaster Offset · IEEE 1588v2</p><p className="kw-val text-cyan-300">{telemetry ? `${telemetry.ptpGrandmasterOffsetNs} ns` : "—"}</p><p className="text-[10px] text-slate-500">= {telemetry ? (telemetry.ptpGrandmasterOffsetNs * 1000).toLocaleString() : "—"} ps</p></div>
        <div className="kw-tile"><p className="kw-label">Oscillator State</p><p className={`kw-val ${osc?.holdover ? "text-amber-300" : "text-emerald-300"}`}>{osc ? (osc.holdover ? "Rubidium Holdover" : "Cesium Primary") : "—"}</p><p className="text-[10px] text-slate-500">active: {osc?.active ?? "—"}</p></div>
        <div className="kw-tile"><p className="kw-label">Grid Synchrophasor φ</p><p className="kw-val pt-1 text-[13px]"><span className="text-cyan-300">50Hz {fmt(telemetry?.gridPhase.hz50, 3)} rad</span> · <span className="text-pink-300">60Hz {fmt(telemetry?.gridPhase.hz60, 3)} rad</span></p></div>
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_220px]">
        <div className="kw-tile">
          <p className="kw-label mb-2">NOAA Space Weather Strip · GOES / SWPC{sw ? ` · ${sw.source}` : ""}</p>
          <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-3 lg:grid-cols-6">
            <div><p className="kw-label">Flare Class</p><p className={`text-lg font-bold ${flareColor}`}>{flare}</p><p className="text-[9px] text-slate-500">X-ray {sw ? sw.xrayFlux.toExponential(2) : "—"} W/m²</p></div>
            <div><p className="kw-label">Kp Index</p><p className={`text-lg font-bold ${(kp ?? 0) >= 5 ? "text-red-400" : (kp ?? 0) >= 4 ? "text-amber-300" : "text-emerald-300"}`}>{kp ?? "—"}</p><p className="text-[9px] text-slate-500">planetary K</p></div>
            <div><p className="kw-label">Solar Wind</p><p className="text-lg font-bold text-slate-100">{fmt(sw?.solarWindSpeedKms, 0)}</p><p className="text-[9px] text-slate-500">km/s · n={fmt(sw?.densityCm3, 1)}/cm³</p></div>
            <div><p className="kw-label">D-Layer HF Abs.</p><p className="text-lg font-bold text-slate-100">{fmt(sw?.hfAbsorptionDb)}<span className="text-xs"> dB</span></p><p className="text-[9px] text-slate-500">HF absorption</p></div>
            <div><p className="kw-label">Scintillation</p><p className="text-lg font-bold text-slate-100">{fmt(sw?.scintillationNs, 3)}<span className="text-xs"> ns</span></p><p className="text-[9px] text-slate-500">ionospheric</p></div>
            <div><p className="kw-label">X-Ray Flux</p><p className="text-lg font-bold text-slate-100">{sw ? sw.xrayFlux.toExponential(1) : "—"}</p><p className="text-[9px] text-slate-500">W/m² GOES</p></div>
          </div>
        </div>
        <div className="kw-tile"><p className="kw-label">Synchrophasor Phase · live 60 FPS</p><canvas ref={gridRef} className="h-[92px] w-full" /></div>
      </div>
    </header>
  );
}
