import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { ErroApp } from '../../src/core/erros';
import {
  CAMINHOS_API,
  type ClienteApi,
  criarRitmoDaConta,
  erroDaResposta,
  type RespostaApi,
  rotuloDaChamada,
  trechoDoLimite
} from '../../src/insta/nucleo/api-instagram';
import {
  type EstadoDaEspera,
  erroDeEspera,
  esperaAtiva,
  mensagemDeEspera,
  minutosEscalonados,
  registrarEspera
} from '../../src/insta/nucleo/espera-instagram';
import {
  ESPERA_RODADA_MAX_MS,
  ESPERA_RODADA_MIN_MS,
  esperaDaRodada,
  lerRodadaDaPagina,
  trechoDoAviso
} from '../../src/insta/nucleo/seguidores';
import { criarServicoSeguidores, type DepsSeguidores } from '../../src/insta/nucleo/seguidores-servico';
import { criarServicoBaixar } from '../../src/insta/nucleo/baixar-servico';
import { classificarAvisoDoDialogo } from '../../src/insta/pagina/leitura-seguidores';
import { criarEsperaInstagram, type EsperaInstagram } from '../../src/insta/principal/espera-instagram';
import type { CaminhosInsta } from '../../src/insta/principal/caminhos';

const CONTA = 'c0123456789ab';
const MINUTO = 60_000;
const RESPOSTA_OK: RespostaApi = { status: 200, json: { items: [] } };
/** Conta sem id do Instagram (sem cookie): a espera cai no id local. */
const SEM_ID = async (): Promise<null> => null;

/** Relógio falso: a pausa do ritmo só avança o relógio, sem esperar de verdade. */
function relogioFalso(inicio: number) {
  const relogio = { agora: inicio };
  return {
    relogio,
    agora: () => relogio.agora,
    esperar: async (ms: number) => {
      relogio.agora += ms;
    },
    sortear: () => 0.5
  };
}

