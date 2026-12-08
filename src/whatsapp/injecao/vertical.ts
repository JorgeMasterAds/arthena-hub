import { ipcRenderer } from 'electron';
import { CANAIS_WHATSAPP } from '../canais-locais';
import { lerTituloContato } from '../leitura';
import { SELETORES } from '../seletores';
import { ATRIBUTO_ARTHENA, criarElemento, primeiroElemento, relogioDaPagina } from './dom';
import { desligarSonda } from './faixa-lista';
import { observarListaDeConversas, sincronizarFaixaDeFotos } from './faixa-fotos';
import { criarDebounce } from './observador';
import { ESTILO_PAGINA_VERTICAL, ESTILO_SEM_BARRAS_DE_ROLAGEM } from './estilos';
import {
  ATRIBUTO_BOTAO_VOLTAR,
  ATRIBUTO_COLUNA_VERTICAL,
  ATRIBUTO_GAVETA_VERTICAL,
  ATRIBUTO_MODO_VERTICAL,
  ATRIBUTO_TELA_VERTICAL,
  ROTULO_VOLTAR,
  VALOR_GAVETA_ABERTA,
  VALOR_MODO_VERTICAL,
  deveVoltarComEsc,
  ehModoVertical,
  gavetaVisivel,
  modoEstreitoEfetivo,
  proximaPedida,
  telaVisivel,
  type TelaVertical,
} from './vertical-regras';

/**
 * Modo app do WhatsApp (janela de até 900 px). A lista de conversas e a conversa aberta se alternam em tela cheia, ao lado
 * da coluna de ícones do WhatsApp, que continua visível. Sem conversa aberta, só a lista. A seta do cabeçalho e o Esc
 * voltam para a lista. O processo principal diz o modo; esta página marca as colunas e diz qual tela está na frente.
 * As regras puras estão em vertical-regras.ts.
 */

const ID_ESTILO_VERTICAL = 'arthena-modo-vertical';
const ID_ESTILO_SEM_BARRAS = 'arthena-sem-barras';
const NAMESPACE_SVG = 'http://www.w3.org/2000/svg';
/** Linhas da lista de conversas: clicar numa delas abre a conversa. */
const SELETOR_LINHAS = SELETORES.linhaDaLista.join(', ');
/** Diálogos e menus: o Esc deles vem antes do modo app. */
const SELETOR_DIALOGOS = '[role="dialog"], [role="menu"], [role="listbox"]';
/** De quanto em quanto tempo a página pede o modo ao Hub, além dos pedidos por tamanho e por aparição. */
const INTERVALO_PEDIDO_MODO_MS = 5000;

let modoVertical = false;
/** Tela que o usuário pediu (ver proximaPedida). */
let pedida: TelaVertical = 'conversa';
/** Tela que está na frente na última rodada. */
let telaAtual: TelaVertical = 'lista';
/** Título da conversa vista na última rodada: quando ele muda, outra conversa abriu. */
let tituloAnterior: string | null = null;
/** Refaz a marcação da página depois de um evento (clique, Esc ou seta). Vem de iniciarModoVertical. */
let refazer: () => void = () => undefined;

/** Estado da tela no modo app: a tela que está na frente e se há conversa aberta. */
export interface EstadoVertical {
  tela: TelaVertical;
  conversaAberta: boolean;
}

