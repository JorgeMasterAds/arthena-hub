import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CANAIS } from '../../src/core/canais';
import type { LeadCrm, LeadDaConversa, Nota, RespostaPronta } from '../../src/core/tipos';
import {
  criarServicoAcoesPagina,
  type DependenciasAcoesPagina,
  escolherAtalho,
  LIMITE_TEXTO_PEDIDO,
  MOTIVO_SEM_TAREFAS,
  type ResultadoAcaoDaPagina,
  validarPedidoAcaoDaPagina,
} from '../../src/desktop/acoes-pagina';

const CONTA = 'conta-1';

const LEAD: LeadCrm = {
  id: 'lead-7',
  nome: 'Maria Souza',
  telefone: '5511999998888',
  colunaId: 'col-1',
  colunaNome: 'Novo contato',
  etiquetas: [],
  valor: null,
  atualizadoEm: null,
  url: 'https://nexus.example.com/leads/lead-7',
};

const ENCONTRADO: LeadDaConversa = {
  situacao: 'encontrado',
  mensagem: 'Lead encontrado.',
  telefone: '5511999998888',
  lead: LEAD,
};

/** Horário que o serviço de lembretes devolve: dia 11/11/2026 às 10:00 no horário local (o texto da tela sai igual em qualquer fuso). */
const QUANDO_LEMBRETE = new Date(2026, 10, 11, 10, 0).toISOString();

interface Registro {
  painel: Array<{ canal: string; dados: unknown }>;
  links: string[];
  notasSalvas: Array<{ contato: string; texto: string }>;
  respostasSalvas: Array<{ atalho: string; texto: string }>;
  lembretes: Array<{ conta: string; contato: string; telefone: string | null; opcao: string }>;
}

/** Dependências falsas. Cada teste troca só o que precisa; o restante registra as chamadas em `registro`. */
function montar(
  sobrescrever: Partial<DependenciasAcoesPagina> = {},
  opcoes: { respostas?: RespostaPronta[]; notaAtual?: Nota | null } = {},
) {
  const registro: Registro = {
    painel: [],
    links: [],
    notasSalvas: [],
    respostasSalvas: [],
    lembretes: [],
  };
  const deps: DependenciasAcoesPagina = {
    crm: { leadDaConversa: async () => ENCONTRADO },
    notas: {
      obter: async () => opcoes.notaAtual ?? null,
      salvar: async (_conta, contato, texto) => {
        registro.notasSalvas.push({ contato, texto });
        return null;
      },
    },
    respostas: {
      listar: async () => opcoes.respostas ?? [],
      salvar: async (dados) => {
        registro.respostasSalvas.push({ atalho: dados.atalho, texto: dados.texto });
        return { id: 'resposta-1', atalho: dados.atalho, texto: dados.texto, criadaEm: '', atualizadaEm: '' };
      },
    },
    nomeDaConta: (id) => (id === CONTA ? 'Conta Um' : null),
    contatoAberto: () => 'Maria Souza',
    abrirLink: (url) => {
      registro.links.push(url);
    },
    mostrarNoPainel: (canal, dados) => {
      registro.painel.push({ canal, dados });
    },
    abrirLinhaNaPagina: () => true,
    lembrarDaConversa: async (conta, contato, telefone, opcao) => {
      registro.lembretes.push({ conta, contato, telefone, opcao });
      return { quando: QUANDO_LEMBRETE };
    },
    esperar: async () => {},
    ...sobrescrever,
  };
  return { servico: criarServicoAcoesPagina(deps), registro };
}

function falhou(resultado: ResultadoAcaoDaPagina): { codigo: string; erro: string } {
  assert.equal(resultado.ok, false, 'esperava falha');
  if (resultado.ok) {
    throw new Error('esperava falha');
  }
  return { codigo: resultado.codigo, erro: resultado.erro };
}

function funcionou(resultado: ResultadoAcaoDaPagina): void {
  assert.equal(resultado.ok, true, resultado.ok ? '' : `esperava sucesso, veio ${resultado.codigo}`);
}

