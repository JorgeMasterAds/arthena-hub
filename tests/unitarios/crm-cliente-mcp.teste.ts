import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { criarClienteMcp, lerCorpoRpc, mensagemDeHttp } from '../../src/core/cliente-mcp';
import { criarLimitador } from '../../src/core/limite-chamadas';

const TOKEN_FICTICIO = 'teste-token';

interface Chamada {
  metodo: string | null;
  cabecalhos: Record<string, string>;
  corpo: Record<string, unknown>;
}

type Tratador = (chamada: Chamada) => Response | Promise<Response>;

function json(corpo: unknown, status = 200, cabecalhos: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'content-type': 'application/json', ...cabecalhos },
  });
}

/** Servidor simulado: registra cada pedido e responde com o tratador. Não guarda nada além disso. */
function servidorFalso(tratar: Tratador) {
  const chamadas: Chamada[] = [];
  const fetchFalso = async (_url: string, init: RequestInit): Promise<Response> => {
    const cabecalhos: Record<string, string> = {};
    new Headers(init.headers).forEach((valor, nome) => {
      cabecalhos[nome] = valor;
    });
    const corpo = JSON.parse(String(init.body)) as Record<string, unknown>;
    const chamada: Chamada = {
      metodo: typeof corpo.method === 'string' ? corpo.method : null,
      cabecalhos,
      corpo,
    };
    chamadas.push(chamada);
    return tratar(chamada);
  };
  return { fetch: fetchFalso, chamadas };
}

/** Resposta padrão do Nexus: initialize, notificação com erro (como o servidor real responde) e tools/list. */
function tratadorPadrao(ferramentas: unknown[] = [{ name: 'search_leads', description: 'Busca leads' }]): Tratador {
  return ({ metodo, corpo }) => {
    if (metodo === 'initialize') {
      return json({
        jsonrpc: '2.0',
        id: corpo.id,
        result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'Nexus Teste' } },
      });
    }
    if (metodo === 'notifications/initialized') {
      return json({ jsonrpc: '2.0', error: { code: -32601, message: 'Method not found' } });
    }
    if (metodo === 'tools/list') {
      return json({ jsonrpc: '2.0', id: corpo.id, result: { tools: ferramentas } });
    }
    return json({ jsonrpc: '2.0', id: corpo.id, error: { code: -32601, message: 'Method not found' } });
  };
}

const URL_TESTE = 'https://servidor-teste.exemplo/api/mcp';

describe('cliente MCP: sessão e cabeçalhos', () => {
  it('faz initialize, notificação e tools/list, com o Bearer', async () => {
    const servidor = servidorFalso(tratadorPadrao());
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: servidor.fetch });
    const ferramentas = await cliente.listarFerramentas();
    assert.deepEqual(
      servidor.chamadas.map((chamada) => chamada.metodo),
      ['initialize', 'notifications/initialized', 'tools/list']
    );
    assert.equal(servidor.chamadas[0]?.cabecalhos.authorization, `Bearer ${TOKEN_FICTICIO}`);
    assert.equal(servidor.chamadas[0]?.cabecalhos['content-type'], 'application/json');
    assert.match(servidor.chamadas[0]?.cabecalhos.accept ?? '', /text\/event-stream/);
    assert.deepEqual(ferramentas, { ok: true, valor: [{ nome: 'search_leads', descricao: 'Busca leads' }] });
  });

  it('aceita o token já com o prefixo Bearer, sem duplicar', async () => {
    const servidor = servidorFalso(tratadorPadrao());
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: `Bearer ${TOKEN_FICTICIO}`, fetch: servidor.fetch });
    await cliente.listarFerramentas();
    assert.equal(servidor.chamadas[0]?.cabecalhos.authorization, `Bearer ${TOKEN_FICTICIO}`);
  });

  it('reenvia o Mcp-Session-Id que o servidor devolve', async () => {
    const servidor = servidorFalso(({ metodo, corpo }) => {
      if (metodo === 'initialize') {
        return json(
          { jsonrpc: '2.0', id: corpo.id, result: { protocolVersion: '2025-03-26', serverInfo: { name: 'X' } } },
          200,
          { 'mcp-session-id': 'sessao-1' }
        );
      }
      if (metodo === 'notifications/initialized') {
        return new Response(null, { status: 202 });
      }
      return json({ jsonrpc: '2.0', id: corpo.id, result: { tools: [] } });
    });
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: servidor.fetch });
    await cliente.listarFerramentas();
    assert.equal(servidor.chamadas[2]?.cabecalhos['mcp-session-id'], 'sessao-1');
    assert.equal(servidor.chamadas[2]?.cabecalhos['mcp-protocol-version'], '2025-03-26');
  });

  it('refaz a sessão uma vez quando o servidor a encerra (404)', async () => {
    let sessaoValida = 's1';
    let contador = 0;
    const servidor = servidorFalso(({ metodo, cabecalhos, corpo }) => {
      if (metodo === 'initialize') {
        contador += 1;
        sessaoValida = `s${contador}`;
        return json(
          { jsonrpc: '2.0', id: corpo.id, result: { protocolVersion: '2025-03-26', serverInfo: { name: 'X' } } },
          200,
          { 'mcp-session-id': sessaoValida }
        );
      }
      if (metodo === 'notifications/initialized') {
        return new Response(null, { status: 202 });
      }
      if (cabecalhos['mcp-session-id'] !== sessaoValida) {
        return json({ error: 'Session not found' }, 404);
      }
      return json({ jsonrpc: '2.0', id: corpo.id, result: { tools: [{ name: 'ok' }] } });
    });
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: servidor.fetch });
    assert.equal((await cliente.iniciar()).ok, true);
    sessaoValida = 'outra';
    const ferramentas = await cliente.listarFerramentas();
    assert.deepEqual(ferramentas, { ok: true, valor: [{ nome: 'ok', descricao: '' }] });
    assert.equal(servidor.chamadas.filter((chamada) => chamada.metodo === 'initialize').length, 2);
  });
});

