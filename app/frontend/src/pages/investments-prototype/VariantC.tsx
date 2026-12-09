// PROTOTYPE variant C: spreadsheet. Numbers first: KPI strip, allocation as a tall segmented
// bar, contributions per month next to the evolution, then a dense sortable table.
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Clock, Plus } from 'lucide-react';
import { MovementHistoryTable } from '@/components/investments/MovementHistoryTable';
import { PortfolioChart } from '@/components/investments/PortfolioChart';
import { BankLogo } from '@/components/ui/bank-logo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useMovementHistory } from '@/hooks/queries/useInvestmentQueries';
import { formatCompactNumber, formatCurrency, formatNumber, formatPercent } from '@/lib/format';
import { ASSET_KIND_LABELS, describeRate } from '@/lib/investments';
import { cn } from '@/lib/utils';
import type { InvestmentAsset } from '@/types/investments';
import { FilterRow } from './FilterRow';
import { ALL_INSTITUTIONS, allocation, type VariantProps } from './shared';

export const VARIANT_C_NAME = 'Planilha';

const SHORT_MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** Bar width cap (dataviz: <= 24px). */
const BAR_MAX_PX = 24;

type SortKey = 'name' | 'invested' | 'gross' | 'gain_percent';
const COLUMNS: { key: SortKey; label: string; numeric: boolean }[] = [
  { key: 'name', label: 'Ativo', numeric: false },
  { key: 'invested', label: 'Aportado', numeric: true },
  { key: 'gross', label: 'Valor atual', numeric: true },
  { key: 'gain_percent', label: 'Rend.', numeric: true },
];

function MonthlyContributions({ institution, period }: { institution: string | null; period: VariantProps['period'] }) {
  const history = useMovementHistory(institution, 'contribution', period);
  const monthly = history.data?.pages[0]?.monthly ?? [];
  const max = Math.max(...monthly.map((m) => m.contributed), 1);
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? monthly.length - 1;
  if (monthly.length === 0) return <p className="py-12 text-center text-sm text-muted-foreground">Sem aportes no período.</p>;
  return (
    <div>
      <div className="flex h-44 items-end gap-1 border-b border-border" role="group" aria-label="Aportes por mês">
        {monthly.map((m, i) => (
          <button
            key={m.month}
            type="button"
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onClick={() => setHover(i)}
            aria-label={`${m.month}: ${formatCurrency(m.contributed)}`}
            className={cn('flex h-full min-w-[28px] flex-1 items-end justify-center rounded-t', i === shown && 'bg-muted/60')}
          >
            <span
              className="w-full rounded-t-[4px] bg-chart-accent"
              style={{ height: `${(m.contributed / max) * 100}%`, maxWidth: BAR_MAX_PX }}
            />
          </button>
        ))}
      </div>
      <div className="mt-1 flex gap-1 text-[11px] text-muted-foreground" aria-hidden="true">
        {monthly.map((m) => (
          <span key={m.month} className="min-w-[28px] flex-1 text-center">
            {SHORT_MONTHS[Number(m.month.slice(5)) - 1]}
          </span>
        ))}
      </div>
      <p role="status" className="mt-2 text-sm">
        <span className="text-muted-foreground">
          {SHORT_MONTHS[Number(monthly[shown].month.slice(5)) - 1]} {monthly[shown].month.slice(0, 4)}
        </span>{' '}
        <span className="font-semibold">{formatCurrency(monthly[shown].contributed)}</span>{' '}
        <span className="text-muted-foreground">aportados</span>
      </p>
    </div>
  );
}

