import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryKeys';
import { InvestmentService } from '@/services/investmentService';
import type {
  AssetCreateInput,
  AssetKind,
  AssetUpdateInput,
  CashMovementInput,
  MovementFilter,
  MovementInput,
  PortfolioPeriod,
} from '@/types/investments';

/**
 * Portfolio overview for one institution (null = all) and chart window; keeps the previous
 * answer on screen while a new filter loads.
 */
export function usePortfolioOverview(institution: string | null, period: PortfolioPeriod) {
  return useQuery({
    queryKey: queryKeys.investments.overview(institution, period),
    queryFn: () => InvestmentService.getOverview(institution, period),
    placeholderData: keepPreviousData,
  });
}

/** One asset with its movements; idle while `id` is null (detail closed). */
export function useInvestmentAsset(id: number | null) {
  return useQuery({
    queryKey: queryKeys.investments.asset(id ?? 0),
    queryFn: () => InvestmentService.getAsset(id as number),
    enabled: id !== null,
  });
}

/** Page size of the movement history ("Carregar mais" brings the next one). */
export const MOVEMENT_HISTORY_PAGE_SIZE = 20;

/** Contribution/redemption history of the filtered portfolio, newest first, paged by cursor. */
export function useMovementHistory(institution: string | null, kind: MovementFilter, period: PortfolioPeriod) {
  return useInfiniteQuery({
    queryKey: queryKeys.investments.movements(institution, kind, period),
    queryFn: ({ pageParam }) =>
      InvestmentService.getMovements({ institution, kind, period, cursor: pageParam, limit: MOVEMENT_HISTORY_PAGE_SIZE }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    placeholderData: keepPreviousData,
  });
}

/** B3 tickers or Tesouro titles for the new-asset form. */
export function useAssetLookup(kind: AssetKind, query: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.investments.lookup(kind, query),
    queryFn: () => InvestmentService.lookup(kind, query),
    enabled,
    placeholderData: keepPreviousData,
  });
}

/**
 * Asset, movement and cash mutations. Each one refreshes the whole investments domain (overview,
 * chart, history and open detail), since one movement changes totals, cash, series and the position.
 */
export function useInvestmentMutations() {
  const queryClient = useQueryClient();
  const onSuccess = () => queryClient.invalidateQueries({ queryKey: queryKeys.investments.all });
  return {
    createAsset: useMutation({ mutationFn: (input: AssetCreateInput) => InvestmentService.createAsset(input), onSuccess }),
    updateAsset: useMutation({
      mutationFn: ({ id, input }: { id: number; input: AssetUpdateInput }) => InvestmentService.updateAsset(id, input),
      onSuccess,
    }),
    deleteAsset: useMutation({ mutationFn: (id: number) => InvestmentService.deleteAsset(id), onSuccess }),
    addMovement: useMutation({
      mutationFn: ({ id, input }: { id: number; input: MovementInput }) => InvestmentService.addMovement(id, input),
      onSuccess,
    }),
    updateMaturityAmount: useMutation({
      mutationFn: ({ id, movementId, amount }: { id: number; movementId: number; amount: number }) =>
        InvestmentService.updateMaturityAmount(id, movementId, amount),
      onSuccess,
    }),
    addCashMovement: useMutation({ mutationFn: (input: CashMovementInput) => InvestmentService.addCashMovement(input), onSuccess }),
    deleteMovement: useMutation({
      mutationFn: ({ id, movementId }: { id: number; movementId: number }) =>
        InvestmentService.deleteMovement(id, movementId),
      onSuccess,
    }),
  };
}
