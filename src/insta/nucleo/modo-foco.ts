/**
 * Regras puras do Modo Foco no Instagram.
 *
 * Quando o Modo Foco está ativo, o usuário não consegue abrir a página inicial (Feed)
 * nem a aba/página de Reels, mantendo o Instagram focado em trabalho (Direct, Perfil, Publicar e Pesquisa).
 */

export const URL_DESTINO_MODO_FOCO = 'https://www.instagram.com/direct/inbox/';

/**
 * Retorna true se o endereço ou pathname informado pertencer à Página Inicial (Feed "/")
 * ou à área de Reels ("/reels", "/reels/...", "/reel/...").
 */
export function rotaBloqueadaModoFoco(urlOuCaminho: string | null | undefined): boolean {
  if (typeof urlOuCaminho !== 'string') return false;
  const limpo = urlOuCaminho.trim();
  if (limpo === '') return false;

  let pathname = limpo;
  if (limpo.startsWith('http://') || limpo.startsWith('https://')) {
    try {
      const parsed = new URL(limpo);
      const host = parsed.hostname.toLowerCase();
      if (host !== 'instagram.com' && !host.endsWith('.instagram.com')) {
        return false;
      }
      pathname = parsed.pathname;
    } catch {
      return false;
    }
  } else {
    const indiceQuery = pathname.indexOf('?');
    if (indiceQuery >= 0) pathname = pathname.slice(0, indiceQuery);
    const indiceHash = pathname.indexOf('#');
    if (indiceHash >= 0) pathname = pathname.slice(0, indiceHash);
  }

  const normalizado = pathname.replace(/\/+$/, '').toLowerCase();

  // "/" vira string vazia após remover barras finais -> é o Feed inicial!
  if (normalizado === '') {
    return true;
  }

  // Reels: /reels, /reels/..., /reel, /reel/...
  if (
    normalizado === '/reels' ||
    normalizado.startsWith('/reels/') ||
    normalizado === '/reel' ||
    normalizado.startsWith('/reel/')
  ) {
    return true;
  }

  return false;
}
