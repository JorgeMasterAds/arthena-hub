/**
 * Regras do atalho "/" no Direct do Instagram. Funções puras, sem DOM: a página (direct-respostas.ts) as usa.
 */

/** A rota é a do Direct: /direct, /direct/inbox/, /direct/t/<conversa>/ e as outras que estão dentro de /direct/. */
export function ehRotaDoDirect(caminho: string): boolean {
  return caminho === '/direct' || caminho.startsWith('/direct/');
}

/** Um candidato a caixa de mensagem, já medido na página. */
export interface CandidatoACaixa<T> {
  elemento: T;
  /** Aparece na tela (tem área de desenho). */
  visivel: boolean;
  /** Está dentro de um diálogo, como o "Nova mensagem", que tem a própria busca. */
  emDialogo: boolean;
}

/** Primeiro candidato visível e fora de diálogo, na ordem em que vieram. Null quando nenhum serve. */
export function escolherCaixaDoDirect<T>(candidatos: ReadonlyArray<CandidatoACaixa<T>>): T | null {
  const escolhido = candidatos.find((candidato) => candidato.visivel && !candidato.emDialogo);
  return escolhido === undefined ? null : escolhido.elemento;
}

/**
 * Texto da caixa como a lista o lê: sem os caracteres de largura zero que os editores deixam nela (com um deles antes da
 * barra, o atalho "/oi" não casaria).
 */
export function limparTextoDaCaixa(texto: string): string {
  return texto.replace(/[​-‍﻿]/g, '');
}
