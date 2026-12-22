/**
 * Faixa de fotos do modo app (janela estreita). Com a conversa aberta, a página monta uma coluna fina com as fotos de todas
 * as conversas da lista, na mesma ordem, entre a barra de ícones e a conversa. Tocar numa foto abre a conversa, rolando a
 * lista escondida até ela quando preciso. No topo, o botão Arquivadas troca a faixa para as conversas arquivadas.
 *
 * O cache (uma lista principal e uma de arquivadas, por conta) guarda as conversas já vistas. Ele é alimentado pelas linhas
 * que a página vê e pela varredura, que rola a lista escondida até o fim, sem enviar nada e sem abrir conversa. As regras
 * puras estão em faixa-fotos-regras.ts; a leitura e a rolagem da lista estão em faixa-lista.ts.
 */
import { SELETORES } from '../seletores';
import { criarElemento, primeiroElemento, relogioDaPagina } from './dom';
import { criarDebounce, type Debounce } from './observador';
import {
  ATRIBUTO_BOLINHA,
  ATRIBUTO_BOTAO_ARQUIVADAS,
  ATRIBUTO_FAIXA_ATIVA,
  ATRIBUTO_FAIXA_FOTOS,
  ATRIBUTO_FOTO,
  ATRIBUTO_INDICE_FOTO,
  ATRIBUTO_LISTA_FAIXA,
  ATRIBUTO_TEXTO_FOTO,
  ATRIBUTO_VISAO_ARQUIVADAS,
  VALOR_FAIXA_ATIVA,
  VALOR_VISAO_ARQUIVADAS,
  assinaturaDaFaixa,
  chavesDasFotos,
  concluirVarredura,
  conversasDoCache,
  criarCacheDaLista,
  decidirCliqueNaFaixa,
  decidirPassoDaVarredura,
  faixaPodeAparecer,
  maiorIndiceDoCache,
  montarItensDaFaixa,
  precisaVarrer,
  registrarLinhasVistas,
  rolagemParaLinha,
  rotuloDoBotaoArquivadas,
  type CacheDaLista,
  type ConversaIndexada,
  type ItemDaFaixa,
} from './faixa-fotos-regras';
import {
  DESLOCAMENTO_DA_LISTA,
  aguardar,
  aguardarAte,
  assinaturaDasLinhas,
  celulaDaLinha,
  desligarSonda,
  gavetaArquivadasAberta,
  ligarSonda,
  linhaDeIndice,
  linhasDaOrigem,
  linhasRenderizadas,
  lerLinha,
  painelDaOrigem,
  tocarBotaoArquivadasDaLista,
  tocarNoElemento,
  tocarVoltarArquivadas,
  totalDaListaPrincipal,
  type Origem,
} from './faixa-lista';
import type { TelaVertical } from './vertical-regras';

/** Atraso e teto da reescrita quando a lista muda: junta as mudanças de um lote numa passada só. */
const ATRASO_LISTA_MS = 150;
const TETO_LISTA_MS = 600;
/** A varredura começa depois de a página assentar, para não competir com a conversa que acabou de abrir. */
const ATRASO_VARREDURA_MS = 700;
/** Tempo mínimo que o WhatsApp leva para renderizar a janela nova depois de uma rolagem. */
const ESPERA_ENTRE_PASSOS_MS = 160;
/** Até quando esperar a renderização de um passo, a partir do mínimo. */
const LIMITE_ESPERA_RENDERIZACAO_MS = 420;
/** Intervalo mínimo entre duas varreduras de uma mesma lista. */
const INTERVALO_ENTRE_VARREDURAS_MS = 15_000;
/** Até quando esperar a gaveta de arquivadas abrir ou fechar depois de tocar o botão. */
const LIMITE_ESPERA_GAVETA_MS = 1500;
const NAMESPACE_SVG = 'http://www.w3.org/2000/svg';
/** Ícone de pessoa, para a conversa sem foto e sem iniciais. */
const CAMINHO_ICONE_PESSOA = 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-3.3 0-8 1.7-8 5v1h16v-1c0-3.3-4.7-5-8-5z';
/** Ícone de arquivo, no botão Arquivadas. */
const CAMINHO_ICONE_ARQUIVO =
  'M20.54 5.23l-1.39-1.68C18.88 3.21 18.47 3 18 3H6c-.47 0-.88.21-1.16.55L3.46 5.23C3.17 5.57 3 6.02 3 6.5V19c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6.5c0-.48-.17-.93-.46-1.27zM12 17.5L6.5 12H10v-2h4v2h3.5L12 17.5zM5.12 5l.81-1h12l.94 1H5.12z';