/** Executa com o console calado: falhas inesperadas escrevem o tipo do erro no console. */
async function emSilencio<T>(tarefa: () => Promise<T>): Promise<T> {
  const original = console.error;
  console.error = () => {};
  try {
    return await tarefa();
  } finally {
    console.error = original;
  }
}

describe('validação do pedido', () => {
  it('recusa ação que não existe na lista', async () => {
    const { servico } = montar();
    const { codigo } = falhou(await servico.tratar({ acao: 'apagar-conversa' }, CONTA));
    assert.equal(codigo, 'PEDIDO_INVALIDO');
  });

  it('recusa pedido que não é objeto', async () => {
    const { servico } = montar();
    for (const bruto of [null, 'ver-lead', ['ver-lead'], 42, undefined]) {
      assert.equal(falhou(await servico.tratar(bruto, CONTA)).codigo, 'PEDIDO_INVALIDO');
    }
  });

  it('aceita telefone só com dígitos de 8 a 13 e recusa o resto', () => {
    assert.ok(validarPedidoAcaoDaPagina({ acao: 'nota-lead', telefone: '11999998888' }));
    assert.ok(validarPedidoAcaoDaPagina({ acao: 'nota-lead', telefone: '5511999998888' }));
    for (const telefone of ['1234567', '12345678901234', '11 99999-8888', '+5511999998888', 'abc12345678']) {
      assert.equal(validarPedidoAcaoDaPagina({ acao: 'nota-lead', telefone }), null, telefone);
    }
  });

  it('recusa texto acima do limite e aceita o limite exato', () => {
    const limite = 'a'.repeat(LIMITE_TEXTO_PEDIDO);
    assert.ok(validarPedidoAcaoDaPagina({ acao: 'salvar-resposta', texto: limite }));
    assert.equal(validarPedidoAcaoDaPagina({ acao: 'salvar-resposta', texto: `${limite}a` }), null);
  });

  it('recusa contato acima de 200 caracteres e tipo errado em campo de texto', () => {
    assert.equal(validarPedidoAcaoDaPagina({ acao: 'lembrete-retorno', contato: 'x'.repeat(201) }), null);
    assert.equal(validarPedidoAcaoDaPagina({ acao: 'lembrete-retorno', contato: 123 }), null);
  });

  it('ignora campos que não estão no formato, como uma conta extra que o pedido traga', async () => {
    const { servico, registro } = montar();
    const resultado = await servico.tratar({ acao: 'ver-lead', conta: 'conta-de-outro' }, CONTA);
    funcionou(resultado);
    assert.deepEqual(registro.links, [LEAD.url]);
  });

  it('pedido que diz ser de outra conta é recusado e não faz nada', async () => {
    const { servico, registro } = montar();
    const { codigo } = falhou(await servico.tratar({ acao: 'ver-lead', contaId: 'conta-de-outro' }, CONTA));
    assert.equal(codigo, 'CONTA_DIVERGENTE');
    assert.deepEqual(registro.links, []);
    assert.deepEqual(registro.painel, []);
  });

  it('recusa conta ausente ou desconhecida', async () => {
    const { servico } = montar();
    assert.equal(falhou(await servico.tratar({ acao: 'ver-lead' }, null)).codigo, 'CONTA_NAO_ENCONTRADA');
    assert.equal(falhou(await servico.tratar({ acao: 'ver-lead' }, 'conta-inexistente')).codigo, 'CONTA_NAO_ENCONTRADA');
  });
});