describe('pedido real de espera do Instagram (API)', () => {
  it('429 real chega ao aoPedirEspera com o trecho HTTP 429', async () => {
    const r = relogioFalso(1_000_000);
    const pedidos: string[] = [];
    const base: ClienteApi = { obter: async () => ({ status: 429, json: null }) };
    const ritmo = criarRitmoDaConta(base, {
      agora: r.agora,
      esperar: r.esperar,
      sortear: r.sortear,
      esperaAte: async () => null,
      aoPedirEspera: async (trecho) => {
        pedidos.push(trecho);
      }
    });
    const resposta = await ritmo.obter('/api/v1/x/');
    assert.equal(resposta.status, 429);
    assert.deepEqual(pedidos, ['HTTP 429']);
  });

  it('"wait a few minutes" no corpo de uma resposta 400 também é pedido real de espera', async () => {
    const r = relogioFalso(1_000_000);
    const pedidos: string[] = [];
    const base: ClienteApi = {
      obter: async () => ({ status: 400, json: { message: 'Please wait a few minutes before you try again.' } })
    };
    const ritmo = criarRitmoDaConta(base, {
      agora: r.agora,
      esperar: r.esperar,
      sortear: r.sortear,
      esperaAte: async () => null,
      aoPedirEspera: async (trecho) => {
        pedidos.push(trecho);
      }
    });
    await ritmo.obter('/api/v1/x/');
    assert.deepEqual(pedidos, ['wait a few minutes']);
  });

  it('erro comum (404) não é pedido de espera', async () => {
    const r = relogioFalso(1_000_000);
    const pedidos: string[] = [];
    const base: ClienteApi = { obter: async () => ({ status: 404, json: null }) };
    const ritmo = criarRitmoDaConta(base, {
      agora: r.agora,
      esperar: r.esperar,
      sortear: r.sortear,
      esperaAte: async () => null,
      aoPedirEspera: async (trecho) => {
        pedidos.push(trecho);
      }
    });
    await ritmo.obter('/api/v1/x/');
    assert.deepEqual(pedidos, []);
  });

  it('espera ativa bloqueia: nada sai, e a falha é IG_ESPERA com a hora', async () => {
    const r = relogioFalso(1_000_000);
    const ate = new Date(r.agora() + 30 * MINUTO);
    let chamadas = 0;
    const base: ClienteApi = {
      obter: async () => {
        chamadas += 1;
        return RESPOSTA_OK;
      }
    };
    const ritmo = criarRitmoDaConta(base, {
      agora: r.agora,
      esperar: r.esperar,
      sortear: r.sortear,
      esperaAte: async () => ate,
      aoPedirEspera: async () => undefined
    });
    await assert.rejects(ritmo.obter('/api/v1/x/'), (erro: unknown) => {
      assert.ok(erro instanceof ErroApp);
      assert.equal(erro.codigo, 'IG_ESPERA');
      assert.equal(erro.message, mensagemDeEspera(ate, new Date(r.agora())));
      return true;
    });
    assert.equal(chamadas, 0, 'com espera ativa, a conta não é chamada');
  });

  it('espera registrada por uma chamada da fila vale para a chamada seguinte', async () => {
    const r = relogioFalso(1_000_000);
    let ate: Date | null = null;
    let chamadas = 0;
    const base: ClienteApi = {
      obter: async () => {
        chamadas += 1;
        return { status: 429, json: null };
      }
    };
    const ritmo = criarRitmoDaConta(base, {
      agora: r.agora,
      esperar: r.esperar,
      sortear: r.sortear,
      esperaAte: async () => ate,
      aoPedirEspera: async () => {
        ate = new Date(r.agora() + 60 * MINUTO);
      }
    });
    await ritmo.obter('/api/v1/a/');
    await assert.rejects(ritmo.obter('/api/v1/b/'), (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'IG_ESPERA');
    assert.equal(chamadas, 1, 'a segunda chamada não sai');
  });
});

describe('classificação dos avisos da página', () => {
  it('aviso genérico dentro do diálogo ("não foi possível", "tente novamente", "esperar") não é espera', () => {
    for (const texto of ['Não foi possível carregar a lista', 'Tente novamente mais tarde', 'Por favor, ESPERAR um pouco']) {
      assert.deepEqual(classificarAvisoDoDialogo(texto), { tipo: 'carregamento' }, texto);
    }
  });

  it('aviso de limite do próprio Instagram é espera, com o trecho que bateu', () => {
    assert.deepEqual(classificarAvisoDoDialogo('Please wait a few minutes before you try again.'), {
      tipo: 'espera',
      trecho: 'wait a few minutes'
    });
    assert.deepEqual(classificarAvisoDoDialogo('Ação bloqueada. Restringimos certas atividades.'), {
      tipo: 'espera',
      trecho: 'acao bloqueada'
    });
    assert.deepEqual(classificarAvisoDoDialogo('Aguarde alguns minutos e tente de novo'), {
      tipo: 'espera',
      trecho: 'aguarde alguns minutos'
    });
  });

  it('texto sem aviso não classifica nada', () => {
    assert.equal(classificarAvisoDoDialogo('Seguidores'), null);
  });

  it('aviso genérico chega como carregamento na rodada, sem trecho de espera', () => {
    const rodada = lerRodadaDaPagina({ pessoas: [], fim: false, aviso: 'carregamento' });
    assert.equal(rodada.aviso, 'carregamento');
    assert.equal(trechoDoAviso({ aviso: 'carregamento' }), null);
    assert.equal(trechoDoAviso({ aviso: 'espera', trecho: 'wait a few minutes' }), 'wait a few minutes');
  });
});

describe('espera pura: ativa, expira, não encurta e mensagem', () => {
  const agora = new Date('2026-10-28T17:00:00Z');

  it('a espera vale por 60 minutos e depois expira', () => {
    const estado = registrarEspera({ ate: null }, agora);
    assert.equal(esperaAtiva(estado, new Date(agora.getTime() + 59 * MINUTO)), true);
    assert.equal(esperaAtiva(estado, new Date(agora.getTime() + 60 * MINUTO)), false, 'no instante marcado já passou');
  });

  it('sem espera guardada, nada bloqueia', () => {
    assert.equal(esperaAtiva({ ate: null }, agora), false);
  });

  it('um novo sinal não encurta uma espera que já vai mais longe', () => {
    const maisLonga: EstadoDaEspera = { ate: new Date(agora.getTime() + 90 * MINUTO).toISOString() };
    const depois = registrarEspera(maisLonga, agora, 60);
    assert.equal(Date.parse(depois.ate ?? ''), agora.getTime() + 90 * MINUTO);
  });

  it('a mensagem traz a hora em Brasília (UTC-3): 18:40 UTC vira 15:40', () => {
    const ate = new Date('2026-10-28T18:40:00Z');
    assert.equal(
      mensagemDeEspera(ate, agora),
      'Esta conta está limitada pelo Instagram. O app só volta a tentar depois das 15:40.'
    );
  });

  it('espera que passa da meia-noite em Brasília mostra o dia', () => {
    const ate = new Date('2026-10-29T03:40:00Z');
    const noite = new Date('2026-10-28T23:50:00Z');
    assert.equal(
      mensagemDeEspera(ate, noite),
      'Esta conta está limitada pelo Instagram. O app só volta a tentar depois das 00:40 do dia 29/10.'
    );
  });

  it('o erro de espera leva o código IG_ESPERA e a mesma mensagem', () => {
    const ate = new Date('2026-10-28T18:40:00Z');
    const erro = erroDeEspera(ate, agora);
    assert.equal(erro.codigo, 'IG_ESPERA');
    assert.equal(erro.message, mensagemDeEspera(ate, agora));
  });

  it('trecho do limite na API: 429 vira "HTTP 429", sem corpo de resposta', () => {
    assert.equal(trechoDoLimite({ status: 429, json: { message: 'qualquer coisa' } }), 'HTTP 429');
    assert.equal(trechoDoLimite({ status: 400, json: { message: 'rate limit' } }), 'rate limit');
  });
});

describe('espera que cresce e verificação da conta', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'arthena-espera-esc-'));
  after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminhos = { usuario: pasta, dados: join(pasta, 'dados'), downloads: pasta, exportacoes: pasta } as CaminhosInsta;

  it('minutosEscalonados: 60 min, 2 h, 6 h e 24 h', () => {
    assert.deepEqual([1, 2, 3, 4, 9].map(minutosEscalonados), [60, 120, 360, 1440, 1440]);
  });

  it('sinais repetidos em 24 h deixam a espera maior; depois de 24 h volta a 60 min', async () => {
    const relogio = { agora: new Date('2026-10-28T17:00:00Z') };
    const espera = criarEsperaInstagram(caminhos, () => relogio.agora, SEM_ID);
    const conta = 'c00000000esc1';
    const primeira = await espera.registrarSinal(conta, { origem: 'API', trecho: 'HTTP 429' });
    assert.equal((primeira.getTime() - relogio.agora.getTime()) / MINUTO, 60);
    relogio.agora = new Date(primeira.getTime() + MINUTO);
    const segunda = await espera.registrarSinal(conta, { origem: 'API', trecho: 'HTTP 429' });
    assert.equal((segunda.getTime() - relogio.agora.getTime()) / MINUTO, 120);
    relogio.agora = new Date(segunda.getTime() + 25 * 60 * MINUTO);
    const depois = await espera.registrarSinal(conta, { origem: 'API', trecho: 'HTTP 429' });
    assert.equal((depois.getTime() - relogio.agora.getTime()) / MINUTO, 60);
  });

  it('pedido de verificação da conta para tudo por pelo menos 6 horas', async () => {
    const relogio = { agora: new Date('2026-10-28T17:00:00Z') };
    const espera = criarEsperaInstagram(caminhos, () => relogio.agora, SEM_ID);
    const ate = await espera.registrarSinal('c00000000esc2', { origem: 'API', trecho: 'verificacao', tipo: 'verificacao' });
    assert.equal((ate.getTime() - relogio.agora.getTime()) / MINUTO, 360);
  });

  it('resposta de checkpoint vira IG_VERIFICACAO e vai para a espera como verificação', async () => {
    const corpos = [
      { message: 'checkpoint_required', checkpoint_url: 'https://www.instagram.com/challenge/' },
      { message: 'feedback_required', spam: true },
      { message: 'challenge_required' }
    ];
    for (const json of corpos) {
      const erro = erroDaResposta({ status: 400, json });
      assert.equal(erro?.codigo, 'IG_VERIFICACAO', JSON.stringify(json));
      assert.equal(trechoDoLimite({ status: 400, json }), 'verificacao');
    }
    assert.equal(erroDaResposta({ status: 400, json: { message: 'outra coisa' } })?.codigo, 'IG_FALHA');
  });
});

