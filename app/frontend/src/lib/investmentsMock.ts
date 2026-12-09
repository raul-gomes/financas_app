/**
 * TEMPORARY typed mock of the investments API (docs/plano_investimentos.md, step 1: the owner
 * validates layout and data before the backend exists). It answers with the same shapes the
 * backend will (`schemas/investments.ts`) and keeps state in memory, so creating assets and
 * movements works on screen until the page is reloaded.
 *
 * The valuation here is a deterministic approximation (fixed CDI/IPCA, interpolated prices),
 * only to make the numbers move like real ones. The real rules (BCB, Tesouro, brapi, IR) live
 * in the backend. Delete this file when `investmentService` switches to the API.
 */
import { assetGroup, hasIndexer, isMarketKind } from '@/lib/investments';
import type {
  AssetCreateInput,
  AssetKind,
  AssetLookupItem,
  AssetUpdateInput,
  CashMovementInput,
  CashMovementKind,
  HistoryKind,
  Indexer,
  InvestmentAsset,
  InvestmentAssetDetail,
  InvestmentMovement,
  MovementFilter,
  MovementHistory,
  MovementInput,
  PortfolioOverview,
  PortfolioPeriod,
  PortfolioPoint,
} from '@/types/investments';

/** Last close the mock pretends the midnight job saw. */
export const MOCK_AS_OF = '2026-12-08';

/** Annual CDI and IPCA the mock assumes (real values come from the Banco Central). */
const CDI_ANNUAL = 0.1065;
const IPCA_ANNUAL = 0.045;
const DAYS_PER_YEAR = 365;
const MS_PER_DAY = 86_400_000;
const PERCENT = 100;
/** Price wiggle of the interpolated series: amplitude (share of the price) and waves over the holding. */
const WIGGLE_AMPLITUDE = 0.02;
const WIGGLE_WAVES = 6;
const PERIOD_MONTHS: Record<Exclude<PortfolioPeriod, 'all'>, number> = { '1m': 1, '6m': 6, '1y': 12 };

/** Regressive income tax on fixed income gains: [max days held, rate]. */
const IR_TABLE: readonly [number, number][] = [
  [180, 0.225],
  [360, 0.2],
  [720, 0.175],
  [Number.POSITIVE_INFINITY, 0.15],
];
const IR_EXEMPT: readonly AssetKind[] = ['lci', 'lca'];
const IR_FIXED_INCOME: readonly AssetKind[] = ['cdb', 'lci', 'lca', 'tesouro'];

/** Allocation groups of the "Investido por tipo" bars (the backend owns this grouping). */
const ALLOCATION: readonly { group: 'bank' | 'tesouro' | 'fii' | 'stock' | 'fund'; label: string; kinds: AssetKind[] }[] = [
  { group: 'bank', label: 'CDB, LCI e LCA', kinds: ['cdb', 'lci', 'lca'] },
  { group: 'tesouro', label: 'Tesouro Direto', kinds: ['tesouro'] },
  { group: 'fii', label: 'FIIs', kinds: ['fii'] },
  { group: 'stock', label: 'Ações', kinds: ['stock'] },
  { group: 'fund', label: 'ETFs e BDRs', kinds: ['etf', 'bdr'] },
];

const BANK_NAMES: Record<string, string> = {
  '260': 'Nubank',
  '102': 'XP Investimentos',
  '208': 'BTG Pactual',
  '077': 'Banco Inter',
};

