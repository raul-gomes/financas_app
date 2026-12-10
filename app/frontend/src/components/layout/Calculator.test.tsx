import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CalculatorButton } from './Calculator';

const mockToast = vi.fn();
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));

const result = () => screen.getByLabelText('Resultado').textContent;
const expression = () => screen.getByLabelText('Conta digitada').textContent;
const press = (...labels: string[]) => labels.forEach((label) => fireEvent.click(screen.getByRole('button', { name: label })));

beforeEach(() => mockToast.mockReset());

describe('CalculatorButton', () => {
  it('opens from the navbar and calculates with the keypad', () => {
    render(<CalculatorButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Calculadora' }));

    press('1', '2', '0', '+', '3', '5', ',', '9', '×', '2', '=');

    expect(result()).toBe('191,8');
    expect(expression()).toBe('120 + 35,9 × 2 =');
  });

  it('answers the keyboard', () => {
    render(<CalculatorButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Calculadora' }));
    const pad = screen.getByTestId('calculator');

    for (const key of ['2', '5', '0', '+', '1', '0', '%', 'Enter']) fireEvent.keyDown(pad, { key });
    expect(result()).toBe('275');

    fireEvent.keyDown(pad, { key: 'Delete' });
    expect(result()).toBe('0');
  });

  it('keeps the last result when closed and opened again', async () => {
    render(<CalculatorButton />);
    const trigger = screen.getByRole('button', { name: 'Calculadora' });
    fireEvent.click(trigger);
    press('9', '×', '9', '=');

    fireEvent.keyDown(screen.getByTestId('calculator'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('calculator')).toBeNull());
    fireEvent.click(trigger);

    expect(result()).toBe('81');
  });

  it('copies the result in pt-BR', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<CalculatorButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Calculadora' }));
    press('1', '2', '3', '4', ',', '5', '×', '2', '=');

    fireEvent.click(screen.getByRole('button', { name: 'Copiar resultado' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('2.469'));
    expect(mockToast).toHaveBeenCalledWith({ title: 'Copiado', description: '2.469' });
  });

  it('opens as a sheet in the mobile top bar', () => {
    render(<CalculatorButton compact />);
    fireEvent.click(screen.getByRole('button', { name: 'Calculadora' }));

    expect(screen.getByRole('dialog', { name: 'Calculadora' })).toBeInTheDocument();
    press('7', '÷', '2', '=');
    expect(result()).toBe('3,5');
  });
});
