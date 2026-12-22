/** Conversa de onde veio um resultado: a conta e o contato aberto (nulo quando nenhuma conversa está aberta). */
export interface ConversaRef {
  contaId: string;
  contato: string | null;
}

/** Duas referências são a mesma conversa quando a conta e o contato são iguais. */
export function mesmaConversa(a: ConversaRef, b: ConversaRef): boolean {
  return a.contaId === b.contaId && a.contato === b.contato;
}
