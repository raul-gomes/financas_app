import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithQuery } from '@/test/queryWrapper';
import { createInvestmentsMock, type InvestmentsMock } from '@/lib/investmentsMock';
import Investments from './Investments';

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
    addCashMovement: async (input: Parameters<InvestmentsMock['addCashMovement']>[0]) => mock.addCashMovement(input),
    updateMaturityAmount: async (id: number, movementId: number, amount: number) => mock.updateMaturityAmount(id, movementId, amount),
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
      <option value="077">Banco Inter</option>
    </select>
  ),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mock = createInvestmentsMock();
});

describe('Investments page', () => {
  it('shows the KPIs, the chart, the allocation, the asset tabs and the history', async () => {
    renderWithQuery(<Investments />);
    expect(await screen.findByText('Patrimônio')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Renda variável (3)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Renda fixa (5)' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Investido por tipo' })).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Histórico de aportes e resgates' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Evolução da carteira/ })).toBeInTheDocument();
    expect(screen.getByText(/Dados de exemplo/)).toBeInTheDocument();
    expect(screen.getByText(/Cotação de 05\/12\/2026/)).toBeInTheDocument();
  });

  it('filters everything by institution', async () => {
    renderWithQuery(<Investments />);
    await screen.findByText('PETR4');
    fireEvent.click(screen.getByRole('radio', { name: /Nubank/ }));
    await waitFor(() => expect(screen.queryByText('PETR4')).not.toBeInTheDocument());
    expect(screen.getByRole('tab', { name: 'Renda fixa (1)' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Petrobras PN')).not.toBeInTheDocument());
  });

  it('opens an asset and registers a contribution paid from the cash of its institution', async () => {
    renderWithQuery(<Investments />);
    fireEvent.click(await screen.findByText('PETR4'));
    const detail = await screen.findByRole('dialog');
    expect(await within(detail).findByText('Movimentos')).toBeInTheDocument();
    fireEvent.click(within(detail).getByRole('button', { name: /Aportar/ }));

    const form = await screen.findByRole('dialog', { name: /Aporte · Petrobras PN/ });
    // XP has 1.500 in cash, so the cash comes selected.
    expect(within(form).getByRole('radio', { name: /Caixa/ })).toHaveAttribute('aria-checked', 'true');
    fireEvent.change(within(form).getByLabelText('Quantidade'), { target: { value: '10' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(mock.assetDetail(7).asset.quantity).toBe(210));
    const xpCash = mock.overview(null, 'all').cash.by_bank.find((b) => b.bank_code === '102')!.amount;
    expect(xpCash).toBeCloseTo(1500 - 10 * 38.12, 2);
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Aporte registrado' }));
  });

  it('refuses a contribution from the cash above its balance', async () => {
    renderWithQuery(<Investments />);
    fireEvent.click(await screen.findByText('PETR4'));
    fireEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: /Aportar/ }));
    const form = await screen.findByRole('dialog', { name: /Aporte · Petrobras PN/ });
    fireEvent.change(within(form).getByLabelText('Quantidade'), { target: { value: '100' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText(/^O caixa de XP Investimentos tem/)).toBeInTheDocument();
  });

  it('keeps a matured title in the Encerrados tab and lets the received amount be edited', async () => {
    renderWithQuery(<Investments />);
    const tab = await screen.findByRole('tab', { name: 'Encerrados (1)' });
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
    fireEvent.click(await screen.findByText('CDB Inter 105% do CDI'));
    const detail = await screen.findByRole('dialog');
    expect(await within(detail).findByText(/Encerrado em 01\/10\/2026/)).toBeInTheDocument();
    expect(within(detail).queryByRole('button', { name: /Aportar/ })).not.toBeInTheDocument();
    fireEvent.click(within(detail).getByRole('button', { name: 'Editar valor recebido no vencimento' }));

    const form = await screen.findByRole('dialog', { name: 'Valor recebido no vencimento' });
    fireEvent.change(within(form).getByLabelText('Valor que caiu na conta'), { target: { value: '5400' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(mock.assetDetail(9).asset.realized?.returned).toBe(5400));
  });

  it('deposits into the cash from the Caixa card', async () => {
    renderWithQuery(<Investments />);
    fireEvent.click(await screen.findByRole('button', { name: /Caixa: ver por instituição/ }));
    const cash = await screen.findByRole('dialog', { name: 'Caixa' });
    fireEvent.click(within(cash).getByRole('button', { name: 'Depositar' }));
    const form = await screen.findByRole('dialog', { name: /Depositar · Caixa/ });
    fireEvent.change(within(form).getByLabelText('Instituição'), { target: { value: '102' } });
    fireEvent.change(within(form).getByLabelText('Valor'), { target: { value: '250' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(mock.overview(null, 'all').cash.by_bank.find((b) => b.bank_code === '102')!.amount).toBe(1750),
    );
  });

  it('refuses to sell more units than held', async () => {
    renderWithQuery(<Investments />);
    fireEvent.click(await screen.findByText('PETR4'));
    fireEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: /Resgatar/ }));
    const form = await screen.findByRole('dialog', { name: /Resgate · Petrobras PN/ });
    fireEvent.change(within(form).getByLabelText('Quantidade'), { target: { value: '500' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText('Você tem 200 unidade(s)')).toBeInTheDocument();
  });

  it('creates a CDB from the new investment form', async () => {
    renderWithQuery(<Investments />);
    fireEvent.click(await screen.findByRole('button', { name: 'Novo' }));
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
    fireEvent.click(await screen.findByRole('button', { name: 'Novo' }));
    const form = await screen.findByRole('dialog', { name: 'Novo investimento' });
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText('Escolha a instituição')).toBeInTheDocument();
  });

  it('redeems everything with the Tudo button and closes the asset', async () => {
    renderWithQuery(<Investments />);
    fireEvent.click(await screen.findByText('PETR4'));
    fireEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: /Resgatar/ }));
    const form = await screen.findByRole('dialog', { name: /Resgate · Petrobras PN/ });
    fireEvent.click(within(form).getByRole('button', { name: 'Tudo' }));
    expect(within(form).getByLabelText('Quantidade')).toHaveValue('200');
    expect(within(form).getByRole('status')).toHaveTextContent(/será encerrado/);
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(mock.overview(null, 'all').closed_assets.map((a) => a.id)).toContain(7));
  });
});
