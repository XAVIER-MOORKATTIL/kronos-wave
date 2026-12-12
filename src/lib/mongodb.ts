import { MongoClient, type MongoClientOptions } from "mongodb";

const DATABASE_NAME = process.env.MONGODB_DB || "kronos_wave";
const PLACEHOLDER_URI = "PASTE_YOUR_MONGODB_URI_HERE";
const clientOptions: MongoClientOptions = {
  maxPoolSize: 50,
  minPoolSize: 5,
  serverSelectionTimeoutMS: 5000,
};

type MongoGlobal = typeof globalThis & {
  _kronosMongoClientPromise?: Promise<MongoClient>;
  _kronosMongoUri?: string;
};

const globalWithMongo = globalThis as MongoGlobal;
let productionClientPromise: Promise<MongoClient> | undefined;

function createClientPromise(uri: string): Promise<MongoClient> {
  return new MongoClient(uri, clientOptions).connect();
}

export function getMongoClient(): Promise<MongoClient> {
  const uri = process.env.MONGODB_URI;
  if (!uri || uri === PLACEHOLDER_URI) {
    throw new Error("MONGODB_URI must be configured before connecting to MongoDB.");
  }

  if (process.env.NODE_ENV === "development") {
    if (
      globalWithMongo._kronosMongoUri !== uri ||
      !globalWithMongo._kronosMongoClientPromise
    ) {
      globalWithMongo._kronosMongoUri = uri;
      globalWithMongo._kronosMongoClientPromise = createClientPromise(uri);
    }

    return globalWithMongo._kronosMongoClientPromise;
  }

  if (!productionClientPromise) {
    productionClientPromise = createClientPromise(uri);
  }

  return productionClientPromise;
}

export async function ensureKronosIndexes(): Promise<void> {
  const client = await getMongoClient();
  const db = client.db(DATABASE_NAME);

  await Promise.allSettled([
    db.collection("space_weather_bulletins").createIndex({ fetchedAt: -1 }),
    db.collection("orbital_ephemeris_cache").createIndex(
      { noradId: 1 },
      { unique: true },
    ),
    db.collection("oscillator_telemetry").createIndex({
      stationId: 1,
      timestamp: -1,
    }),
    db.collection("spectrum_allocations").createIndex(
      { idempotencyKey: 1 },
      { unique: true },
    ),
    db.collection("spectrum_allocations").createIndex(
      { resourceBlockKey: 1 },
      { unique: true },
    ),
    db.collection("spectrum_allocations").createIndex({ hlcTimestamp: -1 }),
  ]);
}
