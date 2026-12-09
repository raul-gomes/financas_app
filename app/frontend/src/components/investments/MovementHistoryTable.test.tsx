import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithQuery } from '@/test/queryWrapper';
import { createInvestmentsMock, type InvestmentsMock } from '@/lib/investmentsMock';
import { MovementHistoryTable } from './MovementHistoryTable';

let mock: InvestmentsMock;

vi.mock('@/hooks/queries/useInvestmentQueries', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/hooks/queries/useInvestmentQueries')>();
  return { ...original, MOVEMENT_HISTORY_PAGE_SIZE: 4 };
});

vi.mock('@/services/investmentService', () => ({
  InvestmentService: {
    getMovements: async (filter: Parameters<InvestmentsMock['movements']>[0]) => mock.movements({ ...filter, limit: 4 }),
  },
}));

beforeEach(() => {
  mock = createInvestmentsMock();
});

describe('MovementHistoryTable', () => {
  it('lists the newest movements with the totals of the whole filter', async () => {
    renderWithQuery(<MovementHistoryTable institution={null} period="all" onSelectAsset={vi.fn()} />);
    const table = await screen.findByRole('table', { name: 'Histórico de aportes e resgates' });
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 4 + 1);
    expect(screen.getByText('10 movimentos')).toBeInTheDocument();
    expect(within(table).getByText('Total aportado')).toBeInTheDocument();
  });

  it('loads the next page', async () => {
    renderWithQuery(<MovementHistoryTable institution={null} period="all" onSelectAsset={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Carregar mais' }));
    const table = screen.getByRole('table', { name: 'Histórico de aportes e resgates' });
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(1 + 8 + 1));
  });

  it('filters by movement kind and opens the asset of a row', async () => {
    const onSelectAsset = vi.fn();
    renderWithQuery(<MovementHistoryTable institution={null} period="all" onSelectAsset={onSelectAsset} />);
    await screen.findByRole('table', { name: 'Histórico de aportes e resgates' });
    fireEvent.click(screen.getByRole('radio', { name: 'Resgates' }));
    await waitFor(() => expect(screen.getByText('1 movimento')).toBeInTheDocument());
    fireEvent.click(screen.getAllByRole('button', { name: /Tesouro Selic 2029/ })[0]);
    expect(onSelectAsset).toHaveBeenCalledWith(5);
  });
});