const LOOKUP: readonly (AssetLookupItem & { quote_date: string })[] = [
  { ticker: 'HGLG11', name: 'CSHG Logística FII', kind: 'fii', last_price: 166.3, quote_date: MOCK_AS_OF },
  { ticker: 'MXRF11', name: 'Maxi Renda FII', kind: 'fii', last_price: 9.62, quote_date: MOCK_AS_OF },
  { ticker: 'PETR4', name: 'Petrobras PN', kind: 'stock', last_price: 38.12, quote_date: MOCK_AS_OF },
  { ticker: 'VALE3', name: 'Vale ON', kind: 'stock', last_price: 61.85, quote_date: MOCK_AS_OF },
  { ticker: 'ITUB4', name: 'Itaú Unibanco PN', kind: 'stock', last_price: 37.4, quote_date: MOCK_AS_OF },
  { ticker: 'IVVB11', name: 'iShares S&P 500', kind: 'etf', last_price: 352.4, quote_date: '2026-12-05' },
  { ticker: 'BOVA11', name: 'iShares Ibovespa', kind: 'etf', last_price: 128.7, quote_date: MOCK_AS_OF },
  { ticker: 'AAPL34', name: 'Apple BDR', kind: 'bdr', last_price: 62.15, quote_date: MOCK_AS_OF },
  { ticker: 'SELIC2029', name: 'Tesouro Selic 2029', kind: 'tesouro', last_price: 16870.2, quote_date: MOCK_AS_OF },
  { ticker: 'IPCA2035', name: 'Tesouro IPCA+ 2035', kind: 'tesouro', last_price: 2210.55, quote_date: MOCK_AS_OF },
  { ticker: 'PRE2031', name: 'Tesouro Prefixado 2031', kind: 'tesouro', last_price: 612.3, quote_date: MOCK_AS_OF },
  {
    ticker: 'IPCAJ2040',
    name: 'Tesouro IPCA+ com Juros Semestrais 2040',
    kind: 'tesouro',
    last_price: 4280.1,
    quote_date: MOCK_AS_OF,
  },
];

interface StoredAsset extends Omit<AssetCreateInput, 'first_movement'> {
  id: number;
  movements: InvestmentMovement[];
}

/** Movement of the cash itself; `delta` is signed (an adjustment stores the difference). */
interface StoredCash {
  id: number;
  kind: CashMovementKind;
  bank_code: string;
  date: string;
  delta: number;
}

/** Below this the cash or a position counts as zero (floating point leftovers). */
const EPSILON = 0.005;

const round2 = (value: number) => Math.round(value * PERCENT) / PERCENT;

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / MS_PER_DAY;
}

function isoFromDayNumber(day: number): string {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
}

function minusMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 - months, d)).toISOString().slice(0, 10);
}

