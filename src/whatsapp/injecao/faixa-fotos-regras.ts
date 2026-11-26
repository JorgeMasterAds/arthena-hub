/**
 * Faixa de fotos do modo app (janela estreita): com a conversa aberta, mostra à esquerda da conversa, ao lado da coluna de
 * ícones, as fotos das conversas da lista, na mesma ordem. Tocar numa foto abre a conversa. Um botão fixo no topo da faixa
 * alterna para as conversas arquivadas. Funções puras: a página lê a lista e aplica o resultado em faixa-fotos.ts. Sem acesso
 * à página.
 */
import { LARGURA_MAXIMA_DO_MODO_ESTREITO, type TelaVertical } from './vertical-regras';

/** Quantas conversas a faixa mostra, e quantas a varredura lê, no máximo. */
export const MAXIMO_FOTOS_NA_FAIXA = 300;
/** Largura da faixa, em pixels. A regra de CSS usa o mesmo valor (ver estilos.ts). */
export const LARGURA_FAIXA_FOTOS = 44;
/** Lado da foto (círculo) na faixa, em pixels. A bolinha e o anel são proporcionais a ela (ver estilos.ts). */
export const TAMANHO_FOTO_FAIXA = 34;
/** Altura de cada linha da lista do WhatsApp, em pixels: a linha de índice N fica N vezes essa altura abaixo do topo. */
export const ALTURA_LINHA_LISTA = 76;
/** Passos de rolagem de uma varredura, no máximo (teto de segurança). */
export const LIMITE_PASSOS_DA_VARREDURA = 400;
/** Menor passo de rolagem da varredura, em pixels. */
const PASSO_MINIMO_DA_VARREDURA = 120;

/** Atributo da faixa (o contêiner). */
export const ATRIBUTO_FAIXA_FOTOS = 'data-arthena-faixa-fotos';
/** Atributo da raiz que diz que a faixa está na página. Só existe com a faixa visível. */
export const ATRIBUTO_FAIXA_ATIVA = 'data-arthena-faixa';
/** Valor do atributo acima quando a faixa está visível. */
export const VALOR_FAIXA_ATIVA = 'sim';
/** Atributo da lista de fotos dentro da faixa: é a parte que rola. O botão de arquivadas fica fixo acima dela. */
export const ATRIBUTO_LISTA_FAIXA = 'data-arthena-faixa-lista';
/** Atributo de cada foto (botão). */
export const ATRIBUTO_FOTO = 'data-arthena-foto';
/** Atributo com a posição da conversa na lista do WhatsApp (0 é a primeira). */
export const ATRIBUTO_INDICE_FOTO = 'data-arthena-indice';
/** Atributo do texto com as iniciais, quando não há foto. */
export const ATRIBUTO_TEXTO_FOTO = 'data-arthena-foto-texto';
/** Atributo da bolinha de não lidas. */
export const ATRIBUTO_BOLINHA = 'data-arthena-bolinha';
/** Atributo do botão Arquivadas, fixo no topo da faixa. */
export const ATRIBUTO_BOTAO_ARQUIVADAS = 'data-arthena-botao-arquivadas';
/** Atributo da raiz que diz que a faixa mostra as arquivadas. O CSS esconde a gaveta de arquivadas do WhatsApp com ele. */
export const ATRIBUTO_VISAO_ARQUIVADAS = 'data-arthena-visao-arquivadas';
/** Valor do atributo acima quando a faixa mostra as arquivadas. */
export const VALOR_VISAO_ARQUIVADAS = 'sim';

/** Uma conversa da lista, como a página a lê. */
export interface ConversaDaLista {
  /** Nome exibido. Usado no rótulo e para achar a conversa aberta. */
  titulo: string;
  /** Endereço da foto de perfil, se a linha tiver uma imagem de avatar. */
  urlFoto: string | null;
  /** Mensagens não lidas. Zero quando não há bolinha. */
  naoLidas: number;
  /** Posição da conversa na lista do WhatsApp. Sem ela, a faixa usa a ordem em que as conversas chegaram. */
  indice?: number;
}

/** Conversa com a posição conhecida: é o que o cache guarda. */
export interface ConversaIndexada extends ConversaDaLista {
  indice: number;
}

