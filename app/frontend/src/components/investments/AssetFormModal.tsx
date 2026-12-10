import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { BankSelect } from '@/components/ui/bank-select';
import { Button } from '@/components/ui/button';
import { ChipGroup } from '@/components/ui/chip-group';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { maskDateBR } from '@/components/transactions/transactionFormModel';
import { useAssetLookup } from '@/hooks/queries/useInvestmentQueries';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { formatCurrency } from '@/lib/format';
import {
  ASSET_KIND_LABELS,
  INDEXER_LABELS,
  MONEY_SOURCE_LABELS,
  cashOf,
  assetFormFromAsset,
  emptyAssetForm,
  hasIndexer,
  isMarketKind,
  validateAssetForm,
  validateAssetUpdate,
  type AssetFormField,
  type AssetFormValues,
  type FormErrors,
} from '@/lib/investments';
import { ASSET_KINDS, INDEXERS } from '@/schemas/investments';
import type { AssetCreateInput, AssetUpdateInput, CashByBank, InvestmentAsset } from '@/types/investments';

const FORM_ID = 'investment-asset-form';
/** Wait before searching a ticker while the user types. */
const LOOKUP_DEBOUNCE_MS = 300;

const KIND_OPTIONS = ASSET_KINDS.map((kind) => ({ value: kind, label: ASSET_KIND_LABELS[kind] }));
const INDEXER_OPTIONS = INDEXERS.map((indexer) => ({ value: indexer, label: INDEXER_LABELS[indexer] }));

interface AssetFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Present = edit mode (no kind, code nor first contribution). */
  asset?: InvestmentAsset | null;
  onCreate: (input: AssetCreateInput) => void;
  onUpdate: (id: number, input: AssetUpdateInput) => void;
  /** Cash per institution: the first contribution can be paid from it. */
  cash: CashByBank;
  saving?: boolean;
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * New investment (kind, institution, what it is and the first contribution) or edit of an
 * existing one. B3 codes come from the lookup; Tesouro titles from the official list.
 */
