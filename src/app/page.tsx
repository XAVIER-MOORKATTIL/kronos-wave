"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import UptSpaceWeatherHeader from "@/components/kronos/UptSpaceWeatherHeader";
import OrbitalTeleportCanvas from "@/components/kronos/OrbitalTeleportCanvas";
import RfSpectrumDspCanvas from "@/components/kronos/RfSpectrumDspCanvas";
import StormChaosAndHlcPanel from "@/components/kronos/StormChaosAndHlcPanel";
import VerificationGauntletPanel from "@/components/kronos/VerificationGauntletPanel";
import type { UptApiResponse, OrbitalApiResponse, DspApiResponse, LinkBudgetResult, Modulation, StationSatelliteResult, UPTTelemetry, SpaceWeatherSnapshot } from "@/components/kronos/types";

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as T;
}

export default function Home() {
  const [telemetry, setTelemetry] = useState<UPTTelemetry | null>(null);
  const [spaceWeather, setSpaceWeather] = useState<SpaceWeatherSnapshot | null>(null);
  const [track, setTrack] = useState<StationSatelliteResult[]>([]);
  const [dsp, setDsp] = useState<LinkBudgetResult | null>(null);
  const [station, setStation] = useState("Mumbai");
  const [modulation, setModulation] = useState<Modulation>("256-QAM");
  const [carrier, setCarrier] = useState(12000);
  const [err, setErr] = useState<string | null>(null);
  const stateRef = useRef({ station, modulation, carrier });
  useEffect(() => { stateRef.current = { station, modulation, carrier }; }, [station, modulation, carrier]);

  const pollAll = useCallback(async () => {
    try {
      const [upt, orb, d] = await Promise.all([
        getJson<UptApiResponse>("/api/telemetry/upt"),
        getJson<OrbitalApiResponse>("/api/orbital/track"),
        getJson<DspApiResponse>(`/api/dsp/analyze?carrierFreqMHz=${stateRef.current.carrier}&modulation=${encodeURIComponent(stateRef.current.modulation)}`),
      ]);
      setTelemetry(upt.telemetry); setSpaceWeather(upt.spaceWeather ?? upt.telemetry.spaceWeather ?? null);
      setTrack(orb.track); setDsp(d); setErr(null);
    } catch (e) { setErr(e instanceof Error ? e.message : "telemetry poll failed"); }
  }, []);

  useEffect(() => {
    pollAll();
    const id = setInterval(pollAll, 3000);
    return () => clearInterval(id);
  }, [pollAll]);

  useEffect(() => {
    const id = setInterval(() => {
      getJson<DspApiResponse>(`/api/dsp/analyze?carrierFreqMHz=${stateRef.current.carrier}&modulation=${encodeURIComponent(stateRef.current.modulation)}`)
        .then((d) => setDsp(d)).catch(() => { /* keep last frame */ });
    }, 4000);
    return () => clearInterval(id);
  }, []);

  const satId = track.find((r) => r.station.name === station)?.noradId ?? track[0]?.noradId ?? null;
  return (
    <div className="kw-shell">
      <div className="mx-auto max-w-[1500px] space-y-4 p-3 sm:p-4">
        <UptSpaceWeatherHeader telemetry={telemetry} spaceWeather={spaceWeather} />
        <VerificationGauntletPanel />
        {err && <p className="rounded border border-red-900 bg-red-950/50 px-3 py-2 text-xs text-red-300">⚠ Telemetry poll: {err} — retrying every 3 s…</p>}
        <div className="kw-panel flex flex-wrap items-center gap-2 px-4 py-2">
          <span className="text-[10px] tracking-widest text-slate-400">CARRIER</span>
          {[2200, 12000, 28500].map((f) => (
            <button key={f} onClick={() => setCarrier(f)} className={`kw-btn ${carrier === f ? "kw-btn-active" : ""}`}>{f >= 1000 ? `${f / 1000} GHz` : `${f} MHz`}</button>
          ))}
          <span className="ml-auto font-mono text-[10px] text-slate-500">{telemetry ? `poll 3s · src ${spaceWeather?.source ?? "—"}` : "connecting…"}</span>
        </div>
        <OrbitalTeleportCanvas track={track} selected={station} onSelect={setStation} />
        <RfSpectrumDspCanvas data={dsp} modulation={modulation} onModulation={setModulation} />
        <StormChaosAndHlcPanel telemetry={telemetry} modulation={modulation} station={station} satelliteId={satId != null ? String(satId) : null} />
        <footer className="pb-2 text-center font-mono text-[10px] text-slate-600">
          KRONOS-WAVE · UPT disciplined by UTC/TAI/GPS · IEEE 1588v2 PTP · SGP4 LEO · Shannon-Hartley DSP · HLC spectrum ledger
        </footer>
      </div>
    </div>
  );
}

