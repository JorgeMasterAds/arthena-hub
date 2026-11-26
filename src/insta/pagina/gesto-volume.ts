/**
 * Marca que a próxima mudança de volume ou mudo foi feita pelo usuário (roda do mouse, tecla, botão de som).
 * Só essas mudanças viram preferência guardada; as que o Instagram faz sozinho ao trocar de vídeo são desfeitas.
 */

/** Janela em que a mudança de volume ainda conta como do usuário. */
const JANELA_GESTO_MS = 600;

let mudancaDoUsuarioAte = 0;

export function marcarMudancaDoUsuario(): void {
  mudancaDoUsuarioAte = Date.now() + JANELA_GESTO_MS;
}

export function mudancaFoiDoUsuario(): boolean {
  return Date.now() <= mudancaDoUsuarioAte;
}

/**
 * O rótulo (aria-label) é de um botão de som do Instagram: "Ativar som", "Desativar áudio", "Mute"... O player usa isso
 * para saber se o clique nesse botão é escolha do usuário.
 */
export function ehRotuloDeSom(rotulo: string): boolean {
  return /som|áudio|audio|mute|silenc|volume/.test(rotulo.toLowerCase());
}
