import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BalanceSummary } from './BalanceSummary';

describe('BalanceSummary', () => {
  it('shows the in and out cards and the balance line with the given labels', async () => {
    render(
      <BalanceSummary
        inLabel="Aportado"
        inValue={1500}
        outLabel="Resgatado"
        outValue={500}
        balanceLabel="Líquido no período"
        balance={1000}
      />,
    );
    expect(screen.getByText('Aportado')).toBeInTheDocument();
    expect(screen.getByText('Resgatado')).toBeInTheDocument();
    expect(screen.getByText('Líquido no período: R$ 1.000,00')).toHaveClass('text-success');
    expect(await screen.findByText('R$ 1.500,00', {}, { timeout: 3000 })).toBeInTheDocument();
  });

  it('paints a negative balance as destructive', () => {
    render(
      <BalanceSummary inLabel="Entradas" inValue={100} outLabel="Saídas" outValue={300} balanceLabel="Balanço Mensal" balance={-200} />,
    );
    expect(screen.getByText('Balanço Mensal: -R$ 200,00')).toHaveClass('text-destructive');
  });
});
