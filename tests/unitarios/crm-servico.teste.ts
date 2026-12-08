import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { descreverErro, ErroApp } from '../../src/core/erros';
import { mapaDoPreset, PRESET_NEXUS_METRICS, VALOR_SEM_CRM } from '../../src/core/crm';
import { criarServicoCrm, type DependenciasCrm } from '../../src/desktop/crm-servico';
import { criarServicoVinculos } from '../../src/desktop/vinculos-servico';

const TOKEN = 'teste-token-ficticio';
const URL_MCP = 'https://servidor-teste.exemplo/api/mcp';
const ORIGEM = 'https://servidor-teste.exemplo';
const FETCH_ORIGINAL = globalThis.fetch;
const pastas: string[] = [];

after(async () => {
  globalThis.fetch = FETCH_ORIGINAL;
  for (const pasta of pastas) {
    await rm(pasta, { recursive: true, force: true });
  }
});

function json(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });
}

interface Pedido {
  metodo: string;
  ferramenta: string | null;
  argumentos: Record<string, unknown> | null;
}

type Resposta = (argumentos: Record<string, unknown>) => unknown;

/**
 * Servidor simulado: initialize, notificação e tools/list. Cada ferramenta responde com o que o teste definir.
 * Ferramenta que não está em "respostas" responde com erro, como o servidor real faz para nome desconhecido.
 */
interface OpcoesServidor {
  /** Token que o servidor aceita. Pedido com outro token recebe 401, como o Nexus com chave trocada. */
  tokenAceito?: string;
  /** Responde 429 com este valor de Retry-After em todo pedido. */
  limiteComRetryAfter?: string;
}

function servidorSimulado(ferramentas: string[], respostas: Record<string, Resposta>, opcoes: OpcoesServidor = {}) {
  const pedidos: Pedido[] = [];
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const corpo = JSON.parse(String(init?.body)) as {
      id?: number;
      method: string;
      params?: { name?: string; arguments?: Record<string, unknown> };
    };
    pedidos.push({
      metodo: corpo.method,
      ferramenta: corpo.params?.name ?? null,
      argumentos: corpo.params?.arguments ?? null,
    });
    if (opcoes.limiteComRetryAfter !== undefined) {
      return new Response(JSON.stringify({ error: 'Rate limit' }), {
        status: 429,
        headers: { 'content-type': 'application/json', 'retry-after': opcoes.limiteComRetryAfter },
      });
    }
    if (opcoes.tokenAceito !== undefined && new Headers(init?.headers).get('authorization') !== `Bearer ${opcoes.tokenAceito}`) {
      return json({ error: 'Invalid or revoked API key' }, 401);
    }
    if (corpo.method === 'initialize') {
      return json({ jsonrpc: '2.0', id: corpo.id, result: { protocolVersion: '2024-11-05', serverInfo: { name: 'Teste' } } });
    }
    if (corpo.method === 'notifications/initialized') {
      return json({ jsonrpc: '2.0', error: { code: -32601, message: 'Method not found' } });
    }
    if (corpo.method === 'tools/list') {
      return json({ jsonrpc: '2.0', id: corpo.id, result: { tools: ferramentas.map((name) => ({ name, description: '' })) } });
    }
    const nome = corpo.params?.name ?? '';
    const resposta = respostas[nome];
    if (corpo.method !== 'tools/call' || resposta === undefined) {
      return json({ jsonrpc: '2.0', id: corpo.id, error: { code: -32603, message: `Unknown tool: ${nome}` } });
    }
    const conteudo = resposta(corpo.params?.arguments ?? {});
    return json({
      jsonrpc: '2.0',
      id: corpo.id,
      result: { content: [{ type: 'text', text: JSON.stringify(conteudo, null, 2) }] },
    });
  }) as typeof fetch;
  return pedidos;
}

function cofreFalso() {
  const segredos = new Map<string, string>();
  return {
    disponivel: () => true,
    async salvar(nome: string, valor: string) {
      segredos.set(nome, valor);
    },
    async ler(nome: string) {
      return segredos.get(nome) ?? null;
    },
    async remover(nome: string) {
      segredos.delete(nome);
    },
    async existe(nome: string) {
      return segredos.has(nome);
    },
  };
}

/**
 * Cria um serviço com pasta própria. A página do WhatsApp responde com o telefone pedido (ou falha).
 * conversaAberta diz se há uma conversa aberta na página, com ou sem número visível.
 */
type ExtrasServico = Partial<Pick<DependenciasCrm, 'detectarNexus' | 'relogio' | 'esperar' | 'aoMudarSituacao'>> & {
  /** Nome do contato na conversa aberta (o que a página responde a pedirContato). */
  nomeDoContato?: string | null;
  /** Id @lid da conversa, quando a página não vê número. */
  lid?: string | null;
  /** Conversa de grupo. */
  grupo?: boolean;
};

async function criar(
  telefone: string | null | 'falha' = '5511999999999',
  conversaAberta = true,
  extras: ExtrasServico = {},
) {
  const { nomeDoContato = null, lid = null, grupo = false, ...dependencias } = extras;
  const pasta = await mkdtemp(join(tmpdir(), 'arthena-crm-teste-'));
  pastas.push(pasta);
  const chamadasPonte: string[] = [];
  const ponte = {
    pedirMensagens: async () => [],
    pedirContato: async () => nomeDoContato,
    async pedirTelefone(contaId: string) {
      chamadasPonte.push(contaId);
      if (telefone === 'falha') {
        throw new ErroApp('A página do WhatsApp não respondeu.', 'SEM_RESPOSTA_WHATSAPP');
      }
      return { telefone: telefone as string | null, conversaAberta, lid, grupo, contato: nomeDoContato };
    },
    inserirTexto: async () => undefined,
  };
  const cofre = cofreFalso();
  const caminhos = { usuario: pasta, dados: join(pasta, 'dados'), audios: join(pasta, 'audios') };
  const vinculos = criarServicoVinculos({ caminhos });
  const servico = criarServicoCrm({
    caminhos,
    cofre,
    ponte: ponte as never,
    vinculos,
    ...dependencias,
  });
  return { servico, cofre, pasta, chamadasPonte, vinculos };
}

async function configurar(servico: ReturnType<typeof criarServicoCrm>, projetoPorConta: Record<string, string | null> = { c1: 'P1' }) {
  return servico.salvarConfig({
    preset: 'nexus-metrics',
    urlMcp: URL_MCP,
    bearer: TOKEN,
    projetoPorConta,
    mapa: mapaDoPreset('nexus-metrics'),
  });
}

const TODAS_FERRAMENTAS = Object.values(PRESET_NEXUS_METRICS).map((operacao) => operacao.ferramenta);

