/**
 * Regras dos lembretes de retorno usadas pelo processo principal e pelo painel.
 * Sem Electron e sem Node: o painel também importa este arquivo.
 */

/** Limite do motivo do retorno, em caracteres (contados por ponto de código, como o usuário vê). */
export const LIMITE_MOTIVO_LEMBRETE = 280;

/** Data ISO 8601, com a hora opcional. Exemplo: 2026-10-14T09:30:00.000Z. */
const EXPRESSAO_DATA_ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})?)?$/;

/** Confere se o texto é uma data ISO 8601 válida. */
export function ehDataIso(texto: string): boolean {
  return EXPRESSAO_DATA_ISO.test(texto) && !Number.isNaN(Date.parse(texto));
}
