import type { z, ZodTypeAny } from 'zod';
import { apiFetch } from '@/lib/api';
import { parseResponse } from '@/lib/parse';
import {
  assetLookupSchema,
  investmentAssetDetailSchema,
  movementHistorySchema,
  portfolioOverviewSchema,
} from '@/schemas/investments';
import type {
  AssetCreateInput,
  AssetKind,
  AssetLookupItem,
  AssetUpdateInput,
  CashMovementInput,
  InvestmentAssetDetail,
  MovementFilter,
  MovementHistory,
  MovementInput,
  PortfolioOverview,
  PortfolioPeriod,
} from '@/types/investments';

const BASE = '/investments';
const JSON_HEADERS = { 'Content-Type': 'application/json' };

/**
 * The backend refused a request. `message` is the backend's pt-BR rule message when it sent one
 * (e.g. "Caixa insuficiente em XP"), so the screen can show it as is.
 */
export class InvestmentApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Whether `message` came from the backend (safe to show) or is a generic fallback. */
    readonly fromServer: boolean,
  ) {
    super(message);
    this.name = 'InvestmentApiError';
  }
}

/** Throws InvestmentApiError for a non-2xx response, with the backend's `detail` when it is text. */
async function ensureOk(res: Response, context: string): Promise<Response> {
  if (res.ok) return res;
  const body = (await res.json().catch(() => null)) as { detail?: unknown } | null;
  const detail = typeof body?.detail === 'string' ? body.detail : null;
  throw new InvestmentApiError(detail ?? `Erro ${res.status} ao ${context}`, res.status, detail !== null);
}

async function getJson<S extends ZodTypeAny>(path: string, schema: S, context: string): Promise<z.infer<S>> {
  const res = await ensureOk(await apiFetch(path), context);
  return parseResponse(res, schema, context);
}

async function send<S extends ZodTypeAny>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body: unknown,
  schema: S,
  context: string,
): Promise<z.infer<S>> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = JSON_HEADERS;
    init.body = JSON.stringify(body);
  }
  const res = await ensureOk(await apiFetch(path, init), context);
  return parseResponse(res, schema, context);
}

/** Investments API (docs/plano_investimentos.md, "Contrato da tela"). Every answer goes through Zod. */
export class InvestmentService {
  /** `GET /investments/overview?institution=&period=` */
  static async getOverview(institution: string | null, period: PortfolioPeriod): Promise<PortfolioOverview> {
    const params = new URLSearchParams({ period });
    if (institution) params.set('institution', institution);
    return getJson(`${BASE}/overview?${params}`, portfolioOverviewSchema, 'buscar investimentos');
  }

  /** `GET /investments/assets/{id}` */
  static async getAsset(id: number): Promise<InvestmentAssetDetail> {
    return getJson(`${BASE}/assets/${id}`, investmentAssetDetailSchema, 'buscar investimento');
  }

  /** `POST /investments/assets` */
  static async createAsset(input: AssetCreateInput): Promise<InvestmentAssetDetail> {
    return send('POST', `${BASE}/assets`, input, investmentAssetDetailSchema, 'criar investimento');
  }

  /** `PUT /investments/assets/{id}` */
  static async updateAsset(id: number, input: AssetUpdateInput): Promise<InvestmentAssetDetail> {
    return send('PUT', `${BASE}/assets/${id}`, input, investmentAssetDetailSchema, 'editar investimento');
  }

  /** `DELETE /investments/assets/{id}` (204) */
  static async deleteAsset(id: number): Promise<void> {
    await ensureOk(await apiFetch(`${BASE}/assets/${id}`, { method: 'DELETE' }), 'excluir investimento');
  }

  /** `POST /investments/assets/{id}/movements` */
  static async addMovement(id: number, input: MovementInput): Promise<InvestmentAssetDetail> {
    return send('POST', `${BASE}/assets/${id}/movements`, input, investmentAssetDetailSchema, 'registrar movimento');
  }

  /** `DELETE /investments/assets/{id}/movements/{movementId}` */
  static async deleteMovement(id: number, movementId: number): Promise<InvestmentAssetDetail> {
    return send('DELETE', `${BASE}/assets/${id}/movements/${movementId}`, undefined, investmentAssetDetailSchema, 'excluir movimento');
  }

  /** `PATCH /investments/assets/{id}/movements/{movementId}`: amount really received at maturity. */
  static async updateMaturityAmount(id: number, movementId: number, amount: number): Promise<InvestmentAssetDetail> {
    return send(
      'PATCH',
      `${BASE}/assets/${id}/movements/${movementId}`,
      { amount },
      investmentAssetDetailSchema,
      'editar resgate do vencimento',
    );
  }

  /** `POST /investments/cash/movements`: deposit, withdrawal or balance adjustment; answers the cash. */
  static async addCashMovement(input: CashMovementInput): Promise<PortfolioOverview['cash']> {
    return send('POST', `${BASE}/cash/movements`, input, portfolioOverviewSchema.shape.cash, 'movimentar o caixa');
  }

  /** `GET /investments/movements?institution=&kind=&period=&cursor=&limit=` */
  static async getMovements(filter: {
    institution: string | null;
    kind: MovementFilter;
    period: PortfolioPeriod;
    cursor: string | null;
    limit: number;
  }): Promise<MovementHistory> {
    const params = new URLSearchParams({ kind: filter.kind, period: filter.period, limit: String(filter.limit) });
    if (filter.institution) params.set('institution', filter.institution);
    if (filter.cursor) params.set('cursor', filter.cursor);
    return getJson(`${BASE}/movements?${params}`, movementHistorySchema, 'buscar histórico de aportes');
  }

  /** `GET /investments/lookup?kind=&q=` */
  static async lookup(kind: AssetKind, query: string): Promise<AssetLookupItem[]> {
    const params = new URLSearchParams({ kind, q: query.trim() });
    return getJson(`${BASE}/lookup?${params}`, assetLookupSchema, 'buscar ativos');
  }
}
