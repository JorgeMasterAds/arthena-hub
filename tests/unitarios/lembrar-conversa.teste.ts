import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calcularQuandoLembrar,
  contatoDoLembrete,
  formatarQuandoLembrar,
  type ItemLembrarConversa,
  lerItemLembrar,
  rotuloOpcaoLembrar,
  telefoneDoLembrete,
  vencidosEm,
} from '../../src/core/lembrar-conversa';

const HORA_MS = 60 * 60_000;
const ID_A = '3f2b8c4e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const ID_B = '4a5b6c7d-8e9f-4a1b-9c2d-3e4f5a6b7c8d';

function item(sobrescrever: Partial<ItemLembrarConversa> = {}): ItemLembrarConversa {
  return {
    id: ID_A,
    contato: 'Maria Souza',
    telefone: '5511999998888',
    quando: '2026-11-11T13:00:00.000Z',
    criadoEm: '2026-11-11T12:00:00.000Z',
    disparadoEm: null,
    ...sobrescrever,
  };
}

describe('calcularQuandoLembrar', () => {
  it('em 1 hora: exatamente 60 minutos depois do pedido', () => {
    const agora = new Date(2026, 10, 11, 10, 15);
    assert.equal(calcularQuandoLembrar('1h', agora).getTime(), agora.getTime() + HORA_MS);
  });

  it('em 3 dias: exatamente 72 horas depois do pedido', () => {
    const agora = new Date(2026, 10, 11, 10, 15);
    assert.equal(calcularQuandoLembrar('3-dias', agora).getTime(), agora.getTime() + 72 * HORA_MS);
  });

  it('amanhã às 9h: dia seguinte às 09:00, seja o pedido de manhã ou de noite', () => {
    const casos: Array<[string, Date]> = [
      ['pedido às 08:00', new Date(2026, 10, 11, 8, 0)],
      ['pedido às 10:00', new Date(2026, 10, 11, 10, 0)],
      ['pedido às 23:30', new Date(2026, 10, 11, 23, 30)],
    ];
    for (const [nome, agora] of casos) {
      assert.equal(calcularQuandoLembrar('amanha-9h', agora).getTime(), new Date(2026, 10, 12, 9, 0).getTime(), nome);
    }
  });

  it('amanhã às 9h atravessa a virada de mês', () => {
    const agora = new Date(2026, 10, 30, 23, 30);
    assert.equal(calcularQuandoLembrar('amanha-9h', agora).getTime(), new Date(2026, 11, 1, 9, 0).getTime());
  });

  it('amanhã às 9h atravessa a virada de ano', () => {
    const agora = new Date(2026, 11, 31, 23, 30);
    assert.equal(calcularQuandoLembrar('amanha-9h', agora).getTime(), new Date(2027, 0, 1, 9, 0).getTime());
  });
});

describe('rotuloOpcaoLembrar', () => {
  it('usa os rótulos da tela, na ordem do menu', () => {
    assert.deepEqual(
      (['1h', 'amanha-9h', '3-dias'] as const).map((opcao) => rotuloOpcaoLembrar(opcao)),
      ['Em 1 hora', 'Amanhã às 9h', 'Em 3 dias'],
    );
  });
});

describe('formatarQuandoLembrar', () => {
  it('sai como DD/MM/AAAA às HH:mm, no horário local', () => {
    assert.equal(formatarQuandoLembrar(new Date(2026, 10, 11, 8, 5).toISOString()), '11/11/2026 às 08:05');
  });

  it('completa dia, mês e hora com zero à esquerda, na virada do ano', () => {
    assert.equal(formatarQuandoLembrar(new Date(2027, 0, 1, 9, 0).toISOString()), '01/01/2027 às 09:00');
  });

  it('data inválida vira texto vazio', () => {
    assert.equal(formatarQuandoLembrar('não é data'), '');
  });
});