/** Seta de voltar, no botão quando a faixa mostra as arquivadas. */
const CAMINHO_SETA_VOLTAR = 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z';

/** Cache de cada lista, em memória. Vive na página: cada conta tem a sua. */
let cachePrincipal: CacheDaLista = criarCacheDaLista();
let cacheArquivadas: CacheDaLista = criarCacheDaLista();
/** A faixa mostra as arquivadas (pedido do botão). A gaveta de arquivadas do WhatsApp fica escondida enquanto isso. */
let visaoArquivadas = false;
/** A gaveta está sendo fechada: o atributo que a esconde fica até ela sair da página. */
let fechandoGaveta = false;
/** Uma operação (toque, botão ou varredura) está em curso. Uma de cada vez. */
let ocupada = false;
let varreduraEmCurso = false;
let pararVarredura = false;
let varreduraAgendada = false;
/** Quando cada lista pode ser varrida de novo. Cada uma tem o seu intervalo, para uma não esperar pela outra. */
const proximaVarreduraEm: Record<Origem, number> = { principal: 0, arquivadas: 0 };
/** Título da conversa aberta na última passada. Marca a foto da conversa aberta. */
let ultimoTitulo: string | null = null;
/** Assinatura da última faixa escrita. Igual à atual, a página não reescreve nada. */
let assinaturaAplicada: string | null = null;
let observada: Element | null = null;
let observador: MutationObserver | null = null;
let debounceDaLista: Debounce | null = null;

/**
 * Mostra ou esconde a faixa e a reescreve quando as conversas mudam. Roda a cada rodada de mudanças da página. Fora do modo
 * estreito, ou sem conversa na frente, a faixa sai da página.
 */
export function sincronizarFaixaDeFotos(modoVertical: boolean, tela: TelaVertical, tituloAberto: string | null): void {
  const raiz = document.documentElement;
  // No modo estreito, tudo o que a lista mostra alimenta o cache: a lista na frente (rolada pela pessoa) e a gaveta de arquivadas.
  if (modoVertical) {
    observarLinhasVisiveis('principal');
    if (gavetaArquivadasAberta()) observarLinhasVisiveis('arquivadas');
  }
  const coluna = primeiroElemento(['[data-arthena-vertical="navegacao"]']);
  if (!faixaPodeAparecer({ modoEstreito: modoVertical, tela, larguraDaPagina: window.innerWidth }) || coluna === null) {
    if (varreduraEmCurso) pararVarredura = true;
    removerFaixa(raiz);
    return;
  }
  ultimoTitulo = tituloAberto;
  const faixa = garantirFaixa();
  // Só insere quando a faixa não está na linha das colunas. Tirar e pôr de volta um nó já na página zera a rolagem dele
  // (a roda voltava para o topo) e faz as fotos piscarem.
  if (faixa.parentElement !== coluna.parentElement) coluna.insertAdjacentElement('afterend', faixa);
  raiz.setAttribute(ATRIBUTO_FAIXA_ATIVA, VALOR_FAIXA_ATIVA);
  atualizarVisaoNaRaiz();
  atualizarFaixa();
  agendarVarreduraSeNecessaria();
}

/**
 * Acompanha a lista: quando uma linha muda (mensagem nova, não lidas, rolagem), a página reescreve com atraso. A faixa fica
 * fora da lista, então a escrita dela não volta para esta observação.
 */
