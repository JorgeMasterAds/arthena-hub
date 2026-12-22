import { ErroApp } from '../../core/erros';
import { erroDeEspera } from './espera-instagram';

/**
 * Conversa com a API interna do Instagram Web, SÓ LEITURA, usando a sessão da própria conta (cookies da vista).
 * Este módulo é puro: quem faz a chamada de rede injeta um ClienteApi. Assim dá para testar com respostas falsas.
 * Nada aqui segue, deixa de seguir, curte, comenta ou envia mensagem. Isso é regra do produto.
 */

export const ORIGEM_INSTAGRAM = 'https://www.instagram.com';
/** Identificador do app web do Instagram, o mesmo que o próprio site manda. */
export const APP_ID_WEB = '936619743392459';

/** Resposta crua de uma chamada. json é null quando o corpo não é JSON. */
export interface RespostaApi {
  status: number;
  json: unknown;
}

/** Quem sabe falar com a rede. O processo principal implementa usando a sessão da conta. */
export interface ClienteApi {
  obter(caminho: string): Promise<RespostaApi>;
}

/** Cliente de uma conta: o ClienteApi com a espera guardada da conta por cima (ver criarRitmoDaConta). */
export type ClienteDaConta = ClienteApi;

/** Cabeçalhos fixos que o site manda em toda chamada de dados. X-CSRFToken e X-IG-WWW-Claim são lidos na própria página. */
const CABECALHOS_FIXOS_API: Record<string, string> = {
  Accept: '*/*',
  'X-IG-App-ID': APP_ID_WEB,
  'X-ASBD-ID': '359341',
  'X-Requested-With': 'XMLHttpRequest'
};

/** Cabeçalhos de uma chamada feita fora da página (ex.: diagnóstico sem login). Dentro da página, o script monta os seus. */
export function cabecalhosApi(csrf: string | null): Record<string, string> {
  const cabecalhos: Record<string, string> = { ...CABECALHOS_FIXOS_API, 'X-IG-WWW-Claim': '0' };
  if (csrf) cabecalhos['X-CSRFToken'] = csrf;
  return cabecalhos;
}

/** Caminhos (sem o domínio) das chamadas que o app usa. */
export const CAMINHOS_API = {
  perfil: (usuario: string) => `/api/v1/users/web_profile_info/?username=${encodeURIComponent(usuario)}`,
  infoUsuario: (id: string) => `/api/v1/users/${encodeURIComponent(id)}/info/`,
  seguidores: (id: string, quantidade: number, maxId: string | null) =>
    `/api/v1/friendships/${encodeURIComponent(id)}/followers/?count=${quantidade}${maxId ? `&max_id=${encodeURIComponent(maxId)}` : ''}&search_surface=follow_list_page`,
  seguindo: (id: string, quantidade: number, maxId: string | null) =>
    `/api/v1/friendships/${encodeURIComponent(id)}/following/?count=${quantidade}${maxId ? `&max_id=${encodeURIComponent(maxId)}` : ''}`,
  midia: (idMidia: string) => `/api/v1/media/${encodeURIComponent(idMidia)}/info/`,
  midiaGraphQL: (codigo: string) =>
    `/graphql/query/?doc_id=10015901848480474&variables=${encodeURIComponent(JSON.stringify({ shortcode: codigo }))}`,
  stories: (idUsuario: string) => `/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(idUsuario)}`
} as const;

/** Lê um valor desconhecido como objeto simples. Qualquer outra coisa vira null. */
export function comoObjeto(valor: unknown): Record<string, unknown> | null {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null;
}

export function comoLista(valor: unknown): unknown[] {
  return Array.isArray(valor) ? valor : [];
}

export function comoTexto(valor: unknown): string {
  return typeof valor === 'string' ? valor : '';
}

/** Número vindo como número ou como texto numérico. Qualquer outra coisa vira null. */
export function comoNumero(valor: unknown): number | null {
  if (typeof valor === 'number' && Number.isFinite(valor)) return valor;
  if (typeof valor === 'string' && valor.trim() !== '' && Number.isFinite(Number(valor))) return Number(valor);
  return null;
}

