import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { ErroApp } from '../../src/core/erros';
import type { AdaptadorIntegracao } from '../../src/core/integracoes';
import { NOMES_INTEGRACAO } from '../../src/core/integracoes';
import type { IdIntegracao } from '../../src/core/tipos';
import type { ServicoCrm } from '../../src/desktop/crm-servico';
import {
  criarServicoIntegracoes,
  linkExemploGoogleAgenda,
  lerEstadoGuardado,
  montarListagem,
  type RespostaConfiguracao,
  type ServicoIntegracoes
} from '../../src/desktop/integracoes-servico';

type Teste = { ok: boolean; mensagem: string };
type Adaptadores = Record<'crm', FalsoAdaptador>;

interface OpcoesFalso {
  configurado?: boolean | Error;
  /** Um Error faz o teste lançar, como um adaptador com defeito. */
  teste?: Teste | Error;
}

interface FalsoAdaptador extends AdaptadorIntegracao {
  chamadas: string[];
}

/** Adaptador de mentira: a configuração e o resultado do teste são definidos pelo próprio teste. */
function falso(opcoes: OpcoesFalso = {}): FalsoAdaptador {
  let configuradoAgora: boolean | Error = opcoes.configurado ?? true;
  const teste: Teste | Error = opcoes.teste ?? { ok: true, mensagem: 'Teste simulado ok.' };
  const chamadas: string[] = [];
  return {
    chamadas,
    async configurado() {
      if (configuradoAgora instanceof Error) {
        throw configuradoAgora;
      }
      return configuradoAgora;
    },
    async testar() {
      chamadas.push('testar');
      if (teste instanceof Error) {
        throw teste;
      }
      return teste;
    },
    async desconectar() {
      chamadas.push('desconectar');
      configuradoAgora = false;
    }
  };
}

/** CRM de mentira: anota o que recebeu e devolve só os nomes dos campos, como o serviço de verdade. */
function falsoCrm(): { recebidos: Record<string, string>[]; servico: ServicoCrm } {
  const recebidos: Record<string, string>[] = [];
  const servico = {
    async aplicarDeteccao(valores: Record<string, string>) {
      recebidos.push(valores);
      return Object.keys(valores);
    }
  };
  return { recebidos, servico: servico as unknown as ServicoCrm };
}

const pastas: string[] = [];

async function criarPasta(): Promise<string> {
  const pasta = await mkdtemp(join(tmpdir(), 'arthena-integracoes-'));
  pastas.push(pasta);
  return pasta;
}

after(async () => {
  await Promise.all(pastas.map((pasta) => rm(pasta, { recursive: true, force: true })));
});

interface Ambiente {
  dados: string;
  servico: ServicoIntegracoes;
  adaptadores: Adaptadores;
  crm: ReturnType<typeof falsoCrm>;
}

/** Monta o serviço com adaptadores falsos. Sem pasta de usuário, usa uma pasta vazia (nunca a pessoal). */
async function criarAmbiente(sobrescritos: Partial<Adaptadores> = {}, pastaUsuario?: string): Promise<Ambiente> {
  const raiz = await criarPasta();
  const dados = join(raiz, 'dados');
  const adaptadores: Adaptadores = {
    crm: falso({ configurado: true, teste: { ok: false, mensagem: 'O servidor do CRM não respondeu.' } }),
    ...sobrescritos
  };
  const crm = falsoCrm();
  const servico = criarServicoIntegracoes({
    caminhos: { usuario: raiz, dados, audios: join(raiz, 'audios') },
    adaptadores,
    crm: crm.servico,
    pastaUsuario: pastaUsuario ?? (await criarPasta())
  });
  return { dados, servico, adaptadores, crm };
}

async function lerArquivoEstado(dados: string): Promise<Record<string, Record<string, unknown>>> {
  return JSON.parse(await readFile(join(dados, 'integracoes', 'estado.json'), 'utf8'));
}

function porId(lista: { id: IdIntegracao }[]) {
  return new Map(lista.map((estado) => [estado.id, estado] as const));
}

