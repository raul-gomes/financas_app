import { PiggyBank, Receipt, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { StatCard } from '@/components/ui/stat-card';
import { formatCurrency, formatPercent } from '@/lib/format';
import type { PortfolioOverview } from '@/types/investments';

interface PortfolioSummaryProps {
  totals: PortfolioOverview['totals'];
}

/** Four KPIs of the portfolio (or of the filtered institution). */
export function PortfolioSummary({ totals }: PortfolioSummaryProps) {
  const positive = totals.gain >= 0;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard icon={Wallet} label="Valor atual (bruto)" value={formatCurrency(totals.gross)} />
      <StatCard icon={PiggyBank} label="Aportado" value={formatCurrency(totals.invested)} />
      <StatCard
        icon={positive ? TrendingUp : TrendingDown}
        tone={positive ? 'success' : 'destructive'}
        label="Rendimento"
        value={`${positive ? '+' : ''}${formatCurrency(totals.gain)}`}
        hint={`${positive ? '+' : ''}${formatPercent(totals.gain_percent)}`}
      />
      <StatCard
        icon={Receipt}
        label="Líquido estimado"
        value={formatCurrency(totals.net_estimated)}
        hint="Após IR da renda fixa"
      />
    </div>
  );
}
