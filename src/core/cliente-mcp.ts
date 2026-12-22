/**
 * Cliente de servidor MCP por HTTP (Streamable HTTP, JSON-RPC 2.0).
 *
 * Puro: não importa Electron nem Node, e recebe o fetch por parâmetro (os testes usam um fetch falso).
 * Regras:
 * - o token Bearer não sai deste arquivo: não é impresso nem entra em mensagem de erro;
 * - nenhuma função lança: a falha vira { ok: false, mensagem } em português;
 * - cada pedido tem tempo limite (15 segundos, salvo se o chamador passar outro).
 */

import { ErroChamadaDescartada, ErroLimiteChamadas, type Limitador } from './limite-chamadas';

/** Tempo máximo de cada pedido ao servidor MCP. */
export const TEMPO_LIMITE_MCP_MS = 15_000;

/** Versão do protocolo que o cliente pede. O servidor responde com a versão que ele aceita. */
const VERSAO_PROTOCOLO_PEDIDA = '2025-03-26';

/** Quantas páginas de ferramentas o cliente lê, no máximo. */
const LIMITE_PAGINAS_FERRAMENTAS = 10;

/** Causa de uma falha que quem chama pode tratar: token recusado (401) ou pedidos demais (429). */
export type CodigoFalhaMcp = 'TOKEN_RECUSADO' | 'LIMITE_CHAMADAS' | 'CHAMADA_DESCARTADA';

export type ResultadoMcp<T> =
  | { ok: true; valor: T }
  | { ok: false; mensagem: string; codigo?: CodigoFalhaMcp; segundos?: number };

export interface InfoServidorMcp {
  /** Nome que o servidor usa para se apresentar. */
  nome: string;
  /** Versão do protocolo usada na resposta do servidor. */
  versaoProtocolo: string;
}

export interface FerramentaMcp {
  nome: string;
  descricao: string;
}

export interface RespostaFerramentaMcp {
  /** Textos do conteúdo da resposta, juntos. Em geral é um JSON. */
  texto: string;
  /** structuredContent, quando o servidor envia. Senão, null. */
  estruturado: unknown;
}

export type FetchMcp = (url: string, init: RequestInit) => Promise<Response>;

export interface OpcoesClienteMcp {
  url: string;
  bearer: string;
  /** Padrão: o fetch global. Os testes passam um fetch falso. */
  fetch?: FetchMcp;
  /** Padrão: TEMPO_LIMITE_MCP_MS. */
  tempoLimiteMs?: number;
  /** Limite de requisições. Cada POST ao servidor passa por ele, inclusive initialize e notificações. */
  limitador?: Limitador;
}

export interface ClienteMcp {
  /** Abre a sessão (initialize e notifications/initialized). Chamar de novo reaproveita a sessão aberta. */
  iniciar(): Promise<ResultadoMcp<InfoServidorMcp>>;
  listarFerramentas(): Promise<ResultadoMcp<FerramentaMcp[]>>;
  chamarFerramenta(nome: string, argumentos: Record<string, unknown>): Promise<ResultadoMcp<RespostaFerramentaMcp>>;
}

/** Mensagem JSON-RPC recebida do servidor. */
export interface MensagemRpc {
  id?: unknown;
  result?: unknown;
  error?: { code?: unknown; message?: unknown };
  method?: unknown;
}

const MENSAGEM_SEM_CONEXAO = 'Não consegui conectar ao servidor MCP. Confira a URL e a conexão com a internet.';
const MENSAGEM_TEMPO_LIMITE = 'O servidor MCP não respondeu a tempo. Confira a conexão e tente de novo.';
const MENSAGEM_TOKEN_RECUSADO = 'A chave do Nexus não foi aceita. Confira em Configurações.';
const MENSAGEM_ACESSO_NEGADO = 'A chave do Nexus não foi aceita. Confira em Configurações.';
const MENSAGEM_ENDERECO_MUDOU = 'O Nexus está fora do ar ou mudou o endereço (erro 405). Tente de novo em alguns minutos.';
const MENSAGEM_FORA_DO_AR = 'O Nexus está fora do ar agora. Tente de novo em alguns minutos.';
const MENSAGEM_MUITAS_CHAMADAS = 'O servidor MCP recebeu chamadas demais (429). Tente de novo em um minuto.';
const MENSAGEM_SESSAO_ENCERRADA = 'A sessão com o servidor MCP foi encerrada. Tente de novo.';
const MENSAGEM_SEM_RESPOSTA = 'O servidor MCP não devolveu a resposta esperada.';
const MENSAGEM_FORMATO = 'O servidor MCP respondeu em um formato que não consigo ler.';