export function AssetFormModal({ open, onOpenChange, asset, onCreate, onUpdate, cash, saving }: AssetFormModalProps) {
  const editing = Boolean(asset);
  const [values, setValues] = useState<AssetFormValues>(() => emptyAssetForm(new Date()));
  const [errors, setErrors] = useState<FormErrors<AssetFormField>>({});

  useEffect(() => {
    if (!open) return;
    setValues(asset ? assetFormFromAsset(asset, new Date()) : emptyAssetForm(new Date()));
    setErrors({});
  }, [open, asset]);

  const { kind } = values;
  const market = isMarketKind(kind);
  const indexed = hasIndexer(kind);
  const tickerQuery = useDebouncedValue(values.ticker, LOOKUP_DEBOUNCE_MS);
  const lookup = useAssetLookup(kind, kind === 'tesouro' ? '' : tickerQuery, open && !editing && market);

  function set<F extends AssetFormField>(field: F, value: AssetFormValues[F]) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  /** Choosing the institution also picks the cash as source when it has money waiting. */
  function changeBank(code: string) {
    setValues((current) => ({ ...current, bank_code: code, source: cashOf(cash, code) > 0 ? 'cash' : 'external' }));
    setErrors((current) => ({ ...current, bank_code: undefined, source: undefined }));
  }

  const bankCash = values.bank_code ? cashOf(cash, values.bank_code) : 0;

  function pickTicker(ticker: string) {
    const item = lookup.data?.find((option) => option.ticker === ticker);
    setValues((current) => ({
      ...current,
      ticker,
      name: item?.name ?? current.name,
      unit_price: current.unit_price || (item ? String(item.last_price) : ''),
    }));
    setErrors((current) => ({ ...current, ticker: undefined }));
  }

  function changeKind(next: AssetFormValues['kind']) {
    setValues((current) => ({ ...emptyAssetForm(new Date()), kind: next, bank_code: current.bank_code, date: current.date }));
    setErrors({});
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (asset) {
      const result = validateAssetUpdate(values);
      setErrors(result.errors);
      if (result.payload) onUpdate(asset.id, result.payload);
      return;
    }
    const result = validateAssetForm(values, new Date(), cash);
    setErrors(result.errors);
    if (result.payload) onCreate(result.payload);
  }

  const suggestions = kind !== 'tesouro' && values.ticker && !lookup.data?.some((o) => o.ticker === values.ticker.toUpperCase())
    ? lookup.data ?? []
    : [];

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? 'Editar investimento' : 'Novo investimento'}
      size="md"
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form={FORM_ID} disabled={saving}>
            {saving ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} className="space-y-4" noValidate>
        {!editing && (
          <div className="space-y-1.5">
            <Label>Tipo</Label>
            <ChipGroup options={KIND_OPTIONS} value={kind} onChange={changeKind} aria-label="Tipo de investimento" />
          </div>
        )}

        <Field id="asset-bank" label="Onde está (instituição)" error={errors.bank_code}>
          <BankSelect value={values.bank_code || undefined} onValueChange={(code) => changeBank(code ?? '')} />
        </Field>

        {market && kind === 'tesouro' && !editing && (
          <Field id="asset-ticker" label="Título" error={errors.ticker}>
            <Select value={values.ticker} onValueChange={pickTicker}>
              <SelectTrigger id="asset-ticker" aria-label="Título do Tesouro">
                <SelectValue placeholder="Escolha o título" />
              </SelectTrigger>
              <SelectContent>
                {(lookup.data ?? []).map((item) => (
                  <SelectItem key={item.ticker} value={item.ticker}>
                    {item.name} · {formatCurrency(item.last_price)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}

        {market && kind !== 'tesouro' && !editing && (
          <Field id="asset-ticker" label="Código na B3" error={errors.ticker}>
            <Input
              id="asset-ticker"
              value={values.ticker}
              onChange={(event) => set('ticker', event.target.value.toUpperCase())}
              placeholder="Ex.: HGLG11, PETR4"
              autoComplete="off"
              aria-invalid={Boolean(errors.ticker)}
            />
            {suggestions.length > 0 && (
              <ul aria-label="Sugestões de código" className="mt-1 max-h-48 overflow-y-auto rounded-md border border-border bg-popover">
                {suggestions.map((item) => (
                  <li key={item.ticker}>
                    <button
                      type="button"
                      onClick={() => pickTicker(item.ticker)}
                      className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-muted"
                    >
                      <span>
                        <span className="font-medium">{item.ticker}</span>{' '}
                        <span className="text-muted-foreground">{item.name}</span>
                      </span>
                      <span className="text-muted-foreground">{formatCurrency(item.last_price)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Field>
        )}

        {(editing || indexed || (market && values.ticker)) && (
          <Field id="asset-name" label={indexed && !editing ? 'Nome (opcional)' : 'Nome'} error={errors.name}>
            <Input
              id="asset-name"
              value={values.name}
              onChange={(event) => set('name', event.target.value)}
              placeholder={indexed ? 'Ex.: CDB Nubank 110% do CDI' : undefined}
            />
          </Field>
        )}

        {indexed && (
          <>
            <div className="space-y-1.5">
              <Label>Indexador</Label>
              <SegmentedControl
                options={INDEXER_OPTIONS}
                value={values.indexer}
                onChange={(indexer) => set('indexer', indexer)}
                aria-label="Indexador"
                fill
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                id="asset-rate"
                label={values.indexer === 'cdi' ? 'Percentual do CDI (%)' : 'Taxa ao ano (%)'}
                error={errors.rate}
              >
                <Input
                  id="asset-rate"
                  inputMode="decimal"
                  value={values.rate}
                  onChange={(event) => set('rate', event.target.value)}
                  placeholder={values.indexer === 'cdi' ? 'Ex.: 110' : 'Ex.: 6,20'}
                />
              </Field>
              <Field id="asset-maturity" label="Vencimento" error={errors.maturity}>
                <Input
                  id="asset-maturity"
                  inputMode="numeric"
                  placeholder="dd/mm/aaaa"
                  value={values.maturity}
                  onChange={(event) => set('maturity', maskDateBR(event.target.value))}
                />
              </Field>
            </div>
          </>
        )}

        {!editing && (
          <fieldset className="space-y-4 rounded-lg border border-border p-3">
            <legend className="px-1 text-sm font-medium">Primeiro aporte</legend>
            <div className="space-y-1.5">
              <Label>De onde vem o dinheiro?</Label>
              <SegmentedControl
                options={[
                  { value: 'cash' as const, label: `${MONEY_SOURCE_LABELS.cash} (${formatCurrency(bankCash)})` },
                  { value: 'external' as const, label: MONEY_SOURCE_LABELS.external },
                ]}
                value={values.source}
                onChange={(source) => set('source', source)}
                aria-label="De onde vem o dinheiro"
                fill
              />
              {errors.source && <p className="text-xs text-destructive">{errors.source}</p>}
            </div>
            <Field id="asset-date" label={market ? 'Data da compra' : 'Data da aplicação'} error={errors.date}>
              <Input
                id="asset-date"
                inputMode="numeric"
                placeholder="dd/mm/aaaa"
                value={values.date}
                onChange={(event) => set('date', maskDateBR(event.target.value))}
              />
            </Field>
            {market ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="asset-quantity" label="Quantidade" error={errors.quantity}>
                  <Input
                    id="asset-quantity"
                    inputMode="decimal"
                    value={values.quantity}
                    onChange={(event) => set('quantity', event.target.value)}
                    placeholder={kind === 'tesouro' ? 'Ex.: 1,25' : 'Ex.: 100'}
                  />
                </Field>
                <Field id="asset-unit-price" label="Preço médio" error={errors.unit_price}>
                  <CurrencyInput
                    id="asset-unit-price"
                    value={values.unit_price}
                    onChange={(value) => set('unit_price', value)}
                  />
                </Field>
              </div>
            ) : (
              <Field id="asset-amount" label="Valor aplicado" error={errors.amount}>
                <CurrencyInput id="asset-amount" value={values.amount} onChange={(value) => set('amount', value)} />
              </Field>
            )}
          </fieldset>
        )}
      </form>
    </ResponsiveModal>
  );
}
