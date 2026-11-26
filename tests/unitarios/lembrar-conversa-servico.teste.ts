import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { ErroApp } from '../../src/core/erros';
import type { ItemLembrarConversa } from '../../src/core/lembrar-conversa';
import type { Caminhos } from '../../src/desktop/caminhos';
import {
  criarServicoLembrarConversa,
  type LembreteDeConversa,
  type ServicoLembrarConversa,
} from '../../src/desktop/lembrar-conversa-servico';

const CONTA = 'c0123456789ab';
const OUTRA_CONTA = 'c0123456789cd';
const HORA = Date.parse('2026-11-11T13:00:00.000Z');
const HORA_MS = 60 * 60_000;

interface Agendamento {
  passo: () => void;
  intervaloMs: number;
  cancelado: boolean;
}

interface Ambiente {
  pasta: string;
  relogio: { agora: number };
  avisos: LembreteDeConversa[];
  estado: { podeNotificar: boolean; contas: string[] };
  agendamentos: Agendamento[];
  servico: ServicoLembrarConversa;
  /** Outro serviço sobre a mesma pasta: como se o app tivesse sido fechado e aberto de novo. */
  reabrir(): ServicoLembrarConversa;
}

const pastas: string[] = [];

after(async () => {
  for (const pasta of pastas) {
    await rm(pasta, { recursive: true, force: true });
  }
});

function caminhosDe(pasta: string): Caminhos {
  return { usuario: pasta, dados: join(pasta, 'dados'), audios: join(pasta, 'audios') };
}

/** Arquivo de lembretes de uma conta, dentro da pasta de dados. */
function arquivoDa(pasta: string, contaId: string): string {
  return join(pasta, 'dados', 'contas', contaId, 'lembrar-conversa.json');
}

function erroDe(codigo: string) {
  return (erro: unknown): boolean => erro instanceof ErroApp && erro.codigo === codigo;
}

