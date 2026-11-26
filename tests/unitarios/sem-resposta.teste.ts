import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LIMITE_FALTA_RESPOSTA_MS } from '../../src/core/falta-responder';
import { filtrarSemResposta, interpretarHoraDaLinha } from '../../src/core/sem-resposta';

/** Quarta-feira, 11/11/2026, 12:00 no fuso local: o mesmo relógio que a página e o processo principal usam. */
const AGORA = new Date(2026, 10, 11, 12, 0).getTime();
const INICIO_DE_HOJE = new Date(2026, 10, 11).getTime();
const INICIO_DE_ONTEM = new Date(2026, 10, 10).getTime();
const HORA = 60 * 60 * 1000;

/**
 * Diz se um texto de hora lido no momento `leitura` já passa do limite de 2 horas no momento `agora` (sempre depois da
 * leitura: o momento gravado vale para as leituras seguintes, sem nova leitura da página).
 */
function passaDoLimite(texto: string, leitura: number, agora: number): boolean {
  const hora = interpretarHoraDaLinha(texto, leitura);
  return hora !== null && filtrarSemResposta([hora], agora).length === 1;
}

describe('interpretarHoraDaLinha: hora de hoje', () => {
  it('"HH:mm" vira o horário de hoje e mantém o texto como apareceu', () => {
    assert.deepEqual(interpretarHoraDaLinha('10:32', AGORA), {
      quandoMs: new Date(2026, 10, 11, 10, 32).getTime(),
      rotuloHora: '10:32',
    });
  });

  it('horário de hoje que ainda não chegou conta a partir de agora', () => {
    assert.equal(interpretarHoraDaLinha('12:30', AGORA)?.quandoMs, AGORA);
  });

  it('aceita hora com um dígito e tira a marca invisível de direção do texto', () => {
    assert.deepEqual(interpretarHoraDaLinha('‎9:05', AGORA), {
      quandoMs: new Date(2026, 10, 11, 9, 5).getTime(),
      rotuloHora: '9:05',
    });
  });

  it('hora que não existe (25:00) fica de fora', () => {
    assert.equal(interpretarHoraDaLinha('25:00', AGORA), null);
  });
});

describe('interpretarHoraDaLinha: Ontem e dia da semana', () => {
  it('"Ontem" conta a partir do começo de hoje, o caso mais conservador', () => {
    assert.deepEqual(interpretarHoraDaLinha('Ontem', AGORA), { quandoMs: INICIO_DE_HOJE, rotuloHora: 'Ontem' });
  });

  it('dia da semana conta a partir do começo de ontem, com ou sem "-feira" e com ou sem acento', () => {
    for (const texto of ['Segunda', 'Segunda-feira', 'Terça', 'Terça-feira', 'Sábado', 'Sexta-feira', 'domingo']) {
      assert.equal(interpretarHoraDaLinha(texto, AGORA)?.quandoMs, INICIO_DE_ONTEM, texto);
    }
  });

  it('texto que não é hora (Digitando, Mensagem, Hoje, vazio) fica de fora', () => {
    for (const texto of ['Digitando...', 'Mensagem', 'Hoje', '']) {
      assert.equal(interpretarHoraDaLinha(texto, AGORA), null, texto);
    }
  });
});

describe('interpretarHoraDaLinha: data', () => {
  it('data "dd/mm/aaaa" conta a partir do dia seguinte', () => {
    assert.deepEqual(interpretarHoraDaLinha('09/11/2026', AGORA), {
      quandoMs: new Date(2026, 10, 10).getTime(),
      rotuloHora: '09/11/2026',
    });
  });

  it('data "dd/mm/aa" usa 2000 mais o ano', () => {
    assert.equal(interpretarHoraDaLinha('05/11/26', AGORA)?.quandoMs, new Date(2026, 10, 6).getTime());
  });

  it('data que não existe (31/02/2026) fica de fora', () => {
    assert.equal(interpretarHoraDaLinha('31/02/2026', AGORA), null);
  });
});

describe('regra conservadora: quando cada texto passa de 2 horas', () => {
  it('"HH:mm" passa do limite exatamente no minuto marcado (limite exato entra)', () => {
    assert.equal(passaDoLimite('10:32', AGORA, new Date(2026, 10, 11, 12, 31).getTime()), false);
    assert.equal(passaDoLimite('10:32', AGORA, new Date(2026, 10, 11, 12, 32).getTime()), true);
  });

  it('"Ontem" lido à 1h só passa do limite às 2h, porque ontem pode ter terminado às 23:59', () => {
    const leitura = new Date(2026, 10, 11, 1, 0).getTime();
    assert.equal(passaDoLimite('Ontem', leitura, new Date(2026, 10, 11, 1, 59).getTime()), false);
    assert.equal(passaDoLimite('Ontem', leitura, new Date(2026, 10, 11, 2, 0).getTime()), true);
  });

  it('dia da semana e data antiga já entram na leitura, porque são de 2 dias atrás ou mais', () => {
    assert.equal(passaDoLimite('Segunda', AGORA, AGORA), true);
    assert.equal(passaDoLimite('09/11/2026', AGORA, AGORA), true);
  });
});

describe('filtrarSemResposta', () => {
  it('entra exatamente com 2 horas e fica de fora um milissegundo antes', () => {
    const exato = { id: 'exato', quandoMs: AGORA - LIMITE_FALTA_RESPOSTA_MS };
    const quaseLa = { id: 'quase', quandoMs: AGORA - LIMITE_FALTA_RESPOSTA_MS + 1 };
    assert.deepEqual(filtrarSemResposta([exato, quaseLa], AGORA).map((item) => item.id), ['exato']);
  });

  it('ordena da mais antiga para a mais nova e não altera a lista recebida', () => {
    const lista = [
      { id: 'nova', quandoMs: AGORA - 3 * HORA },
      { id: 'antiga', quandoMs: AGORA - 5 * HORA },
    ];
    const copia = [...lista];
    assert.deepEqual(filtrarSemResposta(lista, AGORA).map((item) => item.id), ['antiga', 'nova']);
    assert.deepEqual(lista, copia);
  });

  it('momento inválido (NaN) fica de fora', () => {
    assert.deepEqual(filtrarSemResposta([{ id: 'x', quandoMs: Number.NaN }], AGORA), []);
  });
});
