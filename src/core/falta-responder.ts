/**
 * Falta responder: o chip da conversa aberta que aparece quando a última mensagem é do contato e já passou de
 * 2 horas sem resposta. Funções puras, sem acesso à página: a leitura da página (leitura.ts) entrega quem enviou
 * a última mensagem e o cabeçalho de data dela.
 */

/** Tempo sem resposta até o chip aparecer. Antes disso, a conversa ainda está dentro do prazo normal. */
export const LIMITE_FALTA_RESPOSTA_MS = 2 * 60 * 60 * 1000;

const MS_POR_HORA = 60 * 60 * 1000;
const MS_POR_DIA = 24 * MS_POR_HORA;

/** Última mensagem da conversa aberta: quem enviou e quando. `quando` é null quando a data não pôde ser lida. */
export interface UltimaMensagemDaConversa {
  deQuem: 'contato' | 'eu';
  quando: Date | null;
}

/**
 * Cabeçalho de data que a página grava em cada mensagem: "[HH:mm, dd/mm/aaaa]" (pt-BR) ou "[h:mm AM, mm/dd/aaaa]"
 * (inglês). Grupos: hora, minuto, AM/PM (opcional), primeiro número, segundo número e ano.
 */
const EXPRESSAO_CABECALHO_DATA =
  /^\[\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*(?:([AaPp])\.?\s*[Mm]\.?)?\s*,\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*\]/;

/** Marcas invisíveis de direção de texto (esquerda para direita e direita para esquerda). */
const EXPRESSAO_MARCAS_DIRECAO = /[‎‏]/g;

/**
 * Data da mensagem, lida do atributo data-pre-plain-text. Devolve a data no fuso do computador, o mesmo em que a
 * página mostra a hora. Null quando não há data ou a data não existe (ex.: 31/02).
 * Ordem do dia e do mês: um número acima de 12 diz qual é o dia. Sem nenhum acima de 12 (ex.: 05/11/2026), lê como
 * dia/mês, o padrão do produto.
 */
export function dataDaMensagem(cabecalho: string): Date | null {
  const casamento = EXPRESSAO_CABECALHO_DATA.exec(cabecalho.replace(EXPRESSAO_MARCAS_DIRECAO, '').trim());
  if (casamento === null) {
    return null;
  }
  const [, horaTexto, minutoTexto, periodo, primeiroTexto, segundoTexto, anoTexto] = casamento;
  let hora = Number(horaTexto);
  const minuto = Number(minutoTexto);
  if (periodo !== undefined) {
    // Forma de 12 horas: 12 AM é meia-noite e 12 PM é meio-dia.
    if (hora < 1 || hora > 12) {
      return null;
    }
    const tarde = periodo.toLowerCase() === 'p';
    hora = hora === 12 ? (tarde ? 12 : 0) : hora + (tarde ? 12 : 0);
  }
  if (hora > 23 || minuto > 59) {
    return null;
  }
  const primeiro = Number(primeiroTexto);
  const segundo = Number(segundoTexto);
  const ano = Number(anoTexto);
  // Com o segundo número acima de 12, o primeiro é o mês (forma em inglês).
  const mesPrimeiro = primeiro <= 12 && segundo > 12;
  const dia = mesPrimeiro ? segundo : primeiro;
  const mes = mesPrimeiro ? primeiro : segundo;
  const data = new Date(ano, mes - 1, dia, hora, minuto);
  const existe = data.getFullYear() === ano && data.getMonth() === mes - 1 && data.getDate() === dia;
  return existe ? data : null;
}

/**
 * Rótulo do chip "Sem resposta há ...". Devolve null quando o chip não deve aparecer: não há última mensagem, ela é
 * sua, não tem data ou foi há menos de 2 horas. De 2 horas até 1 dia, mostra horas inteiras; a partir de 1 dia, dias.
 */
export function rotuloFaltaResposta(ultima: UltimaMensagemDaConversa | null, agora: Date): string | null {
  if (ultima === null || ultima.deQuem !== 'contato' || ultima.quando === null) {
    return null;
  }
  const decorrido = agora.getTime() - ultima.quando.getTime();
  if (!Number.isFinite(decorrido) || decorrido < LIMITE_FALTA_RESPOSTA_MS) {
    return null;
  }
  if (decorrido < MS_POR_DIA) {
    return `Sem resposta há ${Math.floor(decorrido / MS_POR_HORA)} h`;
  }
  const dias = Math.floor(decorrido / MS_POR_DIA);
  return dias === 1 ? 'Sem resposta há 1 dia' : `Sem resposta há ${dias} dias`;
}