export function VariantC(props: VariantProps) {
  const { data, institution, period, onSelectAsset, onNewAsset } = props;
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'gross', desc: true });
  const parts = allocation(data);
  const rows = useMemo(() => {
    const value = (a: InvestmentAsset) => (sort.key === 'name' ? a.name : a[sort.key]);
    return [...data.assets].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      const order = typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number);
      return sort.desc ? -order : order;
    });
  }, [data.assets, sort]);
  const positive = data.totals.gain >= 0;
  const scope = institution === ALL_INSTITUTIONS ? null : institution;

  return (
    <div className="space-y-5">
      <FilterRow {...props} />

      <div className="flex flex-wrap items-stretch divide-x divide-border overflow-hidden rounded-lg border border-border bg-card text-sm max-md:divide-x-0 max-md:divide-y">
        {[
          ['Valor atual', formatCurrency(data.totals.gross), ''],
          ['Aportado', formatCurrency(data.totals.invested), ''],
          ['Rendimento', `${positive ? '+' : ''}${formatCurrency(data.totals.gain)}`, `${positive ? '+' : ''}${formatPercent(data.totals.gain_percent)}`],
          ['Líquido est.', formatCurrency(data.totals.net_estimated), 'após IR'],
        ].map(([label, value, hint]) => (
          <div key={label} className="min-w-[10rem] flex-1 px-4 py-3">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-lg font-semibold text-foreground">{value}</p>
            {hint && <p className={cn('text-xs', label === 'Rendimento' ? (positive ? 'text-success' : 'text-destructive') : 'text-muted-foreground')}>{hint}</p>}
          </div>
        ))}
        <div className="flex items-center px-4 py-3 max-md:w-full">
          <Button onClick={onNewAsset} className="max-md:w-full">
            <Plus className="mr-1 h-4 w-4" />
            Novo
          </Button>
        </div>
      </div>

      <Card className="border-none p-4 shadow-card">
        <h2 className="mb-3 text-sm font-semibold">Alocação</h2>
        <div className="flex h-7 gap-0.5" role="img" aria-label={parts.map((p) => `${p.label} ${formatPercent(p.share, 0)}`).join(', ')}>
          {parts.map((p) => (
            <div
              key={p.key}
              title={`${p.label}: ${formatCurrency(p.value)} (${formatPercent(p.share, 1)})`}
              className={cn('flex items-center rounded-[4px] px-2 text-xs font-semibold text-white', p.swatch)}
              style={{ width: `${p.share}%` }}
            >
              {p.share >= 9 && formatPercent(p.share, 0)}
            </div>
          ))}
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {parts.map((p) => (
            <li key={p.key} className="flex items-center gap-1.5">
              <span className={cn('h-2.5 w-2.5 rounded-sm', p.swatch)} aria-hidden="true" />
              {p.label} <span className="tabular-nums text-foreground">{formatCompactNumber(p.value)}</span>
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="border-none p-4 shadow-card">
          <h2 className="mb-3 text-sm font-semibold">Aportes por mês</h2>
          <MonthlyContributions institution={scope} period={period} />
        </Card>
        <Card className="border-none p-4 shadow-card">
          <h2 className="mb-3 text-sm font-semibold">Evolução</h2>
          <PortfolioChart series={data.series} heightClassName="h-44" />
        </Card>
      </div>

      <Card className="overflow-hidden border-none shadow-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] text-sm">
            <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
              <tr>
                {COLUMNS.map((col) => (
                  <th key={col.key} scope="col" className={cn('px-3 py-2 font-medium', col.numeric ? 'text-right' : 'text-left')}>
                    <button
                      type="button"
                      onClick={() => setSort((s) => ({ key: col.key, desc: s.key === col.key ? !s.desc : col.numeric }))}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      {col.label}
                      {sort.key === col.key && (sort.desc ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                    </button>
                  </th>
                ))}
                <th scope="col" className="px-3 py-2 text-left font-medium">Tipo</th>
                <th scope="col" className="px-3 py-2 text-left font-medium">Instituição</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Qtd · PM · cotação / taxa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((a) => (
                <tr key={a.id} onClick={() => onSelectAsset(a.id)} className="cursor-pointer hover:bg-muted/40">
                  <td className="px-3 py-2">
                    <span className="font-medium text-foreground">{a.name}</span>
                    {a.quote_stale && <Clock className="ml-1 inline h-3 w-3 text-warning" aria-label="cotação desatualizada" />}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(a.invested)}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatCurrency(a.gross)}</td>
                  <td className={cn('px-3 py-2 text-right tabular-nums', a.gain >= 0 ? 'text-success' : 'text-destructive')}>
                    {a.gain >= 0 ? '+' : ''}
                    {formatPercent(a.gain_percent)}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{ASSET_KIND_LABELS[a.kind]}</td>
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                      <BankLogo code={a.bank_code} size="xs" alt="" />
                      {a.bank_name}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right text-xs tabular-nums text-muted-foreground">
                    {a.quantity !== null
                      ? `${formatNumber(a.quantity, { maximumFractionDigits: 8 })} · ${formatCurrency(a.average_price ?? 0)} · ${formatCurrency(a.last_price ?? 0)}`
                      : describeRate(a.indexer, a.rate)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <MovementHistoryTable institution={scope} period={period} onSelectAsset={onSelectAsset} />
    </div>
  );
}
