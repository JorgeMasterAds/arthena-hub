import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ErroApp } from '../../src/core/erros';
import {
  type ClienteApi,
  criarRitmoDaConta,
  erroDaResposta,
  INTERVALO_MAX_MS,
  INTERVALO_MIN_MS,
  type RespostaApi
} from '../../src/insta/nucleo/api-instagram';
import { MINUTOS_DE_ESPERA } from '../../src/insta/nucleo/espera-instagram';

const OK: RespostaApi = { status: 200, json: { user: { pk: 1 } } };
const ESPERA_DO_INSTAGRAM: RespostaApi = {
  status: 400,
  json: { message: 'Please wait a few minutes before you try again.', status: 'fail' }
};

/**
 * Relógio falso: esperar() só soma o tempo, sem esperar de verdade. sorteio é o valor de sortear(), entre 0 e 1.
 * A espera guardada é falsa: como o app, um pedido real de espera vale MINUTOS_DE_ESPERA a partir dele.
 * pedidos guarda o trecho de cada pedido real recebido.
 */
function relogioFalso(sorteio = 0.5) {
  let agora = 1_000_000;
  let ateEspera: number | null = null;
  const pedidos: string[] = [];
  return {
    agora: () => agora,
    esperar: async (ms: number) => {
      agora += ms;
    },
    sortear: () => sorteio,
    avancar: (ms: number) => {
      agora += ms;
    },
    esperaAte: async (): Promise<Date | null> => (ateEspera !== null && ateEspera > agora ? new Date(ateEspera) : null),
    aoPedirEspera: async (trecho: string): Promise<void> => {
      pedidos.push(trecho);
      ateEspera = agora + MINUTOS_DE_ESPERA * 60_000;
    },
    pedidos
  };
}

/** Base falsa: anota o instante de cada chamada e responde pelo roteiro (padrão: 200). Roteiro pode lançar erro. */
function baseFalsa(
  relogio: { agora(): number },
  roteiro: (chamada: number) => RespostaApi | Error = () => OK
) {
  const instantes: number[] = [];
  const cliente: ClienteApi = {
    async obter() {
      instantes.push(relogio.agora());
      const resultado = roteiro(instantes.length);
      if (resultado instanceof Error) throw resultado;
      return resultado;
    }
  };
  return { cliente, instantes };
}

/** Diferença entre cada chamada e a anterior. */
function intervalos(instantes: number[]): number[] {
  return instantes.slice(1).map((instante, indice) => instante - instantes[indice]);
}

describe('valores do ritmo', () => {
  it('intervalo entre 1,5 e 2,5 s entre as chamadas da API', () => {
    assert.equal(INTERVALO_MIN_MS, 1500);
    assert.equal(INTERVALO_MAX_MS, 2500);
  });
});

