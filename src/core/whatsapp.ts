import type { MensagemConversa, RespostaPonteWhatsApp } from './tipos';

const LIMITE_PADRAO_MENSAGENS = 30;
const LIMITE_MINIMO_MENSAGENS = 1;
const LIMITE_MAXIMO_MENSAGENS = 500;

/** Hora entre colchetes, data, autor e dois-pontos no fim do texto, como a página do WhatsApp grava. */
const EXPRESSAO_CABECALHO = /^\[(\d{2}:\d{2}),\s*(\d{2}\/\d{2}\/\d{4})\](.*):$/;

/** Marcas invisíveis de direção de texto (esquerda para direita e direita para esquerda). */
const EXPRESSAO_MARCAS_DIRECAO = /[‎‏]/g;

/** Lê o cabeçalho que a página do WhatsApp guarda em cada mensagem. Devolve null se o formato não casar. */
export function interpretarCabecalhoMensagem(meta: string): { autor: string; hora: string; data: string } | null {
  const texto = meta.replace(EXPRESSAO_MARCAS_DIRECAO, '').trim();
  const casamento = EXPRESSAO_CABECALHO.exec(texto);
  if (!casamento) {
    return null;
  }
  const [, hora, data, autorBruto] = casamento;
  const autor = autorBruto.trim();
  if (autor === '') {
    return null;
  }
  return { autor, hora, data };
}

/** Subtítulos do cabeçalho do WhatsApp que não são nome de contato. */
const SUBTITULOS_QUE_NAO_SAO_NOME = new Set(['conta comercial', 'conta comercial oficial', 'business account']);

/** Nome do contato sem espaços repetidos nem marcas invisíveis. Vazio ou nulo vira null. */
export function normalizarTituloContato(texto: string | null | undefined): string | null {
  if (texto === null || texto === undefined) {
    return null;
  }
  const limpo = texto.replace(EXPRESSAO_MARCAS_DIRECAO, '').replace(/\s+/g, ' ').trim();
  return limpo === '' || SUBTITULOS_QUE_NAO_SAO_NOME.has(limpo.toLowerCase()) ? null : limpo;
}

/** Últimas mensagens da conversa, na mesma ordem. Sem limite informado, usa 30. O limite fica entre 1 e 500 (a exportação pede 500; as outras leituras, 30). */
export function limitarMensagens(mensagens: MensagemConversa[], limite: number | undefined): MensagemConversa[] {
  const quantidade =
    limite === undefined || Number.isNaN(limite)
      ? LIMITE_PADRAO_MENSAGENS
      : Math.min(LIMITE_MAXIMO_MENSAGENS, Math.max(LIMITE_MINIMO_MENSAGENS, Math.trunc(limite)));
  return mensagens.slice(-quantidade);
}

/** Lê um campo de um dado recebido de outro processo. Se o dado não for objeto, devolve undefined. */
export function campo(dados: unknown, nome: string): unknown {
  if (typeof dados !== 'object' || dados === null) {
    return undefined;
  }
  return (dados as Record<string, unknown>)[nome];
}

/**
 * Confere o formato da resposta antes de usá-la. Devolve null se faltar requisicaoId ou ok.
 * O @lid e o aviso de grupo passam adiante: sem eles, contato sem número nunca era achado e grupo virava contato.
 */
export function lerResposta(dados: unknown): RespostaPonteWhatsApp | null {
  const requisicaoId = campo(dados, 'requisicaoId');
  const ok = campo(dados, 'ok');
  if (typeof requisicaoId !== 'string' || typeof ok !== 'boolean') {
    return null;
  }
  const erro = campo(dados, 'erro');
  const mensagens = campo(dados, 'mensagens');
  const contato = campo(dados, 'contato');
  const telefone = campo(dados, 'telefone');
  const lid = campo(dados, 'lid');
  const grupo = campo(dados, 'grupo');
  return {
    requisicaoId,
    ok,
    erro: typeof erro === 'string' && erro.trim() !== '' ? erro : undefined,
    mensagens: Array.isArray(mensagens) ? (mensagens as MensagemConversa[]) : undefined,
    contato: typeof contato === 'string' ? contato : null,
    telefone: typeof telefone === 'string' ? telefone : null,
    lid: typeof lid === 'string' ? lid : null,
    grupo: grupo === true,
  };
}
