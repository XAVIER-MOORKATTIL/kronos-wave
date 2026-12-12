/**
 * Live NOAA Space Weather (SWPC) service — zero paid API keys.
 * Polls public JSON with 3 s timeout, MongoDB cache, deterministic fallback.
 */
import { getMongoClient } from '@/lib/mongodb';

export const SWPC_XRAY_URL = 'https://services.swpc.noaa.gov/json/goes/primary/xrays-6-hour.json';
export const SWPC_KP_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json';
export const SWPC_PLASMA_URL = 'https://services.swpc.noaa.gov/products/solar-wind/plasma-2-hour.json';
const TIMEOUT_MS = 3000;

export interface SpaceWeatherSnapshot {
  timestamp: string; xrayFlux: number; flareClass: string; hfAbsorptionDb: number;
  planetaryKIndex: number; solarWindSpeedKms: number; densityCm3: number;
  scintillationNs: number; source: 'live' | 'cache' | 'fallback';
}

const FALLBACK: SpaceWeatherSnapshot = {
  timestamp: new Date(0).toISOString(), xrayFlux: 1e-6, flareClass: 'C1.0', hfAbsorptionDb: 1.2,
  planetaryKIndex: 2, solarWindSpeedKms: 420, densityCm3: 8, scintillationNs: 0.8, source: 'fallback',
};

interface XraySample { flux?: number }
interface PlasmaSample { speed?: number; density?: number }
type KpRow = string[] | { estimated_kp?: number | string; kp_index?: number | string };

async function fetchJsonTimeout<T = unknown>(url: string, ms = TIMEOUT_MS): Promise<T> {
  const ctl = new AbortController(); const id = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal, cache: 'no-store', headers: { Accept: 'application/json' } });
    if (res.status === 429) throw new Error('rate-limited');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally { clearTimeout(id); }
}

function latestXray(arr: unknown): number {
  if (!Array.isArray(arr)) return FALLBACK.xrayFlux;
  const samples = (arr as XraySample[]).filter(s => typeof s?.flux === 'number');
  return samples.length ? (samples[samples.length - 1].flux as number) : FALLBACK.xrayFlux;
}

function latestKp(arr: unknown): number {
  if (!Array.isArray(arr) || !arr.length) return FALLBACK.planetaryKIndex;
  const rows = arr.slice(1);
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i] as KpRow;
    if (Array.isArray(r)) {
      for (let j = r.length - 1; j >= 0; j--) {
        const v = Number(r[j]);
        if (Number.isFinite(v) && v >= 0 && v <= 9) return v;
      }
    } else if (r && typeof r === 'object') {
      const v = Number(r.estimated_kp ?? r.kp_index);
      if (Number.isFinite(v)) return v;
    }
  }
  return FALLBACK.planetaryKIndex;
}

function latestPlasma(arr: unknown): { speed: number; density: number } {
  if (!Array.isArray(arr)) return { speed: FALLBACK.solarWindSpeedKms, density: FALLBACK.densityCm3 };
  const samples = (arr as PlasmaSample[]).filter(s => typeof s?.speed === 'number' || typeof s?.density === 'number');
  if (!samples.length) return { speed: FALLBACK.solarWindSpeedKms, density: FALLBACK.densityCm3 };
  const last = samples[samples.length - 1];
  return { speed: typeof last.speed === 'number' ? last.speed : FALLBACK.solarWindSpeedKms, density: typeof last.density === 'number' ? last.density : FALLBACK.densityCm3 };
}

async function cacheInsert(doc: SpaceWeatherSnapshot): Promise<void> {
  try {
    const client = await getMongoClient();
    await client.db(process.env.MONGODB_DB || 'kronos_wave').collection('space_weather_bulletins').insertOne({ ...doc, fetchedAt: new Date() });
  } catch {}
}

