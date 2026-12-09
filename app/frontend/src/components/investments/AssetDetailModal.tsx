import { Clock, Minus, Pencil, Plus, Trash2 } from 'lucide-react';
import { BankLogo } from '@/components/ui/bank-logo';
import { Button } from '@/components/ui/button';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { formatCurrency, formatDate, formatNumber, formatPercent } from '@/lib/format';
import { ASSET_KIND_LABELS, HISTORY_KIND_LABELS, MONEY_SOURCE_LABELS, MOVEMENT_KIND_LABELS, describeRate } from '@/lib/investments';
import { cn } from '@/lib/utils';
import type { InvestmentAssetDetail, InvestmentMovement, MovementKind } from '@/types/investments';

interface AssetDetailModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: InvestmentAssetDetail | undefined;
  loading: boolean;
  onMovement: (kind: MovementKind) => void;
  onEdit: () => void;
  /** Edit the amount really received on the automatic maturity redemption. */
  onEditMaturity: (movement: InvestmentMovement) => void;
  onDelete: () => void;
  onDeleteMovement: (movement: InvestmentMovement) => void;
}

function Info({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('font-medium text-foreground', className)}>{value}</dd>
    </div>
  );
}

/** One asset: valuation, what it is, contribution/redemption buttons and the movement history. */
export function AssetDetailModal({
  open,
  onOpenChange,
  detail,
  loading,
  onMovement,
  onEdit,
  onDelete,
  onDeleteMovement,
  onEditMaturity,
}: AssetDetailModalProps) {
  const asset = detail?.asset;
  const closed = asset?.status === 'closed';
  const positive = (asset?.gain ?? 0) >= 0;
  const rate = asset ? describeRate(asset.indexer, asset.rate) : null;

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title={asset?.name ?? 'Investimento'}
      description={asset ? `${ASSET_KIND_LABELS[asset.kind]}${rate ? ` · ${rate}` : ''}` : undefined}
      size="md"
      footer={
        asset && (
          <div className="flex w-full flex-wrap justify-between gap-2">
            <div className="flex gap-2">
              <Button type="button" variant="ghost" size="icon" aria-label="Excluir investimento" onClick={onDelete}>
                <Trash2 className="h-4 w-4" />
              </Button>
              <Button type="button" variant="ghost" size="icon" aria-label="Editar investimento" onClick={onEdit}>
                <Pencil className="h-4 w-4" />
              </Button>
            </div>
            {!closed && (
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => onMovement('redemption')}>
                <Minus className="mr-1 h-4 w-4" />
                Resgatar
              </Button>
              <Button type="button" onClick={() => onMovement('contribution')}>
                <Plus className="mr-1 h-4 w-4" />
                Aportar
              </Button>
            </div>
            )}
          </div>
        )
      }
    >
      {loading || !asset || !detail ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Carregando…</p>
      ) : (
        <div className="space-y-5">
          <div className="flex items-center gap-3">
            <BankLogo code={asset.bank_code} size="lg" alt={asset.bank_name} />
            <div>
              <p className="text-sm text-muted-foreground">{asset.bank_name}</p>
              {closed && asset.closed_at && (
                <p className="mt-0.5 inline-flex rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                  Encerrado em {formatDate(asset.closed_at)}
                </p>
              )}
              <p className="text-2xl font-semibold text-foreground">
                {closed && asset.realized ? formatCurrency(asset.realized.returned) : formatCurrency(asset.gross)}
              </p>
              <p className={cn('text-sm', positive ? 'text-success' : 'text-destructive')}>
                {positive ? '+' : ''}
                {formatCurrency(asset.gain)} ({positive ? '+' : ''}
                {formatPercent(asset.gain_percent)})
              </p>
            </div>
          </div>

          {asset.quote_stale && (
            <p className="flex items-center gap-1.5 rounded-md bg-warning/10 px-3 py-2 text-sm text-warning">
              <Clock className="h-4 w-4" aria-hidden="true" />
              A fonte não respondeu; valor pela cotação de {formatDate(asset.quote_date)}.
            </p>
          )}

          {closed && asset.realized ? (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <Info label="Total aplicado" value={formatCurrency(asset.realized.contributed)} />
              <Info label="Voltou para o caixa" value={formatCurrency(asset.realized.returned)} />
              <Info label="IR retido (estimado)" value={formatCurrency(asset.realized.tax)} />
              <Info label="Tempo aplicado" value={`${asset.realized.days_held} dias`} />
              {asset.maturity_date && <Info label="Vencimento" value={formatDate(asset.maturity_date)} />}
            </dl>
          ) : (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <Info label="Aportado" value={formatCurrency(asset.invested)} />
            <Info label="Líquido estimado" value={formatCurrency(asset.net_estimated)} />
            {asset.quantity !== null && (
              <Info label="Quantidade" value={formatNumber(asset.quantity, { maximumFractionDigits: 8 })} />
            )}
            {asset.average_price !== null && <Info label="Preço médio" value={formatCurrency(asset.average_price)} />}
            {asset.last_price !== null && <Info label="Cotação" value={formatCurrency(asset.last_price)} />}
            {asset.maturity_date && <Info label="Vencimento" value={formatDate(asset.maturity_date)} />}
            <Info label="Atualizado em" value={formatDate(asset.quote_date)} />
          </dl>
          )}

          <section aria-labelledby="movements-title">
            <h3 id="movements-title" className="mb-2 text-sm font-semibold text-foreground">
              Movimentos
            </h3>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {detail.movements.map((movement) => {
                const contribution = movement.kind === 'contribution';
                return (
                  <li key={movement.id} className="flex min-h-[48px] items-center gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className={cn('font-medium', contribution ? 'text-success' : 'text-destructive')}>
                        {movement.automatic ? HISTORY_KIND_LABELS.maturity : MOVEMENT_KIND_LABELS[movement.kind]}
                      </span>
                      <span className="text-muted-foreground"> · {formatDate(movement.date)}</span>
                      {movement.source && (
                        <span className="text-xs text-muted-foreground"> · com {MONEY_SOURCE_LABELS[movement.source].toLowerCase()}</span>
                      )}
                      {movement.quantity !== null && movement.unit_price !== null && (
                        <span className="block text-xs text-muted-foreground">
                          {formatNumber(movement.quantity, { maximumFractionDigits: 8 })} ×{' '}
                          {formatCurrency(movement.unit_price)}
                        </span>
                      )}
                    </span>
                    <span className="font-medium">
                      {contribution ? '+' : '−'}
                      {formatCurrency(movement.amount)}
                    </span>
                    {movement.automatic && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Editar valor recebido no vencimento"
                        onClick={() => onEditMaturity(movement)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Excluir ${MOVEMENT_KIND_LABELS[movement.kind].toLowerCase()} de ${formatDate(movement.date)}`}
                      disabled={detail.movements.length === 1}
                      onClick={() => onDeleteMovement(movement)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
    </ResponsiveModal>
  );
}
