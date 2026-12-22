import type { ContaId } from './tipos';

/*
 * Modo dormir: a conta que não está na tela e ficou parada por um tempo libera a memória (a página é fechada).
 * A sessão continua guardada no disco, então ao clicar na conta ela volta já conectada, sem QR Code.
 * Este arquivo só tem regras puras: quem fecha e reabre as páginas é o processo principal.
 */

/** Minutos sem uso até a conta dormir, quando a pessoa ainda não escolheu. */
export const MINUTOS_PARA_DORMIR_PADRAO = 120;

/** Opções da tela de Configurações, em minutos. 0 é "Desligado": nenhuma conta dorme. */
export const OPCOES_MINUTOS_PARA_DORMIR: readonly number[] = [0, 30, 60, 120, 240, 480];

/** Valor aceito para o tempo até dormir: só as opções da tela. */
export function minutosParaDormirValido(valor: unknown): valor is number {
  return typeof valor === 'number' && OPCOES_MINUTOS_PARA_DORMIR.includes(valor);
}

/**
 * Valor salvo por versões antigas que a tela não oferece mais. O 10 era o padrão antigo e nunca foi escolhido pela
 * pessoa, então vira o padrão novo. O 5 e o 15 eram escolhas de tempo curto: vão para a opção curta mais próxima.
 * Qualquer outro valor fora das opções é ignorado (volta ao padrão).
 */
export function migrarMinutosParaDormir(valor: unknown): number | null {
  if (minutosParaDormirValido(valor)) return valor;
  if (valor === 10) return MINUTOS_PARA_DORMIR_PADRAO;
  if (valor === 5 || valor === 15) return 30;
  return null;
}

/** Texto de uma opção do tempo até dormir: "Desligado", "30 min", "1 h" ou "2 h". */
export function rotuloMinutosParaDormir(minutos: number): string {
  if (minutos <= 0) return 'Desligado';
  if (minutos < 60) return `${minutos} min`;
  if (minutos % 60 === 0) return `${minutos / 60} h`;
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
