import { useState } from 'react';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Activity, Unplug } from 'lucide-react';
import { formatarDataHora } from '../../../core/formatacao';
import { DETALHE_FALTA_TESTAR, NOMES_INTEGRACAO } from '../../../core/integracoes';
import type { EstadoIntegracao, IdIntegracao, StatusIntegracao } from '../../../core/tipos';
import { cn } from '../../lib/utils';
import { CartaoLuz } from '../efeitos/cartao-luz';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

/** Ação em andamento num card. Enquanto uma roda, os botões do painel ficam travados. */
export type AcaoCartao = 'conectar' | 'testar' | 'desconectar';

const ROTULO_STATUS: Record<StatusIntegracao, string> = {
  conectado: 'Conectado',
  'nao-configurado': 'Não configurado',
  erro: 'Erro',
};

const VARIANTE_STATUS = {
  conectado: 'sucesso',
  'nao-configurado': 'neutro',
  erro: 'perigo',
} as const;

/** Detalhe mais longo que isto é recolhido com "Ver mais". */
const LIMITE_DETALHE = 110;

export interface CartaoIntegracaoProps {
  id: IdIntegracao;
  icone: LucideIcon;
  descricao: string;
  estado: EstadoIntegracao;
  bloqueado: boolean;
  ocupado: AcaoCartao | null;
  /** Sem esta função o card não mostra o botão Conectar (caso do servidor MCP, que liga e desliga no próprio bloco). */
  onConectar?(): void;
  /** Sem esta função o card não mostra o botão Testar (caso do Google Agenda, que tem o link de exemplo). */
  onTestar?(): void;
  /** Sem esta função o card não mostra o botão Desconectar (caso do servidor MCP, que tem o próprio bloco). */
  onDesconectar?(): void;
  children?: ReactNode;
}

/**
 * Card de uma integração: ícone, nome, status, detalhe e, quando a integração pede, os botões Conectar, Testar e
 * Desconectar. Sem nenhuma das três funções, o card mostra só o conteúdo que receber em children.
 */
export function CartaoIntegracao({
  id,
  icone: Icone,
  descricao,
  estado,
  bloqueado,
  ocupado,
  onConectar,
  onTestar,
  onDesconectar,
  children,
}: CartaoIntegracaoProps) {
  const idNome = `integracao-${id}-nome`;
  const testada = estado.testadaEm ? formatarDataHora(estado.testadaEm) : '';
  return (
    <CartaoLuz className="flex flex-col gap-3 p-4" data-testid={`integracoes-card-${id}`} aria-labelledby={idNome}>
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-secondary text-muted-foreground ring-1 ring-inset ring-border">
          <Icone className="size-4" aria-hidden="true" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h4 id={idNome} className="text-[13.5px] font-semibold tracking-[-0.01em]">
            {NOMES_INTEGRACAO[id]}
          </h4>
          <p className="text-[12px] leading-snug text-muted-foreground">{descricao}</p>
        </div>
        <Badge variante={VARIANTE_STATUS[estado.status]} data-testid={`integracoes-status-${id}`}>
          {estado.status === 'nao-configurado' && estado.detalhe === DETALHE_FALTA_TESTAR ? 'Falta testar' : ROTULO_STATUS[estado.status]}
        </Badge>
      </div>

      <div className="flex flex-col gap-1">
        <DetalheCartao texto={estado.detalhe} erro={estado.status === 'erro'} testid={`integracoes-detalhe-${id}`} />
        {testada ? <p className="text-[11.5px] text-muted-foreground">Último teste em {testada}</p> : null}
      </div>

      {children}

      {onConectar || onTestar || onDesconectar ? (
        <div className="flex flex-wrap items-center gap-2">
          {onConectar ? (
            <Button
              variante="primario"
              tamanho="pequeno"
              data-testid={`integracoes-conectar-${id}`}
              carregando={ocupado === 'conectar'}
              disabled={bloqueado}
              onClick={onConectar}
            >
              Conectar
            </Button>
          ) : null}
          {onTestar ? (
            <Button
              variante="secundario"
              tamanho="pequeno"
              data-testid={`integracoes-testar-${id}`}
              carregando={ocupado === 'testar'}
              disabled={bloqueado}
              onClick={onTestar}
            >
              {ocupado === 'testar' ? null : <Activity className="size-3.5" aria-hidden="true" />}
              Testar
            </Button>
          ) : null}
          {onDesconectar ? (
            <Button
              variante="fantasma"
              tamanho="pequeno"
              data-testid={`integracoes-desconectar-${id}`}
              carregando={ocupado === 'desconectar'}
              disabled={bloqueado}
              onClick={onDesconectar}
            >
              {ocupado === 'desconectar' ? null : <Unplug className="size-3.5" aria-hidden="true" />}
              Desconectar
            </Button>
          ) : null}
        </div>
      ) : null}
    </CartaoLuz>
  );
}

/** Detalhe do status com "Ver mais" quando o texto é longo. Erro aparece na cor de erro. */
function DetalheCartao({ texto, erro, testid }: { texto: string; erro: boolean; testid: string }) {
  const [aberto, setAberto] = useState(false);
  const longo = texto.length > LIMITE_DETALHE;
  return (
    <div className="flex flex-col items-start gap-1">
      <p
        data-testid={testid}
        className={cn(
          'break-words text-[12px] leading-relaxed',
          erro ? 'text-destructive' : 'text-muted-foreground',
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
          className="cursor-pointer rounded-[6px] text-[12px] font-medium text-primary-texto underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {aberto ? 'Ver menos' : 'Ver mais'}
        </button>
      ) : null}
    </div>
  );
}
