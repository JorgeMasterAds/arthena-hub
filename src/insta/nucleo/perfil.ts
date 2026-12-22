import { comoObjeto } from './api-instagram';
import { hostDeMidiaAceito } from './midia';

/**
 * Perfil da conta lido da própria página (barra lateral), validado, e o id da conta pelo cookie. Não faz chamada à API.
 * Funções puras: quem chama injeta o que a página devolveu.
 */

/** Id da conta logada: valor do cookie ds_user_id, quando for só número. Nulo caso contrário. */
export function idDaContaPeloCookie(cookies: { name: string; value: string }[]): string | null {
  const valor = cookies.find((cookie) => cookie.name === 'ds_user_id')?.value.trim() ?? '';
  return /^\d+$/.test(valor) ? valor : null;
}

/** Nome de usuário do Instagram: só letras, números, ponto e sublinhado, até 30 caracteres. */
export function usuarioValido(usuario: string): boolean {
  return /^[A-Za-z0-9._]{1,30}$/.test(usuario);
}

/**
 * Usuário do link do próprio perfil: href relativo ("/usuario/") ou absoluto ("https://www.instagram.com/usuario/").
 * Só https em instagram.com ou www.instagram.com, com um único trecho de caminho. Direct, explore, reels, accounts
 * e outros caminhos que não são perfil devolvem null, assim como nome fora do formato.
 * Esta função vai inteira para o script da página (toString): não pode usar nada de fora dela.
 */
export function usuarioDoLinkDePerfil(href: string | null): string | null {
  // Caminhos do próprio Instagram que não são perfil.
  const NAO_SAO_PERFIL = [
    'about', 'accounts', 'api', 'challenge', 'create', 'developer', 'direct', 'download', 'emails',
    'explore', 'fundraisers', 'graphql', 'help', 'legal', 'lite', 'locations', 'login', 'notifications',
    'p', 'press', 'privacy', 'reel', 'reels', 'search', 'signup', 'sitemap', 'static', 'stories',
    'terms', 'topics', 'tv', 'web', 'your_activity'
  ];
  if (typeof href !== 'string') return null;
  let endereco: URL;
  try {
    endereco = new URL(href, 'https://www.instagram.com/');
  } catch {
    return null;
  }
  const hostDoInstagram = endereco.hostname === 'instagram.com' || endereco.hostname === 'www.instagram.com';
  const semCredenciais = endereco.username === '' && endereco.password === '' && endereco.port === '';
  if (endereco.protocol !== 'https:' || !hostDoInstagram || !semCredenciais) return null;
  const trechos = endereco.pathname.split('/').filter((trecho) => trecho !== '');
  if (trechos.length !== 1) return null;
  const usuario = trechos[0];
  if (NAO_SAO_PERFIL.includes(usuario.toLowerCase())) return null;
  return /^[A-Za-z0-9._]{1,30}$/.test(usuario) ? usuario : null;
}

/** Link de perfil lido da página: usuário (já validado), foto do link e a caixa dele na janela. Dados simples, sem elemento. */
export interface LinkDePerfilNaPagina {
  usuario: string;
  /** src da imagem dentro do link; null quando o link não tem imagem. */
  fotoUrl: string | null;
  /** Borda esquerda do link na janela (getBoundingClientRect().left). */
  esquerda: number;
  largura: number;
  altura: number;
}

/** Resultado da análise: o link escolhido (ou null) e as contagens que vão para o diagnóstico. */
export interface AnaliseDeLinksDePerfil {
  escolhido: { usuario: string; fotoUrl: string } | null;
  /** Links de perfil da página. */
  linksDePerfil: number;
  /** Desses, os que têm imagem. */
  comImagem: number;
  /** Desses com imagem, os que estão no terço esquerdo da janela (com ou sem tamanho). */
  naColunaEsquerda: number;
}

/**
 * Escolhe o primeiro link de perfil com imagem, com largura e altura maiores que zero e no terço esquerdo da janela.
 * Stories, sugestões e posts ficam fora da coluna esquerda e podem ser de outra pessoa, por isso não entram.
 * Função pura e usada dentro do script da página (toString): não pode usar nada de fora dela.
 */
