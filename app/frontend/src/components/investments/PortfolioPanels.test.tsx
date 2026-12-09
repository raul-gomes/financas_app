import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createInvestmentsMock } from '@/lib/investmentsMock';
import { AllocationBars } from './AllocationBars';
import { AssetTabs } from './AssetTabs';
import { PortfolioFilters } from './PortfolioFilters';
import { PortfolioKpiCards } from './PortfolioKpiCards';

const overview = createInvestmentsMock().overview(null, 'all');

describe('PortfolioKpiCards', () => {
  it('shows the portfolio, the fixed/variable split and the gain', () => {
    render(<PortfolioKpiCards totals={overview.totals} />);
    expect(screen.getByText('Patrimônio investido')).toBeInTheDocument();
    expect(screen.getByText('Renda fixa')).toBeInTheDocument();
    expect(screen.getByText(/Renda variável R\$/)).toBeInTheDocument();
    expect(screen.getByText('Lucro / prejuízo')).toBeInTheDocument();
  });

  it('marks a loss without a plus sign', () => {
    render(<PortfolioKpiCards totals={{ ...overview.totals, gain: -150, gain_percent: -1.5 }} />);
    expect(screen.getByText('-R$ 150,00')).toBeInTheDocument();
  });
});

describe('AllocationBars', () => {
  it('lists the groups largest first with value and share', () => {
    render(<AllocationBars allocation={overview.allocation} />);
    const rows = within(screen.getByRole('list', { name: 'Investido por tipo' })).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('CDB, LCI e LCA');
    expect(rows[0]).toHaveTextContent('45%');
    expect(rows).toHaveLength(overview.allocation.length);
  });
});

describe('AssetTabs', () => {
  it('splits the assets in variable and fixed income and opens one', () => {
    const onSelect = vi.fn();
    render(<AssetTabs assets={overview.assets} onSelect={onSelect} />);
    expect(screen.getByRole('tab', { name: 'Renda variável (3)' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByText('PETR4'));
    expect(onSelect).toHaveBeenCalledWith(7);
  });

  it('shows the stale quote warning', () => {
    render(<AssetTabs assets={overview.assets} onSelect={vi.fn()} />);
    expect(screen.getByText(/Cotação de 05\/12\/2026/)).toBeInTheDocument();
  });
});

describe('PortfolioFilters', () => {
  it('changes the institution and the period', () => {
    const setInstitution = vi.fn();
    const setPeriod = vi.fn();
    render(
      <PortfolioFilters
        institutions={overview.institutions}
        institution={null}
        onInstitutionChange={setInstitution}
        period="6m"
        onPeriodChange={setPeriod}
      />,
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Nubank' }));
    expect(setInstitution).toHaveBeenCalledWith('260');
    fireEvent.click(screen.getByRole('radio', { name: 'Todas' }));
    expect(setInstitution).toHaveBeenLastCalledWith(null);
    fireEvent.click(screen.getByRole('radio', { name: '1A' }));
    expect(setPeriod).toHaveBeenCalledWith('1y');
  });
});
