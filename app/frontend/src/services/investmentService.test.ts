import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ApiSchemaError } from '@/lib/parse';
import { createInvestmentsMock } from '@/test/fakeInvestmentsApi';
import { InvestmentApiError, InvestmentService } from './investmentService';

const mockApiFetch = vi.fn();
vi.mock('@/lib/api', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

function respond(status: number, body: unknown) {
  mockApiFetch.mockResolvedValueOnce({ ok: status >= 200 && status < 300, status, json: async () => body });
}

const fake = createInvestmentsMock();

beforeEach(() => mockApiFetch.mockReset());

describe('InvestmentService (API)', () => {
  it('asks the overview with the period and, when chosen, the institution', async () => {
    respond(200, fake.overview(null, '6m'));
    respond(200, fake.overview('102', '6m'));

    await InvestmentService.getOverview(null, '6m');
    await InvestmentService.getOverview('102', '1y');

    expect(mockApiFetch.mock.calls[0][0]).toBe('/investments/overview?period=6m');
    expect(mockApiFetch.mock.calls[1][0]).toBe('/investments/overview?period=1y&institution=102');
  });

  it('pages the history with kind, period, limit and cursor', async () => {
    respond(200, fake.movements({ institution: null, kind: 'all', period: 'all', cursor: null, limit: 5 }));

    await InvestmentService.getMovements({ institution: null, kind: 'cash', period: 'all', cursor: '10', limit: 5 });

    expect(mockApiFetch.mock.calls[0][0]).toBe('/investments/movements?kind=cash&period=all&limit=5&cursor=10');
  });

  it('sends writes as JSON and parses the answer', async () => {
    const detail = fake.assetDetail(1);
    respond(201, detail);

    const input = { kind: 'contribution' as const, source: 'external' as const, date: '2026-12-01', quantity: null, unit_price: null, amount: 500 };
    const result = await InvestmentService.addMovement(1, input);

    const [path, init] = mockApiFetch.mock.calls[0];
    expect(path).toBe('/investments/assets/1/movements');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual(input);
    expect(result.asset.id).toBe(detail.asset.id);
  });

  it('turns a refused write into InvestmentApiError with the backend rule message', async () => {
    respond(400, { detail: 'Caixa insuficiente em XP' });

    const error = await InvestmentService.addCashMovement({ bank_code: '102', kind: 'withdrawal', date: '2026-12-01', amount: 1e6 }).catch((e) => e);

    expect(error).toBeInstanceOf(InvestmentApiError);
    expect(error).toMatchObject({ message: 'Caixa insuficiente em XP', status: 400, fromServer: true });
  });

  it('falls back to a generic message when the error body is not a text detail', async () => {
    respond(422, { detail: [{ loc: ['body', 'amount'], msg: 'invalid' }] });

    const error = await InvestmentService.lookup('stock', 'pe').catch((e) => e);

    expect(error).toMatchObject({ status: 422, fromServer: false });
  });

  it('deletes an asset without reading a body (204)', async () => {
    mockApiFetch.mockResolvedValueOnce({ ok: true, status: 204, json: async () => { throw new Error('no body'); } });

    await expect(InvestmentService.deleteAsset(3)).resolves.toBeUndefined();
    expect(mockApiFetch.mock.calls[0]).toEqual(['/investments/assets/3', { method: 'DELETE' }]);
  });

  it('rejects an answer outside the contract', async () => {
    respond(200, { totals: 'x' });

    await expect(InvestmentService.getOverview(null, 'all')).rejects.toBeInstanceOf(ApiSchemaError);
  });
});
