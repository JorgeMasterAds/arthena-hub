import { deveDormir } from '../core/modo-dormir';
import type { ContaId, Preferencias } from '../core/tipos';

/** De quanto em quanto tempo o motor olha as contas. */
export const INTERVALO_MODO_DORMIR_MS = 30_000;

/** O que o motor usa das janelas: quem está acordado, quem está na tela e como fazer uma conta dormir. */
export interface ContasDoModoDormir {
  contaAtivaId(): ContaId | null;
  contasAcordadas(): ContaId[];
  ultimaAtividadeDaConta(id: ContaId): number | null;
  contaTocandoSom(id: ContaId): boolean;
  dormirConta(id: ContaId): boolean;
}

/**
 * Motor do modo dormir, no processo principal. A cada intervalo lê as preferências (tempo até dormir e "Nunca dormir")
 * e faz dormir a conta fora da tela que passou do tempo. Conta tocando som (mensagem de voz) espera a próxima volta.
 * Devolve a função que para o motor.
 */
export function iniciarModoDormir(dependencias: {
  contas: ContasDoModoDormir;
  preferencias: () => Pick<Preferencias, 'minutosParaDormir' | 'nuncaDormir'>;
  intervaloMs?: number;
  agora?: () => number;
}): () => void {
  const { contas, preferencias } = dependencias;
  const agora = dependencias.agora ?? Date.now;

  function verificar(): void {
    const { minutosParaDormir, nuncaDormir } = preferencias();
    if (minutosParaDormir <= 0) return;
    const ativa = contas.contaAtivaId();
    const instante = agora();
    for (const id of contas.contasAcordadas()) {
      const ultima = contas.ultimaAtividadeDaConta(id);
      if (ultima === null) continue;
      const dorme = deveDormir({
        contaId: id,
        ultimaAtividade: ultima,
        agora: instante,
        minutosParaDormir,
        contaAtivaId: ativa,
        nuncaDormir: nuncaDormir.includes(id),
      });
      if (!dorme || contas.contaTocandoSom(id)) continue;
      try {
        contas.dormirConta(id);
      } catch {
        console.error('[modo dormir] Não consegui fazer uma conta dormir. Ela continua aberta.');
      }
    }
  }

  const relogio = setInterval(verificar, dependencias.intervaloMs ?? INTERVALO_MODO_DORMIR_MS);
  return () => clearInterval(relogio);
}
