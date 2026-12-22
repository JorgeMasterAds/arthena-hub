import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { CircleAlert } from 'lucide-react';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import { Skeleton } from './ui/skeleton';

/** Estado vazio que explica o que aparece ali e, quando faz sentido, oferece o próximo passo. */
export function EstadoVazio({
  icone: Icone,
  titulo,
  texto,
  acao,
  className,
}: {
  icone: LucideIcon;
  titulo: string;
  texto?: string;
  acao?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center gap-3 px-4 py-7 text-center', className)}>
      <span className="flex size-11 items-center justify-center rounded-full bg-secondary text-muted-foreground ring-1 ring-inset ring-border">
        <Icone className="size-5" aria-hidden="true" />
      </span>
      <div className="flex max-w-[260px] flex-col gap-1">
        <p className="text-[13.5px] font-medium text-foreground">{titulo}</p>
        {texto ? <p className="text-[12.5px] leading-relaxed text-muted-foreground">{texto}</p> : null}
      </div>
      {acao}
    </div>
  );
}

/** Erro com a mensagem e o botão de tentar de novo. A borda fica neutra: só o texto e o fundo levam a cor de erro. */
export function EstadoErro({
  mensagem,
  onTentar,
  testid,
  testidTentar,
}: {
  mensagem: string;
  onTentar?: () => void;
  testid?: string;
  testidTentar?: string;
}) {
  return (
    <div
      role="alert"
      data-testid={testid}
      className="flex items-center gap-2.5 rounded-[var(--radius)] border border-border bg-destructive/8 px-3 py-2.5 text-[12.5px] leading-snug text-destructive"
    >
      <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 break-words">{mensagem}</span>
      {onTentar ? (
        <Button variante="contorno" tamanho="pequeno" onClick={onTentar} data-testid={testidTentar}>
          Tentar de novo
        </Button>
      ) : null}
    </div>
  );
}

/** Carregamento com blocos de esqueleto no lugar de um spinner solto no meio da tela. */
export function CarregandoLista({ linhas = 3, className }: { linhas?: number; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-2', className)} aria-busy="true">
      {Array.from({ length: linhas }, (_, indice) => (
        <div key={indice} className="flex flex-col gap-2 rounded-[var(--radius-xl)] border border-border bg-card p-3">
          <Skeleton className="h-3 w-2/5" />
          <Skeleton className="h-3 w-4/5" />
          <Skeleton className="h-3 w-3/5" />
        </div>
      ))}
    </div>
  );
}
