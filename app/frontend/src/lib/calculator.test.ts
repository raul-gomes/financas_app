import { describe, it, expect } from 'vitest';
import {
  EMPTY_CALCULATOR,
  calculatorCopyText,
  calculatorDisplay,
  calculatorExpression,
  pressKey,
  type CalculatorKey,
  type CalculatorState,
} from './calculator';

/** Presses each key ("12,5" types digits and the comma; "+", "=", "%"... are operations). */
function type(keys: string, start: CalculatorState = EMPTY_CALCULATOR): CalculatorState {
  return [...keys.replace(/\s/g, '')].reduce(
    (state, key) => pressKey(state, (key === 'C' ? 'clear' : key === '<' ? 'backspace' : key) as CalculatorKey),
    start,
  );
}

describe('calculator', () => {
  it('starts at zero', () => {
    expect(calculatorDisplay(EMPTY_CALCULATOR)).toBe('0');
    expect(calculatorExpression(EMPTY_CALCULATOR)).toBe('');
  });

  it('does the four operations with multiplication and division first', () => {
    expect(calculatorDisplay(type('120+35,90×2='))).toBe('191,8');
    expect(calculatorDisplay(type('10−4÷2='))).toBe('8');
    expect(calculatorDisplay(type('7÷2='))).toBe('3,5');
  });

  it('shows the whole expression above the result', () => {
    const state = type('120+35,90×2');
    expect(calculatorExpression(state)).toBe('120 + 35,90 × 2');
    expect(calculatorDisplay(state)).toBe('2');
    expect(calculatorExpression(pressKey(state, '='))).toBe('120 + 35,90 × 2 =');
  });

  it('formats big results with thousands dots and avoids float noise', () => {
    expect(calculatorDisplay(type('1234×1000='))).toBe('1.234.000');
    expect(calculatorDisplay(type('0,1+0,2='))).toBe('0,3');
    expect(calculatorDisplay(type('10÷3='))).toBe('3,33333333');
  });

  it('percent: of the running total after + and −, a fraction after × and ÷', () => {
    expect(calculatorDisplay(type('250+10%='))).toBe('275');
    expect(calculatorDisplay(type('250−10%='))).toBe('225');
    expect(calculatorDisplay(type('250×10%='))).toBe('25');
    expect(calculatorDisplay(type('50%='))).toBe('0,5');
    expect(calculatorExpression(type('250+10%'))).toBe('250 + 10%');
  });

  it('an operator right after another replaces it', () => {
    expect(calculatorExpression(type('5+×'))).toBe('5 ×');
    expect(calculatorDisplay(type('5+×3='))).toBe('15');
  });

  it('continues from the result with an operator, or starts over with a digit', () => {
    const result = type('2+3=');
    expect(calculatorDisplay(type('×4=', result))).toBe('20');
    expect(calculatorExpression(type('×4', result))).toBe('5 × 4');
    expect(calculatorDisplay(type('9', result))).toBe('9');
    expect(calculatorExpression(type('9', result))).toBe('');
  });

  it('ignores a second comma and leading zeros', () => {
    expect(calculatorDisplay(type('1,2,3'))).toBe('1,23');
    expect(calculatorDisplay(type('007'))).toBe('7');
    expect(calculatorDisplay(type(','))).toBe('0,');
  });

  it('backspace erases the last digit and clear resets', () => {
    expect(calculatorDisplay(type('123<'))).toBe('12');
    expect(calculatorExpression(type('12+3<'))).toBe('12 +');
    expect(calculatorExpression(type('12+3<<'))).toBe('');
    expect(calculatorDisplay(type('12+3<<'))).toBe('12');
    expect(type('12+3C')).toEqual(EMPTY_CALCULATOR);
  });

  it('division by zero shows an error and the next digit starts over', () => {
    const error = type('5÷0=');
    expect(calculatorDisplay(error)).toBe('Erro');
    expect(calculatorDisplay(type('7', error))).toBe('7');
  });

  it('equals with a trailing operator ignores it', () => {
    expect(calculatorDisplay(type('8+='))).toBe('8');
  });

  it('caps the digits typed in one number', () => {
    expect(calculatorDisplay(type('12345678901234567890'))).toBe('123.456.789.012.345');
  });

  it('copies the shown value, never an error or a half-typed number', () => {
    expect(calculatorCopyText(type('1234,5×2='))).toBe('2.469');
    expect(calculatorCopyText(type('5÷0='))).toBeNull();
    expect(calculatorCopyText(type('12,'))).toBeNull();
  });
});
