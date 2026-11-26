import { iniciarListaDeRespostas } from '../pagina-comum/barra-respostas';
import { CANAIS_WHATSAPP } from './canais-locais';
import { encontrarCaixa, FALHA_NA_CAIXA, substituirTextoNaCaixa } from './insercao';
import { lerTituloContato } from './leitura';

/**
 * Atalho "/" na caixa de texto do WhatsApp. A lista, o teclado e a troca do texto vêm de pagina-comum (a mesma lista do
 * Direct do Instagram). Aqui fica só o que é do WhatsApp: onde está a caixa, como ler o nome do contato e como trocar o
 * texto. Nunca envia: o envio continua sendo um clique da pessoa.
 */
export function iniciarBarraDeRespostas(): void {
  iniciarListaDeRespostas({
    papel: 'respostas-barra',
    canalListar: CANAIS_WHATSAPP.listarRespostas,
    valeAgora: () => true,
    encontrarCaixa,
    lerTexto: (caixa) => caixa.textContent ?? '',
    lerNomeDoContato: lerTituloContato,
    substituirTexto: substituirTextoNaCaixa,
    falhaNaCaixa: FALHA_NA_CAIXA,
  });
}
