/**
 * Investments screen: labels and the form rules shared by the asset and movement modals.
 * Valuation (gain, IR, quotes) is the backend's job; this file only validates what the
 * user types and builds the request payloads (docs/plano_investimentos.md).
 */
import { brToIso, isoToBr, toIsoDay } from '@/components/transactions/transactionFormModel';
import { formatCurrency, formatNumber } from '@/lib/format';
import type {
  AssetCreateInput,
  AssetKind,
  AssetUpdateInput,
  CashByBank,
  CashMovementInput,
  CashMovementKind,
  HistoryKind,
  Indexer,
  MoneySource,
  InvestmentAsset,
  MovementInput,
  MovementKind,
  PortfolioPeriod,
} from '@/types/investments';

/** Kinds held in units with a market price (B3 quote or Tesouro official price). */
const MARKET_KINDS: readonly AssetKind[] = ['tesouro', 'stock', 'fii', 'etf', 'bdr'];
/** Kinds valued by an indexer from the applied amount. */
const FIXED_KINDS: readonly AssetKind[] = ['cdb', 'lci', 'lca', 'tesouro'];

export const ASSET_KIND_LABELS: Record<AssetKind, string> = {
  cdb: 'CDB',
  lci: 'LCI',
  lca: 'LCA',
  tesouro: 'Tesouro Direto',
  stock: 'Ação',
  fii: 'FII',
  etf: 'ETF',
  bdr: 'BDR',
};

export const ASSET_GROUP_LABELS = { fixed: 'Renda fixa', variable: 'Renda variável' } as const;
export type AssetGroup = keyof typeof ASSET_GROUP_LABELS;

export const INDEXER_LABELS: Record<Indexer, string> = {
  cdi: '% do CDI',
  ipca: 'IPCA +',
  prefixed: 'Prefixado',
};

export const MOVEMENT_KIND_LABELS: Record<MovementKind, string> = {
  contribution: 'Aporte',
  redemption: 'Resgate',
};

/** Every line kind of the history. */
export const HISTORY_KIND_LABELS: Record<HistoryKind, string> = {
  contribution: 'Aporte',
  redemption: 'Resgate',
  maturity: 'Resgate no vencimento',
  deposit: 'Depósito no caixa',
  withdrawal: 'Retirada do caixa',
  adjustment: 'Ajuste do caixa',
};

export const CASH_KIND_LABELS: Record<CashMovementKind, string> = {
  deposit: 'Depositar',
  withdrawal: 'Retirar',
  adjustment: 'Ajustar saldo',
};

export const MONEY_SOURCE_LABELS: Record<MoneySource, string> = {
  cash: 'Caixa',
  external: 'Dinheiro novo',
};

/** Cash of one institution (0 when it has none). */
export function cashOf(cash: CashByBank, bankCode: string): number {
  return cash.find((row) => row.bank_code === bankCode)?.amount ?? 0;
}

export const PERIOD_LABELS: Record<PortfolioPeriod, string> = {
  '1m': '1M',
  '6m': '6M',
  '1y': '1A',
  all: 'Tudo',
};

/** Whether the kind is held in units (quantity x price) instead of an amount. */
export function isMarketKind(kind: AssetKind): boolean {
  return MARKET_KINDS.includes(kind);
}

/** Whether the kind has an indexer, rate and maturity (CDB/LCI/LCA). */
export function hasIndexer(kind: AssetKind): boolean {
  return FIXED_KINDS.includes(kind) && !isMarketKind(kind);
}

/** Section of the asset list. */
export function assetGroup(kind: AssetKind): AssetGroup {
  return FIXED_KINDS.includes(kind) ? 'fixed' : 'variable';
}

/**
 * @param indexer - CDB/LCI/LCA indexer.
 * @param rate - % of CDI or annual rate.
 * @returns "110% do CDI", "IPCA + 6,20% a.a.", "Prefixado 12,50% a.a." or null.
 */
export function describeRate(indexer: Indexer | null, rate: number | null): string | null {
  if (!indexer || rate === null) return null;
  if (indexer === 'cdi') return `${formatNumber(rate, { maximumFractionDigits: 2 })}% do CDI`;
  const annual = `${formatNumber(rate, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}% a.a.`;
  return indexer === 'ipca' ? `IPCA + ${annual}` : `Prefixado ${annual}`;
}

