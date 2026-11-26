import type { Resultado } from '../core/tipos';

/** Texto mostrado quando o preload não expôs window.arthenaZap. */
export const MENSAGEM_SEM_PONTE =
  'Não consegui conectar ao aplicativo. Feche e abra o Arthena Hub de novo.';

/** true quando o preload do painel expôs a ponte (window.arthenaZap). */
export function pontePronta(): boolean {
  const ponte = (window as Partial<Window>).arthenaZap;
  return ponte !== undefined && ponte !== null;
}

/**
 * Espera a resposta de um canal da ponte. Se o pedido falhar por exceção
 * (em vez de ok false), devolve um erro em português para a tela mostrar.
 */
export async function resultadoSeguro<T>(pedido: Promise<Resultado<T>>): Promise<Resultado<T>> {
  try {
    return await pedido;
  } catch {
    return { ok: false, erro: 'Não consegui falar com o aplicativo. Tente de novo.' };
  }
}
