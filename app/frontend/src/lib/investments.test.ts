import { describe, expect, it } from 'vitest';
import {
  assetFormFromAsset,
  assetGroup,
  describeRate,
  emptyAssetForm,
  emptyMovementForm,
  isMarketKind,
  validateAssetForm,
  emptyCashForm,
  redeemAllValues,
  validateAssetUpdate,
  validateCashForm,
  validateMovementForm,
} from './investments';
import type { InvestmentAsset } from '@/types/investments';
import { formatCurrency } from '@/lib/format';

const TODAY = new Date(2026, 11, 9);

function asset(overrides: Partial<InvestmentAsset> = {}): InvestmentAsset {
  return {
    id: 1,
    kind: 'fii',
    name: 'CSHG Logística',
    ticker: 'HGLG11',
    bank_code: '102',
    bank_name: 'XP',
    indexer: null,
    rate: null,
    maturity_date: null,
    currency: 'BRL',
    quantity: 100,
    average_price: 160,
    last_price: 166.3,
    invested: 16000,
    gross: 16630,
    net_estimated: 16630,
    gain: 630,
    gain_percent: 3.94,
    quote_date: '2026-12-08',
    quote_stale: false,
    status: 'active',
    closed_at: null,
    realized: null,
    ...overrides,
  };
}

describe('asset kinds', () => {
  it('B3 assets and Tesouro are held in units; CDB/LCI/LCA by amount', () => {
    expect(isMarketKind('stock')).toBe(true);
    expect(isMarketKind('tesouro')).toBe(true);
    expect(isMarketKind('cdb')).toBe(false);
    expect(isMarketKind('lca')).toBe(false);
  });

  it('groups fixed income apart from variable income', () => {
    expect(assetGroup('tesouro')).toBe('fixed');
    expect(assetGroup('lci')).toBe('fixed');
    expect(assetGroup('etf')).toBe('variable');
  });
});

describe('describeRate', () => {
  it('describes each indexer in pt-BR', () => {
    expect(describeRate('cdi', 110)).toBe('110% do CDI');
    expect(describeRate('ipca', 6.2)).toBe('IPCA + 6,20% a.a.');
    expect(describeRate('prefixed', 12.5)).toBe('Prefixado 12,50% a.a.');
  });

  it('returns null without indexer or rate', () => {
    expect(describeRate(null, 10)).toBeNull();
    expect(describeRate('cdi', null)).toBeNull();
  });
});

describe('validateAssetForm', () => {
  it('builds a B3 asset with its first contribution', () => {
    const result = validateAssetForm(
      {
        ...emptyAssetForm(TODAY),
        kind: 'fii',
        bank_code: '102',
        ticker: 'hglg11',
        name: 'CSHG Logística',
        quantity: '100',
        unit_price: '160',
        date: '10/03/2026',
      },
      TODAY,
    );
    expect(result.errors).toEqual({});
    expect(result.payload).toEqual({
      kind: 'fii',
      bank_code: '102',
      name: 'CSHG Logística',
      ticker: 'HGLG11',
      indexer: null,
      rate: null,
      maturity_date: null,
      first_movement: { kind: 'contribution', source: 'external', date: '2026-03-10', quantity: 100, unit_price: 160, amount: null },
    });
  });

  it('builds a CDB by amount, indexer and maturity, naming it when the name is empty', () => {
    const result = validateAssetForm(
      {
        ...emptyAssetForm(TODAY),
        kind: 'cdb',
        bank_code: '260',
        indexer: 'cdi',
        rate: '110',
        maturity: '10/03/2028',
        amount: '10000',
        date: '10/03/2026',
      },
      TODAY,
    );
    expect(result.errors).toEqual({});
    expect(result.payload).toMatchObject({
      kind: 'cdb',
      name: 'CDB 110% do CDI',
      ticker: null,
      indexer: 'cdi',
      rate: 110,
      maturity_date: '2028-03-10',
      first_movement: { amount: 10000, quantity: null, unit_price: null },
    });
  });

  it('flags every missing or invalid field', () => {
    const result = validateAssetForm({ ...emptyAssetForm(TODAY), kind: 'cdb', date: '31/02/2026' }, TODAY);
    expect(result.payload).toBeNull();
    expect(Object.keys(result.errors).sort()).toEqual(['amount', 'bank_code', 'date', 'maturity', 'rate']);
  });

  it('requires the ticker, quantity and price of a B3 asset', () => {
    const result = validateAssetForm({ ...emptyAssetForm(TODAY), kind: 'stock', bank_code: '102' }, TODAY);
    expect(Object.keys(result.errors).sort()).toEqual(['quantity', 'ticker', 'unit_price']);
  });

  it('rejects a future date and a maturity before the application', () => {
    const result = validateAssetForm(
      {
        ...emptyAssetForm(TODAY),
        kind: 'lci',
        bank_code: '077',
        indexer: 'cdi',
        rate: '92',
        amount: '1000',
        date: '10/01/2027',
        maturity: '10/12/2026',
      },
      TODAY,
    );
    expect(result.errors.date).toBe('A data não pode ser futura');
    expect(result.errors.maturity).toBe('O vencimento deve ser depois da aplicação');
  });
});

