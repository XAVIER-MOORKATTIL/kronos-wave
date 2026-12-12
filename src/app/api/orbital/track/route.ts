import { connection } from 'next/server';
import { getOrbitalTrack } from '@/lib/kronos-engine/orbital-sgp4';

export async function GET(): Promise<Response> {
  await connection();
  const track = await getOrbitalTrack();
  return Response.json({ track });
}