describe('CRM: configuração', () => {
  it('o token fica no cofre e nunca no arquivo de configuração', async () => {
    const { servico, pasta } = await criar();
    const config = await configurar(servico);
    assert.equal(config.bearerSalvo, true);
    assert.equal(await servico.configurado(), true);
    const arquivo = await readFile(join(pasta, 'dados', 'integracoes', 'crm.json'), 'utf8');
    assert.equal(arquivo.includes(TOKEN), false);
    assert.equal(JSON.stringify(config).includes(TOKEN), false);
  });

  it('URL que não é https (fora do próprio computador) é recusada sem gravar nada', async () => {
    const { servico } = await criar();
    await assert.rejects(
      servico.salvarConfig({
        preset: 'nexus-metrics',
        urlMcp: 'http://servidor-teste.exemplo/api/mcp',
        bearer: TOKEN,
        projetoPorConta: {},
        mapa: mapaDoPreset('nexus-metrics'),
      }),
      (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'URL_INVALIDA'
    );
    assert.equal(await servico.configurado(), false);
  });

  it('campo de token vazio mantém o token salvo', async () => {
    const { servico, cofre } = await criar();
    await configurar(servico);
    await servico.salvarConfig({
      preset: 'nexus-metrics',
      urlMcp: URL_MCP,
      bearer: '',
      projetoPorConta: { c1: 'P1' },
      mapa: mapaDoPreset('nexus-metrics'),
    });
    assert.equal(await cofre.ler('crm.bearer'), TOKEN);
  });

  it('detecção devolve só os nomes dos campos preenchidos', async () => {
    const { servico } = await criar();
    const campos = await servico.aplicarDeteccao({ urlMcp: URL_MCP, bearer: TOKEN });
    assert.deepEqual(campos, ['URL do servidor MCP', 'Bearer (token)']);
    assert.equal(JSON.stringify(campos).includes(TOKEN), false);
  });

  it('desconectar apaga o arquivo e o token', async () => {
    const { servico, cofre, pasta } = await criar();
    await configurar(servico);
    await servico.desconectar();
    assert.equal(await servico.configurado(), false);
    assert.equal(await cofre.ler('crm.bearer'), null);
    await assert.rejects(readFile(join(pasta, 'dados', 'integracoes', 'crm.json'), 'utf8'));
  });
});

describe('CRM: teste de conexão', () => {
  it('servidor sem uma ferramenta do mapa: falha que aponta a ferramenta', async () => {
    const { servico } = await criar();
    await configurar(servico, {});
    servidorSimulado(TODAS_FERRAMENTAS.filter((nome) => nome !== 'get_lead_pipeline'), {});
    const resultado = await servico.testar();
    assert.equal(resultado.ok, false);
    assert.match(resultado.mensagem, /get_lead_pipeline/);
  });

  it('servidor completo com projeto: lê as colunas e confirma', async () => {
    const { servico } = await criar();
    await configurar(servico);
    servidorSimulado(TODAS_FERRAMENTAS, {
      list_projects: () => ({ projects: [{ id: 'P1', name: 'Projeto 1' }] }),
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo' }, { id: 'S2', name: 'Proposta' }] }),
    });
    const resultado = await servico.testar();
    assert.equal(resultado.ok, true);
    assert.match(resultado.mensagem, /2 colunas/);
    assert.match(resultado.mensagem, /1 projetos/);
  });

  it('sem configuração, o teste responde sem tocar na rede', async () => {
    const { servico } = await criar();
    const resultado = await servico.testar();
    assert.equal(resultado.ok, false);
    assert.equal(resultado.mensagem, 'Configure o CRM em Configurações > Integrações.');
  });
});

describe('CRM: lead da conversa', () => {
  it('sem configuração, responde sem chamar a página nem a rede', async () => {
    const { servico, chamadasPonte } = await criar();
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.situacao, 'sem-configuracao');
    assert.equal(chamadasPonte.length, 0);
  });

  it('conta sem projeto: sem-projeto, sem perguntar o telefone', async () => {
    const { servico, chamadasPonte } = await criar();
    await configurar(servico, { c1: 'P1' });
    const resultado = await servico.leadDaConversa('c2');
    assert.equal(resultado.situacao, 'sem-projeto');
    assert.equal(chamadasPonte.length, 0);
  });

  it('nenhuma conversa aberta: sem-conversa', async () => {
    const { servico } = await criar(null, false);
    await configurar(servico);
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.situacao, 'sem-conversa');
    assert.equal(resultado.mensagem, 'Abra uma conversa no WhatsApp para buscar o lead.');
  });

  it('conversa aberta sem número visível: nao-encontrado com aviso próprio', async () => {
    const { servico } = await criar(null, true);
    await configurar(servico);
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.situacao, 'nao-encontrado');
    assert.equal(resultado.mensagem, 'O número deste contato não aparece na conversa aberta.');
  });

  it('página que não responde: erro com a mensagem da página', async () => {
    const { servico } = await criar('falha');
    await configurar(servico);
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.situacao, 'erro');
    assert.equal(resultado.mensagem, 'A página do WhatsApp não respondeu.');
  });

  it('acha o lead pelo telefone, busca com os dígitos sem DDI e guarda a consulta', async () => {
    const { servico } = await criar('+55 (11) 99999-9999');
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      search_leads: () => ({
        leads: [{ id: 'L1', name: 'Ana', phone: '5511999999999', stage_id: 'S1', stage_name: 'Novo', tags: [] }],
        total: 1,
      }),
    });
    const primeira = await servico.leadDaConversa('c1');
    const segunda = await servico.leadDaConversa('c1');
    assert.equal(primeira.situacao, 'encontrado');
    assert.equal(primeira.lead?.id, 'L1');
    assert.equal(primeira.lead?.url, `${ORIGEM}/crm/leads?lead=L1`);
    assert.equal(segunda.situacao, 'encontrado');
    const buscas = pedidos.filter((pedido) => pedido.ferramenta === 'search_leads');
    assert.equal(buscas.length, 1, 'a segunda consulta vem do cache');
    assert.deepEqual(buscas[0]?.argumentos, { project_id: 'P1', text: '11999999999', limit: 100 });
  });

  it('lead com outro telefone: nao-encontrado', async () => {
    const { servico } = await criar('5511888888888');
    await configurar(servico);
    servidorSimulado(TODAS_FERRAMENTAS, {
      search_leads: () => ({ leads: [{ id: 'L1', name: 'Ana', phone: '5511999999999' }], total: 1 }),
    });
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.situacao, 'nao-encontrado');
    assert.equal(resultado.lead, null);
  });

  it('servidor recusa a busca: erro, sem derrubar o menu', async () => {
    const { servico } = await criar();
    await configurar(servico);
    servidorSimulado([], {});
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.situacao, 'erro');
    assert.match(resultado.mensagem, /Unknown tool/);
  });
});