describe('espera guardada em disco', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'arthena-espera-'));
  after(() => rmSync(pasta, { recursive: true, force: true }));
  const caminhos = { usuario: pasta, dados: join(pasta, 'dados'), downloads: pasta, exportacoes: pasta } as CaminhosInsta;

  it('espera sobrevive a recarregar do disco (outra instância lê o mesmo arquivo)', async () => {
    const relogio = { agora: new Date('2026-10-28T17:00:00Z') };
    const antes = criarEsperaInstagram(caminhos, () => relogio.agora, SEM_ID);
    const ate = await antes.registrarSinal(CONTA, { origem: 'API', trecho: 'HTTP 429' });
    const depois = criarEsperaInstagram(caminhos, () => relogio.agora, SEM_ID);
    const lido = await depois.ateQuando(CONTA);
    assert.equal(lido?.getTime(), ate.getTime());
  });

  it('a espera gravada expira no disco depois do tempo', async () => {
    const relogio = { agora: new Date('2026-10-28T17:00:00Z') };
    const espera = criarEsperaInstagram(caminhos, () => relogio.agora, SEM_ID);
    // Conta própria do teste: os sinais de outros testes na mesma pasta aumentariam a espera (ver minutosEscalonados).
    const conta = 'c0000000000e1';
    await espera.registrarSinal(conta, { origem: 'pagina', trecho: 'aguarde alguns minutos' });
    relogio.agora = new Date(relogio.agora.getTime() + 61 * MINUTO);
    assert.equal(await espera.ateQuando(conta), null);
  });

  it('o sinal vai ao diagnóstico com data e hora de Brasília, sem nome de pessoa', async () => {
    const relogio = { agora: new Date('2026-10-28T17:00:00Z') };
    const espera = criarEsperaInstagram(caminhos, () => relogio.agora, SEM_ID);
    await espera.registrarSinal('c0000000000e2', { origem: 'arquivo', trecho: 'HTTP 429' });
    const texto = readFileSync(join(pasta, 'dados', 'diagnostico', 'avisos-instagram.txt'), 'utf8');
    assert.match(texto, /28\/10\/2026 14:00 \(horário de Brasília\) \| origem: arquivo \| aviso: HTTP 429 \| espera até 15:00/);
  });
});

