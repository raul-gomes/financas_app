import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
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

interface MovementHistoryTableProps {
  /** Same filters as the rest of the page (filter row above). */
  institution: string | null;
  period: PortfolioPeriod;
  onSelectAsset: (assetId: number) => void;
}

function KindLabel({ kind }: { kind: MovementHistoryItem['kind'] }) {
  const contribution = kind === 'contribution';
  const Icon = contribution ? ArrowDownLeft : ArrowUpRight;
  return (
    <span className="inline-flex items-center gap-1 text-foreground">
      <Icon className={cn('h-3.5 w-3.5', contribution ? 'text-success' : 'text-destructive')} aria-hidden="true" />
      {MOVEMENT_KIND_LABELS[kind]}
    </span>
  );
}

function units(m: MovementHistoryItem): string {
  if (m.quantity === null || m.unit_price === null) return '—';
  return `${formatNumber(m.quantity, { maximumFractionDigits: 8 })} × ${formatCurrency(m.unit_price)}`;
}

function signed(m: MovementHistoryItem): string {
  return `${m.kind === 'contribution' ? '+' : '−'}${formatCurrency(m.amount)}`;
}

/**
 * History of every contribution and redemption of the filtered portfolio, newest first.
 * Totals come from the backend for the whole filter, not the loaded page. Table on desktop,
 * stacked rows on mobile; a row opens its asset.
 */
export function MovementHistoryTable({ institution, period, onSelectAsset }: MovementHistoryTableProps) {
  const [kind, setKind] = useState<MovementFilter>('all');
  const history = useMovementHistory(institution, kind, period);
  const pages = history.data?.pages ?? [];
  const items = pages.flatMap((page) => page.items);
  const totals = pages[0]?.totals;

  return (
    <section aria-labelledby="movement-history-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="movement-history-title" className="text-base font-semibold text-foreground">
            Histórico de aportes
          </h3>
          {totals && (
            <p className="text-sm text-muted-foreground">
              {totals.count} {totals.count === 1 ? 'movimento' : 'movimentos'}
            </p>
          )}
        </div>
        <SegmentedControl options={FILTER_OPTIONS} value={kind} onChange={setKind} aria-label="Tipo de movimento" size="compact" />
      </div>

      {history.isLoading ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Carregando…</p>
      ) : items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
          Nenhum movimento no período.
        </p>
      ) : (
        <div className={cn('overflow-hidden rounded-lg border border-border bg-card', history.isPlaceholderData && 'opacity-60')}>
          <table aria-label="Histórico de aportes e resgates" className="w-full text-sm">
            <thead className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground max-md:sr-only">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Data</th>
                <th scope="col" className="px-3 py-2 font-medium">Investimento</th>
                <th scope="col" className="px-3 py-2 font-medium">Instituição</th>
                <th scope="col" className="px-3 py-2 font-medium">Tipo</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Quantidade × preço</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Valor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((m) => (
                <tr key={m.id} className="max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:px-3 max-md:py-2.5">
                  <td className="px-3 py-2.5 tabular-nums text-muted-foreground max-md:order-2 max-md:p-0 max-md:text-xs">
                    {formatDate(m.date)}
                  </td>
                  <td className="px-3 py-2.5 max-md:order-1 max-md:w-full max-md:p-0">
                    <button
                      type="button"
                      onClick={() => onSelectAsset(m.asset_id)}
                      className="text-left font-medium text-foreground hover:underline focus-visible:underline focus-visible:outline-none"
                    >
                      {m.asset_name}
                      {m.ticker && m.asset_kind !== 'tesouro' && (
                        <span className="ml-1 text-xs font-normal text-muted-foreground">{m.ticker}</span>
                      )}
                    </button>
                  </td>
                  <td className="px-3 py-2.5 max-md:order-3 max-md:p-0 max-md:text-xs">
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                      <BankLogo code={m.bank_code} size="xs" alt="" />
                      {m.bank_name}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 max-md:order-4 max-md:p-0 max-md:text-xs">
                    <KindLabel kind={m.kind} />
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground max-md:hidden">{units(m)}</td>
                  <td className="px-3 py-2.5 text-right font-medium tabular-nums text-foreground max-md:order-5 max-md:ml-auto max-md:p-0">
                    {signed(m)}
                  </td>
                </tr>
              ))}
            </tbody>
            {totals && (
              <tfoot className="border-t border-border bg-muted/40 text-sm">
                <tr className="max-md:flex max-md:flex-col max-md:gap-1 max-md:px-3 max-md:py-2">
                  <td colSpan={6} className="px-3 py-2.5 max-md:p-0">
                    <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 tabular-nums">
                      <span>
                        <span className="text-muted-foreground">Total aportado </span>
                        <span className="font-semibold text-foreground">{formatCurrency(totals.contributed)}</span>
                      </span>
                      <span>
                        <span className="text-muted-foreground">Total resgatado </span>
                        <span className="font-semibold text-foreground">{formatCurrency(totals.redeemed)}</span>
                      </span>
                      <span>
                        <span className="text-muted-foreground">Líquido </span>
                        <span className="font-semibold text-foreground">{formatCurrency(totals.net)}</span>
                      </span>
                    </div>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {history.hasNextPage && (
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => history.fetchNextPage()} disabled={history.isFetchingNextPage}>
            {history.isFetchingNextPage ? 'Carregando…' : 'Carregar mais'}
          </Button>
        </div>
      )}
    </section>
  );
}