describe('CRM: ações', () => {
  it('busca sem texto é recusada antes de chamar o servidor', async () => {
    const { servico } = await criar();
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {});
    await assert.rejects(
      servico.buscar('c1', '   '),
      (erro: unknown) => erro instanceof ErroApp && erro.message === 'Digite um nome, e-mail ou telefone para buscar.'
    );
    assert.equal(pedidos.some((pedido) => pedido.ferramenta !== null), false);
  });

  it('mover: lead de outro projeto é recusado antes de qualquer escrita', async () => {
    const { servico } = await criar();
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo' }, { id: 'S2', name: 'Proposta' }] }),
      get_lead: () => ({ lead: { id: 'L1', project_id: 'P2' }, tags: [] }),
      update_lead: () => ({ lead: { id: 'L1' } }),
    });
    await assert.rejects(servico.mover('c1', 'L1', 'S2'), (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'LEAD_OUTRO_PROJETO');
    assert.equal(pedidos.some((pedido) => pedido.ferramenta === 'update_lead'), false);
  });

  it('mover: grava stage_id e devolve o lead já com a coluna nova', async () => {
    const { servico } = await criar();
    await configurar(servico);
    let etapa = 'S1';
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo' }, { id: 'S2', name: 'Proposta' }] }),
      get_lead: () => ({
        lead: { id: 'L1', project_id: 'P1', stage_id: etapa, stage: { id: etapa, name: etapa === 'S2' ? 'Proposta' : 'Novo' } },
        tags: [],
      }),
      update_lead: (argumentos) => {
        etapa = String(argumentos.stage_id);
        return { lead: { id: 'L1', stage_id: etapa } };
      },
    });
    const lead = await servico.mover('c1', 'L1', 'S2');
    assert.equal(lead.colunaId, 'S2');
    assert.equal(lead.colunaNome, 'Proposta');
    const escrita = pedidos.find((pedido) => pedido.ferramenta === 'update_lead');
    assert.deepEqual(escrita?.argumentos, { lead_id: 'L1', stage_id: 'S2' });
  });

  it('mover: lead que está no Kanban carregado não é lido de novo antes da escrita', async () => {
    const { servico } = await criar();
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo' }, { id: 'S2', name: 'Proposta' }] }),
      search_leads: () => ({ leads: [{ id: 'L1', name: 'Ana', phone: '5511999999999', stage_id: 'S1' }], total: 1 }),
      get_lead: () => ({ lead: { id: 'L1', project_id: 'P1', name: 'Ana', stage_id: 'S2' }, tags: [] }),
      update_lead: () => ({ lead: { id: 'L1' } }),
    });
    await servico.quadroKanban('c1');
    const antes = pedidos.length;
    await servico.mover('c1', 'L1', 'S2');
    const ferramentas = pedidos.slice(antes).map((pedido) => pedido.ferramenta);
    assert.equal(ferramentas[0], 'update_lead', `primeira chamada do mover: ${ferramentas.join(', ')}`);
  });

  it('mover: resposta da escrita com o lead completo dispensa a releitura', async () => {
    const { servico } = await criar();
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo' }, { id: 'S2', name: 'Proposta' }] }),
      search_leads: () => ({ leads: [{ id: 'L1', name: 'Ana', phone: '5511999999999', stage_id: 'S1' }], total: 1 }),
      update_lead: () => ({ lead: { id: 'L1', name: 'Ana', phone: '5511999999999', stage_id: 'S2' } }),
    });
    await servico.quadroKanban('c1');
    const antes = pedidos.length;
    const lead = await servico.mover('c1', 'L1', 'S2');
    assert.deepEqual(pedidos.slice(antes).map((pedido) => pedido.ferramenta), ['update_lead']);
    assert.equal(lead.nome, 'Ana');
    assert.equal(lead.colunaId, 'S2');
    assert.equal(lead.colunaNome, 'Proposta');
  });

  it('quadro: diz se trouxe todos os leads do projeto (abaixo do limite da busca)', async () => {
    const { servico } = await criar();
    await configurar(servico);
    servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo' }] }),
      search_leads: () => ({ leads: [{ id: 'L1', name: 'Ana', phone: '5511999999999', stage_id: 'S1' }], total: 1 }),
    });
    assert.equal((await servico.quadroKanban('c1')).completo, true);
  });

  it('quadro: traz o total de leads do projeto quando o Nexus informa (para avisar que a lista foi cortada)', async () => {
    const { servico } = await criar();
    await configurar(servico);
    servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo' }] }),
      search_leads: () => ({ leads: [{ id: 'L1', name: 'Ana', phone: '5511999999999', stage_id: 'S1' }], total: 350 }),
    });
    const quadro = await servico.quadroKanban('c1');
    assert.equal(quadro.total, 350);
    assert.equal(quadro.completo, false);
    assert.equal((await servico.quadroKanban('c1')).total, 350);
  });

  it('criar lead já conferido no quadro completo: sem buscas antes; resposta com o lead dispensa a releitura', async () => {
    const { servico } = await criar();
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo' }] }),
      search_leads: () => ({ leads: [], total: 0 }),
      create_lead: (argumentos) => ({ lead: { id: 'N1', name: argumentos.name, phone: argumentos.phone, stage_id: 'S1' } }),
    });
    await servico.colunas('c1');
    const antes = pedidos.length;
    const lead = await servico.criarLead(
      'c1',
      { chave: '', chaves: [], nome: 'Pessoa Exemplo', telefone: '5500911110001', colunaId: 'S1' },
      { jaConferido: true },
    );
    assert.deepEqual(pedidos.slice(antes).map((pedido) => pedido.ferramenta), ['create_lead']);
    assert.equal(lead.id, 'N1');
    assert.equal(lead.nome, 'Pessoa Exemplo');
  });

  it('etiquetar envia a etiqueta em lista; remover usa untag_lead', async () => {
    const { servico } = await criar();
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead: () => ({ lead: { id: 'L1', project_id: 'P1' }, tags: [{ name: 'quente' }] }),
      tag_lead: () => ({ tags_applied: ['quente'] }),
      untag_lead: () => ({ tags_removed: ['quente'] }),
    });
    const aplicada = await servico.etiquetar('c1', 'L1', 'quente', false);
    assert.deepEqual(aplicada.etiquetas, ['quente']);
    await servico.etiquetar('c1', 'L1', 'quente', true);
    assert.deepEqual(pedidos.find((pedido) => pedido.ferramenta === 'tag_lead')?.argumentos, { lead_id: 'L1', tags: ['quente'] });
    assert.deepEqual(pedidos.find((pedido) => pedido.ferramenta === 'untag_lead')?.argumentos, { lead_id: 'L1', tags: ['quente'] });
  });

  it('nota: manda content e omite title quando o título está vazio', async () => {
    const { servico } = await criar();
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead: () => ({ lead: { id: 'L1', project_id: 'P1' }, tags: [] }),
      add_note: (argumentos) => ({ note: { id: 'N1', content: argumentos.content, title: argumentos.title ?? '' }, created: true }),
    });
    const nota = await servico.adicionarNota('c1', 'L1', 'Ligar amanhã', '   ');
    assert.equal(nota.id, 'N1');
    assert.equal(nota.texto, 'Ligar amanhã');
    const envio = pedidos.find((pedido) => pedido.ferramenta === 'add_note');
    assert.deepEqual(envio?.argumentos, { lead_id: 'L1', content: 'Ligar amanhã' });
  });

  it('notas e colunas leem do servidor com o projeto da conta', async () => {
    const { servico } = await criar();
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo' }] }),
      list_tags: () => ({ tags: [{ name: 'quente' }, { name: 'frio' }] }),
    });
    assert.deepEqual(await servico.colunas('c1'), [{ id: 'S1', nome: 'Novo' }]);
    assert.deepEqual(await servico.etiquetas('c1'), ['quente', 'frio']);
    assert.deepEqual(pedidos.find((pedido) => pedido.ferramenta === 'get_lead_pipeline')?.argumentos, { project_id: 'P1' });
  });
});

const TOKEN_NOVO = 'token-trocado-ficticio';
const MENSAGEM_NEXUS_RECUSOU =
  'O Nexus recusou a chave. Em Configurações > Integrações > Nexus, clique em Conectar de novo ou cole uma chave nova (no Nexus: Configurações > Chaves de API).';

function contarInicializacoes(pedidos: Pedido[]): number {
  return pedidos.filter((pedido) => pedido.metodo === 'initialize').length;
}

describe('CRM: chave trocada no Nexus', () => {
  it('401 com detecção de token novo: grava o token no cofre e repete a chamada uma vez', async () => {
    const { servico, cofre } = await criar('5511999999999', true, { detectarNexus: async () => ({ bearer: TOKEN_NOVO }) });
    await configurar(servico);
    const pedidos = servidorSimulado(
      TODAS_FERRAMENTAS,
      { get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo' }] }) },
      { tokenAceito: TOKEN_NOVO },
    );
    assert.deepEqual(await servico.colunas('c1'), [{ id: 'S1', nome: 'Novo' }]);
    assert.equal(await cofre.ler('crm.bearer'), TOKEN_NOVO);
    assert.equal(contarInicializacoes(pedidos), 2, 'a primeira tentativa recusada, depois a repetição');
  });

  it('401 com detecção devolvendo o mesmo token: não repete e mostra como resolver', async () => {
    const { servico } = await criar('5511999999999', true, { detectarNexus: async () => ({ bearer: TOKEN }) });
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {}, { tokenAceito: TOKEN_NOVO });
    await assert.rejects(
      servico.colunas('c1'),
      (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'TOKEN_RECUSADO' && erro.message === MENSAGEM_NEXUS_RECUSOU,
    );
    assert.equal(contarInicializacoes(pedidos), 1);
  });

  it('401 de novo depois de trocar o token: TOKEN_RECUSADO, sem terceira tentativa', async () => {
    const { servico } = await criar('5511999999999', true, { detectarNexus: async () => ({ bearer: 'terceiro' }) });
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {}, { tokenAceito: 'nunca-aceito' });
    await assert.rejects(
      servico.colunas('c1'),
      (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'TOKEN_RECUSADO' && erro.message === MENSAGEM_NEXUS_RECUSOU,
    );
    assert.equal(contarInicializacoes(pedidos), 2);
  });

  it('401 sem nenhuma detecção (Claude Code sem o servidor): TOKEN_RECUSADO sem repetir', async () => {
    const { servico } = await criar('5511999999999', true, { detectarNexus: async () => null });
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {}, { tokenAceito: TOKEN_NOVO });
    await assert.rejects(servico.colunas('c1'), (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'TOKEN_RECUSADO');
    assert.equal(contarInicializacoes(pedidos), 1);
  });

  it('429 com Retry-After: LIMITE_NEXUS com os segundos e a mensagem para esperar', async () => {
    const { servico } = await criar();
    await configurar(servico);
    servidorSimulado(TODAS_FERRAMENTAS, {}, { limiteComRetryAfter: '30' });
    await assert.rejects(servico.colunas('c1'), (erro: unknown) => {
      if (!(erro instanceof ErroApp) || erro.codigo !== 'LIMITE_NEXUS') return false;
      return (
        erro.message === 'O Nexus pediu uma pausa. Tente de novo em 30 s.' &&
        descreverErro(erro).segundos === 30
      );
    });
  });
});

describe('CRM: limite de chamadas e cache', () => {
  it('toda requisição conta: a primeira busca abre a sessão (3 pedidos), e a 16ª requisição no minuto é recusada', async () => {
    let agora = 0;
    const esperas: number[] = [];
    const { servico } = await criar('5511999999999', true, {
      relogio: () => agora,
      esperar: async (ms) => {
        esperas.push(ms);
        agora += ms;
      },
    });
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, { search_leads: () => ({ leads: [], total: 0 }) });
    let primeiraRecusa: { indice: number; erro: unknown } | null = null;
    for (let numero = 0; numero < 20 && primeiraRecusa === null; numero++) {
      try {
        await servico.buscar('c1', `contato ${numero}`);
      } catch (erro) {
        primeiraRecusa = { indice: numero, erro };
      }
    }
    // 3 pedidos da sessão + 12 buscas = 15 requisições. A 14ª busca seria a 16ª requisição: espera 60 s, passa de 30 s, recusa.
    assert.equal(primeiraRecusa?.indice, 13);
    assert.equal(pedidos.length, 15);
    assert.equal(esperas.length, 0);
    const erro = primeiraRecusa?.erro;
    assert.equal(erro instanceof ErroApp && erro.codigo, 'LIMITE_NEXUS');
    assert.equal(descreverErro(erro).segundos, 60);
  });

  it('a consulta do contato vale 5 minutos e some quando o lead é movido', async () => {
    let agora = 0;
    const { servico } = await criar('5511999999999', true, { relogio: () => agora });
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      search_leads: () => ({ leads: [{ id: 'L1', name: 'Ana', phone: '5511999999999', stage_id: 'S1' }], total: 1 }),
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo' }, { id: 'S2', name: 'Proposta' }] }),
      get_lead: () => ({ lead: { id: 'L1', project_id: 'P1', stage_id: 'S1', stage: { id: 'S1', name: 'Novo' } }, tags: [] }),
      update_lead: () => ({ lead: { id: 'L1', stage_id: 'S2' } }),
    });
    const contarBuscas = () => pedidos.filter((pedido) => pedido.ferramenta === 'search_leads').length;
    await servico.leadDaConversa('c1');
    agora += 5 * 60_000 - 1;
    await servico.leadDaConversa('c1');
    assert.equal(contarBuscas(), 1);
    agora += 1;
    await servico.leadDaConversa('c1');
    assert.equal(contarBuscas(), 2);
    await servico.mover('c1', 'L1', 'S2');
    await servico.leadDaConversa('c1');
    assert.equal(contarBuscas(), 3);
  });
});

