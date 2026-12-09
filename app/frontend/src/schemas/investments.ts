import { z } from 'zod';

/**
 * Contract of the investments screen (docs/plano_investimentos.md). The backend does not
 * exist yet: `services/investmentService.ts` serves a typed mock that already goes through
 * these schemas, so swapping in the real API keeps the screen untouched.
 */

/** Asset kinds of the first version (BRL only). */
export const ASSET_KINDS = ['cdb', 'lci', 'lca', 'tesouro', 'stock', 'fii', 'etf', 'bdr'] as const;
export const assetKindSchema = z.enum(ASSET_KINDS);

/** Fixed income indexers (CDB/LCI/LCA). */
export const INDEXERS = ['cdi', 'ipca', 'prefixed'] as const;
export const indexerSchema = z.enum(INDEXERS);

export const movementKindSchema = z.enum(['contribution', 'redemption']);

/** Chart windows offered on the screen. */
export const PORTFOLIO_PERIODS = ['1m', '6m', '1y', 'all'] as const;
export const portfolioPeriodSchema = z.enum(PORTFOLIO_PERIODS);

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** One position with its valuation (computed by the backend). */
export const investmentAssetSchema = z.object({
  id: z.number(),
  kind: assetKindSchema,
  name: z.string(),
  /** B3 ticker or Tesouro title code; null for CDB/LCI/LCA. */
  ticker: z.string().nullable(),
  bank_code: z.string(),
  bank_name: z.string(),
  indexer: indexerSchema.nullable(),
  /** % of CDI (e.g. 110), real rate over IPCA or fixed rate, per year. */
  rate: z.number().nullable(),
  maturity_date: isoDay.nullable(),
  currency: z.literal('BRL'),
  /** Units held (B3 and Tesouro); null for CDB/LCI/LCA. */
  quantity: z.number().nullable(),
  average_price: z.number().nullable(),
  last_price: z.number().nullable(),
  invested: z.number(),
  gross: z.number(),
  /** Gross minus estimated income tax (regressive table; LCI/LCA exempt). */
  net_estimated: z.number(),
  gain: z.number(),
  gain_percent: z.number(),
  /** Day of the price/rate used; older than as_of when a source was down. */
  quote_date: isoDay,
  quote_stale: z.boolean(),
});

export const portfolioTotalsSchema = z.object({
  invested: z.number(),
  gross: z.number(),
  net_estimated: z.number(),
  gain: z.number(),
  gain_percent: z.number(),
  /** Gross value in CDB/LCI/LCA/Tesouro and in B3 assets (KPI card "Renda fixa"). */
  fixed_income: z.number(),
  variable_income: z.number(),
});

/** Allocation groups of the "Investido por tipo" bars (<= 5 parts). */
export const ALLOCATION_GROUPS = ['bank', 'tesouro', 'fii', 'stock', 'fund'] as const;
export const allocationGroupSchema = z.enum(ALLOCATION_GROUPS);

/** `GET /investments/overview?institution=&period=`: everything the screen reads. */
export const portfolioOverviewSchema = z.object({
  as_of: isoDay,
  period: portfolioPeriodSchema,
  /** Selected institution (bank_code) or null for all. */
  institution: z.string().nullable(),
  institutions: z.array(z.object({ bank_code: z.string(), bank_name: z.string(), gross: z.number() })),
  totals: portfolioTotalsSchema,
  /** Gross value per group, largest first, empty groups left out; share in % of totals.gross. */
  allocation: z.array(z.object({ group: allocationGroupSchema, label: z.string(), value: z.number(), share: z.number() })),
  series: z.array(z.object({ date: isoDay, invested: z.number(), gross: z.number() })),
  assets: z.array(investmentAssetSchema),
});

export const investmentMovementSchema = z.object({
  id: z.number(),
  kind: movementKindSchema,
  date: isoDay,
  quantity: z.number().nullable(),
  unit_price: z.number().nullable(),
  amount: z.number(),
});

/** `GET /investments/assets/{id}`: position plus its movements, newest first. */
export const investmentAssetDetailSchema = z.object({
  asset: investmentAssetSchema,
  movements: z.array(investmentMovementSchema),
});

/** `GET /investments/lookup?kind=&q=`: B3 tickers or Tesouro titles for the form. */
export const assetLookupSchema = z.array(
  z.object({ ticker: z.string(), name: z.string(), kind: assetKindSchema, last_price: z.number() }),
);

/** Movement filter of the history table. */
export const MOVEMENT_FILTERS = ['all', 'contribution', 'redemption'] as const;
export const movementFilterSchema = z.enum(MOVEMENT_FILTERS);

/**
 * `GET /investments/movements?institution=&kind=&period=&cursor=&limit=`: contributions and
 * redemptions of every asset, newest first, with the totals and monthly sums of the whole
 * filter (not only of the page) so the footer and the chart agree with the table.
 */
export const movementHistorySchema = z.object({
  items: z.array(
    investmentMovementSchema.extend({
      asset_id: z.number(),
      asset_name: z.string(),
      asset_kind: assetKindSchema,
      ticker: z.string().nullable(),
      bank_code: z.string(),
      bank_name: z.string(),
    }),
  ),
  totals: z.object({ contributed: z.number(), redeemed: z.number(), net: z.number(), count: z.number() }),
  monthly: z.array(z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), contributed: z.number(), redeemed: z.number() })),
  total: z.number(),
  limit: z.number(),
  has_more: z.boolean(),
  next_cursor: z.string().nullable(),
});
