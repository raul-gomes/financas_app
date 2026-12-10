/**
 * Pure state machine of the navbar calculator (no `eval`): keys in, display and expression out.
 *
 * - Multiplication and division before addition and subtraction (120 + 35,90 × 2 = 191,80).
 * - Percent: after + or − it is a share of the running total (250 + 10% = 275); after × or ÷,
 *   or alone, it is a fraction (250 × 10% = 25; 50% = 0,5).
 * - Numbers are typed and shown in pt-BR (comma for decimals, dots for thousands).
 */

export type CalculatorOperator = '+' | '−' | '×' | '÷';
export type CalculatorKey =
  | '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'
  | ',' | '%' | '=' | 'backspace' | 'clear'
  | CalculatorOperator;

interface Operand {
  /** As typed, pt-BR without thousands dots ("35,90"). */
  text: string;
  percent: boolean;
}

type Item = Operand | CalculatorOperator;

export interface CalculatorState {
  items: Item[];
  /** Result of the last "=" (null while typing). */
  result: number | null;
  error: boolean;
}

export const EMPTY_CALCULATOR: CalculatorState = { items: [], result: null, error: false };

/** Most digits in one number (keeps results exact in a double). */
const MAX_DIGITS = 15;
/** Decimals kept in results (drops float noise such as 0,30000000000000004). */
const RESULT_DECIMALS = 8;
const OPERATORS: readonly string[] = ['+', '−', '×', '÷'];

const isOperator = (item: Item | undefined): item is CalculatorOperator =>
  typeof item === 'string' && OPERATORS.includes(item);

const resultFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: RESULT_DECIMALS });

/** Typed operand text with thousands dots ("1234,5" -> "1.234,5"). */
function formatTyped(text: string): string {
  const [integer, decimals] = text.split(',');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return decimals === undefined ? grouped : `${grouped},${decimals}`;
}

function toNumber(operand: Operand): number {
  return Number(operand.text.replace(',', '.')) || 0;
}

function round(value: number): number {
  return Number(value.toFixed(RESULT_DECIMALS));
}

/** Value of the items (a trailing operator is ignored); null on division by zero. */
function evaluate(items: Item[]): number | null {
  const list = isOperator(items[items.length - 1]) ? items.slice(0, -1) : items;
  if (list.length === 0) return 0;
  const first = list[0] as Operand;
  let total = 0;
  let term = first.percent ? toNumber(first) / 100 : toNumber(first);
  for (let i = 1; i < list.length; i += 2) {
    const operator = list[i] as CalculatorOperator;
    const operand = list[i + 1] as Operand;
    const number = toNumber(operand);
    if (operator === '+' || operator === '−') {
      total += term;
      const value = operand.percent ? (total * number) / 100 : number;
      term = operator === '+' ? value : -value;
    } else {
      const value = operand.percent ? number / 100 : number;
      if (operator === '÷' && value === 0) return null;
      term = operator === '×' ? term * value : term / value;
    }
  }
  return round(total + term);
}

/** Operand text of a result, to keep calculating from it. */
function resultOperand(result: number): Operand {
  return { text: String(result).replace('.', ','), percent: false };
}

function typeInto(state: CalculatorState, key: string): CalculatorState {
  const fresh = state.result !== null || state.error;
  const items = fresh ? [] : [...state.items];
  const last = items[items.length - 1];
  if (last === undefined || isOperator(last)) {
    items.push({ text: key === ',' ? '0,' : key, percent: false });
    return { items, result: null, error: false };
  }
  if (last.percent) return state;
  let text = last.text;
  if (key === ',') {
    if (text.includes(',')) return state;
    text += ',';
  } else {
    if (text.replace(',', '').length >= MAX_DIGITS) return state;
    text = text === '0' ? key : text + key;
  }
  items[items.length - 1] = { ...last, text };
  return { items, result: null, error: false };
}

/** The state after pressing ``key``. */
export function pressKey(state: CalculatorState, key: CalculatorKey): CalculatorState {
  if (key === 'clear') return EMPTY_CALCULATOR;
  if (/^[0-9,]$/.test(key)) return typeInto(state, key);
  if (state.error) return state;

  if (isOperator(key)) {
    const items = state.result !== null ? [resultOperand(state.result)] : [...state.items];
    if (items.length === 0) items.push({ text: '0', percent: false });
    if (isOperator(items[items.length - 1])) items[items.length - 1] = key;
    else items.push(key);
    return { items, result: null, error: false };
  }

  if (key === '%') {
    if (state.result !== null) return state;
    const last = state.items[state.items.length - 1];
    if (last === undefined || isOperator(last) || last.percent) return state;
    return { ...state, items: [...state.items.slice(0, -1), { ...last, percent: true }] };
  }

  if (key === 'backspace') {
    if (state.result !== null) return state;
    const items = [...state.items];
    const last = items.pop();
    if (last !== undefined && !isOperator(last)) {
      if (last.percent) items.push({ ...last, percent: false });
      else if (last.text.length > 1 && last.text !== '0,') items.push({ ...last, text: last.text.slice(0, -1) });
    }
    return { ...state, items };
  }

  // '='
  if (state.result !== null || state.items.length === 0) return state;
  const items = isOperator(state.items[state.items.length - 1]) ? state.items.slice(0, -1) : state.items;
  const result = evaluate(items);
  return result === null ? { items, result: null, error: true } : { items, result, error: false };
}

/** Big number: the result, the number being typed, or the running value after an operator. */
export function calculatorDisplay(state: CalculatorState): string {
  if (state.error) return 'Erro';
  if (state.result !== null) return resultFormat.format(state.result);
  const last = state.items[state.items.length - 1];
  if (last === undefined) return '0';
  if (isOperator(last)) {
    const value = evaluate(state.items);
    return value === null ? 'Erro' : resultFormat.format(value);
  }
  return formatTyped(last.text) + (last.percent ? '%' : '');
}

/** Small line above: the expression typed ("120 + 35,90 × 2"), with " =" after a result. */
export function calculatorExpression(state: CalculatorState): string {
  if (state.items.length <= 1 && state.result === null && !state.error) return '';
  const text = state.items
    .map((item) => (isOperator(item) ? item : formatTyped(item.text) + (item.percent ? '%' : '')))
    .join(' ');
  return state.result !== null || state.error ? `${text} =` : text;
}

/** The value to copy (pt-BR, as shown), or null when there is nothing to copy. */
export function calculatorCopyText(state: CalculatorState): string | null {
  if (state.error) return null;
  const display = calculatorDisplay(state);
  return display.endsWith('%') || display.endsWith(',') ? null : display;
}
