import type { LeadCrm } from '../../../core/tipos';

/** Ações de escrita no CRM. Cada uma passa por um diálogo de escolha e depois pela ConfirmarAcao. */
export type TipoAcaoCrm = 'mover' | 'etiqueta' | 'nota';

/**
 * Lead sobre o qual uma ação atua. Vem do cartão do lead ou do pedido do menu de botão direito,
 * que traz só id, nome e coluna. As etiquetas só são conhecidas quando o lead está no cartão.
 */
export interface AlvoLead {
  leadId: string;
  leadNome: string;
  colunaId: string | null;
  colunaNome: string | null;
  etiquetas: string[] | null;
}

/** Diálogo de escolha aberto para uma ação. */
export interface DialogoCrm {
  tipo: TipoAcaoCrm;
  alvo: AlvoLead;
  /** Orientação mostrada ao abrir o diálogo, como a de escolher a etapa depois de salvar o projeto. */
  aviso?: string;
}

/** Escolha já feita no diálogo, à espera da confirmação do usuário. */
export type ConfirmacaoCrm =
  | { tipo: 'mover'; alvo: AlvoLead; colunaId: string; colunaNome: string }
  | { tipo: 'etiqueta'; alvo: AlvoLead; etiqueta: string; remover: boolean; nova?: boolean }
  | { tipo: 'nota'; alvo: AlvoLead; texto: string; titulo: string | null };

export function alvoDeLead(lead: LeadCrm): AlvoLead {
  return {
    leadId: lead.id,
    leadNome: lead.nome,
    colunaId: lead.colunaId,
    colunaNome: lead.colunaNome,
    etiquetas: lead.etiquetas,
  };
}
