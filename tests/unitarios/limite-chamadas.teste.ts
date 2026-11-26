import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  criarLimitador,
  ErroChamadaDescartada,
  ErroLimiteChamadas,
  LIMITES_NEXUS,
} from '../../src/core/limite-chamadas';

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

/**
 * Relógio falso. "esperar" anda o relógio e anota quanto esperou; "avancar" anda o relógio sem anotar,
 * como se o tempo tivesse passado entre uma requisição e outra.
 */
function relogioFalso() {
  let agora = 0;
  const esperas: number[] = [];
  return {
    agora: () => agora,
    avancar(ms: number) {
      agora += ms;
    },
    esperar: async (ms: number) => {
      esperas.push(ms);
      agora += ms;
    },
    esperas,
  };
}

async function recusada(promessa: Promise<unknown>): Promise<ErroLimiteChamadas> {
  try {
    await promessa;
  } catch (erro) {
    if (erro instanceof ErroLimiteChamadas) return erro;
    throw erro;
  }
  assert.fail('a chamada devia ser recusada pelo limite');
}

describe('limitador de requisições ao Nexus', () => {
  it('os limites do app são 15 por minuto, 150 por hora e 700 por dia, com espera máxima de 30 s', () => {
    assert.deepEqual(LIMITES_NEXUS, { porMinuto: 15, porHora: 150, porDia: 700, esperaMaximaMs: 30_000 });
  });

  it('deixa passar 15 requisições no mesmo minuto sem esperar', async () => {
    const relogio = relogioFalso();
    const limitador = criarLimitador({}, relogio.agora, relogio.esperar);
    for (let numero = 0; numero < 15; numero++) {
      await limitador.executar(async () => numero);
    }
    assert.deepEqual(relogio.esperas, []);
  });

  it('a 16ª no mesmo minuto espera 60 s, que passa da espera máxima: recusa com os segundos', async () => {
    const relogio = relogioFalso();
    const limitador = criarLimitador({}, relogio.agora, relogio.esperar);
    for (let numero = 0; numero < 15; numero++) {
      await limitador.executar(async () => numero);
    }
    const erro = await recusada(limitador.executar(async () => 'dezesseis'));
    assert.equal(erro.segundos, 60);
    assert.deepEqual(relogio.esperas, []);
  });

  it('a 16ª que chega 31 s depois espera os 29 s que faltam e passa', async () => {
    const relogio = relogioFalso();
    const limitador = criarLimitador({}, relogio.agora, relogio.esperar);
    for (let numero = 0; numero < 15; numero++) {
      await limitador.executar(async () => numero);
    }
    relogio.avancar(31_000);
    assert.equal(await limitador.executar(async () => 'dezesseis'), 'dezesseis');
    assert.deepEqual(relogio.esperas, [29_000]);
  });

  it('depois que o minuto passa, a janela esvazia e as requisições voltam a passar sem esperar', async () => {
    const relogio = relogioFalso();
    const limitador = criarLimitador({ porMinuto: 2 }, relogio.agora, relogio.esperar);
    await limitador.executar(async () => 1);
    await limitador.executar(async () => 2);
    relogio.avancar(MINUTO);
    await limitador.executar(async () => 3);
    await limitador.executar(async () => 4);
    assert.deepEqual(relogio.esperas, []);
  });

  it('limite por hora: a 151ª em uma hora é recusada com os segundos até a hora virar', async () => {
    const relogio = relogioFalso();
    const limitador = criarLimitador({ porMinuto: 1000, porHora: 3, porDia: 1000 }, relogio.agora, relogio.esperar);
    await limitador.executar(async () => 1);
    relogio.avancar(1000);
    await limitador.executar(async () => 2);
    relogio.avancar(1000);
    await limitador.executar(async () => 3);
    relogio.avancar(1000);
    const erro = await recusada(limitador.executar(async () => 4));
    assert.equal(erro.segundos, Math.ceil((HORA - 3000) / 1000));
    relogio.avancar(HORA - 3000);
    assert.equal(await limitador.executar(async () => 'depois da hora'), 'depois da hora');
    assert.deepEqual(relogio.esperas, []);
  });

  it('limite por dia: a 701ª em um dia é recusada com os segundos até o dia virar', async () => {
    const relogio = relogioFalso();
    const limitador = criarLimitador({ porMinuto: 1000, porHora: 1000, porDia: 2 }, relogio.agora, relogio.esperar);
    await limitador.executar(async () => 1);
    relogio.avancar(HORA);
    await limitador.executar(async () => 2);
    relogio.avancar(HORA);
    const erro = await recusada(limitador.executar(async () => 3));
    assert.equal(erro.segundos, Math.ceil((DIA - 2 * HORA) / 1000));
    relogio.avancar(DIA - 2 * HORA);
    assert.equal(await limitador.executar(async () => 'depois do dia'), 'depois do dia');
  });

  it('a tarefa devolve o seu valor, e um erro dela não trava as seguintes', async () => {
    const relogio = relogioFalso();
    const limitador = criarLimitador({}, relogio.agora, relogio.esperar);
    await assert.rejects(
      limitador.executar(async () => {
        throw new Error('falhou');
      }),
      /falhou/,
    );
    assert.equal(await limitador.executar(async () => 'seguinte'), 'seguinte');
  });

  it('chamadas ao mesmo tempo entram na fila: a ordem é mantida e cada recusa chega a quem pediu', async () => {
    const relogio = relogioFalso();
    const limitador = criarLimitador({ porMinuto: 3 }, relogio.agora, relogio.esperar);
    const ordem: number[] = [];
    const resultados = await Promise.allSettled(
      [1, 2, 3, 4, 5].map((numero) =>
        limitador.executar(async () => {
          ordem.push(numero);
          return numero;
        }),
      ),
    );
    assert.deepEqual(
      resultados.map((resultado) => (resultado.status === 'fulfilled' ? resultado.value : 'recusada')),
      [1, 2, 3, 'recusada', 'recusada'],
    );
    assert.deepEqual(ordem, [1, 2, 3]);
    assert.deepEqual(relogio.esperas, []);
  });
});