describe('cliente MCP: formatos de resposta', () => {
  it('lê resposta em SSE e ignora notificações antes da resposta', async () => {
    const servidor = servidorFalso(({ metodo, corpo }) => {
      if (metodo === 'initialize') {
        return json({ jsonrpc: '2.0', id: corpo.id, result: { protocolVersion: '2025-03-26', serverInfo: { name: 'X' } } });
      }
      if (metodo === 'notifications/initialized') {
        return new Response(null, { status: 202 });
      }
      const corpoSse =
        'event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\n\n' +
        `data: {"jsonrpc":"2.0","id":${String(corpo.id)},"result":{"tools":[{"name":"via_sse"}]}}\n\n`;
      return new Response(corpoSse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    });
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: servidor.fetch });
    assert.deepEqual(await cliente.listarFerramentas(), { ok: true, valor: [{ nome: 'via_sse', descricao: '' }] });
  });

  it('lista de ferramentas paginada é lida até o fim', async () => {
    const servidor = servidorFalso(({ metodo, corpo }) => {
      if (metodo === 'initialize') {
        return json({ jsonrpc: '2.0', id: corpo.id, result: { protocolVersion: '2025-03-26', serverInfo: { name: 'X' } } });
      }
      if (metodo === 'notifications/initialized') {
        return new Response(null, { status: 202 });
      }
      const params = corpo.params as { cursor?: string };
      if (params.cursor === undefined) {
        return json({ jsonrpc: '2.0', id: corpo.id, result: { tools: [{ name: 'a' }], nextCursor: 'p2' } });
      }
      return json({ jsonrpc: '2.0', id: corpo.id, result: { tools: [{ name: 'b' }] } });
    });
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: servidor.fetch });
    const ferramentas = await cliente.listarFerramentas();
    assert.ok(ferramentas.ok);
    assert.deepEqual(ferramentas.valor.map((ferramenta) => ferramenta.nome), ['a', 'b']);
  });

  it('chamada bem-sucedida devolve o texto do conteúdo', async () => {
    const servidor = servidorFalso(({ metodo, corpo }) => {
      if (metodo === 'tools/call') {
        return json({
          jsonrpc: '2.0',
          id: corpo.id,
          result: { content: [{ type: 'text', text: '{"leads":[]}' }] },
        });
      }
      return tratadorPadrao()({ metodo, cabecalhos: {}, corpo });
    });
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: servidor.fetch });
    const resposta = await cliente.chamarFerramenta('search_leads', { text: 'ana' });
    assert.deepEqual(resposta, { ok: true, valor: { texto: '{"leads":[]}', estruturado: null } });
    const chamada = servidor.chamadas.find((item) => item.metodo === 'tools/call');
    assert.deepEqual(chamada?.corpo.params, { name: 'search_leads', arguments: { text: 'ana' } });
  });

  it('isError vira falha com o texto da ferramenta', async () => {
    const servidor = servidorFalso(({ metodo, corpo }) => {
      if (metodo === 'tools/call') {
        return json({
          jsonrpc: '2.0',
          id: corpo.id,
          result: { isError: true, content: [{ type: 'text', text: 'Lead não encontrado' }] },
        });
      }
      return tratadorPadrao()({ metodo, cabecalhos: {}, corpo });
    });
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: servidor.fetch });
    const resposta = await cliente.chamarFerramenta('get_lead', {});
    assert.equal(resposta.ok, false);
    assert.equal(!resposta.ok && resposta.mensagem, 'A ferramenta devolveu um erro: Lead não encontrado');
  });

  it('erro JSON-RPC vira mensagem em português, sem o token', async () => {
    const servidor = servidorFalso(({ metodo, corpo }) => {
      if (metodo === 'tools/call') {
        return json({ jsonrpc: '2.0', id: corpo.id, error: { code: -32603, message: 'Failed to search leads' } });
      }
      return tratadorPadrao()({ metodo, cabecalhos: {}, corpo });
    });
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: servidor.fetch });
    const resposta = await cliente.chamarFerramenta('search_leads', {});
    assert.deepEqual(resposta, { ok: false, mensagem: 'O servidor MCP recusou a chamada: Failed to search leads' });
  });

  it('HTTP 500 vira "fora do ar" em português simples, sem o detalhe técnico', async () => {
    const servidor = servidorFalso(({ metodo, corpo }) => {
      if (metodo === 'tools/call') {
        return json({ error: 'Banco indisponível' }, 500);
      }
      return tratadorPadrao()({ metodo, cabecalhos: {}, corpo });
    });
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: servidor.fetch });
    const resposta = await cliente.chamarFerramenta('search_leads', {});
    assert.deepEqual(resposta, { ok: false, mensagem: 'O Nexus está fora do ar agora. Tente de novo em alguns minutos.' });
  });
});

