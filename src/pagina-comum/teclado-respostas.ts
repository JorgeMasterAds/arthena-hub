/**
 * Teclado da lista de respostas prontas (atalho "/"), como as páginas o tratam. Função pura: a página só faz o que a
 * decisão manda. Fica separada do DOM para ser testada sem navegador.
 */

/** O que a lista faz com uma tecla. "nada" quer dizer: a tecla segue para a página, sem ser consumida. */
export type AcaoDaTecla = 'descer' | 'subir' | 'escolher' | 'fechar' | 'segurar-enter' | 'nada';

export interface TeclaPressionada {
  /** Nome da tecla, como o navegador o informa (Enter, Tab, ArrowDown...). */
  tecla: string;
  /** A lista está aberta com respostas para mostrar. */
  comItens: boolean;
  /** A resposta está entrando na caixa agora. */
  inserindo: boolean;
  /** Shift, Ctrl, Alt ou Meta apertado junto com a tecla. */
  modificadores: boolean;
}

/**
 * Enquanto a resposta entra na caixa, Enter é segurado para não enviar. Com a lista aberta, as setas movem a seleção,
 * Enter e Tab (sem modificador) escolhem o item e Esc fecha. Fora disso, nenhuma tecla é consumida.
 */
export function acaoDaTecla(entrada: TeclaPressionada): AcaoDaTecla {
  if (entrada.inserindo) {
    return entrada.tecla === 'Enter' ? 'segurar-enter' : 'nada';
  }
  if (!entrada.comItens) {
    return 'nada';
  }
  switch (entrada.tecla) {
    case 'ArrowDown':
      return 'descer';
    case 'ArrowUp':
      return 'subir';
    case 'Enter':
    case 'Tab':
      return entrada.modificadores ? 'nada' : 'escolher';
    case 'Escape':
      return 'fechar';
    default:
      return 'nada';
  }
}
