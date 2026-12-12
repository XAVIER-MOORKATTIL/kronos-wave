import { connection, type NextRequest } from 'next/server';
import { analyzeLinkBudget, type LinkBudgetInput, type Modulation } from '@/lib/kronos-engine/dsp-link-budget';
import { getSpaceWeather } from '@/lib/kronos-engine/space-weather';

const MODS: Modulation[] = ['QPSK', '16-QAM', '64-QAM', '256-QAM'];

function num(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}
function pickModulation(v: unknown): Modulation | undefined {
  return typeof v === 'string' && (MODS as string[]).includes(v) ? (v as Modulation) : undefined;
}

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const qs = request.nextUrl.searchParams;
  const input: LinkBudgetInput = {
    carrierFreqMHz: num(qs.get('carrierFreqMHz'), 12000),
    rangeKm: num(qs.get('rangeKm'), 1200),
    bandwidthHz: num(qs.get('bandwidthHz'), 36_000_000),
    txPowerDbm: num(qs.get('txPowerDbm'), 45),
    txGainDbi: num(qs.get('txGainDbi'), 42),
    rxGainDbi: num(qs.get('rxGainDbi'), 38),
    noiseFigureDb: num(qs.get('noiseFigureDb'), 1.2),
    rainRateMmHr: num(qs.get('rainRateMmHr'), 0),
    elevationDeg: num(qs.get('elevationDeg'), 35),
    xrayFlux: num(qs.get('xrayFlux'), 1e-7),
    kpIndex: num(qs.get('kpIndex'), 2),
    interferenceDbm: num(qs.get('interferenceDbm'), -170),
  };
  const modulation = pickModulation(qs.get('modulation'));
  const result = analyzeLinkBudget(input);
  return Response.json({
    ...result,
    ...(modulation ? { requestedModulation: modulation, requested: result.modulations.find((m) => m.modulation === modulation) } : {}),
  });
}

export async function POST(request: NextRequest): Promise<Response> {
  let body: Record<string, unknown> = {};
  try { body = (await request.json()) as Record<string, unknown>; } catch { body = {}; }
  const useLiveWeather = body.useLiveWeather === true;
  let live: Awaited<ReturnType<typeof getSpaceWeather>> | null = null;
  if (useLiveWeather) { try { live = await getSpaceWeather(); } catch { live = null; } }

  const input: LinkBudgetInput = {
    carrierFreqMHz: num(body.carrierFreqMHz, 12000),
    rangeKm: num(body.rangeKm, 1200),
    bandwidthHz: num(body.bandwidthHz, 36_000_000),
    txPowerDbm: num(body.txPowerDbm, 45),
    txGainDbi: num(body.txGainDbi, 42),
    rxGainDbi: num(body.rxGainDbi, 38),
    noiseFigureDb: num(body.noiseFigureDb, 1.2),
    rainRateMmHr: num(body.rainRateMmHr, 0),
    elevationDeg: num(body.elevationDeg, 35),
    xrayFlux: num(body.xrayFlux, live?.xrayFlux ?? 1e-7),
    kpIndex: num(body.kpIndex, live?.planetaryKIndex ?? 2),
    interferenceDbm: num(body.interferenceDbm, -170),
  };
  const modulation = pickModulation(body.modulation);
  const result = analyzeLinkBudget(input);
  return Response.json({
    ...result,
    ...(live ? { spaceWeather: live } : {}),
    ...(modulation ? { requestedModulation: modulation, requested: result.modulations.find((m) => m.modulation === modulation) } : {}),
  });
}
