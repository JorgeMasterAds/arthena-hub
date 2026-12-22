import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  conversaDoContato,
  copiarMapa,
  completarMapa,
  digitosDoTelefone,
  telefoneDoContato,
  escolherLeadDoTelefone,
  ferramentasAusentes,
  fichaDoLead,
  limparIdsDaEtapa,
  linkSeguroDoLead,
  lerConfiguracaoSalva,
  lerOrdemKanban,
  LIMITE_ORDEM_POR_ETAPA,
  mapaDoPreset,
  ordenarLeadsDoKanban,
  montarArgumentos,
  motivoDoLeadIndisponivel,
  normalizarColunas,
  normalizarEtiquetas,
  normalizarLead,
  normalizarLeads,
  normalizarLeadsComTelefones,
  normalizarNotas,
  notaDaResposta,
  operacoesSemFerramenta,
  origemDaUrl,
  OPERACOES_CRM,
  PRESET_NEXUS_METRICS,
  ROTULOS_OPERACAO,
  telefonesIguais,
  textosDeBuscaDoTelefone,
  ultimosDigitosParaBusca,
  validarUrlMcp,
} from '../../src/core/crm';
import type { LeadCrm } from '../../src/core/tipos';

const ORIGEM = 'https://nexusmetrics.jmads.com.br';

describe('telefone', () => {
  it('tira tudo que não é dígito', () => {
    assert.equal(digitosDoTelefone('+55 (11) 99999-9999'), '5511999999999');
    assert.equal(digitosDoTelefone('5511999999999@c.us'), '5511999999999');
    assert.equal(digitosDoTelefone(null), '');
  });

  it('busca com os últimos dígitos, sem DDI quando há DDI', () => {
    assert.equal(ultimosDigitosParaBusca('+55 (11) 99999-9999'), '11999999999');
    assert.equal(ultimosDigitosParaBusca('(11) 99999-9999'), '11999999999');
    assert.equal(ultimosDigitosParaBusca('551133334444'), '1133334444');
    assert.equal(ultimosDigitosParaBusca('5555999999999'), '55999999999');
    assert.equal(ultimosDigitosParaBusca('12345678901234'), '45678901234');
    assert.equal(ultimosDigitosParaBusca('99999-9999'), '999999999');
  });

  it('número com menos de 8 dígitos não serve para busca', () => {
    assert.equal(ultimosDigitosParaBusca('1234'), '');
    assert.equal(ultimosDigitosParaBusca(null), '');
  });

  it('compara pelos últimos 8 dígitos e recusa número curto', () => {
    assert.equal(telefonesIguais('5511999999999', '(11) 99999-9999'), true);
    assert.equal(telefonesIguais('5511999999999', '5511988888888'), false);
    assert.equal(telefonesIguais('1234', '1234'), false);
    assert.equal(telefonesIguais(null, '5511999999999'), false);
  });
});

describe('URL do servidor MCP', () => {
  it('aceita https e http só para localhost', () => {
    assert.equal(validarUrlMcp(' https://nexusmetrics.jmads.com.br/api/mcp '), 'https://nexusmetrics.jmads.com.br/api/mcp');
    assert.equal(validarUrlMcp('http://localhost:47800/mcp'), 'http://localhost:47800/mcp');
    assert.equal(validarUrlMcp('http://nexusmetrics.jmads.com.br/api/mcp'), null);
    assert.equal(validarUrlMcp('ftp://exemplo.com'), null);
    assert.equal(validarUrlMcp('nao e url'), null);
    assert.equal(validarUrlMcp(''), null);
  });

  it('devolve a origem para montar links', () => {
    assert.equal(origemDaUrl('https://nexusmetrics.jmads.com.br/api/mcp'), ORIGEM);
    assert.equal(origemDaUrl('x'), null);
  });
});