export function observarListaDeConversas(aoMudar: () => void): void {
  const lista = primeiroElemento([SELETORES.listaDeConversas]);
  if (lista === observada) return;
  observador?.disconnect();
  observador = null;
  debounceDaLista = null;
  observada = lista;
  if (lista === null) return;
  debounceDaLista = criarDebounce(aoMudar, { atrasoMs: ATRASO_LISTA_MS, tetoMs: TETO_LISTA_MS, relogio: relogioDaPagina });
  observador = new MutationObserver(() => debounceDaLista?.acionar());
  observador.observe(lista, { childList: true, subtree: true, characterData: true, attributes: true });
}

function origemAtual(): Origem {
  return visaoArquivadas ? 'arquivadas' : 'principal';
}

function cacheDe(origem: Origem): CacheDaLista {
  return origem === 'principal' ? cachePrincipal : cacheArquivadas;
}

function definirCache(origem: Origem, cache: CacheDaLista): void {
  if (origem === 'principal') cachePrincipal = cache;
  else cacheArquivadas = cache;
}

/** A faixa está na tela de verdade agora: modo estreito, conversa na frente, página visível e faixa montada. */
function faixaAtivaNaTela(): boolean {
  const raiz = document.documentElement;
  return (
    document.visibilityState === 'visible' &&
    raiz.getAttribute('data-arthena-modo') === 'vertical' &&
    raiz.getAttribute('data-arthena-tela') === 'conversa' &&
    primeiroElemento([`[${ATRIBUTO_FAIXA_FOTOS}]`]) !== null
  );
}

/** Lê as linhas renderizadas da origem e guarda no cache. Linha sem posição ou sem nome fica de fora. */
function observarLinhasVisiveis(origem: Origem): void {
  const lidas: ConversaIndexada[] = [];
  for (const linha of linhasDaOrigem(origem)) {
    const dados = lerLinha(linha);
    if (dados !== null) lidas.push(dados);
  }
  if (lidas.length === 0) return;
  const total = origem === 'principal' ? totalDaListaPrincipal() : null;
  definirCache(origem, registrarLinhasVistas(cacheDe(origem), lidas, total));
}

function removerFaixa(raiz: HTMLElement): void {
  for (const faixa of Array.from(document.querySelectorAll(`[${ATRIBUTO_FAIXA_FOTOS}]`))) {
    faixa.remove();
  }
  raiz.removeAttribute(ATRIBUTO_FAIXA_ATIVA);
  raiz.removeAttribute(ATRIBUTO_VISAO_ARQUIVADAS);
  assinaturaAplicada = null;
  botoesDaFaixa.clear();
  desligarSonda();
}

/** Atributo da raiz que esconde a gaveta de arquivadas do WhatsApp, enquanto a faixa mostra as arquivadas. */
function atualizarVisaoNaRaiz(): void {
  const raiz = document.documentElement;
  if (visaoArquivadas || fechandoGaveta) raiz.setAttribute(ATRIBUTO_VISAO_ARQUIVADAS, VALOR_VISAO_ARQUIVADAS);
  else raiz.removeAttribute(ATRIBUTO_VISAO_ARQUIVADAS);
}

/** Faixa montada: contêiner, botão Arquivadas fixo no topo e a lista de fotos, que rola. Cria só quando falta. */
function garantirFaixa(): HTMLElement {
  const existente = primeiroElemento([`[${ATRIBUTO_FAIXA_FOTOS}]`]);
  if (existente instanceof HTMLElement) return existente;
  const faixa = criarElemento('div', {
    atributos: { [ATRIBUTO_FAIXA_FOTOS]: '', role: 'group', 'aria-label': 'Conversas recentes' },
  });
  const botao = criarElemento('button', { atributos: { type: 'button', [ATRIBUTO_BOTAO_ARQUIVADAS]: '' } });
  faixa.append(botao, criarElemento('div', { atributos: { [ATRIBUTO_LISTA_FAIXA]: '' } }));
  faixa.addEventListener('click', aoClicarNaFaixa);
  assinaturaAplicada = null;
  return faixa;
}

