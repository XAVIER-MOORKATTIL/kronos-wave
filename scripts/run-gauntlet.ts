// One-off local verification runner: loads .env.local via @next/env (secret values are
// never printed), invokes runVerificationGauntlet() directly against MongoDB Atlas,
// and prints ONLY the structured benchmark scorecard (overallPass + id/name/passed/
// measured/threshold/durationMs per benchmark) plus a zero-leftover residue check.
import { loadEnvConfig } from '@next/env';
import { runVerificationGauntlet } from '../src/lib/kronos-engine/verification-gauntlet';
import { getMongoClient, ensureKronosIndexes } from '../src/lib/mongodb';

async function main(): Promise<void> {
  loadEnvConfig(process.cwd());
  const report = await runVerificationGauntlet();

  const benchmarks = report.benchmarks.map((b) => ({
    id: b.id,
    name: b.name,
    passed: b.passed,
    measured: b.checks[0]?.measured ?? '—',
    threshold: b.checks.map((c) => c.expected).join(' ; '),
    durationMs: b.durationMs,
  }));

  let leftoverGauntletDocs: number | string = 'unknown';
  try {
    await ensureKronosIndexes();
    const client = await getMongoClient();
    const dbName = process.env.MONGODB_DB || 'kronos_wave';
    leftoverGauntletDocs = await client.db(dbName).collection('spectrum_allocations')
      .countDocuments({ idempotencyKey: { $regex: '^gauntlet-' } });
  } catch (e) {
    leftoverGauntletDocs = `check-failed: ${e instanceof Error ? e.message : 'unknown error'}`;
  }

  console.log(JSON.stringify({
    overallPass: report.allPassed,
    passedCount: report.passedCount,
    totalCount: report.totalCount,
    totalDurationMs: report.totalDurationMs,
    verdict: report.verdict,
    generatedAt: report.generatedAt,
    leftoverGauntletDocs,
    benchmarks,
    failedChecks: report.benchmarks.flatMap((b) =>
      b.checks.filter((c) => !c.passed).map((c) => ({ benchmarkId: b.id, benchmark: b.name, check: c.name, measured: c.measured, threshold: c.expected }))),
  }, null, 2));
  process.exit(report.allPassed ? 0 : 1);
}

main().catch((e) => {
  console.log(JSON.stringify({ overallPass: false, error: e instanceof Error ? e.message : 'unknown error' }, null, 2));
  process.exit(1);
});
