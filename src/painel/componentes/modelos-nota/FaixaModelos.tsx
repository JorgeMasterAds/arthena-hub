import { useState } from 'react';
import { Plus, SlidersHorizontal } from 'lucide-react';
import type { ModeloNota, Resultado } from '../../../core/tipos';
import { EstadoErro } from '../Estados';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/skeleton';
import { DialogoModelos } from './DialogoModelos';
import type { DadosSalvarModelo, SituacaoModelos } from './useModelosNota';

interface PropsFaixaModelos {
  lista: ModeloNota[];
  situacao: SituacaoModelos;
  erro: string | null;
  /** Verdadeiro enquanto a nota carrega ou falhou: os modelos não podem ser inseridos agora. */
  desabilitado: boolean;
  onInserir(modelo: ModeloNota): void;
  onTentar(): void;
  onSalvar(dados: DadosSalvarModelo): Promise<Resultado<ModeloNota>>;
  onExcluir(id: string): Promise<Resultado<void>>;
}

interface EstadoDialogo {
  aberto: boolean;
  visaoInicial: 'lista' | 'novo';
}

/** Faixa acima da nota: um chip por modelo. Clicar acrescenta o texto do modelo ao fim da nota. */
export function FaixaModelos({
  lista,
  situacao,
  erro,
  desabilitado,
  onInserir,
  onTentar,
  onSalvar,
  onExcluir,
}: PropsFaixaModelos) {
  const [dialogo, setDialogo] = useState<EstadoDialogo>({ aberto: false, visaoInicial: 'lista' });

  function abrirGerenciar(): void {
    setDialogo({ aberto: true, visaoInicial: 'lista' });
  }

  function abrirNovo(): void {
    setDialogo({ aberto: true, visaoInicial: 'novo' });
  }

  function fecharDialogo(): void {
    setDialogo((atual) => ({ ...atual, aberto: false }));
  }

  return (
    <section aria-label="Modelos de nota" className="flex flex-col gap-2" data-testid="notas-modelos">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-medium text-muted-foreground">Modelos</span>
        <Button variante="fantasma" tamanho="pequeno" onClick={abrirGerenciar} data-testid="notas-modelos-gerenciar">
          <SlidersHorizontal className="size-3.5" aria-hidden="true" />
          Gerenciar modelos
        </Button>
      </div>

      {situacao === 'carregando' ? (
        <div className="flex flex-wrap gap-1.5" aria-busy="true">
          <span className="sr-only">Carregando modelos</span>
          <Skeleton className="h-7 w-24 rounded-[10px]" />
          <Skeleton className="h-7 w-32 rounded-[10px]" />
          <Skeleton className="h-7 w-20 rounded-[10px]" />
        </div>
      ) : null}

      {situacao === 'erro' ? (
        <EstadoErro
          mensagem={erro ?? 'Não consegui carregar os modelos.'}
          onTentar={onTentar}
          testidTentar="notas-modelos-tentar"
        />
      ) : null}

      {situacao === 'pronto' && lista.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius)] border border-dashed border-border px-3 py-2.5">
          <p className="text-[12.5px] text-muted-foreground">Nenhum modelo ainda. Crie o primeiro.</p>
          <Button variante="secundario" tamanho="pequeno" onClick={abrirNovo} data-testid="notas-modelo-criar-primeiro">
            <Plus className="size-3.5" aria-hidden="true" />
            Novo modelo
          </Button>
        </div>
      ) : null}

      {situacao === 'pronto' && lista.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {lista.map((modelo) => (
            <button
              key={modelo.id}
              type="button"
              disabled={desabilitado}
              title={`Inserir "${modelo.titulo}" na nota`}
              onClick={() => onInserir(modelo)}
              data-testid={`notas-modelo-${modelo.id}`}
              className="inline-flex max-w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-[10px] border border-border bg-secondary px-2.5 py-1.5 text-[12.5px] font-medium text-secondary-foreground outline-none transition-[transform,background-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-safe:hover:-translate-y-px hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
            >
              <Plus className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 truncate">{modelo.titulo}</span>
            </button>
          ))}
        </div>
      ) : null}

      <DialogoModelos
        aberto={dialogo.aberto}
        visaoInicial={dialogo.visaoInicial}
        onFechar={fecharDialogo}
        lista={lista}
        situacao={situacao}
        erro={erro}
        onTentar={onTentar}
        onSalvar={onSalvar}
        onExcluir={onExcluir}
      />
    </section>
  );
}
