import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ErroApp } from '../../src/core/erros';
import type { ColunaCrm, LeadCrm, ProgressoExtracaoGrupo } from '../../src/core/tipos';
import {
  celulaCsv,
  conteudoCsv,
  criarServicoExtracaoGrupo,
  type DependenciasExtracaoGrupo,
  MENSAGEM_GAVETA_FECHADA,
  MENSAGEM_NAO_E_GRUPO,
  MENSAGEM_SEM_CRM,
  nomeDoArquivoDoGrupo,
  telefoneParaCsv,
} from '../../src/desktop/extrair-grupo-servico';
import { lerRespostaParticipantes, montarScriptParticipantes } from '../../src/whatsapp/extrair-grupo';

// Dados de exemplo: números fictícios (prefixo 5500), nenhum contato real.
const PESSOAS = [
  { nome: 'Pessoa Exemplo A', telefone: '5500900000001' },
  { nome: 'Pessoa Exemplo B', telefone: '' },
  { nome: '', telefone: '5500900000003' },
];

describe('Extrair grupo: CSV', () => {
  it('célula que o Excel leria como fórmula ganha apóstrofo; vírgula e aspas ficam entre aspas', () => {
    assert.equal(celulaCsv('=SOMA(A1)'), "'=SOMA(A1)");
    assert.equal(celulaCsv('+5511'), "'+5511");
    assert.equal(celulaCsv('@nome'), "'@nome");
    assert.equal(celulaCsv('Silva, Ana'), '"Silva, Ana"');
    assert.equal(celulaCsv('Ana "Aninha"'), '"Ana ""Aninha"""');
    assert.equal(celulaCsv('linha1\r\nlinha2'), 'linha1 linha2');
  });

  it('arquivo com BOM, cabeçalho, uma linha por pessoa e fim de linha CRLF', () => {
    const texto = conteudoCsv(PESSOAS, 'Grupo, Exemplo');
    assert.ok(texto.startsWith('\uFEFFnome,telefone,grupo\r\n'));
    assert.ok(texto.includes('Pessoa Exemplo A,55 00 90000-0001,"Grupo, Exemplo"\r\n'), texto);
    assert.ok(texto.endsWith('\r\n'));
    assert.equal(texto.split('\r\n').length, 5);
  });

  it('telefone sai com espaços: o Excel não vira número nem notação científica', () => {
    assert.equal(telefoneParaCsv('5511987654321'), '55 11 98765-4321');
    assert.equal(telefoneParaCsv('551134567890'), '55 11 3456-7890');
    assert.equal(telefoneParaCsv('14155550123'), '1 4155550123');
    assert.equal(telefoneParaCsv(''), '');
  });

  it('nome sugerido sem caracteres que o Windows recusa', () => {
    const nome = nomeDoArquivoDoGrupo('Turma: 2026/11 <VIP>?');
    assert.match(nome, /^leads-.+\.csv$/);
    assert.doesNotMatch(nome, /[<>:"/\\|?*]/);
  });

  it('nome sugerido leva a data: extrair o mesmo grupo em outro dia não sobrescreve o arquivo anterior', () => {
    const quando = new Date(2026, 10, 29, 14, 5);
    assert.equal(nomeDoArquivoDoGrupo('Grupo Exemplo', quando), 'leads-Grupo Exemplo-2026-11-29.csv');
  });
});

describe('Extrair grupo: resposta da página', () => {
  it('formato estranho vira null; motivos conhecidos passam', () => {
    assert.equal(lerRespostaParticipantes(null), null);
    assert.equal(lerRespostaParticipantes({ ok: true, participantes: 'x', fim: true }), null);
    assert.equal(lerRespostaParticipantes({ ok: false, motivo: 'outro' }), null);
    assert.deepEqual(lerRespostaParticipantes({ ok: false, motivo: 'gaveta-fechada' }), { ok: false, motivo: 'gaveta-fechada' });
  });

  it('telefone fora de 8 a 15 dígitos fica vazio; item sem nome e sem telefone sai', () => {
    const lida = lerRespostaParticipantes({
      ok: true,
      fim: false,
      participantes: [
        { nome: ' Ana ', telefone: '+55 (00) 90000-0001' },
        { nome: 'Curto', telefone: '1234' },
        { nome: '', telefone: '' },
        'lixo',
      ],
    });
    assert.deepEqual(lida, {
      ok: true,
      fim: false,
      participantes: [
        { nome: 'Ana', telefone: '5500900000001' },
        { nome: 'Curto', telefone: '' },
      ],
    });
  });

  it('o script só aceita as duas ações fixas', () => {
    assert.ok(montarScriptParticipantes('avancar').endsWith('("avancar")'));
    assert.ok(montarScriptParticipantes('x' as 'topo').endsWith('("topo")'));
  });
});

interface Montagem {
  deps: DependenciasExtracaoGrupo;
  gravados: { caminho: string; conteudo: string }[];
  criados: string[];
  esperas: number[];
  progresso: ProgressoExtracaoGrupo[];
  /** Para cada criação: se o serviço avisou que o telefone já foi conferido no quadro completo. */
  conferidos: boolean[];
}

/**
 * Serviço com página, diálogo de salvar e CRM falsos. `passos` são as respostas da página, uma por passo de leitura
 * (o último se repete). `criarLead` decide o que cada criação faz.
 */
function montar(
  opcoes: {
    grupo?: boolean;
    conversaAberta?: boolean;
    passos?: unknown[];
    caminho?: string | null;
    leadsNoCrm?: string[];
    crm?: boolean;
    criarLead?: (telefone: string, tentativa: number) => void;
    /** O quadro do Kanban recusa a primeira leitura com a pausa do limite do Nexus. */
    quadroPedePausa?: boolean;
    /** O quadro diz que trouxe todos os leads do projeto. */
    quadroCompleto?: boolean;
  } = {},
): Montagem {
  const gravados: Montagem['gravados'] = [];
  const criados: string[] = [];
  const conferidos: boolean[] = [];
  const esperas: number[] = [];
  const progresso: ProgressoExtracaoGrupo[] = [];
  const passos = opcoes.passos ?? [{ ok: true, participantes: PESSOAS, fim: true }];
  let passo = 0;
  let leiturasDoQuadro = 0;
  const tentativas = new Map<string, number>();
  const colunas: ColunaCrm[] = [{ id: 'S1', nome: 'Novo' }];
  const leads: LeadCrm[] = (opcoes.leadsNoCrm ?? []).map((telefone, i) => ({
    id: `L${i}`,
    nome: 'Já existe',
    telefone,
    colunaId: 'S1',
    colunaNome: 'Novo',
    etiquetas: [],
    valor: null,
    atualizadoEm: null,
    url: null,
  }));
  const deps: DependenciasExtracaoGrupo = {
    ponte: {
      pedirTelefone: async () => ({
        telefone: null,
        conversaAberta: opcoes.conversaAberta ?? true,
        contato: 'Grupo Exemplo',
        grupo: opcoes.grupo ?? true,
      }),
    },
    executarNaPagina: async (_conta, script) => {
      if (script.endsWith('("topo")') && passo > 0 && passo >= passos.length) {
        return passos[0];
      }
      const resposta = passos[Math.min(passo, passos.length - 1)];
      passo += 1;
      return resposta;
    },
    escolherArquivo: async () => (opcoes.caminho === undefined ? 'C:\\teste\\leads.csv' : opcoes.caminho),
    gravarArquivo: async (caminho, conteudo) => {
      gravados.push({ caminho, conteudo });
    },
    progresso: (evento) => progresso.push(evento),
    crm:
      opcoes.crm === false
        ? null
        : {
            quadroKanban: async () => {
              if (opcoes.quadroPedePausa === true && leiturasDoQuadro++ === 0) {
                throw new ErroApp('O Nexus pediu uma pausa. Tente de novo em 12 s.', 'LIMITE_NEXUS', { segundos: 12 });
              }
              return { colunas, leads, completo: opcoes.quadroCompleto };
            },
            criarLead: async (_conta, dados, opcoesCriacao) => {
              conferidos.push(opcoesCriacao?.jaConferido === true);
              const tentativa = (tentativas.get(dados.telefone) ?? 0) + 1;
              tentativas.set(dados.telefone, tentativa);
              opcoes.criarLead?.(dados.telefone, tentativa);
              criados.push(dados.telefone);
              return { id: `N${criados.length}` } as never;
            },
          },
    esperar: async (ms) => {
      esperas.push(ms);
    },
  };
  return { deps, gravados, criados, esperas, progresso, conferidos };
}

describe('Extrair grupo: serviço', () => {
  it('situação: sem conversa, conversa que não é grupo e grupo', async () => {
    assert.equal((await criarServicoExtracaoGrupo(montar({ conversaAberta: false }).deps).situacao('c1')).aberta, false);
    const contato = await criarServicoExtracaoGrupo(montar({ grupo: false }).deps).situacao('c1');
    assert.equal(contato.motivo, MENSAGEM_NAO_E_GRUPO);
    const grupo = await criarServicoExtracaoGrupo(montar().deps).situacao('c1');
    assert.deepEqual(grupo, { aberta: true, grupo: true, nomeDoGrupo: 'Grupo Exemplo', motivo: null });
  });

  it('lê em partes, junta sem repetir e grava o CSV no caminho escolhido', async () => {
    const m = montar({
      passos: [
        { ok: true, participantes: [PESSOAS[0], PESSOAS[1]], fim: false },
        { ok: true, participantes: [PESSOAS[1], PESSOAS[2]], fim: true },
      ],
    });
    const resultado = await criarServicoExtracaoGrupo(m.deps).extrair('c1');
    assert.equal(resultado.salvo, true);
    assert.equal(resultado.total, 3);
    assert.equal(resultado.comTelefone, 2);
    assert.equal(resultado.semTelefone, 1);
    assert.equal(m.gravados.length, 1);
    assert.equal(m.gravados[0].caminho, 'C:\\teste\\leads.csv');
    assert.equal(m.gravados[0].conteudo.split('\r\n').filter((linha) => linha !== '').length, 4);
  });

  it('linha carregada aos poucos: mesma pessoa sai uma vez, com nome e telefone', async () => {
    const m = montar({
      passos: [
        {
          ok: true,
          participantes: [
            { nome: 'Bia Exemplo', telefone: '' },
            { nome: '', telefone: '5511900000009' },
          ],
          fim: false,
        },
        {
          ok: true,
          participantes: [
            { nome: 'Bia Exemplo', telefone: '5511900000008' },
            { nome: 'Caio Exemplo', telefone: '5511900000009' },
            { nome: 'Bia Exemplo', telefone: '' },
          ],
          fim: true,
        },
      ],
    });
    const resultado = await criarServicoExtracaoGrupo(m.deps).extrair('c1');
    assert.equal(resultado.total, 2);
    assert.equal(resultado.comTelefone, 2);
    const linhas = m.gravados[0].conteudo.split('\r\n').filter((linha) => linha !== '');
    assert.ok(linhas.some((linha) => linha.startsWith('Bia Exemplo,55 11 90000-0008')));
    assert.ok(linhas.some((linha) => linha.startsWith('Caio Exemplo,55 11 90000-0009')));
  });

  it('cancelar o diálogo de salvar não grava nada', async () => {
    const m = montar({ caminho: null });
    const resultado = await criarServicoExtracaoGrupo(m.deps).extrair('c1');
    assert.equal(resultado.salvo, false);
    assert.equal(resultado.extracaoId, null);
    assert.equal(m.gravados.length, 0);
  });

  it('informações do grupo fechadas: erro com o que fazer', async () => {
    const m = montar({ passos: [{ ok: false, motivo: 'gaveta-fechada' }] });
    await assert.rejects(criarServicoExtracaoGrupo(m.deps).extrair('c1'), (erro: unknown) => erro instanceof ErroApp && erro.message === MENSAGEM_GAVETA_FECHADA);
  });

  it('Kanban: só quem tem telefone e ainda não está no CRM vira lead', async () => {
    const m = montar({ leadsNoCrm: ['+55 00 90000-0001'] });
    const servico = criarServicoExtracaoGrupo(m.deps);
    const extracao = await servico.extrair('c1');
    const resultado = await servico.adicionarAoCrm('c1', extracao.extracaoId ?? '', 'S1');
    assert.deepEqual(resultado, { adicionados: 1, jaExistiam: 1, erros: 0, primeiroErro: null });
    assert.deepEqual(m.criados, ['5500900000003']);
  });

  it('Kanban: com o quadro completo, a criação dispensa a busca de repetido; sem ele, não', async () => {
    const completo = montar({ quadroCompleto: true });
    const s1 = criarServicoExtracaoGrupo(completo.deps);
    await s1.adicionarAoCrm('c1', (await s1.extrair('c1')).extracaoId ?? '', 'S1');
    assert.deepEqual(completo.conferidos, [true, true]);
    const parcial = montar({ quadroCompleto: false });
    const s2 = criarServicoExtracaoGrupo(parcial.deps);
    await s2.adicionarAoCrm('c1', (await s2.extrair('c1')).extracaoId ?? '', 'S1');
    assert.deepEqual(parcial.conferidos, [false, false]);
  });

  it('Kanban sem CRM ligado: aviso claro', async () => {
    const m = montar({ crm: false });
    const servico = criarServicoExtracaoGrupo(m.deps);
    const extracao = await servico.extrair('c1');
    await assert.rejects(servico.adicionarAoCrm('c1', extracao.extracaoId ?? '', 'S1'), (erro: unknown) => erro instanceof ErroApp && erro.message === MENSAGEM_SEM_CRM);
  });

  it('Kanban: pausa pedida pelo limite do Nexus espera e tenta o mesmo lead de novo, sem contar como erro', async () => {
    const m = montar({
      criarLead: (telefone, tentativa) => {
        if (telefone === '5500900000003' && tentativa === 1) {
          throw new ErroApp('O Nexus pediu uma pausa. Tente de novo em 20 s.', 'LIMITE_NEXUS', { segundos: 20 });
        }
      },
    });
    const servico = criarServicoExtracaoGrupo(m.deps);
    const extracao = await servico.extrair('c1');
    const resultado = await servico.adicionarAoCrm('c1', extracao.extracaoId ?? '', 'S1');
    assert.deepEqual(resultado, { adicionados: 2, jaExistiam: 0, erros: 0, primeiroErro: null });
    assert.deepEqual(m.esperas, [20_000]);
    assert.ok(m.progresso.some((evento) => evento.etapa === 'kanban' && evento.esperaSegundos === 20));
  });

  it('Kanban: pausa na leitura do quadro espera e segue', async () => {
    const m = montar({ quadroPedePausa: true });
    const servico = criarServicoExtracaoGrupo(m.deps);
    const extracao = await servico.extrair('c1');
    const resultado = await servico.adicionarAoCrm('c1', extracao.extracaoId ?? '', 'S1');
    assert.equal(resultado.adicionados, 2);
    assert.deepEqual(m.esperas, [12_000]);
  });

  it('Kanban: pausa que se repete demais vira erro daquele lead e o resto segue', async () => {
    const m = montar({
      criarLead: (telefone) => {
        if (telefone === '5500900000001') {
          throw new ErroApp('O Nexus pediu uma pausa. Tente de novo em 5 s.', 'LIMITE_NEXUS', { segundos: 5 });
        }
      },
    });
    const servico = criarServicoExtracaoGrupo(m.deps);
    const extracao = await servico.extrair('c1');
    const resultado = await servico.adicionarAoCrm('c1', extracao.extracaoId ?? '', 'S1');
    assert.equal(resultado.adicionados, 1);
    assert.equal(resultado.erros, 1);
    assert.ok(m.esperas.length >= 1 && m.esperas.length <= 3, `esperas: ${m.esperas.length}`);
  });
});
