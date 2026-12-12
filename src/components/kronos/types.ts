import type { UPTTelemetry } from "@/lib/kronos-engine/upt-clock";
import type { SpaceWeatherSnapshot } from "@/lib/kronos-engine/space-weather";
import type { StationSatelliteResult } from "@/lib/kronos-engine/orbital-sgp4";
import type { LinkBudgetResult, Modulation, ModulationAnalysis } from "@/lib/kronos-engine/dsp-link-budget";
import type { HandoverDecision } from "@/lib/kronos-engine/handover-orchestrator";
import type { BatchCommitResult, SpectrumLeaseRequest } from "@/lib/kronos-engine/hlc-spectrum-ledger";

export type { UPTTelemetry, SpaceWeatherSnapshot, StationSatelliteResult, LinkBudgetResult, Modulation, ModulationAnalysis, HandoverDecision, BatchCommitResult, SpectrumLeaseRequest };

export type UptApiResponse = { telemetry: UPTTelemetry; spaceWeather: SpaceWeatherSnapshot };
export type OrbitalApiResponse = { track: StationSatelliteResult[] };
export type DspApiResponse = LinkBudgetResult & { requestedModulation?: Modulation; requested?: ModulationAnalysis; spaceWeather?: SpaceWeatherSnapshot };
export type SpectrumApiResponse = BatchCommitResult & { invalid: number; error?: string };

export const STATIONS = ["Mumbai", "Svalbard", "Kourou", "Tokyo", "Mojave", "Ascension Island"] as const;
export const MODULATIONS: Modulation[] = ["QPSK", "16-QAM", "64-QAM", "256-QAM"];
export function fmt(n: number | undefined | null, d = 2): string { return n == null || !Number.isFinite(n) ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d }); }
export function fmtInt(n: number | undefined | null): string { return n == null || !Number.isFinite(n) ? "—" : Math.round(n).toLocaleString("en-US"); }
