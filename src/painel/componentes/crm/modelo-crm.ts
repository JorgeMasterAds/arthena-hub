import { textosDeBuscaDoTelefone } from '../../../core/crm';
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

/** Texto para comparar: minúsculas e sem acento ("José Âncora" vira "jose ancora"). */
function normalizarBusca(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Dígitos mínimos para a busca casar com telefone: "1" sozinho não pode achar todo mundo. */
const DIGITOS_MINIMOS_TELEFONE = 4;

/**
 * Filtro do Kanban: nome e etiquetas sem acento e sem diferença de maiúsculas; telefone pelos dígitos, então
 * "(11) 98765" acha "5511987650001". Número completo acha também a outra forma do celular, com ou sem o 9 depois
 * do DDD ("11 98765-0001" acha "551187650001"), como no resto do app. Busca vazia devolve todos.
 */
export function filtrarLeadsDoKanban(leads: LeadCrm[], busca: string): LeadCrm[] {
  const termo = normalizarBusca(busca.trim());
  if (termo === '') return leads;
  const digitos = busca.replace(/\D/g, '');
  const formas = digitos.length >= DIGITOS_MINIMOS_TELEFONE ? [digitos, ...textosDeBuscaDoTelefone(digitos)] : [];
  return leads.filter((lead) => {
    if (normalizarBusca(lead.nome).includes(termo)) return true;
    if (lead.etiquetas.some((etiqueta) => normalizarBusca(etiqueta).includes(termo))) return true;
    const telefone = (lead.telefone ?? '').replace(/\D/g, '');
    return telefone !== '' && formas.some((forma) => telefone.includes(forma));
  });
}
