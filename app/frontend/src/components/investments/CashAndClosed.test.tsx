import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createInvestmentsMock } from '@/test/fakeInvestmentsApi';
import { formatCurrency } from '@/lib/format';
import { AssetTabs } from './AssetTabs';
import { CashModal } from './CashModal';
import { CashMovementModal } from './CashMovementModal';

const overview = createInvestmentsMock().overview(null, 'all');
/** formatCurrency with a plain space: Testing Library normalizes the page text, not the expected one. */
const brl = (value: number) => formatCurrency(value).replace(/\u00a0/g, ' ');

// The real BankSelect loads the user's banks from the API (Radix select, not usable in jsdom).
vi.mock('@/components/ui/bank-select', () => ({
  BankSelect: ({ value, onValueChange }: { value?: string; onValueChange: (code: string | undefined) => void }) => (
    <select aria-label="Instituição" value={value ?? ''} onChange={(event) => onValueChange(event.target.value || undefined)}>
      <option value="">—</option>
      <option value="102">XP Investimentos</option>
      <option value="077">Banco Inter</option>
    </select>
  ),
}));

describe('AssetTabs closed assets', () => {
  it('lists matured assets in the Encerrados tab with their result', () => {
    render(<AssetTabs assets={overview.assets} closedAssets={overview.closed_assets} onSelect={vi.fn()} />);
    const tab = screen.getByRole('tab', { name: 'Encerrados (1)' });
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
    expect(screen.getByText('CDB Inter 105% do CDI')).toBeInTheDocument();
    expect(screen.getByText(/Encerrado em 01\/10\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/voltou/)).toBeInTheDocument();
  });
});

describe('CashModal', () => {
  it('shows the cash bank by bank and opens the movement actions', () => {
    const onAction = vi.fn();
    render(<CashModal open onOpenChange={vi.fn()} cash={overview.cash} onAction={onAction} />);
    const list = screen.getByRole('list', { name: 'Caixa por instituição' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(overview.cash.by_bank.length);
    expect(within(list).getByText('XP Investimentos')).toBeInTheDocument();
    expect(within(list).getByText(brl(1500))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retirar' }));
    expect(onAction).toHaveBeenCalledWith('withdrawal');
  });
});

describe('CashMovementModal', () => {
  it('refuses a withdrawal above the cash and sends a valid one', () => {
    const onSubmit = vi.fn();
    render(<CashMovementModal open onOpenChange={vi.fn()} initialKind="withdrawal" cash={overview.cash.by_bank} onSubmit={onSubmit} />);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Instituição'), { target: { value: '102' } });
    fireEvent.change(within(dialog).getByLabelText('Valor'), { target: { value: '9000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(within(dialog).getByText(`O caixa de XP Investimentos tem ${brl(1500)}`)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText('Valor'), { target: { value: '500' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ kind: 'withdrawal', bank_code: '102', amount: 500 }));
  });

  it('asks for the correct balance when adjusting', () => {
    render(<CashMovementModal open onOpenChange={vi.fn()} initialKind="adjustment" cash={overview.cash.by_bank} onSubmit={vi.fn()} />);
    expect(screen.getByLabelText('Saldo correto')).toBeInTheDocument();
  });
});
