import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import type { EstadoSemResposta } from '../../src/core/tipos';
import {
  criarServicoSemResposta,
  INTERVALO_REAVALIACAO_MS,
  validarPedidoAbrirSemResposta,
} from '../../src/desktop/sem-resposta-servico';

const HORA = 60 * 60 * 1000;
/** Momento em que as conversas da lista foram enviadas pela última mensagem do contato. */
const T0 = new Date(2026, 10, 11, 10, 0).getTime();

/** Conversa como a página envia. Telefone nulo quando a conversa não tem número visível. */
function conversa(nome: string, quandoMs: number, telefone: string | null = '5511987654321') {
  return { nome, telefone, rotuloHora: '10:00', quandoMs };
}

/** Relógio, agendador e publicação controlados pelo teste: o tempo só anda quando o teste manda. */
function cenario() {
  const relogio = { agora: T0 };
  const publicados: EstadoSemResposta[] = [];
  const agendadas: Array<{ tarefa: () => void; intervaloMs: number }> = [];
  let cancelamentos = 0;
  const servico = criarServicoSemResposta({
    publicar: (estado) => {
      publicados.push(estado);
    },
    agora: () => relogio.agora,
    agendarRepeticao: (tarefa, intervaloMs) => {
      agendadas.push({ tarefa, intervaloMs });
      return () => {
        cancelamentos += 1;
      };
    },
  });
  return { relogio, servico, publicados, agendadas, cancelamentos: () => cancelamentos };
}

describe('criarServicoSemResposta: publicação', () => {
  it('reavalia a cada 60 segundos', () => {
    const { agendadas } = cenario();
    assert.equal(INTERVALO_REAVALIACAO_MS, 60_000);
    assert.equal(agendadas.length, 1);
    assert.equal(agendadas[0].intervaloMs, 60_000);
  });

  it('publica quando a lista muda e não publica de novo a mesma lista', () => {
    const { relogio, servico, publicados } = cenario();
    relogio.agora = T0 + 3 * HORA;
    assert.equal(servico.registrar('conta-1', { itens: [conversa('Ana', T0)] }), true);
    assert.equal(publicados.length, 1);
    assert.deepEqual(publicados[0].itens.map((item) => item.nome), ['Ana']);
    assert.equal(publicados[0].itens[0].contaId, 'conta-1');

    servico.registrar('conta-1', { itens: [conversa('Ana', T0)] });
    assert.equal(publicados.length, 1);
  });

  it('conversa que ainda não passou de 2 horas não é publicada', () => {
    const { relogio, servico, publicados } = cenario();
    relogio.agora = T0 + HORA;
    servico.registrar('conta-1', { itens: [conversa('Ana', T0)] });
    assert.equal(publicados.length, 0);
    assert.deepEqual(servico.obter().itens, []);
  });

  it('reavalia com o relógio: a conversa entra quando completa 2 horas, sem nova leitura da página', () => {
    const { relogio, servico, publicados, agendadas } = cenario();
    relogio.agora = T0 + HORA;
    servico.registrar('conta-1', { itens: [conversa('Ana', T0)] });
    relogio.agora = T0 + 2 * HORA;
    agendadas[0].tarefa();
    assert.equal(publicados.length, 1);
    assert.deepEqual(publicados[0].itens.map((item) => item.nome), ['Ana']);
  });

  it('reavaliação sem mudança não publica de novo', () => {
    const { relogio, servico, publicados, agendadas } = cenario();
    relogio.agora = T0 + 3 * HORA;
    servico.registrar('conta-1', { itens: [conversa('Ana', T0)] });
    assert.equal(publicados.length, 1);
    agendadas[0].tarefa();
    assert.equal(publicados.length, 1);
  });
});

describe('criarServicoSemResposta: contas', () => {
  it('junta as contas e ordena da mais antiga para a mais nova', () => {
    const { relogio, servico } = cenario();
    relogio.agora = T0 + 5 * HORA;
    servico.registrar('conta-1', { itens: [conversa('Ana', T0 + HORA)] });
    servico.registrar('conta-2', { itens: [conversa('Bia', T0)] });
    assert.deepEqual(
      servico.obter().itens.map((item) => [item.contaId, item.nome]),
      [
        ['conta-2', 'Bia'],
        ['conta-1', 'Ana'],
      ],
    );
  });

  it('nova leitura substitui a anterior da mesma conta', () => {
    const { relogio, servico } = cenario();
    relogio.agora = T0 + 5 * HORA;
    servico.registrar('conta-1', { itens: [conversa('Ana', T0), conversa('Bia', T0)] });
    servico.registrar('conta-1', { itens: [conversa('Carla', T0)] });
    assert.deepEqual(servico.obter().itens.map((item) => item.nome), ['Carla']);
  });

  it('descarta a conta que sumiu da lista e publica sem ela', () => {
    const { relogio, servico, publicados } = cenario();
    relogio.agora = T0 + 5 * HORA;
    servico.registrar('conta-1', { itens: [conversa('Ana', T0)] });
    servico.registrar('conta-2', { itens: [conversa('Bia', T0)] });
    servico.sincronizarContas(['conta-1']);
    assert.deepEqual(servico.obter().itens.map((item) => item.nome), ['Ana']);
    assert.deepEqual(publicados.at(-1)?.itens.map((item) => item.nome), ['Ana']);
  });
});