describe('validateMovementForm', () => {
  it('builds a contribution in units for a B3 asset', () => {
    const result = validateMovementForm(
      { ...emptyMovementForm(TODAY), quantity: '10', unit_price: '165,50' },
      asset(),
      TODAY,
      0,
    );
    expect(result.errors).toEqual({});
    expect(result.payload).toEqual({
      kind: 'contribution',
      source: 'external',
      date: '2026-12-09',
      quantity: 10,
      unit_price: 165.5,
      amount: null,
      redeem_all: false,
    });
  });

  it('does not sell more units than held', () => {
    const result = validateMovementForm(
      { ...emptyMovementForm(TODAY), kind: 'redemption', quantity: '101', unit_price: '166' },
      asset(),
      TODAY,
      0,
    );
    expect(result.errors.quantity).toBe('Você tem 100 unidade(s)');
  });

  it('does not redeem more than the gross value of a CDB', () => {
    const cdb = asset({ kind: 'cdb', ticker: null, quantity: null, average_price: null, last_price: null, gross: 10840 });
    const result = validateMovementForm({ ...emptyMovementForm(TODAY), kind: 'redemption', amount: '20000' }, cdb, TODAY, 0);
    expect(result.errors.amount).toBe('O valor passa do saldo atual');
    const ok = validateMovementForm({ ...emptyMovementForm(TODAY), kind: 'redemption', amount: '500' }, cdb, TODAY, 0);
    expect(ok.payload).toMatchObject({ kind: 'redemption', source: null, amount: 500, quantity: null });
  });
});

describe('validateAssetUpdate', () => {
  const cdb = asset({
    kind: 'cdb',
    ticker: null,
    name: 'CDB Nubank',
    bank_code: '260',
    indexer: 'cdi',
    rate: 110,
    maturity_date: '2028-03-10',
    quantity: null,
  });

  it('fills the form from the asset and builds the update without movement fields', () => {
    const values = { ...assetFormFromAsset(cdb, TODAY), rate: '115' };
    expect(values.maturity).toBe('10/03/2028');
    expect(validateAssetUpdate(values)).toEqual({
      errors: {},
      payload: { bank_code: '260', name: 'CDB Nubank', indexer: 'cdi', rate: 115, maturity_date: '2028-03-10' },
    });
  });

  it('keeps a B3 asset free of indexer fields and requires a name', () => {
    const result = validateAssetUpdate({ ...assetFormFromAsset(asset(), TODAY), name: ' ' });
    expect(result.errors).toEqual({ name: 'Obrigatório' });
    const ok = validateAssetUpdate(assetFormFromAsset(asset(), TODAY));
    expect(ok.payload).toEqual({ bank_code: '102', name: 'CSHG Logística', indexer: null, rate: null, maturity_date: null });
  });
});

