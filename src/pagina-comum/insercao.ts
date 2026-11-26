/**
 * Regras de inserção de texto nas caixas das páginas (WhatsApp Web e Direct do Instagram). Funções puras, sem DOM: quem
 * lê a caixa, espera e insere é cada página (src/whatsapp/insercao.ts e src/insta/pagina/direct-respostas.ts).
 */

/** Tamanho do fim do texto usado para confirmar que a caixa recebeu o conteúdo. */
const TAMANHO_CONFERENCIA = 30;

/** Motivos de falha, em texto curto, para o diagnóstico do botão Az. */
export const MOTIVOS_DE_INSERCAO = {
  textoVazio: 'o texto está vazio',
  caixaNaoEncontrada: 'a caixa de texto não está na página',
  comandoSemEfeito: 'o comando não mudou o conteúdo da caixa',
  textoNaoApareceu: 'a caixa mudou, mas o texto não apareceu nela',
  erroInesperado: 'erro inesperado ao inserir o texto',
  textoDigitadoNaoSaiu: 'o texto digitado não saiu da caixa',
} as const;

/** Como o texto entrou na caixa: pelo comando de edição ou pela colagem (segunda tentativa). */
export type MetodoInsercao = 'execCommand' | 'colagem';

export type ResultadoInsercao =
  | { ok: true; metodo: MetodoInsercao }
  | { ok: false; erro: string; metodo: MetodoInsercao | null; motivo: string };

export type DecisaoInsercao = { entrou: true } | { entrou: false; motivo: string };

/** Um passo da inserção: um trecho de texto ou uma quebra de linha (ver dividirEmPassosDeInsercao). */
export type PassoDeInsercao = { tipo: 'texto'; valor: string } | { tipo: 'quebra' };

/**
 * Decide se o texto entrou na caixa, comparando o conteúdo antes e depois da inserção.
 * Entrou quando o conteúdo mudou e o fim esperado aparece nele. Se o conteúdo não mudou, nada entrou, mesmo que o
 * mesmo texto já estivesse na caixa.
 */
export function decidirResultadoInsercao({
  antes,
  depois,
  esperado,
}: {
  antes: string;
  depois: string;
  esperado: string;
}): DecisaoInsercao {
  const conteudoAntes = normalizarEspacos(antes);
  const conteudoDepois = normalizarEspacos(depois);
  if (conteudoDepois === conteudoAntes) {
    return { entrou: false, motivo: MOTIVOS_DE_INSERCAO.comandoSemEfeito };
  }
  if (conteudoDepois.includes(normalizarEspacos(esperado))) {
    return { entrou: true };
  }
  return { entrou: false, motivo: MOTIVOS_DE_INSERCAO.textoNaoApareceu };
}

/**
 * Fim do texto que deve aparecer na caixa, com espaços normalizados. A caixa guarda as quebras de linha como
 * elementos, e não como texto, então elas saem antes da comparação.
 */
export function fragmentoEsperado(texto: string): string {
  return normalizarEspacos(texto.replace(/\n/g, '')).slice(-TAMANHO_CONFERENCIA);
}

/**
 * Divide o texto nos passos de inserção, na ordem do texto: cada linha não vazia vira um trecho de texto e cada quebra
 * de linha vira uma quebra. Linha vazia não gera trecho, só a quebra.
 */
export function dividirEmPassosDeInsercao(texto: string): PassoDeInsercao[] {
  const linhas = texto.split('\n');
  const passos: PassoDeInsercao[] = [];
  linhas.forEach((linha, indice) => {
    if (linha.length > 0) {
      passos.push({ tipo: 'texto', valor: linha });
    }
    if (indice < linhas.length - 1) {
      passos.push({ tipo: 'quebra' });
    }
  });
  return passos;
}

/** Editores podem gravar espaço comum como espaço não separável (U+00A0). Esta função iguala os dois. */
export function normalizarEspacos(valor: string): string {
  return valor.replace(/ /g, ' ');
}