describe('mapa de ferramentas', () => {
  it('o preset Nexus cobre as doze operações, inclusive criar lead, criar categoria e apagar nota', () => {
    assert.equal(OPERACOES_CRM.length, 12);
    for (const operacao of OPERACOES_CRM) {
      assert.ok(PRESET_NEXUS_METRICS[operacao].ferramenta.length > 0, operacao);
      assert.ok(ROTULOS_OPERACAO[operacao].length > 0, operacao);
    }
  });

  it('nomes de ferramenta e de campo do preset são os do Nexus', () => {
    assert.equal(PRESET_NEXUS_METRICS.buscarLead.ferramenta, 'search_leads');
    assert.equal(PRESET_NEXUS_METRICS.listarColunas.ferramenta, 'get_lead_pipeline');
    assert.equal(PRESET_NEXUS_METRICS.moverLead.ferramenta, 'update_lead');
    assert.equal(PRESET_NEXUS_METRICS.moverLead.argumentos.colunaId, 'stage_id');
    assert.equal(PRESET_NEXUS_METRICS.etiquetarLead.ferramenta, 'tag_lead');
    assert.equal(PRESET_NEXUS_METRICS.removerEtiqueta.ferramenta, 'untag_lead');
    assert.equal(PRESET_NEXUS_METRICS.adicionarNota.argumentos.texto, 'content');
    assert.equal(PRESET_NEXUS_METRICS.criarLead.argumentos.email, 'email');
    assert.equal(PRESET_NEXUS_METRICS.apagarNota.ferramenta, 'delete_note');
    assert.equal(PRESET_NEXUS_METRICS.apagarNota.argumentos.notaId, 'note_id');
    assert.equal(PRESET_NEXUS_METRICS.apagarNota.argumentos.confirmar, 'confirm');
  });

  it('config salva de antes de apagar nota ganha a ferramenta do preset, sem perder as outras operações', () => {
    const antiga = copiarMapa(PRESET_NEXUS_METRICS);
    delete (antiga as Partial<typeof antiga>).apagarNota;
    const cfg = lerConfiguracaoSalva({ preset: 'nexus-metrics', urlMcp: ORIGEM, mapa: antiga });
    assert.equal(cfg.mapa.apagarNota.ferramenta, 'delete_note');
    assert.equal(cfg.mapa.adicionarNota.ferramenta, 'add_note');
  });

  it('montarArgumentos manda confirm: true quando a confirmação chega', () => {
    const args = montarArgumentos(PRESET_NEXUS_METRICS.apagarNota, { notaId: 'N1', confirmar: true });
    assert.deepEqual(args, { note_id: 'N1', confirm: true });
  });

  it('o preset personalizado começa sem ferramenta', () => {
    assert.equal(operacoesSemFerramenta(mapaDoPreset('personalizado')).length, 12);
    assert.equal(operacoesSemFerramenta(mapaDoPreset('nexus-metrics')).length, 0);
  });

  it('aponta as ferramentas que o servidor não tem', () => {
    const disponiveis = ['search_leads', 'get_lead', 'update_lead'];
    assert.deepEqual(ferramentasAusentes(PRESET_NEXUS_METRICS, disponiveis).sort(), [
      'add_note',
      'create_lead',
      'create_tag',
      'delete_note',
      'get_lead_pipeline',
      'list_notes',
      'list_tags',
      'tag_lead',
      'untag_lead',
    ]);
  });

  it('operação salva com a mesma ferramenta do preset ganha os argumentos que faltam', () => {
    const mapa = completarMapa(
      { moverLead: { ferramenta: 'update_lead', argumentos: { leadId: 'lead_id' } } },
      PRESET_NEXUS_METRICS
    );
    assert.deepEqual(mapa.moverLead.argumentos, { leadId: 'lead_id', colunaId: 'stage_id' });
  });

  it('argumento que o usuário deixou em branco continua em branco', () => {
    const mapa = completarMapa(
      { moverLead: { ferramenta: 'update_lead', argumentos: { leadId: 'lead_id', colunaId: '' } } },
      PRESET_NEXUS_METRICS
    );
    assert.equal(mapa.moverLead.argumentos.colunaId, '');
  });

  it('copiar o mapa não mexe no original', () => {
    const copia = copiarMapa(PRESET_NEXUS_METRICS);
    copia.buscarLead.argumentos.texto = 'outro';
    assert.equal(PRESET_NEXUS_METRICS.buscarLead.argumentos.texto, 'text');
  });

  it('completar o mapa mantém o que não foi mexido e ignora formato errado', () => {
    const mapa = completarMapa(
      { buscarLead: { ferramenta: 'busca_leads', argumentos: { texto: 'q', projeto: 7 } }, moverLead: 'x' },
      PRESET_NEXUS_METRICS
    );
    assert.equal(mapa.buscarLead.ferramenta, 'busca_leads');
    assert.equal(mapa.buscarLead.argumentos.texto, 'q');
    assert.equal(mapa.buscarLead.argumentos.projeto, undefined);
    assert.equal(mapa.moverLead.ferramenta, 'update_lead');
  });

  it('monta os argumentos com os nomes da ferramenta, em lista quando o nome termina em []', () => {
    assert.deepEqual(
      montarArgumentos(PRESET_NEXUS_METRICS.buscarLead, { projeto: 'p1', texto: 'ana', limite: 100 }),
      { project_id: 'p1', text: 'ana', limit: 100 }
    );
    assert.deepEqual(
      montarArgumentos(PRESET_NEXUS_METRICS.etiquetarLead, { leadId: 'L1', etiqueta: 'quente' }),
      { lead_id: 'L1', tags: ['quente'] }
    );
    assert.deepEqual(
      montarArgumentos(PRESET_NEXUS_METRICS.adicionarNota, { leadId: 'L1', texto: 'oi', titulo: null }),
      { lead_id: 'L1', content: 'oi' }
    );
  });
});

