import { ChipGroup } from '@/components/ui/chip-group';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { PERIOD_LABELS } from '@/lib/investments';
import { PORTFOLIO_PERIODS } from '@/schemas/investments';
import type { PortfolioOverview, PortfolioPeriod } from '@/types/investments';

/** Chip value meaning "every institution". */
const ALL_INSTITUTIONS = 'all';
const PERIOD_OPTIONS = PORTFOLIO_PERIODS.map((period) => ({ value: period, label: PERIOD_LABELS[period] }));

interface PortfolioFiltersProps {
  institutions: PortfolioOverview['institutions'];
  /** Selected bank_code, or null for all. */
  institution: string | null;
  onInstitutionChange: (institution: string | null) => void;
  period: PortfolioPeriod;
  onPeriodChange: (period: PortfolioPeriod) => void;
}

/**
 * One filter row above everything it scopes (dataviz rule): institution chips and the period.
 * KPIs, chart, allocation, assets and the history all follow it.
 */
export function PortfolioFilters({ institutions, institution, onInstitutionChange, period, onPeriodChange }: PortfolioFiltersProps) {
  const options = [
    { value: ALL_INSTITUTIONS, label: 'Todas' },
    ...institutions.map((item) => ({ value: item.bank_code, label: item.bank_name })),
  ];
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <ChipGroup
        options={options}
        value={institution ?? ALL_INSTITUTIONS}
        onChange={(value) => onInstitutionChange(value === ALL_INSTITUTIONS ? null : value)}
        aria-label="Filtrar por instituição"
        bleed
      />
      <SegmentedControl options={PERIOD_OPTIONS} value={period} onChange={onPeriodChange} aria-label="Período" size="compact" />
    </div>
  );
}