describe('ver-lead', () => {
  it('abre o endereço https do lead no navegador', async () => {
    const { servico, registro } = montar();
    funcionou(await servico.tratar({ acao: 'ver-lead' }, CONTA));
    assert.deepEqual(registro.links, ['https://nexus.example.com/leads/lead-7']);
  });

  it('não abre endereço que não é https', async () => {
    const { servico, registro } = montar({
      crm: {
        leadDaConversa: async () => ({ ...ENCONTRADO, lead: { ...LEAD, url: 'http://nexus.example.com/leads/lead-7' } }),
      },
    });
    assert.equal(falhou(await servico.tratar({ acao: 'ver-lead' }, CONTA)).codigo, 'SEM_LINK');
    assert.deepEqual(registro.links, []);
  });

  it('devolve a situação do lead quando não há lead para a conversa', async () => {
    const { servico, registro } = montar({
      crm: {
        leadDaConversa: async () => ({
          situacao: 'nao-encontrado',
          mensagem: 'Nenhum lead encontrado para este contato.',
          telefone: '5511999998888',
          lead: null,
        }),
      },
    });
    const { codigo, erro } = falhou(await servico.tratar({ acao: 'ver-lead' }, CONTA));
    assert.equal(codigo, 'nao-encontrado');
    assert.equal(erro, 'Nenhum lead encontrado para este contato.');
    assert.deepEqual(registro.links, []);
  });
});

describe('mover-lead, etiquetar-lead e nota-lead só pedem ao painel', () => {
  it('mover-lead envia o pedido de mover com a coluna escolhida no menu', async () => {
    const { servico, registro } = montar();
    funcionou(
      await servico.tratar({ acao: 'mover-lead', colunaId: 'col-9', colunaNome: 'Negociação' }, CONTA),
    );
    assert.deepEqual(registro.painel, [
      {
        canal: CANAIS.crm.pedidoDoMenu,
        dados: {
          tipo: 'mover',
          contaId: CONTA,
          leadId: 'lead-7',
          leadNome: 'Maria Souza',
          colunaId: 'col-9',
          colunaNome: 'Negociação',
        },
      },
    ]);
  });

  it('etiquetar-lead e nota-lead não levam coluna mesmo que o pedido traga uma', async () => {
    const { servico, registro } = montar();
    funcionou(await servico.tratar({ acao: 'etiquetar-lead', colunaId: 'col-9', colunaNome: 'Negociação' }, CONTA));
    funcionou(await servico.tratar({ acao: 'nota-lead' }, CONTA));
    assert.deepEqual(
      registro.painel.map((envio) => (envio.dados as { tipo: string; colunaId: string | null }).tipo),
      ['etiqueta', 'nota'],
    );
    assert.equal((registro.painel[0].dados as { colunaId: string | null }).colunaId, null);
  });

  it('não envia pedido ao painel quando não há lead', async () => {
    const { servico, registro } = montar({
      crm: {
        leadDaConversa: async () => ({
          situacao: 'sem-conversa',
          mensagem: 'Abra uma conversa no WhatsApp para buscar o lead.',
          telefone: null,
          lead: null,
        }),
      },
    });
    const { codigo } = falhou(await servico.tratar({ acao: 'nota-lead' }, CONTA));
    assert.equal(codigo, 'sem-conversa');
    assert.deepEqual(registro.painel, []);
  });
});

describe('lembrete-retorno', () => {
  it('pede ao painel o formulário com a conta e o contato do pedido', async () => {
    const { servico, registro } = montar();
    funcionou(await servico.tratar({ acao: 'lembrete-retorno', contato: 'Ana Lima' }, CONTA));
    assert.deepEqual(registro.painel, [
      { canal: CANAIS.lembretes.pedidoMenu, dados: { contaId: CONTA, contato: 'Ana Lima' } },
    ]);
  });

  it('usa o contato da conversa aberta quando o pedido não traz contato', async () => {
    const { servico, registro } = montar();
    funcionou(await servico.tratar({ acao: 'lembrete-retorno' }, CONTA));
    assert.deepEqual(registro.painel[0].dados, { contaId: CONTA, contato: 'Maria Souza' });
  });

  it('recusa quando não há contato nenhum', async () => {
    const { servico, registro } = montar({ contatoAberto: () => null });
    assert.equal(falhou(await servico.tratar({ acao: 'lembrete-retorno' }, CONTA)).codigo, 'SEM_CONTATO');
    assert.deepEqual(registro.painel, []);
  });
});