/** "YYYY-MM" months from `first` to `last`, inclusive. */
function monthsBetween(first: string, last: string): string[] {
  const months: string[] = [];
  let [year, month] = first.split('-').map(Number);
  for (let key = first; key <= last; key = `${year}-${String(month).padStart(2, '0')}`) {
    months.push(key);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

function annualRate(indexer: Indexer, rate: number): number {
  if (indexer === 'cdi') return CDI_ANNUAL * (rate / PERCENT);
  if (indexer === 'ipca') return (1 + IPCA_ANNUAL) * (1 + rate / PERCENT) - 1;
  return rate / PERCENT;
}

function quoteOf(ticker: string | null) {
  return LOOKUP.find((item) => item.ticker === ticker);
}

/**
 * Movements up to `day`, oldest first. On the as-of day every movement counts, including one
 * typed today (after the last close), so a new contribution shows up in the position at once.
 */
function movementsUntil(asset: StoredAsset, day: string): InvestmentMovement[] {
  return asset.movements
    .filter((m) => day >= MOCK_AS_OF || m.date <= day)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
}

/** Units held and average cost (contributions only) up to `day`. */
function position(movements: InvestmentMovement[]): { quantity: number; averagePrice: number } {
  let bought = 0;
  let cost = 0;
  let quantity = 0;
  for (const m of movements) {
    const units = m.quantity ?? 0;
    if (m.kind === 'contribution') {
      bought += units;
      cost += units * (m.unit_price ?? 0);
      quantity += units;
    } else {
      quantity -= units;
    }
  }
  return { quantity, averagePrice: bought > 0 ? cost / bought : 0 };
}

/** Price of a market asset on `day`: from the first purchase price to the last quote, with a wiggle. */
function priceAt(asset: StoredAsset, day: string, movements: InvestmentMovement[]): number {
  const last = quoteOf(asset.ticker)?.last_price ?? movements[movements.length - 1]?.unit_price ?? 0;
  const first = movements[0];
  const start = dayNumber(first.date);
  const span = dayNumber(MOCK_AS_OF) - start;
  const fraction = span > 0 ? Math.min(1, (dayNumber(day) - start) / span) : 1;
  const base = first.unit_price ?? last;
  return base + (last - base) * fraction + last * WIGGLE_AMPLITUDE * Math.sin(fraction * Math.PI * WIGGLE_WAVES);
}

/**
 * Day the asset closed: the automatic maturity redemption, a "Tudo" redemption, or the movement that sold the last
 * unit of a market asset. Null while active.
 */
function closedAt(asset: StoredAsset): string | null {
  const closing = asset.movements.find((m) => m.automatic || m.closes);
  if (closing) return closing.date;
  if (!isMarketKind(asset.kind)) return null;
  const movements = movementsUntil(asset, MOCK_AS_OF);
  if (movements.length === 0 || position(movements).quantity > EPSILON) return null;
  return movements[movements.length - 1].date;
}

/** Value of a CDB/LCI/LCA on `day` before any maturity closing (contributions grown, redemptions out). */
function fixedValueAt(asset: StoredAsset, day: string): { invested: number; gross: number } {
  const yearly = annualRate(asset.indexer ?? 'prefixed', asset.rate ?? 0);
  let invested = 0;
  let gross = 0;
  for (const m of movementsUntil(asset, day).filter((x) => !x.automatic && !x.closes)) {
    const sign = m.kind === 'contribution' ? 1 : -1;
    const growth = (1 + yearly) ** (Math.max(0, dayNumber(day) - dayNumber(m.date)) / DAYS_PER_YEAR);
    invested += sign * m.amount;
    gross += sign * m.amount * growth;
  }
  return { invested: round2(invested), gross: round2(Math.max(0, gross)) };
}

/** Cost and gross value of one active position on `day` (0 before its first movement and once closed). */
function valueAt(asset: StoredAsset, day: string): { invested: number; gross: number } {
  const closed = closedAt(asset);
  if (closed && day >= closed) return { invested: 0, gross: 0 };
  const movements = movementsUntil(asset, day);
  if (movements.length === 0) return { invested: 0, gross: 0 };
  if (!isMarketKind(asset.kind)) return fixedValueAt(asset, day);
  const { quantity, averagePrice } = position(movements);
  return { invested: round2(quantity * averagePrice), gross: round2(quantity * priceAt(asset, day, movements)) };
}

/** Estimated income tax on a fixed income gain held from the first contribution until `day`. */
function estimatedTax(asset: StoredAsset, gain: number, day: string): number {
  if (gain <= 0 || !IR_FIXED_INCOME.includes(asset.kind) || IR_EXEMPT.includes(asset.kind)) return 0;
  const firstDay = movementsUntil(asset, day)[0]?.date ?? day;
  const held = dayNumber(day) - dayNumber(firstDay);
  const rate = IR_TABLE.find(([maxDays]) => held <= maxDays)![1];
  return round2(gain * rate);
}

/**
 * What the midnight job does on a maturity date: posts the redemption of a CDB/LCI/LCA with the
 * net estimated value (gross − income tax) and the asset closes.
 */
function settleMaturity(asset: StoredAsset, nextId: () => number): void {
  if (!hasIndexer(asset.kind) || !asset.maturity_date || asset.maturity_date > MOCK_AS_OF) return;
  if (asset.movements.some((m) => m.automatic)) return;
  const { invested, gross } = fixedValueAt(asset, asset.maturity_date);
  if (gross <= EPSILON) return;
  const net = round2(gross - estimatedTax(asset, gross - invested, asset.maturity_date));
  asset.movements.push({
    id: nextId(),
    kind: 'redemption',
    source: null,
    automatic: true,
    closes: true,
    date: asset.maturity_date,
    quantity: null,
    unit_price: null,
    amount: net,
  });
}

function bankName(code: string): string {
  return BANK_NAMES[code] ?? `Banco ${code}`;
}

function realized(asset: StoredAsset, closed: string): NonNullable<InvestmentAsset['realized']> {
  const contributed = round2(asset.movements.filter((m) => m.kind === 'contribution').reduce((t, m) => t + m.amount, 0));
  const returned = round2(asset.movements.filter((m) => m.kind === 'redemption').reduce((t, m) => t + m.amount, 0));
  const maturity = asset.movements.find((m) => m.automatic);
  const before = maturity ? fixedValueAt(asset, maturity.date).gross : returned;
  const first = movementsUntil(asset, MOCK_AS_OF)[0]?.date ?? closed;
  const gain = round2(returned - contributed);
  return {
    contributed,
    returned,
    gain,
    gain_percent: contributed > 0 ? round2((gain / contributed) * PERCENT) : 0,
    tax: maturity ? round2(Math.max(0, before - maturity.amount)) : 0,
    days_held: dayNumber(closed) - dayNumber(first),
  };
}

function toAsset(stored: StoredAsset): InvestmentAsset {
  const market = isMarketKind(stored.kind);
  const closed = closedAt(stored);
  const movements = movementsUntil(stored, MOCK_AS_OF);
  const { quantity, averagePrice } = position(movements);
  const quote = quoteOf(stored.ticker);
  const quoteDate = market ? quote?.quote_date ?? MOCK_AS_OF : MOCK_AS_OF;
  const base = {
    id: stored.id,
    kind: stored.kind,
    name: stored.name,
    ticker: stored.ticker,
    bank_code: stored.bank_code,
    bank_name: bankName(stored.bank_code),
    indexer: stored.indexer,
    rate: stored.rate,
    maturity_date: stored.maturity_date,
    currency: 'BRL' as const,
    average_price: market ? round2(averagePrice) : null,
    last_price: market && movements.length ? round2(priceAt(stored, MOCK_AS_OF, movements)) : null,
    quote_date: quoteDate,
    quote_stale: !closed && quoteDate < MOCK_AS_OF,
  };
  if (closed) {
    const result = realized(stored, closed);
    return {
      ...base,
      quantity: market ? 0 : null,
      invested: 0,
      gross: 0,
      net_estimated: 0,
      gain: result.gain,
      gain_percent: result.gain_percent,
      status: 'closed',
      closed_at: closed,
      realized: result,
    };
  }
  const { invested, gross } = valueAt(stored, MOCK_AS_OF);
  const gain = round2(gross - invested);
  return {
    ...base,
    quantity: market ? quantity : null,
    invested,
    gross,
    net_estimated: round2(gross - estimatedTax(stored, gain, MOCK_AS_OF)),
    gain,
    gain_percent: invested > 0 ? round2((gain / invested) * PERCENT) : 0,
    status: 'active',
    closed_at: null,
    realized: null,
  };
}

function movementFromInput(id: number, input: MovementInput): InvestmentMovement {
  const amount = input.amount ?? round2((input.quantity ?? 0) * (input.unit_price ?? 0));
  return {
    id,
    kind: input.kind,
    source: input.kind === 'contribution' ? input.source ?? 'external' : null,
    automatic: false,
    closes: input.kind === 'redemption' && input.redeem_all === true,
    date: input.date,
    quantity: input.quantity,
    unit_price: input.unit_price,
    amount,
  };
}

/** Assets the screen starts with: every kind, four institutions, one stale quote, one matured CDB. */
function seed(): AssetCreateInput[] {
  const contribution = (date: string, quantity: number | null, unit_price: number | null, amount: number | null) => ({
    kind: 'contribution' as const,
    source: 'external' as const,
    date,
    quantity,
    unit_price,
    amount,
  });
  const fixed = { ticker: null, quantity: null };
  const market = { indexer: null, rate: null, maturity_date: null };
  return [
    { kind: 'cdb', bank_code: '260', name: 'CDB Nubank 110% do CDI', ...fixed, indexer: 'cdi', rate: 110, maturity_date: '2028-03-10', first_movement: contribution('2026-03-10', null, null, 10000) },
    { kind: 'lci', bank_code: '077', name: 'LCI Inter 92% do CDI', ...fixed, indexer: 'cdi', rate: 92, maturity_date: '2027-06-01', first_movement: contribution('2026-06-01', null, null, 20000) },
    { kind: 'lca', bank_code: '208', name: 'LCA BTG IPCA + 5,10%', ...fixed, indexer: 'ipca', rate: 5.1, maturity_date: '2028-09-01', first_movement: contribution('2026-09-01', null, null, 8000) },
    { kind: 'tesouro', bank_code: '102', name: 'Tesouro IPCA+ 2035', ticker: 'IPCA2035', ...market, first_movement: contribution('2026-04-15', 3.2, 2050, null) },
    { kind: 'tesouro', bank_code: '208', name: 'Tesouro Selic 2029', ticker: 'SELIC2029', ...market, first_movement: contribution('2026-02-02', 0.8, 16100, null) },
    { kind: 'fii', bank_code: '102', name: 'CSHG Logística FII', ticker: 'HGLG11', ...market, first_movement: contribution('2026-05-20', 100, 160, null) },
    { kind: 'stock', bank_code: '102', name: 'Petrobras PN', ticker: 'PETR4', ...market, first_movement: contribution('2026-07-01', 200, 36.5, null) },
    { kind: 'etf', bank_code: '208', name: 'iShares S&P 500', ticker: 'IVVB11', ...market, first_movement: contribution('2026-03-25', 30, 310, null) },
    { kind: 'cdb', bank_code: '077', name: 'CDB Inter 105% do CDI', ...fixed, indexer: 'cdi', rate: 105, maturity_date: '2026-10-01', first_movement: contribution('2025-10-01', null, null, 5000) },
  ];
}

/** A filter of the history keeps these line kinds. */
const HISTORY_FILTER: Record<MovementFilter, readonly HistoryKind[]> = {
  all: ['contribution', 'redemption', 'maturity', 'deposit', 'withdrawal', 'adjustment'],
  contribution: ['contribution'],
  redemption: ['redemption', 'maturity'],
  cash: ['deposit', 'withdrawal', 'adjustment'],
};

/** In-memory investments API. One instance per page load (see `investmentService`). */
export function createInvestmentsMock() {
  const assets: StoredAsset[] = [];
  const cashMovements: StoredCash[] = [];
  let nextAssetId = 1;
  let nextMovementId = 1;
  let nextCashId = 1;
  const nextId = () => nextMovementId++;

  function find(id: number): StoredAsset {
    const asset = assets.find((a) => a.id === id);
    if (!asset) throw new Error(`Investimento ${id} não encontrado`);
    return asset;
  }

  function settleAll(): void {
    for (const asset of assets) settleMaturity(asset, nextId);
  }

  /** Cash of one institution on `day`: cash movements + redemptions in − contributions paid from cash. */
  function cashAt(bank: string, day: string): number {
    let total = cashMovements.filter((c) => c.bank_code === bank && (day >= MOCK_AS_OF || c.date <= day)).reduce((t, c) => t + c.delta, 0);
    for (const asset of assets.filter((a) => a.bank_code === bank)) {
      for (const m of movementsUntil(asset, day)) {
        if (m.kind === 'redemption') total += m.amount;
        else if (m.source === 'cash') total -= m.amount;
      }
    }
    return round2(total);
  }

  /** New money of one institution up to `day`: external contributions + deposits − withdrawals. */
  function externalAt(bank: string, day: string): number {
    let total = cashMovements
      .filter((c) => c.bank_code === bank && c.kind !== 'adjustment' && (day >= MOCK_AS_OF || c.date <= day))
      .reduce((t, c) => t + c.delta, 0);
    for (const asset of assets.filter((a) => a.bank_code === bank)) {
      for (const m of movementsUntil(asset, day)) if (m.kind === 'contribution' && m.source !== 'cash') total += m.amount;
    }
    return round2(total);
  }

  function banks(): string[] {
    return [...new Set([...assets.map((a) => a.bank_code), ...cashMovements.map((c) => c.bank_code)])];
  }

  function requireCash(bank: string, amount: number): void {
    if (amount > cashAt(bank, MOCK_AS_OF) + EPSILON) throw new Error(`Caixa insuficiente em ${bankName(bank)}`);
  }

  function detail(asset: StoredAsset): InvestmentAssetDetail {
    const movements = [...asset.movements].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
    return { asset: toAsset(asset), movements };
  }

  const api = {
    overview(institution: string | null, period: PortfolioPeriod): PortfolioOverview {
      const all = assets.map(toAsset);
      const inScope = (bank: string) => !institution || bank === institution;
      const active = all.filter((a) => a.status === 'active');
      const cashByBank = banks()
        .map((code) => ({ bank_code: code, bank_name: bankName(code), amount: cashAt(code, MOCK_AS_OF) }))
        .filter((row) => Math.abs(row.amount) > EPSILON);
      const institutions = banks().map((code) => ({
        bank_code: code,
        bank_name: bankName(code),
        gross: round2(
          active.filter((a) => a.bank_code === code).reduce((t, a) => t + a.gross, 0) + cashAt(code, MOCK_AS_OF),
        ),
      }));
      const visible = active.filter((a) => inScope(a.bank_code));
      const scopedBanks = banks().filter(inScope);
      const applied = round2(visible.reduce((t, a) => t + a.gross, 0));
      const cash = round2(scopedBanks.reduce((t, code) => t + cashAt(code, MOCK_AS_OF), 0));
      const invested = round2(scopedBanks.reduce((t, code) => t + externalAt(code, MOCK_AS_OF), 0));
      const gross = round2(applied + cash);
      const gain = round2(gross - invested);
      const grossOf = (kinds: readonly AssetKind[]) =>
        round2(visible.filter((a) => kinds.includes(a.kind)).reduce((sum, a) => sum + a.gross, 0));
      const fixedIncome = round2(visible.filter((a) => assetGroup(a.kind) === 'fixed').reduce((sum, a) => sum + a.gross, 0));
      const allocation = ALLOCATION.map(({ group, label, kinds }) => ({ group, label, value: grossOf(kinds) }))
        .filter((row) => row.value > 0)
        .sort((a, b) => b.value - a.value)
        .map((row) => ({ ...row, share: applied > 0 ? round2((row.value / applied) * PERCENT) : 0 }));

      const chosen = assets.filter((a) => inScope(a.bank_code));
      const firstDays = [
        ...chosen.flatMap((a) => a.movements.map((m) => m.date)),
        ...cashMovements.filter((c) => inScope(c.bank_code)).map((c) => c.date),
      ].sort();
      const periodStart = period === 'all' ? firstDays[0] : minusMonths(MOCK_AS_OF, PERIOD_MONTHS[period]);
      const start = firstDays.length ? Math.max(dayNumber(periodStart), dayNumber(firstDays[0])) : dayNumber(MOCK_AS_OF);
      const series: PortfolioPoint[] = [];
      for (let day = start; day <= dayNumber(MOCK_AS_OF); day += 1) {
        const iso = isoFromDayNumber(day);
        const positions = chosen.reduce((t, a) => t + valueAt(a, iso).gross, 0);
        const parked = scopedBanks.reduce((t, code) => t + cashAt(code, iso), 0);
        series.push({
          date: iso,
          invested: round2(scopedBanks.reduce((t, code) => t + externalAt(code, iso), 0)),
          gross: round2(positions + parked),
        });
      }

      return {
        as_of: MOCK_AS_OF,
        period,
        institution,
        institutions,
        totals: {
          invested,
          gross,
          applied,
          cash,
          net_estimated: round2(visible.reduce((t, a) => t + a.net_estimated, 0) + cash),
          gain,
          gain_percent: invested > 0 ? round2((gain / invested) * PERCENT) : 0,
          fixed_income: fixedIncome,
          variable_income: round2(applied - fixedIncome),
        },
        cash: {
          total: cash,
          by_bank: cashByBank.filter((row) => inScope(row.bank_code)).sort((a, b) => b.amount - a.amount),
        },
        allocation,
        series,
        assets: visible.sort((a, b) => assetGroup(a.kind).localeCompare(assetGroup(b.kind)) || b.gross - a.gross),
        closed_assets: all
          .filter((a) => a.status === 'closed' && inScope(a.bank_code))
          .sort((a, b) => (b.closed_at ?? '').localeCompare(a.closed_at ?? '')),
      };
    },

    assetDetail(id: number): InvestmentAssetDetail {
      return detail(find(id));
    },

    createAsset(input: AssetCreateInput): InvestmentAssetDetail {
      const { first_movement: first, ...fields } = input;
      const movement = movementFromInput(nextMovementId, first);
      if (movement.source === 'cash') requireCash(input.bank_code, movement.amount);
      nextMovementId += 1;
      const asset: StoredAsset = { ...fields, indexer: hasIndexer(input.kind) ? input.indexer : null, id: nextAssetId++, movements: [movement] };
      assets.push(asset);
      settleAll();
      return detail(asset);
    },

    updateAsset(id: number, input: AssetUpdateInput): InvestmentAssetDetail {
      const asset = find(id);
      Object.assign(asset, input);
      settleAll();
      return detail(asset);
    },

    deleteAsset(id: number): void {
      assets.splice(assets.indexOf(find(id)), 1);
    },

    addMovement(id: number, input: MovementInput): InvestmentAssetDetail {
      const asset = find(id);
      const movement = movementFromInput(nextMovementId, input);
      if (movement.source === 'cash') requireCash(asset.bank_code, movement.amount);
      nextMovementId += 1;
      asset.movements.push(movement);
      return detail(asset);
    },

    /** Edits the amount of the automatic maturity redemption (what really reached the account). */
    updateMaturityAmount(id: number, movementId: number, amount: number): InvestmentAssetDetail {
      const asset = find(id);
      const movement = asset.movements.find((m) => m.id === movementId && m.automatic);
      if (!movement) throw new Error('Só o resgate do vencimento pode ser editado');
      movement.amount = round2(amount);
      return detail(asset);
    },

    deleteMovement(id: number, movementId: number): InvestmentAssetDetail {
      const asset = find(id);
      asset.movements = asset.movements.filter((m) => m.id !== movementId);
      return detail(asset);
    },

    addCashMovement(input: CashMovementInput): PortfolioOverview['cash'] {
      const balance = cashAt(input.bank_code, MOCK_AS_OF);
      if (input.kind === 'withdrawal') requireCash(input.bank_code, input.amount);
      const delta =
        input.kind === 'deposit' ? input.amount : input.kind === 'withdrawal' ? -input.amount : round2(input.amount - balance);
      cashMovements.push({ id: nextCashId++, kind: input.kind, bank_code: input.bank_code, date: input.date, delta: round2(delta) });
      return api.overview(null, 'all').cash;
    },

    movements(filter: {
      institution: string | null;
      kind: MovementFilter;
      period: PortfolioPeriod;
      cursor: string | null;
      limit: number;
    }): MovementHistory {
      const since = filter.period === 'all' ? '' : minusMonths(MOCK_AS_OF, PERIOD_MONTHS[filter.period]);
      const inScope = (bank: string) => !filter.institution || bank === filter.institution;
      const assetRows = assets
        .filter((a) => inScope(a.bank_code))
        .flatMap((a) =>
          a.movements.map((m) => ({
            key: `a-${m.id}`,
            id: m.id,
            kind: (m.automatic ? 'maturity' : m.kind) as HistoryKind,
            date: m.date,
            amount: m.amount,
            quantity: m.quantity,
            unit_price: m.unit_price,
            source: m.source,
            asset_id: a.id,
            asset_name: a.name,
            asset_kind: a.kind,
            ticker: a.ticker,
            bank_code: a.bank_code,
            bank_name: bankName(a.bank_code),
          })),
        );
      const cashRows = cashMovements
        .filter((c) => inScope(c.bank_code))
        .map((c) => ({
          key: `c-${c.id}`,
          id: c.id,
          kind: c.kind as HistoryKind,
          date: c.date,
          amount: Math.abs(c.delta),
          quantity: null,
          unit_price: null,
          source: null,
          asset_id: null,
          asset_name: null,
          asset_kind: null,
          ticker: null,
          bank_code: c.bank_code,
          bank_name: bankName(c.bank_code),
        }));
      const rows = [...assetRows, ...cashRows]
        .filter((m) => HISTORY_FILTER[filter.kind].includes(m.kind) && m.date >= since)
        .sort((a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key));

      // Every month of the window, so a month without contributions shows as zero (constancy).
      const byMonth = new Map<string, { contributed: number; redeemed: number }>();
      const firstMonth = (since || rows[rows.length - 1]?.date || MOCK_AS_OF).slice(0, 7);
      for (const month of monthsBetween(firstMonth, MOCK_AS_OF.slice(0, 7))) {
        byMonth.set(month, { contributed: 0, redeemed: 0 });
      }
      let contributed = 0;
      let redeemed = 0;
      for (const m of rows) {
        const bucket = byMonth.get(m.date.slice(0, 7)) ?? { contributed: 0, redeemed: 0 };
        if (m.kind === 'contribution') {
          bucket.contributed += m.amount;
          contributed += m.amount;
        } else if (m.kind === 'redemption' || m.kind === 'maturity') {
          bucket.redeemed += m.amount;
          redeemed += m.amount;
        }
        byMonth.set(m.date.slice(0, 7), bucket);
      }

      const start = filter.cursor ? Number(filter.cursor) : 0;
      const end = start + filter.limit;
      return {
        items: rows.slice(start, end).map(({ id: _id, ...row }) => row),
        totals: {
          contributed: round2(contributed),
          redeemed: round2(redeemed),
          net: round2(contributed - redeemed),
          count: rows.length,
        },
        monthly: [...byMonth.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([month, v]) => ({ month, contributed: round2(v.contributed), redeemed: round2(v.redeemed) })),
        total: rows.length,
        limit: filter.limit,
        has_more: end < rows.length,
        next_cursor: end < rows.length ? String(end) : null,
      };
    },

    lookup(kind: AssetKind, query: string): AssetLookupItem[] {
      const text = query.trim().toLowerCase();
      const sameFamily = (item: AssetKind) => (kind === 'tesouro' ? item === 'tesouro' : item !== 'tesouro');
      return LOOKUP.filter(
        (item) =>
          sameFamily(item.kind) &&
          (!text || item.ticker.toLowerCase().includes(text) || item.name.toLowerCase().includes(text)),
      ).map(({ ticker, name, kind: itemKind, last_price }) => ({ ticker, name, kind: itemKind, last_price }));
    },
  };

  for (const input of seed()) api.createAsset(input);
  // A partial redemption, so the detail shows both movement kinds.
  api.addMovement(5, { kind: 'redemption', source: null, date: '2026-09-10', quantity: 0.2, unit_price: 16550, amount: null });
  api.addMovement(1, { kind: 'contribution', source: 'external', date: '2026-08-05', quantity: null, unit_price: null, amount: 2000 });
  // The matured CDB Inter money went back to the Inter cash; part of it went to the LCI.
  api.addMovement(2, { kind: 'contribution', source: 'cash', date: '2026-11-05', quantity: null, unit_price: null, amount: 3000 });
  api.addCashMovement({ kind: 'deposit', bank_code: '102', date: '2026-11-20', amount: 1500 });
  return api;
}

export type InvestmentsMock = ReturnType<typeof createInvestmentsMock>;