/** Rótulo, dica e ícone do botão Arquivadas. Só troca o que mudou, para não reescrever o botão a cada passada. */
function atualizarBotaoArquivadas(faixa: HTMLElement): void {
  const botao = faixa.querySelector(`[${ATRIBUTO_BOTAO_ARQUIVADAS}]`);
  if (!(botao instanceof HTMLButtonElement)) return;
  const { rotulo, icone } = rotuloDoBotaoArquivadas(visaoArquivadas);
  if (botao.getAttribute('aria-label') === rotulo && botao.getAttribute('data-arthena-icone') === icone) return;
  botao.setAttribute('aria-label', rotulo);
  botao.setAttribute('title', rotulo);
  botao.setAttribute('data-arthena-icone', icone);
  botao.replaceChildren(criarIcone(icone === 'voltar' ? CAMINHO_SETA_VOLTAR : CAMINHO_ICONE_ARQUIVO));
}

/** Escreve as fotos da origem atual, se a lista mudou. Mexe no botão e na lista, nunca na página do WhatsApp. */
function atualizarFaixa(): void {
  const faixa = primeiroElemento([`[${ATRIBUTO_FAIXA_FOTOS}]`]);
  if (!(faixa instanceof HTMLElement)) return;
  atualizarBotaoArquivadas(faixa);
  const origem = origemAtual();
  const itens = montarItensDaFaixa(conversasDoCache(cacheDe(origem)), ultimoTitulo);
  const assinatura = `${origem}|${assinaturaDaFaixa(itens)}`;
  if (assinatura === assinaturaAplicada) return;
  const lista = faixa.querySelector(`[${ATRIBUTO_LISTA_FAIXA}]`);
  if (!(lista instanceof HTMLElement)) return;
  assinaturaAplicada = assinatura;
  reconciliarFotos(lista, origem, itens);
}

