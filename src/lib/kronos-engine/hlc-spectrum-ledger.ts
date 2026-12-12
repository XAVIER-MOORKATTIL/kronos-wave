/**
 * Hybrid Logical Clock (HLC) + micro-batch spectrum-lease ledger.
 * Strict causal ordering disciplined against UPT physical time (Date.now),
 * commits to `spectrum_allocations` in `kronos_wave` with unique
 * idempotencyKey + resourceBlockKey conflict rejection via insertMany(ordered:false).
 */
import { ensureKronosIndexes, getMongoClient } from '@/lib/mongodb';

export interface HlcTimestamp { wallTimeMs: number; logicalCounter: number; nodeId: string }
export interface SpectrumLeaseRequest {
  satelliteId?: string; beamId?: string; stationId?: string;
  centerFreqMHz: number; bandwidthMHz: number; modulation?: string;
  priority?: number; durationS?: number; idempotencyKey: string; resourceBlockKey: string;
}
export interface SpectrumLeaseDoc extends SpectrumLeaseRequest {
  hlcTimestamp: HlcTimestamp; hlcString: string; status: 'granted' | 'pending';
  createdAt: Date; leaseId: string;
}
export interface BatchCommitResult {
  attempted: number; inserted: number; rejected: number;
  insertedIds: string[]; rejections: { idempotencyKey: string; resourceBlockKey: string; reason: string }[];
  hlc: HlcTimestamp[]; persisted: boolean; error?: string;
  /**
   * Per-commit in-process reconciliation samples (ms): HLC stamp + idempotency/
   * resource-block dedupe-and-conflict decision for each request, measured with
   * performance.now() around that commit's synchronous reconciliation step only.
   * Excludes the Atlas `insertMany` network round-trip (reported separately), so
   * percentiles over these samples are a genuine latency distribution — unlike
   * total batch wall time (single-sample) or HLC logical-counter values, which
   * measure commit rate within a millisecond, not elapsed time.
   */
  reconcileMs?: number[];
  /** Atlas insertMany round-trip (ms); null when the in-memory fallback was used. */
  persistMs?: number | null;
}

const NODE_ID = process.env.KRONOS_NODE_ID || 'kronos-node-1';
let lastWall = 0; let counter = 0;

/** Monotonic HLC tick: wallTimeMs never goes backwards; counter breaks ties. */
export function hlcNow(physicalMs: number = Date.now()): HlcTimestamp {
  const wall = Math.max(physicalMs, lastWall);
  if (wall === lastWall) counter += 1; else { counter = 0; lastWall = wall; }
  if (wall > lastWall) lastWall = wall;
  return { wallTimeMs: wall, logicalCounter: counter, nodeId: NODE_ID };
}
/** Merge a remote HLC (receive rule) preserving causality. */
export function hlcMerge(remote: HlcTimestamp, physicalMs: number = Date.now()): HlcTimestamp {
  const wall = Math.max(physicalMs, lastWall, remote.wallTimeMs);
  if (wall === lastWall && wall === remote.wallTimeMs) counter = Math.max(counter, remote.logicalCounter) + 1;
  else if (wall === lastWall) counter += 1;
  else if (wall === remote.wallTimeMs) counter = remote.logicalCounter + 1;
  else counter = 0;
  lastWall = wall;
  return { wallTimeMs: wall, logicalCounter: counter, nodeId: NODE_ID };
}
export function hlcCompare(a: HlcTimestamp, b: HlcTimestamp): number {
  if (a.wallTimeMs !== b.wallTimeMs) return a.wallTimeMs - b.wallTimeMs;
  if (a.logicalCounter !== b.logicalCounter) return a.logicalCounter - b.logicalCounter;
  return a.nodeId < b.nodeId ? -1 : a.nodeId > b.nodeId ? 1 : 0;
}
export function hlcToString(h: HlcTimestamp): string {
  return `${h.wallTimeMs}.${String(h.logicalCounter).padStart(6, '0')}.${h.nodeId}`;
}
export function parseHlc(s: string): HlcTimestamp | null {
  const m = /^(\d+)\.(\d+)\.(.+)$/.exec(s.trim());
  if (!m) return null;
  return { wallTimeMs: Number(m[1]), logicalCounter: Number(m[2]), nodeId: m[3] };
}
export function getNodeId(): string { return NODE_ID; }