describe('janelas de minuto, hora e dia', () => {
  it('as três janelas valem juntas: a hora segura mesmo quando o minuto já liberou', async () => {
    const relogio = relogioFalso();
    const limitador = criarLimitador({ porMinuto: 2, porHora: 2, porDia: 100 }, relogio.agora, relogio.esperar);
    await limitador.executar(async () => 1);
    await limitador.executar(async () => 2);
    relogio.avancar(MINUTO + 1000);
    const erro = await recusada(limitador.executar(async () => 3));
    assert.equal(erro.segundos, Math.ceil((HORA - MINUTO - 1000) / 1000));
  });
});

describe('chamada de fundo: descartada quando não cabe, sem fila e sem ocupar vaga', () => {
  it('sem vaga na hora, é descartada sem espera, sem rodar a tarefa e sem ocupar vaga', async () => {
    const relogio = relogioFalso();
    const limitador = criarLimitador({ porMinuto: 2 }, relogio.agora, relogio.esperar);
    await limitador.executar(async () => 1);
    await limitador.executar(async () => 2);
    let rodou = false;
    await assert.rejects(
      limitador.executar(
        async () => {
          rodou = true;
          return 3;
        },
        { descartarSemVaga: true },
      ),
      (erro: unknown) => erro instanceof ErroChamadaDescartada,
    );
    assert.equal(rodou, false);
    assert.deepEqual(relogio.esperas, []);
    // A descartada não ocupou vaga: no minuto seguinte, uma de fundo passa.
    relogio.avancar(MINUTO);
    assert.equal(await limitador.executar(async () => 'fundo', { descartarSemVaga: true }), 'fundo');
  });

  it('com chamada do usuário esperando vaga, a de fundo é descartada mesmo quando já há vaga', async () => {
    const relogio = relogioFalso();
    const limitador = criarLimitador({ porMinuto: 1 }, relogio.agora, relogio.esperar);
    await limitador.executar(async () => 'primeira');
    relogio.avancar(31_000);
    // O usuário pede a próxima: espera os 29 s que faltam, na fila.
    const doUsuario = limitador.executar(async () => 'segunda');
    await assert.rejects(
      limitador.executar(async () => 'fundo', { descartarSemVaga: true }),
      (erro: unknown) => erro instanceof ErroChamadaDescartada,
    );
    assert.equal(await doUsuario, 'segunda');
    assert.deepEqual(relogio.esperas, [29_000]);
  });

  it('descartada não ocupa vaga: 15 do usuário em t=0, descartada em t=30 s, e em t=60 s as 15 do usuário passam sem esperar', async () => {
    const relogio = relogioFalso();
    const limitador = criarLimitador({}, relogio.agora, relogio.esperar);
    for (let numero = 0; numero < 15; numero++) {
      await limitador.executar(async () => numero);
    }
    relogio.avancar(30_000);
    let rodou = false;
    await assert.rejects(
      limitador.executar(
        async () => {
          rodou = true;
          return 'fundo';
        },
        { descartarSemVaga: true },
      ),
      (erro: unknown) => erro instanceof ErroChamadaDescartada,
    );
    assert.equal(rodou, false);
    relogio.avancar(30_000);
    // Em t=60 s as 15 de t=0 já saíram da janela. Se a descartada tivesse ocupado vaga em t=30 s, a 15ª esperaria 30 s.
    for (let numero = 0; numero < 15; numero++) {
      await limitador.executar(async () => numero);
    }
    assert.deepEqual(relogio.esperas, []);
  });
});