describe('salvar-resposta', () => {
  it('salva o texto com atalho tirado da primeira linha', async () => {
    const { servico, registro } = montar();
    funcionou(await servico.tratar({ acao: 'salvar-resposta', texto: 'Oi, tudo bem?\nPosso ajudar?' }, CONTA));
    assert.deepEqual(registro.respostasSalvas, [{ atalho: 'Oi, tudo bem?', texto: 'Oi, tudo bem?\nPosso ajudar?' }]);
  });

  it('acrescenta sufixo quando o atalho já existe, sem diferença de acento nem maiúsculas', async () => {
    const existente: RespostaPronta = {
      id: 'r0',
      atalho: 'Preço',
      texto: 'Custa R$ 100',
      criadaEm: '',
      atualizadaEm: '',
    };
    const { servico, registro } = montar({}, { respostas: [existente] });
    funcionou(await servico.tratar({ acao: 'salvar-resposta', texto: 'preco\nDetalhes' }, CONTA));
    assert.equal(registro.respostasSalvas[0].atalho, 'preco (2)');
  });

  it('corta o atalho em 40 caracteres', () => {
    const atalho = escolherAtalho('a'.repeat(80), []);
    assert.equal(Array.from(atalho).length, 40);
  });

  it('recusa quando não há texto', async () => {
    const { servico, registro } = montar();
    assert.equal(falhou(await servico.tratar({ acao: 'salvar-resposta', texto: '   ' }, CONTA)).codigo, 'SEM_TEXTO');
    assert.deepEqual(registro.respostasSalvas, []);
  });
});

describe('nota-trecho', () => {
  it('cria a nota com o trecho quando o contato ainda não tem nota', async () => {
    const { servico, registro } = montar();
    funcionou(await servico.tratar({ acao: 'nota-trecho', texto: 'Quer parcelar em 3x' }, CONTA));
    assert.deepEqual(registro.notasSalvas, [{ contato: 'Maria Souza', texto: 'Quer parcelar em 3x' }]);
  });

  it('acrescenta o trecho depois do texto que a nota já tem', async () => {
    const notaAtual: Nota = { contaId: CONTA, contato: 'Maria Souza', texto: 'Cliente indicada', atualizadaEm: '' };
    const { servico, registro } = montar({}, { notaAtual });
    funcionou(await servico.tratar({ acao: 'nota-trecho', texto: 'Quer parcelar em 3x' }, CONTA));
    assert.deepEqual(registro.notasSalvas, [
      { contato: 'Maria Souza', texto: 'Cliente indicada\n\nQuer parcelar em 3x' },
    ]);
  });

  it('usa o contato do pedido antes do contato da conversa aberta', async () => {
    const { servico, registro } = montar();
    funcionou(await servico.tratar({ acao: 'nota-trecho', contato: 'Ana Lima', texto: 'Trecho' }, CONTA));
    assert.equal(registro.notasSalvas[0].contato, 'Ana Lima');
  });

  it('usa o telefone do contato aberto como chave da nota', async () => {
    const chaves: Array<string | null | undefined> = [];
    const { servico } = montar({
      telefoneDoContato: async () => '11999990000',
      notas: {
        obter: async (_conta, _contato, telefone) => {
          chaves.push(telefone);
          return null;
        },
        salvar: async (_conta, _contato, _texto, telefone) => {
          chaves.push(telefone);
          return null;
        },
      },
    });
    funcionou(await servico.tratar({ acao: 'nota-trecho', texto: 'Trecho' }, CONTA));
    assert.deepEqual(chaves, ['11999990000', '11999990000']);
  });

  it('recusa sem trecho ou sem contato', async () => {
    const { servico, registro } = montar({ contatoAberto: () => null });
    assert.equal(falhou(await servico.tratar({ acao: 'nota-trecho', texto: 'Trecho' }, CONTA)).codigo, 'SEM_CONTATO');
    assert.equal(falhou(await servico.tratar({ acao: 'nota-trecho', contato: 'Ana' }, CONTA)).codigo, 'SEM_TEXTO');
    assert.deepEqual(registro.notasSalvas, []);
  });
});