describe('espera vale para a conta do Instagram, não para o id local', () => {
  const agora = new Date('2026-10-28T17:00:00Z');
  const CONTA_A = 'caaaaaaaaaaaa';
  const CONTA_B = 'cbbbbbbbbbbbb';
  const CONTA_A_READICIONADA = 'cdddddddddddd';
  const pastas: string[] = [];
  after(() => {
    for (const pasta of pastas) rmSync(pasta, { recursive: true, force: true });
  });

  /** Pasta de dados limpa, só deste teste. */
  function caminhosNovos(): CaminhosInsta {
    const pasta = mkdtempSync(join(tmpdir(), 'arthena-espera-conta-'));
    pastas.push(pasta);
    return { usuario: pasta, dados: join(pasta, 'dados'), downloads: pasta, exportacoes: pasta } as CaminhosInsta;
  }

  /** Id do Instagram (cookie ds_user_id) por conta local. Conta fora do mapa não tem cookie. */
  const idsDoInstagram = (mapa: Record<string, string>) => async (contaId: string) => mapa[contaId] ?? null;

  it('a conta B, com o mesmo ds_user_id da conta A, vê a espera que a A registrou', async () => {
    const ids = idsDoInstagram({ [CONTA_A]: '1234567', [CONTA_B]: '1234567' });
    const espera = criarEsperaInstagram(caminhosNovos(), () => agora, ids);
    const ate = await espera.registrarSinal(CONTA_A, { origem: 'API', trecho: 'HTTP 429' });
    assert.equal((await espera.ateQuando(CONTA_B))?.getTime(), ate.getTime());
  });

  it('remover a conta apaga a pasta dela, mas a espera fica; readicionada (id local novo, mesmo ds_user_id) segue em espera', async () => {
    const caminhos = caminhosNovos();
    const ids = idsDoInstagram({ [CONTA_A]: '1234567', [CONTA_A_READICIONADA]: '1234567' });
    mkdirSync(join(caminhos.dados, 'contas', CONTA_A), { recursive: true });
    await criarEsperaInstagram(caminhos, () => agora, ids).registrarSinal(CONTA_A, { origem: 'API', trecho: 'HTTP 429' });
    rmSync(join(caminhos.dados, 'contas', CONTA_A), { recursive: true, force: true });
    // Instância nova: lê só o disco, então prova que a espera não estava na pasta da conta.
    const depois = criarEsperaInstagram(caminhos, () => agora, ids);
    assert.notEqual(await depois.ateQuando(CONTA_A_READICIONADA), null);
  });

  it('conta sem ds_user_id usa o id local: a espera de uma não vale para a outra', async () => {
    const espera = criarEsperaInstagram(caminhosNovos(), () => agora, idsDoInstagram({}));
    await espera.registrarSinal(CONTA_A, { origem: 'pagina', trecho: 'aguarde alguns minutos' });
    assert.notEqual(await espera.ateQuando(CONTA_A), null);
    assert.equal(await espera.ateQuando(CONTA_B), null);
  });

  it('espera registrada antes de o id aparecer (cookie ainda não lido) vale depois que ele aparece', async () => {
    let idAgora: string | null = null;
    const espera = criarEsperaInstagram(caminhosNovos(), () => agora, async () => idAgora);
    await espera.registrarSinal(CONTA_A, { origem: 'API', trecho: 'HTTP 429' });
    idAgora = '1234567';
    assert.notEqual(await espera.ateQuando(CONTA_A), null);
  });

  it('o arquivo da espera fica na pasta de dados, fora da pasta da conta', async () => {
    const caminhos = caminhosNovos();
    const espera = criarEsperaInstagram(caminhos, () => agora, idsDoInstagram({}));
    await espera.registrarSinal(CONTA_A, { origem: 'API', trecho: 'HTTP 429' });
    assert.equal(existsSync(join(caminhos.dados, 'espera-instagram.json')), true);
    assert.equal(existsSync(join(caminhos.dados, 'contas', CONTA_A, 'espera-instagram.json')), false);
  });

  it('espera registrada com o cookie lido vale na busca sem cookie (logout no meio da leitura)', async () => {
    const caminhos = caminhosNovos();
    let idAgora: string | null = '1234567';
    const espera = criarEsperaInstagram(caminhos, () => agora, async () => idAgora);
    const ate = await espera.registrarSinal(CONTA_A, { origem: 'pagina', trecho: 'aguarde alguns minutos' });
    idAgora = null;
    assert.equal((await espera.ateQuando(CONTA_A))?.getTime(), ate.getTime(), 'mesma instância, sem cookie: acha pela chave local');
    const depois = criarEsperaInstagram(caminhos, () => agora, idsDoInstagram({}));
    assert.equal((await depois.ateQuando(CONTA_A))?.getTime(), ate.getTime(), 'outra instância, sem cookie: o disco acha');
  });
});

