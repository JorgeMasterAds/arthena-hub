/**
 * Botão "Baixar" da página do Instagram Web: dentro da barra do player ou, sem barra, na pílula do canto. Só aparece
 * em rota de mídia (post, reel, story ou TV): o processo principal lê o endereço aberto para saber o que baixar.
 *
 * Regra do produto: o botão nunca envia nada ao Instagram. O clique só pede o download ao processo principal
 * (opcoes.aoClicar), pelo canal que já existe, e mostra o andamento (Baixando…) e o resultado (Baixado ✓ ou Falhou).
 */

import { ehRotaDeMidia } from '../nucleo/midia';
import { lerResultadoDoDownload, type ResultadoDownload } from '../nucleo/player-regras';

/** Tempo, em milissegundos, que o resultado de sucesso fica no botão antes de voltar ao normal. */
export const DURACAO_RESULTADO_MS = 3500;
/** Erro fica mais tempo na tela, para dar tempo de ler o motivo. */
export const DURACAO_RESULTADO_ERRO_MS = 6000;
/** Prazo de um pedido de download: passou disto, o botão volta a valer. */
export const PRAZO_PEDIDO_MS = 3 * 60 * 1000;
export const TEXTO_PRAZO_PEDIDO = 'O pedido demorou demais. Tente de novo.';

export interface OpcoesBotaoBaixar {
  /** Pede o download ao processo principal. Resolve com ok e a mensagem para mostrar. */
  aoClicar: () => Promise<ResultadoDownload>;
  /** Resultado pronto (sucesso ou erro) para a barra mostrar o aviso. */
  aoResultado: (resultado: ResultadoDownload) => void;
  /** true quando o download começa; false quando o resultado já saiu da tela. */
  aoMudarOcupacao: (ocupado: boolean) => void;
  /** Clique enquanto outro download está em curso (em qualquer barra): a barra mostra a mensagem, sem ignorar em silêncio. */
  aoOcupado?: (mensagem: string) => void;
}

export interface BotaoBaixar {
  elemento: HTMLButtonElement;
  /** Mostra o botão só em rota de mídia. A barra chama a cada quadro com location.pathname. */
  atualizarRota: (caminho: string) => void;
}

type Estado = 'normal' | 'baixando' | 'sucesso' | 'erro';

const TEXTO_ROTULO = 'Baixar';
const TEXTO_BAIXANDO = 'Baixando…';
const TEXTO_BAIXADO = 'Baixado ✓';
const TEXTO_FALHOU = 'Falhou';
const TITULO_NORMAL = 'Baixar esta mídia no computador';
const TEXTO_OCUPADO = 'Já tem um download em andamento. Espere terminar.';

/** Seta para baixo. Conteúdo fixo: nenhum dado da página entra no HTML. */
const SVG_SETA =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const TEXTO_POR_ESTADO: Record<Estado, string> = {
  normal: TEXTO_ROTULO,
  baixando: TEXTO_BAIXANDO,
  sucesso: TEXTO_BAIXADO,
  erro: TEXTO_FALHOU,
};

/** Um pedido por vez, em qualquer barra: clique enquanto baixa é avisado (aoOcupado), não ignorado. */
let pedidoEmCurso = false;

/**
 * Espera o pedido por no máximo PRAZO_PEDIDO_MS. Sem resposta a tempo, vale o aviso do prazo e o botão volta a valer
 * (sem isso, um pedido preso deixaria o botão em "Baixando…" e bloquearia todos os outros).
 */
function comPrazo(pedido: Promise<ResultadoDownload>): Promise<ResultadoDownload> {
  let temporizador: number | null = null;
  const prazo = new Promise<ResultadoDownload>((resolver) => {
    temporizador = window.setTimeout(() => resolver({ ok: false, mensagem: TEXTO_PRAZO_PEDIDO }), PRAZO_PEDIDO_MS);
  });
  return Promise.race([pedido, prazo]).finally(() => {
    if (temporizador !== null) window.clearTimeout(temporizador);
  });
}

/** Monta o botão (ainda fora da página). A barra põe o elemento na sua linha; a pílula põe no canto. */
export function criarBotaoBaixar(opcoes: OpcoesBotaoBaixar, papel = 'baixar'): BotaoBaixar {
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'ai-botao ai-baixar';
  botao.title = TITULO_NORMAL;
  botao.hidden = papel === 'baixar-pilula';
  botao.setAttribute('data-arthena-insta', papel);

  const icone = document.createElement('span');
  icone.className = 'ai-baixar-icone';
  icone.innerHTML = SVG_SETA;
  const texto = document.createElement('span');
  texto.className = 'ai-baixar-texto';
  texto.textContent = TEXTO_ROTULO;
  texto.setAttribute('aria-live', 'polite');
  botao.append(icone, texto);

  let temporizador: number | null = null;

  function definirEstado(estado: Estado, mensagem = ''): void {
    botao.disabled = estado === 'baixando';
    botao.setAttribute('aria-busy', String(estado === 'baixando'));
    if (estado === 'normal') botao.removeAttribute('data-estado');
    else botao.setAttribute('data-estado', estado);
    // Erro: o motivo fica no aviso da barra e também no tooltip do botão.
    botao.title = estado === 'erro' && mensagem !== '' ? mensagem : TITULO_NORMAL;
    icone.innerHTML = estado === 'baixando' ? '<span class="ai-baixar-girando"></span>' : SVG_SETA;
    texto.textContent = TEXTO_POR_ESTADO[estado];
  }

  async function baixar(): Promise<void> {
    if (botao.hidden) return;
    if (pedidoEmCurso) {
      opcoes.aoOcupado?.(TEXTO_OCUPADO);
      return;
    }
    pedidoEmCurso = true;
    if (temporizador !== null) {
      window.clearTimeout(temporizador);
      temporizador = null;
    }
    definirEstado('baixando');
    opcoes.aoMudarOcupacao(true);
    let resultado: ResultadoDownload;
    try {
      resultado = lerResultadoDoDownload(await comPrazo(opcoes.aoClicar()));
    } catch {
      resultado = lerResultadoDoDownload(null);
    }
    pedidoEmCurso = false;
    definirEstado(resultado.ok ? 'sucesso' : 'erro', resultado.mensagem);
    opcoes.aoResultado(resultado);
    temporizador = window.setTimeout(
      () => {
        temporizador = null;
        definirEstado('normal');
        opcoes.aoMudarOcupacao(false);
      },
      resultado.ok ? DURACAO_RESULTADO_MS : DURACAO_RESULTADO_ERRO_MS
    );
  }

  botao.addEventListener('click', () => {
    void baixar();
  });

  return {
    elemento: botao,
    atualizarRota: (caminho) => {
      if (papel === 'baixar-pilula') {
        const oculto = !ehRotaDeMidia(caminho);
        if (botao.hidden !== oculto) botao.hidden = oculto;
      } else {
        botao.hidden = false;
      }
    },
  };
}
