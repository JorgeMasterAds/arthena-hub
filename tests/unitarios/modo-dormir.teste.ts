import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, describe, it, mock } from 'node:test';
import {
  MINUTOS_PARA_DORMIR_PADRAO,
  OPCOES_MINUTOS_PARA_DORMIR,
  deveDormir,
  migrarMinutosParaDormir,
  minutosParaDormirValido,
  rotuloMinutosParaDormir,
  type EntradaDeveDormir,
} from '../../src/core/modo-dormir';
import { ErroApp } from '../../src/core/erros';
import type { ContaId } from '../../src/core/tipos';
import { criarServicoPreferencias } from '../../src/desktop/preferencias-servico';
import { iniciarModoDormir, type ContasDoModoDormir } from '../../src/desktop/modo-dormir';

const CONTA = 'c0123456789ab';
const OUTRA = 'c0123456789cd';
const MINUTO = 60_000;
const AGORA = 1_800_000_000_000;

/** Entrada padrão: conta fora da tela, parada há 11 minutos, com o tempo de 10 minutos. */
function entrada(mudancas: Partial<EntradaDeveDormir> = {}): EntradaDeveDormir {
  return {
    contaId: CONTA,
    ultimaAtividade: AGORA - 11 * MINUTO,
    agora: AGORA,
    minutosParaDormir: 10,
    contaAtivaId: OUTRA,
    nuncaDormir: false,
    ...mudancas,
  };
}

describe('modo dormir: regra deveDormir', () => {
  it('conta fora da tela, parada além do tempo, dorme', () => {
    assert.equal(deveDormir(entrada()), true);
  });

  it('dorme exatamente no limite do tempo', () => {
    assert.equal(deveDormir(entrada({ ultimaAtividade: AGORA - 10 * MINUTO })), true);
  });

  it('não dorme antes do tempo', () => {
    assert.equal(deveDormir(entrada({ ultimaAtividade: AGORA - 10 * MINUTO + 1 })), false);
    assert.equal(deveDormir(entrada({ ultimaAtividade: AGORA })), false);
  });

  it('a conta na tela nunca dorme', () => {
    assert.equal(deveDormir(entrada({ contaAtivaId: CONTA, ultimaAtividade: AGORA - 999 * MINUTO })), false);
  });

  it('sem conta na tela, a conta parada dorme', () => {
    assert.equal(deveDormir(entrada({ contaAtivaId: null })), true);
  });

  it('"Nunca dormir" impede a conta de dormir', () => {
    assert.equal(deveDormir(entrada({ nuncaDormir: true, ultimaAtividade: AGORA - 999 * MINUTO })), false);
  });

  it('modo dormir desligado (0) não faz nenhuma conta dormir', () => {
    assert.equal(deveDormir(entrada({ minutosParaDormir: 0, ultimaAtividade: 0 })), false);
    assert.equal(deveDormir(entrada({ minutosParaDormir: -5 })), false);
  });

  it('valores inválidos nunca fazem a conta dormir', () => {
    assert.equal(deveDormir(entrada({ minutosParaDormir: Number.NaN })), false);
    assert.equal(deveDormir(entrada({ minutosParaDormir: Number.POSITIVE_INFINITY })), false);
    assert.equal(deveDormir(entrada({ ultimaAtividade: Number.NaN })), false);
    assert.equal(deveDormir(entrada({ agora: Number.NaN })), false);
  });

  it('respeita outros tempos (5 min e 1 hora)', () => {
    assert.equal(deveDormir(entrada({ minutosParaDormir: 5, ultimaAtividade: AGORA - 6 * MINUTO })), true);
    assert.equal(deveDormir(entrada({ minutosParaDormir: 60, ultimaAtividade: AGORA - 59 * MINUTO })), false);
    assert.equal(deveDormir(entrada({ minutosParaDormir: 60, ultimaAtividade: AGORA - 60 * MINUTO })), true);
  });
});