describe('vencidosEm', () => {
  const AGORA = Date.parse('2026-11-11T13:00:00.000Z');

  it('já vencido e ainda não avisado entra na lista', () => {
    const vencido = item({ quando: '2026-11-11T12:00:00.000Z' });
    assert.deepEqual(vencidosEm([vencido], AGORA), [vencido]);
  });

  it('na hora exata conta como vencido', () => {
    assert.equal(vencidosEm([item({ quando: '2026-11-11T13:00:00.000Z' })], AGORA).length, 1);
  });

  it('ainda não vencido fica de fora', () => {
    assert.deepEqual(vencidosEm([item({ quando: '2026-11-11T13:00:00.001Z' })], AGORA), []);
  });

  it('já avisado fica de fora, mesmo com a hora passada', () => {
    const avisado = item({ quando: '2026-11-11T12:00:00.000Z', disparadoEm: '2026-11-11T12:30:00.000Z' });
    assert.deepEqual(vencidosEm([avisado], AGORA), []);
  });

  it('devolve uma cópia ordenada pela data, sem mexer na lista recebida', () => {
    const tarde = item({ id: ID_A, quando: '2026-11-11T12:30:00.000Z' });
    const cedo = item({ id: ID_B, quando: '2026-11-11T12:10:00.000Z' });
    const lista = [tarde, cedo];
    assert.deepEqual(vencidosEm(lista, AGORA), [cedo, tarde]);
    assert.deepEqual(lista, [tarde, cedo]);
  });
});

describe('lerItemLembrar', () => {
  it('aceita um item no formato gravado', () => {
    assert.deepEqual(lerItemLembrar(item()), item());
  });

  it('recusa o que não é objeto, sem lançar erro', () => {
    for (const valor of [null, undefined, 'texto', 42]) {
      assert.equal(lerItemLembrar(valor), null, String(valor));
    }
  });

  it('recusa formato errado (editado à mão), sem lançar erro', () => {
    const errados: Array<[string, unknown]> = [
      ['id que não é UUID', item({ id: 'abc' })],
      ['contato vazio', item({ contato: '   ' })],
      ['contato acima de 200 caracteres', item({ contato: 'a'.repeat(201) })],
      ['telefone com espaços e traço', item({ telefone: '11 99999-8888' })],
      ['telefone curto demais', item({ telefone: '1234567' })],
      ['quando que não é ISO', item({ quando: '11/11/2026 13:00' })],
      ['aviso com data inválida', item({ disparadoEm: 'ontem' })],
    ];
    for (const [nome, valor] of errados) {
      assert.equal(lerItemLembrar(valor), null, nome);
    }
  });

  it('telefone e aviso ausentes contam como nulos', () => {
    const bruto: Record<string, unknown> = { ...item() };
    delete bruto.telefone;
    delete bruto.disparadoEm;
    assert.deepEqual(lerItemLembrar(bruto), item({ telefone: null, disparadoEm: null }));
  });

  it('o contato sai sem espaços das pontas', () => {
    assert.equal(lerItemLembrar(item({ contato: '  Ana Lima  ' }))?.contato, 'Ana Lima');
  });
});

describe('telefoneDoLembrete e contatoDoLembrete', () => {
  it('telefone só com dígitos, de 8 a 15', () => {
    assert.equal(telefoneDoLembrete('11999998888'), '11999998888');
    assert.equal(telefoneDoLembrete('12345678'), '12345678');
    assert.equal(telefoneDoLembrete('123456789012345'), '123456789012345');
    for (const valor of ['1234567', '1234567890123456', '+5511999998888', '11 99999-8888', null, 123]) {
      assert.equal(telefoneDoLembrete(valor), null, String(valor));
    }
  });

  it('contato sem espaços das pontas, até 200 caracteres', () => {
    assert.equal(contatoDoLembrete('  Ana  '), 'Ana');
    assert.equal(contatoDoLembrete('a'.repeat(200)), 'a'.repeat(200));
    assert.equal(contatoDoLembrete('   '), null);
    assert.equal(contatoDoLembrete('a'.repeat(201)), null);
    assert.equal(contatoDoLembrete(7), null);
  });
});
