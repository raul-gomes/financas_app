import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { History } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDescriptionSuggestions } from '@/hooks/queries/useTransactionQueries';
import { categoryLabel, paymentMethodLabel } from '@/lib/transactionLabels';
import type { DescriptionSuggestion } from '@/types/financial';
import type { TransactionForm } from './useTransactionForm';

/** Wait after the last keystroke before asking for suggestions. */
const SUGGESTIONS_DEBOUNCE_MS = 250;
const LISTBOX_ID = 'description-suggestions';

interface DescriptionFieldProps {
  form: TransactionForm;
  placeholder: string;
}

/** `value`, updated only after it stops changing for `delayMs`. */
function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

/**
 * Description input. When creating, it lists descriptions already used (same type and PF/PJ)
 * while the user types; picking one copies its category, subcategory and payment method and
 * leaves the amount for the user.
 */
export function DescriptionField({ form, placeholder }: DescriptionFieldProps) {
  const { values, setValues, suggestDescriptions, applySuggestion } = form;
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);

  const query = useDebouncedValue(values.description, SUGGESTIONS_DEBOUNCE_MS);
  const { data: suggestions = [] } = useDescriptionSuggestions(
    query,
    values.type,
    values.entity_type,
    suggestDescriptions && open,
  );
  const visible = open && suggestions.length > 0;

  useEffect(() => {
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    return () => document.removeEventListener('mousedown', closeOnOutsideClick);
  }, []);

  const pick = (suggestion: DescriptionSuggestion) => {
    applySuggestion(suggestion);
    setOpen(false);
    if (!values.amount) document.getElementById('amount')?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!visible) return;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setHighlighted((i) => Math.min(i + 1, suggestions.length - 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        setHighlighted((i) => Math.max(i - 1, 0));
        break;
      case 'Enter':
        event.preventDefault();
        pick(suggestions[Math.min(highlighted, suggestions.length - 1)]);
        break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation(); // closes the list, not the dialog
        setOpen(false);
        break;
    }
  };

  return (
    <div className="space-y-2" ref={rootRef}>
      <Label htmlFor="description">Descrição *</Label>
      <div className="relative">
        <Input
          id="description"
          placeholder={placeholder}
          value={values.description}
          autoComplete="off"
          role={suggestDescriptions ? 'combobox' : undefined}
          aria-expanded={suggestDescriptions ? visible : undefined}
          aria-controls={suggestDescriptions ? LISTBOX_ID : undefined}
          aria-autocomplete={suggestDescriptions ? 'list' : undefined}
          onChange={(e) => {
            setValues({ description: e.target.value });
            setHighlighted(0);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
          required
        />
        {visible && (
          <ul
            id={LISTBOX_ID}
            role="listbox"
            aria-label="Descrições já usadas"
            className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-border bg-card shadow-lg"
          >
            {suggestions.map((suggestion, idx) => (
              <li
                key={suggestion.description}
                role="option"
                aria-selected={idx === highlighted}
                onMouseDown={(e) => e.preventDefault()} // keep the input focused
                onClick={() => pick(suggestion)}
                onMouseEnter={() => setHighlighted(idx)}
                className={`flex cursor-pointer items-start gap-3 border-b border-border px-3 py-2 last:border-b-0 ${
                  idx === highlighted ? 'bg-primary/10' : 'hover:bg-muted'
                }`}
              >
                <History className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{suggestion.description}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {categoryLabel(suggestion.category_name)} › {suggestion.subcategory_name} ·{' '}
                    {paymentMethodLabel(suggestion.payment_method)}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