/** Liga o pedido do modo, o clique na lista e o Esc. Chamado uma vez pela injeção. */
export function iniciarModoVertical(aoMudar: () => void): void {
  refazer = aoMudar;
  ipcRenderer.on(CANAIS_WHATSAPP.modoLayout, (_evento, dados: unknown) => {
    definirModo(ehModoVertical(lerModo(dados)));
    aoMudar();
  });
  pedirModo(aoMudar);
  // O Hub manda o modo quando ele muda, mas a página de uma conta escondida pode perder esse aviso e voltar presa no modo de
  // antes. Por isso ela pede o modo de novo quando muda de tamanho, quando aparece e a cada poucos segundos.
  const reconsultar = criarDebounce(() => pedirModo(aoMudar), { atrasoMs: 120, tetoMs: 400, relogio: relogioDaPagina });
  window.addEventListener('resize', () => reconsultar.acionar());
  window.addEventListener('focus', () => reconsultar.acionar());
  document.addEventListener('visibilitychange', () => reconsultar.acionar());
  // Página escondida não pede a cada 5 s: ela pede de novo assim que aparece (visibilitychange, acima).
  window.setInterval(() => {
    if (!document.hidden) pedirModo(aoMudar);
  }, INTERVALO_PEDIDO_MODO_MS);
  // Clique numa linha da lista abre a conversa: a tela vai para a conversa, mesmo que ela já estivesse aberta.
  document.addEventListener(
    'click',
    (evento) => {
      if (!modoVertical) return;
      const alvo = evento.target;
      if (alvo instanceof Element && alvo.closest(SELETOR_LINHAS) !== null) {
        pedida = proximaPedida('linhaDaListaClicada');
        aoMudar();
      }
    },
    true
  );
  // Esc de verdade (tecla do usuário): volta da conversa para a lista, se nada estiver aberto por cima e o foco não
  // estiver num campo de texto. O Esc sintético que a seta manda para o WhatsApp não entra aqui.
  document.addEventListener(
    'keydown',
    (evento) => {
      if (!modoVertical || !evento.isTrusted || evento.key !== 'Escape') return;
      const pode = deveVoltarComEsc({
        tela: telaAtual,
        emCampoDeTexto: ehCampoDeTexto(document.activeElement),
        dialogoAberto: document.querySelector(SELETOR_DIALOGOS) !== null,
      });
      if (pode) voltar();
    },
    true
  );
}

/** O modo chega como texto (resposta do pedido) ou dentro de um objeto { modo } (evento do processo principal). */
function lerModo(dados: unknown): unknown {
  if (typeof dados === 'object' && dados !== null && 'modo' in dados) {
    return (dados as { modo: unknown }).modo;
  }
  return dados;
}

/** Pede o modo ao Hub e aplica a resposta. Se o canal falhar, o modo que já está valendo continua. */
function pedirModo(aoMudar: () => void): void {
  ipcRenderer
    .invoke(CANAIS_WHATSAPP.pedirModoLayout)
    .then((modo: unknown) => {
      definirModo(ehModoVertical(lerModo(modo)));
      aoMudar();
    })
    .catch(() => undefined);
}

function definirModo(ativo: boolean): void {
  if (ativo === modoVertical) return;
  modoVertical = ativo;
  pedida = proximaPedida('modoMudou');
}

/** Seta de volta ou Esc: pede a lista e manda um Esc para o WhatsApp soltar a conversa, se ele fizer isso. */
function voltar(): void {
  pedida = proximaPedida('voltarPedido');
  const destino = primeiroElemento(['#main', '#app']) ?? document.body;
  destino.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
  refazer();
}

/** Há conversa aberta? A conversa aberta tem o cabeçalho na coluna dela (#main). Sem conversa, a página mostra a tela inicial. */
function haConversaAberta(): boolean {
  return primeiroElemento([SELETORES.painelDaConversa]) !== null;
}

function ehCampoDeTexto(elemento: Element | null): boolean {
  if (!(elemento instanceof HTMLElement)) return false;
  return elemento.isContentEditable || elemento instanceof HTMLInputElement || elemento instanceof HTMLTextAreaElement;
}

/**
 * Marca a página para o modo app e diz a tela que está na frente. Roda a cada rodada de mudanças da página, então
 * acompanha a conversa que abre e fecha. Fora do modo app, tira as marcas e devolve null.
 */
