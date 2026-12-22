import type { AcaoDaPagina } from '../../core/tipos';
import { ITENS_CABECALHO, type ItemMenuAcoes, ROTULO_BOTAO_LEMBRAR, ROTULO_MENU_CABECALHO } from './conteudo';
import { criarElemento } from './dom';
import { svgMarcaAz } from './monograma';

/** Botão redondo com o monograma Az. Só o SVG fixo entra no HTML: nenhum dado da página. */
export function montarBotaoMarca(rotulo: string, classe: string, idUnico: string): HTMLButtonElement {
  const botao = criarElemento('button', {
    classe,
    atributos: { type: 'button', 'aria-label': rotulo, title: rotulo, 'aria-haspopup': 'menu' },
  });
  botao.innerHTML = svgMarcaAz(idUnico);
  return botao;
}

/** Ícone de relógio do botão Lembrar: traço fixo, sem nenhum dado da página. */
const SVG_RELOGIO =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

/** Botão de relógio do cabeçalho: abre o menu "Lembrar desta conversa". Só o SVG fixo entra no HTML. */
export function montarBotaoLembrar(): HTMLButtonElement {
  const botao = criarElemento('button', {
    classe: 'botao-lembrar',
    atributos: {
      type: 'button',
      'aria-label': ROTULO_BOTAO_LEMBRAR,
      title: ROTULO_BOTAO_LEMBRAR,
      'aria-haspopup': 'menu',
    },
  });
  botao.innerHTML = SVG_RELOGIO;
  return botao;
}

/** Chip com a etapa do lead. O texto entra como texto (nunca como HTML). */
export function montarChip(etapa: string): HTMLSpanElement {
  return criarElemento('span', { classe: 'chip', texto: etapa, atributos: { title: etapa } });
}

/** Chip "Sem resposta há ...", no tom âmbar do chip da etapa. Classe própria: o chip da etapa é achado por `.chip`. */
export function montarChipFaltaResposta(rotulo: string): HTMLSpanElement {
  return criarElemento('span', { classe: 'chip-falta', texto: rotulo, atributos: { title: rotulo } });
}

/**
 * Chip "Nota: ..." do cabeçalho, com a prévia da primeira linha da nota. É um botão, para funcionar com o teclado; o clique
 * é tratado pelo orquestrador (abre a aba Notas). O texto entra como texto; o title leva a primeira linha inteira.
 */
export function montarChipNota(previa: string, linha: string): HTMLButtonElement {
  return criarElemento('button', {
    classe: 'chip-nota',
    texto: `Nota: ${previa}`,
    atributos: { type: 'button', title: linha },
  });
}

/**
 * Menu de um botão do cabeçalho: uma linha por ação, na ordem da lista (as ações do Az por padrão).
 * aoEscolher recebe só a ação; o restante vem de fora.
 */
export function montarMenuAcoes(
  aoEscolher: (acao: AcaoDaPagina) => void,
  itens: readonly ItemMenuAcoes[] = ITENS_CABECALHO,
  rotulo = ROTULO_MENU_CABECALHO
): HTMLElement {
  const menu = criarElemento('div', {
    classe: 'menu',
    atributos: { role: 'menu', 'aria-label': rotulo },
  });
  for (const item of itens) {
    const botao = criarElemento('button', {
      classe: 'item',
      texto: item.rotulo,
      atributos: { type: 'button', role: 'menuitem' },
    });
    botao.addEventListener('click', (evento) => {
      evento.stopPropagation();
      aoEscolher(item.acao);
    });
    menu.appendChild(botao);
  }
  return menu;
}
