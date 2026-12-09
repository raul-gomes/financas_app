// PROTOTYPE: data helpers shared by the throwaway variants of /investments (?variant=A|B|C|D).
import type { AssetKind, PortfolioOverview, PortfolioPeriod } from '@/types/investments';

export const ALL_INSTITUTIONS = 'all';

export interface VariantProps {
  data: PortfolioOverview;
  institution: string;
  setInstitution: (value: string) => void;
  period: PortfolioPeriod;
  setPeriod: (value: PortfolioPeriod) => void;
  onSelectAsset: (id: number) => void;
  onNewAsset: () => void;
}

/** Allocation groups (<= 5 parts, dataviz cap for a segmented bar). */
export const ALLOCATION_GROUPS: { key: string; label: string; kinds: AssetKind[]; swatch: string }[] = [
  { key: 'bank', label: 'CDB, LCI e LCA', kinds: ['cdb', 'lci', 'lca'], swatch: 'bg-[#257de0] dark:bg-[#338ced]' },
  { key: 'tesouro', label: 'Tesouro', kinds: ['tesouro'], swatch: 'bg-[#f47230] dark:bg-[#e76624]' },
  { key: 'fii', label: 'FIIs', kinds: ['fii'], swatch: 'bg-[#00b894] dark:bg-[#00a888]' },
  { key: 'stock', label: 'Ações', kinds: ['stock'], swatch: 'bg-[#f2a600] dark:bg-[#d28e05]' },
  { key: 'fund', label: 'ETFs e BDRs', kinds: ['etf', 'bdr'], swatch: 'bg-[#ee7fac] dark:bg-[#e24d8b]' },
];

/** Gross value per allocation group (largest first when `ranked`). */
export function allocation(data: PortfolioOverview, ranked = false) {
  const total = data.totals.gross || 1;
  const rows = ALLOCATION_GROUPS.map((group) => {
    const value = data.assets.filter((a) => group.kinds.includes(a.kind)).reduce((sum, a) => sum + a.gross, 0);
    return { ...group, value, share: (value / total) * 100 };
  }).filter((row) => row.value > 0);
  return ranked ? rows.sort((a, b) => b.value - a.value) : rows;
}
