import type { ComponentProps } from 'react';
import { cn } from '../../lib/utils';

/** Bloco de carregamento com brilho que passa uma vez a cada ciclo. Só transform, e parado com reduced-motion. */
function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn(
        'relative overflow-hidden rounded-[var(--radius)] bg-secondary/80 before:absolute before:inset-0 before:-translate-x-full before:bg-linear-to-r before:from-transparent before:via-foreground/[0.07] before:to-transparent motion-safe:before:animate-[carregamento-esqueleto_1.6s_ease-in-out_infinite]',
        className,
      )}
      {...props}
    />
  );
}

export { Skeleton };
