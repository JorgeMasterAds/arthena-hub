import { useState } from 'react';
import { Check, Trash2 } from 'lucide-react';
import { formatarDataHora } from '../../../core/formatacao';
import type { Lembrete, Resultado } from '../../../core/tipos';
import { avisar } from '../../lib/avisos';
import { cn } from '../../lib/utils';
import { ConfirmarAcao } from '../ConfirmarAcao';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

/** Motivo acima deste tamanho fica recolhido, com "Ver mais". */
const LIMITE_MOTIVO_CURTO = 90;

interface PropsListaLembretes {
  lembretes: Lembrete[];
  /** Ids com ação em andamento: os botões ficam com spinner e não aceitam novo clique. */
  ocupados: ReadonlySet<string>;
  onConcluir(id: string): void;
  onExcluir(id: string): Promise<Resultado<void>>;
}

interface SituacaoLembrete {
  rotulo: string;
  variante: 'neutro' | 'sucesso' | 'perigo';
}

function situacaoDo(lembrete: Lembrete, agora: number): SituacaoLembrete {
  if (lembrete.concluidoEm !== null) return { rotulo: 'Concluído', variante: 'sucesso' };
  if (Date.parse(lembrete.quando) <= agora) return { rotulo: 'Atrasado', variante: 'perigo' };
  return { rotulo: 'Agendado', variante: 'neutro' };
}

function MotivoRecolhivel({ texto }: { texto: string }) {
  const [aberto, setAberto] = useState(false);
  const longo = Array.from(texto).length > LIMITE_MOTIVO_CURTO;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p
        className={cn(
          'whitespace-pre-line break-words text-[12.5px] leading-snug text-muted-foreground',
          longo && !aberto && 'line-clamp-2',
        )}
      >
        {texto}
      </p>
      {longo ? (
        <button
          type="button"
          aria-expanded={aberto}
          onClick={() => setAberto((atual) => !atual)}
          className="cursor-pointer self-start rounded-[6px] text-[12px] font-medium text-primary-texto underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {aberto ? 'Ver menos' : 'Ver mais'}
        </button>
      ) : null}
    </div>
  );
}

/** Lista de lembretes com concluir e excluir. Excluir pede confirmação antes. */
export function ListaLembretes({ lembretes, ocupados, onConcluir, onExcluir }: PropsListaLembretes) {
  const [aExcluir, setAExcluir] = useState<Lembrete | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const agora = Date.now();

  async function confirmarExclusao(): Promise<void> {
    if (aExcluir === null || excluindo) return;
    setExcluindo(true);
    const resultado = await onExcluir(aExcluir.id);
    setExcluindo(false);
    if (resultado.ok) {
      setAExcluir(null);
      avisar('sucesso', 'Lembrete excluído.');
    } else {
      avisar('erro', resultado.erro);
    }
  }

  return (
    <>
      <ul className="flex min-w-0 flex-col gap-2" data-testid="lembrete-lista">
        {lembretes.map((lembrete) => {
          const situacao = situacaoDo(lembrete, agora);
          const ocupado = ocupados.has(lembrete.id);
          return (
            <li
              key={lembrete.id}
              data-testid="lembrete-item"
              className="flex min-w-0 flex-col gap-2 rounded-[var(--radius-xl)] border border-border bg-secondary/40 p-3"
            >
              <div className="flex min-w-0 items-center gap-2">
                <strong className="min-w-0 flex-1 truncate text-[13px] font-semibold" title={lembrete.contato}>
                  {lembrete.contato}
                </strong>
                <Badge variante={situacao.variante} data-testid={`lembrete-situacao-${lembrete.id}`}>
                  {situacao.rotulo}
                </Badge>
              </div>
              <span className="text-[11.5px] tabular-nums text-muted-foreground">
                Retorno em {formatarDataHora(lembrete.quando)}
              </span>
              <MotivoRecolhivel texto={lembrete.motivo} />
              <div className="flex items-center justify-end gap-2">
                {lembrete.concluidoEm === null ? (
                  <Button
                    variante="contorno"
                    tamanho="pequeno"
                    carregando={ocupado}
                    onClick={() => onConcluir(lembrete.id)}
                    data-testid={`lembrete-concluir-${lembrete.id}`}
                  >
                    <Check className="size-3.5" aria-hidden="true" />
                    Concluir
                  </Button>
                ) : null}
                <Button
                  variante="fantasma"
                  tamanho="pequeno"
                  disabled={ocupado}
                  onClick={() => setAExcluir(lembrete)}
                  data-testid={`lembrete-excluir-${lembrete.id}`}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  Excluir
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <ConfirmarAcao
        aberto={aExcluir !== null}
        titulo="Excluir este lembrete?"
        descricao={
          aExcluir !== null
            ? `O lembrete com ${aExcluir.contato} sai da lista e não avisa mais. Essa ação não pode ser desfeita.`
            : ''
        }
        textoConfirmar="Excluir"
        perigoso
        carregando={excluindo}
        onConfirmar={() => void confirmarExclusao()}
        onCancelar={() => {
          if (!excluindo) setAExcluir(null);
        }}
      />
    </>
  );
}