describe('listar', () => {
  it('mostra os dois cards na ordem da tela, cada um com o status certo', async () => {
    const amb = await criarAmbiente();
    await amb.servico.testar('crm');
    await amb.servico.ativar('google-agenda', true);

    const lista = await amb.servico.listar();
    assert.deepEqual(
      lista.map((estado) => estado.id),
      ['crm', 'google-agenda']
    );
    for (const estado of lista) {
      assert.equal(estado.nome, NOMES_INTEGRACAO[estado.id]);
    }

    const cards = porId(lista);
    assert.equal(cards.get('crm')?.status, 'erro');
    assert.equal(cards.get('crm')?.detalhe, 'O servidor do CRM não respondeu.');
    assert.equal(typeof cards.get('crm')?.testadaEm, 'string');
    assert.equal(cards.get('google-agenda')?.status, 'conectado');
    assert.equal(cards.get('google-agenda')?.detalhe, 'Conexão testada.');
  });

  it('uma configuração que lança erro vira card com erro, sem derrubar a lista', async () => {
    const amb = await criarAmbiente({
      crm: falso({ configurado: new ErroApp('Não consegui ler o CRM salvo.') })
    });
    const lista = await amb.servico.listar();
    assert.equal(lista.length, 2);
    const crm = porId(lista).get('crm');
    assert.equal(crm?.status, 'erro');
    assert.equal(crm?.detalhe, 'Não consegui ler o CRM salvo.');
    assert.equal(porId(lista).get('google-agenda')?.detalhe, 'Não configurado.');
  });

  it('estado guardado com formato estranho é ignorado e não derruba a tela', async () => {
    const amb = await criarAmbiente();
    await mkdir(join(amb.dados, 'integracoes'), { recursive: true });
    await writeFile(
      join(amb.dados, 'integracoes', 'estado.json'),
      JSON.stringify({ crm: { ultimoTeste: { ok: 'sim' } }, 'google-agenda': { ativo: 'nao' } })
    );
    const cards = porId(await amb.servico.listar());
    assert.equal(cards.get('crm')?.detalhe, 'Falta testar a conexão.');
    assert.equal(cards.get('google-agenda')?.detalhe, 'Não configurado.');
  });
});

describe('testar', () => {
  it('grava o último teste em estado.json, sem segredo, e devolve o estado atualizado', async () => {
    const amb = await criarAmbiente();
    const resultado = await amb.servico.testar('crm');

    assert.equal(resultado.ok, false);
    assert.equal(resultado.mensagem, 'O servidor do CRM não respondeu.');
    assert.equal(resultado.estado.id, 'crm');
    assert.equal(resultado.estado.status, 'erro');

    const arquivo = await lerArquivoEstado(amb.dados);
    const ultimo = arquivo.crm.ultimoTeste as { ok: boolean; mensagem: string; em: string };
    assert.equal(ultimo.ok, false);
    assert.equal(ultimo.mensagem, 'O servidor do CRM não respondeu.');
    assert.equal(new Date(ultimo.em).toISOString(), ultimo.em);
    assert.equal(resultado.estado.testadaEm, ultimo.em);
    assert.deepEqual(Object.keys(arquivo.crm).sort(), ['ultimoTeste']);
  });

  it('um adaptador que lança erro vira resultado com ok false, sem exceção', async () => {
    const amb = await criarAmbiente({ crm: falso({ teste: new ErroApp('Falha simulada no teste.') }) });
    const resultado = await amb.servico.testar('crm');
    assert.equal(resultado.ok, false);
    assert.equal(resultado.mensagem, 'Falha simulada no teste.');
    assert.equal(resultado.estado.status, 'erro');
  });

  it('Google Agenda desligado: o teste falha e não faz nada', async () => {
    const amb = await criarAmbiente();
    const resultado = await amb.servico.testar('google-agenda');
    assert.equal(resultado.ok, false);
    assert.equal(resultado.mensagem, 'Ative o Google Agenda antes de testar.');
    assert.equal(resultado.estado.status, 'nao-configurado');
  });

  it('Google Agenda ligado: o teste fica ok com um link de exemplo, sem rede', async () => {
    const amb = await criarAmbiente();
    await amb.servico.ativar('google-agenda', true);
    const resultado = await amb.servico.testar('google-agenda');
    assert.equal(resultado.ok, true);
    assert.ok(resultado.mensagem.includes(linkExemploGoogleAgenda()));
    assert.equal(resultado.estado.status, 'conectado');
  });
});

describe('desconectar', () => {
  it('chama o adaptador, apaga o último teste e devolve a lista', async () => {
    const amb = await criarAmbiente();
    await amb.servico.testar('crm');
    const lista = await amb.servico.desconectar('crm');

    assert.deepEqual(amb.adaptadores.crm.chamadas, ['testar', 'desconectar']);
    const crm = porId(lista).get('crm');
    assert.equal(crm?.status, 'nao-configurado');
    assert.equal(crm?.testadaEm, null);
    const arquivo = await lerArquivoEstado(amb.dados);
    assert.equal(arquivo.crm.ultimoTeste, null);
  });

  it('Google Agenda: fica desligado e sem último teste', async () => {
    const amb = await criarAmbiente();
    await amb.servico.ativar('google-agenda', true);
    await amb.servico.testar('google-agenda');
    const lista = await amb.servico.desconectar('google-agenda');

    const ga = porId(lista).get('google-agenda');
    assert.equal(ga?.status, 'nao-configurado');
    assert.equal(ga?.detalhe, 'Não configurado.');
    assert.equal(ga?.testadaEm, null);
    const arquivo = await lerArquivoEstado(amb.dados);
    assert.equal(arquivo['google-agenda'].ativo, false);
  });
});

