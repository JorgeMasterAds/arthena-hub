import type { Ponto, Retangulo } from './geometria';
import { areaDoRetangulo, distanciaAteRetangulo } from './geometria';

/**
 * Visão mínima de um elemento da página. O DOM real entra por adaptarElemento (dom.ts); os testes usam
 * objetos com a mesma forma. Assim as regras de escolha ficam testáveis sem navegador.
 */
export interface NoPagina {
  caixa(): Retangulo | null;
  atributo(nome: string): string | null;
  texto(): string;
  procurar(seletor: string): NoPagina[];
  corresponde(seletor: string): boolean;
  pai(): NoPagina | null;
}

/** Distância máxima, em pixels, entre o cursor e a linha para a linha ser escolhida. */
export const DISTANCIA_MAXIMA_LINHA_PX = 24;

/**
 * Linha da lista de conversas mais próxima do ponto.
 * Uma linha que contém o ponto vence. Entre linhas que contêm o ponto (caso aninhado), vence a de menor área.
 * Sem linha que contenha o ponto, vence a mais próxima, desde que esteja dentro de DISTANCIA_MAXIMA_LINHA_PX.
 * Devolve null quando nenhuma linha atende.
 */
export function linhaMaisProxima(ponto: Ponto, linhas: readonly NoPagina[]): NoPagina | null {
  let escolhida: NoPagina | null = null;
  let distanciaEscolhida = Number.POSITIVE_INFINITY;
  let areaEscolhida = Number.POSITIVE_INFINITY;
  for (const linha of linhas) {
    const caixa = linha.caixa();
    if (caixa === null) {
      continue;
    }
    const distancia = distanciaAteRetangulo(ponto, caixa);
    if (distancia > DISTANCIA_MAXIMA_LINHA_PX) {
      continue;
    }
    const area = areaDoRetangulo(caixa);
    if (distancia < distanciaEscolhida || (distancia === distanciaEscolhida && area < areaEscolhida)) {
      escolhida = linha;
      distanciaEscolhida = distancia;
      areaEscolhida = area;
    }
  }
  return escolhida;
}

/**
 * O próprio alvo ou o ancestral mais próximo que casa com algum dos seletores. Equivale ao "closest" do DOM,
 * mas funciona com qualquer árvore que siga NoPagina. Null se nada casar até a raiz.
 */
export function ancestralQueCasa(alvo: NoPagina | null, seletores: readonly string[]): NoPagina | null {
  let atual = alvo;
  while (atual !== null) {
    const no: NoPagina = atual;
    if (seletores.some((seletor) => no.corresponde(seletor))) {
      return no;
    }
    atual = no.pai();
  }
  return null;
}

/** Atributo do próprio nó ou, se vazio, do primeiro descendente que o tiver, na ordem dos seletores. */
export function atributoDoNoOuDescendente(no: NoPagina, nome: string, seletores: readonly string[]): string | null {
  const proprio = no.atributo(nome);
  if (proprio !== null && proprio !== '') {
    return proprio;
  }
  for (const seletor of seletores) {
    for (const achado of no.procurar(seletor)) {
      const valor = achado.atributo(nome);
      if (valor !== null && valor !== '') {
        return valor;
      }
    }
  }
  return null;
}

/** Textos dos descendentes que casam com o seletor, na ordem da página, sem vazios e unidos por quebra de linha. */
export function textoDosDescendentes(no: NoPagina, seletor: string): string {
  return no
    .procurar(seletor)
    .map((achado) => achado.texto().trim())
    .filter((texto) => texto !== '')
    .join('\n');
}
