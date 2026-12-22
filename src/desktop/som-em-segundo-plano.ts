import type { PlataformaConta } from '../core/tipos';

/**
 * Som das contas que estão fora da tela. Funções puras: a janela (janelas.ts) aplica o resultado.
 *
 * Instagram escondido: fica mudo e com os vídeos pausados, como sempre (o feed toca com som em segundo plano).
 * WhatsApp escondido: fica mudo só se nada estiver tocando nele. Uma mensagem de voz que já toca continua tocando ao
 * trocar de conta ou ir para o Instagram. A conta parada segue muda, como antes.
 */

/** A conta escondida fica muda? Instagram: sempre. WhatsApp: só se não houver áudio ou vídeo com som tocando. */
export function silenciarEscondida(plataforma: PlataformaConta, midiaTocando: boolean): boolean {
  return plataforma === 'instagram' || !midiaTocando;
}

/** Os vídeos da conta são pausados ao sair da tela? Só no Instagram. */
export function pausarVideosAoEsconder(plataforma: PlataformaConta): boolean {
  return plataforma === 'instagram';
}
