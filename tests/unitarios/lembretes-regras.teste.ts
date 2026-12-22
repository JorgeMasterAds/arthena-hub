import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ErroApp } from '../../src/core/erros';
import {
  LIMITE_MOTIVO_LEMBRETE,
  type RegistroLembrete,
  ehDataIso,
  telefoneDoContato,
  validarNovoLembrete,
  vencidosEm,
} from '../../src/desktop/lembretes-servico';

const CONTA = 'c0123456789ab';
const AGORA = Date.parse('2026-10-13T12:00:00.000Z');

function registro(sobrescrever: Partial<RegistroLembrete> = {}): RegistroLembrete {
  return {
    id: 'l1',
    contaId: CONTA,
    contato: 'Maria',
    quando: '2026-10-13T11:00:00.000Z',
    motivo: 'Retornar o orçamento',
    criadoEm: '2026-10-12T09:00:00.000Z',
    concluidoEm: null,
    disparadoEm: null,
    ...sobrescrever,
  };
}

function erroDe(codigo: string) {
  return (erro: unknown): boolean => erro instanceof ErroApp && erro.codigo === codigo;
}

describe('vencidosEm', () => {
  it('inclui o lembrete vencido, não concluído e ainda não avisado', () => {
    assert.deepEqual(
      vencidosEm([registro({ id: 'a' })], AGORA).map((item) => item.id),
      ['a'],
    );
  });

  it('considera vencido no exato instante do horário', () => {
    const lista = [registro({ id: 'a', quando: '2026-10-13T12:00:00.000Z' })];
    assert.equal(vencidosEm(lista, AGORA).length, 1);
  });

  it('deixa de fora o que ainda não venceu, o concluído e o que já avisou', () => {
    const lista = [
      registro({ id: 'futuro', quando: '2026-10-13T12:00:01.000Z' }),
      registro({ id: 'concluido', concluidoEm: '2026-10-13T10:00:00.000Z' }),
      registro({ id: 'avisado', disparadoEm: '2026-10-13T11:00:00.000Z' }),
    ];
    assert.deepEqual(vencidosEm(lista, AGORA), []);
  });

  it('devolve ordenado pela data e não altera a lista recebida', () => {
    const lista = [
      registro({ id: 'tarde', quando: '2026-10-13T11:30:00.000Z' }),
      registro({ id: 'cedo', quando: '2026-10-13T09:00:00.000Z' }),
    ];
    const antes = structuredClone(lista);
    assert.deepEqual(
      vencidosEm(lista, AGORA).map((item) => item.id),
      ['cedo', 'tarde'],
    );
    assert.deepEqual(lista, antes);
  });
});

describe('validarNovoLembrete', () => {
  const base = {
    contaId: CONTA,
    contato: '  Maria Souza  ',
    quando: '2026-10-14T09:30:00-03:00',
    motivo: '  Ligar depois do almoço  ',
  };

  it('limpa contato e motivo e converte a data para UTC', () => {
    assert.deepEqual(validarNovoLembrete(base), {
      contaId: CONTA,
      contato: 'Maria Souza',
      quando: '2026-10-14T12:30:00.000Z',
      motivo: 'Ligar depois do almoço',
    });
  });

  it('recusa contato vazio ou só com espaços', () => {
    assert.throws(() => validarNovoLembrete({ ...base, contato: '   ' }), erroDe('CONTATO_OBRIGATORIO'));
  });

  it('recusa contato com mais de 200 caracteres', () => {
    assert.throws(() => validarNovoLembrete({ ...base, contato: 'a'.repeat(201) }), erroDe('CONTATO_INVALIDO'));
  });

  it('recusa motivo vazio ou só com espaços', () => {
    assert.throws(() => validarNovoLembrete({ ...base, motivo: ' \n\t ' }), erroDe('MOTIVO_OBRIGATORIO'));
  });

  it('aceita o motivo com exatos 280 caracteres e recusa 281', () => {
    assert.equal(validarNovoLembrete({ ...base, motivo: 'a'.repeat(LIMITE_MOTIVO_LEMBRETE) }).motivo.length, 280);
    assert.throws(() => validarNovoLembrete({ ...base, motivo: 'a'.repeat(281) }), erroDe('MOTIVO_INVALIDO'));
  });

  it('conta caracteres de verdade: emoji vale um caractere', () => {
    const motivo = '😀'.repeat(LIMITE_MOTIVO_LEMBRETE);
    assert.equal(validarNovoLembrete({ ...base, motivo }).motivo, motivo);
    assert.throws(() => validarNovoLembrete({ ...base, motivo: '😀'.repeat(281) }), erroDe('MOTIVO_INVALIDO'));
  });

  it('recusa data que não está em ISO 8601', () => {
    for (const quando of ['14/10/2026 09:30', 'amanhã', '', '2026-10-14 09:30']) {
      assert.throws(() => validarNovoLembrete({ ...base, quando }), erroDe('DATA_INVALIDA'), quando);
    }
  });

  it('recusa conta com id fora do padrão', () => {
    assert.throws(() => validarNovoLembrete({ ...base, contaId: 'conta-1' }), erroDe('CONTA_NAO_ENCONTRADA'));
  });
});

describe('ehDataIso', () => {
  it('aceita ISO 8601 com data só, com hora, com Z e com fuso', () => {
    for (const texto of [
      '2026-10-14',
      '2026-10-14T09:30',
      '2026-10-14T09:30:00',
      '2026-10-14T09:30:00.000Z',
      '2026-10-14T09:30:00-03:00',
    ]) {
      assert.equal(ehDataIso(texto), true, texto);
    }
  });

  it('recusa formato brasileiro, texto livre, mês inexistente e vazio', () => {
    for (const texto of ['14/10/2026 09:30', 'amanhã', '', '2026-13-01T10:00:00Z']) {
      assert.equal(ehDataIso(texto), false, texto);
    }
  });
});

describe('telefoneDoContato', () => {
  it('devolve só os dígitos quando o contato é telefone com máscara', () => {
    assert.equal(telefoneDoContato('+55 (11) 98765-4321'), '5511987654321');
  });

  it('devolve null para nome e para número curto demais', () => {
    assert.equal(telefoneDoContato('Maria Souza'), null);
    assert.equal(telefoneDoContato('1234-567'), null);
  });
});
