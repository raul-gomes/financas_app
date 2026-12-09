import { useState } from 'react';
import { FlaskConical, Plus, TrendingUp } from 'lucide-react';
import { AssetDetailModal } from '@/components/investments/AssetDetailModal';
import { AssetFormModal } from '@/components/investments/AssetFormModal';
import { AssetList } from '@/components/investments/AssetList';
import { MovementHistoryTable } from '@/components/investments/MovementHistoryTable';
import { PrototypeSwitcher } from '@/components/prototype/PrototypeSwitcher';
import { useVariant } from '@/components/prototype/useVariant';
import { VARIANT_A_NAME, VariantA } from '@/pages/investments-prototype/VariantA';
import { VARIANT_B_NAME, VariantB } from '@/pages/investments-prototype/VariantB';
import { VARIANT_C_NAME, VariantC } from '@/pages/investments-prototype/VariantC';
import { MovementFormModal } from '@/components/investments/MovementFormModal';
import { PortfolioChart } from '@/components/investments/PortfolioChart';
import { PortfolioSummary } from '@/components/investments/PortfolioSummary';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChipGroup } from '@/components/ui/chip-group';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { useErrorToast } from '@/hooks/queries/useErrorToast';
import {
  useInvestmentAsset,
  useInvestmentMutations,
  usePortfolioOverview,
} from '@/hooks/queries/useInvestmentQueries';
import { useToast } from '@/hooks/use-toast';
import { formatDate } from '@/lib/format';
import { MOVEMENT_KIND_LABELS, PERIOD_LABELS } from '@/lib/investments';
import { PORTFOLIO_PERIODS } from '@/schemas/investments';
import type {
  AssetCreateInput,
  AssetUpdateInput,
  InvestmentMovement,
  MovementInput,
  MovementKind,
  PortfolioPeriod,
} from '@/types/investments';

/** Chip value meaning "every institution". */
const ALL_INSTITUTIONS = 'all';
const PERIOD_OPTIONS = PORTFOLIO_PERIODS.map((period) => ({ value: period, label: PERIOD_LABELS[period] }));

// PROTOTYPE: layout variants under ?variant= (A, B, C) plus the current layout (D). Keep only
// the winner; the rest goes to a throwaway branch (mattpocock prototype skill).
const VARIANTS = [
  { key: 'A', name: VARIANT_A_NAME },
  { key: 'B', name: VARIANT_B_NAME },
  { key: 'C', name: VARIANT_C_NAME },
  { key: 'D', name: 'Atual' },
] as const;

/**
 * Investments portfolio (admin only for now): evolution chart filtered by institution,
 * KPIs, the positions and their contributions/redemptions. Data comes from the typed mock
 * until the backend exists (docs/plano_investimentos.md).
 */