/**
 * Parses a pt-BR or canonical decimal ("1.234,56", "165,5", "1234.56").
 *
 * @returns The number, or null when blank or not a number.
 */
export function parseDecimal(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  const canonical = text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text;
  const value = Number(canonical);
  return Number.isFinite(value) ? value : null;
}

/** Strings typed in the asset modal (dates as dd/mm/aaaa). */
export interface AssetFormValues {
  kind: AssetKind;
  bank_code: string;
  name: string;
  ticker: string;
  indexer: Indexer;
  rate: string;
  maturity: string;
  date: string;
  quantity: string;
  unit_price: string;
  amount: string;
  /** Where the money of the first contribution comes from. */
  source: MoneySource;
}

export type AssetFormField = keyof AssetFormValues;
export type FormErrors<F extends string> = Partial<Record<F, string>>;

/** Strings typed in the movement modal. */
export interface MovementFormValues {
  kind: MovementKind;
  source: MoneySource;
  /** Set by the "Tudo" button; typing a quantity or amount by hand clears it. */
  redeem_all: boolean;
  date: string;
  quantity: string;
  unit_price: string;
  amount: string;
}

export type MovementFormField = keyof MovementFormValues;

function formatBrDay(date: Date): string {
  const [year, month, day] = toIsoDay(date).split('-');
  return `${day}/${month}/${year}`;
}

/** Blank asset form: a CDB at % of CDI applied today. */
export function emptyAssetForm(today: Date): AssetFormValues {
  return {
    kind: 'cdb',
    bank_code: '',
    name: '',
    ticker: '',
    indexer: 'cdi',
    rate: '',
    maturity: '',
    date: formatBrDay(today),
    quantity: '',
    unit_price: '',
    amount: '',
    source: 'external',
  };
}

/** Blank movement form: a contribution today. */
export function emptyMovementForm(today: Date): MovementFormValues {
  return {
    kind: 'contribution',
    source: 'external',
    redeem_all: false,
    date: formatBrDay(today),
    quantity: '',
    unit_price: '',
    amount: '',
  };
}

const MSG_REQUIRED = 'Obrigatório';
const MSG_POSITIVE = 'Informe um valor maior que zero';
const MSG_DATE = 'Data inválida';
const MSG_FUTURE = 'A data não pode ser futura';

/** Movement date: ISO, or an error when invalid or after today. */
function checkDate(raw: string, today: Date): { iso: string; error?: string } {
  const iso = brToIso(raw);
  if (!iso) return { iso, error: MSG_DATE };
  if (iso > toIsoDay(today)) return { iso, error: MSG_FUTURE };
  return { iso };
}

/** Positive number, or an error. */
function checkPositive(raw: string): { value: number | null; error?: string } {
  const value = parseDecimal(raw);
  if (value === null) return { value, error: MSG_REQUIRED };
  if (value <= 0) return { value, error: MSG_POSITIVE };
  return { value };
}

/** Money moved by a movement: units x price, or the amount. */
function movementTotal(movement: Pick<MovementInput, 'quantity' | 'unit_price' | 'amount'>): number {
  return movement.amount ?? (movement.quantity ?? 0) * (movement.unit_price ?? 0);
}

/** Error when a contribution paid from the cash goes above the balance of the institution. */
function cashShortage(bankName: string, available: number, total: number): string | undefined {
  return total > available + CASH_TOLERANCE ? `O caixa de ${bankName} tem ${formatCurrency(available)}` : undefined;
}

/** Rounding slack when comparing money with the cash balance. */
const CASH_TOLERANCE = 0.005;

/** Units x price (B3/Tesouro) or amount (CDB/LCI/LCA) of a movement. */
function checkMovementValues(
  kind: AssetKind,
  values: Pick<AssetFormValues, 'quantity' | 'unit_price' | 'amount'>,
  errors: FormErrors<'quantity' | 'unit_price' | 'amount'>,
): Pick<MovementInput, 'quantity' | 'unit_price' | 'amount'> {
  if (isMarketKind(kind)) {
    const quantity = checkPositive(values.quantity);
    const unitPrice = checkPositive(values.unit_price);
    if (quantity.error) errors.quantity = quantity.error;
    if (unitPrice.error) errors.unit_price = unitPrice.error;
    return { quantity: quantity.value, unit_price: unitPrice.value, amount: null };
  }
  const amount = checkPositive(values.amount);
  if (amount.error) errors.amount = amount.error;
  return { quantity: null, unit_price: null, amount: amount.value };
}

