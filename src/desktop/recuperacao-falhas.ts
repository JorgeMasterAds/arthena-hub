import type { RenderProcessGoneDetails, WebContents } from 'electron';

/** Máximo de recargas automáticas de uma mesma tela dentro da janela de tempo. */
export const MAXIMO_RECARGAS = 3;
/** Janela de tempo, em milissegundos, para contar as recargas. */
export const JANELA_RECARGAS_MS = 60_000;

/**
 * Conta as recargas recentes de uma tela. Devolve true se ainda pode recarregar agora.
 * Assim uma página que quebra sem parar não fica num ciclo infinito de recarga.
 */
export function criarLimiteDeRecargas(
  maximo = MAXIMO_RECARGAS,
  janelaMs = JANELA_RECARGAS_MS,
  agora: () => number = Date.now
): () => boolean {
  let recentes: number[] = [];
  return () => {
    const instante = agora();
    recentes = recentes.filter((momento) => instante - momento < janelaMs);
    if (recentes.length >= maximo) {
      return false;
    }
    recentes.push(instante);
    return true;
  };
}

/**
 * Vigia uma tela: se o processo dela cair (sem ser um fechamento normal), recarrega sozinho,
 * respeitando o limite. Também registra no log quando a tela para de responder e quando volta.
 */
export function vigiarFalhasDaTela(conteudo: WebContents, nome: string): void {
  const podeRecarregar = criarLimiteDeRecargas();
  conteudo.on('render-process-gone', (_evento, detalhes: RenderProcessGoneDetails) => {
    if (detalhes.reason === 'clean-exit') {
      return;
    }
    if (conteudo.isDestroyed()) {
      return;
    }
    if (!podeRecarregar()) {
      console.error(
        `[falhas] A tela ${nome} caiu de novo (${detalhes.reason}, código ${detalhes.exitCode}). Já recarreguei ${MAXIMO_RECARGAS} vezes no último minuto, então parei.`
      );
      return;
    }
    console.error(`[falhas] A tela ${nome} caiu (${detalhes.reason}, código ${detalhes.exitCode}). Recarregando.`);
    conteudo.reload();
  });
  conteudo.on('unresponsive', () => {
    console.warn(`[falhas] A tela ${nome} parou de responder.`);
  });
  conteudo.on('responsive', () => {
    console.warn(`[falhas] A tela ${nome} voltou a responder.`);
  });
}