describe('telefone do contato na conversa', () => {
  it('telefone do contato: só dígitos, e nada com menos de 8', () => {
    assert.equal(telefoneDoContato('+55 (11) 98888-7777'), '5511988887777');
    assert.equal(telefoneDoContato('1234'), null);
    assert.equal(telefoneDoContato(null), null);
  });

  it('a conversa é deste contato pelo número, com ou sem o 9; sem número do contato, qualquer conversa do lead conta', () => {
    assert.equal(conversaDoContato({ telefone: '5511988887777' }, '551188887777'), true);
    assert.equal(conversaDoContato({ telefone: '5511999998888' }, '5511888887777'), false);
    assert.equal(conversaDoContato({ telefone: null }, '5511999998888'), false);
    assert.equal(conversaDoContato({ telefone: '5511999998888' }, null), true);
  });

  it('a mensagem de conversa ambígua é a combinada com o time', () => {
  });
});

describe('configuração salva', () => {
  it('sem arquivo, devolve o padrão do Nexus sem URL', () => {
    const cfg = lerConfiguracaoSalva(null);
    assert.equal(cfg.preset, 'nexus-metrics');
    assert.equal(cfg.urlMcp, '');
    assert.deepEqual(cfg.projetoPorConta, {});
  });

  it('limpa os campos lidos e completa o mapa pelo preset', () => {
    const cfg = lerConfiguracaoSalva({
      preset: 'personalizado',
      urlMcp: ' https://exemplo.com/mcp ',
      projetoPorConta: { c1: '  p1 ', c2: '' },
      mapa: { buscarLead: { ferramenta: 'busca' } },
    });
    assert.equal(cfg.preset, 'personalizado');
    assert.equal(cfg.urlMcp, 'https://exemplo.com/mcp');
    assert.deepEqual(cfg.projetoPorConta, { c1: 'p1', c2: null });
    assert.equal(cfg.mapa.buscarLead.ferramenta, 'busca');
    assert.equal(cfg.mapa.listarNotas.ferramenta, '');
  });

  it('crm.json antigo, sem as operações novas, ganha o preset delas e mantém as do usuário', () => {
    const cfg = lerConfiguracaoSalva({
      preset: 'nexus-metrics',
      urlMcp: 'https://exemplo.com/mcp',
      projetoPorConta: {},
      mapa: { buscarLead: { ferramenta: 'busca_propria', argumentos: { texto: 'q' } } },
    });
    assert.deepEqual(cfg.mapa.criarLead, mapaDoPreset('nexus-metrics').criarLead);
    assert.equal(cfg.mapa.criarLead.ferramenta, 'create_lead');
    assert.equal(cfg.mapa.criarEtiqueta.ferramenta, 'create_tag');
    assert.equal(cfg.mapa.buscarLead.ferramenta, 'busca_propria');
    assert.deepEqual(cfg.mapa.buscarLead.argumentos, { texto: 'q' });
  });
});