describe('CRM: projeto por número e chip do painel', () => {
  it('definirProjeto grava o projeto dessa conta e deixa as outras como estavam', async () => {
    const { servico } = await criar();
    await configurar(servico, { c1: 'P1', c2: null });
    const config = await servico.definirProjeto('c2', 'P7');
    assert.deepEqual(config.projetoPorConta, { c1: 'P1', c2: 'P7' });
  });

  it('número marcado como "não usa o CRM": a busca responde sem-projeto com essa explicação, sem perguntar o telefone', async () => {
    const { servico, chamadasPonte } = await criar();
    await configurar(servico, {});
    await servico.definirProjeto('c1', VALOR_SEM_CRM);
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.situacao, 'sem-projeto');
    assert.match(resultado.mensagem, /não usa o CRM/);
    assert.equal(chamadasPonte.length, 0);
  });

  it('chip: desligado sem configuração, escolher-projeto sem projeto, projeto com o nome do Nexus e sem-crm', async () => {
    const { servico } = await criar();
    assert.deepEqual(await servico.situacaoChip('c1'), { tipo: 'desligado' });
    await configurar(servico, { c1: 'P1', c2: null, c3: VALOR_SEM_CRM });
    servidorSimulado(TODAS_FERRAMENTAS, {
      list_projects: () => ({ projects: [{ id: 'P1', name: 'Empresa Exemplo' }] }),
    });
    assert.deepEqual(await servico.situacaoChip('c1'), { tipo: 'projeto', id: 'P1', nome: 'Empresa Exemplo' });
    assert.deepEqual(await servico.situacaoChip('c2'), { tipo: 'escolher-projeto' });
    assert.deepEqual(await servico.situacaoChip('c3'), { tipo: 'sem-crm' });
  });

  it('chip: com o Nexus fora do ar (405) mostra o nome guardado, ou "Projeto selecionado", nunca o UUID', async () => {
    const UUID = '894ad93a-ca72-44b1-9b27-0123456789ab';
    let agora = 1_000_000;
    const { servico, pasta } = await criar('5511999999999', true, { relogio: () => agora });
    await configurar(servico, { c1: UUID });
    // Sem nome guardado e com o Nexus fora do ar: texto neutro, sem UUID.
    globalThis.fetch = (async () => json({ error: 'Method Not Allowed' }, 405)) as typeof fetch;
    assert.deepEqual(await servico.situacaoChip('c1'), { tipo: 'projeto', id: UUID, nome: 'Projeto selecionado' });
    // Com o Nexus fora do ar, a lista não é pedida de novo por 1 minuto.
    let chamadas = 0;
    globalThis.fetch = (async () => {
      chamadas++;
      return json({ error: 'Method Not Allowed' }, 405);
    }) as typeof fetch;
    assert.equal((await servico.situacaoChip('c1')).tipo, 'projeto');
    assert.equal(chamadas, 0);
    agora += 61_000;
    // Nexus no ar: o nome chega e fica guardado em crm.json (sem segredo).
    servidorSimulado(TODAS_FERRAMENTAS, { list_projects: () => ({ projects: [{ id: UUID, name: 'Rauber Lançamentos' }] }) });
    assert.deepEqual(await servico.situacaoChip('c1'), { tipo: 'projeto', id: UUID, nome: 'Rauber Lançamentos' });
    const arquivo = await readFile(join(pasta, 'dados', 'integracoes', 'crm.json'), 'utf8');
    assert.deepEqual(JSON.parse(arquivo).nomesProjetos, { [UUID]: 'Rauber Lançamentos' });
    assert.equal(arquivo.includes(TOKEN), false);
    // Salvar a configuração de novo não apaga o nome guardado.
    await configurar(servico, { c1: UUID });
    assert.deepEqual(JSON.parse(await readFile(join(pasta, 'dados', 'integracoes', 'crm.json'), 'utf8')).nomesProjetos, { [UUID]: 'Rauber Lançamentos' });
    // Nexus cai de novo (cache de memória vazio): usa o nome guardado.
    agora += 61_000;
    globalThis.fetch = (async () => json({ error: 'Method Not Allowed' }, 405)) as typeof fetch;
    assert.deepEqual(await servico.situacaoChip('c1'), { tipo: 'projeto', id: UUID, nome: 'Rauber Lançamentos' });
  });

  it('chip: depois de uma recusa de chave que não se resolve, mostra chave-recusada', async () => {
    const { servico } = await criar('5511999999999', true, { detectarNexus: async () => null });
    await configurar(servico);
    servidorSimulado(TODAS_FERRAMENTAS, {}, { tokenAceito: TOKEN_NOVO });
    await assert.rejects(servico.colunas('c1'));
    assert.deepEqual(await servico.situacaoChip('c1'), { tipo: 'chave-recusada' });
  });
});

