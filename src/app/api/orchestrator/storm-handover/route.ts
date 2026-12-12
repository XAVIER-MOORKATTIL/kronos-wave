import type { NextRequest } from 'next/server';
import { evaluateStormHandover, type HandoverRequest } from '@/lib/kronos-engine/handover-orchestrator';
import type { Modulation } from '@/lib/kronos-engine/dsp-link-budget';
const MODS: Modulation[] = ['QPSK', '16-QAM', '64-QAM', '256-QAM'];

export async function POST(request: NextRequest): Promise<Response> {
  let body: Record<string, unknown> = {};
  try { body = (await request.json()) as Record<string, unknown>; } catch { body = {}; }

  const mod = typeof body.currentModulation === 'string' && (MODS as string[]).includes(body.currentModulation)
    ? (body.currentModulation as Modulation) : undefined;

  const req: HandoverRequest = {
    stationId: typeof body.stationId === 'string' ? body.stationId : undefined,
    currentSatelliteId: typeof body.currentSatelliteId === 'string' ? body.currentSatelliteId : undefined,
    currentBeamId: typeof body.currentBeamId === 'string' ? body.currentBeamId : undefined,
    currentModulation: mod,
    scenario: typeof body.scenario === 'string' ? body.scenario : undefined,
    rainRateMmHr: typeof body.rainRateMmHr === 'number' ? body.rainRateMmHr : undefined,
    xrayFlux: typeof body.xrayFlux === 'number' ? body.xrayFlux : undefined,
    kpIndex: typeof body.kpIndex === 'number' ? body.kpIndex : undefined,
    interferenceDbm: typeof body.interferenceDbm === 'number' ? body.interferenceDbm : undefined,
    carrierFreqMHz: typeof body.carrierFreqMHz === 'number' ? body.carrierFreqMHz : undefined,
    rangeKm: typeof body.rangeKm === 'number' ? body.rangeKm : undefined,
    bandwidthHz: typeof body.bandwidthHz === 'number' ? body.bandwidthHz : undefined,
  };

  const decision = await evaluateStormHandover(req);
  return Response.json(decision);
}
