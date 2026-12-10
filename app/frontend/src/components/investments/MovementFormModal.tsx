import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { maskDateBR } from '@/components/transactions/transactionFormModel';
import { formatCurrency } from '@/lib/format';
import {
  MONEY_SOURCE_LABELS,
  MOVEMENT_KIND_LABELS,
  emptyMovementForm,
  isMarketKind,
  redeemAllValues,
  validateMovementForm,
  type FormErrors,
  type MovementFormField,
  type MovementFormValues,
} from '@/lib/investments';
import type { InvestmentAsset, MoneySource, MovementInput, MovementKind } from '@/types/investments';

const FORM_ID = 'investment-movement-form';

const KIND_OPTIONS: { value: MovementKind; label: string; selectedClassName: string }[] = [
  { value: 'contribution', label: MOVEMENT_KIND_LABELS.contribution, selectedClassName: 'text-success' },
  { value: 'redemption', label: MOVEMENT_KIND_LABELS.redemption, selectedClassName: 'text-destructive' },
];

/** "Caixa (R$ 1.234,00)" / "Dinheiro novo". */
function SOURCE_OPTIONS(cashAvailable: number): { value: MoneySource; label: string }[] {
  return [
    { value: 'cash', label: `${MONEY_SOURCE_LABELS.cash} (${formatCurrency(cashAvailable)})` },
    { value: 'external', label: MONEY_SOURCE_LABELS.external },
  ];
}

interface MovementFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  asset: InvestmentAsset;
  /** Kind selected when the modal opens (the detail has one button for each). */
  initialKind: MovementKind;
  /** Cash of the asset's institution (a contribution can be paid from it). */
  cashAvailable: number;
  onSubmit: (input: MovementInput) => void;
  saving?: boolean;
}

/** Contribution or redemption of one asset: units x price (B3/Tesouro) or an amount (CDB/LCI/LCA). */
export function MovementFormModal({ open, onOpenChange, asset, initialKind, cashAvailable, onSubmit, saving }: MovementFormModalProps) {
  const [values, setValues] = useState<MovementFormValues>(() => emptyMovementForm(new Date()));
  const [errors, setErrors] = useState<FormErrors<MovementFormField>>({});
  const market = isMarketKind(asset.kind);

  useEffect(() => {
    if (!open) return;
    setValues({
      ...emptyMovementForm(new Date()),
      kind: initialKind,
      // Defaults to the cash when the institution has money waiting there.
      source: cashAvailable > 0 ? 'cash' : 'external',
      unit_price: asset.last_price ? String(asset.last_price) : '',
    });
    setErrors({});
  }, [open, initialKind, asset.last_price, cashAvailable]);

  function set<F extends MovementFormField>(field: F, value: MovementFormValues[F]) {
    // Typing a quantity or amount by hand makes it a partial redemption again.
    const manual = field === 'quantity' || field === 'amount' || field === 'kind';
    setValues((current) => ({ ...current, [field]: value, ...(manual ? { redeem_all: false } : {}) }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  function redeemAll() {
    setValues((current) => redeemAllValues(current, asset));
    setErrors({});
  }

  const redeemAllButton = values.kind === 'redemption' && (
    <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={redeemAll}>
      Tudo
    </Button>
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    const result = validateMovementForm(values, asset, new Date(), cashAvailable);
    setErrors(result.errors);
    if (result.payload) onSubmit(result.payload);
  }

  const error = (field: MovementFormField) =>
    errors[field] && <p className="text-xs text-destructive">{errors[field]}</p>;

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title={`${MOVEMENT_KIND_LABELS[values.kind]} · ${asset.name}`}
      description={
        market
          ? `Você tem ${asset.quantity ?? 0} unidade(s) · cotação ${asset.last_price ? formatCurrency(asset.last_price) : '—'}`
          : `Saldo atual ${formatCurrency(asset.gross)}`
      }
      size="sm"
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form={FORM_ID} disabled={saving}>
            {saving ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} className="space-y-4" noValidate>
        <SegmentedControl
          options={KIND_OPTIONS}
          value={values.kind}
          onChange={(kind) => set('kind', kind)}
          aria-label="Tipo de movimento"
          fill
        />
        {values.kind === 'contribution' ? (
          <div className="space-y-1.5">
            <Label>De onde vem o dinheiro?</Label>
            <SegmentedControl
              options={SOURCE_OPTIONS(cashAvailable)}
              value={values.source}
              onChange={(source) => set('source', source)}
              aria-label="De onde vem o dinheiro"
              fill
            />
            {error('source')}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">O valor resgatado entra no caixa de {asset.bank_name}.</p>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="movement-date">Data</Label>
          <Input
            id="movement-date"
            inputMode="numeric"
            placeholder="dd/mm/aaaa"
            value={values.date}
            onChange={(event) => set('date', maskDateBR(event.target.value))}
          />
          {error('date')}
        </div>
        {market ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="movement-quantity">Quantidade</Label>
                {redeemAllButton}
              </div>
              <Input
                id="movement-quantity"
                inputMode="decimal"
                value={values.quantity}
                onChange={(event) => set('quantity', event.target.value)}
              />
              {error('quantity')}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="movement-unit-price">Preço por unidade</Label>
              <CurrencyInput
                id="movement-unit-price"
                value={values.unit_price}
                onChange={(value) => set('unit_price', value)}
              />
              {error('unit_price')}
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="movement-amount">Valor</Label>
              {redeemAllButton}
            </div>
            <CurrencyInput id="movement-amount" value={values.amount} onChange={(value) => set('amount', value)} />
            {error('amount')}
          </div>
        )}
        {values.redeem_all && (
          <p role="status" className="rounded-md bg-warning/10 px-3 py-2 text-xs text-foreground">
            Resgate de tudo: o investimento será encerrado e vai para "Encerrados"; o valor entra no caixa de{' '}
            {asset.bank_name}.
          </p>
        )}
      </form>
    </ResponsiveModal>
  );
}
