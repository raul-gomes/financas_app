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
  MOVEMENT_KIND_LABELS,
  emptyMovementForm,
  isMarketKind,
  validateMovementForm,
  type FormErrors,
  type MovementFormField,
  type MovementFormValues,
} from '@/lib/investments';
import type { InvestmentAsset, MovementInput, MovementKind } from '@/types/investments';

const FORM_ID = 'investment-movement-form';

const KIND_OPTIONS: { value: MovementKind; label: string; selectedClassName: string }[] = [
  { value: 'contribution', label: MOVEMENT_KIND_LABELS.contribution, selectedClassName: 'text-success' },
  { value: 'redemption', label: MOVEMENT_KIND_LABELS.redemption, selectedClassName: 'text-destructive' },
];

interface MovementFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  asset: InvestmentAsset;
  /** Kind selected when the modal opens (the detail has one button for each). */
  initialKind: MovementKind;
  onSubmit: (input: MovementInput) => void;
  saving?: boolean;
}

/** Contribution or redemption of one asset: units x price (B3/Tesouro) or an amount (CDB/LCI/LCA). */
export function MovementFormModal({ open, onOpenChange, asset, initialKind, onSubmit, saving }: MovementFormModalProps) {
  const [values, setValues] = useState<MovementFormValues>(() => emptyMovementForm(new Date()));
  const [errors, setErrors] = useState<FormErrors<MovementFormField>>({});
  const market = isMarketKind(asset.kind);

  useEffect(() => {
    if (!open) return;
    setValues({ ...emptyMovementForm(new Date()), kind: initialKind, unit_price: asset.last_price ? String(asset.last_price) : '' });
    setErrors({});
  }, [open, initialKind, asset.last_price]);

  function set<F extends MovementFormField>(field: F, value: MovementFormValues[F]) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const result = validateMovementForm(values, asset, new Date());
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
              <Label htmlFor="movement-quantity">Quantidade</Label>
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
            <Label htmlFor="movement-amount">Valor</Label>
            <CurrencyInput id="movement-amount" value={values.amount} onChange={(value) => set('amount', value)} />
            {error('amount')}
          </div>
        )}
      </form>
    </ResponsiveModal>
  );
}
