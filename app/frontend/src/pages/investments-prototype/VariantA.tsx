// PROTOTYPE variant A: the old unused skeleton (InvestmentDashboard + InvestmentTable) rebuilt
// on the new data, with the dataviz fixes: one-hue ranked bars instead of rainbow bars, filters
// in one row above, no dashed series.
import { useState } from 'react';
import { BarChart3, PiggyBank, Plus, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { MovementHistoryTable } from '@/components/investments/MovementHistoryTable';
import { PortfolioChart } from '@/components/investments/PortfolioChart';
import { BankLogo } from '@/components/ui/bank-logo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatCurrency, formatNumber, formatPercent } from '@/lib/format';
import { ASSET_KIND_LABELS, assetGroup, describeRate } from '@/lib/investments';
import { cn } from '@/lib/utils';
import type { InvestmentAsset } from '@/types/investments';
import { FilterRow } from './FilterRow';
import { ALL_INSTITUTIONS, allocation, type VariantProps } from './shared';

export const VARIANT_A_NAME = 'Clássico (esqueleto antigo)';

function AssetRows({ assets, onSelect }: { assets: InvestmentAsset[]; onSelect: (id: number) => void }) {
  return (
    <div className="space-y-2">
      {assets.map((a) => (
        <button
          key={a.id}
          type="button"
          onClick={() => onSelect(a.id)}
          className="flex w-full items-center gap-3 rounded-lg border border-border bg-background/60 p-3 text-left transition-colors hover:bg-muted/50"
        >
          <BankLogo code={a.bank_code} size="lg" alt={a.bank_name} />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-foreground">{a.ticker && a.kind !== 'tesouro' ? a.ticker : a.name}</span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                {ASSET_KIND_LABELS[a.kind]}
              </span>
            </span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {a.quantity !== null
                ? `Qtd: ${formatNumber(a.quantity, { maximumFractionDigits: 8 })} · PM ${formatCurrency(a.average_price ?? 0)} · cotação ${formatCurrency(a.last_price ?? 0)}`
                : `${describeRate(a.indexer, a.rate)} · ${a.bank_name}`}
            </span>
          </span>
          <span className="text-right">
            <span className="block font-semibold tabular-nums text-foreground">{formatCurrency(a.gross)}</span>
            <span className={cn('text-xs', a.gain >= 0 ? 'text-success' : 'text-destructive')}>
              {a.gain >= 0 ? '+' : ''}
              {formatCurrency(a.gain)} ({formatPercent(a.gain_percent)})
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

export function VariantA(props: VariantProps) {
  const { data, institution, period, onSelectAsset, onNewAsset } = props;
  const [tab, setTab] = useState('variable');
  const positive = data.totals.gain >= 0;
  const fixed = data.assets.filter((a) => assetGroup(a.kind) === 'fixed');
  const variable = data.assets.filter((a) => assetGroup(a.kind) === 'variable');
  const fixedTotal = fixed.reduce((s, a) => s + a.gross, 0);
  const bars = allocation(data, true);
  const maxBar = Math.max(...bars.map((b) => b.value), 1);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-foreground max-md:hidden">Investimentos</h1>
        <Button onClick={onNewAsset} className="max-md:w-full">
          <Plus className="mr-1 h-4 w-4" />
          Adicionar
        </Button>
      </div>

      <FilterRow {...props} />

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="border-none bg-success/10 p-4 shadow-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs text-muted-foreground">Patrimônio investido</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">{formatCurrency(data.totals.gross)}</p>
              <p className="text-xs text-muted-foreground">Aportado {formatCurrency(data.totals.invested)}</p>
            </div>
            <Wallet className="h-5 w-5 text-success" aria-hidden="true" />
          </div>
        </Card>
        <Card className="border-none bg-primary/10 p-4 shadow-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs text-muted-foreground">Renda fixa</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">{formatCurrency(fixedTotal)}</p>
              <p className="text-xs text-muted-foreground">Renda variável {formatCurrency(data.totals.gross - fixedTotal)}</p>
            </div>
            <PiggyBank className="h-5 w-5 text-primary" aria-hidden="true" />
          </div>
        </Card>
        <Card className="border-none bg-warning/10 p-4 shadow-card">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs text-muted-foreground">Lucro / prejuízo</p>
              <p className="mt-1 text-2xl font-semibold text-foreground">
                {positive ? '+' : ''}
                {formatCurrency(data.totals.gain)}
              </p>
              <p className={cn('text-xs', positive ? 'text-success' : 'text-destructive')}>
                {positive ? '+' : ''}
                {formatPercent(data.totals.gain_percent)} · líquido est. {formatCurrency(data.totals.net_estimated)}
              </p>
            </div>
            {positive ? <TrendingUp className="h-5 w-5 text-success" aria-hidden="true" /> : <TrendingDown className="h-5 w-5 text-destructive" aria-hidden="true" />}
          </div>
        </Card>
      </div>

      <Card className="border-none p-5 shadow-card">
        <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
          <TrendingUp className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          Evolução da carteira
        </h2>
        <PortfolioChart series={data.series} heightClassName="h-56 md:h-72" />
      </Card>

      <Card className="border-none p-5 shadow-card">
        <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold">
          <BarChart3 className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          Investido por tipo
        </h2>
        <ul className="space-y-3">
          {bars.map((bar) => (
            <li key={bar.key} className="grid grid-cols-[7.5rem_1fr] items-center gap-3 text-sm">
              <span className="text-right text-muted-foreground">{bar.label}</span>
              <span className="flex items-center gap-2">
                <span
                  className="h-5 rounded-r bg-chart-accent"
                  style={{ width: `${(bar.value / maxBar) * 80}%` }}
                  aria-hidden="true"
                />
                <span className="whitespace-nowrap tabular-nums text-foreground">
                  {formatCurrency(bar.value)} <span className="text-muted-foreground">· {formatPercent(bar.share, 0)}</span>
                </span>
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <Card className="border-none p-5 shadow-card">
        <h2 className="mb-3 text-lg font-semibold">
          Meus investimentos {institution !== ALL_INSTITUTIONS && <span className="text-sm font-normal text-muted-foreground">· filtrado</span>}
        </h2>
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="variable">Renda variável ({variable.length})</TabsTrigger>
            <TabsTrigger value="fixed">Renda fixa ({fixed.length})</TabsTrigger>
          </TabsList>
          <TabsContent value="variable" className="mt-3">
            <AssetRows assets={variable} onSelect={onSelectAsset} />
          </TabsContent>
          <TabsContent value="fixed" className="mt-3">
            <AssetRows assets={fixed} onSelect={onSelectAsset} />
          </TabsContent>
        </Tabs>
      </Card>

      <Card className="border-none p-5 shadow-card">
        <MovementHistoryTable
          institution={institution === ALL_INSTITUTIONS ? null : institution}
          period={period}
          onSelectAsset={onSelectAsset}
        />
      </Card>
    </div>
  );
}
