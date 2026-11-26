import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizarTarefas } from '../../src/core/crm';

describe('normalizarTarefas', () => {
  it('lê as tarefas do Nexus: título, prazo só com a data, prioridade, coluna e atraso', () => {
    const resposta = {
      tasks: [
        { id: 't1', title: 'Retornar', priority: 'alta', due_date: '2026-10-20T15:00:00+00:00', column_name: 'A fazer', overdue: true },
        { id: 't2', title: 'Sem prazo', priority: 'estranha', due_date: null, column_name: null },
      ],
      count: 2,
    };
    assert.deepEqual(normalizarTarefas(resposta), [
      { id: 't1', titulo: 'Retornar', prazo: '2026-10-20', prioridade: 'alta', coluna: 'A fazer', atrasada: true },
      { id: 't2', titulo: 'Sem prazo', prazo: null, prioridade: 'normal', coluna: null, atrasada: false },
    ]);
  });

  it('descarta item sem id ou título e aceita resposta vazia ou inválida', () => {
    assert.deepEqual(normalizarTarefas({ tasks: [{ title: 'sem id' }, { id: 'x' }, 7] }), []);
    assert.deepEqual(normalizarTarefas(null), []);
    assert.deepEqual(normalizarTarefas({ tasks: [] }), []);
  });
});
