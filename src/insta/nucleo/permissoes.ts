/**
 * Regras de permissão das contas do Instagram. Função pura (sem Electron), para testar sozinha.
 *
 * O app libera o que o Instagram usa: notificações, área de transferência e tela cheia (como antes) e o microfone,
 * mas só para o próprio Instagram e só para áudio (gravar mensagem de voz no direct). Câmera, localização e o resto
 * ficam negados.
 */

/** Permissões aceitas em qualquer origem. Também são as da sessão padrão (painel e faixa de contas). */
export const PERMISSOES_SIMPLES: ReadonlySet<string> = new Set(['notifications', 'clipboard-sanitized-write', 'fullscreen']);

/** Origens do Instagram que podem usar o microfone. Só https, com ou sem "www". */
const ORIGENS_DO_INSTAGRAM: ReadonlySet<string> = new Set(['https://www.instagram.com', 'https://instagram.com']);

/** Origem ("https://www.instagram.com") de um endereço completo ou de uma origem. Endereço inválido vira null. */
function origemDe(endereco: string | undefined): string | null {
  if (endereco === undefined) return null;
  try {
    return new URL(endereco).origin;
  } catch {
    return null;
  }
}

/**
 * Diz se o app aceita uma permissão pedida por uma página.
 * - 'notifications', 'clipboard-sanitized-write' e 'fullscreen': aceitas.
 * - 'media' (microfone ou câmera): aceita só do Instagram, e só quando o pedido é de áudio, sem vídeo.
 * - Qualquer outra permissão: negada.
 */
export function permissaoAceita(permissao: string, origem: string | undefined, tiposDeMidia?: readonly string[]): boolean {
  if (PERMISSOES_SIMPLES.has(permissao)) return true;
  if (permissao !== 'media') return false;
  const origemPedida = origemDe(origem);
  if (origemPedida === null || !ORIGENS_DO_INSTAGRAM.has(origemPedida)) return false;
  return tiposDeMidia !== undefined && tiposDeMidia.includes('audio') && !tiposDeMidia.includes('video');
}
