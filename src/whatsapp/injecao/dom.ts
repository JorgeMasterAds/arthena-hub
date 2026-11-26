import type { NoPagina } from './arvore';
import type { Retangulo } from './geometria';
import type { RelogioDebounce } from './observador';

/** Atributo que marca tudo o que a Arthena Hub injeta na página. O valor diz o papel do elemento. */
export const ATRIBUTO_ARTHENA = 'data-arthena';

/** Retângulo do elemento na janela, no formato usado pelas funções de geometria. */
export function retanguloDe(elemento: Element): Retangulo {
  const caixa = elemento.getBoundingClientRect();
  return { x: caixa.left, y: caixa.top, largura: caixa.width, altura: caixa.height };
}

/** Elementos que casam com o seletor dentro da raiz. Seletor inválido vira lista vazia, sem lançar erro. */
export function elementosDe(raiz: ParentNode, seletor: string): Element[] {
  try {
    return Array.from(raiz.querySelectorAll(seletor));
  } catch {
    return [];
  }
}

/** Elementos de todos os seletores da página, sem repetir. */
export function coletarElementos(seletores: readonly string[]): Element[] {
  const achados = new Set<Element>();
  for (const seletor of seletores) {
    for (const elemento of elementosDe(document, seletor)) {
      achados.add(elemento);
    }
  }
  return Array.from(achados);
}

/** Primeiro elemento da página que casa com algum seletor, na ordem da lista. */
export function primeiroElemento(seletores: readonly string[]): Element | null {
  for (const seletor of seletores) {
    const achado = elementosDe(document, seletor)[0];
    if (achado !== undefined) {
      return achado;
    }
  }
  return null;
}

/** Adapta um elemento da página à forma NoPagina. Não guarda estado além da referência ao elemento. */
export function adaptarElemento(elemento: Element): NoPagina {
  return {
    caixa: () => retanguloDe(elemento),
    atributo: (nome) => elemento.getAttribute(nome),
    texto: () => elemento.textContent ?? '',
    procurar: (seletor) => elementosDe(elemento, seletor).map(adaptarElemento),
    corresponde: (seletor) => {
      try {
        return elemento.matches(seletor);
      } catch {
        return false;
      }
    },
    pai: () => (elemento.parentElement === null ? null : adaptarElemento(elemento.parentElement)),
  };
}

/** Cria um elemento. Usado só com valores fixos ou já validados; nenhum dado da página entra direto. */
export function criarElemento<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opcoes: { classe?: string; texto?: string; atributos?: Record<string, string> } = {}
): HTMLElementTagNameMap[K] {
  const elemento = document.createElement(tag);
  if (opcoes.classe !== undefined) {
    elemento.className = opcoes.classe;
  }
  if (opcoes.texto !== undefined) {
    elemento.textContent = opcoes.texto;
  }
  for (const [nome, valor] of Object.entries(opcoes.atributos ?? {})) {
    elemento.setAttribute(nome, valor);
  }
  return elemento;
}

/**
 * Anfitrião com Shadow DOM aberto. O estilo inline zera a herança do CSS da página; a folha interna define
 * o visual. Devolve a raiz para montar os componentes dentro dela.
 */
export function criarAnfitriao(
  papel: string,
  estiloInline: string,
  folha: string
): { anfitriao: HTMLElement; raiz: ShadowRoot } {
  const anfitriao = criarElemento('div', { atributos: { [ATRIBUTO_ARTHENA]: papel } });
  anfitriao.style.cssText = estiloInline;
  const raiz = anfitriao.attachShadow({ mode: 'open' });
  raiz.appendChild(criarElemento('style', { texto: folha }));
  return { anfitriao, raiz };
}

/** Relógio da página para o debounce da reinjeção. */
export const relogioDaPagina: RelogioDebounce = {
  agendar: (executar, atrasoMs) => window.setTimeout(executar, atrasoMs),
  cancelar: (identificador) => window.clearTimeout(identificador as number),
  agora: () => Date.now(),
};
