import { ErroApp } from '../../core/erros';
import { comoLista, comoNumero, comoObjeto, comoTexto } from './api-instagram';
import type { ArquivoMidia, MidiaInsta } from './tipos';

/**
 * Leitura de links do Instagram e das respostas de mídia (post, reel e story). Puro: sem rede e sem disco.
 * A API interna muda sem aviso, então cada leitor é tolerante: campo faltando vira vazio, zero ou nulo, nunca quebra.
 */

/** Alfabeto do código curto (shortcode) de post e reel. Cada letra vale a sua posição aqui. */
const ALFABETO_CODIGO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const RE_CODIGO = /^[A-Za-z0-9_-]+$/;
const RE_USUARIO = /^[A-Za-z0-9._]+$/;
const RE_ID_STORY = /^\d+$/;
const HOSTS_DO_LINK = ['instagram.com', 'www.instagram.com'];
/** Fim de host aceito para o arquivo: CDN do Instagram e do Facebook. */
const FIM_DE_HOST_DE_MIDIA = ['.cdninstagram.com', '.fbcdn.net', '.instagram.com'];
/** Horário de Brasília é UTC-3 (o Brasil não usa horário de verão desde 2019). */
const SEGUNDOS_DE_BRASILIA = 3 * 60 * 60;
const DATA_DESCONHECIDA = '00000000';

/** O que um link pede: tipo, código (ou id do story) e, quando o link traz, o @usuário. */
export interface AlvoLink {
  tipo: 'post' | 'reel' | 'story';
  codigo: string;
  usuario?: string;
}

interface Versao {
  url: string;
  largura: number;
  altura: number;
}

/**
 * Converte o código curto do link no id numérico que a API pede.
 * Cada letra vale a sua posição no alfabeto e o código é lido na base 64: 'B' vira '1', 'BA' vira '64'.
 */
export function codigoParaIdMidia(codigo: string): string {
  if (codigo === '') throw erroDeLink();
  let id = 0n;
  for (const letra of codigo) {
    const valor = ALFABETO_CODIGO.indexOf(letra);
    if (valor < 0) throw erroDeLink();
    id = id * 64n + BigInt(valor);
  }
  return id.toString();
}

/**
 * Lê um link colado pelo usuário. Só aceita https em instagram.com ou www.instagram.com.
 * Ignora query e fragmento. Qualquer outra coisa devolve null.
 */
export function lerLink(link: string): AlvoLink | null {
  const url = urlHttps(link);
  if (!url || !HOSTS_DO_LINK.includes(url.hostname)) return null;
  const partes = url.pathname.split('/').filter((parte) => parte !== '');

  // /p/COD, /reel/COD, /reels/COD e /tv/COD (tv conta como reel)
  if (partes.length === 2) {
    const [secao, codigo] = partes;
    if (!RE_CODIGO.test(codigo)) return null;
    if (secao === 'p') return { tipo: 'post', codigo };
    if (secao === 'reel' || secao === 'reels' || secao === 'tv') return { tipo: 'reel', codigo };
    return null;
  }

  if (partes.length === 3) {
    const [primeira, segunda, terceira] = partes;
    // /stories/<usuario>/<idDoStory>. /stories/highlights/<id> é destaque (vários stories), não um story: fica de fora.
    if (primeira === 'stories' && segunda !== 'highlights' && RE_USUARIO.test(segunda) && RE_ID_STORY.test(terceira)) {
      return { tipo: 'story', codigo: terceira, usuario: segunda };
    }
    // /<usuario>/p/COD e /<usuario>/reel/COD. "share" é link de compartilhar (o código é outro, não o do post).
    if (primeira !== 'share' && RE_USUARIO.test(primeira) && RE_CODIGO.test(terceira)) {
      if (segunda === 'p') return { tipo: 'post', codigo: terceira, usuario: primeira };
      if (segunda === 'reel') return { tipo: 'reel', codigo: terceira, usuario: primeira };
    }
  }
  return null;
}

/**
 * Rotas em que o botão Baixar aparece: /p/<código>, /reel|reels|tv/<código>, /stories/<usuário>/<id>
 * e /<usuário>/p|reel/<código>. Destaque, /stories/ sem usuário e /reels/ sem código ficam de fora.
 */