function dbName(): string { return process.env.MONGODB_DB || 'kronos_wave'; }
function isDupKey(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const e = err as { code?: unknown; message?: string };
  return e.code === 11000 || /E11000|duplicate key/i.test(e.message || '');
}
function leaseIdFor(req: SpectrumLeaseRequest): string {
  const base = `${req.resourceBlockKey}|${req.idempotencyKey}`;
  let h = 2166136261;
  for (let i = 0; i < base.length; i += 1) { h ^= base.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `lease-${(h >>> 0).toString(16).padStart(8, '0')}`;
}

/** In-process dedupe for deployments without Mongo (still enforces uniqueness semantics). */
const memorySeenKeys = new Set<string>();
const memorySeenBlocks = new Set<string>();

export async function commitSpectrumLeases(requests: SpectrumLeaseRequest[]): Promise<BatchCommitResult> {
  // Per-commit reconciliation: HLC stamp + dedupe/conflict decision, timed per request.
  const hlcs: HlcTimestamp[] = [];
  const reconcileMs: number[] = [];
  const rejections: BatchCommitResult['rejections'] = [];
  const fresh: SpectrumLeaseDoc[] = [];
  for (const r of requests) {
    const tStart = performance.now();
    const h = hlcNow();
    hlcs.push(h);
    const d: SpectrumLeaseDoc = {
      ...r,
      hlcTimestamp: h, hlcString: hlcToString(h),
      status: 'granted' as const, createdAt: new Date(h.wallTimeMs),
      leaseId: leaseIdFor(r),
    };
    if (memorySeenKeys.has(r.idempotencyKey)) {
      rejections.push({ idempotencyKey: r.idempotencyKey, resourceBlockKey: r.resourceBlockKey, reason: 'duplicate idempotencyKey' });
    } else if (memorySeenBlocks.has(r.resourceBlockKey)) {
      rejections.push({ idempotencyKey: r.idempotencyKey, resourceBlockKey: r.resourceBlockKey, reason: 'resourceBlockKey conflict' });
    } else {
      memorySeenKeys.add(r.idempotencyKey); memorySeenBlocks.add(r.resourceBlockKey);
      fresh.push(d);
    }
    reconcileMs.push(performance.now() - tStart);
  }

  if (fresh.length === 0) {
    return { attempted: requests.length, inserted: 0, rejected: rejections.length, insertedIds: [], rejections, hlc: hlcs, persisted: false, reconcileMs, persistMs: null };
  }

  try {
    await ensureKronosIndexes();
    const client = await getMongoClient();
    const col = client.db(dbName()).collection<SpectrumLeaseDoc>('spectrum_allocations');
    const pStart = performance.now();
    try {
      const res = await col.insertMany(fresh, { ordered: false });
      const persistMs = performance.now() - pStart;
      const insertedIds = Object.values(res.insertedIds).map(String);
      return { attempted: requests.length, inserted: insertedIds.length, rejected: requests.length - insertedIds.length, insertedIds, rejections, hlc: hlcs, persisted: true, reconcileMs, persistMs };
    } catch (err) {
      if (isDupKey(err)) {
        const anyErr = err as { writeErrors?: { index: number; errmsg?: string }[]; insertedIds?: Record<number, string> };
        const insertedIdx = new Set<number>();
        // Mongo bulk errors still inserted the non-conflicting docs (ordered:false).
        const okIds: string[] = [];
        if (anyErr.writeErrors) {
          const bad = new Set(anyErr.writeErrors.map((w) => w.index));
          fresh.forEach((d, i) => {
            if (bad.has(i)) {
              rejections.push({ idempotencyKey: d.idempotencyKey, resourceBlockKey: d.resourceBlockKey, reason: 'duplicate key (11000)' });
            } else { insertedIdx.add(i); okIds.push(d.leaseId); }
          });
        } else {
          fresh.forEach((d) => rejections.push({ idempotencyKey: d.idempotencyKey, resourceBlockKey: d.resourceBlockKey, reason: 'duplicate key (11000)' }));
        }
        return { attempted: requests.length, inserted: okIds.length, rejected: rejections.length, insertedIds: okIds, rejections, hlc: hlcs, persisted: true, reconcileMs, persistMs: performance.now() - pStart };
      }
      throw err;
    }
  } catch (err) {
    // No Mongo configured: ledger degrades to in-memory authoritative registry.
    const insertedIds = fresh.map((d) => d.leaseId);
    return {
      attempted: requests.length, inserted: insertedIds.length,
      rejected: rejections.length, insertedIds, rejections, hlc: hlcs,
      persisted: false, error: err instanceof Error ? err.message : 'mongo unavailable',
      reconcileMs, persistMs: null,
    };
  }
}

export async function allocateSpectrum(req: SpectrumLeaseRequest): Promise<BatchCommitResult> {
  return commitSpectrumLeases([req]);
}

export async function listSpectrumLeases(limit = 50): Promise<SpectrumLeaseDoc[]> {
  try {
    await ensureKronosIndexes();
    const client = await getMongoClient();
    const docs = await client.db(dbName()).collection<SpectrumLeaseDoc>('spectrum_allocations')
      .find({}, { sort: { createdAt: -1 }, limit: Math.min(Math.max(1, limit), 500) }).toArray();
    return docs;
  } catch { return []; }
}

