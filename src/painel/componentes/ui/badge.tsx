import type { ComponentProps } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const badgeVariantes = cva(
  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] leading-none font-medium whitespace-nowrap [&_svg]:size-3 [&_svg]:shrink-0',
  {
    variants: {
      variante: {
        neutro: 'bg-secondary text-muted-foreground',
        sucesso: 'bg-success/12 text-success',
        perigo: 'bg-destructive/12 text-destructive',
        acento: 'bg-primary/14 text-primary-texto',
      },
    },
    defaultVariants: {
      variante: 'neutro',
    },
  },
);

export interface BadgeProps extends ComponentProps<'span'>, VariantProps<typeof badgeVariantes> {}

function Badge({ className, variante, ...props }: BadgeProps) {
  return <span data-slot="badge" className={cn(badgeVariantes({ variante }), className)} {...props} />;
}

export { Badge };
