import { describe, expect, it } from 'vitest';
import { createInvestmentsMock, MOCK_AS_OF } from './investmentsMock';
import {
  assetLookupSchema,
  investmentAssetDetailSchema,
  movementHistorySchema,
  portfolioOverviewSchema,
} from '@/schemas/investments';

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const cents = (value: number) => Math.round(value * 100);

describe('investments mock', () => {
  it('serves an overview that matches the contract, with the applied value equal to the sum of the active assets', () => {
    const mock = createInvestmentsMock();
    const overview = portfolioOverviewSchema.parse(mock.overview(null, 'all'));
    expect(overview.as_of).toBe(MOCK_AS_OF);
    expect(overview.assets.length).toBeGreaterThanOrEqual(6);
    expect(cents(overview.totals.applied)).toBe(cents(sum(overview.assets.map((a) => a.gross))));
    const last = overview.series[overview.series.length - 1];
    expect(last.date).toBe(MOCK_AS_OF);
    expect(cents(last.gross)).toBe(cents(overview.totals.gross));
  });

  it('filters assets, totals and series by institution and lists every institution', () => {
    const mock = createInvestmentsMock();
    const all = mock.overview(null, 'all');
    const xp = mock.overview('102', 'all');
    expect(xp.institution).toBe('102');
    expect(xp.assets.every((a) => a.bank_code === '102')).toBe(true);
    expect(xp.institutions).toEqual(all.institutions);
    expect(cents(xp.totals.gross)).toBe(cents(all.institutions.find((i) => i.bank_code === '102')!.gross));
  });

  it('cuts the series to the chosen period', () => {
    const mock = createInvestmentsMock();
    const month = mock.overview(null, '1m').series;
    expect(month[0].date).toBe('2026-11-08');
    expect(mock.overview(null, 'all').series.length).toBeGreaterThan(month.length);
  });

  it('marks a stale quote', () => {
    const overview = createInvestmentsMock().overview(null, 'all');
    expect(overview.assets.some((a) => a.quote_stale && a.quote_date < MOCK_AS_OF)).toBe(true);
  });

  it('creates an asset and applies contributions and redemptions to the position', () => {
    const mock = createInvestmentsMock();
    const created = mock.createAsset({
      kind: 'stock',
      bank_code: '102',
      name: 'Vale',
      ticker: 'VALE3',
      indexer: null,
      rate: null,
      maturity_date: null,
      first_movement: { kind: 'contribution', source: 'external', date: '2026-10-01', quantity: 10, unit_price: 60, amount: null },
    });
    expect(created.asset).toMatchObject({ quantity: 10, average_price: 60, invested: 600 });

    mock.addMovement(created.asset.id, { kind: 'contribution', source: 'external', date: '2026-11-01', quantity: 10, unit_price: 70, amount: null });
    mock.addMovement(created.asset.id, { kind: 'redemption', source: null, date: '2026-12-01', quantity: 5, unit_price: 72, amount: null });
    const detail = investmentAssetDetailSchema.parse(mock.assetDetail(created.asset.id));
    expect(detail.asset.quantity).toBe(15);
    expect(detail.asset.average_price).toBe(65);
    expect(detail.movements.map((m) => m.kind)).toEqual(['redemption', 'contribution', 'contribution']);
  });

  it('deletes a movement and an asset', () => {
    const mock = createInvestmentsMock();
    const id = mock.overview(null, 'all').assets[0].id;
    const before = mock.assetDetail(id).movements.length;
    mock.deleteMovement(id, mock.assetDetail(id).movements[0].id);
    expect(mock.assetDetail(id).movements.length).toBe(before - 1);
    mock.deleteAsset(id);
    expect(mock.overview(null, 'all').assets.some((a) => a.id === id)).toBe(false);
  });

  it('looks up B3 tickers and Tesouro titles', () => {
    const mock = createInvestmentsMock();
    const b3 = assetLookupSchema.parse(mock.lookup('fii', 'hg'));
    expect(b3.map((item) => item.ticker)).toContain('HGLG11');
    expect(mock.lookup('tesouro', '').every((item) => item.kind === 'tesouro')).toBe(true);
  });

  it('lists the movement history newest first with totals and monthly sums of the whole filter', () => {
    const mock = createInvestmentsMock();
    const history = movementHistorySchema.parse(mock.movements({ institution: null, kind: 'all', period: 'all', cursor: null, limit: 4 }));
    expect(history.items).toHaveLength(4);
    expect(history.has_more).toBe(true);
    // Seed: 13 asset movements (incl. one automatic maturity) + 1 cash deposit.
    expect(history.total).toBe(14);
    const dates = history.items.map((m) => m.date);
    expect([...dates].sort().reverse()).toEqual(dates);
    expect(history.totals.count).toBe(14);
    expect(cents(history.totals.net)).toBe(cents(history.totals.contributed - history.totals.redeemed));
    expect(cents(sum(history.monthly.map((m) => m.contributed)))).toBe(cents(history.totals.contributed));

    const next = mock.movements({ institution: null, kind: 'all', period: 'all', cursor: history.next_cursor, limit: 100 });
    expect(next.items).toHaveLength(10);
    expect(next.has_more).toBe(false);
  });

  it('filters the history by institution, kind and period', () => {
    const mock = createInvestmentsMock();
    const btgRedemptions = mock.movements({ institution: '208', kind: 'redemption', period: 'all', cursor: null, limit: 50 });
    expect(btgRedemptions.items.map((m) => m.asset_name)).toEqual(['Tesouro Selic 2029']);
    expect(btgRedemptions.totals.contributed).toBe(0);
    const lastMonth = mock.movements({ institution: null, kind: 'all', period: '1m', cursor: null, limit: 50 });
    expect(lastMonth.items.every((m) => m.date >= '2026-11-08')).toBe(true);
  });

  it('returns every month of the period in the monthly sums, zero when nothing moved', () => {
    const half = createInvestmentsMock().movements({ institution: null, kind: 'contribution', period: '6m', cursor: null, limit: 50 });
    expect(half.monthly.map((m) => m.month)).toEqual(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(half.monthly.find((m) => m.month === '2026-10')).toEqual({ month: '2026-10', contributed: 0, redeemed: 0 });
  });

  it('splits the totals in fixed and variable income and ranks the allocation by type', () => {
    const overview = portfolioOverviewSchema.parse(createInvestmentsMock().overview(null, 'all'));
    const { totals, allocation } = overview;
    expect(cents(totals.fixed_income + totals.variable_income)).toBe(cents(totals.applied));
    expect(allocation.map((a) => a.group)).toEqual(['bank', 'tesouro', 'fii', 'fund', 'stock']);
    expect(allocation[0].label).toBe('CDB, LCI e LCA');
    expect(cents(sum(allocation.map((a) => a.value)))).toBe(cents(totals.applied));
    expect(Math.round(sum(allocation.map((a) => a.share)))).toBe(100);
  });

  it('leaves empty groups out of the allocation of a filtered institution', () => {
    const nubank = createInvestmentsMock().overview('260', 'all');
    expect(nubank.allocation.map((a) => a.group)).toEqual(['bank']);
    expect(nubank.totals.variable_income).toBe(0);
  });

  it('closes a matured title with an automatic net redemption into the cash of its institution', () => {
    const overview = portfolioOverviewSchema.parse(createInvestmentsMock().overview(null, 'all'));
    const matured = overview.closed_assets.find((a) => a.name === 'CDB Inter 105% do CDI');
    expect(matured).toMatchObject({ status: 'closed', closed_at: '2026-10-01', gross: 0 });
    expect(matured?.realized?.contributed).toBe(5000);
    expect(matured!.realized!.returned).toBeGreaterThan(5000);
    expect(matured!.realized!.tax).toBeGreaterThan(0);
    expect(cents(matured!.realized!.gain)).toBe(cents(matured!.realized!.returned - 5000));
    expect(overview.assets.some((a) => a.id === matured!.id)).toBe(false);
  });

  it('keeps the cash per institution: redemptions in, contributions from cash out, deposits', () => {
    const mock = createInvestmentsMock();
    const cash = mock.overview(null, 'all').cash;
    const inter = cash.by_bank.find((b) => b.bank_code === '077')!.amount;
    const matured = mock.overview(null, 'all').closed_assets[0].realized!.returned;
    // Inter: maturity redemption in, then a 3.000 contribution to the LCI paid from the cash.
    expect(cents(inter)).toBe(cents(matured - 3000));
    expect(cash.by_bank.find((b) => b.bank_code === '102')!.amount).toBe(1500);
    expect(cash.by_bank.find((b) => b.bank_code === '208')!.amount).toBe(3310);
    expect(cents(cash.total)).toBe(cents(sum(cash.by_bank.map((b) => b.amount))));
  });

  it('counts the cash in the portfolio and only new money as invested', () => {
    const { totals, series } = createInvestmentsMock().overview(null, 'all');
    expect(cents(totals.gross)).toBe(cents(totals.applied + totals.cash));
    expect(cents(series[series.length - 1].gross)).toBe(cents(totals.gross));
    // New money: every external contribution (9 assets) + the 1.500 deposit; the LCI 3.000 came from the cash.
    expect(cents(series[series.length - 1].invested)).toBe(cents(totals.invested));
    expect(cents(totals.gain)).toBe(cents(totals.gross - totals.invested));
  });

  it('applies withdrawals and balance adjustments and refuses to take more than the cash', () => {
    const mock = createInvestmentsMock();
    mock.addCashMovement({ kind: 'withdrawal', bank_code: '102', date: '2026-12-08', amount: 500 });
    expect(mock.overview(null, 'all').cash.by_bank.find((b) => b.bank_code === '102')!.amount).toBe(1000);
    mock.addCashMovement({ kind: 'adjustment', bank_code: '102', date: '2026-12-08', amount: 1234.5 });
    expect(mock.overview(null, 'all').cash.by_bank.find((b) => b.bank_code === '102')!.amount).toBe(1234.5);
    expect(() => mock.addCashMovement({ kind: 'withdrawal', bank_code: '102', date: '2026-12-08', amount: 99999 })).toThrow();
    expect(() =>
      mock.addMovement(6, { kind: 'contribution', source: 'cash', date: '2026-12-08', quantity: 1000, unit_price: 166, amount: null }),
    ).toThrow();
  });

  it('closes a B3 asset sold out and lists the history by group', () => {
    const mock = createInvestmentsMock();
    mock.addMovement(7, { kind: 'redemption', source: null, date: '2026-12-08', quantity: 200, unit_price: 38, amount: null });
    expect(mock.overview(null, 'all').closed_assets.map((a) => a.name)).toContain('Petrobras PN');
    const cashLines = mock.movements({ institution: null, kind: 'cash', period: 'all', cursor: null, limit: 50 });
    expect(cashLines.items.map((m) => m.kind)).toEqual(['deposit']);
    const redemptions = mock.movements({ institution: null, kind: 'redemption', period: 'all', cursor: null, limit: 50 });
    expect(redemptions.items.map((m) => m.kind).sort()).toEqual(['maturity', 'redemption', 'redemption']);
  });

  it('closes a CDB redeemed in full ("Tudo") and sends the value to its cash', () => {
    const mock = createInvestmentsMock();
    const nubankBefore = mock.overview(null, 'all').cash.by_bank.find((b) => b.bank_code === '260')?.amount ?? 0;
    const cdb = mock.assetDetail(1).asset;
    mock.addMovement(1, { kind: 'redemption', source: null, date: '2026-12-08', quantity: null, unit_price: null, amount: cdb.net_estimated, redeem_all: true });
    const after = mock.overview(null, 'all');
    expect(after.closed_assets.map((a) => a.id)).toContain(1);
    expect(after.assets.map((a) => a.id)).not.toContain(1);
    expect(after.cash.by_bank.find((b) => b.bank_code === '260')!.amount).toBeCloseTo(nubankBefore + cdb.net_estimated, 2);
  });
});
