import { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Plus, Scale, Wallet, type LucideIcon } from 'lucide-react';
import { AnimatedNumber } from '@/components/AnimatedNumber';
import { Badge } from '@/components/ui/badge';
import { BankLogo } from '@/components/ui/bank-logo';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { useMovementHistory } from '@/hooks/queries/useInvestmentQueries';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { HISTORY_KIND_LABELS, MONEY_SOURCE_LABELS } from '@/lib/investments';
import { cn } from '@/lib/utils';
import type { HistoryKind, MovementFilter, MovementHistoryItem, PortfolioPeriod } from '@/types/investments';

const FILTER_OPTIONS: { value: MovementFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'contribution', label: 'Aportes' },
  { value: 'redemption', label: 'Resgates' },
  { value: 'cash', label: 'Caixa' },
];

/** Money into the portfolio/cash reads as "in" (success); out of a position or the cash as "out". */
const KIND_STYLE: Record<HistoryKind, { icon: LucideIcon; tone: 'success' | 'destructive' | 'primary' }> = {
  contribution: { icon: ArrowUpRight, tone: 'success' },
  deposit: { icon: ArrowUpRight, tone: 'success' },
  redemption: { icon: ArrowDownRight, tone: 'destructive' },
  maturity: { icon: ArrowDownRight, tone: 'destructive' },
  withdrawal: { icon: ArrowDownRight, tone: 'destructive' },
  adjustment: { icon: Scale, tone: 'primary' },
};

const TONE_CLASSES = {
  success: { box: 'bg-success/10 text-success', text: 'text-success' },
  destructive: { box: 'bg-destructive/10 text-destructive', text: 'text-destructive' },
  primary: { box: 'bg-primary/10 text-primary', text: 'text-primary' },
} as const;

interface MovementHistoryPanelProps {
  /** Same filters as the rest of the page (filter row above). */
  institution: string | null;
  period: PortfolioPeriod;
  onSelectAsset: (assetId: number) => void;
  onNewAsset: () => void;
  /** Current cash (not limited to the period: it is a balance). */
  cashTotal: number;
  /** Opens the cash breakdown, bank by bank. */
  onOpenCash: () => void;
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
  hint,
  icon: Icon,
  tone,
  index,
  onClick,
}: {
  label: string;
  value: number;
  hint: string;
  icon: LucideIcon;
  tone: keyof typeof TOTAL_STYLES;
  index: number;
  onClick?: () => void;
}) {
  const styles = TOTAL_STYLES[tone];
  const body = (
    <>
      <span className="flex items-start justify-between gap-1">
        <span className="text-xs text-muted-foreground">{label}</span>
        <Icon className={cn('h-5 w-5 shrink-0', styles.icon)} aria-hidden="true" />
      </span>
      <span className="mt-1 block text-lg font-bold tabular-nums text-foreground">
        <AnimatedNumber value={value} withDelay={100 + index * 150} />
      </span>
      <span className="block text-xs text-muted-foreground">{hint}</span>
    </>
  );
  return (
    <li className={cn('rounded-lg shadow-card', styles.card)}>
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          aria-label={`${label}: ver por instituição`}
          className="block w-full rounded-lg p-4 text-left transition-all hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {body}
        </button>
      ) : (
        <div className="p-4">{body}</div>
      )}
    </li>
  );
}

function Row({
  movement: m,
  onSelectAsset,
  onOpenCash,
}: {
  movement: MovementHistoryItem;
  onSelectAsset: (id: number) => void;
  onOpenCash: () => void;
}) {
  const style = KIND_STYLE[m.kind];
  const tone = TONE_CLASSES[style.tone];
  const Icon = style.icon;
  const title = m.asset_name ?? `Caixa · ${m.bank_name}`;
  const details = [
    HISTORY_KIND_LABELS[m.kind],
    m.kind === 'contribution' && m.source ? `com ${MONEY_SOURCE_LABELS[m.source].toLowerCase()}` : null,
    m.quantity !== null && m.unit_price !== null
      ? `${formatNumber(m.quantity, { maximumFractionDigits: 8 })} × ${formatCurrency(m.unit_price)}`
      : null,
  ].filter(Boolean);
  return (
    <li>
      <button
        type="button"
        onClick={() => (m.asset_id !== null ? onSelectAsset(m.asset_id) : onOpenCash())}
        aria-label={`${title}: ${HISTORY_KIND_LABELS[m.kind].toLowerCase()} de ${formatCurrency(m.amount)} em ${formatDate(m.date)}`}
        className="w-full rounded-lg border border-border bg-card p-4 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
      >
        <span className="flex items-start gap-3">
          <span aria-hidden="true" className={cn('shrink-0 rounded-lg p-2', tone.box)}>
            <Icon className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2">
              <span className="truncate font-medium text-foreground">{title}</span>
              <span className={cn('shrink-0 text-lg font-semibold tabular-nums', tone.text)}>{formatCurrency(m.amount)}</span>
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="outline" className="shrink-0">
                {formatDate(m.date)}
              </Badge>
              <span className="shrink-0" title={m.bank_name}>
                <BankLogo code={m.bank_code} size="xs" alt={m.bank_name} />
              </span>
              <span className="truncate">• {details.join(' · ')}</span>
            </span>
          </span>
        </span>
      </button>
    </li>
  );
}

/**
 * Side panel of the investments page, shaped like the Extrato Financeiro panel of the financial
 * page: two cards on top, "Aportes" (contributed in the filter) and "Caixa" (current balance,
 * opens the bank by bank breakdown), then the title with the kind filter and "Novo", then the
 * list of contributions, redemptions (manual and at maturity) and cash movements.
 */
export function MovementHistoryPanel({ institution, period, onSelectAsset, onNewAsset, cashTotal, onOpenCash }: MovementHistoryPanelProps) {
  const [kind, setKind] = useState<MovementFilter>('all');
  const history = useMovementHistory(institution, kind, period);
  const pages = history.data?.pages ?? [];
  const items = pages.flatMap((page) => page.items);
  const totals = pages[0]?.totals;

  return (
    <section aria-labelledby="movement-history-title" className="flex h-full min-h-0 flex-col p-6">
      <ul aria-label="Totais do histórico" className="mb-4 grid grid-cols-2 gap-3">
        <TotalCard index={0} label="Aportes" value={totals?.contributed ?? 0} hint="Aportado no período" icon={ArrowUpRight} tone="success" />
        <TotalCard index={1} label="Caixa" value={cashTotal} hint="Toque para ver por banco" icon={Wallet} tone="primary" onClick={onOpenCash} />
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
              <Row key={m.key} movement={m} onSelectAsset={onSelectAsset} onOpenCash={onOpenCash} />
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