describe('ativar', () => {
  it('liga e desliga o Google Agenda e devolve a lista atualizada', async () => {
    const amb = await criarAmbiente();
    const ligado = await amb.servico.ativar('google-agenda', true);
    assert.equal(porId(ligado).get('google-agenda')?.detalhe, 'Conexão testada.');
    const desligado = await amb.servico.ativar('google-agenda', false);
    assert.equal(porId(desligado).get('google-agenda')?.detalhe, 'Não configurado.');
  });

  it('mudar o flag apaga o último teste antigo', async () => {
    const amb = await criarAmbiente();
    await amb.servico.ativar('google-agenda', true);
    await amb.servico.testar('google-agenda');
    await amb.servico.ativar('google-agenda', false);
    assert.equal((await lerArquivoEstado(amb.dados))['google-agenda'].ultimoTeste, null);
    const religado = await amb.servico.ativar('google-agenda', true);
    assert.equal(porId(religado).get('google-agenda')?.detalhe, 'Conexão testada.');
  });
});

describe('detectar', () => {
  it('CRM: lê o .claude.json de teste, entrega os valores ao CRM e devolve só os nomes', async () => {
    const pastaUsuario = await criarPasta();
    await writeFile(
      join(pastaUsuario, '.claude.json'),
      JSON.stringify({
        projects: {
          'E:/Claude': {
            mcpServers: {
              'nexus-metrics': {
                type: 'http',
                url: 'https://exemplo.invalid/api/mcp',
                headers: { Authorization: 'Bearer teste-token' }
              }
            }
          }
        }
      })
    );
    const amb = await criarAmbiente({}, pastaUsuario);
    const resultado = await amb.servico.detectar('crm');

    assert.deepEqual(amb.crm.recebidos, [{ urlMcp: 'https://exemplo.invalid/api/mcp', bearer: 'teste-token' }]);
    assert.equal(resultado.encontrado, true);
    assert.deepEqual(resultado.preenchidos.sort(), ['bearer', 'urlMcp']);
    assert.deepEqual(Object.keys(resultado).sort(), ['encontrado', 'mensagem', 'preenchidos']);
    const texto = JSON.stringify(resultado);
    assert.equal(texto.includes('teste-token'), false);
    assert.equal(texto.includes('exemplo.invalid'), false);
  });

  it('sem arquivo: não encontrado e o CRM não é chamado', async () => {
    const amb = await criarAmbiente();
    const resultado = await amb.servico.detectar('crm');
    assert.equal(resultado.encontrado, false);
    assert.match(resultado.mensagem, /Não encontrei/);
    assert.deepEqual(resultado.preenchidos, []);
    assert.equal(amb.crm.recebidos.length, 0);
  });

  it('quando preenche campos, o último teste do card deixa de valer', async () => {
    const pastaUsuario = await criarPasta();
    await writeFile(
      join(pastaUsuario, '.claude.json'),
      JSON.stringify({
        projects: { 'E:/Claude': { mcpServers: { 'nexus-metrics': { headers: { Authorization: 'Bearer teste-token' } } } } }
      })
    );
    const amb = await criarAmbiente({}, pastaUsuario);
    await amb.servico.testar('crm');
    const antes = porId(await amb.servico.listar()).get('crm');
    assert.equal(antes?.status, 'erro');

    await amb.servico.detectar('crm');
    const depois = porId(await amb.servico.listar()).get('crm');
    assert.equal(depois?.detalhe, 'Falta testar a conexão.');
  });
});

describe('funções puras', () => {
  it('montarListagem monta os cards só com os dados recebidos', () => {
    const respostas: Record<IdIntegracao, RespostaConfiguracao> = {
      crm: { configurado: true },
      'google-agenda': { erro: 'Falhou.' }
    };
    const cards = porId(
      montarListagem({ crm: { ultimoTeste: { ok: true, mensagem: 'ok', em: '2026-10-13T10:00:00.000Z' } } }, respostas)
    );
    assert.equal(cards.get('crm')?.status, 'conectado');
    assert.equal(cards.get('crm')?.testadaEm, '2026-10-13T10:00:00.000Z');
    assert.equal(cards.get('google-agenda')?.status, 'erro');
    assert.equal(cards.get('google-agenda')?.detalhe, 'Falhou.');

    const semTeste = porId(montarListagem({}, { crm: { configurado: true }, 'google-agenda': { configurado: true } }));
    assert.equal(semTeste.get('crm')?.detalhe, 'Falta testar a conexão.');
  });

  it('lerEstadoGuardado descarta o que não tem formato e ids desconhecidos', () => {
    assert.deepEqual(lerEstadoGuardado('lixo'), {});
    const lido = lerEstadoGuardado({
      crm: { ultimoTeste: { ok: 'sim' } },
      'google-agenda': { ultimoTeste: { ok: false, mensagem: 'x', em: '2026-10-13T10:00:00.000Z' }, ativo: true },
      'id-desconhecido': { ultimoTeste: null }
    });
    assert.equal(lido.crm?.ultimoTeste, null);
    assert.equal(lido['google-agenda']?.ultimoTeste?.ok, false);
    assert.equal(lido['google-agenda']?.ativo, true);
    assert.equal('id-desconhecido' in lido, false);
  });

  it('linkExemploGoogleAgenda monta o endereço sem rede', () => {
    assert.equal(linkExemploGoogleAgenda(), 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=Teste+do+Arthena+Hub');
  });
});
