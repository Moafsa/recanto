// Gráficos em SVG puro (sem biblioteca): leves, renderizados no servidor, com tooltip nativo (<title>).
const nf = (n: number) => n.toLocaleString("pt-BR");

export function Spark({ data, color = "var(--brand-hi)", w = 120, h = 36 }: { data: number[]; color?: string; w?: number; h?: number }) {
  if (data.length < 2) return null;
  const max = Math.max(...data, 1), step = w / (data.length - 1);
  const pts = data.map((v, i) => [i * step, h - 3 - (v / max) * (h - 8)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const id = `sp${Math.abs(data.reduce((a, b, i) => a + b * (i + 1), 7)) % 99999}`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} preserveAspectRatio="none" aria-hidden>
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".28" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <path d={`${line} L${w},${h} L0,${h} Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

type Serie = { name: string; color: string; values: number[] };

/** Barras (empilhadas se houver mais de uma série). `fmt` formata o valor no tooltip. */
export function Bars({ labels, series, height = 200, fmt = nf, yFmt }: { labels: string[]; series: Serie[]; height?: number; fmt?: (n: number) => string; yFmt?: (n: number) => string }) {
  const W = 720, padL = 38, padB = 22, padT = 8, H = height;
  const totals = labels.map((_, i) => series.reduce((s, x) => s + (x.values[i] || 0), 0));
  const max = Math.max(...totals, 1);
  const nice = max <= 4 ? Math.ceil(max) : Math.ceil(max / 4) * 4;
  const innerH = H - padB - padT, innerW = W - padL - 4;
  const bw = innerW / labels.length, gap = Math.min(4, bw * 0.28);
  const every = Math.ceil(labels.length / 8);
  const yf = yFmt ?? nf;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Gráfico de barras" style={{ display: "block" }}>
      {[0, 0.5, 1].map((t) => { const y = padT + innerH * (1 - t); return (
        <g key={t}><line x1={padL} x2={W - 2} y1={y} y2={y} stroke="var(--line)" strokeDasharray={t ? "3 4" : undefined} />
          <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="10.5" fill="var(--faint)">{yf(nice * t)}</text></g>); })}
      {labels.map((l, i) => {
        let y = padT + innerH; const x = padL + i * bw + gap / 2;
        return (
          <g key={l}>
            <title>{`${l.slice(8)}/${l.slice(5, 7)}: ${series.map((s) => `${s.name} ${fmt(s.values[i] || 0)}`).join(" · ")}`}</title>
            <rect x={padL + i * bw} y={padT} width={bw} height={innerH} fill="transparent" />
            {series.map((s, k) => { const v = s.values[i] || 0, hh = (v / nice) * innerH; y -= hh;
              return hh > 0 ? <rect key={k} x={x} y={y} width={Math.max(bw - gap, 1.5)} height={hh} rx={Math.min(3, bw / 3)} fill={s.color} /> : null; })}
            {i % every === 0 && <text x={x + (bw - gap) / 2} y={H - 6} textAnchor="middle" fontSize="10.5" fill="var(--faint)">{`${l.slice(8)}/${l.slice(5, 7)}`}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export function Donut({ parts, size = 132, center }: { parts: { label: string; value: number; color: string }[]; size?: number; center?: React.ReactNode }) {
  const total = parts.reduce((s, p) => s + p.value, 0), r = 46, c = 2 * Math.PI * r;
  let off = 0;
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" width={size} height={size} role="img" aria-label="Distribuição">
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--raise)" strokeWidth="13" />
        {total > 0 && parts.filter((p) => p.value > 0).map((p) => { const len = (p.value / total) * c; const el = (
          <circle key={p.label} cx="60" cy="60" r={r} fill="none" stroke={p.color} strokeWidth="13" strokeDasharray={`${Math.max(len - 2, 0.5)} ${c - len + 2}`} strokeDashoffset={-off} transform="rotate(-90 60 60)" strokeLinecap="butt"><title>{`${p.label}: ${p.value}`}</title></circle>); off += len; return el; })}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{center}</div>
    </div>
  );
}

export function Ring({ value, max, size = 120, label }: { value: number; max: number; size?: number; label?: React.ReactNode }) {
  const r = 48, c = 2 * Math.PI * r, p = max > 0 ? Math.min(value / max, 1) : 0;
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" width={size} height={size} role="img" aria-label={`${value} de ${max}`}>
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--raise)" strokeWidth="11" />
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--brand-hi)" strokeWidth="11" strokeLinecap="round" strokeDasharray={`${p * c} ${c}`} transform="rotate(-90 60 60)" />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{label}</div>
    </div>
  );
}

/** Funil com taxa de passagem entre etapas. */
export function Funnel({ steps }: { steps: { label: string; value: number }[] }) {
  const top = Math.max(steps[0]?.value ?? 0, 1);
  return (
    <div className="grid gap-3">
      {steps.map((s, i) => {
        const prev = i ? steps[i - 1].value : null;
        const rate = prev ? Math.round((s.value / prev) * 100) : null;
        return (
          <div key={s.label}>
            <div className="mb-1.5 flex items-baseline justify-between text-[13px]">
              <span className="font-semibold">{s.label}</span>
              <span className="num"><b>{s.value}</b>{rate !== null && <span className="a-faint ml-2 text-xs">{rate}% da etapa anterior</span>}</span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full" style={{ background: "var(--raise)" }}>
              <div className="h-full rounded-full" style={{ width: `${Math.max((s.value / top) * 100, s.value ? 3 : 0)}%`, background: `linear-gradient(90deg, var(--brand), var(--brand-hi))`, opacity: 1 - i * 0.14 }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
