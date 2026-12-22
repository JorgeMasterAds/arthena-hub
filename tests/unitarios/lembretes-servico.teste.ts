import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { ErroApp } from '../../src/core/erros';
import type { Lembrete } from '../../src/core/tipos';
import type { Caminhos } from '../../src/desktop/caminhos';
import {
  INTERVALO_VERIFICACAO_MS,
  type ServicoLembretes,
  criarServicoLembretes,
} from '../../src/desktop/lembretes-servico';

const CONTA = 'c0123456789ab';
const OUTRA_CONTA = 'c0123456789cd';
const HORA = Date.parse('2026-10-13T12:00:00.000Z');
const MINUTO = 60_000;
const HORA_MS = 60 * MINUTO;

interface Agendamento {
  passo: () => void;
  intervaloMs: number;
  cancelado: boolean;
}

interface Ambiente {
  pasta: string;
  relogio: { agora: number };
  avisos: Lembrete[];
  agendamentos: Agendamento[];
  servico: ServicoLembretes;
  /** Cria outro serviço sobre a mesma pasta, como se o app tivesse sido fechado e aberto de novo. */
  reabrir(): ServicoLembretes;
}

const pastas: string[] = [];

after(async () => {
  for (const pasta of pastas) {
    await rm(pasta, { recursive: true, force: true });
  }
});

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function caminhosDe(pasta: string): Caminhos {
  return { usuario: pasta, dados: join(pasta, 'dados'), audios: join(pasta, 'audios') };
}

function erroDe(codigo: string) {
  return (erro: unknown): boolean => erro instanceof ErroApp && erro.codigo === codigo;
}

async function novoAmbiente(): Promise<Ambiente> {
  const pasta = await mkdtemp(join(tmpdir(), 'arthena-lembretes-'));
  pastas.push(pasta);
  const relogio = { agora: HORA };
  const avisos: Lembrete[] = [];
  const agendamentos: Agendamento[] = [];
  const montar = (): ServicoLembretes =>
    criarServicoLembretes({
      caminhos: caminhosDe(pasta),
      relogio: () => relogio.agora,
      notificar: (lembrete) => {
        avisos.push(lembrete);
      },
      agendar: (passo, intervaloMs) => {
        const agendamento: Agendamento = { passo, intervaloMs, cancelado: false };
        agendamentos.push(agendamento);
        return () => {
          agendamento.cancelado = true;
        };
      },
    });
  return { pasta, relogio, avisos, agendamentos, servico: montar(), reabrir: montar };
}

/** Espera uma condição que muda em outro ciclo do event loop (o aviso sai numa passada assíncrona). */
async function esperarAte(condicao: () => boolean, limiteMs = 2000): Promise<void> {
  const inicio = Date.now();
  while (!condicao()) {
    if (Date.now() - inicio > limiteMs) {
      throw new Error('A condição não aconteceu a tempo.');
    }
    await new Promise((resolver) => setTimeout(resolver, 5));
  }
}

describe('criar', () => {
  it('cria com id, data normalizada em UTC, criadoEm e sem conclusão', async () => {
    const { servico, relogio } = await novoAmbiente();
    const criado = await servico.criar({
      contaId: CONTA,
      contato: ' Maria ',
      quando: '2026-10-13T10:30:00-03:00',
      motivo: 'Retornar o orçamento',
    });
    assert.equal(typeof criado.id, 'string');
    assert.ok(criado.id.length > 0);
    assert.equal(criado.contato, 'Maria');
    assert.equal(criado.quando, '2026-10-13T13:30:00.000Z');
    assert.equal(criado.criadoEm, iso(relogio.agora));
    assert.equal(criado.concluidoEm, null);
    assert.equal('disparadoEm' in criado, false, 'o campo interno de aviso não sai do serviço');
  });

  it('recusa contato vazio e não grava nada', async () => {
    const { servico } = await novoAmbiente();
    await assert.rejects(
      servico.criar({ contaId: CONTA, contato: '   ', quando: iso(HORA + HORA_MS), motivo: 'x' }),
      erroDe('CONTATO_OBRIGATORIO'),
    );
    assert.deepEqual(await servico.listar(), []);
  });

  it('recusa motivo vazio e motivo acima de 280 caracteres', async () => {
    const { servico } = await novoAmbiente();
    await assert.rejects(
      servico.criar({ contaId: CONTA, contato: 'Ana', quando: iso(HORA + HORA_MS), motivo: '' }),
      erroDe('MOTIVO_OBRIGATORIO'),
    );
    await assert.rejects(
      servico.criar({ contaId: CONTA, contato: 'Ana', quando: iso(HORA + HORA_MS), motivo: 'a'.repeat(281) }),
      erroDe('MOTIVO_INVALIDO'),
    );
  });

  it('recusa data que não é ISO 8601', async () => {
    const { servico } = await novoAmbiente();
    await assert.rejects(
      servico.criar({ contaId: CONTA, contato: 'Ana', quando: '13/10/2026 10:00', motivo: 'x' }),
      erroDe('DATA_INVALIDA'),
    );
  });

  it('recusa conta com id fora do padrão', async () => {
    const { servico } = await novoAmbiente();
    await assert.rejects(
      servico.criar({ contaId: 'conta-x', contato: 'Ana', quando: iso(HORA + HORA_MS), motivo: 'x' }),
      erroDe('CONTA_NAO_ENCONTRADA'),
    );
  });
});

