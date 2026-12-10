import { useState } from 'react';
import { TrendingUp } from 'lucide-react';
import { ChartAnchors } from '@/components/dashboards/ChartAnchors';
import { AllocationBars } from '@/components/investments/AllocationBars';
import { AssetDetailModal } from '@/components/investments/AssetDetailModal';
import { AssetFormModal } from '@/components/investments/AssetFormModal';
import { AssetTabs } from '@/components/investments/AssetTabs';
import { CashModal } from '@/components/investments/CashModal';
import { CashMovementModal } from '@/components/investments/CashMovementModal';
import { MaturityAmountModal } from '@/components/investments/MaturityAmountModal';
import { MovementFormModal } from '@/components/investments/MovementFormModal';
import { MovementHistoryPanel } from '@/components/investments/MovementHistoryPanel';
import { PortfolioChart } from '@/components/investments/PortfolioChart';
import { PortfolioFilters } from '@/components/investments/PortfolioFilters';
import { PortfolioKpiCards } from '@/components/investments/PortfolioKpiCards';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { useErrorToast } from '@/hooks/queries/useErrorToast';
import {
  useInvestmentAsset,
  useInvestmentMutations,
  usePortfolioOverview,
} from '@/hooks/queries/useInvestmentQueries';
import { useToast } from '@/hooks/use-toast';
import { InvestmentApiError } from '@/services/investmentService';
import { formatDate } from '@/lib/format';
import { CASH_KIND_LABELS, MOVEMENT_KIND_LABELS, cashOf } from '@/lib/investments';
import type {
  AssetCreateInput,
  AssetUpdateInput,
  CashMovementInput,
  CashMovementKind,
  InvestmentMovement,
  MovementInput,
  MovementKind,
  PortfolioPeriod,
} from '@/types/investments';

/**
 * Investments portfolio (admin only for now), layout "A" chosen by the owner on 2026-12-09
 * (the other prototype variants live on the branch prototype/investments-layout), laid out
 * like the financial page so both read as one app: filters and section shortcuts on top,
 * KPI cards and charts in the 3/5 column, the contribution history panel (contributed /
 * redeemed / net on top) in the 2/5 column. Data comes from the /investments API
 * (docs/plano_investimentos.md).
 */
/** Section shortcuts, as on the financial page. */
const ANCHORS = [
  { id: 'investimentos-ancora-metricas', label: 'Métricas' },
  { id: 'investimentos-ancora-evolucao', label: 'Evolução' },
  { id: 'investimentos-ancora-tipo', label: 'Por tipo' },
  { id: 'investimentos-ancora-ativos', label: 'Meus investimentos' },
];