export function analisarLinksDePerfil(links: LinkDePerfilNaPagina[], larguraDaJanela: number): AnaliseDeLinksDePerfil {
  const tercoEsquerdo = larguraDaJanela / 3;
  let escolhido: { usuario: string; fotoUrl: string } | null = null;
  let comImagem = 0;
  let naColunaEsquerda = 0;
  for (const link of links) {
    if (link.fotoUrl === null) continue;
    comImagem += 1;
    if (!(link.esquerda < tercoEsquerdo)) continue;
    naColunaEsquerda += 1;
    if (escolhido === null && link.largura > 0 && link.altura > 0) {
      escolhido = { usuario: link.usuario, fotoUrl: link.fotoUrl };
    }
  }
  return { escolhido, linksDePerfil: links.length, comImagem, naColunaEsquerda };
}

/**
 * Script para rodar DENTRO da página da conta (executeJavaScript). Acha o link do próprio perfil na barra lateral
 * (nav ou role="navigation"). Só o item de perfil tem a foto do usuário: link sem imagem (ícone) não conta.
 * Se a barra lateral não tiver esse link, procura em todos os links da página, só na coluna esquerda da janela (feed,
 * sugestões e stories ficam ali também, por isso esse achado só vale com o @ guardado: ver perfilDaPaginaValido).
 * Devolve { usuario, fotoUrl, origem } com origem 'barra' ou 'pagina' ou, sem achar nada, só contagens (sem usuário
 * nem endereço). Não lê cookies, tokens nem o conteúdo da página. O que sai daqui ainda passa por perfilDaPaginaValido.
 */
export function montarScriptDoPerfilDaPagina(): string {
  return `(() => {
  const usuarioDoLink = ${usuarioDoLinkDePerfil.toString()};
  const analisarLinks = ${analisarLinksDePerfil.toString()};
  for (const link of document.querySelectorAll('nav a[href], [role="navigation"] a[href]')) {
    const usuario = usuarioDoLink(link.getAttribute('href'));
    if (usuario === null) continue;
    const foto = link.querySelector('img[src]');
    if (foto === null) continue;
    return { usuario, fotoUrl: foto.src, origem: 'barra' };
  }
  const larguraDaJanela = window.innerWidth;
  const links = [];
  for (const link of document.querySelectorAll('a[href]')) {
    const usuario = usuarioDoLink(link.getAttribute('href'));
    if (usuario === null) continue;
    const foto = link.querySelector('img[src]');
    const caixa = link.getBoundingClientRect();
    links.push({
      usuario,
      fotoUrl: foto === null ? null : foto.src,
      esquerda: caixa.left,
      largura: caixa.width,
      altura: caixa.height
    });
  }
  const analise = analisarLinks(links, larguraDaJanela);
  if (analise.escolhido !== null) return { ...analise.escolhido, origem: 'pagina' };
  return {
    navs: document.querySelectorAll('nav').length,
    linksDePerfil: analise.linksDePerfil,
    comImagem: analise.comImagem,
    naColunaEsquerda: analise.naColunaEsquerda,
    larguraJanela: larguraDaJanela
  };
})()`;
}

/**
 * Foto de perfil que o app aceita: host de mídia do Instagram, sem o host static (ícones do site) e sem o endereço da
 * foto padrão, que aparece quando a conta não tem foto. Foto recusada não substitui a que já está guardada.
 */
export function fotoDePerfilAceita(endereco: string): boolean {
  if (!hostDeMidiaAceito(endereco)) return false;
  let url: URL;
  try {
    url = new URL(endereco.trim());
  } catch {
    return false;
  }
  if (url.hostname.startsWith('static.')) return false;
  return !/\/rsrc\.php\//i.test(url.pathname) && !/default/i.test(url.pathname);
}

/**
 * Confere o que a página devolveu, pela identidade da conta. Usuário fora do formato do Instagram vira null.
 * O link da barra lateral ('barra') é o próprio login, então vale sempre. O link da coluna esquerda ('pagina') só vale
 * quando é o @ já guardado da conta (sem diferença de maiúsculas): sem @ guardado, ou com outro @, nada é lido.
 * A foto só vale se for fotoDePerfilAceita; foto recusada vira null, e o usuário continua valendo.
 */