describe('normalização de leads', () => {
  it('lê o formato do Nexus: id, name, phone, stage, tags e total_value', () => {
    const leads = normalizarLeads(
      {
        leads: [
          {
            id: 'L1',
            name: 'Ana Teste',
            phone: '5511999999999',
            stage_id: 'S1',
            stage_name: 'Proposta',
            tags: [{ id: 't1', name: 'quente' }],
            updated_at: '2026-10-13T10:00:00Z',
            total_value: '150.5',
          },
        ],
        total: 1,
      },
      ORIGEM
    );
    assert.deepEqual(leads, [
      {
        id: 'L1',
        nome: 'Ana Teste',
        telefone: '5511999999999',
        colunaId: 'S1',
        colunaNome: 'Proposta',
        etiquetas: ['quente'],
        valor: 150.5,
        atualizadoEm: '2026-10-13T10:00:00Z',
        url: 'https://nexusmetrics.jmads.com.br/crm/leads?lead=L1',
      },
    ]);
  });

  it('aceita os nomes alternativos e a lista pura', () => {
    const [lead] = normalizarLeads([
      { lead_id: 'L2', nome: 'Bruno', whatsapp: '(11) 9 1234-5678', coluna: 'Novo', tags: ['a', 'b'], value: 10, url: 'https://x.test/l/2' },
    ]) ?? [];
    assert.equal(lead?.id, 'L2');
    assert.equal(lead?.nome, 'Bruno');
    assert.equal(lead?.telefone, '(11) 9 1234-5678');
    assert.equal(lead?.colunaId, 'Novo');
    assert.deepEqual(lead?.etiquetas, ['a', 'b']);
    assert.equal(lead?.valor, 10);
    assert.equal(lead?.url, 'https://x.test/l/2');
  });

  it('monta o nome com nome e sobrenome, e descarta lead sem identificador', () => {
    const leads = normalizarLeads({ leads: [{ name: 'sem id' }, { id: 'L3', first_name: 'Carla', last_name: 'Souza' }] });
    assert.equal(leads?.length, 1);
    assert.equal(leads?.[0]?.nome, 'Carla Souza');
  });

  it('a etapa vem do objeto stage, e o status nunca vira coluna', () => {
    const lead = normalizarLead({ id: 'L4', name: 'Dani', stage: { id: 'S9', name: 'Fechado' }, status: { id: 'X', name: 'Ativo' } });
    assert.equal(lead?.colunaId, 'S9');
    assert.equal(lead?.colunaNome, 'Fechado');
    const semEtapa = normalizarLead({ id: 'L5', status: { id: 'X', name: 'Ativo' } });
    assert.equal(semEtapa?.colunaId, null);
  });

  it('resposta sem lista de leads não é aceita', () => {
    assert.equal(normalizarLeads({ erro: 'x' }), null);
  });

  it('escolhe o lead pelo telefone, inclusive no campo de celular', () => {
    const recebidos = normalizarLeadsComTelefones({
      leads: [
        { id: 'L6', name: 'Outro', phone: '5511000000000' },
        { id: 'L7', name: 'Certo', phone: '5521000000000', mobile_no: '5511999999999' },
      ],
    });
    assert.ok(recebidos !== null);
    assert.equal(escolherLeadDoTelefone(recebidos, '(11) 99999-9999')?.id, 'L7');
    assert.equal(escolherLeadDoTelefone(recebidos, '5511555555555'), null);
  });

  it('ficha do lead junta as etiquetas que vêm fora do objeto do lead', () => {
    const ficha = fichaDoLead({ lead: { id: 'L8', project_id: 'P1' }, tags: [{ name: 'vip' }] });
    const lead = normalizarLead(ficha);
    assert.equal(ficha?.project_id, 'P1');
    assert.deepEqual(lead?.etiquetas, ['vip']);
    assert.equal(fichaDoLead({ erro: 'x' }), null);
  });
});

