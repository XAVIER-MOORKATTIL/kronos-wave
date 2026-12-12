/**
 * Relativistic DSP link budget — FSPL, Ku/Ka rain fade (ITU-R P.618 simplified),
 * flare D-layer absorption, Shannon-Hartley capacity, BER, EVM,
 * synthetic IQ constellations, 64-bin FFT PSD across QPSK..256-QAM.
 */
export type Modulation = 'QPSK' | '16-QAM' | '64-QAM' | '256-QAM';
export type Band = 'Ku' | 'Ka' | 'S' | 'C';
export const MODULATIONS: Modulation[] = ['QPSK', '16-QAM', '64-QAM', '256-QAM'];
const MOD_BITS: Record<Modulation, number> = { QPSK: 2, '16-QAM': 4, '64-QAM': 6, '256-QAM': 8 };
const MOD_SQRT: Record<Modulation, number> = { QPSK: 2, '16-QAM': 4, '64-QAM': 8, '256-QAM': 16 };

export interface LinkBudgetInput {
  carrierFreqMHz?: number; rangeKm?: number; bandwidthHz?: number;
  txPowerDbm?: number; txGainDbi?: number; rxGainDbi?: number;
  noiseFigureDb?: number; rainRateMmHr?: number; elevationDeg?: number;
  xrayFlux?: number; kpIndex?: number; interferenceDbm?: number;
}
export interface ModulationAnalysis {
  modulation: Modulation; bitsPerSymbol: number; snrDb: number; snrLinear: number;
  ber: number; evmPercent: number; shannonCapacityBps: number;
  achievableThroughputBps: number; spectralEfficiencyBpsHz: number;
  constellation: { i: number; q: number }[]; psdDbmPerBin: number[];
}
export interface LinkBudgetResult {
  inputs: Required<LinkBudgetInput>; fsplDb: number; rainFadeDb: number;
  flareAbsorptionDb: number; interferenceDb: number; totalPathLossDb: number;
  receivedPowerDbm: number; noisePowerDbm: number; snrDb: number;
  shannonCapacityBps: number; recommendedModulation: Modulation;
  modulations: ModulationAnalysis[]; band: Band;
}
function clamp(n: number, lo: number, hi: number): number { return Math.min(hi, Math.max(lo, n)); }
function r6(n: number): number { return Number(n.toFixed(6)); }
function r3(n: number): number { return Number(n.toFixed(3)); }
function bandForFreq(fMHz: number): Band {
  if (fMHz >= 26000) return 'Ka'; if (fMHz >= 10000) return 'Ku';
  if (fMHz >= 4000) return 'C'; return 'S';
}
/** FSPL (dB): 20log10(d_km) + 20log10(f_MHz) + 32.44 */
export function computeFsplDb(fMHz: number, dKm: number): number {
  if (!(fMHz > 0) || !(dKm > 0)) return 0;
  return 20 * Math.log10(dKm) + 20 * Math.log10(fMHz) + 32.44;
}
/** Simplified ITU-R P.618 rain attenuation (dB), slant-path reduced. */
export function computeRainFadeDb(band: Band, rainRateMmHr: number, elevationDeg: number, fGHz: number): number {
  const R = clamp(rainRateMmHr, 0, 150); const el = clamp(elevationDeg, 5, 90);
  if (R <= 0) return 0;
  const fits: Record<Band, { k: number; alpha: number }> = {
    Ka: { k: 0.18, alpha: 1.1 }, Ku: { k: 0.02, alpha: 1.15 },
    C: { k: 0.0015, alpha: 1.2 }, S: { k: 0.0004, alpha: 1.2 },
  };
  const { k, alpha } = fits[band];
  const gamma = k * Math.pow(R, alpha);
  const slantKm = 4 / Math.max(0.12, Math.sin((el * Math.PI) / 180));
  const freqBoost = band === 'Ka' ? 1 + Math.max(0, fGHz - 26) * 0.02 : 1;
  return r3(clamp(gamma * slantKm * freqBoost, 0, 45));
}
/** Solar-flare D-layer absorption (dB) from GOES X-ray flux + Kp. */
export function computeFlareAbsorptionDb(xrayFlux: number, kp: number): number {
  const flux = Math.max(1e-9, xrayFlux || 1e-7);
  const logTerm = Math.max(0, Math.log10(flux) + 8);
  return r3(clamp(logTerm * 1.5 + Math.max(0, kp - 3) * 0.8, 0, 30));
}
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1; const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
}
function qFunc(x: number): number { return 0.5 * (1 - erf(x / Math.SQRT2)); }
/** BER approximation per modulation (Gray-coded M-QAM, AWGN). */
export function berForModulation(mod: Modulation, snrDbVal: number): number {
  const snrLin = Math.pow(10, snrDbVal / 10);
  const sqrtM = MOD_SQRT[mod];
  if (mod === 'QPSK') return clamp(qFunc(Math.sqrt(2 * snrLin)), 0, 0.5);
  const bits = MOD_BITS[mod];
  const arg = Math.sqrt((3 * snrLin) / (sqrtM * sqrtM - 1));
  return clamp((4 / bits) * (1 - 1 / sqrtM) * qFunc(arg), 0, 0.5);
}
/** EVM % from SNR: EVM_rms ≈ 1/sqrt(SNR_linear). */
export function evmPercentForSnr(snrDbVal: number): number {
  const snrLin = Math.pow(10, snrDbVal / 10);
  if (!Number.isFinite(snrLin) || snrLin <= 0) return 100;
  return clamp(100 / Math.sqrt(snrLin), 0, 100);
}
function seededScatter(seedBase: number, m: number, sigma: number, count: number): { i: number; q: number }[] {
  const pts: { i: number; q: number }[] = [];
  let s = (seedBase * 2654435761) >>> 0;
  const rand = (): number => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const gauss = (): number => (rand() + rand() + rand() - 1.5) * 1.15;
  const half = (m - 1) / 2;
  for (let n = 0; n < count; n += 1) {
    const ci = Math.floor(rand() * m) - half;
    const cq = Math.floor(rand() * m) - half;
    const scale = 1 / Math.max(1, half);
    pts.push({ i: r6(ci * scale + gauss() * sigma), q: r6(cq * scale + gauss() * sigma) });
  }
  return pts;
}
function psd64(snrDbVal: number, mod: Modulation): number[] {
  const peak = -30 + snrDbVal * 0.6;
  const bins = 64; const out: number[] = [];
  const tilt = mod === '256-QAM' ? 2.5 : mod === '64-QAM' ? 2 : mod === '16-QAM' ? 1.2 : 0.6;
  for (let k = 0; k < bins; k += 1) {
    const center = (k - bins / 2) / (bins / 2);
    const roll = Math.exp(-Math.pow(center, 2) * 3.2);
    const shoulder = Math.exp(-Math.pow(Math.abs(center) - 0.85, 2) * 40) * tilt;
    const ripple = Math.sin(k * 0.7 + snrDbVal) * 0.35;
    out.push(r3(clamp(peak * roll - 22 * (1 - roll) + shoulder + ripple, -120, 20)));
  }
  return out;
}
/** Shannon-Hartley: C = B * log2(1 + SNR_linear). */
export function shannonCapacityBps(bandwidthHz: number, snrDbVal: number): number {
  const lin = Math.pow(10, snrDbVal / 10);
  if (!Number.isFinite(lin) || lin < 0) return 0;
  return Math.max(0, bandwidthHz * Math.log2(1 + lin));
}

