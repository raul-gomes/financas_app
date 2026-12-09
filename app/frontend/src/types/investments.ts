import type { z } from 'zod';
import type {
  assetKindSchema,
  assetLookupSchema,
  indexerSchema,
  investmentAssetDetailSchema,
  investmentAssetSchema,
  investmentMovementSchema,
  movementFilterSchema,
  movementHistorySchema,
  movementKindSchema,
  portfolioOverviewSchema,
  portfolioPeriodSchema,
} from '@/schemas/investments';

export type AssetKind = z.infer<typeof assetKindSchema>;
export type Indexer = z.infer<typeof indexerSchema>;
export type MovementKind = z.infer<typeof movementKindSchema>;
export type PortfolioPeriod = z.infer<typeof portfolioPeriodSchema>;
export type InvestmentAsset = z.infer<typeof investmentAssetSchema>;
export type InvestmentMovement = z.infer<typeof investmentMovementSchema>;
export type InvestmentAssetDetail = z.infer<typeof investmentAssetDetailSchema>;
export type PortfolioOverview = z.infer<typeof portfolioOverviewSchema>;
export type PortfolioPoint = PortfolioOverview['series'][number];
export type MovementFilter = z.infer<typeof movementFilterSchema>;
export type MovementHistory = z.infer<typeof movementHistorySchema>;
export type MovementHistoryItem = MovementHistory['items'][number];
export type AssetLookupItem = z.infer<typeof assetLookupSchema>[number];

/** Movement as sent to the API: units + unit price (B3/Tesouro) or an amount (CDB/LCI/LCA). */
export interface MovementInput {
  kind: MovementKind;
  date: string;
  quantity: number | null;
  unit_price: number | null;
  amount: number | null;
}

/** New asset with its first contribution (`POST /investments/assets`). */
export interface AssetCreateInput {
  kind: AssetKind;
  bank_code: string;
  name: string;
  ticker: string | null;
  indexer: Indexer | null;
  rate: number | null;
  maturity_date: string | null;
  first_movement: MovementInput;
}

/** Editable fields of an asset (`PUT /investments/assets/{id}`); movements change separately. */
export type AssetUpdateInput = Omit<AssetCreateInput, 'kind' | 'ticker' | 'first_movement'>;
