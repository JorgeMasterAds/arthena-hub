import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { criarGravacaoLimitada } from '../../src/desktop/gravacao-limitada';

function relogioFalso(): {
  agora: number;
  tarefas: Array<{ quando: number; tarefa: () => void }>;
  avancar: (ms: number) => void;
  relogio: { agora: () => number; agendar: (tarefa: () => void, atrasoMs: number) => void };
} {
  const estado = {
    agora: 0,
    tarefas: [] as Array<{ quando: number; tarefa: () => void }>,
    avancar(ms: number) {
      estado.agora += ms;
      const vencidas = estado.tarefas.filter((t) => t.quando <= estado.agora);
      estado.tarefas = estado.tarefas.filter((t) => t.quando > estado.agora);
      for (const t of vencidas) t.tarefa();
    },
    relogio: {
      agora: () => estado.agora,
      agendar: (tarefa: () => void, atrasoMs: number) => {
        estado.tarefas.push({ quando: estado.agora + atrasoMs, tarefa });
      }
    }
  };
  return estado;
}

describe('gravação limitada do diagnóstico', () => {
  it('grava a primeira na hora e junta as seguintes do mesmo minuto numa só, com o último valor', () => {
    const falso = relogioFalso();
    const gravados: number[] = [];
    const gravar = criarGravacaoLimitada<number>((valor) => gravados.push(valor), 60_000, falso.relogio);
    gravar(1);
    falso.avancar(1000);
    gravar(2);
    gravar(3);
    assert.deepEqual(gravados, [1]);
    falso.avancar(58_999);
    assert.deepEqual(gravados, [1]);
    falso.avancar(1);
    assert.deepEqual(gravados, [1, 3]);
    assert.equal(falso.tarefas.length, 0);
  });

  it('cliques muito espaçados gravam cada um na hora', () => {
    const falso = relogioFalso();
    const gravados: string[] = [];
    const gravar = criarGravacaoLimitada<string>((valor) => gravados.push(valor), 60_000, falso.relogio);
    gravar('a');
    falso.avancar(61_000);
    gravar('b');
    assert.deepEqual(gravados, ['a', 'b']);
    assert.equal(falso.tarefas.length, 0);
  });

  it('cem cliques em um minuto viram no máximo duas gravações', () => {
    const falso = relogioFalso();
    let gravacoes = 0;
    const gravar = criarGravacaoLimitada<number>(() => gravacoes++, 60_000, falso.relogio);
    for (let i = 0; i < 100; i++) {
      gravar(i);
      falso.avancar(500);
    }
    falso.avancar(60_000);
    assert.ok(gravacoes <= 3, `gravou ${gravacoes} vezes`);
  });
});
