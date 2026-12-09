import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithQuery } from '@/test/queryWrapper';
import { createInvestmentsMock, type InvestmentsMock } from '@/lib/investmentsMock';
import { MovementHistoryPanel } from './MovementHistoryPanel';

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

describe('MovementHistoryPanel', () => {
  it('lists the newest movements with the totals of the whole filter on top', async () => {
    renderWithQuery(<MovementHistoryPanel institution={null} period="all" onSelectAsset={vi.fn()} onNewAsset={vi.fn()} />);
    const list = await screen.findByRole('list', { name: 'Histórico de aportes e resgates' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText('10 movimentos')).toBeInTheDocument();
    const cards = screen.getByRole('list', { name: 'Totais do histórico' });
    expect(within(cards).getAllByRole('listitem').map((card) => card.querySelector('p')?.textContent)).toEqual([
      'Total aportado',
      'Total resgatado',
      'Líquido',
    ]);
    expect(screen.queryByText(/Líquido no período/)).not.toBeInTheDocument();
  });

  it('loads the next page', async () => {
    renderWithQuery(<MovementHistoryPanel institution={null} period="all" onSelectAsset={vi.fn()} onNewAsset={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Carregar mais' }));
    const list = screen.getByRole('list', { name: 'Histórico de aportes e resgates' });
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(8));
  });

  it('filters by movement kind and opens the asset of a row', async () => {
    const onSelectAsset = vi.fn();
    renderWithQuery(<MovementHistoryPanel institution={null} period="all" onSelectAsset={onSelectAsset} onNewAsset={vi.fn()} />);
    await screen.findByRole('list', { name: 'Histórico de aportes e resgates' });
    fireEvent.click(screen.getByRole('radio', { name: 'Resgates' }));
    await waitFor(() => expect(screen.getByText('1 movimento')).toBeInTheDocument());
    fireEvent.click(screen.getAllByRole('button', { name: /Tesouro Selic 2029/ })[0]);
    expect(onSelectAsset).toHaveBeenCalledWith(5);
  });

  it('opens the new investment form from the panel', async () => {
    const onNewAsset = vi.fn();
    renderWithQuery(<MovementHistoryPanel institution={null} period="all" onSelectAsset={vi.fn()} onNewAsset={onNewAsset} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Novo' }));
    expect(onNewAsset).toHaveBeenCalled();
  });
});
