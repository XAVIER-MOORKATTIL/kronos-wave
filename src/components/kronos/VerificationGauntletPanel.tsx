"use client";
import { Fragment, useState } from "react";
import type { GauntletReport } from "@/lib/kronos-engine/verification-gauntlet";

export default function VerificationGauntletPanel() {
  const [report, setReport] = useState<GauntletReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);

  async function run() {
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/verify/gauntlet", { method: "POST" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setReport((await res.json()) as GauntletReport);
    } catch (e) { setErr(e instanceof Error ? e.message : "gauntlet failed"); }
    finally { setBusy(false); }
  }

  return (
    <section className="kw-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] tracking-[0.3em] text-cyan-400">AUTOMATED VERIFICATION SUITE</p>
          <h2 className="text-sm font-bold text-slate-100">5-Benchmark Real-World Physical, Orbital &amp; Space-Weather Gauntlet</h2>
          <p className="text-[10px] text-slate-500">Live NOAA SWPC · CelesTrak SGP4 · X9 flare injection · Shannon-Hartley DSP · 1,000-commit Atlas burst (self-cleaning)</p>
        </div>
        <button disabled={busy} onClick={run} className="kw-btn kw-btn-active disabled:opacity-50">
          {busy ? "RUNNING GAUNTLET…" : "▶ Run 5-Benchmark Physical & Telecom Gauntlet"}
        </button>
      </div>
      {err && <p className="mt-2 text-xs text-red-400">⚠ {err}</p>}
      {report ? (
        <>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead><tr className="text-slate-400">
                <th className="py-1 pr-2">#</th><th className="py-1 pr-2">Benchmark</th><th className="py-1 pr-2">Verdict</th><th className="py-1 pr-2">Duration</th><th className="py-1">Key measured values</th>
              </tr></thead>
              <tbody>
                {report.benchmarks.map((b) => (
                  <Fragment key={b.id}>
                    <tr className="border-t border-slate-800 cursor-pointer hover:bg-slate-900/60" onClick={() => setExpanded(expanded === b.id ? null : b.id)}>
                      <td className="py-2 pr-2 font-mono text-cyan-300">{b.id}</td>
                      <td className="py-2 pr-2 text-slate-200">{b.name} <span className="text-slate-600">{expanded === b.id ? "▲" : "▼"}</span></td>
                      <td className="py-2 pr-2"><span className={`rounded px-2 py-0.5 text-[10px] font-bold ${b.passed ? "bg-emerald-900 text-emerald-300" : "bg-red-900 text-red-300"}`}>{b.status}</span></td>
                      <td className="py-2 pr-2 font-mono text-slate-300">{b.durationMs.toLocaleString()} ms</td>
                      <td className="py-2 font-mono text-[10px] text-slate-400">{Object.entries(b.metrics).slice(0, 4).map(([k, v]) => `${k}=${v}`).join(" · ")}</td>
                    </tr>
                    {expanded === b.id && (
                      <tr key={`${b.id}-d`} className="border-t border-slate-800 bg-slate-950/60">
                        <td colSpan={5} className="py-2">
                          <table className="w-full text-[10px]"><thead><tr className="text-slate-500"><th className="py-0.5 pr-2 text-left">Check</th><th className="py-0.5 pr-2 text-left">Measured</th><th className="py-0.5 text-left">Threshold</th></tr></thead>
                          <tbody>{b.checks.map((c) => (
                            <tr key={c.name} className={c.passed ? "" : "text-red-300"}>
                              <td className="py-0.5 pr-2">{c.passed ? "✓" : "✗"} {c.name}</td>
                              <td className="py-0.5 pr-2 font-mono">{c.measured}</td><td className="py-0.5 font-mono text-slate-500">{c.expected}</td>
                            </tr>))}</tbody></table>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 font-mono text-[10px] text-slate-500">Total: {report.totalDurationMs.toLocaleString()} ms · Passed {report.passedCount}/{report.totalCount} · {report.generatedAt}</p>
          <div className={`mt-3 rounded border px-4 py-3 text-center text-sm font-bold ${report.allPassed ? "border-emerald-700 bg-emerald-950/70 text-emerald-300" : "border-red-800 bg-red-950/60 text-red-300"}`}>
            🏆 {report.verdict}
          </div>
        </>
      ) : (
        <p className="mt-3 text-xs text-slate-500">Scorecard idle — run the gauntlet to verify all 5 ground-truth benchmarks against live engines and MongoDB Atlas (<span className="font-mono">kronos_wave</span>).</p>
      )}
    </section>
  );
}