describe('gravação por chave não encurta a espera', () => {
  const agora = new Date('2026-10-28T17:00:00Z');
  const CONTA_X = 'cxxxxxxxxxxxx';
  const ID_NO_INSTAGRAM = '7654321';
  const pastas: string[] = [];
  after(() => {
    for (const pasta of pastas) rmSync(pasta, { recursive: true, force: true });
  });

  it('espera longa gravada pela chave do Instagram não encurta: a chave local recebe a mesma, e segue valendo sem cookie', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'arthena-espera-chave-'));
    pastas.push(pasta);
    const caminhos = { usuario: pasta, dados: join(pasta, 'dados'), downloads: pasta, exportacoes: pasta } as CaminhosInsta;
    // Espera de 2 h (mais que a padrão de 60 min), guardada só pela chave do Instagram.
    const longa = new Date(agora.getTime() + 120 * MINUTO).toISOString();
    mkdirSync(caminhos.dados, { recursive: true });
    writeFileSync(join(caminhos.dados, 'espera-instagram.json'), JSON.stringify({ [`instagram:${ID_NO_INSTAGRAM}`]: { ate: longa } }));

    // Com cookie, o sinal grava as duas chaves: a do Instagram segue como estava e a local não recebe a padrão.
    const comCookie = criarEsperaInstagram(caminhos, () => agora, async () => ID_NO_INSTAGRAM);
    await comCookie.registrarSinal(CONTA_X, { origem: 'API', trecho: 'HTTP 429' });
    const gravado = JSON.parse(readFileSync(join(caminhos.dados, 'espera-instagram.json'), 'utf8')) as Record<string, { ate: string }>;
    assert.equal(gravado[`instagram:${ID_NO_INSTAGRAM}`].ate, longa, 'a chave do Instagram não pode encurtar');
    assert.equal(gravado[`conta:${CONTA_X}`].ate, longa, 'a chave local recebe a espera vigente, não a padrão de 60 min');

    // Logout no meio da leitura: sem cookie, só a chave local sobra para ler. A espera não encurtou.
    const semCookie = criarEsperaInstagram(caminhos, () => agora, SEM_ID);
    assert.equal((await semCookie.ateQuando(CONTA_X))?.toISOString(), longa);
  });
});

describe('espera que sobrevive a falha de gravação', () => {
  const agora = new Date('2026-10-28T17:00:00Z');

  it('gravação que falha não libera a próxima chamada: a espera segue pela memória do processo', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'arthena-espera-travada-'));
    try {
      // "dados" fica dentro de um arquivo: a gravação no disco não tem onde ir.
      writeFileSync(join(pasta, 'travado'), 'arquivo, não pasta');
      const caminhos = {
        usuario: pasta,
        dados: join(pasta, 'travado', 'dados'),
        downloads: pasta,
        exportacoes: pasta
      } as CaminhosInsta;
      const espera = criarEsperaInstagram(caminhos, () => agora, SEM_ID);
      let chamadas = 0;
      const base: ClienteApi = {
        obter: async () => {
          chamadas += 1;
          return { status: 429, json: null };
        }
      };
      const ritmo = criarRitmoDaConta(base, {
        agora: () => agora.getTime(),
        esperar: async () => undefined,
        sortear: () => 0.5,
        esperaAte: () => espera.ateQuando(CONTA),
        aoPedirEspera: async (trecho) => {
          await espera.registrarSinal(CONTA, { origem: 'API', trecho });
        }
      });
      await ritmo.obter('/api/v1/a/');
      await assert.rejects(
        ritmo.obter('/api/v1/b/'),
        (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'IG_ESPERA'
      );
      assert.equal(chamadas, 1, 'a segunda chamada não sai');
    } finally {
      rmSync(pasta, { recursive: true, force: true });
    }
  });
});

