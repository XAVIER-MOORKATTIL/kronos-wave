import { connection, type NextRequest } from 'next/server';
import { commitSpectrumLeases, listSpectrumLeases, type SpectrumLeaseRequest } from '@/lib/kronos-engine/hlc-spectrum-ledger';

function str(v: unknown, fallback = ''): string { return typeof v === 'string' ? v : fallback; }
function num(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}
function toLease(raw: Record<string, unknown>, i: number): SpectrumLeaseRequest | null {
  const centerFreqMHz = num(raw.centerFreqMHz, NaN);
  const bandwidthMHz = num(raw.bandwidthMHz, NaN);
  const idempotencyKey = str(raw.idempotencyKey) || `idem-${Date.now()}-${i}`;
  const resourceBlockKey = str(raw.resourceBlockKey) ||
    `${str(raw.satelliteId, '25544')}:${str(raw.beamId, 'BEAM-1')}:${centerFreqMHz}:${bandwidthMHz}`;
  if (!Number.isFinite(centerFreqMHz) || !Number.isFinite(bandwidthMHz)) return null;
  return {
    satelliteId: str(raw.satelliteId) || undefined,
    beamId: str(raw.beamId) || undefined,
    stationId: str(raw.stationId) || undefined,
    centerFreqMHz, bandwidthMHz,
    modulation: str(raw.modulation) || undefined,
    priority: num(raw.priority, 5),
    durationS: num(raw.durationS, 300),
    idempotencyKey, resourceBlockKey,
  };
}

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const limit = Math.min(200, Math.max(1, Number(request.nextUrl.searchParams.get('limit') || '50') || 50));
  const leases = await listSpectrumLeases(limit);
  return Response.json({ leases, count: leases.length });
}

export async function POST(request: NextRequest): Promise<Response> {
  let body: Record<string, unknown> = {};
  try { body = (await request.json()) as Record<string, unknown>; } catch { body = {}; }

  const rawList: Record<string, unknown>[] = Array.isArray(body.leases)
    ? (body.leases as Record<string, unknown>[])
    : Array.isArray(body.requests)
      ? (body.requests as Record<string, unknown>[])
      : [body];

  const leases: SpectrumLeaseRequest[] = [];
  let invalid = 0;
  rawList.forEach((raw, i) => {
    const l = toLease(raw, i);
    if (l) leases.push(l); else invalid += 1;
  });

  if (leases.length === 0) {
    return Response.json({ error: 'centerFreqMHz and bandwidthMHz are required numbers', invalid }, { status: 400 });
  }

  const result = await commitSpectrumLeases(leases);
  const status = result.inserted > 0 ? 201 : 409;
  return Response.json({ ...result, invalid }, { status });
}
