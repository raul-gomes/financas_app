import { useEffect, useState, type FormEvent } from 'react';
import { BankSelect } from '@/components/ui/bank-select';
import { Button } from '@/components/ui/button';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { maskDateBR } from '@/components/transactions/transactionFormModel';
import { formatCurrency } from '@/lib/format';
import {
  CASH_KIND_LABELS,
  cashOf,
  emptyCashForm,
  validateCashForm,
  type CashFormField,
  type CashFormValues,
  type FormErrors,
} from '@/lib/investments';
import { CASH_MOVEMENT_KINDS } from '@/schemas/investments';
import type { CashByBank, CashMovementInput, CashMovementKind } from '@/types/investments';

const FORM_ID = 'investment-cash-form';
const KIND_OPTIONS = CASH_MOVEMENT_KINDS.map((kind) => ({ value: kind, label: CASH_KIND_LABELS[kind] }));

interface CashMovementModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialKind: CashMovementKind;
  cash: CashByBank;
  onSubmit: (input: CashMovementInput) => void;
  saving?: boolean;
}

/** Deposit into, withdraw from or adjust the cash of one institution. */
export function CashMovementModal({ open, onOpenChange, initialKind, cash, onSubmit, saving }: CashMovementModalProps) {
  const [values, setValues] = useState<CashFormValues>(() => ({ ...emptyCashForm(new Date()), kind: initialKind }));
  const [errors, setErrors] = useState<FormErrors<CashFormField>>({});

  useEffect(() => {
    if (!open) return;
    setValues({ ...emptyCashForm(new Date()), kind: initialKind });
    setErrors({});
  }, [open, initialKind]);

  function set<F extends CashFormField>(field: F, value: CashFormValues[F]) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const result = validateCashForm(values, cash, new Date());
    setErrors(result.errors);
    if (result.payload) onSubmit(result.payload);
  }

  const balance = values.bank_code ? cashOf(cash, values.bank_code) : null;
  const adjusting = values.kind === 'adjustment';

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title={`${CASH_KIND_LABELS[values.kind]} · Caixa`}
      description={balance !== null ? `Saldo atual nesta instituição: ${formatCurrency(balance)}` : 'Escolha a instituição.'}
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
        <SegmentedControl options={KIND_OPTIONS} value={values.kind} onChange={(kind) => set('kind', kind)} aria-label="Movimento do caixa" fill />
        <div className="space-y-1.5">
          <Label htmlFor="cash-bank">Instituição</Label>
          <BankSelect value={values.bank_code || undefined} onValueChange={(code) => set('bank_code', code ?? '')} />
          {errors.bank_code && <p className="text-xs text-destructive">{errors.bank_code}</p>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="cash-date">Data</Label>
            <Input
              id="cash-date"
              inputMode="numeric"
              placeholder="dd/mm/aaaa"
              value={values.date}
              onChange={(event) => set('date', maskDateBR(event.target.value))}
            />
            {errors.date && <p className="text-xs text-destructive">{errors.date}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cash-amount">{adjusting ? 'Saldo correto' : 'Valor'}</Label>
            <CurrencyInput id="cash-amount" value={values.amount} onChange={(value) => set('amount', value)} />
            {errors.amount && <p className="text-xs text-destructive">{errors.amount}</p>}
          </div>
        </div>
        {adjusting && (
          <p className="text-xs text-muted-foreground">
            Informe o saldo que aparece no extrato da instituição; a diferença fica registrada como ajuste.
          </p>
        )}
      </form>
    </ResponsiveModal>
  );
}