/** Uma foto da faixa, pronta para montar. */
export interface ItemDaFaixa {
  indice: number;
  titulo: string;
  urlFoto: string | null;
  /** Iniciais para a conversa sem foto. Vazio quando não há letras: a faixa mostra um ícone. */
  iniciais: string;
  /** Texto da bolinha. Vazio quando não há não lidas. */
  textoBolinha: string;
  /** A conversa que está aberta na página. */
  aberta: boolean;
}

/** A faixa aparece só no modo estreito (vertical ou celular) e com a conversa na frente. Na lista, não aparece. */
export function faixaVisivel(modoVertical: boolean, tela: TelaVertical): boolean {
  return modoVertical && tela === 'conversa';
}

/**
 * A faixa só existe no modo estreito efetivo, com a conversa na frente e a página até 900 px. Fora disso ela sai da página, e
 * nenhuma regra do modo estreito fica ativa.
 */
export function faixaPodeAparecer(estado: { modoEstreito: boolean; tela: TelaVertical; larguraDaPagina: number }): boolean {
  return (
    estado.modoEstreito &&
    estado.tela === 'conversa' &&
    Number.isFinite(estado.larguraDaPagina) &&
    estado.larguraDaPagina <= LARGURA_MAXIMA_DO_MODO_ESTREITO
  );
}

/** Texto da bolinha: vazio sem não lidas; "99+" acima de 99. */
export function textoDaBolinha(naoLidas: number): string {
  if (!Number.isFinite(naoLidas) || naoLidas < 1) return '';
  const inteiro = Math.floor(naoLidas);
  return inteiro > 99 ? '99+' : String(inteiro);
}

/**
 * Iniciais de um nome: a primeira letra do primeiro e do último nome (ou a primeira letra, se houver um nome só). Números e
 * símbolos não entram: um telefone ou um nome só com emoji não tem iniciais, e a faixa mostra o ícone.
 */
export function iniciaisDoTitulo(titulo: string): string {
  const palavras = titulo
    .trim()
    .split(/\s+/)
    .map((palavra) => palavra.match(/\p{L}/u)?.[0] ?? '')
    .filter((letra) => letra !== '');
  if (palavras.length === 0) return '';
  const inicio = palavras[0];
  const fim = palavras.length > 1 ? palavras[palavras.length - 1] : '';
  return `${inicio}${fim}`.toLocaleUpperCase('pt-BR');
}

/**
 * Monta as fotos da faixa, na ordem da lista, até o máximo. A conversa aberta é a primeira com o mesmo nome; só ela fica
 * marcada, para o anel de destaque não aparecer em duas fotos.
 */
export function montarItensDaFaixa(conversas: readonly ConversaDaLista[], tituloAberto: string | null): ItemDaFaixa[] {
  const aberto = tituloAberto === null ? null : tituloAberto.trim();
  let marcada = false;
  return conversas.slice(0, MAXIMO_FOTOS_NA_FAIXA).map((conversa, posicao) => {
    const titulo = conversa.titulo.trim();
    const aberta = !marcada && aberto !== null && aberto !== '' && titulo === aberto;
    if (aberta) marcada = true;
    return {
      indice: conversa.indice ?? posicao,
      titulo,
      urlFoto: conversa.urlFoto,
      iniciais: iniciaisDoTitulo(titulo),
      textoBolinha: textoDaBolinha(conversa.naoLidas),
      aberta,
    };
  });
}

/**
 * Assinatura da faixa: o que aparece nela. Se a assinatura não muda, a página não reescreve nada. Assim a mudança da
 * própria faixa não dispara outra reescrita (sem laço de mutações).
 */
export function assinaturaDaFaixa(itens: readonly ItemDaFaixa[]): string {
  return JSON.stringify(
    itens.map((item) => [item.indice, item.titulo, item.urlFoto, item.iniciais, item.textoBolinha, item.aberta]),
  );
}

/**
 * Posição da linha a partir do estilo dela. O WhatsApp põe cada linha com translateY (em pixels), e a posição dividida pela
 * altura de uma linha é o índice absoluto na lista, mesmo para as linhas que não estão renderizadas. Nulo quando o estilo não
 * diz a posição.
 */
export function indiceDeEstilo(estilo: string | null): number | null {
  if (estilo === null) return null;
  const casamento = /translateY\((-?\d+(?:\.\d+)?)px\)/.exec(estilo);
  if (casamento === null) return null;
  const y = Number(casamento[1]);
  if (!Number.isFinite(y) || y < 0) return null;
  return Math.round(y / ALTURA_LINHA_LISTA);
}