describe('CRM: contato sem lead, vínculo e criação', () => {
  it('com vínculo gravado, leadDaConversa vai direto ao lead e não chama search_leads', async () => {
    const { servico, vinculos } = await criar('5511999999999', true);
    await configurar(servico);
    await vinculos.gravar('c1', 'tel:5511999999999', 'L9');
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead: () => ({ lead: { id: 'L9', name: 'Bia', project_id: 'P1', phone: '5511999999999' }, tags: [] }),
      search_leads: () => ({ leads: [], total: 0 }),
    });
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.situacao, 'encontrado');
    assert.equal(resultado.lead?.id, 'L9');
    assert.equal(pedidos.some((pedido) => pedido.ferramenta === 'search_leads'), false);
  });

  it('vínculo de um lead de outro projeto é ignorado e a busca pelo telefone continua', async () => {
    const { servico, vinculos } = await criar('5511999999999', true);
    await configurar(servico);
    await vinculos.gravar('c1', 'tel:5511999999999', 'L9');
    servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead: () => ({ lead: { id: 'L9', project_id: 'P2' }, tags: [] }),
      search_leads: () => ({ leads: [{ id: 'L1', name: 'Ana', phone: '5511999999999' }], total: 1 }),
    });
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.lead?.id, 'L1');
  });

  it('lead não encontrado: código LEAD_NAO_ENCONTRADO e os dados do contato para criar ou vincular', async () => {
    const { servico } = await criar('5511999999999', true, { nomeDoContato: 'Zé da Silva' });
    await configurar(servico);
    servidorSimulado(TODAS_FERRAMENTAS, { search_leads: () => ({ leads: [], total: 0 }) });
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.situacao, 'nao-encontrado');
    assert.equal(resultado.codigo, 'LEAD_NAO_ENCONTRADO');
    assert.deepEqual(resultado.contato, {
      nome: 'Zé da Silva',
      telefone: '5511999999999',
      chave: 'tel:5511999999999',
      chaves: ['tel:5511999999999', 'nome:ze da silva'],
    });
  });

  it('criar lead: manda nome, telefone e a primeira etapa do funil, grava o vínculo e a conversa passa a achar o lead', async () => {
    const { servico, vinculos } = await criar('5511999999999', true, { nomeDoContato: 'Zé' });
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo' }, { id: 'S2', name: 'Proposta' }] }),
      create_lead: (argumentos) => ({ lead: { id: 'L5', name: argumentos.name, phone: argumentos.phone, project_id: 'P1' } }),
      get_lead: () => ({ lead: { id: 'L5', project_id: 'P1', name: 'Zé', phone: '5511999999999' }, tags: [] }),
      search_leads: () => ({ leads: [], total: 0 }),
    });
    const lead = await servico.criarLead('c1', {
      chave: 'tel:5511999999999',
      chaves: ['tel:5511999999999'],
      nome: 'Zé',
      telefone: '(11) 99999-9999',
    });
    assert.equal(lead.id, 'L5');
    assert.deepEqual(pedidos.find((pedido) => pedido.ferramenta === 'create_lead')?.argumentos, {
      project_id: 'P1',
      name: 'Zé',
      phone: '11999999999',
      stage_id: 'S1',
    });
    assert.equal(await vinculos.obter('c1', 'tel:5511999999999'), 'L5');
    const depois = await servico.leadDaConversa('c1');
    assert.equal(depois.situacao, 'encontrado');
    assert.equal(depois.lead?.id, 'L5');
  });

  it('criar lead com e-mail envia email nos argumentos da ferramenta', async () => {
    const { servico } = await criar('5511999999999', true, { nomeDoContato: 'Zé' });
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo' }] }),
      create_lead: (args) => ({ lead: { id: 'L6', name: args.name, phone: args.phone, project_id: 'P1' } }),
      search_leads: () => ({ leads: [], total: 0 }),
    });
    const lead = await servico.criarLead('c1', {
      chave: 'tel:5511999999999',
      chaves: ['tel:5511999999999'],
      nome: 'Zé',
      telefone: '(11) 99999-9999',
      email: 'ze@exemplo.com',
    });
    assert.equal(lead.id, 'L6');
    assert.deepEqual(pedidos.find((p) => p.ferramenta === 'create_lead')?.argumentos, {
      project_id: 'P1',
      name: 'Zé',
      phone: '11999999999',
      stage_id: 'S1',
      email: 'ze@exemplo.com',
    });
  });

  it('criar lead sem nenhuma etapa no funil: erro claro e nenhum lead criado', async () => {
    const { servico } = await criar('5511999999999', true, { nomeDoContato: 'Zé' });
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      search_leads: () => ({ leads: [], total: 0 }),
      get_lead_pipeline: () => ({ stages: [] }),
      create_lead: () => ({ lead: { id: 'L5' } }),
    });
    await assert.rejects(
      servico.criarLead('c1', { chave: 'tel:5511999999999', chaves: ['tel:5511999999999'], nome: 'Zé', telefone: '5511999999999' }),
      (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'SEM_ETAPAS',
    );
    assert.equal(pedidos.some((pedido) => pedido.ferramenta === 'create_lead'), false);
  });

  it('criar lead sem nome ou com telefone sem DDD é recusado antes de chamar o Nexus', async () => {
    const { servico } = await criar();
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {});
    await assert.rejects(servico.criarLead('c1', { chave: 'nome:x', nome: '  ', telefone: '5511999999999' }));
    await assert.rejects(servico.criarLead('c1', { chave: 'nome:x', nome: 'Ana', telefone: '123' }));
    await assert.rejects(servico.criarLead('c1', { chave: 'nome:x', nome: 'Ana', telefone: '5511999999999', email: 'email_invalido' }));
    assert.equal(pedidos.some((pedido) => pedido.ferramenta !== null), false);
  });

  it('vincular a um lead do projeto grava o vínculo e a conversa passa a achar esse lead', async () => {
    const { servico, vinculos } = await criar('5511999999999', true);
    await configurar(servico);
    servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead: () => ({ lead: { id: 'L3', project_id: 'P1', name: 'Ana' }, tags: [] }),
      search_leads: () => ({ leads: [], total: 0 }),
    });
    // A chave é a que a própria conversa devolve (contato.chave), aqui o telefone da conversa.
    await servico.vincularLead('c1', { chave: 'tel:5511999999999', chaves: ['tel:5511999999999'] }, 'L3');
    assert.equal(await vinculos.obter('c1', 'tel:5511999999999'), 'L3');
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.lead?.id, 'L3');
  });

  it('vincular a um lead de outro projeto é recusado e não grava o vínculo', async () => {
    const { servico, vinculos } = await criar('5511999999999', true);
    await configurar(servico);
    servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead: () => ({ lead: { id: 'L3', project_id: 'P2' }, tags: [] }),
    });
    await assert.rejects(
      servico.vincularLead('c1', { chave: 'nome:ana', chaves: ['nome:ana'] }, 'L3'),
      (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'LEAD_OUTRO_PROJETO',
    );
    assert.equal(await vinculos.obter('c1', 'nome:ana'), null);
  });

  it('mover para uma etapa que não existe: erro claro e update_lead não é chamado', async () => {
    const { servico } = await criar();
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo' }] }),
      get_lead: () => ({ lead: { id: 'L1', project_id: 'P1' }, tags: [] }),
      update_lead: () => ({ lead: { id: 'L1' } }),
    });
    await assert.rejects(
      servico.mover('c1', 'L1', 'S9'),
      (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'ETAPA_INEXISTENTE',
    );
    assert.equal(pedidos.some((pedido) => pedido.ferramenta === 'update_lead'), false);
  });

  it('criar categoria: manda o nome ao create_tag e a lista de etiquetas é lida de novo depois', async () => {
    const { servico } = await criar();
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      list_tags: () => ({ tags: [{ name: 'quente' }] }),
      create_tag: (argumentos) => ({ tag: { name: argumentos.name } }),
    });
    assert.deepEqual(await servico.etiquetas('c1'), ['quente']);
    await servico.criarEtiqueta('c1', 'Cliente');
    await servico.etiquetas('c1');
    assert.deepEqual(pedidos.find((pedido) => pedido.ferramenta === 'create_tag')?.argumentos, { project_id: 'P1', name: 'Cliente' });
    assert.equal(pedidos.filter((pedido) => pedido.ferramenta === 'list_tags').length, 2);
  });

  it('criar categoria com nome vazio é recusado antes de chamar o Nexus', async () => {
    const { servico } = await criar();
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {});
    await assert.rejects(
      servico.criarEtiqueta('c1', '   '),
      (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'DADOS_INVALIDOS',
    );
    assert.equal(pedidos.some((pedido) => pedido.ferramenta !== null), false);
  });
});

/** Lead no formato real do search_leads do Nexus (telefone com +, etiquetas com cor, etapa pelo stage_name). */
const LEAD_NA_BUSCA = {
  id: 'L4',
  name: 'Ana Souza',
  project_id: 'P1',
  phone: '+5519991234567',
  stage_id: 'S1',
  stage_name: 'Novo',
  tags: [{ id: 't1', name: 'quente', color: '#f00' }],
  available_stages: [{ id: 'S1', name: 'Novo' }],
};

