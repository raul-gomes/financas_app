import { BarChart3, PiggyBank, TrendingDown, TrendingUp, Wallet, type LucideIcon } from 'lucide-react';
import { AnimatedNumber } from '@/components/AnimatedNumber';
import { Card } from '@/components/ui/card';
import { formatCurrency, formatPercent } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { PortfolioOverview } from '@/types/investments';

type KpiTheme = 'primary' | 'success' | 'destructive' | 'warning';

/** Same card tints and icon strength as the payment KPI cards of the financial page. */
const THEME_STYLES: Record<KpiTheme, { card: string; icon: string }> = {
  primary: { card: 'bg-primary/10', icon: 'text-primary/70' },
  success: { card: 'bg-success/10', icon: 'text-success/70' },
  destructive: { card: 'bg-destructive/10', icon: 'text-destructive/70' },
  warning: { card: 'bg-warning/10', icon: 'text-warning/70' },
};

/** Delay between the entrance animations of consecutive cards (as on the financial page). */
const CARD_ANIMATION_STEP_MS = 100;

interface PortfolioKpiCardsProps {
  totals: PortfolioOverview['totals'];
}

interface KpiCardProps {
  index: number;
  label: string;
  value: number;
  /** Signed values (the gain) show "+" when positive. */
  signed?: boolean;
  hint: string;
  hintClassName?: string;
  icon: LucideIcon;
  theme: KpiTheme;
}

function KpiCard({ index, label, value, signed, hint, hintClassName, icon: Icon, theme }: KpiCardProps) {
  const styles = THEME_STYLES[theme];
  const format = signed ? (v: number) => `${v > 0 ? '+' : ''}${formatCurrency(v)}` : undefined;
  return (
    <div className="animate-slide-up h-full max-md:w-44 max-md:shrink-0 max-md:snap-start" style={{ animationDelay: `${index * CARD_ANIMATION_STEP_MS}ms` }}>
      <Card className={cn('flex h-full flex-col border-none shadow-card', styles.card)}>
        <div className="flex h-full flex-col justify-between p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="mb-1 text-xs text-muted-foreground">{label}</p>
              <p className="text-xl font-bold text-foreground">
                <AnimatedNumber value={value} withDelay={100 + index * 150} format={format} />
              </p>
            </div>
            <Icon className={cn('h-6 w-6 shrink-0', styles.icon)} aria-hidden="true" />
          </div>
          <p className={cn('mt-1 text-xs text-muted-foreground', hintClassName)}>{hint}</p>
        </div>
      </Card>
    </div>
  );
}

/**
 * Four KPI cards of the portfolio in the same look as the payment cards of the financial
 * page (tinted card, value animated, icon on the right): horizontal snap carousel on mobile,
 * four columns from `md` on. Every number comes ready from the overview.
 */
export function PortfolioKpiCards({ totals }: PortfolioKpiCardsProps) {
  const positive = totals.gain >= 0;
  return (
    <div
      id="investimentos-ancora-metricas"
      className="-mx-4 flex flex-shrink-0 scroll-mt-20 snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-4 md:gap-4 md:overflow-visible md:px-0 md:pb-0 [&::-webkit-scrollbar]:hidden"
    >
      <KpiCard
        index={0}
        label="Patrimônio"
        value={totals.gross}
        hint={`Aplicado ${formatCurrency(totals.applied)} · caixa ${formatCurrency(totals.cash)}`}
        icon={Wallet}
        theme="primary"
      />
      <KpiCard
        index={1}
        label="Renda fixa"
        value={totals.fixed_income}
        hint="CDB, LCI, LCA e Tesouro"
        icon={PiggyBank}
        theme="success"
      />
      <KpiCard
        index={2}
        label="Renda variável"
        value={totals.variable_income}
        hint="Ações, FIIs, ETFs e BDRs"
        icon={BarChart3}
        theme="warning"
      />
      <KpiCard
        index={3}
        label="Lucro / prejuízo"
        value={totals.gain}
        signed
        hint={`${positive ? '+' : ''}${formatPercent(totals.gain_percent)} · líquido est. ${formatCurrency(totals.net_estimated)}`}
        hintClassName={positive ? 'text-success' : 'text-destructive'}
        icon={positive ? TrendingUp : TrendingDown}
        theme={positive ? 'success' : 'destructive'}
      />
    </div>
  );
}
