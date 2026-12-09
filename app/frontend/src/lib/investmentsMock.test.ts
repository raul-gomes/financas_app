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
  it('serves an overview that matches the contract, with totals equal to the sum of the assets', () => {
    const mock = createInvestmentsMock();
    const overview = portfolioOverviewSchema.parse(mock.overview(null, 'all'));
    expect(overview.as_of).toBe(MOCK_AS_OF);
    expect(overview.assets.length).toBeGreaterThanOrEqual(6);
    expect(cents(overview.totals.gross)).toBe(cents(sum(overview.assets.map((a) => a.gross))));
    expect(cents(overview.totals.invested)).toBe(cents(sum(overview.assets.map((a) => a.invested))));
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
      first_movement: { kind: 'contribution', date: '2026-10-01', quantity: 10, unit_price: 60, amount: null },
    });
    expect(created.asset).toMatchObject({ quantity: 10, average_price: 60, invested: 600 });

    mock.addMovement(created.asset.id, { kind: 'contribution', date: '2026-11-01', quantity: 10, unit_price: 70, amount: null });
    mock.addMovement(created.asset.id, { kind: 'redemption', date: '2026-12-01', quantity: 5, unit_price: 72, amount: null });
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
    expect(history.total).toBe(10);
    const dates = history.items.map((m) => m.date);
    expect([...dates].sort().reverse()).toEqual(dates);
    expect(history.totals.count).toBe(10);
    expect(cents(history.totals.net)).toBe(cents(history.totals.contributed - history.totals.redeemed));
    expect(cents(sum(history.monthly.map((m) => m.contributed)))).toBe(cents(history.totals.contributed));

    const next = mock.movements({ institution: null, kind: 'all', period: 'all', cursor: history.next_cursor, limit: 100 });
    expect(next.items).toHaveLength(6);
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
    expect(cents(totals.fixed_income + totals.variable_income)).toBe(cents(totals.gross));
    expect(allocation.map((a) => a.group)).toEqual(['bank', 'tesouro', 'fii', 'fund', 'stock']);
    expect(allocation[0].label).toBe('CDB, LCI e LCA');
    expect(cents(sum(allocation.map((a) => a.value)))).toBe(cents(totals.gross));
    expect(Math.round(sum(allocation.map((a) => a.share)))).toBe(100);
  });

  it('leaves empty groups out of the allocation of a filtered institution', () => {
    const nubank = createInvestmentsMock().overview('260', 'all');
    expect(nubank.allocation.map((a) => a.group)).toEqual(['bank']);
    expect(nubank.totals.variable_income).toBe(0);
  });
});
