import { connection } from 'next/server';
import { runVerificationGauntlet } from '@/lib/kronos-engine/verification-gauntlet';

export const maxDuration = 120;

export async function POST(): Promise<Response> {
  await connection().catch(() => undefined);
  const report = await runVerificationGauntlet();
  return Response.json(report);
}