describe('ritmo das chamadas de uma conta', () => {
  it('a primeira chamada sai na hora', async () => {
    const relogio = relogioFalso();
    const base = baseFalsa(relogio);
    const inicio = relogio.agora();
    await criarRitmoDaConta(base.cliente, relogio).obter('/api/v1/a/');
    assert.equal(base.instantes[0], inicio);
  });

  it('chamadas seguidas da mesma conta esperam o intervalo sorteado (1,5 s no mínimo, 2,5 s no máximo)', async () => {
    for (const [sorteio, esperado] of [
      [0, INTERVALO_MIN_MS],
      [0.5, 2000],
      [1, INTERVALO_MAX_MS]
    ] as const) {
      const relogio = relogioFalso(sorteio);
      const base = baseFalsa(relogio);
      const ritmo = criarRitmoDaConta(base.cliente, relogio);
      await ritmo.obter('/api/v1/a/');
      await ritmo.obter('/api/v1/b/');
      assert.deepEqual(intervalos(base.instantes), [esperado], `sorteio ${sorteio}`);
    }
  });

  it('chamadas em paralelo da mesma conta saem uma de cada vez, com o intervalo entre elas', async () => {
    const relogio = relogioFalso(0);
    const base = baseFalsa(relogio);
    const ritmo = criarRitmoDaConta(base.cliente, relogio);
    await Promise.all([ritmo.obter('/api/v1/a/'), ritmo.obter('/api/v1/b/'), ritmo.obter('/api/v1/c/')]);
    assert.deepEqual(intervalos(base.instantes), [INTERVALO_MIN_MS, INTERVALO_MIN_MS]);
  });

  it('contas diferentes não esperam uma pela outra', async () => {
    const relogio = relogioFalso(0);
    const contaA = baseFalsa(relogio);
    const contaB = baseFalsa(relogio);
    await Promise.all([
      criarRitmoDaConta(contaA.cliente, relogio).obter('/api/v1/a/'),
      criarRitmoDaConta(contaB.cliente, relogio).obter('/api/v1/b/')
    ]);
    assert.equal(contaA.instantes[0], contaB.instantes[0]);
  });

  it('erro da base não trava a fila: a chamada seguinte sai normalmente, com o intervalo', async () => {
    const relogio = relogioFalso(0);
    const base = baseFalsa(relogio, (n) => (n === 1 ? new Error('rede caiu') : OK));
    const ritmo = criarRitmoDaConta(base.cliente, relogio);
    await assert.rejects(ritmo.obter('/api/v1/a/'), /rede caiu/);
    const resposta = await ritmo.obter('/api/v1/b/');
    assert.equal(resposta.status, 200);
    assert.deepEqual(intervalos(base.instantes), [INTERVALO_MIN_MS]);
  });
});

describe('espera do Instagram depois de um pedido real', () => {
  it('pedido de espera grava a espera: a conta não é chamada até a hora, e a falha é IG_ESPERA', async () => {
    const relogio = relogioFalso(0);
    const base = baseFalsa(relogio, (n) => (n === 1 ? ESPERA_DO_INSTAGRAM : OK));
    const ritmo = criarRitmoDaConta(base.cliente, relogio);

    const primeira = await ritmo.obter('/api/v1/a/');
    assert.equal(erroDaResposta(primeira)?.codigo, 'IG_LIMITE');
    assert.deepEqual(relogio.pedidos, ['wait a few minutes']);

    relogio.avancar(2000);
    await assert.rejects(ritmo.obter('/api/v1/b/'), (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'IG_ESPERA');
    assert.equal(base.instantes.length, 1, 'não deveria ter chamado o Instagram de novo');

    relogio.avancar(MINUTOS_DE_ESPERA * 60_000 - 2001); // ainda dentro da espera
    await assert.rejects(ritmo.obter('/api/v1/c/'), (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'IG_ESPERA');
    assert.equal(base.instantes.length, 1, 'ainda não deveria chamar: faltava 1 ms');

    relogio.avancar(1); // espera completa: volta a chamar
    const depois = await ritmo.obter('/api/v1/d/');
    assert.equal(base.instantes.length, 2);
    assert.equal(depois.status, 200);
  });

  it('429 também grava a espera: a chamada seguinte falha com IG_ESPERA sem sair', async () => {
    const relogio = relogioFalso(0);
    const base = baseFalsa(relogio, (n) => (n === 1 ? { status: 429, json: null } : OK));
    const ritmo = criarRitmoDaConta(base.cliente, relogio);
    await ritmo.obter('/api/v1/a/');
    assert.deepEqual(relogio.pedidos, ['HTTP 429']);
    await assert.rejects(ritmo.obter('/api/v1/b/'), (erro: unknown) => erro instanceof ErroApp && erro.codigo === 'IG_ESPERA');
    assert.equal(base.instantes.length, 1);
  });

  it('outro erro (404) não grava espera: a chamada seguinte sai normalmente', async () => {
    const relogio = relogioFalso(0);
    const base = baseFalsa(relogio, (n) => (n === 1 ? { status: 404, json: { message: 'not found' } } : OK));
    const ritmo = criarRitmoDaConta(base.cliente, relogio);
    await ritmo.obter('/api/v1/a/');
    const segunda = await ritmo.obter('/api/v1/b/');
    assert.deepEqual(relogio.pedidos, []);
    assert.equal(base.instantes.length, 2);
    assert.equal(segunda.status, 200);
  });
});
