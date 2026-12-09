import { PiggyBank, TrendingDown, TrendingUp, Wallet, type LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { formatCurrency, formatPercent } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { PortfolioOverview } from '@/types/investments';

interface PortfolioKpiCardsProps {
  totals: PortfolioOverview['totals'];
}

function KpiCard({
  label,
  value,
  hint,
  hintClassName,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  hintClassName?: string;
  icon: LucideIcon;
  tone: 'success' | 'primary' | 'warning';
}) {
  const tones = {
    success: { card: 'bg-success/10', icon: 'text-success' },
    primary: { card: 'bg-primary/10', icon: 'text-primary' },
    warning: { card: 'bg-warning/10', icon: 'text-warning' },
  }[tone];
  return (
    <Card className={cn('border-none p-4 shadow-card', tones.card)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="mt-1 text-2xl font-semibold text-foreground">{value}</p>
          <p className={cn('text-xs text-muted-foreground', hintClassName)}>{hint}</p>
        </div>
        <Icon className={cn('h-5 w-5 shrink-0', tones.icon)} aria-hidden="true" />
      </div>
    </Card>
  );
}

/** Three tinted KPI cards of the portfolio (layout chosen by the owner, 2026-12-09: "A"). */
export function PortfolioKpiCards({ totals }: PortfolioKpiCardsProps) {
  const positive = totals.gain >= 0;
  const sign = positive ? '+' : '';
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <KpiCard
        label="Patrimônio investido"
        value={formatCurrency(totals.gross)}
        hint={`Aportado ${formatCurrency(totals.invested)}`}
        icon={Wallet}
        tone="success"
      />
      <KpiCard
        label="Renda fixa"
        value={formatCurrency(totals.fixed_income)}
        hint={`Renda variável ${formatCurrency(totals.variable_income)}`}
        icon={PiggyBank}
        tone="primary"
      />
      <KpiCard
        label="Lucro / prejuízo"
        value={`${sign}${formatCurrency(totals.gain)}`}
        hint={`${sign}${formatPercent(totals.gain_percent)} · líquido est. ${formatCurrency(totals.net_estimated)}`}
        hintClassName={positive ? 'text-success' : 'text-destructive'}
        icon={positive ? TrendingUp : TrendingDown}
        tone="warning"
      />
    </div>
  );
}