/**
 * Validates the new-asset modal.
 *
 * @param values - Typed values.
 * @param today - Local day (dates after it are refused).
 * @returns Field errors, and the payload when there are none.
 */
export function validateAssetForm(
  values: AssetFormValues,
  today: Date,
  cash: CashByBank = [],
): { errors: FormErrors<AssetFormField>; payload: AssetCreateInput | null } {
  const errors: FormErrors<AssetFormField> = {};
  const { kind } = values;
  if (!values.bank_code) errors.bank_code = 'Escolha a instituição';

  const ticker = values.ticker.trim().toUpperCase();
  if (isMarketKind(kind) && !ticker) errors.ticker = kind === 'tesouro' ? 'Escolha o título' : 'Informe o código';

  const date = checkDate(values.date, today);
  if (date.error) errors.date = date.error;

  let rate: number | null = null;
  let maturity: string | null = null;
  if (hasIndexer(kind)) {
    const checked = checkPositive(values.rate);
    rate = checked.value;
    if (checked.error) errors.rate = checked.error;
    maturity = brToIso(values.maturity) || null;
    if (!maturity) errors.maturity = values.maturity ? MSG_DATE : MSG_REQUIRED;
    else if (date.iso && maturity <= date.iso) errors.maturity = 'O vencimento deve ser depois da aplicação';
  }

  const movement = checkMovementValues(kind, values, errors);
  if (values.source === 'cash' && values.bank_code && !errors.quantity && !errors.unit_price && !errors.amount) {
    const bank = cash.find((row) => row.bank_code === values.bank_code);
    const shortage = cashShortage(bank?.bank_name ?? 'esta instituição', bank?.amount ?? 0, movementTotal(movement));
    if (shortage) errors.source = shortage;
  }
  if (Object.keys(errors).length > 0) return { errors, payload: null };

  const indexer = hasIndexer(kind) ? values.indexer : null;
  const name =
    values.name.trim() || (indexer ? `${ASSET_KIND_LABELS[kind]} ${describeRate(indexer, rate)}` : ticker);
  return {
    errors,
    payload: {
      kind,
      bank_code: values.bank_code,
      name,
      ticker: isMarketKind(kind) ? ticker : null,
      indexer,
      rate,
      maturity_date: maturity,
      first_movement: { kind: 'contribution', source: values.source, date: date.iso, ...movement },
    },
  };
}

/** Edit form prefilled from an asset (movement fields stay blank: they are not edited here). */
export function assetFormFromAsset(asset: InvestmentAsset, today: Date): AssetFormValues {
  return {
    ...emptyAssetForm(today),
    kind: asset.kind,
    bank_code: asset.bank_code,
    name: asset.name,
    ticker: asset.ticker ?? '',
    indexer: asset.indexer ?? 'cdi',
    rate: asset.rate === null ? '' : String(asset.rate),
    maturity: asset.maturity_date ? isoToBr(asset.maturity_date) : '',
  };
}

/**
 * Validates the edit modal: institution, name and, for CDB/LCI/LCA, indexer, rate and maturity.
 *
 * @returns Field errors, and the update payload when there are none.
 */
export function validateAssetUpdate(
  values: AssetFormValues,
): { errors: FormErrors<AssetFormField>; payload: AssetUpdateInput | null } {
  const errors: FormErrors<AssetFormField> = {};
  if (!values.bank_code) errors.bank_code = 'Escolha a instituição';
  const name = values.name.trim();
  if (!name) errors.name = MSG_REQUIRED;

  const indexed = hasIndexer(values.kind);
  let rate: number | null = null;
  let maturity: string | null = null;
  if (indexed) {
    const checked = checkPositive(values.rate);
    rate = checked.value;
    if (checked.error) errors.rate = checked.error;
    maturity = brToIso(values.maturity) || null;
    if (!maturity) errors.maturity = values.maturity ? MSG_DATE : MSG_REQUIRED;
  }

  if (Object.keys(errors).length > 0) return { errors, payload: null };
  return {
    errors,
    payload: { bank_code: values.bank_code, name, indexer: indexed ? values.indexer : null, rate, maturity_date: maturity },
  };
}