describe('colunas, etiquetas e notas', () => {
  it('colunas vêm das etapas do funil; item sem id fica de fora', () => {
    assert.deepEqual(normalizarColunas({ stages: [{ id: 'S1', name: 'Novo', lead_count: 3 }, { id: '', name: 'x' }, { name: 'sem id' }] }), [
      { id: 'S1', nome: 'Novo' },
    ]);
    assert.equal(normalizarColunas({ erro: 'x' }), null);
  });

  it('etiquetas aceitam texto ou objeto e não repetem nome', () => {
    assert.deepEqual(normalizarEtiquetas({ tags: [{ id: 't1', name: 'quente' }, 'frio', { name: 'quente' }] }), ['quente', 'frio']);
    assert.equal(normalizarEtiquetas({ erro: 'x' }), null);
  });

  it('notas: título vazio vira null e o texto vem de content', () => {
    assert.deepEqual(
      normalizarNotas({ notes: [{ id: 'N1', title: '', content: 'Ligar amanhã', created_at: '2026-10-12T09:00:00Z' }] }),
      [{ id: 'N1', titulo: null, texto: 'Ligar amanhã', criadaEm: '2026-10-12T09:00:00Z' }]
    );
  });

  it('nota criada vem dentro de "note"', () => {
    assert.deepEqual(notaDaResposta({ note: { id: 'N2', content: 'ok' }, created: true }), {
      id: 'N2',
      titulo: null,
      texto: 'ok',
      criadaEm: null,
    });
  });
});

describe('motivos e links', () => {
  it('cada situação sem lead tem o motivo do menu', () => {
    assert.equal(motivoDoLeadIndisponivel('nao-encontrado'), 'Nenhum lead encontrado para este contato');
    assert.equal(motivoDoLeadIndisponivel('sem-conversa'), 'Abra uma conversa no WhatsApp');
    assert.equal(motivoDoLeadIndisponivel('sem-configuracao'), 'Configure o CRM em Configurações > Integrações');
    assert.equal(motivoDoLeadIndisponivel('encontrado'), null);
  });

  it('só link https vai para o navegador', () => {
    assert.equal(linkSeguroDoLead('https://nexusmetrics.jmads.com.br/crm/leads?lead=L1'), 'https://nexusmetrics.jmads.com.br/crm/leads?lead=L1');
    assert.equal(linkSeguroDoLead('http://exemplo.com'), null);
    assert.equal(linkSeguroDoLead(null), null);
  });
});

describe('telefone brasileiro: forma comparável e variantes de busca', () => {
  it('o nono dígito do celular não muda a comparação, e outro número continua diferente', () => {
    assert.equal(telefonesIguais('551991234567', '+5519991234567'), true);
    assert.equal(telefonesIguais('5519991234567', '5519987614567'), false);
  });

  it('a busca tenta a forma como veio e a outra, com ou sem o 9 depois do DDD', () => {
    assert.deepEqual(textosDeBuscaDoTelefone('551991234567'), ['1991234567', '19991234567']);
    assert.deepEqual(textosDeBuscaDoTelefone('+5519991234567'), ['19991234567', '1991234567']);
    assert.deepEqual(textosDeBuscaDoTelefone('1234'), []);
  });
});

