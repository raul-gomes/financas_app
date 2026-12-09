import { createInvestmentsMock } from '@/lib/investmentsMock';
import { parseApi } from '@/lib/parse';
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

/**
 * Investments API (docs/plano_investimentos.md). TEMPORARY: answered by the in-memory mock
 * until the backend exists; every answer already goes through the Zod contract, so the switch
 * is replacing each body with `apiFetch` + `parseResponse` on the routes named below.
 */
const mock = createInvestmentsMock();

export class InvestmentService {
  /** `GET /investments/overview?institution=&period=` */
  static async getOverview(institution: string | null, period: PortfolioPeriod): Promise<PortfolioOverview> {
    return parseApi(portfolioOverviewSchema, mock.overview(institution, period), 'buscar investimentos');
  }

  /** `GET /investments/assets/{id}` */
  static async getAsset(id: number): Promise<InvestmentAssetDetail> {
    return parseApi(investmentAssetDetailSchema, mock.assetDetail(id), 'buscar investimento');
  }

  /** `POST /investments/assets` */
  static async createAsset(input: AssetCreateInput): Promise<InvestmentAssetDetail> {
    return parseApi(investmentAssetDetailSchema, mock.createAsset(input), 'criar investimento');
  }

  /** `PUT /investments/assets/{id}` */
  static async updateAsset(id: number, input: AssetUpdateInput): Promise<InvestmentAssetDetail> {
    return parseApi(investmentAssetDetailSchema, mock.updateAsset(id, input), 'editar investimento');
  }

  /** `DELETE /investments/assets/{id}` */
  static async deleteAsset(id: number): Promise<void> {
    mock.deleteAsset(id);
  }

  /** `POST /investments/assets/{id}/movements` */
  static async addMovement(id: number, input: MovementInput): Promise<InvestmentAssetDetail> {
    return parseApi(investmentAssetDetailSchema, mock.addMovement(id, input), 'registrar movimento');
  }

  /** `DELETE /investments/assets/{id}/movements/{movementId}` */
  static async deleteMovement(id: number, movementId: number): Promise<InvestmentAssetDetail> {
    return parseApi(investmentAssetDetailSchema, mock.deleteMovement(id, movementId), 'excluir movimento');
  }

  /** `PATCH /investments/assets/{id}/movements/{movementId}`: amount really received at maturity. */
  static async updateMaturityAmount(id: number, movementId: number, amount: number): Promise<InvestmentAssetDetail> {
    return parseApi(investmentAssetDetailSchema, mock.updateMaturityAmount(id, movementId, amount), 'editar resgate do vencimento');
  }

  /** `POST /investments/cash/movements`: deposit, withdrawal or balance adjustment; answers the cash. */
  static async addCashMovement(input: CashMovementInput): Promise<PortfolioOverview['cash']> {
    return parseApi(portfolioOverviewSchema.shape.cash, mock.addCashMovement(input), 'movimentar o caixa');
  }

  /** `GET /investments/movements?institution=&kind=&period=&cursor=&limit=` */
  static async getMovements(filter: {
    institution: string | null;
    kind: MovementFilter;
    period: PortfolioPeriod;
    cursor: string | null;
    limit: number;
  }): Promise<MovementHistory> {
    return parseApi(movementHistorySchema, mock.movements(filter), 'buscar histórico de aportes');
  }

  /** `GET /investments/lookup?kind=&q=` */
  static async lookup(kind: AssetKind, query: string): Promise<AssetLookupItem[]> {
    return parseApi(assetLookupSchema, mock.lookup(kind, query), 'buscar ativos');
  }
}
