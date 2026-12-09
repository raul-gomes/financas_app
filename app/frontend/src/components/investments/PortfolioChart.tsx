import { useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react';
import * as d3 from '@/lib/d3';
import { formatCompactNumber, formatCurrency, formatDate } from '@/lib/format';
import type { PortfolioPoint } from '@/types/investments';

/** Drawing box of the SVG (it stretches to the card width; strokes keep their size). */
const VIEW_WIDTH = 600;
const VIEW_HEIGHT = 200;
/** Breathing room above the highest value and below the lowest (share of the range). */
const Y_PADDING = 0.08;
/** End marker radius (>= 4, dataviz mark spec) and its surface ring. */
const MARKER_RADIUS = 4;
const MARKER_RING = 2;

interface PortfolioChartProps {
  /** Daily points, oldest first (from the overview endpoint). */
  series: readonly PortfolioPoint[];
  /** Plot height class (the variants use different heights). */
  heightClassName?: string;
}

/** Last point of each month (the table view of the chart; a daily table would be unreadable). */
function monthEnds(series: readonly PortfolioPoint[]): PortfolioPoint[] {
  const byMonth = new Map<string, PortfolioPoint>();
  for (const point of series) byMonth.set(point.date.slice(0, 7), point);
  return [...byMonth.values()];
}

/**
 * Portfolio evolution in the dataviz "emphasis" form: current gross value in the accent hue
 * (2px line + 10% area wash), amount invested in the de-emphasis gray (2px solid line).
 * A crosshair snaps to the nearest day on hover, touch or arrow keys, and the readout below
 * lists both series; a month-end table is the colour-free twin of the chart.
 */
export function PortfolioChart({ series, heightClassName = 'h-48 md:h-56' }: PortfolioChartProps) {
  const [selected, setSelected] = useState<number | null>(null);
  const index = Math.min(selected ?? series.length - 1, series.length - 1);

  const geometry = useMemo(() => {
    if (series.length === 0) return null;
    const values = series.flatMap((p) => [p.gross, p.invested]);
    const low = d3.min(values) ?? 0;
    const high = d3.max(values) ?? 0;
    const pad = (high - low || high || 1) * Y_PADDING;
    const x = d3.scaleLinear().domain([0, Math.max(1, series.length - 1)]).range([0, VIEW_WIDTH]);
    const y = d3.scaleLinear().domain([Math.max(0, low - pad), high + pad]).nice(4).range([VIEW_HEIGHT, 0]);
    const points = [...series];
    return {
      area: d3.area<PortfolioPoint>().x((_, i) => x(i)).y0(VIEW_HEIGHT).y1((p) => y(p.gross))(points) ?? '',
      gross: d3.line<PortfolioPoint>().x((_, i) => x(i)).y((p) => y(p.gross))(points) ?? '',
      invested: d3.line<PortfolioPoint>().x((_, i) => x(i)).y((p) => y(p.invested))(points) ?? '',
      ticks: y.ticks(4),
      x,
      y,
    };
  }, [series]);

  if (!geometry || series.length === 0) {
    return <p className="py-12 text-center text-sm text-muted-foreground">Sem dados no período.</p>;
  }

  const point = series[index];
  const markerX = geometry.x(index);
  const gain = point.gross - point.invested;
  const yPercent = (value: number) => `${(geometry.y(value) / VIEW_HEIGHT) * 100}%`;
  const xPercent = `${(markerX / VIEW_WIDTH) * 100}%`;

  function pick(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    setSelected(Math.round(ratio * (series.length - 1)));
  }

  function step(event: KeyboardEvent<SVGSVGElement>) {
    const delta = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (delta === 0) return;
    event.preventDefault();
    setSelected(Math.min(series.length - 1, Math.max(0, index + delta)));
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded bg-chart-accent" />
          Valor atual
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded bg-chart-muted" />
          Aportado
        </span>
      </div>

      <div className="relative mt-2 flex gap-2">
        <div aria-hidden="true" className={`relative w-10 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground ${heightClassName}`}>
          {geometry.ticks.map((tick) => (
            <span key={tick} className="absolute right-0 -translate-y-1/2" style={{ top: yPercent(tick) }}>
              {formatCompactNumber(tick)}
            </span>
          ))}
        </div>
        <div className={`relative min-w-0 flex-1 ${heightClassName}`}>
          <svg
            role="img"
            aria-label={`Evolução da carteira de ${formatDate(series[0].date)} a ${formatDate(series[series.length - 1].date)}. Use as setas para ler cada dia.`}
            tabIndex={0}
            viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full touch-pan-y overflow-visible rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onPointerMove={pick}
            onPointerDown={pick}
            onKeyDown={step}
          >
            {geometry.ticks.map((tick) => (
              <line
                key={tick}
                x1={0}
                x2={VIEW_WIDTH}
                y1={geometry.y(tick)}
                y2={geometry.y(tick)}
                className="stroke-border"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            <path data-testid="gross-area" d={geometry.area} className="fill-chart-accent/10" />
            <path
              data-testid="invested-line"
              d={geometry.invested}
              className="fill-none stroke-chart-muted"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={geometry.gross}
              className="fill-none stroke-chart-accent"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1={markerX}
              x2={markerX}
              y1={0}
              y2={VIEW_HEIGHT}
              className="stroke-muted-foreground/40"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {/* Markers in HTML so they stay round on the stretched SVG; 2px ring in the surface colour. */}
          {[
            { value: point.invested, className: 'bg-chart-muted' },
            { value: point.gross, className: 'bg-chart-accent' },
          ].map((marker) => (
            <span
              key={marker.className}
              aria-hidden="true"
              className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full ${marker.className}`}
              style={{
                left: xPercent,
                top: yPercent(marker.value),
                width: MARKER_RADIUS * 2,
                height: MARKER_RADIUS * 2,
                boxShadow: `0 0 0 ${MARKER_RING}px hsl(var(--card))`,
              }}
            />
          ))}
        </div>
      </div>
      <div aria-hidden="true" className="ml-12 mt-1 flex justify-between text-[11px] tabular-nums text-muted-foreground">
        <span>{formatDate(series[0].date)}</span>
        <span>{formatDate(series[series.length - 1].date)}</span>
      </div>

      <p role="status" className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
        <span className="text-muted-foreground">{formatDate(point.date)}</span>
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-3 rounded bg-chart-accent" aria-hidden="true" />
          <span className="font-semibold text-foreground">{formatCurrency(point.gross)}</span>
          <span className="text-muted-foreground">valor</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-3 rounded bg-chart-muted" aria-hidden="true" />
          <span className="font-semibold text-foreground">{formatCurrency(point.invested)}</span>
          <span className="text-muted-foreground">aportado</span>
        </span>
        <span className={gain >= 0 ? 'text-success' : 'text-destructive'}>
          {gain >= 0 ? '+' : ''}
          {formatCurrency(gain)}
        </span>
      </p>

      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">Ver como tabela</summary>
        <table className="mt-2 w-full text-xs tabular-nums">
          <thead className="text-left text-muted-foreground">
            <tr>
              <th scope="col" className="py-1 font-medium">Fechamento do mês</th>
              <th scope="col" className="py-1 text-right font-medium">Aportado</th>
              <th scope="col" className="py-1 text-right font-medium">Valor atual</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {monthEnds(series).map((p) => (
              <tr key={p.date}>
                <td className="py-1">{formatDate(p.date)}</td>
                <td className="py-1 text-right">{formatCurrency(p.invested)}</td>
                <td className="py-1 text-right">{formatCurrency(p.gross)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