describe('lembrar desta conversa (1 hora, amanhã às 9h, 3 dias)', () => {
  it('cada opção chega ao serviço com a conta, o contato e a opção certos', async () => {
    const { servico, registro } = montar();
    funcionou(await servico.tratar({ acao: 'lembrar-1h', contato: 'Maria Souza' }, CONTA));
    funcionou(await servico.tratar({ acao: 'lembrar-amanha-9h', contato: 'Maria Souza' }, CONTA));
    funcionou(await servico.tratar({ acao: 'lembrar-3-dias', contato: 'Maria Souza' }, CONTA));
    assert.deepEqual(
      registro.lembretes.map((lembrete) => lembrete.opcao),
      ['1h', 'amanha-9h', '3-dias'],
    );
    assert.ok(registro.lembretes.every((lembrete) => lembrete.conta === CONTA && lembrete.contato === 'Maria Souza'));
  });

  it('a resposta diz o dia e a hora em que o lembrete sai', async () => {
    const { servico } = montar();
    const resultado = await servico.tratar({ acao: 'lembrar-1h', contato: 'Maria Souza' }, CONTA);
    assert.deepEqual(resultado, {
      ok: true,
      acao: 'lembrar-1h',
      mensagem: 'Vou lembrar desta conversa em 11/11/2026 às 10:00.',
    });
  });

  it('sem contato no pedido, usa o contato da conversa aberta', async () => {
    const { servico, registro } = montar({ contatoAberto: () => 'Ana Lima' });
    funcionou(await servico.tratar({ acao: 'lembrar-3-dias' }, CONTA));
    assert.equal(registro.lembretes[0]?.contato, 'Ana Lima');
  });

  it('sem contato e sem conversa aberta, falha com SEM_CONTATO e não grava nada', async () => {
    const { servico, registro } = montar({ contatoAberto: () => null });
    assert.equal(falhou(await servico.tratar({ acao: 'lembrar-1h' }, CONTA)).codigo, 'SEM_CONTATO');
    assert.equal(registro.lembretes.length, 0);
  });

  it('com telefone no pedido, não consulta o telefone da nota', async () => {
    let consultas = 0;
    const { servico, registro } = montar({
      telefoneDoContato: async () => {
        consultas += 1;
        return '11988887777';
      },
    });
    funcionou(await servico.tratar({ acao: 'lembrar-1h', contato: 'Maria Souza', telefone: '5511999998888' }, CONTA));
    assert.equal(consultas, 0);
    assert.equal(registro.lembretes[0]?.telefone, '5511999998888');
  });

  it('sem telefone no pedido, usa o telefone da nota do contato', async () => {
    const { servico, registro } = montar({ telefoneDoContato: async () => '5511988887777' });
    funcionou(await servico.tratar({ acao: 'lembrar-1h', contato: 'Maria Souza' }, CONTA));
    assert.equal(registro.lembretes[0]?.telefone, '5511988887777');
  });

  it('as três ações passam na validação do pedido', () => {
    for (const acao of ['lembrar-1h', 'lembrar-amanha-9h', 'lembrar-3-dias']) {
      assert.notEqual(validarPedidoAcaoDaPagina({ acao }), null, acao);
    }
  });
});

describe('tarefa-crm', () => {
  it('fica indisponível com o motivo de a integração não ter tarefas', async () => {
    const { servico, registro } = montar();
    assert.equal(servico.motivoIndisponivel('tarefa-crm'), MOTIVO_SEM_TAREFAS);
    assert.equal(MOTIVO_SEM_TAREFAS, 'O CRM não tem tarefas por esta integração');
    const { codigo, erro } = falhou(await servico.tratar({ acao: 'tarefa-crm' }, CONTA));
    assert.equal(codigo, 'SEM_TAREFAS');
    assert.equal(erro, 'O CRM não tem tarefas por esta integração');
    assert.deepEqual(registro.painel, []);
  });
});

