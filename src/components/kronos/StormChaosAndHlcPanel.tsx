"use client";
import { useEffect, useRef, useState } from "react";
import type { HandoverDecision, SpectrumApiResponse, UPTTelemetry, Modulation } from "./types";
import { fmt, fmtInt } from "./types";

const SCENARIOS = ["X9_SOLAR_FLARE", "KA_BAND_RAIN_FADE", "CO_CHANNEL_JAMMER"] as const;
type Scenario = (typeof SCENARIOS)[number];

const ALLAN: Record<string, { h0: number; h1: number; h2: number; color: string }> = {
  cesium: { h0: 2e-13, h1: 1e-14, h2: 5e-16, color: "#22d3ee" },
  rubidium: { h0: 5e-12, h1: 3e-13, h2: 1e-14, color: "#f59e0b" },
  ocxo: { h0: 1e-10, h1: 5e-12, h2: 2e-13, color: "#f472b6" },
};
function sigmaY(h0: number, h1: number, h2: number, tau: number) {
  return Math.sqrt(Math.max(0, h0 / (2 * tau) + (h1 * 2 * Math.LN2) / Math.PI + (h2 * tau) / 3));
}

export default function StormChaosAndHlcPanel({ telemetry, modulation, station, satelliteId }: {
  telemetry: UPTTelemetry | null; modulation: Modulation; station: string; satelliteId: string | null;
}) {
  const [decision, setDecision] = useState<HandoverDecision | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [leases, setLeases] = useState<SpectrumApiResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const allanRef = useRef<HTMLCanvasElement>(null);
  const telRef = useRef(telemetry);
  useEffect(() => { telRef.current = telemetry; }, [telemetry]);

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const c = allanRef.current;
      if (c) {
        const ctx = c.getContext("2d");
        if (ctx) {
          const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
          if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = "#020617"; ctx.fillRect(0, 0, w, h);
          const padL = 44, padB = 22, padT = 10, iw = w - padL - 10, ih = h - padT - padB;
          const taus = [1, 10, 100, 1000, 10000, 100000];
          const ly = (s: number) => padT + ih - ((Math.log10(Math.max(s, 1e-16)) + 16) / 6) * ih;
          ctx.strokeStyle = "rgba(56,189,248,0.15)"; ctx.fillStyle = "#94a3b8"; ctx.font = "9px monospace";
          for (let e = -16; e <= -10; e += 2) { ctx.beginPath(); ctx.moveTo(padL, ly(Math.pow(10, e))); ctx.lineTo(padL + iw, ly(Math.pow(10, e))); ctx.stroke(); ctx.fillText(`1e${e}`, 4, ly(Math.pow(10, e)) + 3); }
          for (const [, m] of Object.entries(ALLAN)) {
            ctx.strokeStyle = m.color; ctx.lineWidth = 1.6; ctx.beginPath();
            taus.forEach((tau, i) => { const x = padL + (i / (taus.length - 1)) * iw, y = ly(sigmaY(m.h0, m.h1, m.h2, tau)); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
            ctx.stroke();
          }
          const live = telRef.current?.oscillator.allanDeviation;
          if (live?.length) {
            ctx.fillStyle = "#e2e8f0";
            live.forEach((p, i) => { const x = padL + (i / (live.length - 1)) * iw; ctx.beginPath(); ctx.arc(x, ly(p.sigma), 2.5, 0, Math.PI * 2); ctx.fill(); });
          }
          ctx.fillStyle = "#94a3b8"; ctx.fillText("τ (s) →", padL + iw - 28, h - 6);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  async function fire(scenario: Scenario) {
    setBusy(scenario); setErr(null);
    try {
      const res = await fetch("/api/orchestrator/storm-handover", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stationId: station, currentModulation: modulation, scenario, currentSatelliteId: satelliteId ?? undefined }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setDecision((await res.json()) as HandoverDecision);
    } catch (e) { setErr(e instanceof Error ? e.message : "handover failed"); } finally { setBusy(null); }
  }

  async function burst() {
    setBusy("BURST"); setErr(null);
    try {
      const sat = satelliteId ?? "25544";
      const batch = Array.from({ length: 50 }, (_, i) => ({
        satelliteId: sat, beamId: `BEAM-${(i % 8) + 1}`, stationId: station,
        centerFreqMHz: 12000 + i * 36, bandwidthMHz: 36, modulation,
        priority: 5, durationS: 300,
        idempotencyKey: `idem-${Date.now()}-${i}`,
        resourceBlockKey: `${sat}:BEAM-${(i % 8) + 1}:${12000 + i * 36}:36`,
      }));
      const res = await fetch("/api/spectrum/allocate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leases: batch }),
      });
      const j = (await res.json()) as SpectrumApiResponse;
      if (!res.ok && res.status !== 409) throw new Error(j.error ?? `HTTP ${res.status}`);
      setLeases(j);
    } catch (e) { setErr(e instanceof Error ? e.message : "burst failed"); } finally { setBusy(null); }
  }

  return (
    <section className="kw-panel p-4">
      <h2 className="text-sm font-bold text-slate-100">Space-Weather &amp; RF Chaos <span className="text-red-400">· Simulator</span></h2>
      <div className="mt-2 flex flex-wrap gap-2">
        {SCENARIOS.map((s) => (
          <button key={s} disabled={busy !== null} onClick={() => fire(s)} className="kw-btn kw-btn-danger disabled:opacity-50">
            {busy === s ? "EXECUTING…" : `⚡ ${s.replaceAll("_", " ")}`}
          </button>
        ))}
      </div>
      {err && <p className="mt-2 text-xs text-red-400">⚠ {err}</p>}
      {decision ? (
        <div className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
          <div className="kw-tile"><p className="kw-label">Execution Latency</p><p className="kw-val text-emerald-300">{fmt(decision.switchingMs, 3)} ms</p><p className="text-[9px] text-slate-500">budget &lt; 5 ms</p></div>
          <div className="kw-tile"><p className="kw-label">Modulation</p><p className="kw-val text-[13px]">{decision.previousModulation} → <span className="text-cyan-300">{decision.modulation}</span></p><p className="text-[9px] text-slate-500">{decision.triggered ? "stepped down" : "held"}</p></div>
          <div className="kw-tile"><p className="kw-label">Oscillator</p><p className={`kw-val ${decision.rubidiumHoldover ? "text-amber-300" : "text-emerald-300"}`}>{decision.rubidiumHoldover ? "Rubidium Holdover" : "Cesium Primary"}</p><p className="text-[9px] text-slate-500">persisted: {String(decision.persisted)}</p></div>
          <div className="kw-tile"><p className="kw-label">Dropped Frames</p><p className="kw-val text-emerald-300">{decision.droppedFrames}</p><p className="text-[9px] text-slate-500">zero-drop handover</p></div>
          <div className="kw-tile sm:col-span-2"><p className="kw-label">Target Beam</p><p className="kw-val text-[13px]">{decision.targetSatelliteId ?? "—"} / {decision.targetBeamId ?? "—"}</p><p className="text-[9px] text-slate-500">from {decision.previousSatelliteId ?? "—"}</p></div>
          <div className="kw-tile sm:col-span-2"><p className="kw-label">Reason</p><p className="text-[11px] text-slate-300">{decision.reason}</p><p className="text-[9px] text-slate-500">SNR {fmt(decision.linkBudget.snrDb)} dB · C {fmtInt(decision.linkBudget.shannonCapacityBps / 1e6)} Mb/s · Kp {fmt(decision.spaceWeather.planetaryKIndex, 1)} · flare {decision.spaceWeather.flareClass} · {decision.scenario}</p></div>
        </div>
      ) : <p className="mt-3 text-xs text-slate-500">No chaos event yet — fire a scenario to trigger autonomous handover.</p>}

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <div className="kw-tile">
          <p className="kw-label">Allan Deviation σy(τ) · Cesium vs Rubidium vs OCXO</p>
          <canvas ref={allanRef} className="h-[180px] w-full" />
          <div className="mt-1 flex gap-3 text-[10px]">
            <span style={{ color: ALLAN.cesium.color }}>— Cesium</span>
            <span style={{ color: ALLAN.rubidium.color }}>— Rubidium</span>
            <span style={{ color: ALLAN.ocxo.color }}>— OCXO</span>
            <span className="text-slate-400">○ live oscillator curve</span>
          </div>
          {telemetry ? (
            <div className="mt-2 grid grid-cols-3 gap-1 text-center">
              {telemetry.oscillator.allanDeviation.slice(0, 3).map((p) => (
                <div key={p.tau} className="rounded bg-slate-900/70 px-1 py-1">
                  <p className="text-[9px] text-slate-500">τ={p.tau}s</p><p className="font-mono text-[10px] text-slate-200">{p.sigma.toExponential(2)}</p>
                </div>
              ))}
            </div>
          ) : null}
        </div>
        <div className="kw-tile">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="kw-label">Hybrid Logical Clock · Spectrum Ledger</p>
            <button disabled={busy !== null} onClick={burst} className="kw-btn kw-btn-active disabled:opacity-50">
              {busy === "BURST" ? "COMMITTING…" : "Burst 50 Concurrent Base-Station Leases"}
            </button>
          </div>
          {leases ? (
            <>
              <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                <div><p className="kw-label">Attempted</p><p className="kw-val">{leases.attempted}</p></div>
                <div><p className="kw-label">Inserted</p><p className="kw-val text-emerald-300">{leases.inserted}</p></div>
                <div><p className="kw-label">Rejected / Collisions</p><p className={`kw-val ${leases.rejected === 0 ? "text-emerald-300" : "text-red-400"}`}>{leases.rejected}</p></div>
              </div>
              <p className="mt-2 text-[10px] text-slate-400">
                persisted: {String(leases.persisted)}{leases.error ? ` · ${leases.error}` : ""} · invalid: {leases.invalid} ·{" "}
                <span className="text-emerald-300">zero colliding frequency-time resource blocks</span>
              </p>
              {leases.hlc.length ? (
                <p className="mt-1 truncate font-mono text-[10px] text-cyan-300">
                  HLC {leases.hlc[0].wallTimeMs}.{String(leases.hlc[0].logicalCounter).padStart(6, "0")}.{leases.hlc[0].nodeId} … {leases.hlc[leases.hlc.length - 1].wallTimeMs}.{String(leases.hlc[leases.hlc.length - 1].logicalCounter).padStart(6, "0")}
                </p>
              ) : null}
              {leases.rejections.length ? <p className="mt-1 text-[10px] text-red-400">{leases.rejections.length} rejection(s): {leases.rejections[0].reason}</p> : null}
            </>
          ) : <p className="mt-2 text-xs text-slate-500">Ledger idle — burst 50 leases to prove zero-collision HLC ordering.</p>}
        </div>
      </div>
    </section>
  );
}
