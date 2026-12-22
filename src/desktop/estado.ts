import type { Conta, ContaId, EstadoPainel } from '../core/tipos';

/*
 * Estado do painel, guardado só na memória do processo principal.
 * As contas vêm do armazenamento na inicialização. O contato aberto em cada conta é informado pelas páginas do WhatsApp.
 */
let listaContas: Conta[] = [];
let idContaAtiva: ContaId | null = null;
let estaRecolhido = false;
const contatos = new Map<ContaId, string>();
let dormindo: ContaId[] = [];
let ouvinte: ((estado: EstadoPainel) => void) | null = null;

function notificar(): void {
  ouvinte?.(estadoPainel());
}

/** Carrega as contas salvas e define a conta ativa. Não notifica: ainda não há painel ouvindo. */
export function iniciarEstado(lista: Conta[], idAtiva: ContaId | null): void {
  listaContas = lista.map((conta) => ({ ...conta }));
  idContaAtiva = idAtiva !== null && listaContas.some((conta) => conta.id === idAtiva) ? idAtiva : null;
  contatos.clear();
  dormindo = [];
}

/** Cópia do estado atual, pronta para enviar ao painel. */
export function estadoPainel(): EstadoPainel {
  return {
    contas: listaContas.map((conta) => ({ ...conta })),
    contaAtivaId: idContaAtiva,
    recolhido: estaRecolhido,
    contatoPorConta: Object.fromEntries(contatos),
    contasDormindo: [...dormindo],
  };
}

/** Guarda quais contas estão dormindo (modo dormir). Só notifica quando a lista muda. */
export function definirContasDormindo(ids: ContaId[]): void {
  const proxima = [...new Set(ids)].sort();
  if (proxima.length === dormindo.length && proxima.every((id, i) => id === dormindo[i])) {
    return;
  }
  dormindo = proxima;
  notificar();
}

export function listarContas(): Conta[] {
  return listaContas.map((conta) => ({ ...conta }));
}

/** Nome da conta, ou null se a conta não existir. */
export function nomeDaConta(id: ContaId): string | null {
  return listaContas.find((conta) => conta.id === id)?.nome ?? null;
}

/** Troca a lista inteira de contas e notifica o painel. */
export function substituirContas(lista: Conta[]): void {
  listaContas = lista.map((conta) => ({ ...conta }));
  notificar();
}

export function contaAtivaId(): ContaId | null {
  return idContaAtiva;
}

export function definirContaAtiva(id: ContaId | null): void {
  idContaAtiva = id;
  notificar();
}

export function recolhido(): boolean {
  return estaRecolhido;
}

export function definirRecolhido(valor: boolean): void {
  estaRecolhido = valor;
  notificar();
}

/** Guarda o contato aberto em uma conta. Só notifica quando o valor muda. */
export function definirContato(id: ContaId, contato: string | null): void {
  const atual = contatos.get(id) ?? null;
  if (atual === contato) {
    return;
  }
  if (contato === null) {
    contatos.delete(id);
  } else {
    contatos.set(id, contato);
  }
  notificar();
}

/** Remove o contato guardado de uma conta que foi removida. */
export function removerEstadoDaConta(id: ContaId): void {
  contatos.delete(id);
  dormindo = dormindo.filter((item) => item !== id);
  notificar();
}

/** Registra o único ouvinte de mudanças. Chamar de novo substitui o anterior. */
export function aoMudarEstado(listener: (estado: EstadoPainel) => void): void {
  ouvinte = listener;
}
