import type { PedidoLembrete } from '../../../core/tipos';

/**
 * Pedidos do menu de botão direito ("Criar lembrete de retorno"). O processo principal pode mandar o pedido
 * com a aba Notas fechada, e a aba só existe quando está aberta. Por isso o pedido fica guardado até alguém pegá-lo.
 */
type Ouvinte = (pedido: PedidoLembrete | null) => void;

const ouvintes = new Set<Ouvinte>();
let pendente: { pedido: PedidoLembrete | null } | null = null;

// Assinado quando o módulo carrega, uma única vez: nenhum pedido se perde antes da seção montar.
window.arthenaZap.eventos.aoPedirLembrete((pedido) => {
  if (ouvintes.size > 0) {
    for (const ouvinte of ouvintes) ouvinte(pedido);
    pendente = null;
    return;
  }
  pendente = { pedido };
});

/** Entrega o pedido que ficou guardado e limpa a fila. Devolve null quando não há pedido. */
export function consumirPedidoDeLembrete(): { pedido: PedidoLembrete | null } | null {
  const atual = pendente;
  pendente = null;
  return atual;
}

/** Ouve os pedidos enquanto a seção estiver montada. Devolve a função que para de ouvir. */
export function ouvirPedidosDeLembrete(ouvinte: Ouvinte): () => void {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}
