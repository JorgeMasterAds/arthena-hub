import { LoaderCircle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { EstadoVazio } from '../Estados';
import { Skeleton } from '../ui/skeleton';

/** Estado sem lead, com o motivo e, quando couber, o que fazer. Marcado com crm-status para a tela e os testes. */
export function EstadoCrm({ icone, titulo, texto }: { icone: LucideIcon; titulo: string; texto?: string }) {
  return (
    <div data-testid="crm-status">
      <EstadoVazio className="px-2 py-4" icone={icone} titulo={titulo} texto={texto} />
    </div>
  );
}

/** Espera pela consulta: texto de andamento e linhas de esqueleto, sem cartão dentro do cartão. */
export function CarregandoCrm({ texto }: { texto: string }) {
  return (
    <div data-testid="crm-status" aria-busy="true" className="flex flex-col gap-3">
      <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
        <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
        {texto}
      </p>
      <SkeletonLinhas linhas={3} />
    </div>
  );
}

/** Linhas de esqueleto para o conteúdo que ainda está chegando. */
export function SkeletonLinhas({ linhas }: { linhas: number }) {
  return (
    <div className="flex flex-col gap-2">
      {Array.from({ length: linhas }, (_, indice) => (
        <Skeleton key={indice} className={indice % 2 === 0 ? 'h-3.5 w-3/5' : 'h-3 w-4/5'} />
      ))}
    </div>
  );
}
