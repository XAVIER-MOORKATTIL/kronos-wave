"use client";
import { useEffect, useRef } from "react";
import type { LinkBudgetResult, Modulation } from "./types";
import { MODULATIONS, fmt, fmtInt } from "./types";

export default function RfSpectrumDspCanvas({ data, modulation, onModulation }: {
  data: LinkBudgetResult | null; modulation: Modulation; onModulation: (m: Modulation) => void;
}) {
  const iqRef = useRef<HTMLCanvasElement>(null);
  const psdRef = useRef<HTMLCanvasElement>(null);
  const wfRef = useRef<HTMLCanvasElement>(null);
  const dataRef = useRef(data);
  const modRef = useRef(modulation);
  useEffect(() => { dataRef.current = data; modRef.current = modulation; }, [data, modulation]);
  const histRef = useRef<number[][]>([]);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const d = dataRef.current;
      const sel = d?.modulations.find((m) => m.modulation === modRef.current) ?? d?.modulations[3] ?? null;
      const iw = iqRef.current, pw = psdRef.current, ww = wfRef.current;
      if (iw && pw && ww && sel) {
        const fit = (c: HTMLCanvasElement) => {
          const ctx = c.getContext("2d"); if (!ctx) return null;
          const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
          if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return { ctx, w, h };
        };
        const a = fit(iw);
        if (a) {
          const { ctx, w, h } = a; const cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.38;
          ctx.fillStyle = "#020617"; ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = "rgba(56,189,248,0.2)";
          ctx.beginPath(); ctx.moveTo(cx - R - 14, cy); ctx.lineTo(cx + R + 14, cy); ctx.moveTo(cx, cy - R - 14); ctx.lineTo(cx, cy + R + 14); ctx.stroke();
          ctx.strokeStyle = "rgba(148,163,184,0.35)"; ctx.strokeRect(cx - R, cy - R, R * 2, R * 2);
          ctx.fillStyle = "#22d3ee";
          for (const p of sel.constellation) { ctx.beginPath(); ctx.arc(cx + p.i * R, cy - p.q * R, 1.8, 0, Math.PI * 2); ctx.fill(); }
          ctx.fillStyle = "#94a3b8"; ctx.font = "9px monospace";
          ctx.fillText("I →", cx + R - 16, cy - 4); ctx.fillText("Q ↑", cx + 4, cy - R - 2);
        }
        const b = fit(pw);
        if (b) {
          const { ctx, w, h } = b; const pad = 26, iw2 = w - pad * 2, ih = h - pad * 2;
          ctx.fillStyle = "#020617"; ctx.fillRect(0, 0, w, h);
          const vals = sel.psdDbmPerBin; const min = -110, max = 0;
          const y = (v: number) => pad + ih - ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * ih;
          ctx.strokeStyle = "rgba(56,189,248,0.15)";
          for (const gv of [-90, -60, -30]) { ctx.beginPath(); ctx.moveTo(pad, y(gv)); ctx.lineTo(pad + iw2, y(gv)); ctx.stroke(); }
          ctx.strokeStyle = "#22d3ee"; ctx.lineWidth = 1.6; ctx.beginPath();
          vals.forEach((v, i) => { const x = pad + (i / (vals.length - 1)) * iw2; if (i === 0) ctx.moveTo(x, y(v)); else ctx.lineTo(x, y(v)); });
          ctx.stroke();
          ctx.fillStyle = "#94a3b8"; ctx.font = "9px monospace";
          ctx.fillText("64-bin FFT PSD (dBm/bin)", pad, 12); ctx.fillText("-110", 2, y(-110)); ctx.fillText("0", 12, y(0) + 3);
        }
        const cc = fit(ww);
        if (cc) {
          const { ctx, w, h } = cc;
          const hist = histRef.current; hist.unshift([...sel.psdDbmPerBin]);
          if (hist.length > 42) hist.pop();
          ctx.fillStyle = "#020617"; ctx.fillRect(0, 0, w, h);
          hist.forEach((row, ri) => {
            row.forEach((v, ci) => {
              const t = Math.max(0, Math.min(1, (v + 110) / 110));
              ctx.fillStyle = `rgb(${Math.round(10 + t * 40)},${Math.round(20 + t * 200)},${Math.round(60 + (1 - t) * 160)})`;
              ctx.fillRect(Math.floor((ci / 64) * w), ri * 3, Math.ceil(w / 64), 3);
            });
          });
          ctx.fillStyle = "#94a3b8"; ctx.font = "9px monospace"; ctx.fillText("WATERFALL", 6, 11);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const sel = data?.modulations.find((m) => m.modulation === modulation) ?? data?.modulations[3] ?? null;
  return (
    <section className="kw-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-100">RF Spectrum &amp; DSP <span className="text-cyan-400">· IQ / FFT / Waterfall</span></h2>
        <div className="flex gap-1">
          {MODULATIONS.map((m) => (
            <button key={m} onClick={() => onModulation(m)} className={`kw-btn ${modulation === m ? "kw-btn-active" : ""}`}>{m}</button>
          ))}
        </div>
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div className="kw-tile"><p className="kw-label">IQ Constellation · {modulation}</p><canvas ref={iqRef} className="h-[220px] w-full" /></div>
        <div className="kw-tile"><p className="kw-label">FFT PSD + Waterfall</p><canvas ref={psdRef} className="h-[140px] w-full" /><canvas ref={wfRef} className="mt-2 h-[72px] w-full" /></div>
      </div>
      {sel && data ? (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-3 lg:grid-cols-6">
            <div className="kw-tile"><p className="kw-label">Shannon-Hartley C=B·log₂(1+SNR)</p><p className="kw-val text-cyan-300">{fmtInt(sel.shannonCapacityBps / 1e6)} Mb/s</p><p className="text-[9px] text-slate-500">{fmtInt(sel.shannonCapacityBps)} b/s</p></div>
            <div className="kw-tile"><p className="kw-label">BER</p><p className="kw-val">{sel.ber === 0 ? "0" : sel.ber.toExponential(2)}</p><p className="text-[9px] text-slate-500">bit error rate</p></div>
            <div className="kw-tile"><p className="kw-label">EVM</p><p className="kw-val">{fmt(sel.evmPercent)} %</p><p className="text-[9px] text-slate-500">error vector mag.</p></div>
            <div className="kw-tile"><p className="kw-label">SNR</p><p className="kw-val">{fmt(sel.snrDb)} dB</p><p className="text-[9px] text-slate-500">lin {fmt(sel.snrLinear, 2)}</p></div>
            <div className="kw-tile"><p className="kw-label">Achievable</p><p className="kw-val text-emerald-300">{fmtInt(sel.achievableThroughputBps / 1e6)} Mb/s</p><p className="text-[9px] text-slate-500">{fmt(sel.spectralEfficiencyBpsHz)} b/s/Hz</p></div>
            <div className="kw-tile"><p className="kw-label">Recommended</p><p className="kw-val text-amber-300">{data.recommendedModulation}</p><p className="text-[9px] text-slate-500">band {data.band} · {sel.bitsPerSymbol} bits/sym</p></div>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
            <div className="kw-tile"><p className="kw-label">FSPL</p><p className="kw-val text-[13px]">{fmt(data.fsplDb)} dB</p></div>
            <div className="kw-tile"><p className="kw-label">Rain Fade</p><p className="kw-val text-[13px]">{fmt(data.rainFadeDb)} dB</p></div>
            <div className="kw-tile"><p className="kw-label">Flare Abs.</p><p className="kw-val text-[13px]">{fmt(data.flareAbsorptionDb)} dB</p></div>
            <div className="kw-tile"><p className="kw-label">Total Path Loss</p><p className="kw-val text-[13px]">{fmt(data.totalPathLossDb)} dB</p></div>
          </div>
        </>
      ) : <p className="mt-3 text-xs text-slate-500">Awaiting DSP analysis…</p>}
    </section>
  );
}