interface CachedSpaceWeatherDoc extends SpaceWeatherSnapshot { _id?: unknown; fetchedAt?: unknown }
async function cacheLatest(): Promise<SpaceWeatherSnapshot | null> {
  try {
    const client = await getMongoClient();
    const doc = await client.db(process.env.MONGODB_DB || 'kronos_wave').collection('space_weather_bulletins').findOne({}, { sort: { fetchedAt: -1 } });
    if (!doc) return null;
    const raw = doc as unknown as CachedSpaceWeatherDoc;
    if (typeof raw.xrayFlux !== 'number' || typeof raw.planetaryKIndex !== 'number') return null;
    return {
      timestamp: typeof raw.timestamp === 'string' ? raw.timestamp : new Date(0).toISOString(),
      xrayFlux: raw.xrayFlux,
      flareClass: typeof raw.flareClass === 'string' ? raw.flareClass : classifyFlareClass(raw.xrayFlux),
      hfAbsorptionDb: typeof raw.hfAbsorptionDb === 'number' ? raw.hfAbsorptionDb : FALLBACK.hfAbsorptionDb,
      planetaryKIndex: raw.planetaryKIndex,
      solarWindSpeedKms: typeof raw.solarWindSpeedKms === 'number' ? raw.solarWindSpeedKms : FALLBACK.solarWindSpeedKms,
      densityCm3: typeof raw.densityCm3 === 'number' ? raw.densityCm3 : FALLBACK.densityCm3,
      scintillationNs: typeof raw.scintillationNs === 'number' ? raw.scintillationNs : FALLBACK.scintillationNs,
      source: 'cache',
    };
  } catch { return null; }
}

export async function getSpaceWeather(): Promise<SpaceWeatherSnapshot> {
  try {
    const [x, kpRaw, plasmaRaw] = await Promise.all([fetchJsonTimeout<unknown>(SWPC_XRAY_URL), fetchJsonTimeout<unknown>(SWPC_KP_URL), fetchJsonTimeout<unknown>(SWPC_PLASMA_URL)]);
    const flux = latestXray(x); const kp = latestKp(kpRaw); const plasma = latestPlasma(plasmaRaw);
    const snap: SpaceWeatherSnapshot = {
      timestamp: new Date().toISOString(), xrayFlux: flux, flareClass: classifyFlareClass(flux),
      hfAbsorptionDb: computeHfAbsorptionDb(flux, kp), planetaryKIndex: kp,
      solarWindSpeedKms: plasma.speed, densityCm3: plasma.density,
      scintillationNs: computeScintillationNs(plasma.speed, plasma.density, kp), source: 'live',
    };
    await cacheInsert(snap); return snap;
  } catch { const c = await cacheLatest(); return c ?? { ...FALLBACK, timestamp: new Date().toISOString() }; }
}

export function classifyFlareClass(flux: number): string {
  if (!flux || flux <= 0) return 'A0.0';
  if (flux >= 1e-4) return `X${((flux / 1e-4) * 10).toFixed(1)}`;
  if (flux >= 1e-5) return `M${((flux / 1e-5) * 10).toFixed(1)}`;
  if (flux >= 1e-6) return `C${((flux / 1e-6) * 10).toFixed(1)}`;
  if (flux >= 1e-7) return `B${((flux / 1e-7) * 10).toFixed(1)}`;
  return `A${((flux / 1e-8) * 10).toFixed(1)}`;
}

export function computeHfAbsorptionDb(flux: number, kp: number): number {
  const base = Math.max(0, Math.log10(Math.max(flux, 1e-9)) + 8) * 1.5;
  return Math.round((base + Math.max(0, kp - 3) * 0.8) * 100) / 100;
}

export function computeScintillationNs(speedKms: number, densityCm3: number, kp: number): number {
  const v = Math.max(200, speedKms || 400); const n = Math.max(0.1, densityCm3 || 5);
  return Math.round(((v / 600) * (n / 10) * (0.4 + kp * 0.35)) * 1000) / 1000;
}