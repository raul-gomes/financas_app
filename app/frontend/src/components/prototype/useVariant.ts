// PROTOTYPE: `?variant=` reader for the throwaway layout variants (see PrototypeSwitcher).
import { useSearchParams } from 'react-router';

export interface PrototypeVariant {
  key: string;
  name: string;
}

/** Reads `?variant=` (defaults to the first key). */
export function useVariant(variants: readonly PrototypeVariant[]): string {
  const [params] = useSearchParams();
  const current = params.get('variant');
  return variants.some((v) => v.key === current) ? (current as string) : variants[0].key;
}
