import { describe, expect, it } from 'vitest';
import { createInvestmentsMock, MOCK_AS_OF } from './investmentsMock';
import {
  assetLookupSchema,
  investmentAssetDetailSchema,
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
});
