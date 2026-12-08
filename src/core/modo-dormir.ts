import type { ContaId } from './tipos';

/*
 * Modo dormir: a conta que não está na tela e ficou parada por um tempo libera a memória (a página é fechada).
 * A sessão continua guardada no disco, então ao clicar na conta ela volta já conectada, sem QR Code.
 * Este arquivo só tem regras puras: quem fecha e reabre as páginas é o processo principal.
 */

/** Minutos sem uso até a conta dormir, quando a pessoa ainda não escolheu. */
export const MINUTOS_PARA_DORMIR_PADRAO = 10;

/** Opções da tela de Configurações, em minutos. 0 é "Desligado": nenhuma conta dorme. */
export const OPCOES_MINUTOS_PARA_DORMIR: readonly number[] = [0, 5, 10, 15, 30, 60];

/** Valor aceito para o tempo até dormir: só as opções da tela. */
export function minutosParaDormirValido(valor: unknown): valor is number {
  return typeof valor === 'number' && OPCOES_MINUTOS_PARA_DORMIR.includes(valor);
}

/** Texto de uma opção do tempo até dormir: "Desligado", "5 min" ou "1 hora". */
export function rotuloMinutosParaDormir(minutos: number): string {
  if (minutos <= 0) return 'Desligado';
  if (minutos === 60) return '1 hora';
  return `${minutos} min`;
}

/** O que a regra precisa saber para decidir se uma conta dorme agora. */
export interface EntradaDeveDormir {
  contaId: ContaId;
  /** Último momento em que a conta esteve na tela (milissegundos desde 1970). */
  ultimaAtividade: number;
  /** Agora, em milissegundos desde 1970. */
  agora: number;
  /** Minutos sem uso até dormir. 0 (ou menos) desliga o modo dormir. */
  minutosParaDormir: number;
  /** Conta que está na tela agora. Ela nunca dorme. */
  contaAtivaId: ContaId | null;
  /** true quando a pessoa marcou "Nunca dormir" nesta conta. */
  nuncaDormir: boolean;
}

/**
 * Diz se a conta deve dormir agora: o modo dormir está ligado, a conta não está na tela, não tem "Nunca dormir" e
 * ficou parada pelo menos o tempo escolhido. Valor de tempo inválido nunca faz a conta dormir.
 */
export function deveDormir(entrada: EntradaDeveDormir): boolean {
  const { minutosParaDormir, ultimaAtividade, agora } = entrada;
  if (!Number.isFinite(minutosParaDormir) || minutosParaDormir <= 0) return false;
  if (entrada.nuncaDormir) return false;
  if (entrada.contaId === entrada.contaAtivaId) return false;
  if (!Number.isFinite(ultimaAtividade) || !Number.isFinite(agora)) return false;
  return agora - ultimaAtividade >= minutosParaDormir * 60_000;
}
