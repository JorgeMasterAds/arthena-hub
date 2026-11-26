import { SELETORES } from './seletores';
import {
  decidirResultadoInsercao,
  dividirEmPassosDeInsercao,
  fragmentoEsperado,
  MOTIVOS_DE_INSERCAO,
  normalizarEspacos,
  type DecisaoInsercao,
  type ResultadoInsercao,
} from '../pagina-comum/insercao';

// As regras de inserção são comuns às páginas (ver src/pagina-comum/insercao.ts). Re-exportadas aqui para quem já as usa.
export { decidirResultadoInsercao, fragmentoEsperado, MOTIVOS_DE_INSERCAO } from '../pagina-comum/insercao';
export type { DecisaoInsercao, MetodoInsercao, ResultadoInsercao } from '../pagina-comum/insercao';

/** Texto de falha que a pessoa vê. O motivo técnico vai para o diagnóstico do botão Az. */
export const FALHA_NA_CAIXA = 'Não consegui colocar o texto na caixa. Copie a resposta e cole manualmente.';

/**
 * Espera antes de conferir a caixa, em milissegundos. O editor do WhatsApp atualiza o texto depois do comando de
 * inserção, então conferir logo em seguida dá falso negativo.
 */
const ESPERA_CONFERENCIA_MS = 120;

/**
 * Espera depois de selecionar a caixa inteira e antes de apagar, em milissegundos. O editor atualiza a própria seleção
 * depois que a página muda a seleção; apagar logo em seguida pode apagar no lugar errado.
 */
const ESPERA_SELECAO_MS = 50;

/**
 * Coloca o texto no fim da caixa de digitação do WhatsApp Web, sem enviar.
 *
 * Esta função nunca dispara tecla (nem Enter), nunca clica em botão e nunca envia formulário.
 * O envio é sempre um clique da pessoa, dentro do próprio WhatsApp Web.
 *
 * Ordem: comando de edição; se a caixa não mudou, confere de novo; se ainda não, colagem por evento. Só então a
 * falha é dada. A conferência é sempre pelo conteúdo da caixa, nunca pelo retorno dos comandos.
 */
export async function inserirTextoNaCaixa(texto: string): Promise<ResultadoInsercao> {
  try {
    const textoLimpo = texto.replace(/\r\n?/g, '\n').trim();
    if (textoLimpo.length === 0) {
      return { ok: false, erro: 'Não há texto para inserir.', metodo: null, motivo: MOTIVOS_DE_INSERCAO.textoVazio };
    }

    const caixa = encontrarCaixa();
    if (!caixa) {
      return {
        ok: false,
        erro: 'Abra uma conversa no WhatsApp desta conta para inserir o texto.',
        metodo: null,
        motivo: MOTIVOS_DE_INSERCAO.caixaNaoEncontrada,
      };
    }

    const esperado = fragmentoEsperado(textoLimpo);
    const antes = conteudoDaCaixa(caixa);

    focarNoFim(caixa);
    inserirPorComando(textoLimpo);
    if ((await decidirDepoisDeEsperar(caixa, antes, esperado)).entrou) {
      return { ok: true, metodo: 'execCommand' };
    }

    // Antes de colar, confere de novo: se o texto chegou depois da primeira conferência, colar duplicaria.
    let decisao = await decidirDepoisDeEsperar(caixa, antes, esperado);
    if (decisao.entrou) {
      return { ok: true, metodo: 'execCommand' };
    }

    focarNoFim(caixa);
    colarTexto(caixa, textoLimpo);
    decisao = await decidirDepoisDeEsperar(caixa, antes, esperado);
    if (decisao.entrou) {
      return { ok: true, metodo: 'colagem' };
    }
    return { ok: false, erro: FALHA_NA_CAIXA, metodo: 'colagem', motivo: decisao.motivo };
  } catch {
    return { ok: false, erro: FALHA_NA_CAIXA, metodo: null, motivo: MOTIVOS_DE_INSERCAO.erroInesperado };
  }
}

/**
 * Troca todo o texto da caixa pelo texto dado, sem enviar. É como a lista do atalho "/" põe a resposta: primeiro apaga
 * o atalho digitado (com tudo selecionado) e depois insere com inserirTextoNaCaixa, com a caixa vazia. Se o atalho não
 * sair, nada é inserido, para o texto não ficar colado depois dele.
 */
