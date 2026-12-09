import { ArrowDownRight, ArrowUpRight, Scale } from 'lucide-react';
import { BankLogo } from '@/components/ui/bank-logo';
import { Button } from '@/components/ui/button';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { formatCurrency } from '@/lib/format';
import { CASH_KIND_LABELS } from '@/lib/investments';
import type { CashMovementKind, PortfolioOverview } from '@/types/investments';

interface CashModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cash: PortfolioOverview['cash'];
  onAction: (kind: CashMovementKind) => void;
}

const ACTIONS: { kind: CashMovementKind; icon: typeof ArrowUpRight; variant: 'default' | 'outline' }[] = [
  { kind: 'deposit', icon: ArrowUpRight, variant: 'default' },
  { kind: 'withdrawal', icon: ArrowDownRight, variant: 'outline' },
  { kind: 'adjustment', icon: Scale, variant: 'outline' },
];

/**
 * The "Caixa" card opened: money parked at each institution, waiting to be invested (it came
 * back from redemptions and maturities, or was deposited), plus deposit/withdraw/adjust.
 */
export function CashModal({ open, onOpenChange, cash, onAction }: CashModalProps) {
  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title="Caixa"
      description="Dinheiro parado nas instituições, esperando para ser aplicado."
      size="sm"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          {ACTIONS.map(({ kind, icon: Icon, variant }) => (
            <Button key={kind} type="button" variant={variant} onClick={() => onAction(kind)}>
              <Icon className="mr-1 h-4 w-4" aria-hidden="true" />
              {CASH_KIND_LABELS[kind]}
            </Button>
          ))}
        </div>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg bg-primary/10 p-4">
          <p className="text-xs text-muted-foreground">Total em caixa</p>
          <p className="text-2xl font-bold tabular-nums text-foreground">{formatCurrency(cash.total)}</p>
        </div>
        {cash.by_bank.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">Nenhum dinheiro em caixa.</p>
        ) : (
          <ul aria-label="Caixa por instituição" className="divide-y divide-border rounded-lg border border-border">
            {cash.by_bank.map((row) => (
              <li key={row.bank_code} className="flex min-h-[52px] items-center gap-3 px-3 py-2">
                <BankLogo code={row.bank_code} size="md" alt="" />
                <span className="flex-1 text-sm text-foreground">{row.bank_name}</span>
                <span className="text-sm font-semibold tabular-nums text-foreground">{formatCurrency(row.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ResponsiveModal>
  );
}
