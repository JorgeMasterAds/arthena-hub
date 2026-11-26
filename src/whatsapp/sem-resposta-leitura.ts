/**
 * Leitura das linhas da lista de conversas para "Sem resposta". Funções sobre NoPagina (a forma de nó da página, ver
 * injecao/arvore.ts). Ficam fora de sem-resposta.ts, que usa o Electron, para os testes lerem linhas falsas.
 *
 * Só entram: nome, telefone (dígitos), o texto da hora e o momento que ele indica. Texto de mensagem nunca é lido.
 * Na dúvida, a linha fica de fora.
 */
import { interpretarHoraDaLinha, LIMITES_SEM_RESPOSTA, type HoraDaLinha } from '../core/sem-resposta';
import type { ItemSemResposta } from '../core/tipos';
import type { NoPagina } from './injecao/arvore';
import { atributoDoNoOuDescendente } from './injecao/arvore';
import { telefoneDaLinha, tituloDaLinha, type SeletoresLinha } from './injecao/pedidos';
import { SELETORES } from './seletores';

const SELETORES_DA_LINHA: SeletoresLinha = {
  titulo: SELETORES.tituloDaLinha,
  identificador: SELETORES.identificadorDaLinha,
};

/** Conversa individual com telefone (@c.us) ou sem telefone visível (@lid). */
export type TipoDaConversa = 'individual' | 'sem-telefone';

/** Identificador de conversa individual: @c.us, com ou sem sufixo depois dele. */
const EXPRESSAO_INDIVIDUAL = /@c\.us(?:_|$)/;
/** Identificador de conversa sem telefone visível. */
const EXPRESSAO_SEM_TELEFONE = /@lid(?:_|$)/;

/**
 * Tipo da conversa pelo identificador do chat (atributo data-id). Grupo (@g.us), lista de transmissão (@broadcast) e
 * qualquer outro identificador, ou ausência dele, devolvem null: a linha fica de fora.
 */
export function tipoDaConversa(identificador: string | null): TipoDaConversa | null {
  if (identificador === null || identificador.includes('@g.us') || identificador.includes('@broadcast')) {
    return null;
  }
  if (EXPRESSAO_INDIVIDUAL.test(identificador)) {
    return 'individual';
  }
  if (EXPRESSAO_SEM_TELEFONE.test(identificador)) {
    return 'sem-telefone';
  }
  return null;
}

/**
 * A última mensagem é sua quando a linha mostra o ícone de envio (data-icon que começa com "msg-"). Sem esse ícone, a
 * última mensagem é do contato.
 */
export function ultimaMensagemEhMinha(linha: NoPagina): boolean {
  return linha.procurar('[data-icon]').some((no) => (no.atributo('data-icon') ?? '').startsWith('msg-'));
}

/**
 * Hora da linha: entre os textos da linha que são horas reconhecidas, a mais recente. Assim, uma última mensagem escrita
 * como "Ontem" ou "Sábado" não faz uma conversa de agora parecer antiga: a hora de verdade da conversa é a mais nova.
 * Nenhuma: null.
 */
export function horaDaLinha(linha: NoPagina, agora: number): HoraDaLinha | null {
  let mais: HoraDaLinha | null = null;
  for (const no of linha.procurar('*')) {
    const hora = interpretarHoraDaLinha(no.texto(), agora);
    if (hora !== null && (mais === null || hora.quandoMs > mais.quandoMs)) {
      mais = hora;
    }
  }
  return mais;
}

/** Conversa lida de uma linha. A chave é o identificador do chat, para a mesma conversa não contar duas vezes. */
export interface ConversaLida {
  chave: string;
  item: ItemSemResposta;
}

/**
 * Lê uma linha da lista. Devolve a conversa quando ela é individual (ou sem telefone), a última mensagem é do contato,
 * tem nome e hora reconhecida. Qualquer outro caso devolve null.
 */
export function lerLinhaSemResposta(linha: NoPagina, agora: number): ConversaLida | null {
  const identificador = atributoDoNoOuDescendente(linha, 'data-id', SELETORES.identificadorDaLinha);
  const tipo = tipoDaConversa(identificador);
  if (identificador === null || tipo === null || ultimaMensagemEhMinha(linha)) {
    return null;
  }
  const nome = tituloDaLinha(linha, SELETORES.tituloDaLinha);
  const hora = horaDaLinha(linha, agora);
  if (nome === null || hora === null) {
    return null;
  }
  return {
    chave: identificador,
    item: {
      nome,
      telefone: tipo === 'individual' ? telefoneDaLinha(linha, SELETORES_DA_LINHA) : null,
      rotuloHora: hora.rotuloHora,
      quandoMs: hora.quandoMs,
    },
  };
}

/**
 * Conversas sem resposta de uma leitura da lista, sem repetir a mesma conversa (linhas aninhadas) e até o limite de
 * conversas por leitura. A ordem é a da página; quem ordena é o processo principal.
 */
export function lerListaSemResposta(linhas: readonly NoPagina[], agora: number): ItemSemResposta[] {
  const chaves = new Set<string>();
  const itens: ItemSemResposta[] = [];
  for (const linha of linhas) {
    if (itens.length >= LIMITES_SEM_RESPOSTA.conversas) {
      break;
    }
    const lida = lerLinhaSemResposta(linha, agora);
    if (lida === null || chaves.has(lida.chave)) {
      continue;
    }
    chaves.add(lida.chave);
    itens.push(lida.item);
  }
  return itens;
}