/** Identificador numérico como texto (o Instagram manda pk como número grande ou como texto). */
export function comoId(valor: unknown): string {
  if (typeof valor === 'string' && /^\d+$/.test(valor)) return valor;
  if (typeof valor === 'number' && Number.isSafeInteger(valor)) return String(valor);
  return '';
}

/**
 * Transforma a resposta crua em erro com mensagem pronta para a tela, ou null quando está tudo certo.
 * 401/403 ou login_required: a conta não está logada. 429 ou "wait a few minutes": o Instagram pediu para esperar.
 */
export function erroDaResposta(resposta: RespostaApi): ErroApp | null {
  const corpo = comoObjeto(resposta.json);
  const mensagem = comoTexto(corpo?.message).toLowerCase();
  if (resposta.status === 401 || corpo?.require_login === true || mensagem.includes('login_required')) {
    return new ErroApp('Esta conta não está logada no Instagram. Entre na conta e tente de novo.', 'IG_NAO_LOGADO');
  }
  // Verificação da conta (checkpoint, challenge, feedback_required): o pior sinal para bloqueio. A conta para por horas.
  if (ehPedidoDeVerificacao(corpo, mensagem)) {
    return new ErroApp(
      'O Instagram pediu para confirmar esta conta. Abra a conta na página do Instagram, resolva a verificação e só depois use as funções do app de novo.',
      'IG_VERIFICACAO'
    );
  }
  if (resposta.status === 429 || mensagem.includes('wait a few minutes') || mensagem.includes('rate limit')) {
    return new ErroApp(
      'O Instagram pediu para esperar um pouco. Aguarde alguns minutos antes de tentar de novo.',
      'IG_LIMITE'
    );
  }
  if (resposta.status === 404) {
    return new ErroApp('O Instagram não encontrou isso. O link pode estar errado ou o conteúdo foi apagado.', 'IG_NAO_ENCONTRADO');
  }
  if (resposta.status === 403) {
    return new ErroApp('O Instagram negou o acesso. O perfil pode ser privado ou a conta precisa entrar de novo.', 'IG_NEGADO');
  }
  if (resposta.status < 200 || resposta.status >= 300) {
    return new ErroApp(`O Instagram respondeu com erro (${resposta.status}). Tente de novo mais tarde.`, 'IG_FALHA');
  }
  if (corpo === null) {
    return new ErroApp('O Instagram respondeu de um jeito que o app não entendeu. Tente de novo mais tarde.', 'IG_FORMATO');
  }
  return null;
}

/** Termos que o Instagram usa quando trava a conta para verificação ou por suspeita de automação. */
const TERMOS_DE_VERIFICACAO = ['checkpoint_required', 'challenge_required', 'feedback_required', 'checkpoint', 'challenge'];

/** A resposta pede verificação da conta (checkpoint, challenge ou feedback_required, no corpo ou na mensagem). */
export function ehPedidoDeVerificacao(corpo: Record<string, unknown> | null, mensagem: string): boolean {
  if (corpo !== null && (corpo.checkpoint_url !== undefined || corpo.challenge !== undefined)) return true;
  const tipo = comoTexto(corpo?.error_type).toLowerCase();
  if (TERMOS_DE_VERIFICACAO.some((termo) => tipo.includes(termo))) return true;
  if (corpo?.spam === true) return true;
  return TERMOS_DE_VERIFICACAO.some((termo) => mensagem.includes(termo));
}

/** Chama o caminho e já devolve o JSON como objeto, ou lança ErroApp com mensagem pronta. */
export async function obterObjeto(cliente: ClienteApi, caminho: string): Promise<Record<string, unknown>> {
  const resposta = await cliente.obter(caminho);
  const erro = erroDaResposta(resposta);
  if (erro) throw erro;
  const corpo = comoObjeto(resposta.json);
  if (corpo === null) throw new ErroApp('Resposta vazia do Instagram.', 'IG_FORMATO');
  return corpo;
}

