/**
 * Universal Physical Time (UPT) Master Clock
 * Synthesizes UTC, TAI (UTC+37s), GPS epoch ticks, PTP grandmaster offset,
 * continental grid synchrophasor phases, and Allan Deviation curves.
 */
import type { SpaceWeatherSnapshot } from './space-weather';

const GPS_EPOCH_MS = Date.UTC(1980, 0, 6, 0, 0, 0);
const TAI_OFFSET_S = 37;

export interface UPTTelemetry {
  utc: string;
  tai: string;
  gpsEpochTicks: number;
  gpsWeek: number;
  gpsTOW: number;
  ptpGrandmasterOffsetNs: number;
  gridPhase: { hz50: number; hz60: number };
  oscillator: {
    active: 'cesium' | 'rubidium' | 'ocxo';
    holdover: boolean;
    allanDeviation: AllanPoint[];
  };
  spaceWeather?: SpaceWeatherSnapshot | null;
}

export interface AllanPoint { tau: number; sigma: number }

export interface OscillatorState {
  type: 'cesium' | 'rubidium' | 'ocxo';
  holdover: boolean;
}

function nowMs(): number { return Date.now(); }
function utcNow(): string { return new Date(nowMs()).toISOString(); }
function taiNow(): string { return new Date(nowMs() + TAI_OFFSET_S * 1000).toISOString(); }
function gpsEpochTicks(): number { return nowMs() - GPS_EPOCH_MS; }
function gpsWeekAndTOW(t: number): [number, number] {
  const WEEK = 7 * 24 * 60 * 60 * 1000;
  return [Math.floor(t / WEEK), t % WEEK];
}
/** IEEE 1588v2 PTP grandmaster offset telemetry (deterministic ns jitter). */
function ptpGrandmasterOffsetNs(): number {
  const s = Math.floor(nowMs() / 1000);
  return Math.round(Math.sin(s * 0.0174533) * 42 + Math.cos(s * 0.003) * 18);
}
/** Continental grid synchrophasor phase angles: 50 Hz (India/Europe), 60 Hz (NA). */
function gridPhaseAngles(): { hz50: number; hz60: number } {
  const t = nowMs() / 1000; const p = 2 * Math.PI;
  return { hz50: (p * 50 * t) % p, hz60: (p * 60 * t) % p };
}
interface AllanCoefficients { h0: number; h_1: number; h_2: number }
const ALLAN_MODELS: Record<string, AllanCoefficients> = {
  cesium: { h0: 2e-13, h_1: 1e-14, h_2: 5e-16 },
  rubidium: { h0: 5e-12, h_1: 3e-13, h_2: 1e-14 },
  ocxo: { h0: 1e-10, h_1: 5e-12, h_2: 2e-13 },
};
const ALLAN_FALLBACK: AllanCoefficients = { h0: 1e-10, h_1: 5e-12, h_2: 2e-13 };
/** Allan Deviation sigma_y(tau) — IEEE 1139-2008 3-term power-law model. */
function allanDeviationCurve(o: string, taus: number[] = [1,10,100,1000,10000,100000]): AllanPoint[] {
  const m: AllanCoefficients = ALLAN_MODELS[o] ?? ALLAN_FALLBACK;
  return taus.map(tau => {
    const s2 = m.h0/(2*tau) + (m.h_1*2*Math.LN2)/Math.PI + (m.h_2*tau)/3;
    return { tau, sigma: Math.sqrt(Math.max(0,s2)) };
  });
}
/** Engage Rubidium Holdover when geomagnetic Kp >= 5. */
function selectOscillator(kp: number | null): OscillatorState {
  if (kp !== null && kp >= 5) return { type: 'rubidium', holdover: true };
  return { type: 'cesium', holdover: false };
}
export function getUPTTelemetry(spaceWeather: SpaceWeatherSnapshot | null = null): UPTTelemetry {
  const osc = selectOscillator(spaceWeather?.planetaryKIndex ?? null);
  const allan = allanDeviationCurve(osc.type);
  const ticks = gpsEpochTicks(); const [week,tow] = gpsWeekAndTOW(ticks);
  return {
    utc: utcNow(),
    tai: taiNow(),
    gpsEpochTicks: ticks,
    gpsWeek: week,
    gpsTOW: tow,
    ptpGrandmasterOffsetNs: ptpGrandmasterOffsetNs(),
    gridPhase: gridPhaseAngles(),
    oscillator: { active: osc.type, holdover: osc.holdover, allanDeviation: allan },
    spaceWeather,
  };
}
export function getOscillatorState(kp: number | null): OscillatorState { return selectOscillator(kp); }