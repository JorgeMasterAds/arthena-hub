/**
 * Auxiliares de texto da injeção na página do WhatsApp. Funções puras, sem acesso à página.
 */

/** Forma de comparação: sem acento, sem diferença de maiúsculas e com espaços simples. */
export function chaveDeComparacao(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Corta o texto no limite de caracteres. Texto que já cabe volta sem mudança. */
export function cortar(texto: string, limite: number): string {
  return texto.length > limite ? texto.slice(0, limite) : texto;
}

/** Texto sem espaços nas pontas, cortado no limite. Tipo errado ou texto vazio viram null. */
export function textoAparado(valor: unknown, limite: number): string | null {
  if (typeof valor !== 'string') {
    return null;
  }
  const aparado = valor.trim();
  return aparado === '' ? null : cortar(aparado, limite);
}