export function sincronizarModoVertical(): EstadoVertical | null {
  if (document.body === null) return null;
  garantirEstiloSemBarras();
  const raiz = document.documentElement;
  // O modo app vale só com a página até 900 px (ver modoEstreitoEfetivo). Fora disso, nada do modo estreito fica na página.
  if (!modoEstreitoEfetivo(modoVertical, window.innerWidth)) {
    raiz.removeAttribute(ATRIBUTO_MODO_VERTICAL);
    raiz.removeAttribute(ATRIBUTO_TELA_VERTICAL);
    raiz.removeAttribute(ATRIBUTO_GAVETA_VERTICAL);
    desligarSonda();
    removerEstilo();
    limparColunas();
    removerBotaoVoltar();
    sincronizarFaixaDeFotos(false, 'lista', null);
    telaAtual = 'lista';
    return null;
  }
  garantirEstilo();
  raiz.setAttribute(ATRIBUTO_MODO_VERTICAL, VALOR_MODO_VERTICAL);
  const conversaAberta = haConversaAberta();
  if (!conversaAberta) {
    if (tituloAnterior !== null) pedida = proximaPedida('conversaFechada');
    tituloAnterior = null;
  } else {
    const titulo = lerTituloContato();
    if (titulo !== null) {
      if (titulo !== tituloAnterior) pedida = proximaPedida('conversaTrocada');
      tituloAnterior = titulo;
    }
  }
  telaAtual = telaVisivel(conversaAberta, pedida);
  raiz.setAttribute(ATRIBUTO_TELA_VERTICAL, telaAtual);
  definirGaveta(raiz, gavetaVisivel(telaAtual, larguraDaGaveta()));
  marcarColunas();
  if (conversaAberta) garantirBotaoVoltar();
  else removerBotaoVoltar();
  sincronizarFaixaDeFotos(true, telaAtual, conversaAberta ? lerTituloContato() : null);
  observarListaDeConversas(() => sincronizarModoVertical());
  return { tela: telaAtual, conversaAberta };
}

/** Tira a folha do modo app quando o layout é o largo: nenhuma regra estreita fica na página. */
function removerEstilo(): void {
  document.getElementById(ID_ESTILO_VERTICAL)?.remove();
}

/** Folha de estilo da página (fora do Shadow DOM), uma só, com as regras do modo app. */
function garantirEstilo(): void {
  if (document.getElementById(ID_ESTILO_VERTICAL) !== null) return;
  const estilo = criarElemento('style', { texto: ESTILO_PAGINA_VERTICAL, atributos: { id: ID_ESTILO_VERTICAL } });
  (document.head ?? document.documentElement).appendChild(estilo);
}

/**
 * Folha sem barras de rolagem, em todas as telas e modos (não depende do modo app). A rolagem continua pela roda e pelo toque.
 */
function garantirEstiloSemBarras(): void {
  if (document.getElementById(ID_ESTILO_SEM_BARRAS) !== null) return;
  const estilo = criarElemento('style', { texto: ESTILO_SEM_BARRAS_DE_ROLAGEM, atributos: { id: ID_ESTILO_SEM_BARRAS } });
  (document.head ?? document.documentElement).appendChild(estilo);
}

/** Liga ou desliga a marca da gaveta aberta na raiz. Só mexe no atributo quando ele muda, para não gerar mutações à toa. */
function definirGaveta(raiz: HTMLElement, aberta: boolean): void {
  const marcada = raiz.getAttribute(ATRIBUTO_GAVETA_VERTICAL) === VALOR_GAVETA_ABERTA;
  if (aberta && !marcada) raiz.setAttribute(ATRIBUTO_GAVETA_VERTICAL, VALOR_GAVETA_ABERTA);
  else if (!aberta && marcada) raiz.removeAttribute(ATRIBUTO_GAVETA_VERTICAL);
}

/** Largura, em pixels, da gaveta do painel de dados do contato. Zero quando não há gaveta ou ela está fechada. */
function larguraDaGaveta(): number {
  const gaveta = primeiroElemento(SELETORES.gavetaDoContato);
  return gaveta === null ? 0 : gaveta.getBoundingClientRect().width;
}

