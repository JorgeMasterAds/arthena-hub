import { ORIGEM_TELEGRAM } from '../core/telegram';

/**
 * Permissões da conta do Telegram. Função pura, sem Electron: a janela (janelas.ts) aplica o resultado.
 * O microfone só vale para mensagem de voz: áudio, da origem do Telegram Web.
 */

/** Permissões que a página do Telegram pode usar. O microfone entra à parte, pela regra abaixo. */
const PERMISSOES_TELEGRAM = new Set<string>(['notifications', 'clipboard-sanitized-write']);

/** Microfone: só áudio (nunca câmera), e só de uma origem igual à do Telegram Web. */
function microfoneLiberado(
  origem: string | undefined,
  tipos: readonly string[] | undefined,
  origemDoTelegram: string
): boolean {
  if (!origem || !tipos || tipos.length === 0 || tipos.some((tipo) => tipo !== 'audio')) {
    return false;
  }
  try {
    return new URL(origem).origin === origemDoTelegram;
  } catch {
    return false;
  }
}

/**
 * Diz se a página do Telegram pode usar a permissão. Notificações e área de transferência: sim. Microfone: só para
 * áudio (mensagem de voz) vindo da origem do Telegram Web. Tela cheia e as demais: não.
 */
export function permissaoDoTelegramLiberada(
  permissao: string,
  origem: string | undefined,
  tipos: readonly string[] | undefined,
  origemDoTelegram = ORIGEM_TELEGRAM
): boolean {
  if (permissao === 'media') {
    return microfoneLiberado(origem, tipos, origemDoTelegram);
  }
  return PERMISSOES_TELEGRAM.has(permissao);
}
