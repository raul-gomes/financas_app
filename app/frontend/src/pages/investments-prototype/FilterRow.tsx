// PROTOTYPE: filter row shared by the throwaway variants of /investments (?variant=A|B|C|D).
import { ChipGroup } from '@/components/ui/chip-group';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { PERIOD_LABELS } from '@/lib/investments';
import { PORTFOLIO_PERIODS } from '@/schemas/investments';
import { ALL_INSTITUTIONS, type VariantProps } from './shared';

const PERIOD_OPTIONS = PORTFOLIO_PERIODS.map((p) => ({ value: p, label: PERIOD_LABELS[p] }));

/** One filter row above everything it scopes (dataviz: never inside a chart card). */
export function FilterRow({ data, institution, setInstitution, period, setPeriod }: VariantProps) {
  const options = [
    { value: ALL_INSTITUTIONS, label: 'Todas' },
    ...data.institutions.map((i) => ({ value: i.bank_code, label: i.bank_name })),
  ];
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <ChipGroup options={options} value={institution} onChange={setInstitution} aria-label="Filtrar por instituição" bleed />
      <SegmentedControl options={PERIOD_OPTIONS} value={period} onChange={setPeriod} aria-label="Período" size="compact" />
    </div>
  );
}
