/**
 * Menu de botão direito sobre a página de uma conta do Arthena Hub, no estilo de navegador. Função pura, sem Electron:
 * o processo principal (janelas.ts) monta o menu nativo a partir desta lista. Testada em tests/unitarios.
 */
import { enderecoExterno, navegacaoPermitida } from './navegacao';

/** O que o clique sobre a página informa: o evento context-menu do Electron, reduzido ao que o menu usa. */
export interface DadosDoMenuDaPagina {
  /** Endereço do link sob o cursor. Vazio ou ausente quando não há link. */
  linkURL?: string;
  /** Campo de texto editável sob o cursor (caixa de mensagem, campo de busca etc.). */
  isEditable: boolean;
  /** Texto selecionado sob o cursor. */
  selectionText?: string;
  /** A aba pode voltar no histórico. */
  podeVoltar: boolean;
  /** A aba pode avançar no histórico. */
  podeAvancar: boolean;
  /** A conta ainda tem vaga para mais uma aba (limite em abas.ts). */
  podeAbrirNovaAba: boolean;
}

/** Um item do menu. O tipo diz a ação que o processo principal liga; o rótulo é o texto da tela. */
export type ItemDoMenuDaPagina =
  | { tipo: 'abrir-link-em-nova-aba'; url: string; habilitado: boolean; rotulo: string }
  | { tipo: 'abrir-link-no-navegador'; url: string; rotulo: string }
  | { tipo: 'recortar' | 'copiar' | 'colar' | 'selecionar-tudo' | 'recarregar'; rotulo: string }
  | { tipo: 'voltar' | 'avancar'; habilitado: boolean; rotulo: string }
  | { tipo: 'separador' };

/**
 * Itens do menu em três grupos: link, edição ou cópia do texto, e voltar / avançar / recarregar.
 * O separador entra só entre grupos que têm itens: o menu nunca começa nem termina com separador.
 */
export function itensDoMenuDaPagina(dados: DadosDoMenuDaPagina): ItemDoMenuDaPagina[] {
  const url = dados.linkURL ?? '';
  const grupoDoLink: ItemDoMenuDaPagina[] = [];
  if (navegacaoPermitida(url)) {
    grupoDoLink.push({ tipo: 'abrir-link-em-nova-aba', url, habilitado: dados.podeAbrirNovaAba, rotulo: 'Abrir em nova aba' });
  } else if (enderecoExterno(url) !== null) {
    // Outro site, ou link de saída do Instagram (l.instagram.com): abre no navegador do sistema.
    grupoDoLink.push({ tipo: 'abrir-link-no-navegador', url, rotulo: 'Abrir link no navegador' });
  }

  const grupoDaEdicao: ItemDoMenuDaPagina[] = [];
  if (dados.isEditable) {
    grupoDaEdicao.push(
      { tipo: 'recortar', rotulo: 'Recortar' },
      { tipo: 'copiar', rotulo: 'Copiar' },
      { tipo: 'colar', rotulo: 'Colar' },
      { tipo: 'selecionar-tudo', rotulo: 'Selecionar tudo' }
    );
  } else if ((dados.selectionText ?? '') !== '') {
    grupoDaEdicao.push({ tipo: 'copiar', rotulo: 'Copiar' });
  }

  const grupoDaNavegacao: ItemDoMenuDaPagina[] = [
    { tipo: 'voltar', habilitado: dados.podeVoltar, rotulo: 'Voltar' },
    { tipo: 'avancar', habilitado: dados.podeAvancar, rotulo: 'Avançar' },
    { tipo: 'recarregar', rotulo: 'Recarregar' }
  ];

  const itens: ItemDoMenuDaPagina[] = [];
  for (const grupo of [grupoDoLink, grupoDaEdicao, grupoDaNavegacao]) {
    if (grupo.length === 0) continue;
    if (itens.length > 0) itens.push({ tipo: 'separador' });
    itens.push(...grupo);
  }
  return itens;
}