describe('cliente MCP: mensagem de erro HTTP em português simples', () => {
  it('405 vira "fora do ar ou mudou o endereço"', async () => {
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: servidorFalso(() => json({ error: 'Method Not Allowed' }, 405)).fetch });
    const resposta = await cliente.iniciar();
    assert.deepEqual(resposta, {
      ok: false,
      mensagem: 'O Nexus está fora do ar ou mudou o endereço (erro 405). Tente de novo em alguns minutos.',
    });
  });

  it('5xx vira "fora do ar agora"', () => {
    for (const status of [500, 502, 503, 504]) {
      assert.equal(mensagemDeHttp(status, ''), 'O Nexus está fora do ar agora. Tente de novo em alguns minutos.');
    }
  });

  it('401 e 403 viram "chave não aceita"', () => {
    for (const status of [401, 403]) {
      assert.equal(mensagemDeHttp(status, ''), 'A chave do Nexus não foi aceita. Confira em Configurações.');
    }
  });

  it('403 pela chamada também mostra a mensagem da chave, sem o código TOKEN_RECUSADO', async () => {
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: servidorFalso(() => json({}, 403)).fetch });
    assert.deepEqual(await cliente.iniciar(), { ok: false, mensagem: 'A chave do Nexus não foi aceita. Confira em Configurações.' });
  });

  it('outros erros mantêm o código e o detalhe do servidor', () => {
    assert.equal(mensagemDeHttp(400, JSON.stringify({ error: 'Pedido ruim' })), 'O servidor MCP respondeu com erro (HTTP 400): Pedido ruim');
    assert.equal(mensagemDeHttp(404, ''), 'O servidor MCP respondeu com erro (HTTP 404).');
  });
});

