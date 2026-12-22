import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ContaId, EstadoNaoLidas } from '../../src/core/tipos';
import { criarServicoNaoLidas, type DependenciasNaoLidas } from '../../src/desktop/nao-lidas';

interface TarefaAgendada {
  quando: number;
  tarefa: () => void;
  cancelada: boolean;
}

/** Relógio e agendador controlados pelo teste: o tempo só anda quando o teste manda. */
function relogioFalso() {
  let agora = 0;
  let pendentes: TarefaAgendada[] = [];
  return {
    agora: () => agora,
    agendar: (tarefa: () => void, ms: number) => {
      const item: TarefaAgendada = { quando: agora + ms, tarefa, cancelada: false };
      pendentes.push(item);
      return () => {
        item.cancelada = true;
      };
    },
    avancar(ms: number) {
      agora += ms;
      for (;;) {
        const proxima = pendentes
          .filter((item) => !item.cancelada && item.quando <= agora)
          .sort((a, b) => a.quando - b.quando)[0];
        if (proxima === undefined) {
          break;
        }
        proxima.cancelada = true;
        proxima.tarefa();
      }
      pendentes = pendentes.filter((item) => !item.cancelada);
    },
  };
}

interface OpcoesCenario {
  carenciaMs?: number;
  contaAtiva?: ContaId | null;
  desligadas?: ContaId[];
  preferenciasFalham?: boolean;
}

function criarCenario(opcoes: OpcoesCenario = {}) {
  const relogio = relogioFalso();
  const publicados: EstadoNaoLidas[] = [];
  const notificadas: ContaId[] = [];
  let ativa: ContaId | null = opcoes.contaAtiva ?? null;
  const dependencias: DependenciasNaoLidas = {
    publicar: (estado) => {
      publicados.push(estado);
    },
    contaAtivaId: () => ativa,
    notificacoesDesligadas: () => {
      if (opcoes.preferenciasFalham) {
        throw new Error('preferências indisponíveis');
      }
      return opcoes.desligadas ?? [];
    },
    notificar: (contaId) => {
      notificadas.push(contaId);
    },
    agora: relogio.agora,
    agendar: relogio.agendar,
    carenciaMs: opcoes.carenciaMs ?? 20000,
  };
  return {
    servico: criarServicoNaoLidas(dependencias),
    relogio,
    publicados,
    notificadas,
    definirAtiva(id: ContaId | null) {
      ativa = id;
    },
  };
}

describe('ServicoNaoLidas: contagem', () => {
  it('obter devolve o valor na hora, antes do debounce publicar', () => {
    const { servico, relogio, publicados } = criarCenario({ carenciaMs: 0 });
    servico.acompanharConta('a');
    relogio.avancar(300);
    servico.registrarTitulo('a', '(3) WhatsApp');
    assert.deepEqual(servico.obter(), { porConta: { a: 3 }, total: 3 });
    assert.equal(publicados.length, 1, 'só a conta nova foi publicada até aqui');
  });

  it('publica uma vez por rajada de mudanças, 300 ms depois da última', () => {
    const { servico, relogio, publicados } = criarCenario({ carenciaMs: 0 });
    servico.acompanharConta('a');
    relogio.avancar(300);
    assert.equal(publicados.length, 1);

    servico.registrarTitulo('a', '(1) WhatsApp');
    relogio.avancar(100);
    servico.registrarTitulo('a', '(2) WhatsApp');
    relogio.avancar(100);
    servico.registrarTitulo('a', '(3) WhatsApp');
    relogio.avancar(299);
    assert.equal(publicados.length, 1, 'ainda dentro da janela de 300 ms');

    relogio.avancar(1);
    assert.equal(publicados.length, 2);
    assert.deepEqual(publicados[1], { porConta: { a: 3 }, total: 3 });
  });

  it('usa o maior valor entre o título e a contagem da página', () => {
    const { servico, relogio } = criarCenario({ carenciaMs: 0 });
    servico.acompanharConta('a');
    servico.registrarTitulo('a', '(2) WhatsApp');
    servico.registrarContagemDaPagina('a', 5);
    relogio.avancar(300);
    assert.equal(servico.obter().porConta.a, 5);

    servico.registrarContagemDaPagina('a', 1);
    assert.equal(servico.obter().porConta.a, 2);
  });

  it('soma as contas no total', () => {
    const { servico } = criarCenario({ carenciaMs: 0 });
    servico.acompanharConta('a');
    servico.acompanharConta('b');
    servico.registrarTitulo('a', '(2) WhatsApp');
    servico.registrarContagemDaPagina('b', 4);
    assert.deepEqual(servico.obter(), { porConta: { a: 2, b: 4 }, total: 6 });
  });

  it('ignora conta desconhecida e valor de página inválido', () => {
    const { servico } = criarCenario({ carenciaMs: 0 });
    servico.acompanharConta('a');
    servico.registrarTitulo('x', '(9) WhatsApp');
    servico.registrarContagemDaPagina('x', 9);
    servico.registrarContagemDaPagina('a', -1);
    servico.registrarContagemDaPagina('a', 1.5);
    servico.registrarContagemDaPagina('a', Number.NaN);
    assert.deepEqual(servico.obter(), { porConta: { a: 0 }, total: 0 });
  });

  it('não publica de novo quando o valor não muda', () => {
    const { servico, relogio, publicados } = criarCenario({ carenciaMs: 0 });
    servico.acompanharConta('a');
    servico.registrarTitulo('a', '(2) WhatsApp');
    relogio.avancar(300);
    assert.equal(publicados.length, 1, 'a conta nova e o título entram na mesma janela de 300 ms');

    servico.registrarTitulo('a', '(2) WhatsApp');
    servico.registrarContagemDaPagina('a', 0);
    relogio.avancar(300);
    assert.equal(publicados.length, 1, 'valor igual não agenda nova publicação');
  });

  it('tira do total a conta que saiu da lista e publica', () => {
    const { servico, relogio, publicados } = criarCenario({ carenciaMs: 0 });
    servico.acompanharConta('a');
    servico.registrarTitulo('a', '(4) WhatsApp');
    relogio.avancar(300);
    assert.equal(servico.obter().total, 4);

    servico.sincronizarContas([]);
    relogio.avancar(300);
    assert.deepEqual(publicados[publicados.length - 1], { porConta: {}, total: 0 });
  });
});