/** Caminho que a página pode chamar: só a API (/api/v1/), sem espaço, barra invertida, controle, ".." nem %2e. */
const CARACTERE_PROIBIDO_NO_CAMINHO = /[\s\\\u0000-\u001f\u007f]/;

export function caminhoDaApiValido(caminho: string): boolean {
  // %2e (em qualquer caixa) vira ponto na URL: %2e%2e sairia de /api/v1/ como "..".
  return (
    (caminho.startsWith('/api/v1/') || caminho.startsWith('/graphql/query')) &&
    !CARACTERE_PROIBIDO_NO_CAMINHO.test(caminho) &&
    !caminho.includes('..') &&
    !/%2e/i.test(caminho)
  );
}

/** Tempo máximo de uma chamada feita dentro da página (ms). */
const PRAZO_CHAMADA_NA_PAGINA_MS = 25_000;

/**
 * Script para rodar DENTRO da página da conta (executeJavaScript). O fetch sai com o contexto da própria página
 * (cookies, sessionStorage, cabeçalhos de navegador), como se fosse o site chamando. Devolve { status, url, texto }.
 * O caminho entra como texto JSON e só passa se for da API.
 */
export function montarScriptFetch(caminho: string): string {
  if (!caminhoDaApiValido(caminho)) throw new ErroApp('Endereço do Instagram não permitido.', 'IG_CAMINHO');
  return `(async () => {
  const lerCookie = (nome) => {
    const achado = document.cookie.split('; ').find((parte) => parte.startsWith(nome + '='));
    return achado ? achado.slice(nome.length + 1) : null;
  };
  const cabecalhos = ${JSON.stringify(CABECALHOS_FIXOS_API)};
  const csrf = lerCookie('csrftoken');
  if (csrf) cabecalhos['X-CSRFToken'] = csrf;
  let claimDaPagina = null;
  try {
    claimDaPagina = sessionStorage.getItem('www-claim-v2');
  } catch {
    claimDaPagina = null;
  }
  cabecalhos['X-IG-WWW-Claim'] = claimDaPagina || globalThis.__arthenaWwwClaim || '0';
  const resposta = await fetch(${JSON.stringify(caminho)}, {
    method: 'GET',
    credentials: 'include',
    headers: cabecalhos,
    signal: AbortSignal.timeout(${PRAZO_CHAMADA_NA_PAGINA_MS})
  });
  const claimVisto = resposta.headers.get('x-ig-set-www-claim');
  if (claimVisto) globalThis.__arthenaWwwClaim = claimVisto;
  const texto = await resposta.text();
  return { status: resposta.status, url: resposta.url, texto };
})()`;
}

/** Lê o que a página devolveu. Forma errada significa que a ponte não respondeu como esperado: erro de rede. */
export function respostaDaPagina(bruto: unknown): RespostaApi {
  const pagina = comoObjeto(bruto);
  if (pagina === null || typeof pagina.status !== 'number' || typeof pagina.url !== 'string' || typeof pagina.texto !== 'string') {
    throw new ErroApp('Não consegui falar com o Instagram. Confira a internet e tente de novo.', 'IG_REDE');
  }
  // O Instagram manda para a página de login quando a conta não está logada.
  if (pagina.url.includes('/accounts/login')) return { status: 401, json: null };
  let json: unknown = null;
  try {
    json = JSON.parse(pagina.texto);
  } catch {
    json = null;
  }
  return { status: pagina.status, json };
}

/** Intervalo entre duas chamadas da mesma conta: sorteado entre 1,5 e 2,5 s. */
export const INTERVALO_MIN_MS = 1500;
export const INTERVALO_MAX_MS = 2500;
export interface OpcoesRitmo {
  agora(): number;
  esperar(ms: number): Promise<void>;
  /** Número entre 0 e 1 para sortear o intervalo (Math.random no app). */
  sortear(): number;
  /** Até quando a conta está em espera (guardado em disco), ou nulo. Lido antes de cada chamada. */
  esperaAte(): Promise<Date | null>;
  /**
   * Chamado quando o Instagram pede espera de verdade (429 ou aviso de limite). Guarda a espera da conta e anota o
   * sinal, com o rótulo da chamada.
   */
  aoPedirEspera(trecho: string, chamada?: { rotulo: string }): Promise<unknown>;
}