async function novoAmbiente(contas: string[] = [CONTA]): Promise<Ambiente> {
  const pasta = await mkdtemp(join(tmpdir(), 'arthena-lembrar-conversa-'));
  pastas.push(pasta);
  const relogio = { agora: HORA };
  const avisos: LembreteDeConversa[] = [];
  const estado = { podeNotificar: true, contas: [...contas] };
  const agendamentos: Agendamento[] = [];
  const montar = (): ServicoLembrarConversa =>
    criarServicoLembrarConversa({
      caminhos: caminhosDe(pasta),
      relogio: () => relogio.agora,
      podeNotificar: () => estado.podeNotificar,
      listarContaIds: () => estado.contas,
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
  return { pasta, relogio, avisos, estado, agendamentos, servico: montar(), reabrir: montar };
}

describe('criar', () => {
  it('grava no arquivo da conta, com o horário de 1 hora depois do pedido', async () => {
    const { pasta, servico } = await novoAmbiente();
    const criado = await servico.criar(CONTA, ' Maria Souza ', '5511999998888', '1h');
    assert.equal(criado.contato, 'Maria Souza');
    assert.equal(criado.telefone, '5511999998888');
    assert.equal(criado.quando, new Date(HORA + HORA_MS).toISOString());
    assert.equal(criado.criadoEm, new Date(HORA).toISOString());
    assert.equal(criado.disparadoEm, null);
    assert.ok(criado.id.length > 0);
    const gravado = JSON.parse(await readFile(arquivoDa(pasta, CONTA), 'utf8')) as ItemLembrarConversa[];
    assert.deepEqual(gravado, [criado]);
  });

  it('cada conta tem o próprio arquivo: a outra conta continua sem nada', async () => {
    const { pasta, servico } = await novoAmbiente([CONTA, OUTRA_CONTA]);
    await servico.criar(CONTA, 'Ana', null, '1h');
    assert.equal(existsSync(arquivoDa(pasta, CONTA)), true);
    assert.equal(existsSync(arquivoDa(pasta, OUTRA_CONTA)), false);
  });

  it('amanhã às 9h e 3 dias saem no horário certo', async () => {
    const { relogio, servico } = await novoAmbiente();
    relogio.agora = new Date(2026, 10, 11, 15, 0).getTime();
    const amanha = await servico.criar(CONTA, 'Ana', null, 'amanha-9h');
    assert.equal(amanha.quando, new Date(2026, 10, 12, 9, 0).toISOString());
    const tresDias = await servico.criar(CONTA, 'Ana', null, '3-dias');
    assert.equal(tresDias.quando, new Date(relogio.agora + 72 * HORA_MS).toISOString());
  });

  it('recusa conta com id fora do padrão e não toca no disco', async () => {
    const { pasta, servico } = await novoAmbiente();
    await assert.rejects(servico.criar('conta-1', 'Maria', null, '1h'), erroDe('CONTA_NAO_ENCONTRADA'));
    assert.equal(existsSync(join(pasta, 'dados')), false);
  });

  it('recusa contato vazio e não grava nada', async () => {
    const { pasta, servico } = await novoAmbiente();
    await assert.rejects(servico.criar(CONTA, '   ', null, '1h'), erroDe('SEM_CONTATO'));
    assert.equal(existsSync(arquivoDa(pasta, CONTA)), false);
  });

  it('telefone fora do formato vira null, sem recusar o lembrete', async () => {
    const { servico } = await novoAmbiente();
    const criado = await servico.criar(CONTA, 'Ana', '+55 11 9999', '1h');
    assert.equal(criado.telefone, null);
  });
});

describe('listar e reabrir', () => {
  it('reabre o app e ainda vê o lembrete na mesma conta', async () => {
    const { servico, reabrir } = await novoAmbiente();
    const criado = await servico.criar(CONTA, 'Maria Souza', null, '1h');
    assert.deepEqual(await reabrir().listar(CONTA), [criado]);
  });

  it('lista só a conta pedida, ordenada pela data', async () => {
    const { servico } = await novoAmbiente([CONTA, OUTRA_CONTA]);
    const tresDias = await servico.criar(CONTA, 'Ana', null, '3-dias');
    const umaHora = await servico.criar(CONTA, 'Bruno', null, '1h');
    await servico.criar(OUTRA_CONTA, 'Carla', null, '1h');
    assert.deepEqual(
      (await servico.listar(CONTA)).map((item) => item.id),
      [umaHora.id, tresDias.id],
    );
    assert.equal((await servico.listar(OUTRA_CONTA)).length, 1);
    assert.deepEqual(await servico.listar('c0123456789ef'), []);
  });

  it('item com formato errado é ignorado e continua no arquivo quando a lista muda', async () => {
    const { pasta, servico } = await novoAmbiente();
    const bom = await servico.criar(CONTA, 'Ana', null, '1h');
    const arquivo = arquivoDa(pasta, CONTA);
    const atual = JSON.parse(await readFile(arquivo, 'utf8')) as unknown[];
    const editado = { id: 'rascunho', contato: 'Sem data' };
    await writeFile(arquivo, JSON.stringify([...atual, editado], null, 2), 'utf8');
    assert.deepEqual(await servico.listar(CONTA), [bom]);
    await servico.criar(CONTA, 'Bruno', null, '3-dias');
    const gravado = JSON.parse(await readFile(arquivo, 'utf8')) as unknown[];
    assert.equal(gravado.length, 3);
    assert.deepEqual(gravado[2], editado);
  });
});

describe('verificação dos vencidos', () => {
  it('não avisa antes da hora, avisa na hora e não avisa de novo', async () => {
    const { servico, relogio, avisos } = await novoAmbiente();
    const criado = await servico.criar(CONTA, 'Maria Souza', '5511999998888', '1h');
    relogio.agora = HORA + HORA_MS - 1;
    assert.deepEqual(await servico.verificarAgora(), []);
    assert.equal(avisos.length, 0);
    relogio.agora = HORA + HORA_MS;
    assert.equal((await servico.verificarAgora()).length, 1);
    assert.equal(avisos.length, 1);
    assert.equal(avisos[0]?.contaId, CONTA);
    assert.equal(avisos[0]?.id, criado.id);
    assert.equal(avisos[0]?.contato, 'Maria Souza');
    assert.equal(avisos[0]?.telefone, '5511999998888');
    assert.deepEqual(await servico.verificarAgora(), []);
    assert.equal(avisos.length, 1);
    const [depois] = await servico.listar(CONTA);
    assert.equal(depois?.disparadoEm, new Date(HORA + HORA_MS).toISOString());
  });

  it('o app fechado no horário avisa ao reabrir, uma vez só', async () => {
    const { servico, relogio, avisos, reabrir } = await novoAmbiente();
    await servico.criar(CONTA, 'Ana', null, '1h');
    relogio.agora = HORA + 5 * HORA_MS;
    assert.equal((await reabrir().verificarAgora()).length, 1);
    assert.deepEqual(await servico.verificarAgora(), []);
    assert.equal(avisos.length, 1);
  });

  it('sem como mostrar o aviso, não marca: avisa quando o sistema voltar a permitir', async () => {
    const { servico, relogio, avisos, estado } = await novoAmbiente();
    const criado = await servico.criar(CONTA, 'Ana', null, '1h');
    relogio.agora = HORA + HORA_MS;
    estado.podeNotificar = false;
    assert.deepEqual(await servico.verificarAgora(), []);
    assert.equal(avisos.length, 0);
    assert.equal((await servico.listar(CONTA))[0]?.disparadoEm, null);
    estado.podeNotificar = true;
    assert.equal((await servico.verificarAgora()).length, 1);
    assert.equal(avisos[0]?.id, criado.id);
  });

  it('passada sobreposta não avisa duas vezes', async () => {
    const { servico, relogio, avisos } = await novoAmbiente();
    await servico.criar(CONTA, 'Ana', null, '1h');
    relogio.agora = HORA + HORA_MS;
    const [primeira, segunda] = await Promise.all([servico.verificarAgora(), servico.verificarAgora()]);
    assert.equal(primeira.length + segunda.length, 1);
    assert.equal(avisos.length, 1);
  });

  it('lembrete de outra conta não aparece na conta errada', async () => {
    const { servico, relogio, avisos, estado } = await novoAmbiente([CONTA, OUTRA_CONTA]);
    await servico.criar(CONTA, 'Ana', null, '1h');
    relogio.agora = HORA + HORA_MS;
    estado.contas = [OUTRA_CONTA];
    assert.deepEqual(await servico.verificarAgora(), []);
    assert.equal(avisos.length, 0);
    estado.contas = [CONTA, OUTRA_CONTA];
    const avisados = await servico.verificarAgora();
    assert.deepEqual(
      avisados.map((lembrete) => lembrete.contaId),
      [CONTA],
    );
  });

  it('a primeira passada roda na hora, a verificação repete a cada 30 s e para ao pedir', async () => {
    const { servico, relogio, avisos, agendamentos } = await novoAmbiente();
    await servico.criar(CONTA, 'Ana', null, '1h');
    relogio.agora = HORA + HORA_MS;
    await servico.iniciarVerificacao();
    assert.equal(avisos.length, 1, 'a primeira passada já avisa');
    assert.equal(agendamentos.length, 1);
    assert.equal(agendamentos[0]?.intervaloMs, 30_000);
    await servico.iniciarVerificacao();
    assert.equal(agendamentos.length, 1, 'chamar de novo não agenda outra verificação');
    servico.pararVerificacao();
    assert.equal(agendamentos[0]?.cancelado, true);
  });
});