/**
 * Validates the contribution/redemption modal of one asset. A redemption cannot take more
 * units than held (B3/Tesouro) nor more than the gross value (CDB/LCI/LCA).
 *
 * @returns Field errors, and the payload when there are none.
 */
export function validateMovementForm(
  values: MovementFormValues,
  asset: InvestmentAsset,
  today: Date,
  cashAvailable: number,
): { errors: FormErrors<MovementFormField>; payload: MovementInput | null } {
  const errors: FormErrors<MovementFormField> = {};
  const date = checkDate(values.date, today);
  if (date.error) errors.date = date.error;
  const movement = checkMovementValues(asset.kind, values, errors);

  if (values.kind === 'redemption') {
    const held = asset.quantity ?? 0;
    if (movement.quantity !== null && !errors.quantity && movement.quantity > held) {
      errors.quantity = `Você tem ${formatNumber(held, { maximumFractionDigits: 8 })} unidade(s)`;
    }
    if (movement.amount !== null && !errors.amount && movement.amount > asset.gross) {
      errors.amount = 'O valor passa do saldo atual';
    }
  }

  const fromCash = values.kind === 'contribution' && values.source === 'cash';
  if (fromCash && !errors.quantity && !errors.unit_price && !errors.amount) {
    const shortage = cashShortage(asset.bank_name, cashAvailable, movementTotal(movement));
    if (shortage) errors.source = shortage;
  }

  if (Object.keys(errors).length > 0) return { errors, payload: null };
  const source = values.kind === 'contribution' ? values.source : null;
  const redeemAll = values.kind === 'redemption' && values.redeem_all;
  return { errors, payload: { kind: values.kind, source, date: date.iso, ...movement, redeem_all: redeemAll } };
}

/**
 * "Tudo" in the redemption form: every unit at the current price (B3/Tesouro) or the net
 * estimated value (CDB/LCI/LCA, what reaches the cash after income tax). The asset closes.
 */
export function redeemAllValues(values: MovementFormValues, asset: InvestmentAsset): MovementFormValues {
  if (isMarketKind(asset.kind)) {
    const price = asset.last_price ?? asset.average_price ?? 0;
    return { ...values, quantity: String(asset.quantity ?? 0), unit_price: String(price), redeem_all: true };
  }
  return { ...values, amount: String(asset.net_estimated), redeem_all: true };
}

/** Strings typed in the cash modal. */
export interface CashFormValues {
  kind: CashMovementKind;
  bank_code: string;
  date: string;
  amount: string;
}

export type CashFormField = keyof CashFormValues;

/** Blank cash form: a deposit today. */
export function emptyCashForm(today: Date): CashFormValues {
  return { kind: 'deposit', bank_code: '', date: formatBrDay(today), amount: '' };
}

/**
 * Validates a cash movement. A withdrawal cannot take more than the institution's cash; an
 * adjustment carries the correct balance (zero allowed).
 */
export function validateCashForm(
  values: CashFormValues,
  cash: CashByBank,
  today: Date,
): { errors: FormErrors<CashFormField>; payload: CashMovementInput | null } {
  const errors: FormErrors<CashFormField> = {};
  if (!values.bank_code) errors.bank_code = 'Escolha a instituição';
  const date = checkDate(values.date, today);
  if (date.error) errors.date = date.error;

  const amount = parseDecimal(values.amount);
  if (amount === null) errors.amount = MSG_REQUIRED;
  else if (values.kind === 'adjustment' ? amount < 0 : amount <= 0) errors.amount = MSG_POSITIVE;
  else if (values.kind === 'withdrawal' && values.bank_code) {
    const bank = cash.find((row) => row.bank_code === values.bank_code);
    const shortage = cashShortage(bank?.bank_name ?? 'esta instituição', bank?.amount ?? 0, amount);
    if (shortage) errors.amount = shortage;
  }

  if (Object.keys(errors).length > 0 || amount === null) return { errors, payload: null };
  return { errors, payload: { kind: values.kind, bank_code: values.bank_code, date: date.iso, amount } };
}
