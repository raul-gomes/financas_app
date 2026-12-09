import { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Plus, Scale, type LucideIcon } from 'lucide-react';
import { AnimatedNumber } from '@/components/AnimatedNumber';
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

/** Card tints and icon strength of the KPI cards of the page (and of the financial page). */
const TOTAL_STYLES = {
  success: { card: 'bg-success/10', icon: 'text-success/70' },
  destructive: { card: 'bg-destructive/10', icon: 'text-destructive/70' },
  primary: { card: 'bg-primary/10', icon: 'text-primary/70' },
} as const;

function TotalCard({
  label,
  value,
  icon: Icon,
  tone,
  index,
}: {
  label: string;
  value: number;
  icon: LucideIcon;
  tone: keyof typeof TOTAL_STYLES;
  index: number;
}) {
  const styles = TOTAL_STYLES[tone];
  return (
    <li className={cn('rounded-lg p-3 shadow-card', styles.card)}>
      <div className="flex items-start justify-between gap-1">
        <p className="text-xs text-muted-foreground">{label}</p>
        <Icon className={cn('h-4 w-4 shrink-0', styles.icon)} aria-hidden="true" />
      </div>
      <span className="mt-1 block text-base font-bold tabular-nums text-foreground sm:text-lg">
        <AnimatedNumber value={value} withDelay={100 + index * 150} />
      </span>
    </li>
  );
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
 * Side panel of the investments page, shaped like the Extrato Financeiro panel of the financial
 * page: three total cards on top (contributed, redeemed, net; totals of the whole filter, from
 * the backend), then the title with the kind filter and "Novo", then the list.
 */
export function MovementHistoryPanel({ institution, period, onSelectAsset, onNewAsset }: MovementHistoryPanelProps) {
  const [kind, setKind] = useState<MovementFilter>('all');
  const history = useMovementHistory(institution, kind, period);
  const pages = history.data?.pages ?? [];
  const items = pages.flatMap((page) => page.items);
  const totals = pages[0]?.totals;

  return (
    <section aria-labelledby="movement-history-title" className="flex h-full min-h-0 flex-col p-6">
      <ul aria-label="Totais do histórico" className="mb-4 grid grid-cols-3 gap-2 sm:gap-3">
        <TotalCard index={0} label="Total aportado" value={totals?.contributed ?? 0} icon={ArrowUpRight} tone="success" />
        <TotalCard index={1} label="Total resgatado" value={totals?.redeemed ?? 0} icon={ArrowDownRight} tone="destructive" />
        <TotalCard index={2} label="Líquido" value={totals?.net ?? 0} icon={Scale} tone="primary" />
      </ul>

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
