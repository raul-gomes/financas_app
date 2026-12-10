import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PortfolioChart } from './PortfolioChart';

const SERIES = [
  { date: '2026-12-06', invested: 1000, gross: 1000 },
  { date: '2026-12-07', invested: 1000, gross: 1012.5 },
  { date: '2026-12-08', invested: 1500, gross: 1530 },
];

describe('PortfolioChart', () => {
  it('draws the value area and the invested line and reads the last day by default', () => {
    render(<PortfolioChart series={SERIES} />);
    expect(screen.getByTestId('gross-area').getAttribute('d')).toMatch(/^M/);
    expect(screen.getByTestId('invested-line').getAttribute('d')).toMatch(/^M/);
    expect(screen.getByRole('status')).toHaveTextContent('08/12/2026');
    expect(screen.getByRole('status')).toHaveTextContent('+R$ 30,00');
  });

  it('moves the reading with the arrow keys', () => {
    render(<PortfolioChart series={SERIES} />);
    const chart = screen.getByRole('img', { name: /Evolução da carteira/ });
    fireEvent.keyDown(chart, { key: 'ArrowLeft' });
    expect(screen.getByRole('status')).toHaveTextContent('07/12/2026');
    expect(screen.getByRole('status')).toHaveTextContent('R$ 1.012,50');
    fireEvent.keyDown(chart, { key: 'ArrowRight' });
    fireEvent.keyDown(chart, { key: 'ArrowRight' });
    expect(screen.getByRole('status')).toHaveTextContent('08/12/2026');
  });

  it('says when there is no data in the period', () => {
    render(<PortfolioChart series={[]} />);
    expect(screen.getByText('Sem dados no período.')).toBeInTheDocument();
  });
});