const Investments = () => {
  const { toast } = useToast();
  const variant = useVariant(VARIANTS);
  const [institution, setInstitution] = useState<string>(ALL_INSTITUTIONS);
  const [period, setPeriod] = useState<PortfolioPeriod>('6m');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [assetForm, setAssetForm] = useState<{ open: boolean; editing: boolean }>({ open: false, editing: false });
  const [movementKind, setMovementKind] = useState<MovementKind | null>(null);
  const [confirmDeleteAsset, setConfirmDeleteAsset] = useState(false);
  const [movementToDelete, setMovementToDelete] = useState<InvestmentMovement | null>(null);

  const overview = usePortfolioOverview(institution === ALL_INSTITUTIONS ? null : institution, period);
  const detail = useInvestmentAsset(selectedId);
  const mutations = useInvestmentMutations();
  useErrorToast(overview.isError, 'Não foi possível carregar os investimentos.');

  const data = overview.data;
  const selectedAsset = detail.data?.asset ?? null;
  const institutionOptions = [
    { value: ALL_INSTITUTIONS, label: 'Todas' },
    ...(data?.institutions ?? []).map((item) => ({ value: item.bank_code, label: item.bank_name })),
  ];

  function failed(action: string) {
    toast({ title: 'Erro', description: `Não foi possível ${action}.`, variant: 'destructive' });
  }

  function createAsset(input: AssetCreateInput) {
    mutations.createAsset.mutate(input, {
      onSuccess: () => {
        setAssetForm({ open: false, editing: false });
        toast({ title: 'Investimento cadastrado' });
      },
      onError: () => failed('cadastrar o investimento'),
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
        onError: () => failed('editar o investimento'),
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
        onError: () => failed('registrar o movimento'),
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
      onError: () => failed('excluir o investimento'),
    });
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
        onError: () => failed('excluir o movimento'),
      },
    );
  }

  return (
    <div className="min-h-screen bg-gradient-subtle px-4 py-6 sm:px-6 md:py-8 lg:px-8">
      <div className={variant === 'D' ? 'mx-auto max-w-5xl space-y-6' : 'mx-auto max-w-6xl space-y-6'}>
        {variant === 'D' && (
        <PageHeader
          icon={TrendingUp}
          title="Investimentos"
          description={data ? `Atualizado com o fechamento de ${formatDate(data.as_of)}` : 'Sua carteira em um só lugar'}
          hideTitleOnMobile
          action={
            <Button onClick={() => setAssetForm({ open: true, editing: false })}>
              <Plus className="mr-1 h-4 w-4" />
              Novo investimento
            </Button>
          }
        />
        )}

        <p className="flex items-center gap-2 rounded-md border border-dashed border-warning/60 bg-warning/10 px-3 py-2 text-sm text-foreground">
          <FlaskConical className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          Dados de exemplo para validar a tela: nada aqui é salvo no servidor e tudo volta ao recarregar.
        </p>

        {overview.isLoading || !data ? (
          <p className="py-12 text-center text-sm text-muted-foreground">Carregando…</p>
        ) : variant !== 'D' ? (
          (() => {
            const props = {
              data,
              institution,
              setInstitution,
              period,
              setPeriod,
              onSelectAsset: setSelectedId,
              onNewAsset: () => setAssetForm({ open: true, editing: false }),
            };
            if (variant === 'A') return <VariantA {...props} />;
            if (variant === 'B') return <VariantB {...props} />;
            return <VariantC {...props} />;
          })()
        ) : (
          <>
            <ChipGroup
              options={institutionOptions}
              value={institution}
              onChange={setInstitution}
              aria-label="Filtrar por instituição"
              bleed
            />

            <PortfolioSummary totals={data.totals} />

            <Card className="border-none shadow-card">
              <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 pb-2">
                <CardTitle className="text-base">Evolução</CardTitle>
                <SegmentedControl
                  options={PERIOD_OPTIONS}
                  value={period}
                  onChange={setPeriod}
                  aria-label="Período do gráfico"
                  size="compact"
                />
              </CardHeader>
              <CardContent>
                <PortfolioChart series={data.series} />
              </CardContent>
            </Card>

            {data.assets.length === 0 ? (
              <EmptyState
                icon={TrendingUp}
                title="Nenhum investimento aqui"
                description="Cadastre o primeiro para acompanhar o crescimento."
              />
            ) : (
              <AssetList assets={data.assets} onSelect={(asset) => setSelectedId(asset.id)} />
            )}

            <MovementHistoryTable
              institution={institution === ALL_INSTITUTIONS ? null : institution}
              period={period}
              onSelectAsset={setSelectedId}
            />
          </>
        )}
      </div>

      <PrototypeSwitcher variants={VARIANTS} />

      <AssetFormModal
        open={assetForm.open}
        onOpenChange={(open) => setAssetForm((current) => ({ ...current, open }))}
        asset={assetForm.editing ? selectedAsset : null}
        onCreate={createAsset}
        onUpdate={updateAsset}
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
      />

      {selectedAsset && (
        <MovementFormModal
          open={movementKind !== null}
          onOpenChange={(open) => !open && setMovementKind(null)}
          asset={selectedAsset}
          initialKind={movementKind ?? 'contribution'}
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