export async function substituirTextoNaCaixa(texto: string): Promise<ResultadoInsercao> {
  try {
    if (texto.trim().length === 0) {
      return { ok: false, erro: 'Não há texto para inserir.', metodo: null, motivo: MOTIVOS_DE_INSERCAO.textoVazio };
    }
    const caixa = encontrarCaixa();
    if (!caixa) {
      return {
        ok: false,
        erro: 'Abra uma conversa no WhatsApp desta conta para inserir o texto.',
        metodo: null,
        motivo: MOTIVOS_DE_INSERCAO.caixaNaoEncontrada,
      };
    }
    selecionarTudo(caixa);
    await esperar(ESPERA_SELECAO_MS);
    document.execCommand('delete');
    await esperar(ESPERA_CONFERENCIA_MS);
    if (conteudoSemMarcas(caixa) !== '') {
      return { ok: false, erro: FALHA_NA_CAIXA, metodo: null, motivo: MOTIVOS_DE_INSERCAO.textoDigitadoNaoSaiu };
    }
    return inserirTextoNaCaixa(texto);
  } catch {
    return { ok: false, erro: FALHA_NA_CAIXA, metodo: null, motivo: MOTIVOS_DE_INSERCAO.erroInesperado };
  }
}

/** Conteúdo da caixa sem espaços nas pontas e sem os caracteres de largura zero que o editor deixa em linhas vazias. */
function conteudoSemMarcas(caixa: HTMLElement): string {
  return normalizarEspacos(caixa.textContent ?? '').replace(/[​-‍﻿]/g, '').trim();
}

/** Espera a caixa reagir e compara o conteúdo com o que havia antes do comando. */
async function decidirDepoisDeEsperar(caixa: HTMLElement, antes: string, esperado: string): Promise<DecisaoInsercao> {
  await esperar(ESPERA_CONFERENCIA_MS);
  return decidirResultadoInsercao({ antes, depois: conteudoDaCaixa(caixa), esperado });
}

function esperar(ms: number): Promise<void> {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

/** Insere linha a linha com o comando de edição (ver dividirEmPassosDeInsercao). O retorno do comando não decide nada (ver inserirTextoNaCaixa). */
function inserirPorComando(texto: string): void {
  for (const passo of dividirEmPassosDeInsercao(texto)) {
    if (passo.tipo === 'texto') {
      document.execCommand('insertText', false, passo.valor);
    } else {
      document.execCommand('insertLineBreak');
    }
  }
}

/** Colagem por evento "paste" com o texto puro no DataTransfer. O editor trata como se a pessoa tivesse colado. */
function colarTexto(caixa: HTMLElement, texto: string): void {
  const transferencia = new DataTransfer();
  transferencia.setData('text/plain', texto);
  caixa.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transferencia, bubbles: true, cancelable: true }));
}

/** Primeiro elemento editável que casa com a lista de seletores da caixa, na ordem da lista. */
export function encontrarCaixa(): HTMLElement | null {
  for (const seletor of SELETORES.caixaDeTexto) {
    const elemento = document.querySelector(seletor);
    if (elemento instanceof HTMLElement) {
      return elemento;
    }
  }
  return null;
}

/** Foco na caixa com todo o conteúdo selecionado. Só para apagar o que está nela antes de substituir (ver substituirTextoNaCaixa). */
function selecionarTudo(caixa: HTMLElement): void {
  caixa.focus();
  const intervalo = document.createRange();
  intervalo.selectNodeContents(caixa);
  const selecao = window.getSelection();
  selecao?.removeAllRanges();
  selecao?.addRange(intervalo);
}

/** Foco na caixa e cursor depois do último conteúdo, para que o texto seja acrescentado no fim. */
function focarNoFim(caixa: HTMLElement): void {
  caixa.focus();
  const intervalo = document.createRange();
  intervalo.selectNodeContents(caixa);
  intervalo.collapse(false);
  const selecao = window.getSelection();
  selecao?.removeAllRanges();
  selecao?.addRange(intervalo);
}

function conteudoDaCaixa(caixa: HTMLElement): string {
  return normalizarEspacos(caixa.textContent ?? '');
}
