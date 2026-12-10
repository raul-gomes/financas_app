import { useState } from 'react';
import { Clock } from 'lucide-react';
import { BankLogo } from '@/components/ui/bank-logo';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatCurrency, formatDate, formatNumber, formatPercent } from '@/lib/format';
import { ASSET_GROUP_LABELS, ASSET_KIND_LABELS, assetGroup, describeRate, type AssetGroup } from '@/lib/investments';
import { cn } from '@/lib/utils';
import type { InvestmentAsset } from '@/types/investments';

interface AssetTabsProps {
  /** Active assets. */
  assets: readonly InvestmentAsset[];
  /** Matured or sold out assets (tab "Encerrados"). */
  closedAssets: readonly InvestmentAsset[];
  onSelect: (id: number) => void;
}

const TAB_ORDER: readonly AssetGroup[] = ['variable', 'fixed'];
type Tab = AssetGroup | 'closed';

/** Second line: units, average price and quote (B3/Tesouro) or the rate and the institution. */
function details(asset: InvestmentAsset): string {
  if (asset.quantity !== null) {
    const units = formatNumber(asset.quantity, { maximumFractionDigits: 8 });
    return `Qtd: ${units} · PM ${formatCurrency(asset.average_price ?? 0)} · cotação ${formatCurrency(asset.last_price ?? 0)}`;
  }
  return [describeRate(asset.indexer, asset.rate), asset.bank_name].filter(Boolean).join(' · ');
}

function AssetRow({ asset, onSelect }: { asset: InvestmentAsset; onSelect: (id: number) => void }) {
  const positive = asset.gain >= 0;
  const title = asset.ticker && asset.kind !== 'tesouro' ? asset.ticker : asset.name;
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(asset.id)}
        className="flex min-h-[64px] w-full items-center gap-3 rounded-lg border border-border bg-background/60 p-3 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
      >
        <BankLogo code={asset.bank_code} size="lg" alt={asset.bank_name} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">{title}</span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
              {ASSET_KIND_LABELS[asset.kind]}
            </span>
          </span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">{details(asset)}</span>
          {asset.quote_stale && (
            <span className="mt-0.5 flex items-center gap-1 text-xs text-warning">
              <Clock className="h-3 w-3" aria-hidden="true" />
              Cotação de {formatDate(asset.quote_date)}
            </span>
          )}
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-semibold tabular-nums text-foreground">{formatCurrency(asset.gross)}</span>
          <span className={cn('text-xs', positive ? 'text-success' : 'text-destructive')}>
            {positive ? '+' : ''}
            {formatCurrency(asset.gain)} ({formatPercent(asset.gain_percent)})
          </span>
        </span>
      </button>
    </li>
  );
}

/** Closed asset: when it closed and what it returned, against what went in. */
function ClosedRow({ asset, onSelect }: { asset: InvestmentAsset; onSelect: (id: number) => void }) {
  const result = asset.realized;
  const positive = (result?.gain ?? 0) >= 0;
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(asset.id)}
        className="flex min-h-[64px] w-full items-center gap-3 rounded-lg border border-dashed border-border bg-background/40 p-3 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
      >
        <BankLogo code={asset.bank_code} size="lg" alt={asset.bank_name} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">{asset.name}</span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
              {ASSET_KIND_LABELS[asset.kind]}
            </span>
          </span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
            Encerrado em {asset.closed_at ? formatDate(asset.closed_at) : '—'}
            {result && ` · aplicado ${formatCurrency(result.contributed)} · voltou ${formatCurrency(result.returned)}`}
          </span>
        </span>
        {result && (
          <span className="shrink-0 text-right">
            <span className={cn('block font-semibold tabular-nums', positive ? 'text-success' : 'text-destructive')}>
              {positive ? '+' : ''}
              {formatCurrency(result.gain)}
            </span>
            <span className="text-xs text-muted-foreground">
              {positive ? '+' : ''}
              {formatPercent(result.gain_percent)}
              {result.tax > 0 && ` · IR ${formatCurrency(result.tax)}`}
            </span>
          </span>
        )}
      </button>
    </li>
  );
}

/** "Meus investimentos": variable income, fixed income and closed tabs; a row opens the asset detail. */
export function AssetTabs({ assets, closedAssets, onSelect }: AssetTabsProps) {
  const [tab, setTab] = useState<Tab>('variable');
  const byGroup = (group: AssetGroup) => assets.filter((asset) => assetGroup(asset.kind) === group);
  return (
    <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
      <TabsList className="grid w-full grid-cols-3">
        {TAB_ORDER.map((group) => (
          <TabsTrigger key={group} value={group}>
            {ASSET_GROUP_LABELS[group]} ({byGroup(group).length})
          </TabsTrigger>
        ))}
        <TabsTrigger value="closed">Encerrados ({closedAssets.length})</TabsTrigger>
      </TabsList>
      {TAB_ORDER.map((group) => (
        <TabsContent key={group} value={group} className="mt-3">
          {byGroup(group).length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nenhum investimento em {ASSET_GROUP_LABELS[group].toLowerCase()}.</p>
          ) : (
            <ul className="space-y-2">
              {byGroup(group).map((asset) => (
                <AssetRow key={asset.id} asset={asset} onSelect={onSelect} />
              ))}
            </ul>
          )}
        </TabsContent>
      ))}
      <TabsContent value="closed" className="mt-3">
        {closedAssets.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nenhum investimento encerrado. Quando um título vencer ou você vender tudo, ele aparece aqui.
          </p>
        ) : (
          <ul className="space-y-2">
            {closedAssets.map((asset) => (
              <ClosedRow key={asset.id} asset={asset} onSelect={onSelect} />
            ))}
          </ul>
        )}
      </TabsContent>
    </Tabs>
  );
}
