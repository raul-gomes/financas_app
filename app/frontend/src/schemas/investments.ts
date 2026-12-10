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
/** Where the money of a contribution comes from: the institution's cash or new money. */
export const MONEY_SOURCES = ['cash', 'external'] as const;
export const moneySourceSchema = z.enum(MONEY_SOURCES);
/** Movements of the cash itself (money parked at an institution, not invested). */
export const CASH_MOVEMENT_KINDS = ['deposit', 'withdrawal', 'adjustment'] as const;
export const cashMovementKindSchema = z.enum(CASH_MOVEMENT_KINDS);
/** Every line of the history: asset movements, the automatic maturity redemption and cash movements. */
export const historyKindSchema = z.enum(['contribution', 'redemption', 'maturity', 'deposit', 'withdrawal', 'adjustment']);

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
  /** Closed = matured (automatic redemption) or fully sold; it leaves the applied value. */
  status: z.enum(['active', 'closed']),
  closed_at: isoDay.nullable(),
  /** Result of a closed asset (null while active). */
  realized: z
    .object({
      contributed: z.number(),
      returned: z.number(),
      gain: z.number(),
      gain_percent: z.number(),
      /** Income tax withheld (estimated) on the maturity redemption. */
      tax: z.number(),
      days_held: z.number(),
    })
    .nullable(),
});

export const portfolioTotalsSchema = z.object({
  /** New money that entered the portfolio: contributions from outside + deposits − withdrawals. */
  invested: z.number(),
  /** Patrimônio: applied (active positions) + cash. */
  gross: z.number(),
  applied: z.number(),
  cash: z.number(),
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
  /** Cash per institution (the "Caixa" card opens this breakdown). */
  cash: z.object({
    total: z.number(),
    by_bank: z.array(z.object({ bank_code: z.string(), bank_name: z.string(), amount: z.number() })),
  }),
  /** Gross value per group, largest first, empty groups left out; share in % of totals.applied. */
  allocation: z.array(z.object({ group: allocationGroupSchema, label: z.string(), value: z.number(), share: z.number() })),
  series: z.array(z.object({ date: isoDay, invested: z.number(), gross: z.number() })),
  /** Active assets. */
  assets: z.array(investmentAssetSchema),
  /** Matured or fully sold assets, most recently closed first (tab "Encerrados"). */
  closed_assets: z.array(investmentAssetSchema),
});

export const investmentMovementSchema = z.object({
  id: z.number(),
  kind: movementKindSchema,
  /** Contributions only: paid from the cash or with new money. */
  source: moneySourceSchema.nullable(),
  /** True for the redemption the midnight job posts on the maturity date. */
  automatic: z.boolean(),
  /** Redemption of everything ("Tudo"): the asset closed with it. */
  closes: z.boolean(),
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
export const MOVEMENT_FILTERS = ['all', 'contribution', 'redemption', 'cash'] as const;
export const movementFilterSchema = z.enum(MOVEMENT_FILTERS);

/**
 * `GET /investments/movements?institution=&kind=&period=&cursor=&limit=`: contributions and
 * redemptions of every asset, newest first, with the totals and monthly sums of the whole
 * filter (not only of the page) so the footer and the chart agree with the table.
 */
export const movementHistorySchema = z.object({
  items: z.array(
    z.object({
      /** Unique within the history (asset and cash movements share it). */
      key: z.string(),
      kind: historyKindSchema,
      date: isoDay,
      amount: z.number(),
      quantity: z.number().nullable(),
      unit_price: z.number().nullable(),
      source: moneySourceSchema.nullable(),
      /** Null for cash movements. */
      asset_id: z.number().nullable(),
      asset_name: z.string().nullable(),
      asset_kind: assetKindSchema.nullable(),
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
