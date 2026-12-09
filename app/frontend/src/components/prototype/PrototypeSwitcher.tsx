// PROTOTYPE: throwaway variant switcher (mattpocock prototype skill, UI branch). Never shipped:
// it renders nothing outside the Vite dev server. Remove with the variants once one wins.
import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useVariant, type PrototypeVariant } from './useVariant';

/** Floating pill at the bottom: ‹ B (name) ›, plus the ← → keys outside inputs. */
export function PrototypeSwitcher({ variants }: { variants: readonly PrototypeVariant[] }) {
  const [params, setParams] = useSearchParams();
  const current = useVariant(variants);
  const index = variants.findIndex((v) => v.key === current);

  function go(delta: number) {
    const next = variants[(index + delta + variants.length) % variants.length];
    const updated = new URLSearchParams(params);
    updated.set('variant', next.key);
    setParams(updated, { replace: true });
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable], [role="dialog"], svg')) return;
      if (event.key === 'ArrowLeft') go(-1);
      if (event.key === 'ArrowRight') go(1);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!import.meta.env.DEV) return null;
  const variant = variants[index];
  return (
    <div className="fixed bottom-24 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-1 rounded-full bg-zinc-900 px-2 py-1.5 text-sm text-white shadow-2xl ring-2 ring-fuchsia-500 md:bottom-6">
      <button type="button" aria-label="Variante anterior" onClick={() => go(-1)} className="rounded-full p-1.5 hover:bg-white/15">
        <ChevronLeft className="h-4 w-4" />
      </button>
      <span className="min-w-[12rem] px-2 text-center">
        <span className="font-bold">{variant.key}</span> · {variant.name}
      </span>
      <button type="button" aria-label="Próxima variante" onClick={() => go(1)} className="rounded-full p-1.5 hover:bg-white/15">
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}