/** Falha interna. Quando a sessão expirou no servidor, sessaoEncerrada permite refazer a sessão uma vez. */
type Interno<T> =
  | { ok: true; valor: T }
  | { ok: false; mensagem: string; sessaoEncerrada?: boolean; codigo?: CodigoFalhaMcp; segundos?: number };

function ehObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

/**
 * Segundos de espera do cabeçalho Retry-After: número de segundos ou data HTTP. Null quando o cabeçalho não existe
 * ou não se entende, para não inventar um tempo.
 */
function segundosDeRetryAfter(valor: string | null, agora: number = Date.now()): number | null {
  const texto = (valor ?? '').trim();
  if (texto === '') {
    return null;
  }
  if (/^\d+$/.test(texto)) {
    return Number(texto);
  }
  const data = Date.parse(texto);
  return Number.isNaN(data) ? null : Math.max(0, Math.ceil((data - agora) / 1000));
}

/** Erro de transporte: estouro de tempo vira mensagem própria; o resto vira falha de conexão. */
function mensagemDeTransporte(erro: unknown): string {
  const nome = ehObjeto(erro) && typeof erro.name === 'string' ? erro.name : '';
  return nome === 'TimeoutError' || nome === 'AbortError' ? MENSAGEM_TEMPO_LIMITE : MENSAGEM_SEM_CONEXAO;
}

