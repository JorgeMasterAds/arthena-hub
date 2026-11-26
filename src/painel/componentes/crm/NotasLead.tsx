import { useEffect, useState } from 'react';
import type { NotaCrm } from '../../../core/tipos';
import { cn } from '../../lib/utils';
import { resultadoSeguro } from '../../ponte';
import { EstadoErro } from '../Estados';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { SkeletonLinhas } from './EstadosCrm';
import { LIMITE_PREVIA_NOTA_CRM, NOTAS_VISIVEIS_CRM, formatarDataCrm, ordenarNotasCrm } from './formatar-crm';

interface PropsNotasLead {
  contaId: string;
  leadId: string;
  /** Muda quando uma nota nova é salva, para a lista ser buscada de novo. */
  versao: number;
}

/** Notas do lead no CRM: as três mais recentes, com "Ver mais" para o restante. */
export function NotasLead({ contaId, leadId, versao }: PropsNotasLead) {
  const [notas, setNotas] = useState<NotaCrm[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [todasAbertas, setTodasAbertas] = useState(false);

  useEffect(() => {
    let cancelado = false;
    setCarregando(true);
    setErro(null);
    setNotas([]);
    void resultadoSeguro(window.arthenaZap.crm.notas(contaId, leadId)).then((resultado) => {
      if (cancelado) return;
      setCarregando(false);
      if (resultado.ok) setNotas(ordenarNotasCrm(resultado.dados));
      else setErro(resultado.erro);
    });
    return () => {
      cancelado = true;
    };
  }, [contaId, leadId, versao, tentativa]);

  const visiveis = todasAbertas ? notas : notas.slice(0, NOTAS_VISIVEIS_CRM);
  const ocultas = notas.length - NOTAS_VISIVEIS_CRM;

  return (
    <section data-testid="crm-lead-notas" aria-busy={carregando || undefined} className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold tracking-[-0.01em]">Notas recentes</h3>
        {notas.length > 0 ? (
          <Badge variante="neutro" className="tabular-nums">
            {notas.length}
          </Badge>
        ) : null}
      </div>
      {carregando ? <SkeletonLinhas linhas={2} /> : null}
      {erro !== null ? (
        <EstadoErro mensagem={erro} onTentar={() => setTentativa((numero) => numero + 1)} testidTentar="crm-tentar-notas" />
      ) : null}
      {!carregando && erro === null && notas.length === 0 ? (
        <p className="text-[12.5px] text-muted-foreground">Nenhuma nota neste lead ainda.</p>
      ) : null}
      {visiveis.length > 0 ? (
        <ul className="flex flex-col divide-y divide-border">
          {visiveis.map((nota) => (
            <NotaItem key={nota.id} nota={nota} />
          ))}
        </ul>
      ) : null}
      {ocultas > 0 ? (
        <Button variante="fantasma" tamanho="pequeno" className="self-start" onClick={() => setTodasAbertas((aberto) => !aberto)}>
          {todasAbertas ? 'Ver menos' : `Ver mais (${ocultas})`}
        </Button>
      ) : null}
    </section>
  );
}

function NotaItem({ nota }: { nota: NotaCrm }) {
  const [aberta, setAberta] = useState(false);
  const longa = nota.texto.length > LIMITE_PREVIA_NOTA_CRM;
  return (
    <li data-testid="crm-lead-nota" className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0">
      <div className="flex min-w-0 items-baseline justify-between gap-2">
        {nota.titulo ? (
          <strong className="min-w-0 truncate text-[12.5px] font-semibold">{nota.titulo}</strong>
        ) : (
          <span />
        )}
        <time className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{formatarDataCrm(nota.criadaEm)}</time>
      </div>
      <p
        className={cn(
          'break-words whitespace-pre-line text-[12.5px] leading-relaxed text-muted-foreground',
          longa && !aberta && 'line-clamp-3',
        )}
      >
        {nota.texto}
      </p>
      {longa ? (
        <button
          type="button"
          aria-expanded={aberta}
          onClick={() => setAberta((atual) => !atual)}
          className="cursor-pointer self-start rounded-[6px] text-[12px] font-medium text-primary-texto underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {aberta ? 'Ver menos' : 'Ver texto completo'}
        </button>
      ) : null}
    </li>
  );
}
