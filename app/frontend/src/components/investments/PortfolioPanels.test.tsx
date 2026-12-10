import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createInvestmentsMock } from '@/test/fakeInvestmentsApi';
import { formatCurrency, formatPercent } from '@/lib/format';
import { AllocationBars } from './AllocationBars';
import { AssetTabs } from './AssetTabs';
import { PortfolioFilters } from './PortfolioFilters';
import { PortfolioKpiCards } from './PortfolioKpiCards';

const overview = createInvestmentsMock().overview(null, 'all');
/** formatCurrency with a plain space: Testing Library normalizes the page text, not the expected one. */
const brl = (value: number) => formatCurrency(value).replace(/\u00a0/g, ' ');

describe('PortfolioKpiCards', () => {
  it('shows the four cards of the financial page layout', async () => {
    render(<PortfolioKpiCards totals={overview.totals} />);
    for (const label of ['Patrimônio', 'Renda fixa', 'Renda variável', 'Lucro / prejuízo']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    const { applied, cash, gross } = overview.totals;
    expect(screen.getByText(`Aplicado ${brl(applied)} · caixa ${brl(cash)}`)).toBeInTheDocument();
    expect(await screen.findByText(brl(gross), {}, { timeout: 3000 })).toBeInTheDocument();
  });

  it('marks a gain with a plus sign and a loss without it', async () => {
    const { unmount } = render(<PortfolioKpiCards totals={overview.totals} />);
    expect(await screen.findByText(`+${brl(overview.totals.gain)}`, {}, { timeout: 3000 })).toBeInTheDocument();
    unmount();
    render(<PortfolioKpiCards totals={{ ...overview.totals, gain: -150, gain_percent: -1.5 }} />);
    expect(await screen.findByText('-R$ 150,00', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText(/^-1,50%/)).toHaveClass('text-destructive');
  });
});

describe('AllocationBars', () => {
  it('lists the groups largest first with value and share', () => {
    render(<AllocationBars allocation={overview.allocation} />);
    const rows = within(screen.getByRole('list', { name: 'Investido por tipo' })).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('CDB, LCI e LCA');
    expect(rows[0]).toHaveTextContent(formatPercent(overview.allocation[0].share, 0));
    expect(rows).toHaveLength(overview.allocation.length);
  });
});

describe('AssetTabs', () => {
  it('splits the assets in variable and fixed income and opens one', () => {
    const onSelect = vi.fn();
    render(<AssetTabs assets={overview.assets} closedAssets={overview.closed_assets} onSelect={onSelect} />);
    expect(screen.getByRole('tab', { name: 'Renda variável (3)' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByText('PETR4'));
    expect(onSelect).toHaveBeenCalledWith(7);
  });

  it('shows the stale quote warning', () => {
    render(<AssetTabs assets={overview.assets} closedAssets={overview.closed_assets} onSelect={vi.fn()} />);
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