/** Busca falsa do Nexus: devolve só os leads cujo telefone contém o texto buscado, como a busca de verdade. */
function buscaComLeads(leads: Array<{ id: string; phone: string; [campo: string]: unknown }>) {
  return (argumentos: Record<string, unknown>) => {
    const texto = String(argumentos.text ?? '');
    const achados = leads.filter((lead) => lead.phone.replace(/\D/g, '').includes(texto));
    return { leads: achados, total: achados.length };
  };
}

describe('CRM: correções da revisão (criar lead, ordem da busca, telefone, @lid, grupo, cache)', () => {
  it('criar lead com vínculo existente não chama create_lead', async () => {
    const { servico, vinculos } = await criar('5511999999999', true, { nomeDoContato: 'Ana' });
    await configurar(servico);
    await vinculos.gravar('c1', 'tel:5511999999999', 'L9');
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead: () => ({ lead: { id: 'L9', project_id: 'P1', name: 'Ana', phone: '5511999999999' }, tags: [] }),
      search_leads: () => ({ leads: [], total: 0 }),
      create_lead: () => ({ lead: { id: 'NOVO' } }),
    });
    const lead = await servico.criarLead('c1', {
      chave: 'tel:5511999999999',
      chaves: ['tel:5511999999999', 'nome:ana'],
      nome: 'Ana',
      telefone: '5511999999999',
    });
    assert.equal(lead.id, 'L9');
    assert.equal(pedidos.some((pedido) => pedido.ferramenta === 'create_lead'), false);
  });

  it('criar lead quando a busca pelo telefone acha o lead não chama create_lead e grava o vínculo', async () => {
    const { servico, vinculos } = await criar('5519991234567', true, {});
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      search_leads: buscaComLeads([LEAD_NA_BUSCA]),
      create_lead: () => ({ lead: { id: 'NOVO' } }),
    });
    const lead = await servico.criarLead('c1', {
      chave: 'tel:5519991234567',
      chaves: ['tel:5519991234567'],
      nome: 'Ana',
      telefone: '5519991234567',
    });
    assert.equal(lead.id, 'L4');
    assert.equal(pedidos.some((pedido) => pedido.ferramenta === 'create_lead'), false);
    assert.equal(await vinculos.obter('c1', 'tel:5519991234567'), 'L4');
  });

  it('criar lead lê o id de data.id quando a resposta não traz lead.id', async () => {
    const { servico, vinculos } = await criar('5511999999999', true, {});
    await configurar(servico);
    servidorSimulado(TODAS_FERRAMENTAS, {
      search_leads: () => ({ leads: [], total: 0 }),
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo', position: 1 }] }),
      create_lead: () => ({ data: { id: 'L8' } }),
      get_lead: () => ({ lead: { id: 'L8', project_id: 'P1', name: 'Zé' }, tags: [] }),
    });
    const lead = await servico.criarLead('c1', {
      chave: 'tel:5511999999999',
      chaves: ['tel:5511999999999'],
      nome: 'Zé',
      telefone: '5511999999999',
    });
    assert.equal(lead.id, 'L8');
    assert.equal(await vinculos.obter('c1', 'tel:5511999999999'), 'L8');
  });

  it('criar lead sem id na resposta: procura pelo telefone depois de criar e usa o lead que achar', async () => {
    const { servico, vinculos } = await criar('5511999999999', true, {});
    await configurar(servico);
    let buscas = 0;
    servidorSimulado(TODAS_FERRAMENTAS, {
      // Duas buscas antes da criação (as variantes) não acham nada. Depois da criação, o lead aparece.
      search_leads: () => {
        buscas += 1;
        return buscas <= 2
          ? { leads: [], total: 0 }
          : { leads: [{ id: 'L11', name: 'Zé', phone: '5511999999999' }], total: 1 };
      },
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo', position: 1 }] }),
      create_lead: () => ({ ok: true }),
    });
    const lead = await servico.criarLead('c1', {
      chave: 'tel:5511999999999',
      chaves: ['tel:5511999999999'],
      nome: 'Zé',
      telefone: '5511999999999',
    });
    assert.equal(lead.id, 'L11');
    assert.equal(await vinculos.obter('c1', 'tel:5511999999999'), 'L11');
  });

  it('criar lead apaga o "não encontrado" do cache: a próxima leitura da conversa acha o lead criado', async () => {
    const { servico } = await criar('5511999999999', true, { nomeDoContato: 'Zé' });
    await configurar(servico);
    let criado = false;
    servidorSimulado(TODAS_FERRAMENTAS, {
      search_leads: () =>
        criado ? { leads: [{ id: 'L12', name: 'Zé', phone: '5511999999999' }], total: 1 } : { leads: [], total: 0 },
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo', position: 1 }] }),
      create_lead: () => {
        criado = true;
        return { lead: { id: 'L12' } };
      },
      get_lead: () => ({ lead: { id: 'L12', project_id: 'P1', name: 'Zé', phone: '5511999999999' }, tags: [] }),
    });
    const primeira = await servico.leadDaConversa('c1');
    assert.equal(primeira.codigo, 'LEAD_NAO_ENCONTRADO');
    await servico.criarLead('c1', {
      chave: 'tel:5511999999999',
      chaves: ['tel:5511999999999', 'nome:ze'],
      nome: 'Zé',
      telefone: '5511999999999',
    });
    const depois = await servico.leadDaConversa('c1');
    assert.equal(depois.situacao, 'encontrado');
    assert.equal(depois.lead?.id, 'L12');
  });

  it('ordem: sem vínculo pelo telefone, a busca pelo telefone vem antes do vínculo por nome', async () => {
    const { servico, vinculos } = await criar('5511999999999', true, { nomeDoContato: 'Zé' });
    await configurar(servico);
    await vinculos.gravar('c1', 'nome:ze', 'L20');
    servidorSimulado(TODAS_FERRAMENTAS, {
      search_leads: buscaComLeads([{ id: 'L21', name: 'Zé Telefone', phone: '5511999999999' }]),
      get_lead: (argumentos) => ({ lead: { id: argumentos.lead_id, project_id: 'P1', name: 'Zé' }, tags: [] }),
    });
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.lead?.id, 'L21');
    assert.equal(resultado.origem, 'telefone');
  });

  it('sem lead pelo telefone, o vínculo por nome é usado por último', async () => {
    const { servico, vinculos } = await criar('5511999999999', true, { nomeDoContato: 'Zé' });
    await configurar(servico);
    await vinculos.gravar('c1', 'nome:ze', 'L20');
    servidorSimulado(TODAS_FERRAMENTAS, {
      search_leads: () => ({ leads: [], total: 0 }),
      get_lead: () => ({ lead: { id: 'L20', project_id: 'P1', name: 'Zé' }, tags: [] }),
    });
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.lead?.id, 'L20');
    assert.equal(resultado.origem, 'vinculo');
  });

  it('telefone brasileiro: a página com "551991234567" acha "+5519991234567" pela forma com o 9', async () => {
    const { servico } = await criar('551991234567', true, {});
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, { search_leads: buscaComLeads([LEAD_NA_BUSCA]) });
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.situacao, 'encontrado');
    assert.equal(resultado.lead?.id, 'L4');
    assert.deepEqual(
      pedidos.filter((pedido) => pedido.ferramenta === 'search_leads').map((pedido) => pedido.argumentos?.text),
      ['1991234567', '19991234567'],
    );
  });

  it('telefone salvo com formatação no Nexus ("+55 (19) 99123-4567"): achado pela busca dos 4 dígitos finais', async () => {
    const { servico } = await criar('5519991234567', true, {});
    await configurar(servico);
    const salvoFormatado = { ...LEAD_NA_BUSCA, phone: '+55 (19) 99123-4567' };
    // Busca literal, como um "contém" no banco: só dígitos não casam com o texto formatado.
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      search_leads: (argumentos) => {
        const texto = String(argumentos.text ?? '');
        const achados = [salvoFormatado, { id: 'L99', name: 'Outro', phone: '+55 (21) 98888-4567' }].filter((lead) =>
          lead.phone.includes(texto),
        );
        return { leads: achados, total: achados.length };
      },
    });
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.situacao, 'encontrado');
    assert.equal(resultado.lead?.id, 'L4');
    assert.deepEqual(
      pedidos.filter((pedido) => pedido.ferramenta === 'search_leads').map((pedido) => pedido.argumentos?.text),
      ['19991234567', '1991234567', '4567'],
    );
  });

  it('pedidos ao mesmo tempo do lead da mesma conversa (aba CRM, chip e IA) fazem uma busca só no Nexus', async () => {
    const { servico } = await criar('5511999999999', true, {});
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      search_leads: () => ({ leads: [{ id: 'L1', name: 'Ana', phone: '+55 11 99999-9999' }], total: 1 }),
    });
    const resultados = await Promise.all([
      servico.leadDaConversa('c1'),
      servico.leadDaConversa('c1'),
      servico.leadDaConversa('c1', { deFundo: true }),
    ]);
    assert.deepEqual(resultados.map((resultado) => resultado.lead?.id), ['L1', 'L1', 'L1']);
    assert.equal(pedidos.filter((pedido) => pedido.ferramenta === 'search_leads').length, 1);
  });

  it('@lid: a conversa sem número é achada pelo vínculo do id @lid', async () => {
    const { servico, vinculos } = await criar(null, true, { lid: '1234@lid', nomeDoContato: 'Zé' });
    await configurar(servico);
    await vinculos.gravar('c1', 'lid:1234@lid', 'L30');
    servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead: () => ({ lead: { id: 'L30', project_id: 'P1', name: 'Zé' }, tags: [] }),
      search_leads: () => ({ leads: [], total: 0 }),
    });
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.lead?.id, 'L30');
    assert.equal(resultado.origem, 'vinculo');
  });

  it('@lid sem vínculo: o contato não encontrado leva a chave lid: e as chaves do contato', async () => {
    const { servico } = await criar(null, true, { lid: '1234@lid', nomeDoContato: 'Zé' });
    await configurar(servico);
    servidorSimulado(TODAS_FERRAMENTAS, { search_leads: () => ({ leads: [], total: 0 }) });
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.codigo, 'LEAD_NAO_ENCONTRADO');
    assert.equal(resultado.contato?.chave, 'lid:1234@lid');
    assert.deepEqual(resultado.contato?.chaves, ['lid:1234@lid', 'nome:ze']);
  });

  it('conversa de grupo: situação grupo com o aviso, sem buscar no Nexus nem oferecer criar lead', async () => {
    const { servico } = await criar(null, true, { grupo: true, nomeDoContato: 'Turma do curso' });
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, { search_leads: () => ({ leads: [], total: 0 }) });
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.situacao, 'grupo');
    assert.equal(resultado.mensagem, 'Conversa em grupo: o CRM vale só para conversas individuais.');
    assert.equal(resultado.contato, undefined);
    assert.equal(pedidos.length, 0);
  });

  it('desvincular: tira os vínculos de telefone e de nome da conversa aberta, e a leitura seguinte não acha o lead', async () => {
    const { servico, vinculos } = await criar('5511999999999', true, { nomeDoContato: 'Zé' });
    await configurar(servico);
    await vinculos.gravar('c1', 'tel:5511999999999', 'L40');
    await vinculos.gravar('c1', 'nome:ze', 'L41');
    servidorSimulado(TODAS_FERRAMENTAS, { search_leads: () => ({ leads: [], total: 0 }) });
    await servico.desvincularContato('c1');
    assert.equal(await vinculos.obter('c1', 'tel:5511999999999'), null);
    assert.equal(await vinculos.obter('c1', 'nome:ze'), null);
    const resultado = await servico.leadDaConversa('c1');
    assert.equal(resultado.codigo, 'LEAD_NAO_ENCONTRADO');
  });

  it('SEM_PROJETO diz a conta que não tem projeto, para o painel abrir a escolha dela', async () => {
    const { servico } = await criar();
    await configurar(servico, { c1: 'P1' });
    const erro = await servico.colunas('c2').then(
      () => null,
      (motivo: unknown) => motivo,
    );
    assert.equal(erro instanceof ErroApp && erro.codigo, 'SEM_PROJETO');
    assert.equal(descreverErro(erro).contaId, 'c2');
  });

  it('avisa a mudança da situação: chave recusada e, depois, chave aceita de novo', async () => {
    let avisos = 0;
    const { servico } = await criar('5511999999999', true, {
      detectarNexus: async () => null,
      aoMudarSituacao: () => {
        avisos += 1;
      },
    });
    await configurar(servico);
    servidorSimulado(TODAS_FERRAMENTAS, {}, { tokenAceito: TOKEN_NOVO });
    await assert.rejects(servico.colunas('c1'));
    assert.equal(avisos, 1);
    servidorSimulado(TODAS_FERRAMENTAS, { get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo', position: 1 }] }) });
    await servico.colunas('c1');
    assert.equal(avisos, 2);
  });

  it('teste de início: uma chamada só (list_projects) depois de abrir a sessão, e nada é gravado no Nexus', async () => {
    const { servico } = await criar();
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      list_projects: () => ({ projects: [{ id: 'P1', name: 'A' }, { id: 'P2', name: 'B' }] }),
    });
    const resultado = await servico.verificarConexao();
    assert.deepEqual(resultado, { ok: true, mensagem: 'Conexão com o Nexus: 2 projetos.' });
    assert.deepEqual(
      pedidos.filter((pedido) => pedido.ferramenta !== null).map((pedido) => pedido.ferramenta),
      ['list_projects'],
    );
  });

  it('etiquetar, nota e editar tiram o lead do cache: a próxima leitura vai ao Nexus de novo', async () => {
    // Relógio falso: cada requisição conta no limite do minuto, e este teste faz mais de 15 em poucos milissegundos.
    let agora = 0;
    const { servico } = await criar('5511999999999', true, { relogio: () => agora });
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      search_leads: () => ({ leads: [{ id: 'L50', name: 'Ana', phone: '5511999999999', stage_id: 'S1' }], total: 1 }),
      get_lead: () => ({ lead: { id: 'L50', project_id: 'P1', name: 'Ana', phone: '5511999999999', stage_id: 'S1' }, tags: [] }),
      tag_lead: () => ({ tags_applied: ['quente'] }),
      add_note: () => ({ note: { id: 'N1', content: 'Ligar amanhã' } }),
      list_custom_fields: () => ({ fields: [] }),
      update_lead: () => ({ lead: { id: 'L50' } }),
    });
    const buscas = () => pedidos.filter((pedido) => pedido.ferramenta === 'search_leads').length;
    await servico.leadDaConversa('c1');
    assert.equal(buscas(), 1);
    await servico.etiquetar('c1', 'L50', 'quente', false);
    await servico.leadDaConversa('c1');
    assert.equal(buscas(), 2);
    await servico.adicionarNota('c1', 'L50', 'Ligar amanhã', null);
    await servico.leadDaConversa('c1');
    assert.equal(buscas(), 3);
    agora += 61_000;
    await servico.salvarContato('c1', 'L50', {
      nome: 'Ana Nova',
      email: '',
      telefone: '',
      empresa: '',
      cargo: '',
      site: '',
      instagram: '',
      origem: '',
    });
    await servico.leadDaConversa('c1');
    assert.equal(buscas(), 4);
  });
});

