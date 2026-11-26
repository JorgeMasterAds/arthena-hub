import type { LeadCrm } from '../../../core/tipos';
import { Button } from '../ui/button';
import { BlocoAcoesLead } from './BlocoAcoesLead';
import { CabecalhoLead } from './CabecalhoLead';
import { LinkLead } from './LinkLead';
import { NegocioLead } from './NegocioLead';
import { TarefasLead } from './TarefasLead';
import { NotasLead } from './NotasLead';
import { alvoDeLead } from './modelo-crm';
import type { AlvoLead, TipoAcaoCrm } from './modelo-crm';

interface PropsCartaoLead {
  contaId: string;
  lead: LeadCrm;
  versaoNotas: number;
  /** true quando o lead veio da busca manual, e não da conversa aberta. */
  escolhidoNaBusca: boolean;
  onAcao(tipo: TipoAcaoCrm, alvo: AlvoLead): void;
  onVoltarParaConversa(): void;
  /** true quando o lead foi ligado ao contato por vínculo, e não pelo telefone. */
  vinculado?: boolean;
}

/** Conteúdo do cartão do lead: cabeçalho, link, ações e notas, separados por linhas (sem cartões dentro do cartão). */
export function CartaoLead({
  contaId,
  lead,
  versaoNotas,
  escolhidoNaBusca,
  onAcao,
  onVoltarParaConversa,
  vinculado = false,
}: PropsCartaoLead) {
  return (
    <>
      {escolhidoNaBusca ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius)] border border-border bg-secondary/50 px-3 py-2">
          <p className="text-[12px] leading-snug text-muted-foreground">Lead escolhido na busca. As ações valem para ele.</p>
          <Button variante="fantasma" tamanho="pequeno" onClick={onVoltarParaConversa} data-testid="crm-voltar-conversa">
            Voltar para a conversa aberta
          </Button>
        </div>
      ) : null}
      {vinculado ? (
        <p className="text-[11.5px] text-muted-foreground" data-testid="crm-vinculado">
          Vinculado a este contato por você (não pelo telefone).
        </p>
      ) : null}
      <CabecalhoLead lead={lead} />
      <LinkLead url={lead.url} />
      <div className="border-t border-border pt-4">
        <NegocioLead contaId={contaId} lead={lead} />
      </div>
      <div className="border-t border-border pt-4">
        <BlocoAcoesLead onAcao={(tipo) => onAcao(tipo, alvoDeLead(lead))} />
      </div>
      <div className="border-t border-border pt-4">
        <TarefasLead contaId={contaId} leadId={lead.id} />
      </div>
      <div className="border-t border-border pt-4">
        <NotasLead contaId={contaId} leadId={lead.id} versao={versaoNotas} />
      </div>
    </>
  );
}