const PADRAO_ROTA_MIDIA = /^\/(?:(?:p|reels?|tv)\/[^/]+|stories\/(?!highlights\/)[^/]+\/[^/]+|(?!share\/)[^/]+\/(?:p|reel)\/[^/]+)/;

/** Diz se o caminho da página (location.pathname) é de uma mídia que o botão Baixar sabe baixar. */
export function ehRotaDeMidia(caminho: string): boolean {
  return PADRAO_ROTA_MIDIA.test(caminho);
}

/**
 * Lê a resposta de /api/v1/media/{id}/info/ (post ou reel).
 * Foto leva a maior imagem, vídeo a maior versão e carrossel um arquivo por item, na ordem.
 * Item sem endereço é ignorado. Sem nenhum arquivo, devolve null.
 */
function extrairItemDeMidia(json: Record<string, unknown>): Record<string, unknown> | null {
  const itens = comoLista(json.items);
  if (itens.length > 0) {
    const primeiro = comoObjeto(itens[0]);
    if (primeiro) return primeiro;
  }
  const data = comoObjeto(json.data);
  if (data) {
    const xdt = comoObjeto(data.xdt_shortcode_media) ?? comoObjeto(data.shortcode_media);
    if (xdt) return xdt;
  }
  const graphql = comoObjeto(json.graphql);
  if (graphql) {
    const shortcode = comoObjeto(graphql.shortcode_media);
    if (shortcode) return shortcode;
  }
  const direto = comoObjeto(json.shortcode_media);
  if (direto) return direto;
  return null;
}

export function lerMidia(json: Record<string, unknown>, tipo: 'post' | 'reel'): MidiaInsta | null {
  const item = extrairItemDeMidia(json);
  if (!item) return null;
  const arquivos = arquivosDoItem(item);
  if (arquivos.length === 0) return null;
  const codigo = comoTexto(item.code) || comoTexto(item.shortcode);
  return montarMidia(item, codigo, tipo, arquivos, autorDoItem(item));
}

/**
 * Lê a resposta de /api/v1/feed/reels_media/?reel_ids=ID e acha o story pelo id.
 * Aceita reels_media (lista) e reels (objeto indexado pelo id do usuário, ou lista).
 * O id bate com o pk do item ou com a parte antes do "_" do campo id (ex.: "123_456").
 */
export function lerStories(json: Record<string, unknown>, idDoStory: string): MidiaInsta | null {
  if (idDoStory === '') return null;
  for (const reel of reelsDaResposta(json)) {
    for (const bruto of comoLista(reel.items)) {
      const item = comoObjeto(bruto);
      if (!item || !ehDoStory(item, idDoStory)) continue;
      const arquivos = arquivosDoItem(item);
      if (arquivos.length === 0) return null;
      const autor = autorDoItem(item) || comoTexto(comoObjeto(reel.user)?.username);
      return montarMidia(item, idDoStory, 'story', arquivos, autor);
    }
  }
  return null;
}

/**
 * Nome do arquivo na pasta da conta: autor_codigo_AAAAMMDD[_NN].ext.
 * A data é a do dia em que a mídia foi tirada, no horário de Brasília.
 * indice começa em 0 (o primeiro arquivo é _01). O sufixo só aparece quando a mídia tem mais de um arquivo.
 */
/** Subpasta de cada perfil dentro da pasta da conta: os arquivos de um mesmo @ ficam juntos. */
export function pastaDoAutor(midia: MidiaInsta): string {
  return higienizar(midia.autor) || 'sem-autor';
}

/** Nome do .txt da legenda: o mesmo da mídia, sem o número do carrossel. */
export function nomeDaLegenda(midia: MidiaInsta): string {
  const autor = higienizar(midia.autor) || 'sem-autor';
  const codigo = higienizar(midia.codigo) || 'sem-codigo';
  return `${autor}_${codigo}_${dataDaMidia(midia.tiradaEm)}.txt`;
}