describe('leitura de seguidores com espera', () => {
  it('com espera ativa, a leitura não começa: nada é aberto e a falha é IG_ESPERA com a hora', async () => {
    const agora = new Date('2026-10-28T17:00:00Z');
    const ate = new Date(agora.getTime() + 10 * MINUTO);
    let chamadasNaPagina = 0;
    const deps = {
      pagina: {
        irAoPerfil: async () => {
          chamadasNaPagina += 1;
          return async () => undefined;
        },
        abrirLista: async () => {
          chamadasNaPagina += 1;
          return null;
        },
        rodada: async () => {
          chamadasNaPagina += 1;
          return { pessoas: [], total: 0, fim: true, aviso: null };
        },
        fecharLista: async () => undefined,
        naTela: () => true
      },
      usuarioGuardado: () => 'jorge',
      lerUsuarioDaPagina: async () => 'jorge',
      lerSnapshots: async () => [],
      gravarSnapshots: async () => undefined,
      esperar: async () => undefined,
      agora: () => agora,
      emitirProgresso: () => undefined,
      gravarTexto: async () => '',
      limitePorLeitura: 100,
      espera: { ateQuando: async () => ate }
    } as unknown as DepsSeguidores;
    const servico = criarServicoSeguidores(deps);
    await assert.rejects(servico.sincronizar(CONTA), (erro: unknown) => {
      assert.ok(erro instanceof ErroApp);
      assert.equal(erro.codigo, 'IG_ESPERA');
      assert.equal(erro.message, mensagemDeEspera(ate, agora));
      return true;
    });
    assert.equal(chamadasNaPagina, 0, 'nada foi aberto no Instagram');
  });

  it('aviso de limite na página para a leitura e a mensagem final leva a hora da espera', async () => {
    const agora = new Date('2026-10-28T17:00:00Z');
    const ate = new Date('2026-10-28T18:40:00Z');
    let esperaGravada = false;
    const mensagens: string[] = [];
    const deps = {
      pagina: {
        irAoPerfil: async () => async () => undefined,
        // A página já guardou a espera (o principal faz isso ao ver o aviso): aqui só se lê o resultado.
        abrirLista: async () => {
          esperaGravada = true;
          return 'espera';
        },
        rodada: async () => ({ pessoas: [], total: 0, fim: false, aviso: 'espera' }),
        fecharLista: async () => undefined,
        naTela: () => true
      },
      usuarioGuardado: () => 'jorge',
      lerUsuarioDaPagina: async () => 'jorge',
      lerSnapshots: async () => [],
      gravarSnapshots: async () => undefined,
      esperar: async () => undefined,
      agora: () => agora,
      emitirProgresso: (progresso: { mensagem?: string }) => {
        if (progresso.mensagem) mensagens.push(progresso.mensagem);
      },
      gravarTexto: async () => '',
      limitePorLeitura: 100,
      espera: { ateQuando: async () => (esperaGravada ? ate : null) }
    } as unknown as DepsSeguidores;
    const servico = criarServicoSeguidores(deps);
    await servico.sincronizar(CONTA);
    assert.equal(mensagens.at(-1), mensagemDeEspera(ate, agora));
  });
});

const MIDIA_FOTO = {
  items: [
    {
      code: 'ABC123',
      media_type: 1,
      taken_at: 1_700_000_000,
      user: { username: 'jorge' },
      image_versions2: { candidates: [{ width: 1080, height: 1080, url: 'https://scontent.cdninstagram.com/foto.jpg' }] }
    }
  ]
};

