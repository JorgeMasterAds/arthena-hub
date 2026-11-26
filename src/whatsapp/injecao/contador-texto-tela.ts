import { SELETORES } from '../seletores';
import { criarElemento, primeiroElemento } from './dom';
import { contarTexto, lerPartesDaCaixa, rotuloContador } from './contador-texto';
import type { RotuloContador } from './contador-texto';

/**
 * Chip com as palavras e os caracteres da caixa de texto do WhatsApp. Só lê a caixa: nunca escreve nela, nunca envia
 * nada e não recebe clique (pointer-events: none). Um chip só por página, dentro da camada de menus (orquestrador.ts).
 * As regras de contagem ficam em contador-texto.ts.
 */

const CLASSE_CHIP = 'contador-texto';
const CLASSE_AVISO = 'contador-texto-aviso';
/** Folga entre a borda direita do chip e a da caixa, e entre a base do chip e o topo da caixa. */
const FOLGA_DA_DIREITA_PX = 8;
const FOLGA_DO_TOPO_PX = 6;

let obterCamada: (() => ShadowRoot) | null = null;
let chip: HTMLElement | null = null;
/** Caixa que os observadores acompanham. Quando a conversa troca a caixa, os observadores são trocados junto. */
let caixaObservada: Element | null = null;
let observadorDeTexto: MutationObserver | null = null;
let observadorDeTamanho: ResizeObserver | null = null;

/** Liga o contador. Chamado uma vez, com a página pronta. `camada` devolve a camada de menus (camadaDeMenus). */
export function iniciarContadorTexto(camada: () => ShadowRoot): void {
  obterCamada = camada;
  // Digitação: o evento input na captura chega antes da próxima passada de mudanças da página.
  document.addEventListener('input', atualizarContadorTexto, true);
  window.addEventListener('resize', atualizarContadorTexto);
  atualizarContadorTexto();
}

/**
 * Recalcula o chip. Sem caixa, com a caixa escondida ou sem texto, o chip some. Chamado pelo orquestrador a cada passada
 * de mudanças da página e pelos ouvintes de digitação, de mudança de texto e de tamanho.
 */
export function atualizarContadorTexto(): void {
  const camada = obterCamada;
  if (camada === null) {
    return;
  }
  try {
    const caixa = primeiroElemento(SELETORES.caixaDeTexto);
    if (caixa !== caixaObservada) {
      acompanharCaixa(caixa);
    }
    if (!(caixa instanceof HTMLElement) || !temTamanho(caixa)) {
      esconder();
      return;
    }
    const contagem = contarTexto(lerPartesDaCaixa(caixa));
    if (contagem.caracteres === 0) {
      esconder();
      return;
    }
    mostrar(camada(), rotuloContador(contagem), caixa);
  } catch {
    // A página mudou de estrutura: o chip some até a próxima passada.
    esconder();
  }
}

/** Acompanha a caixa atual pelo texto (MutationObserver) e pelo tamanho (ResizeObserver). Se a caixa mudou, troca os dois. */
function acompanharCaixa(caixa: Element | null): void {
  observadorDeTexto?.disconnect();
  observadorDeTamanho?.disconnect();
  caixaObservada = caixa;
  if (caixa === null) {
    return;
  }
  if (observadorDeTexto === null) {
    observadorDeTexto = new MutationObserver(atualizarContadorTexto);
  }
  observadorDeTexto.observe(caixa, { childList: true, characterData: true, subtree: true });
  if (observadorDeTamanho === null) {
    observadorDeTamanho = new ResizeObserver(atualizarContadorTexto);
  }
  observadorDeTamanho.observe(caixa);
}

function temTamanho(elemento: Element): boolean {
  const area = elemento.getBoundingClientRect();
  return area.width > 0 && area.height > 0;
}

/** Mostra o chip com o rótulo, junto da caixa. Cria o chip na primeira vez e o devolve à camada se ela foi refeita. */
function mostrar(camada: ShadowRoot, rotulo: RotuloContador, caixa: HTMLElement): void {
  if (chip === null) {
    chip = criarElemento('div', { classe: CLASSE_CHIP });
  }
  // textContent: o texto vem da página (contagem), nunca vira HTML.
  chip.textContent = rotulo.texto;
  chip.classList.toggle(CLASSE_AVISO, rotulo.aviso);
  if (!chip.isConnected) {
    camada.appendChild(chip);
  }
  posicionar(chip, caixa);
}

/** Tira o chip da página. Sem chip, não faz nada. */
function esconder(): void {
  chip?.remove();
}

/** Põe o chip logo acima do canto direito da caixa, pela posição atual dela. A caixa e a barra de botões não mudam. */
function posicionar(elementoDoChip: HTMLElement, caixa: Element): void {
  const area = caixa.getBoundingClientRect();
  const janela = document.documentElement;
  elementoDoChip.style.right = `${janela.clientWidth - area.right + FOLGA_DA_DIREITA_PX}px`;
  elementoDoChip.style.bottom = `${janela.clientHeight - area.top + FOLGA_DO_TOPO_PX}px`;
}
