import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { AnimatedNumber } from '@/components/AnimatedNumber';
import { formatCurrency } from '@/lib/format';
import { cn } from '@/lib/utils';

interface BalanceSummaryProps {
  /** Money in: "Entradas" (statement) or "Aportado" (investments). */
  inLabel: string;
  inValue: number;
  /** Money out: "Saídas" or "Resgatado". */
  outLabel: string;
  outValue: number;
  /** Text before the balance, e.g. "Balanço Mensal". */
  balanceLabel: string;
  balance: number;
}

/**
 * Header of the side panels (Extrato Financeiro and Histórico de aportes): two tinted cards,
 * money in (success) and money out (destructive), over a balance line coloured by its sign.
 * Shared so both screens look the same.
 */
export function BalanceSummary({ inLabel, inValue, outLabel, outValue, balanceLabel, balance }: BalanceSummaryProps) {
  return (
    <>
      <div className="mb-2 grid grid-cols-2 gap-4">
        <div className="rounded-lg border border-success/20 bg-success/10 p-4">
          <div className="flex items-center gap-3">
            <ArrowUpRight className="h-5 w-5 text-success" aria-hidden="true" />
            <div>
              <p className="text-sm text-muted-foreground">{inLabel}</p>
              <p className="text-lg font-semibold text-success">
                <AnimatedNumber value={inValue} withDelay={100} />
              </p>
            </div>
          </div>
        </div>
        <div className="rounded-lg border border-destructive/20 bg-destructive/10 p-4">
          <div className="flex items-center gap-3">
            <ArrowDownRight className="h-5 w-5 text-destructive" aria-hidden="true" />
            <div>
              <p className="text-sm text-muted-foreground">{outLabel}</p>
              <p className="text-lg font-semibold text-destructive">
                <AnimatedNumber value={outValue} withDelay={250} />
              </p>
            </div>
          </div>
        </div>
      </div>
      <div
        className={cn(
          'mb-4 rounded-lg p-3 text-center text-sm font-semibold transition-colors',
          balance >= 0
            ? 'border border-success/20 bg-success/5 text-success'
            : 'border border-destructive/20 bg-destructive/5 text-destructive',
        )}
      >
        {balanceLabel}: {formatCurrency(balance)}
      </div>
    </>
  );
}
