import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

/**
 * Título com um brilho que passa de tempos em tempos. Feito com um único elemento
 * que só se move em transform.
 * O texto continua sólido: o brilho é uma faixa transparente por cima, sem gradiente no texto.
 */
export function TituloBrilho({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('relative inline-block overflow-hidden align-middle', className)}>
      {children}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-2/5 bg-linear-to-r from-transparent via-foreground/30 to-transparent will-change-transform motion-safe:animate-[varredura-brilho_5.6s_ease-in-out_infinite]"
      />
    </span>
  );
}
