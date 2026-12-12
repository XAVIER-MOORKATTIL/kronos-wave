import { connection } from "next/server";
import { ensureKronosIndexes } from "@/lib/mongodb";

const PLACEHOLDER_URI = "PASTE_YOUR_MONGODB_URI_HERE";

export async function GET(): Promise<Response> {
  await connection();
  const uri = process.env.MONGODB_URI;
  if (!uri || uri === PLACEHOLDER_URI) {
    return Response.json({ status: "awaiting_uri" }, { status: 503 });
  }

  await ensureKronosIndexes();

  return Response.json({
    status: "connected",
    db: process.env.MONGODB_DB || "kronos_wave",
    collectionsReady: true,
    serverTimeUtc: new Date().toISOString(),
  });
}
