import { connection } from 'next/server';
import { getUPTTelemetry } from '@/lib/kronos-engine/upt-clock';
import { getSpaceWeather } from '@/lib/kronos-engine/space-weather';

export async function GET(): Promise<Response> {
  await connection();
  const swc = await getSpaceWeather();
  const telemetry = getUPTTelemetry(swc);
  return Response.json({
    telemetry,
    spaceWeather: swc,
  });
}