describe('listar', () => {
  it('ordena pela data do retorno e filtra por conta', async () => {
    const { servico } = await novoAmbiente();
    await servico.criar({ contaId: CONTA, contato: 'Tarde', quando: iso(HORA + 3 * HORA_MS), motivo: 'x' });
    await servico.criar({ contaId: OUTRA_CONTA, contato: 'Cedo', quando: iso(HORA + HORA_MS), motivo: 'x' });
    await servico.criar({ contaId: CONTA, contato: 'Meio', quando: iso(HORA + 2 * HORA_MS), motivo: 'x' });

    assert.deepEqual(
      (await servico.listar()).map((item) => item.contato),
      ['Cedo', 'Meio', 'Tarde'],
    );
    assert.deepEqual(
      (await servico.listar(CONTA)).map((item) => item.contato),
      ['Meio', 'Tarde'],
    );
  });

  it('ignora entradas com formato errado no arquivo (editado à mão ou corrompido na parte)', async () => {
    const { servico, pasta } = await novoAmbiente();
    await mkdir(join(pasta, 'dados'), { recursive: true });
    await writeFile(join(pasta, 'dados', 'lembretes.json'), JSON.stringify([{ id: 1 }, 'lixo', null]), 'utf8');
    assert.deepEqual(await servico.listar(), []);
  });
});

describe('concluir e excluir', () => {
  it('concluir marca a data e concluir de novo mantém a primeira data', async () => {
    const { servico, relogio } = await novoAmbiente();
    const criado = await servico.criar({ contaId: CONTA, contato: 'Ana', quando: iso(HORA + HORA_MS), motivo: 'x' });
    relogio.agora += 1000;
    const primeira = await servico.concluir(criado.id);
    relogio.agora += 5000;
    const segunda = await servico.concluir(criado.id);
    assert.equal(primeira.concluidoEm, iso(HORA + 1000));
    assert.equal(segunda.concluidoEm, primeira.concluidoEm);
  });

  it('concluir id inexistente dá erro claro e não cria arquivo', async () => {
    const { servico, pasta } = await novoAmbiente();
    await assert.rejects(servico.concluir('nao-existe'), (erro) => {
      return erroDe('LEMBRETE_NAO_ENCONTRADO')(erro) && (erro as Error).message === 'Lembrete não encontrado.';
    });
    assert.equal(existsSync(join(pasta, 'dados', 'lembretes.json')), false);
  });

  it('excluir remove o lembrete e excluir de novo dá erro claro', async () => {
    const { servico } = await novoAmbiente();
    const criado = await servico.criar({ contaId: CONTA, contato: 'Ana', quando: iso(HORA + HORA_MS), motivo: 'x' });
    await servico.excluir(criado.id);
    assert.deepEqual(await servico.listar(), []);
    await assert.rejects(servico.excluir(criado.id), erroDe('LEMBRETE_NAO_ENCONTRADO'));
  });
});

