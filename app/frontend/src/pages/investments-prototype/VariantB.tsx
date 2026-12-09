// PROTOTYPE variant B: hero figure + institutions as a meter list on the side (the list IS the
// institution filter); the main column has the chart and Ativos/Aportes tabs.
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { AssetList } from '@/components/investments/AssetList';
import { MovementHistoryTable } from '@/components/investments/MovementHistoryTable';
import { PortfolioChart } from '@/components/investments/PortfolioChart';
import { BankLogo } from '@/components/ui/bank-logo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ChipGroup } from '@/components/ui/chip-group';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { formatCurrency, formatPercent } from '@/lib/format';
import { PERIOD_LABELS } from '@/lib/investments';
import { cn } from '@/lib/utils';
import { PORTFOLIO_PERIODS } from '@/schemas/investments';
import { ALL_INSTITUTIONS, type VariantProps } from './shared';

export const VARIANT_B_NAME = 'Destaque + instituições ao lado';

const TABS = [
  { value: 'assets', label: 'Ativos' },
  { value: 'movements', label: 'Aportes e resgates' },
] as const;

export function VariantB({ data, institution, setInstitution, period, setPeriod, onSelectAsset, onNewAsset }: VariantProps) {
  const [tab, setTab] = useState<(typeof TABS)[number]['value']>('assets');
  const positive = data.totals.gain >= 0;
  const allTotal = data.institutions.reduce((s, i) => s + i.gross, 0) || 1;
  const meters = [{ bank_code: ALL_INSTITUTIONS, bank_name: 'Todas as instituições', gross: allTotal }, ...[...data.institutions].sort((a, b) => b.gross - a.gross)];

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
      <aside className="space-y-6 lg:sticky lg:top-6 lg:self-start">
        <div>
          <p className="text-sm text-muted-foreground">Patrimônio {institution === ALL_INSTITUTIONS ? 'total' : 'na instituição'}</p>
          <p className="mt-1 text-5xl font-semibold tracking-tight text-foreground">{formatCurrency(data.totals.gross)}</p>
          <p className={cn('mt-2 text-sm font-medium', positive ? 'text-success' : 'text-destructive')}>
            {positive ? '▲ +' : '▼ '}
            {formatCurrency(data.totals.gain)} ({formatPercent(data.totals.gain_percent)})
            <span className="font-normal text-muted-foreground"> sobre o aportado</span>
          </p>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Aportado</dt>
              <dd className="font-medium tabular-nums">{formatCurrency(data.totals.invested)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Líquido estimado</dt>
              <dd className="font-medium tabular-nums">{formatCurrency(data.totals.net_estimated)}</dd>
            </div>
          </dl>
          <Button onClick={onNewAsset} className="mt-4 w-full">
            <Plus className="mr-1 h-4 w-4" />
            Novo investimento
          </Button>
        </div>

        <div>
          <h2 className="mb-2 text-sm font-semibold text-foreground">Onde está</h2>
          <ul role="radiogroup" aria-label="Filtrar por instituição" className="space-y-1">
            {meters.map((m) => {
              const active = institution === m.bank_code;
              const share = (m.gross / allTotal) * 100;
              return (
                <li key={m.bank_code}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setInstitution(m.bank_code)}
                    className={cn(
                      'w-full rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted/60',
                      active && 'bg-muted ring-1 ring-border',
                    )}
                  >
                    <span className="flex items-center gap-2 text-sm">
                      {m.bank_code !== ALL_INSTITUTIONS && <BankLogo code={m.bank_code} size="sm" alt="" />}
                      <span className="flex-1 truncate text-foreground">{m.bank_name}</span>
                      <span className="tabular-nums text-muted-foreground">{formatCurrency(m.gross)}</span>
                    </span>
                    <span className="mt-1.5 block h-1.5 rounded-full bg-chart-accent/15" aria-hidden="true">
                      <span className="block h-1.5 rounded-full bg-chart-accent" style={{ width: `${share}%` }} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </aside>

      <main className="min-w-0 space-y-6">
        <Card className="border-none p-5 shadow-card">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">Evolução</h2>
            <SegmentedControl
              options={PORTFOLIO_PERIODS.map((p) => ({ value: p, label: PERIOD_LABELS[p] }))}
              value={period}
              onChange={setPeriod}
              aria-label="Período"
              size="compact"
            />
          </div>
          <PortfolioChart series={data.series} heightClassName="h-60 md:h-80" />
        </Card>

        <div className="space-y-4">
          <ChipGroup options={TABS} value={tab} onChange={setTab} aria-label="Seção" variant="tabs" />
          {tab === 'assets' ? (
            <AssetList assets={data.assets} onSelect={(a) => onSelectAsset(a.id)} />
          ) : (
            <MovementHistoryTable
              institution={institution === ALL_INSTITUTIONS ? null : institution}
              period={period}
              onSelectAsset={onSelectAsset}
            />
          )}
        </div>
      </main>
    </div>
  );
}
