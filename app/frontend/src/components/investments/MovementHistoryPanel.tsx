import { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Plus } from 'lucide-react';
import { BalanceSummary } from '@/components/dashboards/BalanceSummary';
import { Badge } from '@/components/ui/badge';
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
  onNewAsset: () => void;
}

function Row({ movement: m, onSelectAsset }: { movement: MovementHistoryItem; onSelectAsset: (id: number) => void }) {
  const contribution = m.kind === 'contribution';
  const Icon = contribution ? ArrowUpRight : ArrowDownRight;
  const tone = contribution ? 'text-success' : 'text-destructive';
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelectAsset(m.asset_id)}
        aria-label={`${m.asset_name}: ${MOVEMENT_KIND_LABELS[m.kind].toLowerCase()} de ${formatCurrency(m.amount)} em ${formatDate(m.date)}`}
        className="w-full rounded-lg border border-border bg-card p-4 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
      >
        <span className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className={cn('shrink-0 rounded-lg p-2', contribution ? 'bg-success/10' : 'bg-destructive/10', tone)}
          >
            <Icon className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2">
              <span className="truncate font-medium text-foreground">{m.asset_name}</span>
              <span className={cn('shrink-0 text-lg font-semibold tabular-nums', tone)}>{formatCurrency(m.amount)}</span>
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="outline" className="shrink-0">
                {formatDate(m.date)}
              </Badge>
              <span className="shrink-0" title={m.bank_name}>
                <BankLogo code={m.bank_code} size="xs" alt={m.bank_name} />
              </span>
              <span className="truncate">
                • {MOVEMENT_KIND_LABELS[m.kind]}
                {m.quantity !== null && m.unit_price !== null &&
                  ` · ${formatNumber(m.quantity, { maximumFractionDigits: 8 })} × ${formatCurrency(m.unit_price)}`}
              </span>
            </span>
          </span>
        </span>
      </button>
    </li>
  );
}

/**
 * Side panel of the investments page, in the same shape as the Extrato Financeiro panel of
 * the financial page: contributed/redeemed cards and the net line on top (totals of the whole
 * filter, from the backend), then the title with the kind filter and "Novo", then the list.
 */
export function MovementHistoryPanel({ institution, period, onSelectAsset, onNewAsset }: MovementHistoryPanelProps) {
  const [kind, setKind] = useState<MovementFilter>('all');
  const history = useMovementHistory(institution, kind, period);
  const pages = history.data?.pages ?? [];
  const items = pages.flatMap((page) => page.items);
  const totals = pages[0]?.totals;

  return (
    <section aria-labelledby="movement-history-title" className="flex h-full min-h-0 flex-col p-6">
      <BalanceSummary
        inLabel="Aportado"
        inValue={totals?.contributed ?? 0}
        outLabel="Resgatado"
        outValue={totals?.redeemed ?? 0}
        balanceLabel="Líquido no período"
        balance={totals?.net ?? 0}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="movement-history-title" className="text-lg font-semibold text-foreground">
            Histórico de aportes
          </h2>
          {totals && (
            <p className="text-xs text-muted-foreground">
              {totals.count} {totals.count === 1 ? 'movimento' : 'movimentos'}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <SegmentedControl options={FILTER_OPTIONS} value={kind} onChange={setKind} aria-label="Tipo de movimento" size="compact" />
          <Button onClick={onNewAsset} size="sm" className="bg-gradient-primary hover:opacity-90">
            <Plus className="mr-1 h-4 w-4" />
            Novo
          </Button>
        </div>
      </div>

      <div className={cn('mt-3 min-h-0 flex-1 overflow-y-auto', history.isPlaceholderData && 'opacity-60')}>
        {history.isLoading ? (
          <p role="status" className="text-sm text-muted-foreground">
            Carregando movimentos...
          </p>
        ) : items.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Nenhum movimento no período.</p>
        ) : (
          <ul aria-label="Histórico de aportes e resgates" className="space-y-2">
            {items.map((m) => (
              <Row key={m.id} movement={m} onSelectAsset={onSelectAsset} />
            ))}
          </ul>
        )}
        {history.hasNextPage && (
          <div className="flex justify-center p-3">
            <Button variant="outline" size="sm" onClick={() => history.fetchNextPage()} disabled={history.isFetchingNextPage}>
              {history.isFetchingNextPage ? 'Carregando...' : 'Carregar mais'}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