/** Trecho curto do limite para o diagnóstico. Nunca o corpo da resposta. */
export function trechoDoLimite(resposta: RespostaApi): string {
  if (resposta.status === 429) return 'HTTP 429';
  const corpo = comoObjeto(resposta.json);
  const mensagem = comoTexto(corpo?.message).toLowerCase();
  if (ehPedidoDeVerificacao(corpo, mensagem)) return 'verificacao';
  if (mensagem.includes('wait a few minutes')) return 'wait a few minutes';
  if (mensagem.includes('rate limit')) return 'rate limit';
  return 'limite';
}

/** Info de um usuário pelo id numérico (/api/v1/users/<id>/info/). */
const INFO_DO_USUARIO = /^\/api\/v1\/users\/\d+\/info\//;

/** Rótulo curto da chamada para o diagnóstico: só o tipo da leitura, sem ids nem usuário. */
export function rotuloDaChamada(caminho: string): string {
  if (caminho.startsWith('/api/v1/users/web_profile_info/')) return 'perfil-publico';
  if (INFO_DO_USUARIO.test(caminho)) return 'perfil-conta';
  if (caminho.startsWith('/api/v1/feed/user/')) return 'feed-posts';
  if (caminho.startsWith('/api/v1/feed/reels_media/')) return 'stories';
  if (/^\/api\/v1\/media\/[^/]+\/info\//.test(caminho)) return 'midia';
  if (/^\/api\/v1\/friendships\/[^/]+\/followers\//.test(caminho)) return 'seguidores';
  if (/^\/api\/v1\/friendships\/[^/]+\/following\//.test(caminho)) return 'seguindo';
  return 'outra';
}

/**
 * Ritmo de uma conta, em volta do cliente que chama o Instagram.
 * - Fila: uma chamada por vez, com intervalo sorteado entre as chamadas.
 * - Espera: antes de cada chamada, confere a espera guardada da conta. Com espera ativa, nada sai: a chamada
 *   falha com IG_ESPERA e a hora de volta.
 * - Pedido real de espera (429 ou aviso de limite) vai para aoPedirEspera, que grava a espera no disco.
 * Um criarRitmoDaConta por conta: é ele que guarda a fila.
 */
export function criarRitmoDaConta(base: ClienteApi, opcoes: OpcoesRitmo): ClienteDaConta {
  let fila: Promise<unknown> = Promise.resolve();
  let ultimoFim = Number.NEGATIVE_INFINITY;
  return {
    obter(caminho: string): Promise<RespostaApi> {
      const vez = fila.then(async (): Promise<RespostaApi> => {
        const intervalo = INTERVALO_MIN_MS + opcoes.sortear() * (INTERVALO_MAX_MS - INTERVALO_MIN_MS);
        const faltam = ultimoFim + intervalo - opcoes.agora();
        if (faltam > 0) await opcoes.esperar(faltam);
        // Conferido depois da pausa: uma espera registrada por uma chamada que estava na fila vale para esta.
        const ate = await opcoes.esperaAte();
        if (ate !== null) throw erroDeEspera(ate, new Date(opcoes.agora()));
        const resposta = await base.obter(caminho).finally(() => {
          ultimoFim = opcoes.agora();
        });
        const codigo = erroDaResposta(resposta)?.codigo;
        if (codigo === 'IG_LIMITE' || codigo === 'IG_VERIFICACAO') {
          await opcoes.aoPedirEspera(trechoDoLimite(resposta), { rotulo: rotuloDaChamada(caminho) }).catch(() => undefined);
        }
        return resposta;
      });
      fila = vez.catch(() => undefined);
      return vez;
    }
  };
}
