/** true quando o sistema pede menos movimento. Os efeitos de luz e de contagem consultam isto antes de animar. */
export function reduzirMovimento(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