describe('erros', () => {
  it('erro inesperado não expõe o texto do erro, que pode conter dado de conversa', async () => {
    const { servico } = montar({
      crm: {
        leadDaConversa: async () => {
          throw new Error('Maria Souza 5511999998888 na resposta do CRM');
        },
      },
    });
    const resultado = await emSilencio(() => servico.tratar({ acao: 'ver-lead' }, CONTA));
    const { codigo, erro } = falhou(resultado);
    assert.equal(codigo, 'FALHA_INESPERADA');
    assert.equal(erro.includes('Maria'), false);
    assert.equal(erro.includes('5511999998888'), false);
  });
});

describe('sucesso não repete o conteúdo do pedido', () => {
  it('a mensagem de sucesso não repete o texto que a página enviou', async () => {
    const { servico } = montar();
    const resultado = await servico.tratar({ acao: 'salvar-resposta', texto: 'Segredo do cliente' }, CONTA);
    funcionou(resultado);
    if (resultado.ok) {
      assert.equal(resultado.mensagem.includes('Segredo'), false);
    }
  });
});

describe('conta sem projeto do Nexus', () => {
  const SEM_PROJETO: LeadDaConversa = {
    situacao: 'sem-projeto',
    mensagem: 'Escolha o projeto do CRM desta conta em Configurações > Integrações.',
    telefone: null,
    lead: null,
  };

  it('mover-lead abre a escolha do projeto no painel, com o que repetir, e não pede o menu do lead', async () => {
    const { servico, registro } = montar({ crm: { leadDaConversa: async () => SEM_PROJETO } });
    const { codigo } = falhou(await servico.tratar({ acao: 'mover-lead', colunaId: 'col-9' }, CONTA));
    assert.equal(codigo, 'SEM_PROJETO');
    assert.deepEqual(registro.painel, [
      {
        canal: CANAIS.crm.projetoNecessario,
        dados: {
          contaId: CONTA,
          tipo: 'mover',
          pedido: {
            acao: 'mover-lead',
            contato: null,
            telefone: null,
            texto: null,
            colunaId: 'col-9',
            colunaNome: null,
          },
        },
      },
    ]);
  });

  it('ver-lead abre a escolha do projeto sem repetir nada', async () => {
    const { servico, registro } = montar({ crm: { leadDaConversa: async () => SEM_PROJETO } });
    falhou(await servico.tratar({ acao: 'ver-lead' }, CONTA));
    assert.deepEqual(registro.painel, [
      {
        canal: CANAIS.crm.projetoNecessario,
        dados: {
          contaId: CONTA,
          tipo: null,
          pedido: { acao: 'ver-lead', contato: null, telefone: null, texto: null, colunaId: null, colunaNome: null },
        },
      },
    ]);
    assert.deepEqual(registro.links, []);
  });
});

describe('contato sem lead no Nexus', () => {
  const CONTATO = { nome: 'Maria Souza', telefone: '5511999998888', chave: 'tel:5511999998888' };
  const SEM_LEAD: LeadDaConversa = {
    situacao: 'nao-encontrado',
    mensagem: 'Nenhum lead encontrado para este contato.',
    telefone: '5511999998888',
    lead: null,
    codigo: 'LEAD_NAO_ENCONTRADO',
    contato: CONTATO,
  };

  it('mover-lead abre "criar ou vincular" no painel com o contato e a ação pedida', async () => {
    const { servico, registro } = montar({ crm: { leadDaConversa: async () => SEM_LEAD } });
    const { codigo } = falhou(await servico.tratar({ acao: 'mover-lead' }, CONTA));
    assert.equal(codigo, 'LEAD_NAO_ENCONTRADO');
    assert.deepEqual(registro.painel, [
      { canal: CANAIS.crm.contatoSemLead, dados: { contaId: CONTA, tipo: 'mover', contato: CONTATO } },
    ]);
  });

  it('ver-lead também abre "criar ou vincular", sem repetir ação nenhuma', async () => {
    const { servico, registro } = montar({ crm: { leadDaConversa: async () => SEM_LEAD } });
    falhou(await servico.tratar({ acao: 'ver-lead' }, CONTA));
    assert.deepEqual(registro.painel, [{ canal: CANAIS.crm.contatoSemLead, dados: { contaId: CONTA, tipo: null, contato: CONTATO } }]);
    assert.deepEqual(registro.links, []);
  });
});