export function nomeDoArquivo(midia: MidiaInsta, indice: number, arquivo: ArquivoMidia): string {
  const autor = higienizar(midia.autor) || 'sem-autor';
  const codigo = higienizar(midia.codigo) || 'sem-codigo';
  const sufixo = midia.arquivos.length > 1 ? `_${String(indice + 1).padStart(2, '0')}` : '';
  return `${autor}_${codigo}_${dataDaMidia(midia.tiradaEm)}${sufixo}.${higienizar(arquivo.extensao)}`;
}

/** Só aceita endereço https cujo host termina em .cdninstagram.com, .fbcdn.net ou .instagram.com. */
export function hostDeMidiaAceito(endereco: string): boolean {
  const url = urlHttps(endereco);
  return url !== null && FIM_DE_HOST_DE_MIDIA.some((fim) => url.hostname.endsWith(fim));
}

function erroDeLink(): ErroApp {
  return new ErroApp('Este link do Instagram não é válido. Copie o endereço de novo e cole aqui.', 'IG_LINK');
}

/** Lê o texto como URL absoluta em https, sem usuário, senha nem porta. Qualquer outra coisa devolve null. */
function urlHttps(texto: string): URL | null {
  let url: URL;
  try {
    url = new URL(texto.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '') return null;
  return url;
}

function montarMidia(
  item: Record<string, unknown>,
  codigo: string,
  tipo: MidiaInsta['tipo'],
  arquivos: ArquivoMidia[],
  autor: string
): MidiaInsta {
  return {
    codigo,
    autor,
    legenda: legendaDoItem(item),
    tiradaEm: tiradaDoItem(item),
    tipo,
    arquivos
  };
}

function legendaDoItem(item: Record<string, unknown>): string {
  const legendaTexto = comoTexto(comoObjeto(item.caption)?.text);
  if (legendaTexto) return legendaTexto;
  const edges = comoLista(comoObjeto(item.edge_media_to_caption)?.edges);
  if (edges.length > 0) {
    return comoTexto(comoObjeto(comoObjeto(edges[0])?.node)?.text);
  }
  return '';
}

function autorDoItem(item: Record<string, unknown>): string {
  return comoTexto(comoObjeto(item.user)?.username) || comoTexto(comoObjeto(item.owner)?.username);
}

/** Segundos desde 1970. Ausente, zero ou inválido vira 0. */
function tiradaDoItem(item: Record<string, unknown>): number {
  const segundos = comoNumero(item.taken_at) ?? comoNumero(item.taken_at_timestamp);
  return segundos !== null && segundos > 0 ? segundos : 0;
}

/** Um item vira um arquivo, ou vários quando é carrossel (media_type 8 ou edge_sidecar_to_children). */
function arquivosDoItem(item: Record<string, unknown>): ArquivoMidia[] {
  if (comoNumero(item.media_type) === 8) {
    return comoLista(item.carousel_media).flatMap((filho) => {
      const arquivo = arquivoSimples(comoObjeto(filho));
      return arquivo ? [arquivo] : [];
    });
  }
  const sidecarEdges = comoLista(comoObjeto(item.edge_sidecar_to_children)?.edges);
  if (sidecarEdges.length > 0) {
    return sidecarEdges.flatMap((edge) => {
      const node = comoObjeto(comoObjeto(edge)?.node);
      const arquivo = arquivoSimples(node);
      return arquivo ? [arquivo] : [];
    });
  }
  const arquivo = arquivoSimples(item);
  return arquivo ? [arquivo] : [];
}

/** media_type 2 é vídeo e 1 é foto. Sem media_type, é vídeo só quando há versões de vídeo ou video_url. */
function arquivoSimples(item: Record<string, unknown> | null): ArquivoMidia | null {
  if (!item) return null;
  const tipoMidia = comoNumero(item.media_type);
  const temVersoesVideo = comoLista(item.video_versions).length > 0;
  const temVideoUrl = typeof item.video_url === 'string' && item.video_url.trim() !== '';
  const ehVideo = tipoMidia === 2 || item.is_video === true || (tipoMidia === null && (temVersoesVideo || temVideoUrl));
  return ehVideo ? melhorVideo(item) : melhorFoto(item);
}

function melhorFoto(item: Record<string, unknown>): ArquivoMidia | null {
  const candidatos = comoObjeto(item.image_versions2)?.candidates;
  if (candidatos) {
    const versao = maiorVersao(lerVersoes(candidatos), (v) => v.largura * v.altura);
    if (versao) {
      return { tipo: 'foto', url: versao.url, largura: versao.largura, altura: versao.altura, extensao: 'jpg' };
    }
  }
  const displayUrl = comoTexto(item.display_url).trim();
  if (displayUrl) {
    const dim = comoObjeto(item.dimensions);
    return {
      tipo: 'foto',
      url: displayUrl,
      largura: comoNumero(dim?.width) ?? 0,
      altura: comoNumero(dim?.height) ?? 0,
      extensao: 'jpg'
    };
  }
  return null;
}

function melhorVideo(item: Record<string, unknown>): ArquivoMidia | null {
  if (comoLista(item.video_versions).length > 0) {
    const versao = maiorVersao(lerVersoes(item.video_versions), (v) => v.largura);
    if (versao) {
      return { tipo: 'video', url: versao.url, largura: versao.largura, altura: versao.altura, extensao: 'mp4' };
    }
  }
  const videoUrl = comoTexto(item.video_url).trim();
  if (videoUrl) {
    const dim = comoObjeto(item.dimensions);
    return {
      tipo: 'video',
      url: videoUrl,
      largura: comoNumero(dim?.width) ?? 0,
      altura: comoNumero(dim?.height) ?? 0,
      extensao: 'mp4'
    };
  }
  return null;
}

/** Versões que têm endereço. Entrada sem url fica de fora. */
function lerVersoes(lista: unknown): Versao[] {
  return comoLista(lista).flatMap((bruto) => {
    const versao = comoObjeto(bruto);
    const url = comoTexto(versao?.url).trim();
    if (!versao || url === '') return [];
    return [{ url, largura: comoNumero(versao.width) ?? 0, altura: comoNumero(versao.height) ?? 0 }];
  });
}

/** A versão de maior medida. Em empate, vale a primeira da lista. */
function maiorVersao(versoes: Versao[], medida: (versao: Versao) => number): Versao | null {
  let maior: Versao | null = null;
  for (const versao of versoes) {
    if (maior === null || medida(versao) > medida(maior)) maior = versao;
  }
  return maior;
}

function ehDoStory(item: Record<string, unknown>, idDoStory: string): boolean {
  const idSemSufixo = textoDeId(item.id).split('_')[0];
  return textoDeId(item.pk) === idDoStory || idSemSufixo === idDoStory;
}

function textoDeId(valor: unknown): string {
  return typeof valor === 'number' && Number.isFinite(valor) ? String(valor) : comoTexto(valor);
}

/** Reels vindos de reels_media, de reels como lista ou de reels como objeto indexado pelo id do usuário. */
function reelsDaResposta(json: Record<string, unknown>): Record<string, unknown>[] {
  const indexados = comoObjeto(json.reels);
  const brutos: unknown[] = [
    ...comoLista(json.reels_media),
    ...comoLista(json.reels),
    ...(indexados ? Object.values(indexados) : [])
  ];
  return brutos.flatMap((bruto) => {
    const reel = comoObjeto(bruto);
    return reel ? [reel] : [];
  });
}

/** AAAAMMDD do dia da mídia no horário de Brasília. Sem data válida, DATA_DESCONHECIDA. */
function dataDaMidia(tiradaEm: number): string {
  if (tiradaEm <= 0) return DATA_DESCONHECIDA;
  const data = new Date((tiradaEm - SEGUNDOS_DE_BRASILIA) * 1000);
  const iso = Number.isNaN(data.getTime()) ? '' : data.toISOString();
  return /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).replace(/-/g, '') : DATA_DESCONHECIDA;
}

/** Só letras sem acento, números, ponto, hífen e sublinhado. Sem barras, sem ".." e sem ponto no início. */
function higienizar(texto: string): string {
  return texto.replace(/[^A-Za-z0-9._-]/g, '').replace(/\.{2,}/g, '.').replace(/^\.+/, '');
}
