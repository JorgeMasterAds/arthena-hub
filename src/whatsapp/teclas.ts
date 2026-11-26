/**
 * Atalhos de teclado da página do WhatsApp. Função pura: recebe só o que o atalho usa, então o KeyboardEvent serve
 * sem depender do DOM aqui.
 */

export interface TeclaPressionada {
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  repeat: boolean;
}

/**
 * Atalho Ctrl + letra. Com comShift, o Shift precisa estar apertado; sem ele, precisa estar solto (Ctrl+Shift+C não
 * é Ctrl+C). Alt, tecla do Windows e tecla segurada não contam. AltGr (Ctrl+Alt) também não é atalho.
 */
export function ehAtalhoCtrl(tecla: TeclaPressionada, letra: string, comShift: boolean): boolean {
  return (
    !tecla.repeat &&
    tecla.ctrlKey &&
    tecla.shiftKey === comShift &&
    !tecla.altKey &&
    !tecla.metaKey &&
    tecla.key.toLowerCase() === letra
  );
}
