import type { ContaId, ContaInsta, EstadoInsta } from '../nucleo/tipos';

/*
 * Estado do painel, guardado só na memória do processo principal.
 * As contas vêm do armazenamento na inicialização.
 */
let listaContas: ContaInsta[] = [];
let idContaAtiva: ContaId | null = null;
let estaRecolhido = false;
const naoLidasPorConta = new Map<ContaId, number>();
let ouvinte: ((estado: EstadoInsta) => void) | null = null;

function notificar(): void {
  ouvinte?.(estadoInsta());
}

/** Carrega as contas salvas e define a conta ativa. Não notifica: ainda não há painel ouvindo. */
export function iniciarEstado(lista: ContaInsta[], idAtiva: ContaId | null): void {
  listaContas = lista.map((conta) => ({ ...conta }));
  idContaAtiva =
    idAtiva !== null && listaContas.some((conta) => conta.id === idAtiva) ? idAtiva : (listaContas[0]?.id ?? null);
  naoLidasPorConta.clear();
}

export function estadoInsta(): EstadoInsta {
  return {
    contas: listaContas.map((conta) => ({ ...conta })),
    contaAtivaId: idContaAtiva,
    recolhido: estaRecolhido,
    naoLidas: Object.fromEntries(naoLidasPorConta)
  };
}

export function listarContasInsta(): ContaInsta[] {
  return listaContas.map((conta) => ({ ...conta }));
}

export function contaPorId(id: ContaId): ContaInsta | null {
  const conta = listaContas.find((item) => item.id === id);
  return conta ? { ...conta } : null;
}

/** Troca a lista inteira de contas e notifica o painel. */
export function substituirContas(lista: ContaInsta[]): void {
  listaContas = lista.map((conta) => ({ ...conta }));
  for (const id of [...naoLidasPorConta.keys()]) {
    if (!listaContas.some((conta) => conta.id === id)) naoLidasPorConta.delete(id);
  }
  if (idContaAtiva !== null && !listaContas.some((conta) => conta.id === idContaAtiva)) {
    idContaAtiva = listaContas[0]?.id ?? null;
  }
  notificar();
}

export function contaAtivaId(): ContaId | null {
  return idContaAtiva;
}

export function definirContaAtiva(id: ContaId | null): void {
  idContaAtiva = id;
  notificar();
}

export function estaRecolhidoAgora(): boolean {
  return estaRecolhido;
}

export function definirRecolhido(valor: boolean): void {
  estaRecolhido = valor;
  notificar();
}

/** Guarda a quantidade de avisos não lidos da conta. Só notifica quando o valor muda; devolve se mudou. */
export function definirNaoLidas(id: ContaId, quantidade: number): boolean {
  const atual = naoLidasPorConta.get(id) ?? 0;
  if (atual === quantidade) return false;
  if (quantidade <= 0) naoLidasPorConta.delete(id);
  else naoLidasPorConta.set(id, quantidade);
  notificar();
  return true;
}

export function naoLidasDa(id: ContaId): number {
  return naoLidasPorConta.get(id) ?? 0;
}

export function totalNaoLidas(): number {
  let total = 0;
  for (const quantidade of naoLidasPorConta.values()) total += quantidade;
  return total;
}

/** Registra o único ouvinte de mudanças. Chamar de novo substitui o anterior. */
export function aoMudarEstado(listener: (estado: EstadoInsta) => void): void {
  ouvinte = listener;
}
