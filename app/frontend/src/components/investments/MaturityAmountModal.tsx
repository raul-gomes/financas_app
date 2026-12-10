import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Label } from '@/components/ui/label';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { formatCurrency, formatDate } from '@/lib/format';
import { parseDecimal } from '@/lib/investments';
import type { InvestmentMovement } from '@/types/investments';

const FORM_ID = 'investment-maturity-form';

interface MaturityAmountModalProps {
  /** The automatic maturity redemption being edited (null = closed). */
  movement: InvestmentMovement | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (amount: number) => void;
  saving?: boolean;
}

/**
 * The midnight job posts the maturity redemption with the estimated net value; when the amount
 * that reached the account differs (tax, fees), the owner types the real one here.
 */
export function MaturityAmountModal({ movement, onOpenChange, onSubmit, saving }: MaturityAmountModalProps) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!movement) return;
    setValue(String(movement.amount));
    setError(null);
  }, [movement]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const amount = parseDecimal(value);
    if (amount === null || amount <= 0) {
      setError('Informe um valor maior que zero');
      return;
    }
    onSubmit(amount);
  }

  return (
    <ResponsiveModal
      open={movement !== null}
      onOpenChange={onOpenChange}
      title="Valor recebido no vencimento"
      description={
        movement
          ? `Calculado em ${formatDate(movement.date)}: ${formatCurrency(movement.amount)} (líquido estimado). Ajuste se o valor que caiu na conta foi outro.`
          : undefined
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
      <form id={FORM_ID} onSubmit={submit} className="space-y-1.5" noValidate>
        <Label htmlFor="maturity-amount">Valor que caiu na conta</Label>
        <CurrencyInput
          id="maturity-amount"
          value={value}
          onChange={(next) => {
            setValue(next);
            setError(null);
          }}
        />
        {error && <p className="text-xs text-destructive">{error}</p>}
      </form>
    </ResponsiveModal>
  );
}
