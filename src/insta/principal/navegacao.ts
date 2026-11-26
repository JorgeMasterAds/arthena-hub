/**
 * Regras de navegação das vistas do Instagram. Funções puras (sem Electron), testadas em tests/unitarios.
 */

const NOME_DE_USUARIO = /^[A-Za-z0-9._]{1,30}$/;

function lerUrl(texto: string): URL | null {
  try {
    return new URL(texto);
  } catch {
    return null;
  }
}

function hostDo(sufixo: string, host: string): boolean {
  return host === sufixo || host.endsWith(`.${sufixo}`);
}

/** Hosts em que a vista da conta pode navegar: Instagram, login pelo Facebook e os servidores de mídia. */
export function hostDentroDoApp(host: string): boolean {
  const minusculo = host.toLowerCase();
  return (
    hostDo('instagram.com', minusculo) ||
    hostDo('facebook.com', minusculo) ||
    hostDo('cdninstagram.com', minusculo) ||
    hostDo('fbcdn.net', minusculo)
  );
}

/** Link de saída do Instagram (l.instagram.com/?u=...). Devolve o destino real, ou null se não for esse tipo de link. */
export function destinoDoLinkDeSaida(texto: string): string | null {
  const url = lerUrl(texto);
  if (url === null || url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'l.instagram.com') return null;
  const destino = url.searchParams.get('u');
  if (destino === null) return null;
  const real = lerUrl(destino);
  return real !== null && real.protocol === 'https:' ? real.href : null;
}

/** A vista da conta pode abrir este endereço? Só https nos hosts do Instagram. O link de saída nunca é aberto dentro do app. */
export function navegacaoPermitida(texto: string): boolean {
  const url = lerUrl(texto);
  if (url === null || url.protocol !== 'https:') return false;
  if (url.hostname.toLowerCase() === 'l.instagram.com') return false;
  return hostDentroDoApp(url.hostname);
}

/** Endereço que deve abrir no navegador padrão do sistema, ou null (descartar). Só https. */
export function enderecoExterno(texto: string): string | null {
  const saida = destinoDoLinkDeSaida(texto);
  if (saida !== null) return saida;
  const url = lerUrl(texto);
  if (url === null || url.protocol !== 'https:') return null;
  return url.href;
}

/** Endereço do perfil de uma pessoa, ou null se o nome de usuário não tiver o formato do Instagram. */
export function enderecoDoPerfil(usuario: string): string | null {
  const limpo = usuario.trim().replace(/^@/, '');
  return NOME_DE_USUARIO.test(limpo) ? `https://www.instagram.com/${limpo}/` : null;
}

/**
 * Zoom da vista da conta: passo de 10%, entre 50% e 200%. direcao 1 aumenta, -1 diminui e 0 volta a 100%.
 * Valor inválido vira 100% antes do passo.
 */
export function proximoZoom(atual: number, direcao: 1 | -1 | 0): number {
  if (direcao === 0) return 1;
  const base = Number.isFinite(atual) ? atual : 1;
  const novo = Math.round((base + direcao * 0.1) * 10) / 10;
  return Math.min(2, Math.max(0.5, novo));
}