export function perfilDaPaginaValido(
  bruto: unknown,
  usuarioGuardado: string | null
): { usuario: string; fotoUrl: string | null } | null {
  const dados = comoObjeto(bruto);
  const usuario = dados?.usuario;
  if (typeof usuario !== 'string' || !usuarioValido(usuario)) return null;
  const origem = dados?.origem;
  const eDoGuardado = usuarioGuardado !== null && usuarioGuardado.toLowerCase() === usuario.toLowerCase();
  if (origem !== 'barra' && !(origem === 'pagina' && eDoGuardado)) return null;
  const fotoUrl = dados?.fotoUrl;
  return { usuario, fotoUrl: typeof fotoUrl === 'string' && fotoDePerfilAceita(fotoUrl) ? fotoUrl : null };
}

/** Contagens que o script devolve quando não acha o perfil. Só o que o diagnóstico grava. */
export interface ContagensDaPagina {
  navs: number;
  linksDePerfil: number;
  comImagem: number;
  naColunaEsquerda: number;
  larguraJanela: number;
}

function contagemValida(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isInteger(valor) && valor >= 0 ? valor : null;
}

/**
 * Lê as contagens do diagnóstico que a página devolveu. Só os cinco números entram: usuário, foto ou qualquer outro
 * campo ficam de fora. Se alguma contagem não for inteiro não negativo, o resultado é null.
 */
export function contagensDaPaginaValidas(bruto: unknown): ContagensDaPagina | null {
  const dados = comoObjeto(bruto);
  if (dados === null) return null;
  const navs = contagemValida(dados.navs);
  const linksDePerfil = contagemValida(dados.linksDePerfil);
  const comImagem = contagemValida(dados.comImagem);
  const naColunaEsquerda = contagemValida(dados.naColunaEsquerda);
  const larguraJanela = contagemValida(dados.larguraJanela);
  if (navs === null || linksDePerfil === null || comImagem === null || naColunaEsquerda === null || larguraJanela === null) {
    return null;
  }
  return { navs, linksDePerfil, comImagem, naColunaEsquerda, larguraJanela };
}

/** Motivo de uma leitura do perfil: a página carregou ou mudou, é a página do próprio perfil, é o relógio ou é nova tentativa. */
export type MotivoDaLeituraDoPerfil = 'pagina' | 'perfil-proprio' | 'periodica' | 'nova-tentativa';

/** Intervalo entre duas leituras da foto e do @ de uma conta, com o app aberto (relógio e páginas comuns). */
export const INTERVALO_DA_FOTO_MS = 10 * 60_000;
/** Intervalo entre duas leituras quando falta o @ ou a foto guardados, e na página do próprio perfil. */
export const INTERVALO_MINIMO_DA_LEITURA_MS = 60_000;

/**
 * Pode ler o perfil agora? A nova tentativa sempre pode (quem chama limita quantas são). O relógio lê a cada 10 minutos,
 * mesmo sem @ ou foto guardados, para não repetir a leitura a cada minuto. Página comum: 10 minutos com os dois
 * guardados, 1 minuto sem eles. Página do próprio perfil: 1 minuto.
 */
export function deveLerPerfilAgora(entrada: {
  usuarioEFotoGuardados: boolean;
  motivo: MotivoDaLeituraDoPerfil;
  /** Momento da última leitura, em milissegundos. Zero quando ainda não houve nenhuma. */
  ultimaLeitura: number;
  agora: number;
}): boolean {
  if (entrada.motivo === 'nova-tentativa') return true;
  const intervalo =
    entrada.motivo === 'periodica' || (entrada.motivo === 'pagina' && entrada.usuarioEFotoGuardados)
      ? INTERVALO_DA_FOTO_MS
      : INTERVALO_MINIMO_DA_LEITURA_MS;
  return entrada.agora - entrada.ultimaLeitura >= intervalo;
}

/**
 * A página é o perfil desta conta: https em instagram.com (ou www) e o primeiro trecho do caminho é o @ da conta, sem
 * diferença de maiúsculas. Sem @ guardado, nenhuma página é.
 */
export function ehPaginaDoPerfilDaConta(endereco: string, usuario: string | null): boolean {
  if (usuario === null || usuario === '') return false;
  let url: URL;
  try {
    url = new URL(endereco);
  } catch {
    return false;
  }
  const hostDoInstagram = url.hostname === 'instagram.com' || url.hostname === 'www.instagram.com';
  if (url.protocol !== 'https:' || !hostDoInstagram) return false;
  const primeiroTrecho = url.pathname.split('/').find((trecho) => trecho !== '') ?? '';
  return primeiroTrecho.toLowerCase() === usuario.toLowerCase();
}
