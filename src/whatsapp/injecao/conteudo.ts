import { rotuloOpcaoLembrar } from '../../core/lembrar-conversa';
import type { AcaoDaPagina } from '../../core/tipos';

/** Item do menu do cabeçalho: rótulo visível e ação enviada ao processo principal. */
export interface ItemMenuAcoes {
  acao: AcaoDaPagina;
  rotulo: string;
}

/** Ações do botão do cabeçalho, na ordem em que aparecem. Os rótulos são os nomes da tela, sem comparação com outros produtos. */
export const ITENS_CABECALHO: readonly ItemMenuAcoes[] = [
  { acao: 'mover-lead', rotulo: 'Mover no Kanban' },
  { acao: 'etiquetar-lead', rotulo: 'Categoria do contato' },
  { acao: 'nota-lead', rotulo: 'Nota no CRM' },
  { acao: 'ver-lead', rotulo: 'Abrir no Nexus' },
];

/**
 * Opções do botão "Lembrar desta conversa", na ordem em que aparecem. Cada uma grava um lembrete da conversa
 * aberta; nada é enviado.
 */
export const ITENS_LEMBRAR: readonly ItemMenuAcoes[] = [
  { acao: 'lembrar-1h', rotulo: rotuloOpcaoLembrar('1h') },
  { acao: 'lembrar-amanha-9h', rotulo: rotuloOpcaoLembrar('amanha-9h') },
  { acao: 'lembrar-3-dias', rotulo: rotuloOpcaoLembrar('3-dias') },
];

export const ROTULO_BOTAO_CABECALHO = 'Ações do Arthena Hub nesta conversa';
export const ROTULO_MENU_CABECALHO = 'Ações do Arthena Hub';
export const ROTULO_BOTAO_LEMBRAR = 'Lembrar desta conversa';
export const ROTULO_BOTAO_RESPOSTAS = 'Respostas prontas';