describe('criarServicoSemResposta: dados', () => {
  it('guarda só nome, telefone, hora e momento: texto de mensagem nunca fica guardado', () => {
    const { relogio, servico } = cenario();
    relogio.agora = T0 + 5 * HORA;
    servico.registrar('conta-1', { itens: [{ ...conversa('Ana', T0), texto: 'Oi, tudo bem?' }] });
    const item = servico.obter().itens[0];
    assert.equal('texto' in item, false);
    assert.deepEqual(Object.keys(item).sort(), ['contaId', 'nome', 'quandoMs', 'rotuloHora', 'telefone']);
  });

  it('rejeita leitura fora do formato e não muda o estado', () => {
    const { relogio, servico } = cenario();
    relogio.agora = T0 + 5 * HORA;
    servico.registrar('conta-1', { itens: [conversa('Ana', T0)] });
    const antes = servico.obter();
    const invalidas: unknown[] = [
      null,
      'texto',
      {},
      { itens: 'não é lista' },
      { itens: [conversa('', T0)] },
      { itens: [conversa('x'.repeat(201), T0)] },
      { itens: [conversa('Ana', T0, 'abc')] },
      { itens: [conversa('Ana', T0, '+55 11 98765-4321')] },
      { itens: [{ nome: 'Ana', rotuloHora: '10:00', quandoMs: T0 }] },
      { itens: [{ ...conversa('Ana', Number.NaN) }] },
      { itens: [{ ...conversa('Ana', T0), rotuloHora: '' }] },
      { itens: [{ ...conversa('Ana', T0), rotuloHora: 'x'.repeat(21) }] },
      { itens: Array.from({ length: 501 }, () => conversa('Ana', T0)) },
    ];
    for (const dados of invalidas) {
      assert.equal(servico.registrar('conta-2', dados), false, JSON.stringify(dados));
    }
    assert.deepEqual(servico.obter(), antes);
  });

  it('aceita até 500 conversas numa leitura', () => {
    const { relogio, servico } = cenario();
    relogio.agora = T0 + 5 * HORA;
    const itens = Array.from({ length: 500 }, (_, indice) => conversa(`Contato ${indice}`, T0));
    assert.equal(servico.registrar('conta-1', { itens }), true);
    assert.equal(servico.obter().itens.length, 500);
  });

  it('não grava em disco: nenhuma escrita de arquivo ao registrar, sincronizar e reavaliar', (t) => {
    const escritas: string[] = [];
    for (const metodo of ['writeFileSync', 'appendFileSync', 'mkdirSync', 'renameSync'] as const) {
      t.mock.method(fs, metodo, () => {
        escritas.push(metodo);
        throw new Error('gravação não permitida no teste');
      });
    }
    const { relogio, servico, agendadas } = cenario();
    relogio.agora = T0 + 5 * HORA;
    servico.registrar('conta-1', { itens: [conversa('Ana', T0)] });
    agendadas[0].tarefa();
    servico.sincronizarContas([]);
    assert.deepEqual(escritas, []);
  });

  it('parar cancela a reavaliação periódica', () => {
    const { servico, cancelamentos } = cenario();
    servico.parar();
    assert.equal(cancelamentos(), 1);
  });
});

describe('validarPedidoAbrirSemResposta', () => {
  it('aceita nome com telefone de dígitos, ou com telefone nulo', () => {
    assert.deepEqual(validarPedidoAbrirSemResposta({ nome: 'Ana', telefone: '5511987654321' }), {
      nome: 'Ana',
      telefone: '5511987654321',
    });
    assert.deepEqual(validarPedidoAbrirSemResposta({ nome: 'Bia', telefone: null }), { nome: 'Bia', telefone: null });
  });

  it('recusa nome vazio, nome longo, telefone que não é só dígitos e pedido sem nome', () => {
    assert.equal(validarPedidoAbrirSemResposta({ nome: '', telefone: null }), null);
    assert.equal(validarPedidoAbrirSemResposta({ nome: 'x'.repeat(201), telefone: null }), null);
    assert.equal(validarPedidoAbrirSemResposta({ nome: 'Ana', telefone: '+55 11 98765-4321' }), null);
    assert.equal(validarPedidoAbrirSemResposta({ telefone: null }), null);
  });
});