describe('CRM: rodada 2 (criação sem confirmação, busca de fundo)', () => {
  it('criar lead sem id e sem achar pelo telefone: pede para conferir no Nexus e bloqueia novo Criar do contato por 5 minutos', async () => {
    let agora = 0;
    const { servico } = await criar('5511999999999', true, { relogio: () => agora });
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      search_leads: () => ({ leads: [], total: 0 }),
      get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo', position: 1 }] }),
      create_lead: () => ({ ok: true }),
    });
    const contato = { chave: 'tel:5511999999999', chaves: ['tel:5511999999999'], nome: 'Zé', telefone: '5511999999999' };
    await assert.rejects(
      servico.criarLead('c1', contato),
      (erro: unknown) =>
        erro instanceof ErroApp &&
        erro.codigo === 'LEAD_PODE_TER_SIDO_CRIADO' &&
        erro.message === 'O lead pode ter sido criado. Confira no Nexus antes de tentar de novo.',
    );
    const criacoes = () => pedidos.filter((pedido) => pedido.ferramenta === 'create_lead').length;
    assert.equal(criacoes(), 1);
    // Bloqueado: o segundo Criar não chega ao Nexus.
    await assert.rejects(servico.criarLead('c1', contato), (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'CRIACAO_EM_CONFIRMACAO');
    assert.equal(criacoes(), 1);
    // Passados os 5 minutos, o Criar volta a valer.
    agora += 5 * 60_000;
    await assert.rejects(servico.criarLead('c1', contato), (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'LEAD_PODE_TER_SIDO_CRIADO');
    assert.equal(criacoes(), 2);
  });

  it('busca de fundo sem vaga na cota: descartada com código CHAMADA_DESCARTADA e nenhum pedido sai ao Nexus', async () => {
    const { servico } = await criar('5511999999999', true, { relogio: () => 0 });
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, { search_leads: () => ({ leads: [], total: 0 }) });
    // A sessão (3 pedidos) e 12 buscas enchem o minuto: 15 requisições, que é o limite do app.
    for (let numero = 0; numero < 13; numero++) {
      await servico.buscar('c1', `contato ${numero}`);
    }
    const ate = pedidos.length;
    const resultado = await servico.leadDaConversa('c1', { deFundo: true });
    assert.equal(resultado.codigo, 'CHAMADA_DESCARTADA');
    assert.equal(pedidos.length, ate);
  });
});