describe('conversa em grupo não usa o CRM', () => {
  it('mover-lead numa conversa de grupo recusa com o aviso e não oferece criar lead nem abre nada no painel', async () => {
    const { servico, registro } = montar({
      crm: {
        leadDaConversa: async () => ({
          situacao: 'grupo',
          mensagem: 'Conversa em grupo: o CRM vale só para conversas individuais.',
          telefone: null,
          lead: null,
        }),
      },
    });
    const { codigo, erro } = falhou(await servico.tratar({ acao: 'mover-lead' }, CONTA));
    assert.equal(codigo, 'grupo');
    assert.equal(erro, 'Conversa em grupo: o CRM vale só para conversas individuais.');
    assert.deepEqual(registro.painel, []);
  });
});

describe('repetição depois de escolher o projeto', () => {
  it('mover sem projeto: o pedido inteiro, com a etapa, volta na repetição e o menu sai com a etapa escolhida', async () => {
    let comProjeto = false;
    const semProjeto: LeadDaConversa = {
      situacao: 'sem-projeto',
      mensagem: 'Escolha o projeto do CRM desta conta em Configurações > Integrações.',
      telefone: null,
      lead: null,
    };
    const { servico, registro } = montar({
      crm: { leadDaConversa: async () => (comProjeto ? ENCONTRADO : semProjeto) },
    });
    const recusada = falhou(await servico.tratar({ acao: 'mover-lead', colunaId: 'col-9', colunaNome: 'Negociação' }, CONTA));
    assert.equal(recusada.codigo, 'SEM_PROJETO');
    const enviado = registro.painel.find((item) => item.canal === CANAIS.crm.projetoNecessario)?.dados as { pedido: unknown };
    // O painel salva o projeto e repete a ação com o pedido que recebeu de volta.
    comProjeto = true;
    funcionou(await servico.tratar(enviado.pedido, CONTA));
    const menu = registro.painel.find((item) => item.canal === CANAIS.crm.pedidoDoMenu)?.dados as {
      tipo: string;
      colunaId: string | null;
      colunaNome: string | null;
    };
    assert.equal(menu.tipo, 'mover');
    assert.equal(menu.colunaId, 'col-9');
    assert.equal(menu.colunaNome, 'Negociação');
  });
});

describe('abrir-nota abre a aba Notas no painel e não escreve nada', () => {
  it('manda ao painel o canal de notas com a conta e o contato da conversa aberta', async () => {
    const { servico, registro } = montar();
    funcionou(await servico.tratar({ acao: 'abrir-nota' }, CONTA));
    assert.deepEqual(registro.painel, [
      { canal: CANAIS.notas.abrir, dados: { contaId: CONTA, contato: 'Maria Souza' } },
    ]);
  });

  it('usa o contato que a página enviou quando ele vem no pedido', async () => {
    const { servico, registro } = montar({ contatoAberto: () => 'Outra Pessoa' });
    funcionou(await servico.tratar({ acao: 'abrir-nota', contato: 'Ana Lima' }, CONTA));
    assert.deepEqual(registro.painel[0].dados, { contaId: CONTA, contato: 'Ana Lima' });
  });

  it('sem contato no pedido e sem conversa aberta, recusa com SEM_CONTATO e não abre o painel', async () => {
    const { servico, registro } = montar({ contatoAberto: () => null });
    assert.equal(falhou(await servico.tratar({ acao: 'abrir-nota' }, CONTA)).codigo, 'SEM_CONTATO');
    assert.deepEqual(registro.painel, []);
  });

  it('não grava nota nem resposta pronta, mesmo que o pedido traga texto', async () => {
    const { servico, registro } = montar();
    funcionou(await servico.tratar({ acao: 'abrir-nota', texto: 'Trecho qualquer' }, CONTA));
    assert.deepEqual(registro.notasSalvas, []);
    assert.deepEqual(registro.respostasSalvas, []);
  });
});
