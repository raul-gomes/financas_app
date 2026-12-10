import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithQuery } from '@/test/queryWrapper';
import { createInvestmentsMock, type InvestmentsMock } from '@/test/fakeInvestmentsApi';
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
    renderWithQuery(<MovementHistoryPanel institution={null} period="all" onSelectAsset={vi.fn()} onNewAsset={vi.fn()} cashTotal={6200} onOpenCash={vi.fn()} />);
    const list = await screen.findByRole('list', { name: 'Histórico de aportes e resgates' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText('14 movimentos')).toBeInTheDocument();
    const cards = screen.getByRole('list', { name: 'Totais do histórico' });
    const [contributions, cash] = within(cards).getAllByRole('listitem');
    expect(contributions).toHaveTextContent(/^Aportes/);
    expect(cash).toHaveTextContent(/^Caixa/);
  });

  it('loads the next page', async () => {
    renderWithQuery(<MovementHistoryPanel institution={null} period="all" onSelectAsset={vi.fn()} onNewAsset={vi.fn()} cashTotal={6200} onOpenCash={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Carregar mais' }));
    const list = screen.getByRole('list', { name: 'Histórico de aportes e resgates' });
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(8));
  });

  it('filters by movement kind and opens the asset of a row', async () => {
    const onSelectAsset = vi.fn();
    renderWithQuery(<MovementHistoryPanel institution={null} period="all" onSelectAsset={onSelectAsset} onNewAsset={vi.fn()} cashTotal={6200} onOpenCash={vi.fn()} />);
    await screen.findByRole('list', { name: 'Histórico de aportes e resgates' });
    fireEvent.click(screen.getByRole('radio', { name: 'Resgates' }));
    await waitFor(() => expect(screen.getByText('2 movimentos')).toBeInTheDocument());
    fireEvent.click(screen.getAllByRole('button', { name: /Tesouro Selic 2029/ })[0]);
    expect(onSelectAsset).toHaveBeenCalledWith(5);
  });

  it('opens the new investment form from the panel', async () => {
    const onNewAsset = vi.fn();
    renderWithQuery(<MovementHistoryPanel institution={null} period="all" onSelectAsset={vi.fn()} onNewAsset={onNewAsset} cashTotal={6200} onOpenCash={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Novo' }));
    expect(onNewAsset).toHaveBeenCalled();
  });

  it('opens the cash breakdown from the Caixa card and lists cash movements under its filter', async () => {
    const onOpenCash = vi.fn();
    renderWithQuery(
      <MovementHistoryPanel institution={null} period="all" onSelectAsset={vi.fn()} onNewAsset={vi.fn()} cashTotal={6200} onOpenCash={onOpenCash} />,
    );
    fireEvent.click(await screen.findByRole('button', { name: /Caixa/ }));
    expect(onOpenCash).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: 'Caixa' }));
    await waitFor(() => expect(screen.getByText('1 movimento')).toBeInTheDocument());
    expect(screen.getByText(/Depósito no caixa/)).toBeInTheDocument();
  });
});