/**
 * Cache de uma lista (principal ou de arquivadas) guardado na página, em memória. Guarda cada conversa pela posição dela na
 * lista. As linhas que a página vê (rolando a lista, ou pela varredura) atualizam o cache. Imutável: cada mudança devolve um
 * cache novo.
 */
export interface CacheDaLista {
  readonly conversas: ReadonlyMap<number, ConversaIndexada>;
  /** Quando a última varredura completa terminou (em milissegundos), ou nulo se nunca terminou. */
  readonly completaEm: number | null;
  /** Total de linhas que a própria lista informa (aria-rowcount). Nulo quando a lista não informa. */
  readonly total: number | null;
  /** Uma linha vista trocou de conversa na mesma posição: a lista reordenou e a próxima varredura refaz o cache. */
  readonly desatualizada: boolean;
  /** A última varredura parou no teto de conversas, e não no fim da lista. */
  readonly limitada: boolean;
}

export function criarCacheDaLista(): CacheDaLista {
  return { conversas: new Map(), completaEm: null, total: null, desatualizada: false, limitada: false };
}

/** Guarda as linhas que a página viu agora. Marca o cache como desatualizado se alguma posição mudou de conversa. */
export function registrarLinhasVistas(
  cache: CacheDaLista,
  linhas: readonly ConversaIndexada[],
  total: number | null,
): CacheDaLista {
  const conversas = new Map(cache.conversas);
  let desatualizada = cache.desatualizada;
  for (const linha of linhas) {
    if (!Number.isInteger(linha.indice) || linha.indice < 0) continue;
    const anterior = conversas.get(linha.indice);
    if (anterior !== undefined && anterior.titulo !== linha.titulo) desatualizada = true;
    conversas.set(linha.indice, { ...linha });
  }
  return { ...cache, conversas, desatualizada, total: total ?? cache.total };
}

/** Conversas do cache na ordem da lista, até o máximo. Posições além do total informado ficam de fora. */
export function conversasDoCache(cache: CacheDaLista): ConversaIndexada[] {
  const limite = cache.total ?? Number.POSITIVE_INFINITY;
  return [...cache.conversas.values()]
    .filter((conversa) => conversa.indice < limite)
    .sort((a, b) => a.indice - b.indice)
    .slice(0, MAXIMO_FOTOS_NA_FAIXA);
}

/** Maior posição já vista no cache, ou nulo quando o cache está vazio. */
export function maiorIndiceDoCache(cache: CacheDaLista): number | null {
  let maior: number | null = null;
  for (const indice of cache.conversas.keys()) {
    if (maior === null || indice > maior) maior = indice;
  }
  return maior;
}

/**
 * Precisa de varredura só quando faltam conversas: a lista nunca foi lida, ou uma linha vista trocou de conversa (a lista
 * reordenou). O tempo passado sozinho não rola a lista de novo.
 */
export function precisaVarrer(cache: CacheDaLista): boolean {
  return cache.completaEm === null || cache.desatualizada;
}

/**
 * Chave estável de cada foto da faixa: a origem, o nome e a ocorrência do nome na lista (dois contatos com o mesmo nome têm
 * chaves diferentes). Com a chave, a página reusa o botão e a imagem de uma conversa em vez de recriá-los a cada passada.
 */
export function chavesDasFotos(origem: string, itens: readonly ItemDaFaixa[]): string[] {
  const ocorrencias = new Map<string, number>();
  return itens.map((item) => {
    const vezes = ocorrencias.get(item.titulo) ?? 0;
    ocorrencias.set(item.titulo, vezes + 1);
    return `${origem}\u0000${item.titulo}\u0000${vezes}`;
  });
}

/** Marca o cache como completo, no instante dado. */
export function concluirVarredura(cache: CacheDaLista, agora: number, limitada: boolean): CacheDaLista {
  return { ...cache, completaEm: agora, desatualizada: false, limitada };
}

/** Passo de rolagem da varredura: metade da área visível, mas nunca menos que o mínimo. */
export function passoDaRolagem(alturaVisivel: number): number {
  return Math.max(PASSO_MINIMO_DA_VARREDURA, Math.floor(alturaVisivel / 2));
}