describe('verificação dos vencidos', () => {
  it('avisa uma vez quando o horário chega e não repete', async () => {
    const { servico, relogio, avisos, pasta } = await novoAmbiente();
    await servico.criar({ contaId: CONTA, contato: 'Maria', quando: iso(HORA + MINUTO), motivo: 'Retornar' });

    assert.deepEqual(await servico.verificarAgora(), [], 'antes do horário não avisa');
    relogio.agora = HORA + 2 * MINUTO;

    const primeira = await servico.verificarAgora();
    assert.equal(primeira.length, 1);
    assert.equal(avisos.length, 1);
    assert.equal(avisos[0].contato, 'Maria');
    assert.equal(avisos[0].motivo, 'Retornar');

    assert.deepEqual(await servico.verificarAgora(), [], 'já avisou: não repete');
    assert.equal(avisos.length, 1);

    const noDisco = JSON.parse(await readFile(join(pasta, 'dados', 'lembretes.json'), 'utf8'));
    assert.equal(noDisco[0].disparadoEm, iso(HORA + 2 * MINUTO), 'o aviso fica guardado no disco');
  });

  it('lembrete concluído antes do horário nunca avisa', async () => {
    const { servico, relogio, avisos } = await novoAmbiente();
    const criado = await servico.criar({ contaId: CONTA, contato: 'Ana', quando: iso(HORA + MINUTO), motivo: 'x' });
    await servico.concluir(criado.id);
    relogio.agora = HORA + 5 * MINUTO;
    assert.deepEqual(await servico.verificarAgora(), []);
    assert.equal(avisos.length, 0);
  });

  it('lembrete que venceu com o app fechado avisa uma vez ao reabrir, e continua na lista', async () => {
    const { servico, relogio, avisos, reabrir } = await novoAmbiente();
    await servico.criar({ contaId: CONTA, contato: 'João', quando: iso(HORA + HORA_MS), motivo: 'Enviar proposta' });

    // O app fica fechado: quando o horário passa, nada roda. Duas horas depois, ele abre de novo.
    relogio.agora = HORA + 2 * HORA_MS;
    const reaberto = reabrir();
    await reaberto.iniciarVerificacao();
    assert.equal(avisos.length, 1, 'avisa na abertura');
    assert.equal(avisos[0].contato, 'João');

    await reabrir().iniciarVerificacao();
    assert.equal(avisos.length, 1, 'outra abertura não repete');
    const lista = await reaberto.listar();
    assert.equal(lista.length, 1, 'o lembrete atrasado continua na lista');
    assert.equal(lista[0].concluidoEm, null);
  });

  it('iniciarVerificacao agenda a cada 30 s, não agenda duas vezes e pararVerificacao cancela', async () => {
    const { servico, agendamentos } = await novoAmbiente();
    await servico.iniciarVerificacao();
    await servico.iniciarVerificacao();
    assert.equal(agendamentos.length, 1);
    assert.equal(agendamentos[0].intervaloMs, 30_000);
    assert.equal(INTERVALO_VERIFICACAO_MS, 30_000);
    servico.pararVerificacao();
    assert.equal(agendamentos[0].cancelado, true);
  });

  it('a passada agendada avisa o lembrete quando o horário chega', async () => {
    const { servico, relogio, avisos, agendamentos } = await novoAmbiente();
    await servico.criar({ contaId: CONTA, contato: 'Ana', quando: iso(HORA + MINUTO), motivo: 'Confirmar visita' });
    await servico.iniciarVerificacao();
    assert.deepEqual(avisos, [], 'a primeira passada não avisa antes do horário');

    relogio.agora = HORA + 90_000;
    agendamentos[0].passo();
    await esperarAte(() => avisos.length === 1);
    assert.equal(avisos[0].contato, 'Ana');
    servico.pararVerificacao();
  });

  it('duas verificações ao mesmo tempo não avisam em dobro', async () => {
    const { servico, relogio, avisos } = await novoAmbiente();
    await servico.criar({ contaId: CONTA, contato: 'Ana', quando: iso(HORA + MINUTO), motivo: 'x' });
    relogio.agora = HORA + 2 * MINUTO;
    const [a, b] = await Promise.all([servico.verificarAgora(), servico.verificarAgora()]);
    assert.equal(a.length + b.length, 1);
    assert.equal(avisos.length, 1);
  });

  it('se um aviso falha, os outros saem e o que falhou não repete', async (t) => {
    t.mock.method(console, 'error', () => undefined);
    const { pasta, relogio } = await novoAmbiente();
    const enviados: string[] = [];
    let tentativas = 0;
    const servico = criarServicoLembretes({
      caminhos: caminhosDe(pasta),
      relogio: () => relogio.agora,
      notificar: (lembrete) => {
        tentativas += 1;
        if (lembrete.contato === 'Falha') {
          throw new Error('Sem permissão para notificar.');
        }
        enviados.push(lembrete.contato);
      },
    });
    await servico.criar({ contaId: CONTA, contato: 'Falha', quando: iso(HORA - 1000), motivo: 'x' });
    await servico.criar({ contaId: CONTA, contato: 'Ok', quando: iso(HORA - 1000), motivo: 'y' });
    await servico.verificarAgora();
    await servico.verificarAgora();
    assert.deepEqual(enviados, ['Ok']);
    assert.equal(tentativas, 2, 'cada lembrete é tentado uma vez só');
  });
});