function criarIcone(caminho: string): SVGSVGElement {
  const svg = document.createElementNS(NAMESPACE_SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const forma = document.createElementNS(NAMESPACE_SVG, 'path');
  forma.setAttribute('d', caminho);
  forma.setAttribute('fill', 'currentColor');
  svg.appendChild(forma);
  return svg;
}

/** Atributos do conteúdo de cada botão: o miolo (foto, iniciais ou ícone) e o endereço da foto que está nele. */
const ATRIBUTO_MIOLO = 'data-arthena-miolo';
const ATRIBUTO_ESTADO_MIOLO = 'data-arthena-estado-miolo';
const ATRIBUTO_URL_FOTO = 'data-arthena-url-foto';
const ATRIBUTO_URL_FALHOU = 'data-arthena-url-falhou';
const ATRIBUTO_INICIAIS = 'data-arthena-iniciais';
/** Estados do miolo: a foto, as iniciais ou o ícone. A reconciliação compara o estado para não refazer o miolo. */
const ESTADO_FOTO = 'foto';
const ESTADO_INICIAIS = 'iniciais';
const ESTADO_ICONE = 'icone';
type EstadoDoMiolo = typeof ESTADO_FOTO | typeof ESTADO_INICIAIS | typeof ESTADO_ICONE;

/** Botões das fotos da faixa, por chave estável (ver chavesDasFotos). A reconciliação reusa cada um. */
const botoesDaFaixa = new Map<string, HTMLButtonElement>();

/**
 * Atualiza a lista de fotos sem recriar o que já existe: cada conversa tem a sua chave, e o botão dela é reusado, com a imagem
 * já carregada. Só o que mudou é tocado: posição, nome, marcação, bolinha e foto. Botão de conversa que sumiu sai da página.
 */
function reconciliarFotos(lista: HTMLElement, origem: Origem, itens: readonly ItemDaFaixa[]): void {
  const chaves = chavesDasFotos(origem, itens);
  const usadas = new Set<string>();
  let anterior: Element | null = null;
  for (let posicao = 0; posicao < itens.length; posicao++) {
    const chave = chaves[posicao];
    usadas.add(chave);
    let botao = botoesDaFaixa.get(chave);
    if (botao === undefined) {
      botao = criarElemento('button', { atributos: { type: 'button', [ATRIBUTO_FOTO]: '' } });
      botoesDaFaixa.set(chave, botao);
    }
    atualizarFoto(botao, itens[posicao]);
    const esperado: Element | null = anterior === null ? lista.firstElementChild : anterior.nextElementSibling;
    if (botao !== esperado) lista.insertBefore(botao, esperado);
    anterior = botao;
  }
  for (const [chave, botao] of [...botoesDaFaixa]) {
    if (!usadas.has(chave)) {
      botao.remove();
      botoesDaFaixa.delete(chave);
    }
  }
}

/** Botão de uma conversa: posição, nome, marcação da conversa aberta, bolinha e foto. Só o que mudou é escrito. */
function atualizarFoto(botao: HTMLButtonElement, item: ItemDaFaixa): void {
  const indice = String(item.indice);
  if (botao.getAttribute(ATRIBUTO_INDICE_FOTO) !== indice) botao.setAttribute(ATRIBUTO_INDICE_FOTO, indice);
  if (botao.getAttribute('aria-label') !== item.titulo) {
    botao.setAttribute('aria-label', item.titulo);
    botao.setAttribute('title', item.titulo);
  }
  if (item.aberta) {
    if (botao.getAttribute('aria-current') !== 'true') botao.setAttribute('aria-current', 'true');
  } else if (botao.hasAttribute('aria-current')) {
    botao.removeAttribute('aria-current');
  }
  if (botao.getAttribute(ATRIBUTO_INICIAIS) !== item.iniciais) botao.setAttribute(ATRIBUTO_INICIAIS, item.iniciais);
  atualizarBolinha(botao, item.textoBolinha);
  atualizarMiolo(botao, item);
}

/** Bolinha de não lidas: criada, trocada ou tirada conforme o texto. */
function atualizarBolinha(botao: HTMLButtonElement, texto: string): void {
  const atual = botao.querySelector(`:scope > [${ATRIBUTO_BOLINHA}]`);
  if (texto === '') {
    atual?.remove();
    return;
  }
  if (atual !== null) {
    if (atual.textContent !== texto) atual.textContent = texto;
    return;
  }
  botao.appendChild(criarElemento('span', { texto, atributos: { [ATRIBUTO_BOLINHA]: '' } }));
}

/**
 * Miolo do botão (foto, iniciais ou ícone). Só é refeito quando o estado ou o endereço da foto muda. A imagem é criada uma vez
 * por endereço, e a mesma foto não recebe src de novo. Foto que falhou fica com as iniciais, sem pedir o mesmo endereço outra vez.
 */
function atualizarMiolo(botao: HTMLButtonElement, item: ItemDaFaixa): void {
  const url = item.urlFoto;
  const falhou = url !== null && botao.getAttribute(ATRIBUTO_URL_FALHOU) === url;
  const desejado: EstadoDoMiolo =
    url !== null && !falhou ? ESTADO_FOTO : item.iniciais !== '' ? ESTADO_INICIAIS : ESTADO_ICONE;
  if (botao.getAttribute(ATRIBUTO_ESTADO_MIOLO) === desejado && (desejado !== ESTADO_FOTO || botao.getAttribute(ATRIBUTO_URL_FOTO) === url)) {
    return;
  }
  trocarMiolo(botao, criarMiolo(botao, desejado, url, item.iniciais));
  botao.setAttribute(ATRIBUTO_ESTADO_MIOLO, desejado);
  if (desejado === ESTADO_FOTO && url !== null) botao.setAttribute(ATRIBUTO_URL_FOTO, url);
  else botao.removeAttribute(ATRIBUTO_URL_FOTO);
}

function trocarMiolo(botao: HTMLButtonElement, novo: Element): void {
  const velho = botao.querySelector(`:scope > [${ATRIBUTO_MIOLO}]`);
  if (velho !== null) velho.replaceWith(novo);
  else botao.prepend(novo);
}

function criarMiolo(botao: HTMLButtonElement, estado: EstadoDoMiolo, url: string | null, iniciais: string): Element {
  if (estado === ESTADO_FOTO && url !== null) {
    const imagem = criarElemento('img', {
      atributos: { alt: '', draggable: 'false', loading: 'lazy', decoding: 'async', [ATRIBUTO_MIOLO]: '' },
    });
    imagem.addEventListener('error', () => marcarFotoQueFalhou(botao, imagem, url), { once: true });
    imagem.src = url;
    return imagem;
  }
  if (estado === ESTADO_INICIAIS) {
    return criarElemento('span', { texto: iniciais, atributos: { [ATRIBUTO_TEXTO_FOTO]: '', [ATRIBUTO_MIOLO]: '' } });
  }
  const icone = criarIcone(CAMINHO_ICONE_PESSOA);
  icone.setAttribute(ATRIBUTO_MIOLO, '');
  return icone;
}

/** A foto não carregou: o botão passa a mostrar as iniciais, e não pede o mesmo endereço de novo. */
function marcarFotoQueFalhou(botao: HTMLButtonElement, imagem: Element, url: string): void {
  if (botao.querySelector(`:scope > [${ATRIBUTO_MIOLO}]`) !== imagem) return;
  botao.setAttribute(ATRIBUTO_URL_FALHOU, url);
  const iniciais = botao.getAttribute(ATRIBUTO_INICIAIS) ?? '';
  const estado: EstadoDoMiolo = iniciais !== '' ? ESTADO_INICIAIS : ESTADO_ICONE;
  trocarMiolo(botao, criarMiolo(botao, estado, null, iniciais));
  botao.setAttribute(ATRIBUTO_ESTADO_MIOLO, estado);
  botao.removeAttribute(ATRIBUTO_URL_FOTO);
}

/** Mutação que veio de dentro da própria faixa de fotos: a página não precisa passar de novo por causa dela. */
export function noDaFaixa(alvo: Node): boolean {
  return alvo instanceof Element && alvo.closest(`[${ATRIBUTO_FAIXA_FOTOS}]`) !== null;
}

/** Toque na faixa: o botão Arquivadas, ou uma foto (abre a conversa dela). Nada é enviado. */
function aoClicarNaFaixa(evento: Event): void {
  const alvo = evento.target instanceof Element ? evento.target : null;
  if (alvo === null) return;
  if (alvo.closest(`[${ATRIBUTO_BOTAO_ARQUIVADAS}]`) !== null) {
    void alternarArquivadas();
    return;
  }
  const foto = alvo.closest(`[${ATRIBUTO_FOTO}]`);
  const indice = Number(foto?.getAttribute(ATRIBUTO_INDICE_FOTO));
  if (foto !== null && Number.isInteger(indice)) void tocarNaFaixa(indice);
}

/** Agenda a varredura da origem atual, se o cache precisa, e se nada mais está em curso. */
function agendarVarreduraSeNecessaria(): void {
  if (varreduraEmCurso || varreduraAgendada || ocupada) return;
  const origem = origemAtual();
  if (origem === 'arquivadas' && !gavetaArquivadasAberta()) return;
  if (!precisaVarrer(cacheDe(origem))) return;
  if (Date.now() < proximaVarreduraEm[origem]) return;
  varreduraAgendada = true;
  window.setTimeout(() => {
    varreduraAgendada = false;
    if (ocupada || varreduraEmCurso || origem !== origemAtual() || !faixaAtivaNaTela()) return;
    void varrer(origem);
  }, ATRASO_VARREDURA_MS);
}

/** Espera o WhatsApp renderizar a janela nova da lista depois de uma rolagem. Sai antes se a janela mudou. */
async function aguardarRenderizacao(origem: Origem, assinaturaAntes: string): Promise<void> {
  await aguardar(ESPERA_ENTRE_PASSOS_MS);
  const fim = Date.now() + LIMITE_ESPERA_RENDERIZACAO_MS;
  while (Date.now() < fim && assinaturaDasLinhas(origem) === assinaturaAntes) {
    await aguardar(40);
  }
}

/** Para a varredura em curso (se houver) e espera ela sair. A rolagem volta ao lugar dentro da própria varredura. */
async function interromperVarredura(): Promise<void> {
  if (!varreduraEmCurso) return;
  pararVarredura = true;
  await aguardarAte(() => !varreduraEmCurso, 4000);
}

/**
 * Varredura: rola a lista da origem do começo ao fim, lendo as linhas que o WhatsApp renderiza, e restaura a rolagem original.
 * A lista principal é escondida (modo estreito, conversa aberta): a sonda dá layout a ela, sem aparecer. A gaveta de arquivadas
 * já tem layout, então não precisa da sonda. Para no fim, no teto de conversas ou se a faixa sai da tela.
 */
async function varrer(origem: Origem): Promise<void> {
  const painelInicial = painelDaOrigem(origem);
  if (painelInicial === null) return;
  const sonda = origem === 'principal';
  const rolagemOriginal = painelInicial.scrollTop;
  varreduraEmCurso = true;
  pararVarredura = false;
  let completa = false;
  let limitada = false;
  if (sonda) ligarSonda();
  try {
    await aguardar(60);
    let passos = 0;
    while (!pararVarredura && faixaAtivaNaTela()) {
      const painel = painelDaOrigem(origem);
      if (painel === null || painel.clientHeight <= 0) break;
      observarLinhasVisiveis(origem);
      const cache = cacheDe(origem);
      const decisao = decidirPassoDaVarredura({
        rolagem: painel.scrollTop,
        alturaVisivel: painel.clientHeight,
        alturaTotal: painel.scrollHeight,
        maiorIndice: maiorIndiceDoCache(cache),
        total: cache.total,
        passos,
      });
      if ('fim' in decisao) {
        await mostrarUltimaJanela(painel, origem);
        completa = true;
        limitada = decisao.limitada;
        break;
      }
      const assinaturaAntes = assinaturaDasLinhas(origem);
      painel.scrollTop = decisao.rolarPara;
      passos++;
      await aguardarRenderizacao(origem, assinaturaAntes);
      atualizarFaixa();
    }
  } finally {
    const painel = painelDaOrigem(origem);
    if (painel !== null) painel.scrollTop = rolagemOriginal;
    await aguardar(40);
    if (sonda) desligarSonda();
    if (completa && !pararVarredura) {
      observarLinhasVisiveis(origem);
      definirCache(origem, concluirVarredura(cacheDe(origem), Date.now(), limitada));
    }
    varreduraEmCurso = false;
    pararVarredura = false;
    proximaVarreduraEm[origem] = Date.now() + INTERVALO_ENTRE_VARREDURAS_MS;
    atualizarFaixa();
  }
}

/**
 * O WhatsApp renderiza a janela com um passo de atraso: a janela mostrada é a da rolagem anterior. Por isso, no fim da lista,
 * duas rolagens pequenas (uma de 1 px antes do fim) deixam a última janela renderizada e lida.
 */
async function mostrarUltimaJanela(painel: HTMLElement, origem: Origem): Promise<void> {
  const fim = Math.max(0, painel.scrollHeight - painel.clientHeight);
  painel.scrollTop = Math.max(0, fim - 1);
  await aguardar(ESPERA_ENTRE_PASSOS_MS);
  painel.scrollTop = fim;
  await aguardar(ESPERA_ENTRE_PASSOS_MS);
  observarLinhasVisiveis(origem);
}

/** Abre a gaveta de arquivadas do WhatsApp (pelo botão da lista, que está escondido). Espera a gaveta aparecer. */
async function abrirArquivadasNoWhatsApp(): Promise<boolean> {
  if (gavetaArquivadasAberta()) return true;
  ligarSonda();
  try {
    if (!tocarBotaoArquivadasDaLista()) return false;
    return await aguardarAte(gavetaArquivadasAberta, LIMITE_ESPERA_GAVETA_MS);
  } finally {
    desligarSonda();
  }
}

/**
 * Botão Arquivadas. Abre a gaveta do WhatsApp escondida e a faixa passa a mostrar as arquivadas. De novo, volta às conversas
 * (fecha a gaveta com o botão de voltar dela).
 */
async function alternarArquivadas(): Promise<void> {
  if (ocupada) return;
  ocupada = true;
  try {
    await interromperVarredura();
    if (visaoArquivadas) {
      visaoArquivadas = false;
      fechandoGaveta = true;
      atualizarVisaoNaRaiz();
      atualizarFaixa();
      tocarVoltarArquivadas();
      await aguardarAte(() => !gavetaArquivadasAberta(), LIMITE_ESPERA_GAVETA_MS);
      fechandoGaveta = false;
    } else {
      // A visão vai para a raiz antes de a gaveta abrir: ela nasce escondida, sem piscar na tela.
      visaoArquivadas = true;
      atualizarVisaoNaRaiz();
      if (!(await abrirArquivadasNoWhatsApp())) visaoArquivadas = false;
    }
    atualizarVisaoNaRaiz();
    atualizarFaixa();
  } finally {
    ocupada = false;
  }
  agendarVarreduraSeNecessaria();
}

/**
 * Toque numa foto. Se a conversa está renderizada na lista, clica nela. Se não está, rola a lista até ela (com a sonda, na
 * principal; na gaveta de arquivadas, a rolagem já funciona). Só clica se o nome da linha bate com o da foto.
 */
async function tocarNaFaixa(indice: number): Promise<void> {
  if (ocupada) return;
  ocupada = true;
  try {
    await interromperVarredura();
    const origem = origemAtual();
    const alvo = cacheDe(origem).conversas.get(indice);
    if (alvo === undefined) return;
    if (origem === 'arquivadas' && !gavetaArquivadasAberta()) {
      if (!(await abrirArquivadasNoWhatsApp())) return;
    }
    const sonda = origem === 'principal';
    const painel = painelDaOrigem(origem);
    const rolagemOriginal = painel?.scrollTop ?? 0;
    if (sonda) ligarSonda();
    try {
      let decisao = decidirCliqueNaFaixa(alvo, linhasRenderizadas(origem));
      if (decisao.tipo === 'rolar') {
        await rolarAteLinha(origem, alvo.indice);
        decisao = decidirCliqueNaFaixa(alvo, linhasRenderizadas(origem));
      }
      if (decisao.tipo === 'linha') {
        const linha = linhaDeIndice(origem, decisao.indice);
        if (linha !== null) tocarNoElemento(celulaDaLinha(linha));
      } else {
        // A lista mudou desde a última leitura: a próxima varredura refaz o cache desta lista.
        definirCache(origem, { ...cacheDe(origem), desatualizada: true });
      }
    } finally {
      if (sonda) {
        const painelAgora = painelDaOrigem(origem);
        if (painelAgora !== null) painelAgora.scrollTop = rolagemOriginal;
        await aguardar(40);
        desligarSonda();
      }
    }
  } finally {
    ocupada = false;
  }
  atualizarFaixa();
  agendarVarreduraSeNecessaria();
}

/** Rola a lista até a posição, tentando também um pouco acima e abaixo, porque o ponto exato pode cair entre as janelas. */
async function rolarAteLinha(origem: Origem, indice: number): Promise<void> {
  const painel = painelDaOrigem(origem);
  if (painel === null || painel.clientHeight <= 0) return;
  const destino = rolagemParaLinha(indice, painel.clientHeight, painel.scrollHeight, DESLOCAMENTO_DA_LISTA);
  const metade = Math.floor(painel.clientHeight / 2);
  for (const ajuste of [0, -metade, metade]) {
    const assinaturaAntes = assinaturaDasLinhas(origem);
    painel.scrollTop = Math.max(0, destino + ajuste);
    await aguardarRenderizacao(origem, assinaturaAntes);
    if (linhaDeIndice(origem, indice) !== null) return;
  }
}