export interface EstadoDaVarredura {
  /** Posição atual da rolagem da lista. */
  rolagem: number;
  alturaVisivel: number;
  alturaTotal: number;
  /** Maior índice já visto no cache, ou nulo. */
  maiorIndice: number | null;
  /** Total que a lista informa, ou nulo. */
  total: number | null;
  /** Passos já dados. */
  passos: number;
}

export type DecisaoDaVarredura = { rolarPara: number } | { fim: true; limitada: boolean };

/**
 * Próximo passo da varredura. Para no fim da lista (último índice visto ou rolagem no fim), no teto de conversas e no teto
 * de passos. Sem área visível (a lista não tem layout), não há o que rolar e a varredura para.
 */
export function decidirPassoDaVarredura(estado: EstadoDaVarredura): DecisaoDaVarredura {
  if (!(estado.alturaVisivel > 0)) return { fim: true, limitada: false };
  const maximo = Math.max(0, estado.alturaTotal - estado.alturaVisivel);
  if (estado.maiorIndice !== null) {
    if (estado.total !== null && estado.maiorIndice >= estado.total - 1) return { fim: true, limitada: false };
    if (estado.maiorIndice >= MAXIMO_FOTOS_NA_FAIXA - 1) {
      return { fim: true, limitada: estado.total === null || estado.total > MAXIMO_FOTOS_NA_FAIXA };
    }
  }
  if (estado.rolagem >= maximo - 2 || estado.passos >= LIMITE_PASSOS_DA_VARREDURA) return { fim: true, limitada: false };
  return { rolarPara: Math.min(maximo, estado.rolagem + passoDaRolagem(estado.alturaVisivel)) };
}

/**
 * Posição da rolagem que deixa a linha de índice dado perto do meio da área visível. O deslocamento é a distância entre o topo
 * da área de rolagem e a primeira linha. Fica entre zero e o máximo da rolagem.
 */
export function rolagemParaLinha(
  indice: number,
  alturaVisivel: number,
  alturaTotal: number,
  deslocamento: number,
): number {
  const maximo = Math.max(0, alturaTotal - alturaVisivel);
  const topo = deslocamento + Math.max(0, indice) * ALTURA_LINHA_LISTA;
  return Math.min(maximo, Math.max(0, topo - Math.floor(alturaVisivel / 3)));
}

/** Conversa que a pessoa tocou na faixa: a posição e o nome, do cache. */
export interface AlvoDoClique {
  indice: number;
  titulo: string;
}

/** Linha que está renderizada agora na lista do WhatsApp. */
export interface LinhaRenderizada {
  indice: number;
  titulo: string;
}

export type DecisaoDoClique = { tipo: 'linha'; indice: number } | { tipo: 'rolar' } | { tipo: 'nada' };

/**
 * Onde clicar para abrir a conversa tocada. Usa a linha de mesma posição e mesmo nome. Se a posição mudou, mas só uma linha
 * renderizada tem esse nome, usa essa. Se a posição não está renderizada, rola a lista até ela. Se a posição está renderizada
 * com outro nome, a lista mudou e não clica (a varredura refaz o cache).
 */
export function decidirCliqueNaFaixa(alvo: AlvoDoClique, renderizadas: readonly LinhaRenderizada[]): DecisaoDoClique {
  const exata = renderizadas.find((linha) => linha.indice === alvo.indice && linha.titulo === alvo.titulo);
  if (exata !== undefined) return { tipo: 'linha', indice: exata.indice };
  const peloNome = renderizadas.filter((linha) => linha.titulo === alvo.titulo);
  if (peloNome.length === 1) return { tipo: 'linha', indice: peloNome[0].indice };
  if (!renderizadas.some((linha) => linha.indice === alvo.indice)) return { tipo: 'rolar' };
  return { tipo: 'nada' };
}

/** Rótulo e ícone do botão Arquivadas: a seta de voltar quando a faixa mostra as arquivadas, o ícone de arquivo quando não. */
export function rotuloDoBotaoArquivadas(visaoArquivadas: boolean): { rotulo: string; icone: 'arquivo' | 'voltar' } {
  return visaoArquivadas
    ? { rotulo: 'Voltar às conversas', icone: 'voltar' }
    : { rotulo: 'Arquivadas', icone: 'arquivo' };
}
