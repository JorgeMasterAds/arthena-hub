import { iniciarListaDeRespostas } from '../../pagina-comum/barra-respostas';
import {
  decidirResultadoInsercao,
  dividirEmPassosDeInsercao,
  fragmentoEsperado,
  MOTIVOS_DE_INSERCAO,
  type DecisaoInsercao,
  type ResultadoInsercao,
} from '../../pagina-comum/insercao';
import { CANAIS_PAGINA } from './canais-locais';
import { ehRotaDoDirect, escolherCaixaDoDirect, limparTextoDaCaixa } from './direct-regras';

/**
 * Atalho "/" na caixa de mensagem do Direct do Instagram. A lista, o teclado e a troca do texto vêm de pagina-comum; aqui
 * ficam as partes do Direct: achar a caixa, ler o texto dela, pôr a resposta nela e pedir as respostas ao processo
 * principal. Nunca envia: não aperta Enter nem clica em botão de envio.
 *
 * ATENÇÃO: o Instagram muda o HTML com frequência, sem aviso. Se a lista parar de aparecer no Direct, o primeiro lugar
 * para ajustar é SELETORES_CAIXA_DIRECT.
 */

/** Seletores da caixa de mensagem do Direct, na ordem de preferência. */
const SELETORES_CAIXA_DIRECT = ['div[contenteditable="true"][role="textbox"]', 'textarea'];

/** Texto de falha que a pessoa vê nesta página. O motivo técnico vai só para o diagnóstico. */
const FALHA_NO_DIRECT = 'Não consegui colocar o texto na caixa do Direct. Copie a resposta e cole manualmente.';

/** Espera depois de selecionar a caixa inteira e antes de inserir, em milissegundos. */
const ESPERA_SELECAO_MS = 50;

/** Espera antes de conferir a caixa, em milissegundos. O editor atualiza o texto depois do comando de inserção. */
const ESPERA_CONFERENCIA_MS = 120;

/** Liga a lista do atalho "/" à caixa do Direct. Só vale nas rotas /direct. Chamado pelo preload da página do Instagram. */
export function iniciarRespostasDoDirect(): void {
  iniciarListaDeRespostas({
    papel: 'respostas-direct',
    canalListar: CANAIS_PAGINA.listarRespostas,
    valeAgora: () => ehRotaDoDirect(window.location.pathname),
    encontrarCaixa: encontrarCaixaDoDirect,
    lerTexto: (caixa) => limparTextoDaCaixa(lerTextoBruto(caixa)),
    // O app ainda não lê o nome da conversa do Direct: {nome} e {primeiro_nome} saem vazios, como sem contato.
    lerNomeDoContato: () => null,
    substituirTexto: substituirTextoNoDirect,
    falhaNaCaixa: FALHA_NO_DIRECT,
  });
}

/** Caixa de mensagem da conversa aberta no Direct, ou null fora do Direct ou sem conversa. */
function encontrarCaixaDoDirect(): HTMLElement | null {
  if (!ehRotaDoDirect(window.location.pathname)) {
    return null;
  }
  const candidatos = SELETORES_CAIXA_DIRECT.flatMap((seletor) =>
    Array.from(document.querySelectorAll<HTMLElement>(seletor)),
  ).map((elemento) => ({
    elemento,
    visivel: elemento.getClientRects().length > 0,
    emDialogo: elemento.closest('[role="dialog"]') !== null,
  }));
  return escolherCaixaDoDirect(candidatos);
}

/**
 * Põe o texto no lugar do atalho na caixa do Direct, sem enviar: seleciona tudo, insere com o comando de edição e confere
 * pelo conteúdo da caixa. Nunca aperta tecla de envio e nunca insere duas vezes (duplicaria o texto).
 */
async function substituirTextoNoDirect(texto: string): Promise<ResultadoInsercao> {
  try {
    const textoLimpo = texto.replace(/\r\n?/g, '\n').trim();
    if (textoLimpo.length === 0) {
      return { ok: false, erro: 'Não há texto para inserir.', metodo: null, motivo: MOTIVOS_DE_INSERCAO.textoVazio };
    }
    const caixa = encontrarCaixaDoDirect();
    if (caixa === null) {
      return {
        ok: false,
        erro: 'Abra uma conversa no Direct desta conta para inserir o texto.',
        metodo: null,
        motivo: MOTIVOS_DE_INSERCAO.caixaNaoEncontrada,
      };
    }
    const esperado = fragmentoEsperado(textoLimpo);
    const antes = conteudoParaConferir(caixa);
    selecionarTudo(caixa);
    await esperar(ESPERA_SELECAO_MS);
    inserirPorComando(textoLimpo);
    let decisao = await decidirDepoisDeEsperar(caixa, antes, esperado);
    if (!decisao.entrou) {
      // Segunda conferência, sem inserir de novo: o editor pode demorar a refletir o texto.
      decisao = await decidirDepoisDeEsperar(caixa, antes, esperado);
    }
    if (decisao.entrou) {
      return { ok: true, metodo: 'execCommand' };
    }
    return { ok: false, erro: FALHA_NO_DIRECT, metodo: 'execCommand', motivo: decisao.motivo };
  } catch {
    return { ok: false, erro: FALHA_NO_DIRECT, metodo: null, motivo: MOTIVOS_DE_INSERCAO.erroInesperado };
  }
}

/** Texto bruto da caixa: o valor, quando é textarea, ou o conteúdo, quando é editor (contenteditable). */
function lerTextoBruto(caixa: HTMLElement): string {
  return caixa instanceof HTMLTextAreaElement ? caixa.value : (caixa.textContent ?? '');
}

/** Conteúdo para conferir a inserção: sem quebras de linha (o editor as guarda como elementos) e sem marcas de largura zero. */
function conteudoParaConferir(caixa: HTMLElement): string {
  return limparTextoDaCaixa(lerTextoBruto(caixa)).replace(/\n/g, '');
}

/** Foco na caixa com todo o texto selecionado. Textarea seleciona pelo próprio campo; editor, pelo intervalo do conteúdo. */
function selecionarTudo(caixa: HTMLElement): void {
  caixa.focus();
  if (caixa instanceof HTMLTextAreaElement) {
    caixa.select();
    return;
  }
  const intervalo = document.createRange();
  intervalo.selectNodeContents(caixa);
  const selecao = window.getSelection();
  selecao?.removeAllRanges();
  selecao?.addRange(intervalo);
}

/** Insere linha a linha com o comando de edição. O retorno do comando não decide nada: quem decide é a conferência. */
function inserirPorComando(texto: string): void {
  for (const passo of dividirEmPassosDeInsercao(texto)) {
    if (passo.tipo === 'texto') {
      document.execCommand('insertText', false, passo.valor);
    } else {
      document.execCommand('insertLineBreak');
    }
  }
}

async function decidirDepoisDeEsperar(caixa: HTMLElement, antes: string, esperado: string): Promise<DecisaoInsercao> {
  await esperar(ESPERA_CONFERENCIA_MS);
  return decidirResultadoInsercao({ antes, depois: conteudoParaConferir(caixa), esperado });
}

function esperar(ms: number): Promise<void> {
  return new Promise((resolver) => setTimeout(resolver, ms));
}
