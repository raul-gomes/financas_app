import { Clock } from 'lucide-react';
import { BankLogo } from '@/components/ui/bank-logo';
import { formatCurrency, formatDate, formatNumber, formatPercent } from '@/lib/format';
import { ASSET_GROUP_LABELS, ASSET_KIND_LABELS, assetGroup, describeRate, type AssetGroup } from '@/lib/investments';
import { cn } from '@/lib/utils';
import type { InvestmentAsset } from '@/types/investments';

interface AssetListProps {
  assets: readonly InvestmentAsset[];
  onSelect: (asset: InvestmentAsset) => void;
}

const GROUP_ORDER: readonly AssetGroup[] = ['fixed', 'variable'];

/** Second line of a row: what the asset is (kind, rate or units). */
function assetSubtitle(asset: InvestmentAsset): string {
  const parts = [ASSET_KIND_LABELS[asset.kind]];
  const rate = describeRate(asset.indexer, asset.rate);
  if (rate) parts.push(rate);
  if (asset.ticker && asset.kind !== 'tesouro') parts.unshift(asset.ticker);
  if (asset.quantity !== null) parts.push(`${formatNumber(asset.quantity, { maximumFractionDigits: 8 })} un.`);
  return parts.join(' · ');
}

/**
 * Positions grouped by fixed and variable income. Each row opens the asset detail; a stale
 * quote (source down at midnight) shows the day of the price used.
 */
export function AssetList({ assets, onSelect }: AssetListProps) {
  return (
    <div className="space-y-6">
      {GROUP_ORDER.map((group) => {
        const items = assets.filter((asset) => assetGroup(asset.kind) === group);
        if (items.length === 0) return null;
        const total = items.reduce((sum, asset) => sum + asset.gross, 0);
        return (
          <section key={group} aria-labelledby={`asset-group-${group}`}>
            <div className="mb-2 flex items-baseline justify-between px-1">
              <h3 id={`asset-group-${group}`} className="text-sm font-semibold text-foreground">
                {ASSET_GROUP_LABELS[group]}
              </h3>
              <span className="text-sm text-muted-foreground">{formatCurrency(total)}</span>
            </div>
            <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
              {items.map((asset) => {
                const positive = asset.gain >= 0;
                return (
                  <li key={asset.id}>
                    <button
                      type="button"
                      onClick={() => onSelect(asset)}
                      className="flex min-h-[56px] w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
                    >
                      <BankLogo code={asset.bank_code} size="lg" alt={asset.bank_name} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-foreground">{asset.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {assetSubtitle(asset)}
                          <span className="hidden sm:inline"> · {asset.bank_name}</span>
                        </span>
                        {asset.quote_stale && (
                          <span className="mt-0.5 flex items-center gap-1 text-xs text-warning">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            Cotação de {formatDate(asset.quote_date)}
                          </span>
                        )}
                      </span>
                      <span className="hidden w-28 shrink-0 text-right text-sm text-muted-foreground md:block">
                        <span className="block text-xs">Aportado</span>
                        {formatCurrency(asset.invested)}
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block font-semibold text-foreground">{formatCurrency(asset.gross)}</span>
                        <span className={cn('block text-xs', positive ? 'text-success' : 'text-destructive')}>
                          {positive ? '+' : ''}
                          {formatPercent(asset.gain_percent)}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