describe('modo dormir: opções da tela', () => {
  it('padrão de 2 horas, entre as opções, e Desligado é 0', () => {
    assert.equal(MINUTOS_PARA_DORMIR_PADRAO, 120);
    assert.ok(OPCOES_MINUTOS_PARA_DORMIR.includes(MINUTOS_PARA_DORMIR_PADRAO));
    assert.ok(OPCOES_MINUTOS_PARA_DORMIR.includes(0));
    assert.deepEqual([...OPCOES_MINUTOS_PARA_DORMIR], [0, 30, 60, 120, 240, 480]);
  });

  it('só aceita as opções da tela', () => {
    for (const minutos of OPCOES_MINUTOS_PARA_DORMIR) assert.equal(minutosParaDormirValido(minutos), true);
    assert.equal(minutosParaDormirValido(7), false);
    assert.equal(minutosParaDormirValido(-1), false);
    assert.equal(minutosParaDormirValido('10'), false);
    assert.equal(minutosParaDormirValido(null), false);
  });

  it('rótulos simples', () => {
    assert.equal(rotuloMinutosParaDormir(0), 'Desligado');
    assert.equal(rotuloMinutosParaDormir(30), '30 min');
    assert.equal(rotuloMinutosParaDormir(60), '1 h');
    assert.equal(rotuloMinutosParaDormir(120), '2 h');
    assert.equal(rotuloMinutosParaDormir(480), '8 h');
  });

  it('migração: 10 (padrão antigo) vira 120; 5 e 15 viram 30; opção válida fica; resto é ignorado', () => {
    assert.equal(migrarMinutosParaDormir(10), 120);
    assert.equal(migrarMinutosParaDormir(5), 30);
    assert.equal(migrarMinutosParaDormir(15), 30);
    assert.equal(migrarMinutosParaDormir(60), 60);
    assert.equal(migrarMinutosParaDormir(0), 0);
    assert.equal(migrarMinutosParaDormir(7), null);
    assert.equal(migrarMinutosParaDormir('10'), null);
  });
});

/** Janelas de mentira: guarda quem está acordado e quem foi posto para dormir. */
function contasFalsas(dados: {
  ativa: ContaId | null;
  atividades: Record<ContaId, number>;
  tocando?: ContaId[];
}): ContasDoModoDormir & { dormiram: ContaId[] } {
  const acordadas = new Set(Object.keys(dados.atividades));
  const dormiram: ContaId[] = [];
  return {
    dormiram,
    contaAtivaId: () => dados.ativa,
    contasAcordadas: () => [...acordadas],
    ultimaAtividadeDaConta: (id) => dados.atividades[id] ?? null,
    contaTocandoSom: (id) => (dados.tocando ?? []).includes(id),
    dormirConta: (id) => {
      acordadas.delete(id);
      dormiram.push(id);
      return true;
    },
  };
}

describe('modo dormir: motor do processo principal', () => {
  afterEach(() => mock.timers.reset());

  it('a cada volta faz dormir só a conta parada fora da tela', () => {
    mock.timers.enable({ apis: ['setInterval'] });
    const contas = contasFalsas({
      ativa: CONTA,
      atividades: { [CONTA]: AGORA - 99 * MINUTO, [OUTRA]: AGORA - 11 * MINUTO },
    });
    const parar = iniciarModoDormir({
      contas,
      preferencias: () => ({ minutosParaDormir: 10, nuncaDormir: [] }),
      intervaloMs: 1000,
      agora: () => AGORA,
    });
    assert.deepEqual(contas.dormiram, []);
    mock.timers.tick(1000);
    assert.deepEqual(contas.dormiram, [OUTRA]);
    mock.timers.tick(1000);
    assert.deepEqual(contas.dormiram, [OUTRA]);
    parar();
  });

  it('lê as preferências a cada volta: Desligado e "Nunca dormir" são respeitados', () => {
    mock.timers.enable({ apis: ['setInterval'] });
    const contas = contasFalsas({ ativa: null, atividades: { [CONTA]: 0, [OUTRA]: 0 } });
    let preferencias = { minutosParaDormir: 0, nuncaDormir: [CONTA] };
    const parar = iniciarModoDormir({ contas, preferencias: () => preferencias, intervaloMs: 1000, agora: () => AGORA });
    mock.timers.tick(1000);
    assert.deepEqual(contas.dormiram, []);
    preferencias = { minutosParaDormir: 10, nuncaDormir: [CONTA] };
    mock.timers.tick(1000);
    assert.deepEqual(contas.dormiram, [OUTRA]);
    parar();
  });

  it('conta tocando som (mensagem de voz) espera a próxima volta', () => {
    mock.timers.enable({ apis: ['setInterval'] });
    const tocando: ContaId[] = [OUTRA];
    const contas = contasFalsas({ ativa: CONTA, atividades: { [OUTRA]: 0 }, tocando });
    const parar = iniciarModoDormir({
      contas,
      preferencias: () => ({ minutosParaDormir: 10, nuncaDormir: [] }),
      intervaloMs: 1000,
      agora: () => AGORA,
    });
    mock.timers.tick(1000);
    assert.deepEqual(contas.dormiram, []);
    tocando.length = 0;
    mock.timers.tick(1000);
    assert.deepEqual(contas.dormiram, [OUTRA]);
    parar();
  });

  it('parar o motor encerra as voltas', () => {
    mock.timers.enable({ apis: ['setInterval'] });
    const contas = contasFalsas({ ativa: null, atividades: { [OUTRA]: 0 } });
    const parar = iniciarModoDormir({
      contas,
      preferencias: () => ({ minutosParaDormir: 10, nuncaDormir: [] }),
      intervaloMs: 1000,
      agora: () => AGORA,
    });
    parar();
    mock.timers.tick(5000);
    assert.deepEqual(contas.dormiram, []);
  });
});

