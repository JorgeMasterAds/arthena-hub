import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../lib/utils';
import { CampoTexto } from '../CampoTexto';
import { Skeleton } from '../ui/skeleton';

/** Título de seção. Sem rótulo acima: o próprio título diz o que a seção guarda. */
export function TituloSecao({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h3 id={id} className="text-[14px] font-semibold tracking-[-0.01em]">
      {children}
    </h3>
  );
}

export interface CampoSegredoProps {
  id: string;
  testid: string;
  rotulo: string;
  valor: string;
  /** true quando já existe um valor no cofre. O valor salvo nunca volta para a tela. */
  salvo: boolean;
  erro?: string | null;
  onChange(valor: string): void;
  onEnter?(): void;
}

/** Campo de senha com o estado do cofre embaixo. Campo vazio mantém o valor salvo. */
export function CampoSegredo({ id, testid, rotulo, valor, salvo, erro = null, onChange, onEnter }: CampoSegredoProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <CampoTexto
        id={id}
        data-testid={testid}
        tipo="password"
        rotulo={rotulo}
        valor={valor}
        onChange={onChange}
        erro={erro}
        onEnter={onEnter}
        ajuda="Fica guardado no cofre do sistema. Deixe em branco para manter o valor atual."
      />
      <p
        data-testid={`${testid}-estado`}
        className={cn('flex items-center gap-1.5 text-[12px]', salvo ? 'text-success' : 'text-muted-foreground')}
      >
        {salvo ? <Check className="size-3.5" aria-hidden="true" /> : null}
        {salvo ? 'Salvo no cofre' : 'Nada salvo ainda'}
      </p>
    </div>
  );
}

export interface InterruptorProps {
  id: string;
  testid: string;
  rotulo: string;
  ligado: boolean;
  onMudar(ligado: boolean): void;
  desabilitado?: boolean;
}

/** Chave liga e desliga (role switch). O projeto não tem componente de chave, então ela é desenhada aqui. */
export function Interruptor({ id, testid, rotulo, ligado, onMudar, desabilitado = false }: InterruptorProps) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span id={`${id}-rotulo`} className="min-w-0 text-[13px] leading-snug">
        {rotulo}
      </span>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={ligado}
        aria-labelledby={`${id}-rotulo`}
        data-testid={testid}
        disabled={desabilitado}
        onClick={() => onMudar(!ligado)}
        className={cn(
          'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full ring-1 ring-inset transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
          ligado ? 'bg-primary ring-primary' : 'bg-input ring-border',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'block size-4 rounded-full bg-background shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
            ligado ? 'translate-x-[18px]' : 'translate-x-0.5',
          )}
        />
      </button>
    </div>
  );
}

/** Esqueleto do formulário enquanto a configuração carrega. Sem spinner solto no meio da caixa. */
export function EsqueletoFormulario({ linhas = 4 }: { linhas?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      <span className="sr-only">Carregando a configuração</span>
      {Array.from({ length: linhas }, (_, indice) => (
        <div key={indice} className="flex flex-col gap-1.5">
          <Skeleton className="h-3 w-1/3" />
          <Skeleton className="h-9 w-full" />
        </div>
      ))}
    </div>
  );
}
