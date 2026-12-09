import { useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react';
import * as d3 from '@/lib/d3';
import { formatCompactNumber, formatCurrency, formatDate } from '@/lib/format';
import type { PortfolioPoint } from '@/types/investments';

/** Drawing box of the SVG (it stretches to the card width; strokes keep their size). */
const VIEW_WIDTH = 600;
const VIEW_HEIGHT = 200;
/** Breathing room above the highest value and below the lowest (share of the range). */
const Y_PADDING = 0.08;

interface PortfolioChartProps {
  /** Daily points, oldest first (from the overview endpoint). */
  series: readonly PortfolioPoint[];
}

/**
 * Portfolio evolution: current gross value (area) against the amount invested (dashed line).
 * Hover, touch or the arrow keys pick a day, read below the chart (defaults to the last day).
 */
export function PortfolioChart({ series }: PortfolioChartProps) {
  const [selected, setSelected] = useState<number | null>(null);
  const index = Math.min(selected ?? series.length - 1, series.length - 1);

  const paths = useMemo(() => {
    if (series.length === 0) return null;
    const values = series.flatMap((p) => [p.gross, p.invested]);
    const low = d3.min(values) ?? 0;
    const high = d3.max(values) ?? 0;
    const pad = (high - low || high || 1) * Y_PADDING;
    const x = d3.scaleLinear().domain([0, Math.max(1, series.length - 1)]).range([0, VIEW_WIDTH]);
    const y = d3.scaleLinear().domain([Math.max(0, low - pad), high + pad]).range([VIEW_HEIGHT, 0]);
    const grossLine = d3.line<PortfolioPoint>().x((_, i) => x(i)).y((p) => y(p.gross));
    const grossArea = d3
      .area<PortfolioPoint>()
      .x((_, i) => x(i))
      .y0(VIEW_HEIGHT)
      .y1((p) => y(p.gross));
    const investedLine = d3.line<PortfolioPoint>().x((_, i) => x(i)).y((p) => y(p.invested));
    return {
      area: grossArea([...series]) ?? '',
      gross: grossLine([...series]) ?? '',
      invested: investedLine([...series]) ?? '',
      x,
      y,
      top: y.domain()[1],
      bottom: y.domain()[0],
    };
  }, [series]);

  if (!paths || series.length === 0) {
    return <p className="py-12 text-center text-sm text-muted-foreground">Sem dados no período.</p>;
  }

  const point = series[index];
  const markerX = paths.x(index);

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

  const gain = point.gross - point.invested;

  return (
    <div>
      <div className="relative">
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 flex flex-col justify-between text-[11px] text-muted-foreground">
          <span>{formatCompactNumber(paths.top)}</span>
          <span>{formatCompactNumber(paths.bottom)}</span>
        </div>
        <svg
          role="img"
          aria-label={`Evolução da carteira de ${formatDate(series[0].date)} a ${formatDate(series[series.length - 1].date)}. Use as setas para ler cada dia.`}
          tabIndex={0}
          viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
          preserveAspectRatio="none"
          className="ml-10 block h-48 w-[calc(100%-2.5rem)] touch-pan-y rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-56"
          onPointerMove={pick}
          onPointerDown={pick}
          onKeyDown={step}
        >
          <path data-testid="gross-area" d={paths.area} className="fill-primary/10" />
          <path d={paths.gross} className="fill-none stroke-primary" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          <path
            data-testid="invested-line"
            d={paths.invested}
            className="fill-none stroke-muted-foreground"
            strokeWidth={1.5}
            strokeDasharray="6 4"
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1={markerX}
            x2={markerX}
            y1={0}
            y2={VIEW_HEIGHT}
            className="stroke-border"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>
      <div aria-hidden="true" className="ml-10 mt-1 flex justify-between text-[11px] text-muted-foreground">
        <span>{formatDate(series[0].date)}</span>
        <span>{formatDate(series[series.length - 1].date)}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded bg-primary" />
          Valor atual
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-4 border-t-2 border-dashed border-muted-foreground" />
          Aportado
        </span>
      </div>
      <p role="status" className="mt-2 text-sm text-foreground">
        <span className="font-semibold">{formatDate(point.date)}</span>
        {' · '}
        <span className="text-primary">Valor {formatCurrency(point.gross)}</span>
        {' · '}
        <span className="text-muted-foreground">Aportado {formatCurrency(point.invested)}</span>
        {' · '}
        <span className={gain >= 0 ? 'text-success' : 'text-destructive'}>
          {gain >= 0 ? '+' : ''}
          {formatCurrency(gain)}
        </span>
      </p>
    </div>
  );
}
