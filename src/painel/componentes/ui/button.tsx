import type { ButtonHTMLAttributes } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { LoaderCircle } from 'lucide-react';
import { cn } from '../../lib/utils';

const botaoVariantes = cva(
  'inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius)] font-medium outline-none transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 aria-busy:cursor-progress motion-safe:active:scale-[0.98] [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variante: {
        primario:
          'bg-primary text-primary-foreground shadow-[0_12px_28px_-14px_var(--brilho)] motion-safe:hover:-translate-y-px',
        secundario: 'bg-secondary text-secondary-foreground ring-1 ring-inset ring-border hover:bg-accent',
        contorno: 'border border-border bg-transparent text-foreground hover:bg-accent',
        fantasma: 'text-muted-foreground hover:bg-accent hover:text-foreground',
        perigo: 'bg-destructive text-destructive-foreground motion-safe:hover:-translate-y-px',
        link: 'text-muted-foreground underline underline-offset-4 hover:text-foreground',
      },
      tamanho: {
        padrao: 'h-9 px-3.5 text-[13px]',
        pequeno: 'h-7 rounded-[10px] px-2.5 text-[12px]',
        icone: 'size-8 rounded-full',
        grande: 'h-10 px-4 text-[14px]',
      },
    },
    defaultVariants: {
      variante: 'secundario',
      tamanho: 'padrao',
    },
  },
);

export interface BotaoProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof botaoVariantes> {
  asChild?: boolean;
  /** Mostra o indicador de carregamento e bloqueia o botão enquanto a ação roda. */
  carregando?: boolean;
}

function Button({ className, variante, tamanho, asChild = false, carregando = false, disabled, children, type, ...props }: BotaoProps) {
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp
      data-slot="button"
      className={cn(botaoVariantes({ variante, tamanho }), className)}
      disabled={asChild ? undefined : disabled || carregando}
      aria-busy={carregando || undefined}
      type={asChild ? undefined : (type ?? 'button')}
      {...props}
    >
      {carregando ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : null}
      {children}
    </Comp>
  );
}

export { Button, botaoVariantes };