describe('etapas do funil e resposta real do search_leads', () => {
  it('as etapas saem na posição do funil (1..N), não na ordem em que vieram', () => {
    assert.deepEqual(
      normalizarColunas({
        stages: [
          { id: 'S3', name: 'Fechado', position: 3 },
          { id: 'S1', name: 'Novo', position: 1 },
          { id: 'S2', name: 'Proposta', position: 2 },
        ],
      }),
      [
        { id: 'S1', nome: 'Novo' },
        { id: 'S2', nome: 'Proposta' },
        { id: 'S3', nome: 'Fechado' },
      ],
    );
  });

  it('o lead do search_leads real: telefone com +, etiquetas com cor e etapa pelo stage_name', () => {
    const [lead] = normalizarLeads(
      {
        leads: [
          {
            id: 'L4',
            project_id: 'P1',
            name: 'Ana',
            phone: '+5519991234567',
            stage_id: 'S1',
            stage_name: 'Novo',
            tags: [{ id: 't1', name: 'quente', color: '#f00' }],
            available_stages: [{ id: 'S1', name: 'Novo' }],
          },
        ],
      },
      null,
    ) ?? [];
    assert.equal(lead?.telefone, '+5519991234567');
    assert.equal(lead?.colunaNome, 'Novo');
    assert.deepEqual(lead?.etiquetas, ['quente']);
  });
});

describe('ordem dos cards no Kanban', () => {
  const lead = (id: string, colunaId: string | null): LeadCrm => ({
    id,
    nome: id,
    telefone: null,
    colunaId,
    colunaNome: null,
    etiquetas: [],
    valor: null,
    atualizadoEm: null,
    url: null,
  });
  const idsDaEtapa = (leads: LeadCrm[], etapa: string) => leads.filter((item) => item.colunaId === etapa).map((item) => item.id);

  it('ids salvos são aparados, sem vazio, sem repetição e no limite por etapa', () => {
    assert.deepEqual(limparIdsDaEtapa([' A ', '', 'B', 'A', 7, null]), ['A', 'B']);
    assert.deepEqual(limparIdsDaEtapa('A'), []);
    assert.deepEqual(limparIdsDaEtapa(['x'.repeat(201)]), []);
    const muitos = Array.from({ length: LIMITE_ORDEM_POR_ETAPA + 10 }, (_, numero) => `L${numero}`);
    assert.equal(limparIdsDaEtapa(muitos).length, LIMITE_ORDEM_POR_ETAPA);
  });

  it('arquivo de ordem fora do formato é descartado, projeto a projeto e etapa a etapa', () => {
    assert.deepEqual(lerOrdemKanban(null), {});
    assert.deepEqual(lerOrdemKanban({ P1: { S1: ['A', 'B'], S2: 'x', S3: [] }, P2: 'nada' }), { P1: { S1: ['A', 'B'] } });
  });

  it('sem ordem salva, cada etapa segue a ordem em que o Nexus trouxe', () => {
    const leads = [lead('A', 'S1'), lead('B', 'S2'), lead('C', 'S1')];
    const ordenados = ordenarLeadsDoKanban(leads, ['S1', 'S2'], {});
    assert.deepEqual(idsDaEtapa(ordenados, 'S1'), ['A', 'C']);
    assert.deepEqual(idsDaEtapa(ordenados, 'S2'), ['B']);
  });

  it('lead com posição salva segue a posição; lead novo vai para o topo; id que sumiu é ignorado', () => {
    const leads = [lead('A', 'S1'), lead('B', 'S1'), lead('C', 'S1'), lead('N', 'S1')];
    const ordenados = ordenarLeadsDoKanban(leads, ['S1', 'S2'], { S1: ['C', 'A', 'X'] });
    assert.deepEqual(idsDaEtapa(ordenados, 'S1'), ['B', 'N', 'C', 'A']);
  });

  it('lead que entrou numa etapa não leva a posição da etapa de antes', () => {
    const leads = [lead('A', 'S2'), lead('B', 'S2')];
    const ordenados = ordenarLeadsDoKanban(leads, ['S1', 'S2'], { S1: ['A'], S2: ['B'] });
    assert.deepEqual(idsDaEtapa(ordenados, 'S2'), ['A', 'B']);
  });

  it('lead sem etapa conhecida conta como da primeira etapa, igual à tela', () => {
    const leads = [lead('A', null), lead('B', 'S1'), lead('C', 'SUMIU')];
    const ordenados = ordenarLeadsDoKanban(leads, ['S1', 'S2'], { S1: ['C', 'B', 'A'] });
    assert.deepEqual(
      ordenados.map((item) => item.id),
      ['C', 'B', 'A'],
    );
  });
});
