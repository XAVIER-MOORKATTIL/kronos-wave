/**
 * Orbital SGP4 engine — live LEO TLE fetch (CelesTrak), MongoDB cache,
 * propagation via satellite.js, relativistic Doppler, FSPL, Einstein Sagnac,
 * and per-station measurements across 6 teleport stations.
 */
import * as sat from 'satellite.js';
import { computeScintillationNs } from './space-weather';

const C = 299_792_458;
const OMEGA_E = 7.2921159e-5; // rad/s
const STATIONS: StationGeom[] = [
  { name: 'Mumbai', lat: 19.076, lon: 72.8777, altKm: 0 },
  { name: 'Svalbard', lat: 78.2236, lon: 15.6461, altKm: 0 },
  { name: 'Kourou', lat: 5.1675, lon: -52.6508, altKm: 0 },
  { name: 'Tokyo', lat: 35.6895, lon: 139.6917, altKm: 0 },
  { name: 'Mojave', lat: 35.0117, lon: -117.9412, altKm: 0 },
  { name: 'Ascension Island', lat: -7.9333, lon: -14.4167, altKm: 0 },
];

/** Embedded LEO fallback TLEs (ISS-class) — used when CelesTrak is unreachable. */
export const FALLBACK_TLES: TleRecord[] = [
  {
    noradId: 25544,
    name: 'ISS (ZARYA)',
    line1: '1 25544U 98067A   24001.50000000  .00016717  00000+0  29555-3 0  9993',
    line2: '2 25544  51.6400 208.9163 0006703  69.9862  25.2906 15.72147119    10',
  },
  {
    noradId: 43013,
    name: 'STARLINK-1007',
    line1: '1 43013U 18038A   24001.50000000  .00003371  00000+0  32604-3 0  9997',
    line2: '2 43013  53.0500  74.9200 0002000  80.0000  40.0000 15.06380000    12',
  },
];

export interface TleRecord { noradId: number; name: string; line1: string; line2: string; }
export interface StationGeom { name: string; lat: number; lon: number; altKm: number; }
export interface LookAngleDeg { azimuth: number; elevation: number; rangeSat: number }
export interface StationSatelliteResult {
  station: StationGeom;
  satelliteName: string;
  noradId?: number;
  rangeKm: number;
  rangeRateKmS: number;
  dopplerShiftHz: number;
  fsplDb: number;
  sagnacDelayMs: number;
  scintillationNs: number;
  lookAngles: LookAngleDeg;
  satGeodetic: { lat: number; lon: number; height: number };
}

async function fetchTextTimeout(url: string, ms = 4000): Promise<string> {
  const ctl = new AbortController(); const id = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal, cache: 'no-store', headers: { Accept: 'text/plain' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally { clearTimeout(id); }
}

/** Parse CelesTrak 3-line TLE text (name / line1 / line2). Also tolerates 2-line form. */
export function parseTleText(text: string): TleRecord[] {
  const lines = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const records: TleRecord[] = [];
  let pendingName = '';
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.startsWith('1 ')) {
      const l1 = line;
      const l2 = lines[i + 1];
      if (!l2 || !l2.startsWith('2 ')) continue;
      const idRaw = l1.slice(2, 7).trim();
      const id = Number.isFinite(Number(idRaw)) ? parseInt(idRaw, 10) : sat.alpha5ToNumber(idRaw.padStart(5, ' '));
      if (!Number.isFinite(id)) continue;
      records.push({ noradId: id, name: pendingName || `NORAD ${id}`, line1: l1, line2: l2 });
      pendingName = '';
      i += 1;
    } else if (line.startsWith('2 ')) {
      continue;
    } else {
      pendingName = line.replace(/^0\s+/, '');
    }
  }
  return records;
}

export async function fetchTLEs(): Promise<TleRecord[]> {
  try {
    const url = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=tle';
    const text = await fetchTextTimeout(url);
    const records = parseTleText(text);
    if (records.length === 0) return [...FALLBACK_TLES];
    return records;
  } catch {
    return [...FALLBACK_TLES];
  }
}

export function tleToSatrec(r: TleRecord): sat.SatRec | null {
  try { return sat.twoline2satrec(r.line1, r.line2); } catch { return null; }
}