describe('CRM: verificar de novo consulta o Nexus', () => {
  it('"não encontrado" guardado: sem atualizar, o cache responde; com atualizar, a busca do contato volta ao Nexus', async () => {
    const { servico } = await criar('5511999999999');
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, { search_leads: () => ({ leads: [], total: 0 }) });
    const buscas = () => pedidos.filter((pedido) => pedido.ferramenta === 'search_leads').length;
    const primeira = await servico.leadDaConversa('c1');
    assert.equal(primeira.situacao, 'nao-encontrado');
    const depoisDaPrimeira = buscas();
    await servico.leadDaConversa('c1');
    assert.equal(buscas(), depoisDaPrimeira, 'sem atualizar, o "não encontrado" guardado responde');
    await servico.leadDaConversa('c1', { atualizar: true });
    assert.ok(buscas() > depoisDaPrimeira, 'verificar de novo busca no Nexus');
  });
});

describe('CRM: rodada 3 (busca de fundo com vínculo e cota cheia)', () => {
  it('vínculo com cota cheia: a busca de fundo descartada não vira "não encontrado" e não fica no cache', async () => {
    let agora = 0;
    const { servico, vinculos } = await criar(null, true, { lid: '1234@lid', nomeDoContato: 'Zé', relogio: () => agora });
    await configurar(servico);
    await vinculos.gravar('c1', 'lid:1234@lid', 'L30');
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead: () => ({ lead: { id: 'L30', project_id: 'P1', name: 'Zé' }, tags: [] }),
      search_leads: () => ({ leads: [], total: 0 }),
    });
    // Busca de fundo com a cota livre: lê o lead pelo vínculo e guarda o resultado no cache por 5 minutos.
    const primeira = await servico.leadDaConversa('c1', { deFundo: true });
    assert.equal(primeira.origem, 'vinculo');
    // Passados 5 minutos, o cache venceu. O usuário enche o minuto com 15 requisições no mesmo instante.
    agora += 5 * 60_000;
    const antes = pedidos.length;
    for (let numero = 0; numero < 20 && pedidos.length < antes + 15; numero++) {
      await servico.buscar('c1', `contato ${numero}`);
    }
    assert.equal(pedidos.length, antes + 15);
    const ateDescarte = pedidos.length;
    const descartada = await servico.leadDaConversa('c1', { deFundo: true });
    assert.equal(descartada.codigo, 'CHAMADA_DESCARTADA');
    assert.equal(descartada.situacao, 'erro');
    assert.equal(pedidos.length, ateDescarte);
    // Com a cota de volta, o contato é lido no Nexus de novo, sem "não encontrado" guardado.
    agora += 60_000;
    const depois = await servico.leadDaConversa('c1', { deFundo: true });
    assert.equal(depois.situacao, 'encontrado');
    assert.equal(depois.lead?.id, 'L30');
    assert.ok(pedidos.length > ateDescarte);
  });
});

describe('CRM: apagar nota e ordem dos cards', () => {
  const FUNIL = {
    search_leads: () => ({
      leads: [
        { id: 'L1', name: 'Ana', phone: '5511911111111', stage_id: 'S1' },
        { id: 'L2', name: 'Bia', phone: '5511922222222', stage_id: 'S1' },
        { id: 'L3', name: 'Caio', phone: '5511933333333', stage_id: 'S1' },
        { id: 'L4', name: 'Dani', phone: '5511944444444', stage_id: 'S2' },
      ],
      total: 4,
    }),
    get_lead_pipeline: () => ({ stages: [{ id: 'S1', name: 'Novo' }, { id: 'S2', name: 'Proposta' }] }),
  };
  const etapaS1 = (leads: { id: string; colunaId: string | null }[]) =>
    leads.filter((lead) => lead.colunaId === 'S1').map((lead) => lead.id);

  it('apagar nota confere que ela é do lead e só então manda confirm: true', async () => {
    const { servico } = await criar();
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead: () => ({ lead: { id: 'L1', project_id: 'P1', name: 'Ana' }, tags: [] }),
      list_notes: () => ({ notes: [{ id: 'N1', content: 'Ligar amanhã', created_at: '2026-11-20T12:00:00Z' }] }),
      delete_note: () => ({ success: true }),
    });
    await servico.apagarNota('c1', 'L1', 'N1');
    assert.deepEqual(pedidos.find((pedido) => pedido.ferramenta === 'delete_note')?.argumentos, { note_id: 'N1', confirm: true });
  });

  it('apagar nota que não é do lead é recusado e nada é apagado', async () => {
    const { servico } = await criar();
    await configurar(servico);
    const pedidos = servidorSimulado(TODAS_FERRAMENTAS, {
      get_lead: () => ({ lead: { id: 'L1', project_id: 'P1', name: 'Ana' }, tags: [] }),
      list_notes: () => ({ notes: [{ id: 'N1', content: 'Ligar amanhã' }] }),
      delete_note: () => ({ success: true }),
    });
    await assert.rejects(
      servico.apagarNota('c1', 'L1', 'N999'),
      (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'NOTA_OUTRO_LEAD'
    );
    assert.equal(pedidos.some((pedido) => pedido.ferramenta === 'delete_note'), false);
  });

  it('ordem escolhida na tela vale ao listar: lead sem posição salva vai para o topo', async () => {
    const { servico } = await criar();
    await configurar(servico);
    servidorSimulado(TODAS_FERRAMENTAS, FUNIL);
    await servico.ordenarColuna('c1', 'S1', ['L3', 'L1']);
    const quadro = await servico.quadroKanban('c1');
    assert.deepEqual(etapaS1(quadro.leads), ['L2', 'L3', 'L1']);
  });

  it('a ordem salva continua depois de reiniciar o serviço (fica no disco, não na memória)', async () => {
    const { servico, cofre, pasta, vinculos } = await criar();
    await configurar(servico);
    servidorSimulado(TODAS_FERRAMENTAS, FUNIL);
    await servico.ordenarColuna('c1', 'S1', ['L3', 'L1', 'L2']);
    const reiniciado = criarServicoCrm({
      caminhos: { usuario: pasta, dados: join(pasta, 'dados'), audios: join(pasta, 'audios') },
      cofre,
      ponte: {} as never,
      vinculos,
    });
    const quadro = await reiniciado.quadroKanban('c1');
    assert.deepEqual(etapaS1(quadro.leads), ['L3', 'L1', 'L2']);
  });

  it('ordenar uma etapa não muda a ordem das outras', async () => {
    const { servico } = await criar();
    await configurar(servico);
    servidorSimulado(TODAS_FERRAMENTAS, FUNIL);
    await servico.ordenarColuna('c1', 'S1', ['L3', 'L1']);
    await servico.ordenarColuna('c1', 'S2', []);
    const quadro = await servico.quadroKanban('c1');
    assert.deepEqual(etapaS1(quadro.leads), ['L2', 'L3', 'L1']);
    assert.deepEqual(quadro.leads.filter((lead) => lead.colunaId === 'S2').map((lead) => lead.id), ['L4']);
  });

  it('ordenar uma etapa que não existe no funil é recusado', async () => {
    const { servico } = await criar();
    await configurar(servico);
    servidorSimulado(TODAS_FERRAMENTAS, FUNIL);
    await assert.rejects(
      servico.ordenarColuna('c1', 'S9', ['L1']),
      (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'ETAPA_INEXISTENTE'
    );
  });
});
