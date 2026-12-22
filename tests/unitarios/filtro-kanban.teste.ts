import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { LeadCrm } from '../../src/core/tipos';
import { filtrarLeadsDoKanban } from '../../src/painel/componentes/crm/modelo-crm';

// Leads de exemplo, com números fictícios.
function lead(id: string, nome: string, telefone: string | null, etiquetas: string[] = []): LeadCrm {
  return { id, nome, telefone, colunaId: 'S1', colunaNome: 'Novo', etiquetas, valor: null, atualizadoEm: null, url: null };
}

const LEADS = [
  lead('L1', 'Ana Exemplo', '5511987650001', ['quente']),
  lead('L2', 'José Âncora', '5521912340002'),
  lead('L3', 'Sem Telefone', null, ['Frio']),
];

describe('Filtro do Kanban', () => {
  it('busca vazia devolve todos', () => {
    assert.equal(filtrarLeadsDoKanban(LEADS, '   ').length, 3);
  });

  it('telefone digitado com formatação acha pelos dígitos', () => {
    assert.deepEqual(filtrarLeadsDoKanban(LEADS, '(11) 98765').map((l) => l.id), ['L1']);
    assert.deepEqual(filtrarLeadsDoKanban(LEADS, '91234-0002').map((l) => l.id), ['L2']);
  });

  it('nome sem acento e sem diferença de maiúsculas', () => {
    assert.deepEqual(filtrarLeadsDoKanban(LEADS, 'jose ancora').map((l) => l.id), ['L2']);
  });

  it('etiqueta acha; texto sem dígito não casa com telefone', () => {
    assert.deepEqual(filtrarLeadsDoKanban(LEADS, 'frio').map((l) => l.id), ['L3']);
    assert.deepEqual(filtrarLeadsDoKanban(LEADS, 'xyz').map((l) => l.id), []);
  });

  it('número completo acha o lead salvo com ou sem o 9 depois do DDD', () => {
    const salvos = [lead('A', 'Sem nove', '551187650001'), lead('B', 'Com nove', '5521912340002')];
    assert.deepEqual(filtrarLeadsDoKanban(salvos, '(11) 98765-0001').map((l) => l.id), ['A']);
    assert.deepEqual(filtrarLeadsDoKanban(salvos, '+55 21 1234-0002').map((l) => l.id), ['B']);
    assert.deepEqual(filtrarLeadsDoKanban(salvos, '11 9999-0001').map((l) => l.id), []);
  });

  it('poucos dígitos não casam com qualquer telefone (evita "1" achar todos)', () => {
    assert.deepEqual(filtrarLeadsDoKanban(LEADS, '1').map((l) => l.id), []);
  });
});
