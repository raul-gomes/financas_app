import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithQuery } from '@/test/queryWrapper';
import { createInvestmentsMock, type InvestmentsMock } from '@/lib/investmentsMock';
import { MemoryRouter } from 'react-router';
import InvestmentsPage from './Investments';

// The tests drive the current layout (D); A-C are throwaway prototype variants.
const Investments = () => (
  <MemoryRouter initialEntries={['/investments?variant=D']}>
    <InvestmentsPage />
  </MemoryRouter>
);

let mock: InvestmentsMock;
const mockToast = vi.fn();

vi.mock('@/services/investmentService', () => ({
  InvestmentService: {
    getOverview: async (institution: string | null, period: 'all') => mock.overview(institution, period),
    getAsset: async (id: number) => mock.assetDetail(id),
    createAsset: async (input: Parameters<InvestmentsMock['createAsset']>[0]) => mock.createAsset(input),
    updateAsset: async (id: number, input: Parameters<InvestmentsMock['updateAsset']>[1]) => mock.updateAsset(id, input),
    deleteAsset: async (id: number) => mock.deleteAsset(id),
    addMovement: async (id: number, input: Parameters<InvestmentsMock['addMovement']>[1]) => mock.addMovement(id, input),
    deleteMovement: async (id: number, movementId: number) => mock.deleteMovement(id, movementId),
    lookup: async (kind: 'stock', query: string) => mock.lookup(kind, query),
    getMovements: async (filter: Parameters<InvestmentsMock['movements']>[0]) => mock.movements(filter),
  },
}));

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));

// The real BankSelect loads the user's banks from the API (Radix select, not usable in jsdom).
vi.mock('@/components/ui/bank-select', () => ({
  BankSelect: ({ value, onValueChange }: { value?: string; onValueChange: (code: string | undefined) => void }) => (
    <select aria-label="Instituição" value={value ?? ''} onChange={(event) => onValueChange(event.target.value || undefined)}>
      <option value="">—</option>
      <option value="260">Nubank</option>
      <option value="102">XP Investimentos</option>
    </select>
  ),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mock = createInvestmentsMock();
});

describe('Investments page', () => {
  it('shows the totals, the chart and the assets grouped by fixed and variable income', async () => {
    renderWithQuery(<Investments />);
    expect(await screen.findByText('Valor atual (bruto)')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Renda fixa' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Renda variável' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Evolução da carteira/ })).toBeInTheDocument();
    expect(screen.getByText(/Dados de exemplo/)).toBeInTheDocument();
    expect(screen.getByText(/Cotação de 05\/12\/2026/)).toBeInTheDocument();
  });

  it('filters everything by institution', async () => {
    renderWithQuery(<Investments />);
    await screen.findAllByText('Petrobras PN');
    fireEvent.click(screen.getByRole('radio', { name: /Nubank/ }));
    await waitFor(() => expect(screen.queryByText('Petrobras PN')).not.toBeInTheDocument());
    expect(screen.getAllByText('CDB Nubank 110% do CDI').length).toBeGreaterThan(0);
  });

  it('opens an asset and registers a contribution', async () => {
    renderWithQuery(<Investments />);
    fireEvent.click((await screen.findAllByText('Petrobras PN'))[0]);
    const detail = await screen.findByRole('dialog');
    expect(await within(detail).findByText('Movimentos')).toBeInTheDocument();
    fireEvent.click(within(detail).getByRole('button', { name: /Aportar/ }));

    const form = await screen.findByRole('dialog', { name: /Aporte · Petrobras PN/ });
    fireEvent.change(within(form).getByLabelText('Quantidade'), { target: { value: '50' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(mock.assetDetail(7).asset.quantity).toBe(250));
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Aporte registrado' }));
  });

  it('refuses to sell more units than held', async () => {
    renderWithQuery(<Investments />);
    fireEvent.click((await screen.findAllByText('Petrobras PN'))[0]);
    fireEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: /Resgatar/ }));
    const form = await screen.findByRole('dialog', { name: /Resgate · Petrobras PN/ });
    fireEvent.change(within(form).getByLabelText('Quantidade'), { target: { value: '500' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText('Você tem 200 unidade(s)')).toBeInTheDocument();
  });

  it('creates a CDB from the new investment form', async () => {
    renderWithQuery(<Investments />);
    fireEvent.click(await screen.findByRole('button', { name: /Novo investimento/ }));
    const form = await screen.findByRole('dialog', { name: 'Novo investimento' });
    fireEvent.change(within(form).getByLabelText('Instituição'), { target: { value: '260' } });
    fireEvent.change(within(form).getByLabelText('Percentual do CDI (%)'), { target: { value: '120' } });
    fireEvent.change(within(form).getByLabelText('Vencimento'), { target: { value: '01012030' } });
    fireEvent.change(within(form).getByLabelText('Valor aplicado'), { target: { value: '5000' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));

    expect((await screen.findAllByText('CDB 120% do CDI')).length).toBeGreaterThan(0);
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Investimento cadastrado' }));
  });

  it('shows the required-field errors of an empty form', async () => {
    renderWithQuery(<Investments />);
    fireEvent.click(await screen.findByRole('button', { name: /Novo investimento/ }));
    const form = await screen.findByRole('dialog', { name: 'Novo investimento' });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText('Escolha a instituição')).toBeInTheDocument();
  });
});
