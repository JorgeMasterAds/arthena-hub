/**
 * Regras do modo app do WhatsApp na janela estreita (vertical ou celular, até 900 px). Funções puras: a página mede e o
 * vertical.ts aplica o resultado. Sem acesso à página.
 */

/** Tela que aparece no modo app: a lista de conversas ou a conversa aberta, cada uma em tela cheia. */
export type TelaVertical = 'lista' | 'conversa';

/** Atributo da raiz com o modo do layout. Só existe quando a janela está em modo vertical ou celular. */
export const ATRIBUTO_MODO_VERTICAL = 'data-arthena-modo';
/** Valor do atributo acima no modo vertical (também vale para o celular). */
export const VALOR_MODO_VERTICAL = 'vertical';
/** Atributo da raiz com a tela que está na frente agora: 'lista' ou 'conversa'. */
export const ATRIBUTO_TELA_VERTICAL = 'data-arthena-tela';
/** Atributo das colunas da página no modo app: 'navegacao', 'lista' ou 'conversa'. */
export const ATRIBUTO_COLUNA_VERTICAL = 'data-arthena-vertical';
/** Atributo da seta de voltar, dentro do cabeçalho da conversa. */
export const ATRIBUTO_BOTAO_VOLTAR = 'data-arthena-voltar';
/** Rótulo e dica da seta de voltar. */
export const ROTULO_VOLTAR = 'Voltar para a lista de conversas';
/** Largura, em pixels, da coluna de ícones do WhatsApp no modo app (a coluna da navegação). A regra de CSS usa o mesmo valor. */
export const LARGURA_COLUNA_NAVEGACAO = 44;
/** Atributo da raiz que marca a gaveta do painel de dados do contato aberta sobre a conversa. */
export const ATRIBUTO_GAVETA_VERTICAL = 'data-arthena-gaveta';
/** Valor do atributo acima quando a gaveta está aberta. */
export const VALOR_GAVETA_ABERTA = 'aberta';

/** O processo principal manda o modo como texto: vertical e celular pedem o modo app. O largo fica como está. */
export function ehModoVertical(modo: unknown): boolean {
  return modo === 'vertical' || modo === 'celular';
}

/** Tela que aparece. A conversa só fica na frente quando há conversa aberta e ela foi pedida. Sem conversa, a lista. */
export function telaVisivel(conversaAberta: boolean, pedida: TelaVertical): TelaVertical {
  return conversaAberta && pedida === 'conversa' ? 'conversa' : 'lista';
}

/**
 * Largura, em pixels, até onde a página do WhatsApp mostra o modo app. O Hub manda o modo pelo tamanho da janela, mas a página
 * só segue esse aviso enquanto ela própria cabe nessa largura. Acima disso o layout é o largo, qualquer que seja o último aviso.
 */
export const LARGURA_MAXIMA_DO_MODO_ESTREITO = 900;

/** Modo app efetivo: o aviso do Hub (modo vertical ou celular) vale só com a página até 900 px. Largura inválida não vale. */
export function modoEstreitoEfetivo(modoDoHub: boolean, larguraDaPagina: number): boolean {
  return modoDoHub && Number.isFinite(larguraDaPagina) && larguraDaPagina <= LARGURA_MAXIMA_DO_MODO_ESTREITO;
}

/** Eventos que mudam a tela pedida. */
export type EventoTela = 'linhaDaListaClicada' | 'conversaTrocada' | 'modoMudou' | 'voltarPedido' | 'conversaFechada';

/**
 * Tela pedida depois de um evento. Clicar numa linha da lista, trocar de conversa e entrar no modo pedem a conversa.
 * Voltar e fechar a conversa pedem a lista.
 */
export function proximaPedida(evento: EventoTela): TelaVertical {
  return evento === 'voltarPedido' || evento === 'conversaFechada' ? 'lista' : 'conversa';
}

/**
 * O Esc de verdade volta da conversa para a lista. Não vale quando o foco está num campo de texto (o Esc é do campo) nem
 * quando há diálogo ou menu aberto (o Esc fecha ele primeiro).
 */
export function deveVoltarComEsc(estado: { tela: TelaVertical; emCampoDeTexto: boolean; dialogoAberto: boolean }): boolean {
  return estado.tela === 'conversa' && !estado.emCampoDeTexto && !estado.dialogoAberto;
}

/**
 * A gaveta (dados do contato, busca ou mídia) ocupa a área da conversa só quando a conversa está na frente e a gaveta
 * tem largura. Com a gaveta fechada, a largura é zero e a marca sai.
 */
export function gavetaVisivel(tela: TelaVertical, larguraDaGaveta: number): boolean {
  return tela === 'conversa' && larguraDaGaveta > 0;
}
