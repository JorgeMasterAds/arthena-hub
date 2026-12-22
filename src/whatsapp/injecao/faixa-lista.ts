/**
 * Leitura e rolagem da lista do WhatsApp para a faixa de fotos. Tudo acontece na página: nada é enviado, e a leitura não abre
 * conversa. A varredura usa a sonda: a lista escondida (modo estreito, com a conversa aberta) ganha layout invisível, para o
 * WhatsApp renderizar as linhas ao rolar. As regras puras estão em faixa-fotos-regras.ts.
 */
import { SELETORES } from '../seletores';
import { indiceDeEstilo, type ConversaIndexada, type LinhaRenderizada } from './faixa-fotos-regras';

/** Onde a lista está: a principal (todas as conversas) ou a gaveta de arquivadas do WhatsApp. */
export type Origem = 'principal' | 'arquivadas';

/** Marca na raiz enquanto a sonda deixa a lista escondida com layout. Quem liga e desliga é esta página (ver estilos.ts). */
const ATRIBUTO_SONDA = 'data-arthena-sonda';
const SELETOR_LINHAS_PRINCIPAIS = '#pane-side [role="row"][data-testid^="list-item-"]';
const SELETOR_LISTA_PRINCIPAL = '#pane-side';
const SELETOR_BOTAO_ARQUIVADAS_DA_LISTA = '[data-testid="chatlist-panel-archived-button"]';
const SELETOR_GAVETA_ARQUIVADAS = '[data-testid="archived-drawer"]';
const SELETOR_LISTA_ARQUIVADAS = '[data-testid="archived-chatlist"]';
const SELETOR_LINHAS_ARQUIVADAS = '[data-testid="archived-chatlist"] [data-testid^="list-item-"]';
const SELETOR_CELULA = '[data-testid="cell-frame-container"]';
/** Distância entre o topo da área de rolagem da lista principal e a primeira linha (a grade começa abaixo do botão). */
export const DESLOCAMENTO_DA_LISTA = 56;

/** A gaveta de arquivadas está aberta na página agora. */
export function gavetaArquivadasAberta(): boolean {
  return document.querySelector(SELETOR_GAVETA_ARQUIVADAS) !== null;
}

/** Linhas renderizadas da origem, na ordem em que estão no DOM. */
export function linhasDaOrigem(origem: Origem): HTMLElement[] {
  const seletor = origem === 'principal' ? SELETOR_LINHAS_PRINCIPAIS : SELETOR_LINHAS_ARQUIVADAS;
  return Array.from(document.querySelectorAll<HTMLElement>(seletor));
}

/** Elemento que rola a lista da origem. Nulo quando a lista não está na página. */
export function painelDaOrigem(origem: Origem): HTMLElement | null {
  if (origem === 'principal') return document.querySelector<HTMLElement>(SELETOR_LISTA_PRINCIPAL);
  const lista = document.querySelector<HTMLElement>(SELETOR_LISTA_ARQUIVADAS);
  let atual: HTMLElement | null = lista;
  while (atual !== null && atual !== document.body) {
    if (atual.scrollHeight > atual.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(atual).overflowY)) {
      return atual;
    }
    atual = atual.parentElement;
  }
  return null;
}

/** Total de conversas que a lista principal informa (aria-rowcount da grade). Nulo quando não informa. */
export function totalDaListaPrincipal(): number | null {
  const grade = document.querySelector('#pane-side [role="grid"]');
  const valor = grade?.getAttribute('aria-rowcount');
  if (valor === null || valor === undefined) return null;
  const numero = Number(valor);
  return Number.isInteger(numero) && numero >= 0 ? numero : null;
}

/** Posição da linha na lista, pelo estilo dela. Nulo quando a linha não diz a posição. */
export function indiceDaLinha(linha: Element): number | null {
  return indiceDeEstilo(linha.getAttribute('style'));
}

/** Lê uma linha da lista: posição, nome, foto e não lidas. Nulo quando a linha não tem posição ou nome. */
export function lerLinha(linha: HTMLElement): ConversaIndexada | null {
  const indice = indiceDaLinha(linha);
  const titulo = lerTitulo(linha);
  if (indice === null || titulo === null) return null;
  return { indice, titulo, urlFoto: lerFoto(linha), naoLidas: lerNaoLidas(linha) };
}

/** Linhas renderizadas da origem, com a posição e o nome de cada uma. Só o que a faixa compara ao tocar. */
export function linhasRenderizadas(origem: Origem): LinhaRenderizada[] {
  const achadas: LinhaRenderizada[] = [];
  for (const linha of linhasDaOrigem(origem)) {
    const indice = indiceDaLinha(linha);
    const titulo = lerTitulo(linha);
    if (indice !== null && titulo !== null) achadas.push({ indice, titulo });
  }
  return achadas;
}

/** Linha renderizada com a posição dada, ou nula se ela não está renderizada agora. */
export function linhaDeIndice(origem: Origem, indice: number): HTMLElement | null {
  return linhasDaOrigem(origem).find((linha) => indiceDaLinha(linha) === indice) ?? null;
}

