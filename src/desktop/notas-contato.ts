import { chaveDoTelefone } from '../core/notas';
import type { ContaId, ContatoDaNota } from '../core/tipos';
import type { PonteWhatsApp } from './ponte-whatsapp';

/** Tempo máximo esperando a página do WhatsApp dizer o telefone. Depois disso a nota segue só pelo nome. */
export const PRAZO_TELEFONE_NOTA_MS = 1500;

/**
 * Nome e telefone do contato aberto, para usar o telefone como chave da nota.
 * Nunca falha: sem resposta no prazo, com erro ou com outro contato aberto, o telefone vem null.
 * Com `contatoEsperado`, o telefone só vale se a página ainda mostrar esse mesmo contato.
 */
export async function contatoDaNota(
  ponte: Pick<PonteWhatsApp, 'pedirTelefone'>,
  contaId: ContaId,
  contatoEsperado: string | null = null,
  prazoMs = PRAZO_TELEFONE_NOTA_MS
): Promise<ContatoDaNota> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<null>((resolver) => {
    temporizador = setTimeout(() => resolver(null), prazoMs);
  });
  try {
    const resposta = await Promise.race([ponte.pedirTelefone(contaId).catch(() => null), prazo]);
    if (resposta === null) {
      return { contato: contatoEsperado, telefone: null };
    }
    const contato = resposta.contato ?? null;
    if (contatoEsperado !== null && contato !== contatoEsperado.trim()) {
      return { contato: contatoEsperado, telefone: null };
    }
    // Grupo não tem telefone de contato: a nota do grupo segue pelo nome.
    const telefone = resposta.grupo === true ? null : chaveDoTelefone(resposta.telefone);
    return { contato, telefone };
  } finally {
    clearTimeout(temporizador);
  }
}
