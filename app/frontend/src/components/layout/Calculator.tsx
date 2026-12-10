import { useState, type KeyboardEvent } from 'react';
import { Calculator as CalculatorIcon, Copy, Delete } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { useToast } from '@/hooks/use-toast';
import {
  EMPTY_CALCULATOR,
  calculatorCopyText,
  calculatorDisplay,
  calculatorExpression,
  pressKey,
  type CalculatorKey,
  type CalculatorState,
} from '@/lib/calculator';
import { cn } from '@/lib/utils';

/** Keyboard key -> calculator key (digits, operators, Enter, Backspace, Delete). */
const KEYBOARD: Record<string, CalculatorKey> = {
  ',': ',', '.': ',', '+': '+', '-': '−', '*': '×', x: '×', '/': '÷', '%': '%',
  Enter: '=', '=': '=', Backspace: 'backspace', Delete: 'clear',
};

/** Keypad rows; `wide` spans two columns. */
const PAD: { key: CalculatorKey; label: string; kind?: 'op' | 'fn' | 'eq'; wide?: boolean }[] = [
  { key: 'clear', label: 'C', kind: 'fn' },
  { key: 'backspace', label: 'Apagar', kind: 'fn' },
  { key: '%', label: '%', kind: 'fn' },
  { key: '÷', label: '÷', kind: 'op' },
  { key: '7', label: '7' }, { key: '8', label: '8' }, { key: '9', label: '9' },
  { key: '×', label: '×', kind: 'op' },
  { key: '4', label: '4' }, { key: '5', label: '5' }, { key: '6', label: '6' },
  { key: '−', label: '−', kind: 'op' },
  { key: '1', label: '1' }, { key: '2', label: '2' }, { key: '3', label: '3' },
  { key: '+', label: '+', kind: 'op' },
  { key: '0', label: '0', wide: true }, { key: ',', label: ',' },
  { key: '=', label: '=', kind: 'eq' },
];

interface CalculatorPadProps {
  state: CalculatorState;
  onKey: (key: CalculatorKey) => void;
}

/** Display (expression + value + copy) and keypad; also answers the keyboard while focused. */
export function CalculatorPad({ state, onKey }: CalculatorPadProps) {
  const { toast } = useToast();
  const copyText = calculatorCopyText(state);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = /^[0-9]$/.test(event.key) ? (event.key as CalculatorKey) : KEYBOARD[event.key];
    if (!key) return;
    event.preventDefault();
    onKey(key);
  };

  const copy = async () => {
    if (copyText === null) return;
    try {
      await navigator.clipboard.writeText(copyText);
      toast({ title: 'Copiado', description: copyText });
    } catch (error) {
      console.error('Clipboard write failed:', error);
      toast({ title: 'Não foi possível copiar', variant: 'destructive' });
    }
  };

  return (
    <div onKeyDown={onKeyDown} tabIndex={-1} className="space-y-3 outline-none" data-testid="calculator">
      <div className="rounded-lg bg-muted px-3 py-2">
        <p className="min-h-5 truncate text-right text-xs text-muted-foreground" aria-label="Conta digitada">
          {calculatorExpression(state)}
        </p>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={copy}
            disabled={copyText === null}
            aria-label="Copiar resultado"
            title="Copiar resultado"
          >
            <Copy className="h-4 w-4" />
          </Button>
          <output aria-live="polite" aria-label="Resultado" className="min-w-0 flex-1 truncate text-right text-3xl font-bold tabular-nums">
            {calculatorDisplay(state)}
          </output>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {PAD.map(({ key, label, kind, wide }) => (
          <Button
            key={key}
            type="button"
            variant={kind === 'eq' ? 'default' : kind ? 'secondary' : 'outline'}
            className={cn('h-12 text-lg', wide && 'col-span-2', kind === 'op' && 'font-semibold text-primary')}
            onClick={() => onKey(key)}
            aria-label={key === 'backspace' ? 'Apagar' : key === 'clear' ? 'Limpar' : undefined}
          >
            {key === 'backspace' ? <Delete className="h-5 w-5" /> : label}
          </Button>
        ))}
      </div>
      <p className="hidden text-center text-[11px] text-muted-foreground md:block">
        Use o teclado: números, + − * / %, Enter e Backspace
      </p>
    </div>
  );
}

interface CalculatorButtonProps {
  /** Mobile top bar: icon only, opens as a bottom sheet. */
  compact?: boolean;
}

/**
 * Calculator in the app bar: a popover on desktop, a bottom sheet on mobile. The state lives
 * here, so the last expression and result are still there when it is opened again.
 */
export function CalculatorButton({ compact = false }: CalculatorButtonProps) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<CalculatorState>(EMPTY_CALCULATOR);
  const onKey = (key: CalculatorKey) => setState((current) => pressKey(current, key));
  const pad = <CalculatorPad state={state} onKey={onKey} />;

  if (compact) {
    return (
      <>
        <Button
          variant="ghost"
          size="icon"
          className="h-11 w-11"
          aria-label="Calculadora"
          onClick={() => setOpen(true)}
        >
          <CalculatorIcon className="h-5 w-5" />
        </Button>
        <ResponsiveModal open={open} onOpenChange={setOpen} title="Calculadora" size="sm">
          {pad}
        </ResponsiveModal>
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" aria-label="Calculadora" title="Calculadora">
          <CalculatorIcon className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-3" onOpenAutoFocus={(event) => {
        // Focus the pad so typing works at once (the popover would focus its first button).
        event.preventDefault();
        (event.currentTarget as HTMLElement).querySelector<HTMLElement>('[data-testid="calculator"]')?.focus();
      }}>
        {pad}
      </PopoverContent>
    </Popover>
  );
}