/** Assinatura das posições renderizadas: muda quando o WhatsApp renderiza outra janela da lista. */
export function assinaturaDasLinhas(origem: Origem): string {
  return linhasDaOrigem(origem)
    .map((linha) => indiceDaLinha(linha) ?? '-')
    .join(',');
}

/** Elemento que recebe o clique da linha: a célula dentro dela (é ali que o WhatsApp escuta), ou a própria linha. */
export function celulaDaLinha(linha: HTMLElement): HTMLElement {
  return linha.querySelector<HTMLElement>(SELETOR_CELULA) ?? linha;
}

/**
 * Sequência de mouse completa no elemento: o WhatsApp abre a conversa no mousedown e no mouseup, e um click solto não basta.
 * Igual ao toque numa linha: a página troca a conversa, e nada é enviado.
 */
export function tocarNoElemento(elemento: HTMLElement): void {
  const base = { bubbles: true, cancelable: true, view: window, button: 0 };
  const ponteiro = { pointerId: 1, pointerType: 'mouse', isPrimary: true };
  elemento.dispatchEvent(new PointerEvent('pointerdown', { ...base, ...ponteiro, buttons: 1 }));
  elemento.dispatchEvent(new MouseEvent('mousedown', { ...base, buttons: 1 }));
  elemento.dispatchEvent(new PointerEvent('pointerup', { ...base, ...ponteiro, buttons: 0 }));
  elemento.dispatchEvent(new MouseEvent('mouseup', { ...base, buttons: 0 }));
  elemento.dispatchEvent(new MouseEvent('click', { ...base, buttons: 0 }));
}

/** Toca o botão Arquivadas da lista principal (ele pode estar escondido). Falso quando o botão não existe. */
export function tocarBotaoArquivadasDaLista(): boolean {
  const botao = document.querySelector<HTMLElement>(SELETOR_BOTAO_ARQUIVADAS_DA_LISTA);
  if (botao === null) return false;
  tocarNoElemento(botao);
  return true;
}

/** Toca o botão de voltar da gaveta de arquivadas (o primeiro botão fora da lista). Falso quando a gaveta não está aberta. */
export function tocarVoltarArquivadas(): boolean {
  const gaveta = document.querySelector(SELETOR_GAVETA_ARQUIVADAS);
  if (gaveta === null) return false;
  const voltar = Array.from(gaveta.querySelectorAll<HTMLElement>('button')).find(
    (botao) => botao.closest(SELETOR_LISTA_ARQUIVADAS) === null,
  );
  if (voltar === undefined) return false;
  tocarNoElemento(voltar);
  return true;
}

/** Liga a sonda: a lista principal ganha layout invisível (ver estilos.ts), para rolar e ler as linhas escondidas. */
export function ligarSonda(): void {
  document.documentElement.setAttribute(ATRIBUTO_SONDA, 'sim');
}

/** Desliga a sonda: a lista volta a ficar escondida. */
export function desligarSonda(): void {
  document.documentElement.removeAttribute(ATRIBUTO_SONDA);
}

/** Espera o tempo dado, em milissegundos. */
export function aguardar(ms: number): Promise<void> {
  return new Promise((resolver) => window.setTimeout(resolver, ms));
}

/** Espera o próximo quadro de pintura da página. */
export function aguardarQuadro(): Promise<void> {
  return new Promise((resolver) => window.requestAnimationFrame(() => resolver()));
}

/** Espera até a condição virar verdadeira, por no máximo o tempo dado. Devolve se a condição virou. */
export async function aguardarAte(condicao: () => boolean, limiteMs: number): Promise<boolean> {
  const fim = Date.now() + limiteMs;
  while (Date.now() < fim) {
    if (condicao()) return true;
    await aguardar(40);
  }
  return condicao();
}

/** Nome da conversa: o atributo title do primeiro elemento de nome da linha. Só esse atributo é lido, nunca o texto. */
function lerTitulo(linha: Element): string | null {
  for (const seletor of SELETORES.tituloDaLinha) {
    const titulo = linha.querySelector(seletor)?.getAttribute('title') ?? null;
    if (titulo !== null && titulo.trim() !== '') return titulo.trim();
  }
  return null;
}

/** Foto de perfil da linha: a primeira imagem que não é um dado embutido (ícones de estado e emoji são embutidos). */
function lerFoto(linha: Element): string | null {
  for (const imagem of Array.from(linha.querySelectorAll('img'))) {
    const endereco = imagem.getAttribute('src');
    if (endereco !== null && endereco !== '' && !endereco.startsWith('data:')) return endereco;
  }
  return null;
}

/** Número de mensagens não lidas da linha, pela marca de não lidas. Zero quando a linha não tem a marca. */
function lerNaoLidas(linha: Element): number {
  for (const marca of Array.from(linha.querySelectorAll('[data-testid], [aria-label]'))) {
    const rotulo = `${marca.getAttribute('data-testid') ?? ''} ${marca.getAttribute('aria-label') ?? ''}`;
    if (!/unread|n[aã]o\s*lid/i.test(rotulo)) continue;
    const numero = /\d+/.exec(marca.textContent ?? '') ?? /\d+/.exec(marca.getAttribute('aria-label') ?? '');
    return numero === null ? 0 : Number(numero[0]);
  }
  return 0;
}
