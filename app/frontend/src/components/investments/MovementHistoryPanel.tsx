import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, History } from 'lucide-react';
import { BankLogo } from '@/components/ui/bank-logo';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { useMovementHistory } from '@/hooks/queries/useInvestmentQueries';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { MOVEMENT_KIND_LABELS } from '@/lib/investments';
import { cn } from '@/lib/utils';
import type { MovementFilter, MovementHistoryItem, PortfolioPeriod } from '@/types/investments';

const FILTER_OPTIONS: { value: MovementFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'contribution', label: 'Aportes' },
  { value: 'redemption', label: 'Resgates' },
];

interface MovementHistoryPanelProps {
  /** Same filters as the rest of the page (filter row above). */
  institution: string | null;
  period: PortfolioPeriod;
  onSelectAsset: (assetId: number) => void;
  className?: string;
}

function signed(m: MovementHistoryItem): string {
  return `${m.kind === 'contribution' ? '+' : '−'}${formatCurrency(m.amount)}`;
}

function Row({ movement: m, onSelectAsset }: { movement: MovementHistoryItem; onSelectAsset: (id: number) => void }) {
  const contribution = m.kind === 'contribution';
  const Icon = contribution ? ArrowDownLeft : ArrowUpRight;
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelectAsset(m.asset_id)}
        aria-label={`${m.asset_name}: ${MOVEMENT_KIND_LABELS[m.kind].toLowerCase()} de ${formatCurrency(m.amount)} em ${formatDate(m.date)}`}
        className="flex min-h-[52px] w-full items-start gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
      >
        <span
          className={cn(
            'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
            contribution ? 'bg-success/10 text-success' : 'bg-destructive/10 text-destructive',
          )}
          aria-hidden="true"
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">{m.asset_name}</span>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <span className="tabular-nums">{formatDate(m.date)}</span>
            <span aria-hidden="true">·</span>
            <BankLogo code={m.bank_code} size="xs" alt="" />
            <span className="truncate">{m.bank_name}</span>
          </span>
          {m.quantity !== null && m.unit_price !== null && (
            <span className="block text-xs tabular-nums text-muted-foreground">
              {formatNumber(m.quantity, { maximumFractionDigits: 8 })} × {formatCurrency(m.unit_price)}
            </span>
          )}
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-sm font-semibold tabular-nums text-foreground">{signed(m)}</span>
          <span className="text-xs text-muted-foreground">{MOVEMENT_KIND_LABELS[m.kind]}</span>
        </span>
      </button>
    </li>
  );
}

/**
 * History of every contribution and redemption of the filtered portfolio, newest first, as
 * a compact list for the side column. Totals come from the backend for the whole filter,
 * not only the loaded page; a row opens its asset.
 */
export function MovementHistoryPanel({ institution, period, onSelectAsset, className }: MovementHistoryPanelProps) {
  const [kind, setKind] = useState<MovementFilter>('all');
  const history = useMovementHistory(institution, kind, period);
  const pages = history.data?.pages ?? [];
  const items = pages.flatMap((page) => page.items);
  const totals = pages[0]?.totals;

  return (
    <section aria-labelledby="movement-history-title" className={cn('flex flex-col', className)}>
      <div className="space-y-3 border-b border-border p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="movement-history-title" className="flex items-center gap-2 text-lg font-semibold text-foreground">
            <History className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            Histórico de aportes
          </h2>
          {totals && (
            <span className="text-xs text-muted-foreground">
              {totals.count} {totals.count === 1 ? 'movimento' : 'movimentos'}
            </span>
          )}
        </div>
        <SegmentedControl options={FILTER_OPTIONS} value={kind} onChange={setKind} aria-label="Tipo de movimento" size="compact" fill />
      </div>

      <div className={cn('min-h-0 flex-1 overflow-y-auto', history.isPlaceholderData && 'opacity-60')}>
        {history.isLoading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Carregando…</p>
        ) : items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">Nenhum movimento no período.</p>
        ) : (
          <ul aria-label="Histórico de aportes e resgates" className="divide-y divide-border">
            {items.map((m) => (
              <Row key={m.id} movement={m} onSelectAsset={onSelectAsset} />
            ))}
          </ul>
        )}
        {history.hasNextPage && (
          <div className="flex justify-center p-3">
            <Button variant="outline" size="sm" onClick={() => history.fetchNextPage()} disabled={history.isFetchingNextPage}>
              {history.isFetchingNextPage ? 'Carregando…' : 'Carregar mais'}
            </Button>
          </div>
        )}
      </div>

      {totals && (
        <dl className="grid grid-cols-3 gap-2 border-t border-border bg-muted/40 p-4 text-xs">
          <div>
            <dt className="text-muted-foreground">Total aportado</dt>
            <dd className="font-semibold tabular-nums text-foreground">{formatCurrency(totals.contributed)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Total resgatado</dt>
            <dd className="font-semibold tabular-nums text-foreground">{formatCurrency(totals.redeemed)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Líquido</dt>
            <dd className="font-semibold tabular-nums text-foreground">{formatCurrency(totals.net)}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}