describe('Baixar: a mensagem certa chega ao botão', () => {
  const agora = new Date('2026-10-28T17:00:00Z');
  const LINK = 'https://www.instagram.com/p/ABC123/';
  /** Serviço de download com a API (obter) e a gravação do arquivo (CDN) feitas por quem o teste passar. */
  const servicoCom = (obter: () => Promise<RespostaApi>, gravar: () => Promise<void>) =>
    criarServicoBaixar({
      cliente: () => ({ obter: () => obter() }),
      gravarArquivo: () => gravar(),
      pastaDaConta: async () => 'pasta',
      lerHistorico: async () => [],
      acrescentarHistorico: async (_conta, registro) => [registro],
      agora: () => agora,
      novoId: () => 'id-1',
      juntar: (...partes: string[]) => partes.join('/')
    });

  it('CDN recusa o arquivo e nada foi salvo: o motivo do CDN chega ao botão, não a mensagem genérica', async () => {
    const servico = servicoCom(
      async () => ({ status: 200, json: MIDIA_FOTO }),
      async () => {
        throw new ErroApp('O Instagram recusou o download (403). Abra o conteúdo na conta e tente de novo.', 'IG_DOWNLOAD');
      }
    );
    await assert.rejects(servico.baixarLink('c0123456789ab', LINK), (erro: unknown) => {
      assert.ok(erro instanceof ErroApp);
      assert.equal(erro.codigo, 'IG_DOWNLOAD');
      assert.match(erro.message, /recusou o download \(403\)/);
      return true;
    });
  });

  it('erro comum no CDN com nada salvo: continua a mensagem genérica de download', async () => {
    const servico = servicoCom(
      async () => ({ status: 200, json: MIDIA_FOTO }),
      async () => {
        throw new Error('rede caiu');
      }
    );
    await assert.rejects(servico.baixarLink('c0123456789ab', LINK), (erro: unknown) => {
      assert.ok(erro instanceof ErroApp);
      assert.equal(erro.codigo, 'IG_DOWNLOAD_PARCIAL');
      assert.match(erro.message, /Não consegui baixar nada/);
      return true;
    });
  });

  it('conta em espera: o download para na API, e a mensagem leva a hora', async () => {
    const ate = new Date('2026-10-28T18:40:00Z');
    let chamadas = 0;
    const servico = servicoCom(
      async () => {
        chamadas += 1;
        throw erroDeEspera(ate, agora);
      },
      async () => undefined
    );
    await assert.rejects(servico.baixarLink('c0123456789ab', LINK), (erro: unknown) => {
      assert.ok(erro instanceof ErroApp);
      assert.equal(erro.codigo, 'IG_ESPERA');
      assert.match(erro.message, /depois das 15:40\./);
      return true;
    });
    assert.equal(chamadas, 1);
  });
});