const pastas: string[] = [];
after(() => {
  for (const pasta of pastas) rmSync(pasta, { recursive: true, force: true });
});

function servicoNovo(conteudo?: string) {
  const pasta = mkdtempSync(join(tmpdir(), 'arthena-dormir-'));
  pastas.push(pasta);
  if (conteudo !== undefined) {
    mkdirSync(join(pasta, 'dados'), { recursive: true });
    writeFileSync(join(pasta, 'dados', 'preferencias.json'), conteudo, 'utf8');
  }
  return {
    pasta,
    servico: criarServicoPreferencias({
      caminhos: { usuario: pasta, dados: join(pasta, 'dados'), audios: join(pasta, 'audios') },
    }),
  };
}

describe('modo dormir: preferências guardadas', () => {
  it('padrão: 2 horas e nenhuma conta com "Nunca dormir"', () => {
    const { servico } = servicoNovo();
    assert.equal(servico.obter().minutosParaDormir, 120);
    assert.deepEqual(servico.obter().nuncaDormir, []);
  });

  it('grava o tempo e o "Nunca dormir" e lê de novo depois de reabrir', () => {
    const { pasta, servico } = servicoNovo();
    servico.salvar({ minutosParaDormir: 0, nuncaDormir: [CONTA, CONTA] });
    const reaberto = criarServicoPreferencias({
      caminhos: { usuario: pasta, dados: join(pasta, 'dados'), audios: join(pasta, 'audios') },
    });
    assert.equal(reaberto.obter().minutosParaDormir, 0);
    assert.deepEqual(reaberto.obter().nuncaDormir, [CONTA]);
  });

  it('recusa tempo fora das opções e conta inválida', () => {
    const { servico } = servicoNovo();
    const codigo = (acao: () => unknown): string | null => {
      try {
        acao();
        return null;
      } catch (erro) {
        return erro instanceof ErroApp ? erro.codigo : null;
      }
    };
    assert.equal(codigo(() => servico.salvar({ minutosParaDormir: 7 })), 'DADOS_INVALIDOS');
    assert.equal(codigo(() => servico.salvar({ nuncaDormir: ['x'] as ContaId[] })), 'DADOS_INVALIDOS');
    assert.equal(servico.obter().minutosParaDormir, 120);
  });

  it('arquivo antigo, sem os campos novos, usa os padrões; valor estranho volta ao padrão', () => {
    assert.equal(servicoNovo('{"painelADireita":true}').servico.obter().minutosParaDormir, 120);
    const estranho = servicoNovo(`{"minutosParaDormir":7,"nuncaDormir":["${OUTRA}","x"]}`).servico.obter();
    assert.equal(estranho.minutosParaDormir, 120);
    assert.equal(servicoNovo('{"minutosParaDormir":10}').servico.obter().minutosParaDormir, 120);
    assert.equal(servicoNovo('{"minutosParaDormir":15}').servico.obter().minutosParaDormir, 30);
    assert.equal(servicoNovo('{"minutosParaDormir":60}').servico.obter().minutosParaDormir, 60);
    assert.deepEqual(estranho.nuncaDormir, [OUTRA]);
  });
});