/** Detalhe de erro que o servidor manda em JSON, sem o cabeçalho de autorização. Curto para caber na tela. */
function detalheDeErroJson(corpo: string): string | null {
  try {
    const dados: unknown = JSON.parse(corpo);
    if (!ehObjeto(dados)) return null;
    if (typeof dados.error === 'string' && dados.error.trim() !== '') return dados.error.trim().slice(0, 200);
    if (ehObjeto(dados.error) && typeof dados.error.message === 'string' && dados.error.message.trim() !== '') {
      return dados.error.message.trim().slice(0, 200);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Mensagem em português simples para uma resposta de erro do servidor: chave recusada (401 e 403), endereço que não
 * aceita mais o pedido (405) e servidor fora do ar (5xx). Os outros erros mostram o código e o detalhe que o servidor mandou.
 */
export function mensagemDeHttp(status: number, corpo: string): string {
  if (status === 401) return MENSAGEM_TOKEN_RECUSADO;
  if (status === 403) return MENSAGEM_ACESSO_NEGADO;
  if (status === 405) return MENSAGEM_ENDERECO_MUDOU;
  if (status >= 500) return MENSAGEM_FORA_DO_AR;
  const detalhe = detalheDeErroJson(corpo);
  return `O servidor MCP respondeu com erro (HTTP ${status})${detalhe === null ? '.' : `: ${detalhe}`}`;
}

function mensagemDeErroRpc(erro: { message?: unknown }): string {
  const detalhe =
    typeof erro.message === 'string' && erro.message.trim() !== '' ? erro.message.trim() : 'motivo não informado';
  return `O servidor MCP recusou a chamada: ${detalhe}`;
}

/** Lê os eventos de um corpo SSE (linhas "data:") e devolve as mensagens JSON-RPC que vieram nele. */
function lerEventosSse(texto: string): MensagemRpc[] {
  const mensagens: MensagemRpc[] = [];
  for (const evento of texto.split(/\r?\n\r?\n/)) {
    const dados = evento
      .split(/\r?\n/)
      .filter((linha) => linha.startsWith('data:'))
      .map((linha) => linha.slice(5).replace(/^ /, ''))
      .join('\n');
    if (dados === '') {
      continue;
    }
    try {
      const objeto: unknown = JSON.parse(dados);
      if (ehObjeto(objeto)) {
        mensagens.push(objeto as MensagemRpc);
      }
    } catch {
      // Evento que não é JSON: ignora.
    }
  }
  return mensagens;
}

/**
 * Lê o corpo de uma resposta do servidor. Aceita JSON (uma mensagem ou um lote) e SSE (text/event-stream).
 * Devolve null quando o corpo não tem formato reconhecível. Corpo vazio devolve lista vazia.
 */
export function lerCorpoRpc(tipoConteudo: string, corpo: string): MensagemRpc[] | null {
  const texto = corpo.trim();
  if (texto === '') {
    return [];
  }
  if (tipoConteudo.toLowerCase().includes('text/event-stream')) {
    return lerEventosSse(texto);
  }
  let dados: unknown;
  try {
    dados = JSON.parse(texto);
  } catch {
    // Alguns servidores mandam SSE com outro tipo de conteúdo: tenta ler como SSE antes de desistir.
    return texto.includes('data:') ? lerEventosSse(texto) : null;
  }
  if (Array.isArray(dados)) {
    return dados.filter(ehObjeto) as MensagemRpc[];
  }
  return ehObjeto(dados) ? [dados as MensagemRpc] : null;
}

function lerInfoInicializacao(valor: unknown): InfoServidorMcp {
  const resposta = ehObjeto(valor) ? valor : {};
  const info = ehObjeto(resposta.serverInfo) ? resposta.serverInfo : {};
  return {
    nome: typeof info.name === 'string' && info.name.trim() !== '' ? info.name.trim() : 'servidor MCP',
    versaoProtocolo:
      typeof resposta.protocolVersion === 'string' ? resposta.protocolVersion : VERSAO_PROTOCOLO_PEDIDA,
  };
}

function lerListaDeFerramentas(
  valor: unknown
): { ferramentas: FerramentaMcp[]; proximoCursor: string | null } | null {
  if (!ehObjeto(valor) || !Array.isArray(valor.tools)) {
    return null;
  }
  const ferramentas: FerramentaMcp[] = [];
  for (const item of valor.tools) {
    if (!ehObjeto(item) || typeof item.name !== 'string' || item.name === '') {
      continue;
    }
    ferramentas.push({ nome: item.name, descricao: typeof item.description === 'string' ? item.description : '' });
  }
  const proximoCursor = typeof valor.nextCursor === 'string' && valor.nextCursor !== '' ? valor.nextCursor : null;
  return { ferramentas, proximoCursor };
}

function lerResultadoDeFerramenta(valor: unknown): ResultadoMcp<RespostaFerramentaMcp> {
  if (!ehObjeto(valor)) {
    return { ok: false, mensagem: MENSAGEM_FORMATO };
  }
  const conteudo = Array.isArray(valor.content) ? valor.content : [];
  const texto = conteudo
    .filter(ehObjeto)
    .filter((parte) => parte.type === 'text' && typeof parte.text === 'string')
    .map((parte) => String(parte.text))
    .join('\n');
  if (valor.isError === true) {
    return { ok: false, mensagem: `A ferramenta devolveu um erro: ${texto.trim().slice(0, 300) || 'sem detalhes'}` };
  }
  return { ok: true, valor: { texto, estruturado: valor.structuredContent ?? null } };
}

/**
 * Cria um cliente para um servidor MCP HTTP. A sessão é aberta na primeira chamada e reaproveitada.
 * Se o servidor encerrar a sessão (HTTP 404 com sessão ativa), a sessão é refeita uma vez.
 */
export function criarClienteMcp(opcoes: OpcoesClienteMcp): ClienteMcp {
  const url = opcoes.url;
  // Aceita o token com ou sem o prefixo "Bearer ". O prefixo é montado aqui, uma vez.
  const token = opcoes.bearer.replace(/^Bearer\s+/i, '').trim();
  const buscar: FetchMcp = opcoes.fetch ?? ((endereco, init) => fetch(endereco, init));
  const tempoLimite = opcoes.tempoLimiteMs ?? TEMPO_LIMITE_MCP_MS;
  const limitador = opcoes.limitador;

  let sessaoId: string | null = null;
  let versaoProtocolo: string | null = null;
  let sessaoIniciada: Promise<ResultadoMcp<InfoServidorMcp>> | null = null;
  let proximoId = 1;

  function cabecalhos(): Record<string, string> {
    const lista: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
    };
    if (sessaoId !== null) {
      lista['Mcp-Session-Id'] = sessaoId;
    }
    if (versaoProtocolo !== null) {
      lista['MCP-Protocol-Version'] = versaoProtocolo;
    }
    return lista;
  }

  /**
   * Envia uma mensagem JSON-RPC. Quando esperaCorpo é false (notificação), o corpo da resposta não importa:
   * o servidor pode responder com 202 vazio ou com um erro que não se aplica a notificações.
   */
  async function enviar(mensagem: Record<string, unknown>, esperaCorpo: boolean): Promise<Interno<MensagemRpc[]>> {
    // Cada POST entra na fila do limite. Cabeçalhos e tempo limite são montados na hora do envio, não antes da espera.
    // Relógio próprio em vez de AbortSignal.timeout: aquele timer não segura o processo (unref), então um
    // servidor travado podia deixar a promessa pendente para sempre. Este é limpo no fim do pedido.
    const controle = new AbortController();
    let relogio: ReturnType<typeof setTimeout> | null = null;
    const enviarAgora = () => {
      relogio = setTimeout(
        () => controle.abort(new DOMException('Tempo limite do servidor MCP', 'TimeoutError')),
        tempoLimite
      );
      return buscar(url, {
        method: 'POST',
        headers: cabecalhos(),
        body: JSON.stringify(mensagem),
        signal: controle.signal,
      });
    };
    try {
      return await enviarComRelogio();
    } finally {
      if (relogio !== null) clearTimeout(relogio);
    }

    async function enviarComRelogio(): Promise<Interno<MensagemRpc[]>> {
      let resposta: Response;
      try {
        resposta = await (limitador === undefined ? enviarAgora() : limitador.executar(enviarAgora));
      } catch (erro) {
        if (erro instanceof ErroLimiteChamadas) {
          return { ok: false, mensagem: MENSAGEM_MUITAS_CHAMADAS, codigo: 'LIMITE_CHAMADAS', segundos: erro.segundos };
        }
        if (erro instanceof ErroChamadaDescartada) {
          return { ok: false, mensagem: 'Chamada de fundo descartada.', codigo: 'CHAMADA_DESCARTADA' };
        }
        return { ok: false, mensagem: mensagemDeTransporte(erro) };
      }
      const idRecebido = resposta.headers.get('mcp-session-id');
      if (idRecebido !== null && idRecebido !== '') {
        sessaoId = idRecebido;
      }
      if (resposta.status === 401) {
        return { ok: false, mensagem: MENSAGEM_TOKEN_RECUSADO, codigo: 'TOKEN_RECUSADO' };
      }
      if (resposta.status === 403) {
        return { ok: false, mensagem: MENSAGEM_ACESSO_NEGADO };
      }
      if (resposta.status === 429) {
        const segundos = segundosDeRetryAfter(resposta.headers.get('retry-after'));
        return {
          ok: false,
          mensagem: MENSAGEM_MUITAS_CHAMADAS,
          codigo: 'LIMITE_CHAMADAS',
          ...(segundos === null ? {} : { segundos }),
        };
      }
      if (resposta.status === 404 && sessaoId !== null) {
        return { ok: false, mensagem: MENSAGEM_SESSAO_ENCERRADA, sessaoEncerrada: true };
      }
      let corpo: string;
      try {
        corpo = await resposta.text();
      } catch (erro) {
        return { ok: false, mensagem: mensagemDeTransporte(erro) };
      }
      if (!esperaCorpo || resposta.status === 202 || resposta.status === 204) {
        return { ok: true, valor: [] };
      }
      if (resposta.status >= 400) {
        return { ok: false, mensagem: mensagemDeHttp(resposta.status, corpo) };
      }
      const mensagens = lerCorpoRpc(resposta.headers.get('content-type') ?? '', corpo);
      if (mensagens === null) {
        return { ok: false, mensagem: MENSAGEM_FORMATO };
      }
      return { ok: true, valor: mensagens };
    }
  }

  async function chamarRpc(metodo: string, params: unknown): Promise<Interno<unknown>> {
    const id = proximoId;
    proximoId += 1;
    const envio = await enviar({ jsonrpc: '2.0', id, method: metodo, params }, true);
    if (!envio.ok) {
      return envio;
    }
    const resposta = envio.valor.find(
      (mensagem) => mensagem.id === id && (mensagem.result !== undefined || mensagem.error !== undefined)
    );
    if (resposta === undefined) {
      return { ok: false, mensagem: MENSAGEM_SEM_RESPOSTA };
    }
    if (resposta.error !== undefined) {
      return { ok: false, mensagem: mensagemDeErroRpc(resposta.error) };
    }
    return { ok: true, valor: resposta.result };
  }

  async function iniciarSessao(): Promise<Interno<InfoServidorMcp>> {
    const inicio = await chamarRpc('initialize', {
      protocolVersion: VERSAO_PROTOCOLO_PEDIDA,
      capabilities: {},
      clientInfo: { name: 'Arthena Hub', version: '1.1.0' },
    });
    if (!inicio.ok) {
      return inicio;
    }
    const info = lerInfoInicializacao(inicio.valor);
    versaoProtocolo = info.versaoProtocolo;
    const aviso = await enviar({ jsonrpc: '2.0', method: 'notifications/initialized' }, false);
    if (!aviso.ok) {
      return aviso;
    }
    return { ok: true, valor: info };
  }

  function garantirSessao(): Promise<ResultadoMcp<InfoServidorMcp>> {
    if (sessaoIniciada === null) {
      sessaoIniciada = iniciarSessao().then((resultado) => {
        if (!resultado.ok) {
          // Falha não fica guardada: a próxima chamada tenta de novo.
          sessaoIniciada = null;
        }
        return resultado;
      });
    }
    return sessaoIniciada;
  }

  function reiniciarSessao(): void {
    sessaoId = null;
    versaoProtocolo = null;
    sessaoIniciada = null;
  }

  async function pedir(metodo: string, params: unknown): Promise<ResultadoMcp<unknown>> {
    const sessao = await garantirSessao();
    if (!sessao.ok) {
      return sessao;
    }
    let resposta = await chamarRpc(metodo, params);
    if (!resposta.ok && resposta.sessaoEncerrada === true) {
      reiniciarSessao();
      const nova = await garantirSessao();
      if (!nova.ok) {
        return nova;
      }
      resposta = await chamarRpc(metodo, params);
    }
    if (resposta.ok) {
      return { ok: true, valor: resposta.valor };
    }
    return {
      ok: false,
      mensagem: resposta.mensagem,
      ...(resposta.codigo === undefined ? {} : { codigo: resposta.codigo }),
      ...(resposta.segundos === undefined ? {} : { segundos: resposta.segundos }),
    };
  }

  return {
    iniciar: () => garantirSessao(),

    async listarFerramentas() {
      const ferramentas: FerramentaMcp[] = [];
      let cursor: string | null = null;
      for (let pagina = 0; pagina < LIMITE_PAGINAS_FERRAMENTAS; pagina += 1) {
        const resposta = await pedir('tools/list', cursor === null ? {} : { cursor });
        if (!resposta.ok) {
          return resposta;
        }
        const lidas = lerListaDeFerramentas(resposta.valor);
        if (lidas === null) {
          return { ok: false, mensagem: MENSAGEM_FORMATO };
        }
        ferramentas.push(...lidas.ferramentas);
        if (lidas.proximoCursor === null) {
          return { ok: true, valor: ferramentas };
        }
        cursor = lidas.proximoCursor;
      }
      return { ok: true, valor: ferramentas };
    },

    async chamarFerramenta(nome, argumentos) {
      const resposta = await pedir('tools/call', { name: nome, arguments: argumentos });
      if (!resposta.ok) {
        return resposta;
      }
      return lerResultadoDeFerramenta(resposta.valor);
    },
  };
}