describe('itens com formato errado e avisos sem suporte do sistema', () => {
  it('criar, concluir e excluir mantêm no arquivo os itens com formato errado', async () => {
    const { servico, pasta } = await novoAmbiente();
    const arquivo = join(pasta, 'dados', 'lembretes.json');
    await mkdir(join(pasta, 'dados'), { recursive: true });
    await writeFile(arquivo, JSON.stringify([{ id: 1, feito: 'à mão' }, 'lixo']), 'utf8');
    const criado = await servico.criar({ contaId: CONTA, contato: 'Ana', quando: iso(HORA + HORA_MS), motivo: 'x' });
    await servico.concluir(criado.id);
    const outro = await servico.criar({ contaId: CONTA, contato: 'Bia', quando: iso(HORA + HORA_MS), motivo: 'y' });
    await servico.excluir(outro.id);
    const gravado = JSON.parse(await readFile(arquivo, 'utf8')) as unknown[];
    assert.deepEqual(gravado.slice(1), [{ id: 1, feito: 'à mão' }, 'lixo']);
    assert.deepEqual((await servico.listar()).map((item) => item.id), [criado.id]);
  });

  it('a verificação dos vencidos também mantém os itens com formato errado', async () => {
    const { servico, pasta, relogio, avisos } = await novoAmbiente();
    const arquivo = join(pasta, 'dados', 'lembretes.json');
    await servico.criar({ contaId: CONTA, contato: 'Ana', quando: iso(HORA + MINUTO), motivo: 'x' });
    const lista = JSON.parse(await readFile(arquivo, 'utf8')) as unknown[];
    await writeFile(arquivo, JSON.stringify([...lista, { estranho: true }]), 'utf8');
    relogio.agora += 2 * MINUTO;
    assert.equal((await servico.verificarAgora()).length, 1);
    assert.equal(avisos.length, 1);
    const gravado = JSON.parse(await readFile(arquivo, 'utf8')) as unknown[];
    assert.deepEqual(gravado.at(-1), { estranho: true });
  });

  it('sem suporte a avisos, o lembrete não é marcado e avisa quando o suporte voltar', async () => {
    const pasta = await mkdtemp(join(tmpdir(), 'arthena-lembretes-'));
    pastas.push(pasta);
    let agora = HORA;
    let suportado = false;
    const avisos: Lembrete[] = [];
    const servico = criarServicoLembretes({
      caminhos: caminhosDe(pasta),
      relogio: () => agora,
      podeNotificar: () => suportado,
      notificar: (lembrete) => {
        avisos.push(lembrete);
      },
      agendar: () => () => undefined,
    });
    await servico.criar({ contaId: CONTA, contato: 'Ana', quando: iso(HORA + MINUTO), motivo: 'x' });
    agora += 2 * MINUTO;
    assert.deepEqual(await servico.verificarAgora(), []);
    assert.equal(avisos.length, 0);
    const gravado = JSON.parse(await readFile(join(pasta, 'dados', 'lembretes.json'), 'utf8')) as Array<{
      disparadoEm: string | null;
    }>;
    assert.equal(gravado[0]?.disparadoEm, null, 'continua pendente');
    suportado = true;
    assert.equal((await servico.verificarAgora()).length, 1);
    assert.equal(avisos.length, 1);
  });
});