describe('cliente MCP: falhas', () => {
  it('401 recusa o token sem repetir o token na mensagem', async () => {
    const servidor = servidorFalso(() => json({ error: 'Invalid or revoked API key' }, 401));
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: servidor.fetch });
    const resposta = await cliente.iniciar();
    assert.deepEqual(resposta, {
      ok: false,
      mensagem: 'A chave do Nexus não foi aceita. Confira em Configurações.',
      codigo: 'TOKEN_RECUSADO',
    });
    assert.equal(JSON.stringify(resposta).includes(TOKEN_FICTICIO), false);
  });

  it('429 com Retry-After informa os segundos de espera', async () => {
    const cliente = criarClienteMcp({
      url: URL_TESTE,
      bearer: TOKEN_FICTICIO,
      fetch: servidorFalso(() => json({ error: 'x' }, 429, { 'retry-after': '30' })).fetch,
    });
    const resposta = await cliente.iniciar();
    assert.equal(!resposta.ok && resposta.codigo, 'LIMITE_CHAMADAS');
    assert.equal(!resposta.ok && resposta.segundos, 30);
  });

  it('429 sem Retry-After não inventa segundos', async () => {
    const cliente = criarClienteMcp({
      url: URL_TESTE,
      bearer: TOKEN_FICTICIO,
      fetch: servidorFalso(() => json({ error: 'x' }, 429)).fetch,
    });
    const resposta = await cliente.iniciar();
    assert.equal(!resposta.ok && resposta.codigo, 'LIMITE_CHAMADAS');
    assert.equal(!resposta.ok && resposta.segundos === undefined, true);
  });

  it('403 e 429 têm mensagem própria', async () => {
    const semPermissao = criarClienteMcp({
      url: URL_TESTE,
      bearer: TOKEN_FICTICIO,
      fetch: servidorFalso(() => json({ error: 'x' }, 403)).fetch,
    });
    const respostaSemPermissao = await semPermissao.iniciar();
    assert.equal(!respostaSemPermissao.ok && respostaSemPermissao.mensagem.includes('chave do Nexus'), true);
    const muitas = criarClienteMcp({
      url: URL_TESTE,
      bearer: TOKEN_FICTICIO,
      fetch: servidorFalso(() => json({ error: 'x' }, 429)).fetch,
    });
    const respostaMuitas = await muitas.iniciar();
    assert.equal(!respostaMuitas.ok && respostaMuitas.mensagem.includes('429'), true);
  });

  it('estouro do tempo limite vira mensagem própria', async () => {
    const fetchTravado = (_url: string, init: RequestInit): Promise<Response> =>
      new Promise<Response>((_resolver, rejeitar) => {
        init.signal?.addEventListener('abort', () => rejeitar(init.signal?.reason));
      });
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: fetchTravado, tempoLimiteMs: 30 });
    const resposta = await cliente.iniciar();
    assert.deepEqual(resposta, {
      ok: false,
      mensagem: 'O servidor MCP não respondeu a tempo. Confira a conexão e tente de novo.',
    });
  });

  it('o relógio do tempo limite é desligado quando a resposta chega', async () => {
    const sinais: AbortSignal[] = [];
    const servidor = servidorFalso(tratadorPadrao());
    const fetchComSinal = (endereco: string, init: RequestInit): Promise<Response> => {
      if (init.signal) sinais.push(init.signal);
      return servidor.fetch(endereco, init);
    };
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: fetchComSinal, tempoLimiteMs: 20 });
    assert.equal((await cliente.listarFerramentas()).ok, true);
    await new Promise((resolver) => setTimeout(resolver, 50));
    assert.equal(sinais.length, 3);
    assert.ok(sinais.every((sinal) => !sinal.aborted));
  });

  it('falha de rede vira mensagem de conexão, sem detalhe técnico', async () => {
    const fetchSemRede = (): Promise<Response> => Promise.reject(new TypeError('fetch failed'));
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: fetchSemRede });
    const resposta = await cliente.listarFerramentas();
    assert.deepEqual(resposta, {
      ok: false,
      mensagem: 'Não consegui conectar ao servidor MCP. Confira a URL e a conexão com a internet.',
    });
  });

  it('resposta sem formato reconhecível não derruba o cliente', async () => {
    const servidor = servidorFalso(() => new Response('<html>manutenção</html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: servidor.fetch });
    const resposta = await cliente.iniciar();
    assert.equal(resposta.ok, false);
  });
});

describe('leitura do corpo da resposta', () => {
  it('JSON único, lote e SSE', () => {
    assert.deepEqual(lerCorpoRpc('application/json', '{"id":1,"result":{}}'), [{ id: 1, result: {} }]);
    assert.equal(lerCorpoRpc('application/json', '[{"id":1},{"id":2}]')?.length, 2);
    assert.deepEqual(lerCorpoRpc('text/event-stream', 'data: {"id":3}\n\ndata: não é json\n\n'), [{ id: 3 }]);
    assert.deepEqual(lerCorpoRpc('application/json', ''), []);
    assert.equal(lerCorpoRpc('application/json', 'texto solto'), null);
  });
});

describe('cliente MCP: limite por requisição', () => {
  it('cada POST passa pelo limitador: initialize, notificação e tools/list contam uma a uma', async () => {
    const servidor = servidorFalso(tratadorPadrao());
    let vagas = 0;
    const limitador = {
      executar<T>(tarefa: () => Promise<T>): Promise<T> {
        vagas += 1;
        return tarefa();
      },
    };
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: servidor.fetch, limitador });
    await cliente.listarFerramentas();
    assert.equal(vagas, 3);
    assert.equal(servidor.chamadas.length, 3);
  });

  it('acima do limite de requisições a chamada volta com LIMITE_CHAMADAS e os segundos, sem enviar o pedido', async () => {
    const servidor = servidorFalso(tratadorPadrao());
    const limitador = criarLimitador({ porMinuto: 2 }, () => 0, async () => undefined);
    const cliente = criarClienteMcp({ url: URL_TESTE, bearer: TOKEN_FICTICIO, fetch: servidor.fetch, limitador });
    const resposta = await cliente.listarFerramentas();
    assert.equal(!resposta.ok && resposta.codigo, 'LIMITE_CHAMADAS');
    assert.equal(!resposta.ok && resposta.segundos, 60);
    assert.equal(servidor.chamadas.length, 2, 'só as duas primeiras requisições saíram');
  });
});