describe('money source of a contribution', () => {
  it('pays a contribution from the cash when it is enough', () => {
    const result = validateMovementForm(
      { ...emptyMovementForm(TODAY), source: 'cash', quantity: '10', unit_price: '160' },
      asset(),
      TODAY,
      2000,
    );
    expect(result.payload).toMatchObject({ kind: 'contribution', source: 'cash', quantity: 10 });
  });

  it('refuses a contribution from the cash above the balance of the institution', () => {
    const result = validateMovementForm(
      { ...emptyMovementForm(TODAY), source: 'cash', quantity: '10', unit_price: '160' },
      asset(),
      TODAY,
      1000,
    );
    expect(result.errors.source).toBe(`O caixa de XP tem ${formatCurrency(1000)}`);
  });

  it('checks the cash of the chosen institution in the new asset form', () => {
    const values = {
      ...emptyAssetForm(TODAY),
      kind: 'cdb' as const,
      bank_code: '077',
      indexer: 'cdi' as const,
      rate: '100',
      maturity: '01/01/2030',
      amount: '5000',
      source: 'cash' as const,
    };
    const cash = [{ bank_code: '077', bank_name: 'Banco Inter', amount: 2400 }];
    expect(validateAssetForm(values, TODAY, cash).errors.source).toBe(`O caixa de Banco Inter tem ${formatCurrency(2400)}`);
    expect(validateAssetForm({ ...values, amount: '2000' }, TODAY, cash).payload?.first_movement.source).toBe('cash');
  });
});

describe('validateCashForm', () => {
  const cash = [{ bank_code: '102', bank_name: 'XP', amount: 1500 }];

  it('builds a deposit and a balance adjustment', () => {
    expect(validateCashForm({ ...emptyCashForm(TODAY), bank_code: '260', amount: '200' }, cash, TODAY).payload).toEqual({
      kind: 'deposit',
      bank_code: '260',
      date: '2026-12-09',
      amount: 200,
    });
    const adjust = validateCashForm({ ...emptyCashForm(TODAY), kind: 'adjustment', bank_code: '102', amount: '0' }, cash, TODAY);
    expect(adjust.payload).toMatchObject({ kind: 'adjustment', amount: 0 });
  });

  it('does not withdraw more than the cash of the institution', () => {
    const result = validateCashForm({ ...emptyCashForm(TODAY), kind: 'withdrawal', bank_code: '102', amount: '2000' }, cash, TODAY);
    expect(result.errors.amount).toBe(`O caixa de XP tem ${formatCurrency(1500)}`);
  });

  it('requires the institution and a positive amount', () => {
    const result = validateCashForm(emptyCashForm(TODAY), cash, TODAY);
    expect(Object.keys(result.errors).sort()).toEqual(['amount', 'bank_code']);
  });
});

describe('redeem everything', () => {
  it('fills every unit at the current price for a B3 asset and closes the position', () => {
    const values = redeemAllValues({ ...emptyMovementForm(TODAY), kind: 'redemption' }, asset());
    expect(values).toMatchObject({ quantity: '100', unit_price: '166.3', redeem_all: true });
    const result = validateMovementForm(values, asset(), TODAY, 0);
    expect(result.payload).toMatchObject({ kind: 'redemption', quantity: 100, redeem_all: true });
  });

  it('fills the net estimated value of a CDB', () => {
    const cdb = asset({ kind: 'cdb', ticker: null, quantity: null, average_price: null, last_price: null, gross: 10840, net_estimated: 10672 });
    const values = redeemAllValues({ ...emptyMovementForm(TODAY), kind: 'redemption' }, cdb);
    expect(values).toMatchObject({ amount: '10672', redeem_all: true });
    expect(validateMovementForm(values, cdb, TODAY, 0).payload).toMatchObject({ amount: 10672, redeem_all: true });
  });

  it('is a partial redemption when the fields are typed by hand', () => {
    const result = validateMovementForm(
      { ...emptyMovementForm(TODAY), kind: 'redemption', quantity: '10', unit_price: '166' },
      asset(),
      TODAY,
      0,
    );
    expect(result.payload?.redeem_all).toBe(false);
  });
});