const Investments = () => {
  const { toast } = useToast();
  const [institution, setInstitution] = useState<string | null>(null);
  const [period, setPeriod] = useState<PortfolioPeriod>('6m');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [assetForm, setAssetForm] = useState<{ open: boolean; editing: boolean }>({ open: false, editing: false });
  const [movementKind, setMovementKind] = useState<MovementKind | null>(null);
  const [confirmDeleteAsset, setConfirmDeleteAsset] = useState(false);
  const [movementToDelete, setMovementToDelete] = useState<InvestmentMovement | null>(null);
  const [cashOpen, setCashOpen] = useState(false);
  const [cashKind, setCashKind] = useState<CashMovementKind | null>(null);
  const [maturityToEdit, setMaturityToEdit] = useState<InvestmentMovement | null>(null);

  const overview = usePortfolioOverview(institution, period);
  const detail = useInvestmentAsset(selectedId);
  const mutations = useInvestmentMutations();
  useErrorToast(overview.isError, 'Não foi possível carregar os investimentos.');

  const data = overview.data;
  const selectedAsset = detail.data?.asset ?? null;
  const openNewAsset = () => setAssetForm({ open: true, editing: false });

  /** Error toast: the backend's rule message when it sent one, otherwise a generic text. */
  function failed(action: string, error?: unknown) {
    const description =
      error instanceof InvestmentApiError && error.fromServer ? error.message : `Não foi possível ${action}.`;
    toast({ title: 'Erro', description, variant: 'destructive' });
  }

  function createAsset(input: AssetCreateInput) {
    mutations.createAsset.mutate(input, {
      onSuccess: () => {
        setAssetForm({ open: false, editing: false });
        toast({ title: 'Investimento cadastrado' });
      },
      onError: (error) => failed('cadastrar o investimento', error),
    });
  }

  function updateAsset(id: number, input: AssetUpdateInput) {
    mutations.updateAsset.mutate(
      { id, input },
      {
        onSuccess: () => {
          setAssetForm({ open: false, editing: false });
          toast({ title: 'Investimento atualizado' });
        },
        onError: (error) => failed('editar o investimento', error),
      },
    );
  }

  function addMovement(input: MovementInput) {
    if (selectedId === null) return;
    mutations.addMovement.mutate(
      { id: selectedId, input },
      {
        onSuccess: () => {
          setMovementKind(null);
          toast({ title: `${MOVEMENT_KIND_LABELS[input.kind]} registrado` });
        },
        onError: (error) => failed('registrar o movimento', error),
      },
    );
  }

  function deleteAsset() {
    if (selectedId === null) return;
    mutations.deleteAsset.mutate(selectedId, {
      onSuccess: () => {
        setConfirmDeleteAsset(false);
        setSelectedId(null);
        toast({ title: 'Investimento excluído' });
      },
      onError: (error) => failed('excluir o investimento', error),
    });
  }

  function addCashMovement(input: CashMovementInput) {
    mutations.addCashMovement.mutate(input, {
      onSuccess: () => {
        setCashKind(null);
        toast({ title: `${CASH_KIND_LABELS[input.kind]}: caixa atualizado` });
      },
      onError: (error) => failed('movimentar o caixa', error),
    });
  }

  function updateMaturityAmount(amount: number) {
    if (selectedId === null || !maturityToEdit) return;
    mutations.updateMaturityAmount.mutate(
      { id: selectedId, movementId: maturityToEdit.id, amount },
      {
        onSuccess: () => {
          setMaturityToEdit(null);
          toast({ title: 'Valor do vencimento atualizado' });
        },
        onError: (error) => failed('editar o valor do vencimento', error),
      },
    );
  }

  function deleteMovement() {
    if (selectedId === null || !movementToDelete) return;
    mutations.deleteMovement.mutate(
      { id: selectedId, movementId: movementToDelete.id },
      {
        onSuccess: () => {
          setMovementToDelete(null);
          toast({ title: 'Movimento excluído' });
        },
        onError: (error) => failed('excluir o movimento', error),
      },
    );
  }

  return (
    <div className="min-h-screen bg-gradient-subtle">
      <main className="w-full space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        {overview.isLoading || !data ? (
          <p role="status" className="py-12 text-center text-sm text-muted-foreground">
            Carregando investimentos...
          </p>
        ) : (
          <>
            <PortfolioFilters
              institutions={data.institutions}
              institution={institution}
              onInstitutionChange={setInstitution}
              period={period}
              onPeriodChange={setPeriod}
            />

            <ChartAnchors items={ANCHORS} />

            {/* Same grid as the financial page: dashboard (3/5) and side panel (2/5). */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-5 lg:gap-8">
              <div className="min-w-0 space-y-6 animate-fade-in lg:col-span-3">
                <PortfolioKpiCards totals={data.totals} />

                <Card id="investimentos-ancora-evolucao" className="scroll-mt-20 border-none p-6 shadow-card">
                  <div className="mb-3">
                    <h2 className="text-xl font-semibold text-foreground">Evolução da carteira</h2>
                    <p className="text-xs text-muted-foreground">Calculado em {formatDate(data.as_of)} com as últimas cotações e índices publicados</p>
                  </div>
                  <PortfolioChart series={data.series} heightClassName="h-56 md:h-72" />
                </Card>

                <Card id="investimentos-ancora-tipo" className="scroll-mt-20 border-none p-6 shadow-card">
                  <h2 className="mb-4 text-xl font-semibold text-foreground">Investido por tipo</h2>
                  <AllocationBars allocation={data.allocation} />
                </Card>

                <Card id="investimentos-ancora-ativos" className="scroll-mt-20 border-none p-6 shadow-card">
                  <h2 className="mb-3 text-xl font-semibold text-foreground">Meus investimentos</h2>
                  {data.assets.length === 0 && data.closed_assets.length === 0 ? (
                    <EmptyState
                      icon={TrendingUp}
                      title="Nenhum investimento aqui"
                      description="Cadastre o primeiro para acompanhar o crescimento."
                    >
                      <Button size="sm" onClick={openNewAsset}>
                        Adicionar investimento
                      </Button>
                    </EmptyState>
                  ) : (
                    <AssetTabs assets={data.assets} closedAssets={data.closed_assets} onSelect={setSelectedId} />
                  )}
                </Card>
              </div>

              {/* Side panel, like the Extrato Financeiro: stays in view while the dashboard scrolls. */}
              <div className="flex flex-col animate-slide-up max-lg:h-[80vh] lg:sticky lg:top-6 lg:col-span-2 lg:h-[calc(100vh-3rem)] lg:self-start">
                <div className="flex h-full min-h-0 flex-col rounded-lg border border-border bg-card shadow-card">
                  <MovementHistoryPanel
                    institution={institution}
                    period={period}
                    onSelectAsset={setSelectedId}
                    onNewAsset={openNewAsset}
                    cashTotal={data.cash.total}
                    onOpenCash={() => setCashOpen(true)}
                  />
                </div>
              </div>
            </div>
          </>
        )}
      </main>

      <AssetFormModal
        open={assetForm.open}
        onOpenChange={(open) => setAssetForm((current) => ({ ...current, open }))}
        asset={assetForm.editing ? selectedAsset : null}
        onCreate={createAsset}
        onUpdate={updateAsset}
        cash={data?.cash.by_bank ?? []}
        saving={mutations.createAsset.isPending || mutations.updateAsset.isPending}
      />

      <AssetDetailModal
        // Stays open under the movement/edit modals: closing it at the same time would return the
        // focus to the list, which Radix reads as a click outside the new modal and closes it too.
        open={selectedId !== null}
        onOpenChange={(open) => !open && setSelectedId(null)}
        detail={detail.data}
        loading={detail.isLoading}
        onMovement={setMovementKind}
        onEdit={() => setAssetForm({ open: true, editing: true })}
        onDelete={() => setConfirmDeleteAsset(true)}
        onDeleteMovement={setMovementToDelete}
        onEditMaturity={setMaturityToEdit}
      />

      <MaturityAmountModal
        movement={maturityToEdit}
        onOpenChange={(open) => !open && setMaturityToEdit(null)}
        onSubmit={updateMaturityAmount}
        saving={mutations.updateMaturityAmount.isPending}
      />

      {data && (
        <CashModal
          // Stays open under the movement form (same reason as the asset detail).
          open={cashOpen}
          onOpenChange={setCashOpen}
          cash={data.cash}
          onAction={setCashKind}
        />
      )}

      <CashMovementModal
        open={cashKind !== null}
        onOpenChange={(open) => !open && setCashKind(null)}
        initialKind={cashKind ?? 'deposit'}
        cash={data?.cash.by_bank ?? []}
        onSubmit={addCashMovement}
        saving={mutations.addCashMovement.isPending}
      />

      {selectedAsset && (
        <MovementFormModal
          open={movementKind !== null}
          onOpenChange={(open) => !open && setMovementKind(null)}
          asset={selectedAsset}
          initialKind={movementKind ?? 'contribution'}
          cashAvailable={cashOf(data?.cash.by_bank ?? [], selectedAsset.bank_code)}
          onSubmit={addMovement}
          saving={mutations.addMovement.isPending}
        />
      )}

      <ConfirmDialog
        open={confirmDeleteAsset}
        onOpenChange={setConfirmDeleteAsset}
        title="Excluir investimento?"
        description={`${selectedAsset?.name ?? ''} e todos os movimentos serão apagados.`}
        confirmLabel="Excluir"
        destructive
        onConfirm={deleteAsset}
      />

      <ConfirmDialog
        open={movementToDelete !== null}
        onOpenChange={(open) => !open && setMovementToDelete(null)}
        title="Excluir movimento?"
        description={
          movementToDelete
            ? `${MOVEMENT_KIND_LABELS[movementToDelete.kind]} de ${formatDate(movementToDelete.date)}.`
            : undefined
        }
        confirmLabel="Excluir"
        destructive
        onConfirm={deleteMovement}
      />
    </div>
  );
};

export default Investments;