describe('ServicoNaoLidas: notificação', () => {
  it('notifica uma vez para cada aumento em conta de segundo plano', () => {
    const { servico, relogio, notificadas } = criarCenario({ carenciaMs: 0 });
    servico.acompanharConta('a');
    servico.acompanharConta('b');
    relogio.avancar(300);
    assert.deepEqual(notificadas, []);

    servico.registrarTitulo('a', '(1) WhatsApp');
    relogio.avancar(300);
    assert.deepEqual(notificadas, ['a']);

    servico.registrarTitulo('a', '(1) WhatsApp');
    relogio.avancar(300);
    assert.deepEqual(notificadas, ['a'], 'o mesmo valor não repete a notificação');

    servico.registrarTitulo('a', '(2) WhatsApp');
    relogio.avancar(300);
    assert.deepEqual(notificadas, ['a', 'a'], 'um aumento novo gera uma notificação nova');
  });

  it('não notifica a conta aberta na tela e volta a notificar quando ela sai', () => {
    const { servico, relogio, notificadas, definirAtiva } = criarCenario({ carenciaMs: 0, contaAtiva: 'a' });
    servico.acompanharConta('a');
    relogio.avancar(300);
    servico.registrarTitulo('a', '(1) WhatsApp');
    relogio.avancar(300);
    assert.deepEqual(notificadas, []);

    definirAtiva(null);
    servico.registrarTitulo('a', '(2) WhatsApp');
    relogio.avancar(300);
    assert.deepEqual(notificadas, ['a']);
  });

  it('não notifica conta com a notificação desligada', () => {
    const { servico, relogio, notificadas } = criarCenario({ carenciaMs: 0, desligadas: ['a'] });
    servico.acompanharConta('a');
    servico.acompanharConta('b');
    relogio.avancar(300);
    servico.registrarTitulo('a', '(1) WhatsApp');
    servico.registrarTitulo('b', '(1) WhatsApp');
    relogio.avancar(300);
    assert.deepEqual(notificadas, ['b']);
  });

  it('não avisa mensagens antigas durante a carência de abertura, e avisa depois', () => {
    const { servico, relogio, notificadas } = criarCenario({ carenciaMs: 20000 });
    servico.acompanharConta('a');
    relogio.avancar(300);
    servico.registrarTitulo('a', '(4) WhatsApp');
    relogio.avancar(300);
    assert.deepEqual(notificadas, [], 'dentro da carência, o valor só é acertado');

    relogio.avancar(20000);
    servico.registrarTitulo('a', '(5) WhatsApp');
    relogio.avancar(300);
    assert.deepEqual(notificadas, ['a']);
  });

  it('notifica mesmo quando as preferências não podem ser lidas', () => {
    const { servico, relogio, notificadas } = criarCenario({ carenciaMs: 0, preferenciasFalham: true });
    servico.acompanharConta('a');
    relogio.avancar(300);
    servico.registrarTitulo('a', '(1) WhatsApp');
    relogio.avancar(300);
    assert.deepEqual(notificadas, ['a']);
  });

  it('não notifica a saída de uma conta da lista', () => {
    const { servico, relogio, notificadas } = criarCenario({ carenciaMs: 0 });
    servico.acompanharConta('a');
    servico.registrarTitulo('a', '(3) WhatsApp');
    relogio.avancar(300);
    notificadas.length = 0;
    servico.sincronizarContas([]);
    relogio.avancar(300);
    assert.deepEqual(notificadas, []);
  });
});
