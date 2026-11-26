import { useState } from 'react';
import { FIRE_COLOR } from '../map/MapView';
import { region } from '../region';
import type { NdviSummary } from '../types';
import { formatDate } from './common';

const W = 360;
const H = 150;
const PAD = { top: 14, right: 12, bottom: 22, left: 34 };
const fmt = (v: number) => v.toLocaleString('el-GR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const fmtSigned = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v))}`;

function verdict(n: NdviSummary): string | null {
  if (n.current === null || !n.baseline) return null;
  if (n.current < n.baseline.min) return 'κάτω από το εύρος των ετών πριν την πυρκαγιά';
  if (n.current > n.baseline.max) return 'πάνω από το εύρος των ετών πριν την πυρκαγιά';
  return 'μέσα στο εύρος των ετών πριν την πυρκαγιά';
}

/** NDVI της ίδιας εποχής ανά έτος, με το εύρος πριν την πυρκαγιά ως αναφορά. */
export function NdviChart({ ndvi }: { ndvi: NdviSummary }) {
  const [hover, setHover] = useState<number | null>(null);
  const pts = ndvi.series;
  const values = pts.map((p) => p.value).filter((v): v is number => v !== null);
  if (!values.length) return <p className="muted">Δεν βρέθηκαν εικόνες χωρίς νέφη για υπολογισμό.</p>;

  const lo = Math.floor((Math.min(...values, ndvi.baseline?.min ?? 1) - 0.05) * 10) / 10;
  const hi = Math.ceil((Math.max(...values, ndvi.baseline?.max ?? 0) + 0.05) * 10) / 10;
  const x = (i: number) => PAD.left + (i * (W - PAD.left - PAD.right)) / Math.max(pts.length - 1, 1);
  const y = (v: number) => PAD.top + ((hi - v) * (H - PAD.top - PAD.bottom)) / (hi - lo);
  const ticks = [lo, (lo + hi) / 2, hi];
  // Η πυρκαγιά μπαίνει πριν από το πρώτο έτος του οποίου το παράθυρο είναι μετά την ημερομηνία της
  const windowAfterFire = ndvi.currentWindow[1].slice(5) >= region.fire.date.slice(5);
  const fireIdx = pts.findIndex((p) => p.year === ndvi.fireYear + (windowAfterFire ? 0 : 1));
  const path = pts
    .map((p, i) => (p.value === null ? null : `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`))
    .reduce<string[]>((segs, pt, i, all) => {
      if (pt) segs.push(`${i === 0 || !all[i - 1] ? 'M' : 'L'}${pt}`);
      return segs;
    }, [])
    .join(' ');
  const [from, to] = ndvi.currentWindow;
  const season = `${formatDate(from).slice(0, 5)}–${formatDate(to).slice(0, 5)}`;
  const v = verdict(ndvi);

  return (
    <figure className="ndvi">
      <figcaption>
        <strong>Βλάστηση (NDVI), {season} κάθε έτους</strong>
        <span>
          Φέτος {ndvi.current !== null ? fmt(ndvi.current) : '—'}
          {ndvi.baseline && (
            <>
              {' · '}πριν την πυρκαγιά {fmt(ndvi.baseline.mean)} (εύρος {fmt(ndvi.baseline.min)}–{fmt(ndvi.baseline.max)})
              {ndvi.difference !== null && <> · διαφορά {fmtSigned(ndvi.difference)}</>}
            </>
          )}
        </span>
        {v && <span>Η φετινή τιμή είναι {v}.</span>}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`NDVI ανά έτος, ${season}`}>
        {ticks.map((t) => (
          <g key={t} className="ndvi-grid">
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} />
            <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end">{t.toFixed(2).replace('.', ',')}</text>
          </g>
        ))}
        {ndvi.baseline && (
          <rect className="ndvi-band" x={PAD.left} width={W - PAD.left - PAD.right}
            y={y(ndvi.baseline.max)} height={Math.max(y(ndvi.baseline.min) - y(ndvi.baseline.max), 1)} />
        )}
        {fireIdx > 0 && (
          <g>
            <line x1={(x(fireIdx - 1) + x(fireIdx)) / 2} x2={(x(fireIdx - 1) + x(fireIdx)) / 2} y1={PAD.top - 4} y2={H - PAD.bottom}
              stroke={FIRE_COLOR} strokeWidth={1.5} strokeDasharray="3 3" />
            <text className="ndvi-fire" x={(x(fireIdx - 1) + x(fireIdx)) / 2 + 4} y={PAD.top + 4} fill={FIRE_COLOR}>πυρκαγιά</text>
          </g>
        )}
        <path className="ndvi-line" d={path} />
        {pts.map((p, i) =>
          p.value === null ? null : (
            <g key={p.year} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}>
              <circle className="ndvi-hit" cx={x(i)} cy={y(p.value)} r={12} />
              <circle className="ndvi-dot" cx={x(i)} cy={y(p.value)} r={i === pts.length - 1 || hover === i ? 5 : 4} />
              {(hover === i || (hover === null && i === pts.length - 1)) && (
                <text className="ndvi-label" x={x(i)} y={y(p.value) - 10} textAnchor={i === pts.length - 1 ? 'end' : 'middle'}>
                  {p.year}: {fmt(p.value)}
                </text>
              )}
            </g>
          ),
        )}
        {pts.map((p, i) => (
          <text key={p.year} className="ndvi-axis" x={x(i)} y={H - 6} textAnchor="middle">{String(p.year).slice(2)}</text>
        ))}
      </svg>
      <details>
        <summary>Πίνακας τιμών</summary>
        <table className="ndvi-table">
          <thead><tr><th>Έτος</th><th>NDVI ({season})</th></tr></thead>
          <tbody>
            {pts.map((p) => (
              <tr key={p.year}><td>{p.year}{p.year < ndvi.fireYear ? ' (βάση)' : ''}</td><td>{p.value !== null ? fmt(p.value) : '—'}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
      <p className="hint">
        Sentinel-2, μέσος όρος της έκτασης. Συγκρίνεται η ίδια εποχή κάθε χρόνο, γιατί η βλάστηση αλλάζει πολύ
        μέσα στη χρονιά. Δείχνει τη γενική κατάσταση της βλάστησης — όχι μεμονωμένα φυντάνια. Σε μικρές ή στενές
        εκτάσεις διαφορές ±0,05 μπορεί να είναι θόρυβος.
      </p>
    </figure>
  );
}
