import type { ApiInsta, Resultado } from '../nucleo/tipos';

declare global {
  interface Window {
    /** API do Arthena Hub, exposta pelo preload do painel. */
    arthenaInsta: ApiInsta;
  }
}

export const MENSAGEM_SEM_PONTE = 'Não consegui conectar ao aplicativo. Feche e abra o Arthena Hub de novo.';

/** true quando o preload do painel expôs a ponte (window.arthenaInsta). */
export function pontePronta(): boolean {
  const ponte = (window as Partial<Window>).arthenaInsta;
  return ponte !== undefined && ponte !== null;
}

/** Espera a resposta de um canal. Se o pedido falhar por exceção, devolve um erro em português para a tela mostrar. */
export async function resultadoSeguro<T>(pedido: Promise<Resultado<T>>): Promise<Resultado<T>> {
  try {
    return await pedido;
  } catch {
    return { ok: false, erro: 'Não consegui falar com o aplicativo. Tente de novo.' };
  }
}