describe('espera da conta: um limite trava todas as chamadas da conta', () => {
  const agora = new Date('2026-10-28T17:00:00Z');
  const CONTA_G = 'cgggggggggggg';
  const ID_NO_INSTAGRAM_G = '1234567';
  const pastas: string[] = [];
  after(() => {
    for (const pasta of pastas) rmSync(pasta, { recursive: true, force: true });
  });

  /** Pasta de dados limpa, só deste teste. */
  function caminhosNovos(): CaminhosInsta {
    const pasta = mkdtempSync(join(tmpdir(), 'arthena-espera-grupo-'));
    pastas.push(pasta);
    return { usuario: pasta, dados: join(pasta, 'dados'), downloads: pasta, exportacoes: pasta } as CaminhosInsta;
  }

  /** Ritmo da conta ligado à espera de verdade, como no principal: cada chamada confere a espera da conta. */
  function ritmoLigado(base: ClienteApi, espera: EsperaInstagram) {
    return criarRitmoDaConta(base, {
      agora: () => agora.getTime(),
      esperar: async () => undefined,
      sortear: () => 0.5,
      esperaAte: () => espera.ateQuando(CONTA_G),
      aoPedirEspera: async (trecho, chamada) => {
        await espera.registrarSinal(CONTA_G, { origem: 'API', trecho, chamada: chamada?.rotulo });
      }
    });
  }

  it('429 em qualquer chamada grava a espera da conta (60 min)', async () => {
    const espera = criarEsperaInstagram(caminhosNovos(), () => agora, SEM_ID);
    const ritmo = ritmoLigado({ obter: async () => ({ status: 429, json: null }) }, espera);
    await ritmo.obter('/api/v1/media/1/info/');
    assert.equal((await espera.ateQuando(CONTA_G))?.getTime(), agora.getTime() + 60 * MINUTO);
  });

  it('um novo limite depois de meia hora nunca encurta a espera, e a espera segue a mais longa', async () => {
    const relogio = { agora: new Date('2026-10-28T17:00:00Z') };
    const espera = criarEsperaInstagram(caminhosNovos(), () => relogio.agora, SEM_ID);
    const primeira = await espera.registrarSinal(CONTA_G, { origem: 'API', trecho: 'HTTP 429', chamada: 'midia' });
    assert.equal((await espera.ateQuando(CONTA_G))?.getTime(), primeira.getTime());
    // Meia hora depois, o segundo aviso em 24 h dá uma espera de 2 h, que vai mais longe que a primeira.
    relogio.agora = new Date(relogio.agora.getTime() + 30 * MINUTO);
    const segunda = await espera.registrarSinal(CONTA_G, { origem: 'API', trecho: 'HTTP 429', chamada: 'midia' });
    assert.ok(segunda.getTime() > primeira.getTime());
    assert.equal((await espera.ateQuando(CONTA_G))?.getTime(), segunda.getTime());
  });

  it('chaves gravadas no arquivo (com o id do Instagram ou o local) valem para a espera da conta', async () => {
    const longa = new Date(agora.getTime() + 90 * MINUTO).toISOString();
    for (const chave of [`instagram:${ID_NO_INSTAGRAM_G}`, `conta:${CONTA_G}`]) {
      const caminhos = caminhosNovos();
      mkdirSync(caminhos.dados, { recursive: true });
      writeFileSync(join(caminhos.dados, 'espera-instagram.json'), JSON.stringify({ [chave]: { ate: longa } }));
      const espera = criarEsperaInstagram(caminhos, () => agora, async () => ID_NO_INSTAGRAM_G);
      assert.equal((await espera.ateQuando(CONTA_G))?.toISOString(), longa, chave);
    }
  });

  it('o ritmo manda o rótulo de cada chamada que pediu espera', async () => {
    const pedidos: Array<{ rotulo: string } | undefined> = [];
    const ritmo = criarRitmoDaConta(
      { obter: async () => ({ status: 429, json: null }) },
      {
        agora: () => agora.getTime(),
        esperar: async () => undefined,
        sortear: () => 0.5,
        esperaAte: async () => null,
        aoPedirEspera: async (_trecho, chamada) => {
          pedidos.push(chamada);
        }
      }
    );
    await ritmo.obter('/api/v1/feed/user/1/?count=12');
    await ritmo.obter('/api/v1/media/1/info/');
    assert.deepEqual(pedidos, [{ rotulo: 'feed-posts' }, { rotulo: 'midia' }]);
  });

  it('rotuloDaChamada cobre os caminhos de CAMINHOS_API', () => {
    const casos: Array<[string, string]> = [
      [CAMINHOS_API.perfil('jorge'), 'perfil-publico'],
      [CAMINHOS_API.infoUsuario('1'), 'perfil-conta'],
      [CAMINHOS_API.seguidores('1', 30, null), 'seguidores'],
      [CAMINHOS_API.seguidores('1', 30, 'MAX'), 'seguidores'],
      [CAMINHOS_API.seguindo('1', 30, null), 'seguindo'],
      [CAMINHOS_API.midia('ABC'), 'midia'],
      [CAMINHOS_API.stories('1'), 'stories'],
      ['/api/v1/x/', 'outra']
    ];
    for (const [caminho, rotulo] of casos) {
      assert.equal(rotuloDaChamada(caminho), rotulo, caminho);
    }
  });

  it('a linha do diagnóstico traz a chamada que bateu no limite e a hora da espera', async () => {
    const caminhos = caminhosNovos();
    const espera = criarEsperaInstagram(caminhos, () => agora, SEM_ID);
    await espera.registrarSinal(CONTA_G, { origem: 'API', trecho: 'HTTP 429', chamada: 'feed-posts' });
    const texto = readFileSync(join(caminhos.dados, 'diagnostico', 'avisos-instagram.txt'), 'utf8');
    assert.match(texto, /aviso: HTTP 429 \| chamada: feed-posts \| espera até 15:00/);
  });

  it('a espera da conta vai ao disco com a chave do Instagram e a chave local', async () => {
    const caminhos = caminhosNovos();
    const espera = criarEsperaInstagram(caminhos, () => agora, async () => ID_NO_INSTAGRAM_G);
    await espera.registrarSinal(CONTA_G, { origem: 'API', trecho: 'HTTP 429' });
    const gravado = JSON.parse(readFileSync(join(caminhos.dados, 'espera-instagram.json'), 'utf8')) as Record<string, unknown>;
    assert.deepEqual(Object.keys(gravado).sort(), [`conta:${CONTA_G}`, `instagram:${ID_NO_INSTAGRAM_G}`]);
  });

  it('com a espera da conta gravada, nenhuma chamada sai pelo ritmo', async () => {
    const espera = criarEsperaInstagram(caminhosNovos(), () => agora, SEM_ID);
    const chamados: string[] = [];
    const ritmo = ritmoLigado(
      {
        obter: async (caminho) => {
          chamados.push(caminho);
          return { status: 429, json: null };
        }
      },
      espera
    );
    await ritmo.obter('/api/v1/media/1/info/');
    await assert.rejects(
      ritmo.obter('/api/v1/media/2/info/'),
      (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'IG_ESPERA'
    );
    assert.deepEqual(chamados, ['/api/v1/media/1/info/']);
  });
});

describe('ritmo da leitura pela página', () => {
  it('cada rodada espera entre 4000 e 7000 ms', () => {
    assert.equal(ESPERA_RODADA_MIN_MS, 4000);
    assert.equal(ESPERA_RODADA_MAX_MS, 7000);
    assert.equal(esperaDaRodada(0), 4000);
    assert.equal(esperaDaRodada(1), 7000);
    for (const sorteio of [-1, 0, 0.1, 0.5, 0.9, 0.999999, 1, 2]) {
      const ms = esperaDaRodada(sorteio);
      assert.ok(ms >= 4000 && ms <= 7000, `sorteio ${sorteio} deu ${ms} ms`);
    }
  });
});