/** Seta de voltar dentro do cabeçalho da conversa. Some sozinha fora da tela de conversa (regra de CSS). */
function garantirBotaoVoltar(): void {
  const cabecalho = primeiroElemento([SELETORES.cabecalhoConversa]);
  if (cabecalho === null || cabecalho.querySelector(`[${ATRIBUTO_BOTAO_VOLTAR}]`) !== null) return;
  const botao = criarElemento('button', {
    atributos: {
      type: 'button',
      'aria-label': ROTULO_VOLTAR,
      title: ROTULO_VOLTAR,
      [ATRIBUTO_BOTAO_VOLTAR]: '',
      [ATRIBUTO_ARTHENA]: 'voltar',
    },
  });
  botao.appendChild(criarSetaVoltar());
  botao.addEventListener('click', (evento) => {
    evento.stopPropagation();
    voltar();
  });
  cabecalho.insertBefore(botao, cabecalho.firstChild);
}

function criarSetaVoltar(): SVGSVGElement {
  const svg = document.createElementNS(NAMESPACE_SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '24');
  svg.setAttribute('height', '24');
  svg.setAttribute('aria-hidden', 'true');
  const seta = document.createElementNS(NAMESPACE_SVG, 'path');
  seta.setAttribute('d', 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z');
  seta.setAttribute('fill', 'currentColor');
  svg.appendChild(seta);
  return svg;
}

function removerBotaoVoltar(): void {
  for (const botao of Array.from(document.querySelectorAll(`[${ATRIBUTO_BOTAO_VOLTAR}]`))) {
    botao.remove();
  }
}

function limparColunas(): void {
  for (const marcada of Array.from(document.querySelectorAll(`[${ATRIBUTO_COLUNA_VERTICAL}]`))) {
    marcada.removeAttribute(ATRIBUTO_COLUNA_VERTICAL);
  }
}

/**
 * Marca as três colunas da página: a da barra de ícones (continua visível), a da lista e a da conversa (ou a do painel de
 * boas-vindas, sem conversa). A linha é o ancestral comum da lista e da barra. As demais colunas (gavetas, avisos) não
 * recebem marca e ficam como o WhatsApp deixou. Se a conversa estiver dentro da coluna da lista, não dá para separar as
 * telas: a página fica como está.
 */
function marcarColunas(): void {
  limparColunas();
  const lista = primeiroElemento([SELETORES.listaDeConversas]);
  const navegacao = primeiroElemento(SELETORES.barraDeIcones);
  if (lista === null || navegacao === null) return;
  const linha = ancestralComum(lista, navegacao);
  if (linha === null || linha === document.body || linha === document.documentElement) return;
  const colunaLista = filhoQueContem(linha, lista);
  const colunaNavegacao = filhoQueContem(linha, navegacao);
  if (colunaLista === null || colunaNavegacao === null || colunaLista === colunaNavegacao) return;
  const conversa = primeiroElemento(SELETORES.colunaDaConversa);
  if (conversa !== null && colunaLista.contains(conversa)) return;
  const colunaConversa = conversa === null ? null : filhoQueContem(linha, conversa);
  colunaNavegacao.setAttribute(ATRIBUTO_COLUNA_VERTICAL, 'navegacao');
  colunaLista.setAttribute(ATRIBUTO_COLUNA_VERTICAL, 'lista');
  if (colunaConversa !== null && colunaConversa !== colunaLista && colunaConversa !== colunaNavegacao) {
    colunaConversa.setAttribute(ATRIBUTO_COLUNA_VERTICAL, 'conversa');
  }
}

/** Primeiro ancestral (ou o próprio elemento) que contém o outro. Null se não houver. */
function ancestralComum(a: Element, b: Element): Element | null {
  let atual: Element | null = a;
  while (atual !== null && !atual.contains(b)) {
    atual = atual.parentElement;
  }
  return atual;
}

/** Filho direto de `pai` que contém `no`. Null se `no` não estiver dentro de `pai`. */
function filhoQueContem(pai: Element, no: Element): Element | null {
  let atual: Element | null = no;
  while (atual !== null && atual.parentElement !== pai) {
    atual = atual.parentElement;
  }
  return atual;
}
