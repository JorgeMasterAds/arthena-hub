/**
 * Sem resposta: conversas individuais em que a última mensagem é do contato e que já passaram de 2 horas.
 * Funções puras, sem Electron e sem acesso à página. A leitura da lista (src/whatsapp/sem-resposta-leitura.ts) entrega,
 * para cada linha, o texto da hora como aparece no WhatsApp e o momento que esse texto indica. Aqui se decide quem
 * entra e em que ordem. O momento é sempre o mais conservador: a conversa só entra quando é certo que passou de 2 horas.
 */
import { LIMITE_FALTA_RESPOSTA_MS } from './falta-responder';
import type { ItemSemResposta } from './tipos';

/** Limites do que a página envia e do que o processo principal aceita numa leitura. */
export const LIMITES_SEM_RESPOSTA = {
  /** Conversas por leitura de uma conta. Acima disso a leitura inteira é recusada. */
  conversas: 500,
  /** Tamanho máximo do nome do contato, em caracteres. */
  nome: 200,
  /** Tamanho máximo do texto da hora, em caracteres. */
  rotuloHora: 20,
} as const;

/** Momento que o texto de uma hora indica, e o próprio texto como apareceu na lista. */
export interface HoraDaLinha {
  /** Momento, em milissegundos, a partir do qual a conversa conta como sem resposta. */
  quandoMs: number;
  rotuloHora: string;
}

/** Hora de hoje: "10:32" ou "9:05". */
const EXPRESSAO_HORA = /^(\d{1,2}):(\d{2})$/;
/** Data de dias anteriores: "11/11/2026" ou "11/11/26". */
const EXPRESSAO_DATA = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/;
/** Dias da semana sem acento e sem "-feira". A comparação tira o acento e o sufixo antes de olhar a lista. */
const DIAS_DA_SEMANA = new Set(['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado']);
/** Marcas invisíveis de direção de texto (esquerda para direita e direita para esquerda). */
const EXPRESSAO_MARCAS_DIRECAO = /[‎‏]/g;
/** Marcas de acento que sobram depois da decomposição (NFD). */
const EXPRESSAO_ACENTOS = /[̀-ͯ]/g;
const EXPRESSAO_SUFIXO_FEIRA = /[\s-]*feira$/;

function semAcentoEmMinusculas(texto: string): string {
  return texto.normalize('NFD').replace(EXPRESSAO_ACENTOS, '').toLowerCase();
}

/**
 * Lê o texto de uma hora da lista do WhatsApp. Devolve null quando o texto não é uma hora reconhecida: a linha fica de fora.
 * - "HH:mm": hoje, naquele horário. Se ainda não chegou (relógio fora de sincronia), conta a partir de agora.
 * - "Ontem": começo de hoje, o fim possível de ontem. Só entra às 02:00 de hoje.
 * - Dia da semana ("Segunda", "Terça-feira"): começo de ontem. A conversa é de 2 dias atrás ou mais.
 * - Data ("11/11/2026", "11/11/26"): começo do dia seguinte. Data que não existe (ex.: 31/02) fica de fora.
 */
export function interpretarHoraDaLinha(texto: string, agora: number): HoraDaLinha | null {
  const limpo = texto.replace(EXPRESSAO_MARCAS_DIRECAO, '').trim();
  if (limpo === '' || !Number.isFinite(agora)) {
    return null;
  }
  const hoje = new Date(agora);
  const ano = hoje.getFullYear();
  const mes = hoje.getMonth();
  const dia = hoje.getDate();

  const horaCasada = EXPRESSAO_HORA.exec(limpo);
  if (horaCasada !== null) {
    const horas = Number(horaCasada[1]);
    const minutos = Number(horaCasada[2]);
    if (horas > 23 || minutos > 59) {
      return null;
    }
    const momento = new Date(ano, mes, dia, horas, minutos).getTime();
    return { quandoMs: Math.min(momento, agora), rotuloHora: limpo };
  }

  const minusculo = semAcentoEmMinusculas(limpo);
  if (minusculo === 'ontem') {
    return { quandoMs: new Date(ano, mes, dia).getTime(), rotuloHora: limpo };
  }
  if (DIAS_DA_SEMANA.has(minusculo.replace(EXPRESSAO_SUFIXO_FEIRA, ''))) {
    return { quandoMs: new Date(ano, mes, dia - 1).getTime(), rotuloHora: limpo };
  }

  const dataCasada = EXPRESSAO_DATA.exec(limpo);
  if (dataCasada !== null) {
    const diaDaData = Number(dataCasada[1]);
    const mesDaData = Number(dataCasada[2]);
    const anoDaData = dataCasada[3].length === 2 ? 2000 + Number(dataCasada[3]) : Number(dataCasada[3]);
    const data = new Date(anoDaData, mesDaData - 1, diaDaData);
    const existe = data.getFullYear() === anoDaData && data.getMonth() === mesDaData - 1 && data.getDate() === diaDaData;
    if (!existe) {
      return null;
    }
    return { quandoMs: new Date(anoDaData, mesDaData - 1, diaDaData + 1).getTime(), rotuloHora: limpo };
  }

  return null;
}

/**
 * Conversas que já passaram do limite de 2 horas (agora menos o momento >= limite), da mais antiga para a mais nova.
 * Não altera a lista recebida.
 */
export function filtrarSemResposta<T extends Pick<ItemSemResposta, 'quandoMs'>>(itens: readonly T[], agora: number): T[] {
  return itens
    .filter((item) => Number.isFinite(item.quandoMs) && agora - item.quandoMs >= LIMITE_FALTA_RESPOSTA_MS)
    .sort((a, b) => a.quandoMs - b.quandoMs);
}