/** Einstein Sagnac relativistic delay (ms) for a line of sight at range d (km). */
function sagnacDelayMs(rangeKm: number): number {
  return (OMEGA_E * rangeKm) / C * 1000;
}

/** Free Space Path Loss (dB) for d (km), f (MHz). FSPL = 20log10(d) + 20log10(f) + 32.44 */
export function fsplDb(fMHz: number, dKm: number): number {
  if (!Number.isFinite(fMHz) || !Number.isFinite(dKm) || fMHz <= 0 || dKm <= 0) return 0;
  return 20 * Math.log10(dKm) + 20 * Math.log10(fMHz) + 32.44;
}

/** Narrow v7 `PositionAndVelocity | null` safely — runtime-check vec3 shape. */
function isVec3(v: unknown): v is { x: number; y: number; z: number } {
  return (
    typeof v === 'object' &&
    v !== null &&
    Number.isFinite((v as { x?: unknown }).x) &&
    Number.isFinite((v as { y?: unknown }).y) &&
    Number.isFinite((v as { z?: unknown }).z)
  );
}
function isPositionAndVelocity(v: unknown): v is sat.PositionAndVelocity {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as { position?: unknown; velocity?: unknown };
  return isVec3(o.position) && isVec3(o.velocity);
}

function toDisplayLatLon(latRad: number, lonRad: number): { lat: number; lon: number } {
  return { lat: sat.degreesLat(latRad), lon: sat.degreesLong(lonRad) };
}

export async function getOrbitalTrack(): Promise<StationSatelliteResult[]> {
  const now = new Date();
  let tles: TleRecord[] = [];
  try { tles = await fetchTLEs(); } catch { tles = [...FALLBACK_TLES]; }
  if (tles.length === 0) tles = [...FALLBACK_TLES];

  const satrecs: { tle: TleRecord; satrec: sat.SatRec }[] = [];
  for (const tle of tles.slice(0, 24)) {
    const satrec = tleToSatrec(tle);
    if (satrec) satrecs.push({ tle, satrec });
  }
  if (satrecs.length === 0) return [];

  const gmst = sat.gstime(now);
  const f0 = 3e9; // 3 GHz reference carrier for Doppler/FSPL display
  const out: StationSatelliteResult[] = [];

  for (const st of STATIONS) {
    const observerGeo = {
      longitude: sat.degreesToRadians(st.lon),
      latitude: sat.degreesToRadians(st.lat),
      height: st.altKm,
    };
    const observerEcf = sat.geodeticToEcf(observerGeo);

    let best: StationSatelliteResult | null = null;
    let bestEl = -Infinity;

    for (const { tle, satrec } of satrecs) {
      const pos: sat.PositionAndVelocity | null = sat.propagate(satrec, now);
      if (!isPositionAndVelocity(pos)) continue;
      const satEcfPos = sat.eciToEcf(pos.position, gmst);
      const satGeo = sat.eciToGeodetic(pos.position, gmst);
      const satVelEcf = sat.eciToEcf(pos.velocity, gmst);
      const look = sat.ecfToLookAngles(observerGeo, satEcfPos);
      const azDeg = sat.radiansToDegrees(look.azimuth);
      const elDeg = sat.radiansToDegrees(look.elevation);
      if (!Number.isFinite(elDeg) || !Number.isFinite(look.rangeSat)) continue;
      if (elDeg > bestEl) {
        const dv = sat.dopplerFactor(observerEcf, satEcfPos, satVelEcf);
        const { lat, lon } = toDisplayLatLon(satGeo.latitude, satGeo.longitude);
        const rng = look.rangeSat;
        best = {
          station: st,
          satelliteName: tle.name,
          noradId: tle.noradId,
          rangeKm: rng,
          rangeRateKmS: dv * C / 1000,
          dopplerShiftHz: f0 * dv,
          fsplDb: fsplDb(3000, rng),
          sagnacDelayMs: sagnacDelayMs(rng),
          scintillationNs: computeScintillationNs(400, 5, 0),
          lookAngles: { azimuth: azDeg, elevation: elDeg, rangeSat: rng },
          satGeodetic: { lat, lon, height: satGeo.height },
        };
        bestEl = elDeg;
      }
    }
    if (best) out.push(best);
  }
  return out;
}