export function analyzeLinkBudget(partial: LinkBudgetInput = {}): LinkBudgetResult {
  const inputs: Required<LinkBudgetInput> = {
    carrierFreqMHz: clamp(partial.carrierFreqMHz ?? 12000, 100, 80000),
    rangeKm: clamp(partial.rangeKm ?? 1200, 300, 40000),
    bandwidthHz: clamp(partial.bandwidthHz ?? 36_000_000, 1_000_000, 2_000_000_000),
    txPowerDbm: clamp(partial.txPowerDbm ?? 45, -20, 70),
    txGainDbi: clamp(partial.txGainDbi ?? 42, 0, 80),
    rxGainDbi: clamp(partial.rxGainDbi ?? 38, 0, 80),
    noiseFigureDb: clamp(partial.noiseFigureDb ?? 1.2, 0, 10),
    rainRateMmHr: clamp(partial.rainRateMmHr ?? 0, 0, 150),
    elevationDeg: clamp(partial.elevationDeg ?? 35, 5, 90),
    xrayFlux: Math.max(1e-9, partial.xrayFlux ?? 1e-7),
    kpIndex: clamp(partial.kpIndex ?? 2, 0, 9),
    interferenceDbm: partial.interferenceDbm ?? -170,
  };
  const fMHz = inputs.carrierFreqMHz; const fGHz = fMHz / 1000;
  const band = bandForFreq(fMHz);
  const fspl = computeFsplDb(fMHz, inputs.rangeKm);
  const rain = computeRainFadeDb(band, inputs.rainRateMmHr, inputs.elevationDeg, fGHz);
  const flare = computeFlareAbsorptionDb(inputs.xrayFlux, inputs.kpIndex);
  const thermalDbm = -174 + 10 * Math.log10(Math.max(1, inputs.bandwidthHz));
  const interfExcess = inputs.interferenceDbm > thermalDbm ? inputs.interferenceDbm - thermalDbm : 0;
  const interferenceDb = r3(clamp(interfExcess * 0.4, 0, 30));
  const totalLoss = fspl + rain + flare + interferenceDb;
  const rxDbm = inputs.txPowerDbm + inputs.txGainDbi + inputs.rxGainDbi - totalLoss;
  const noiseDbm = thermalDbm + inputs.noiseFigureDb;
  const snrDbVal = r3(rxDbm - noiseDbm);
  const cap = shannonCapacityBps(inputs.bandwidthHz, snrDbVal);
  const sigmaBase = clamp(0.35 / Math.max(0.2, Math.sqrt(Math.pow(10, snrDbVal / 10))), 0.01, 0.45);
  const modulations: ModulationAnalysis[] = MODULATIONS.map((mod, idx) => {
    const ber = berForModulation(mod, snrDbVal);
    const evm = r3(evmPercentForSnr(snrDbVal));
    const rawThroughput = inputs.bandwidthHz * MOD_BITS[mod] * 0.8;
    const achievable = Math.min(rawThroughput, cap);
    const m = MOD_SQRT[mod];
    const count = mod === 'QPSK' ? 48 : mod === '16-QAM' ? 64 : mod === '64-QAM' ? 80 : 96;
    return {
      modulation: mod, bitsPerSymbol: MOD_BITS[mod], snrDb: snrDbVal,
      snrLinear: r6(Math.pow(10, snrDbVal / 10)), ber: r6(ber), evmPercent: evm,
      shannonCapacityBps: Math.round(cap),
      achievableThroughputBps: Math.round(achievable),
      spectralEfficiencyBpsHz: r3(achievable / inputs.bandwidthHz),
      constellation: seededScatter(7 + idx, m, sigmaBase * (mod === '256-QAM' ? 1.4 : 1), count),
      psdDbmPerBin: psd64(snrDbVal, mod),
    };
  });
  let recommended: Modulation = 'QPSK';
  for (const a of modulations) {
    if (a.ber < 1e-5 && a.achievableThroughputBps <= cap + 1) recommended = a.modulation;
  }
  return {
    inputs, fsplDb: r3(fspl), rainFadeDb: rain, flareAbsorptionDb: flare,
    interferenceDb, totalPathLossDb: r3(totalLoss), receivedPowerDbm: r3(rxDbm),
    noisePowerDbm: r3(noiseDbm), snrDb: snrDbVal, shannonCapacityBps: Math.round(cap),
    recommendedModulation: recommended, modulations, band,
  };
}
export function modulationStepDown(from: Modulation, steps = 1): Modulation {
  const order: Modulation[] = ['QPSK', '16-QAM', '64-QAM', '256-QAM'];
  const idx = Math.max(0, order.indexOf(from) - Math.max(1, steps));
  return order[idx];
}
export function modulationStepUp(from: Modulation): Modulation {
  const order: Modulation[] = ['QPSK', '16-QAM', '64-QAM', '256-QAM'];
  const idx = Math.min(order.length - 1, order.indexOf(from) + 1);
  return order[idx];
}
