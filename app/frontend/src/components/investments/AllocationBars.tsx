import { formatCurrency, formatPercent } from '@/lib/format';
import type { PortfolioOverview } from '@/types/investments';

/** Longest bar as a share of the track, leaving room for the value at its tip. */
const MAX_BAR_PERCENT = 78;

interface AllocationBarsProps {
  /** Ranked groups from the overview (the backend sorts and computes the shares). */
  allocation: PortfolioOverview['allocation'];
}

/**
 * "Investido por tipo": ranked horizontal bars in one hue (dataviz part-to-whole), each with
 * its value and share at the tip. One series, so no legend: the title names it.
 */
export function AllocationBars({ allocation }: AllocationBarsProps) {
  const max = Math.max(...allocation.map((row) => row.value), 1);
  if (allocation.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">Nada investido aqui.</p>;
  }
  return (
    <ul aria-label="Investido por tipo" className="space-y-3">
      {allocation.map((row) => (
        <li key={row.group} className="grid grid-cols-[7.5rem_1fr] items-center gap-3 text-sm">
          <span className="text-right text-muted-foreground">{row.label}</span>
          <span className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="h-5 shrink-0 rounded-r-[4px] bg-chart-accent"
              style={{ width: `${(row.value / max) * MAX_BAR_PERCENT}%` }}
            />
            <span className="whitespace-nowrap tabular-nums text-foreground">
              {formatCurrency(row.value)} <span className="text-muted-foreground">· {formatPercent(row.share, 0)}</span>
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
