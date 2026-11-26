import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CANAIS } from '../../src/core/canais';
import { ErroApp } from '../../src/core/erros';
import type { RespostaPronta } from '../../src/core/tipos';
import type { CanalIpc } from '../../src/desktop/ipc-base';
import { registrarIpcRespostas, type DependenciasIpcRespostas } from '../../src/desktop/ipc-respostas';

const CONTA = 'c0123456789ab';
const RESPOSTA: RespostaPronta = {
  id: 'r1',
  titulo: 'Horário',
  atalho: '/horario',
  texto: 'Atendemos de segunda a sexta.',
  usos: 0,
  criadaEm: '2026-10-22T10:00:00.000Z',
  atualizadaEm: '2026-10-22T10:00:00.000Z',
};

/**
 * Liga os canais a dependências falsas. `chamadas` guarda o que chegou às dependências, para conferir o que foi
 * (ou não foi) inserido.
 */
function montar(sobrescritas: Partial<DependenciasIpcRespostas> = {}) {
  const tarefas = new Map<string, (entrada: unknown) => Promise<unknown>>();
  const chamadas: string[] = [];
  const canal: CanalIpc = (nome, tarefa) => {
    tarefas.set(nome, tarefa);
  };
  const dependencias: DependenciasIpcRespostas = {
    servico: {
      listar: async () => [RESPOSTA],
      salvar: async () => RESPOSTA,
      excluir: async () => undefined,
      registrarUso: async () => undefined,
    },
    contaAtiva: () => CONTA,
    inserirResposta: async (contaId, resposta) => {
      chamadas.push(`resposta:${contaId}:${resposta.id}`);
      return { nomeLido: true };
    },
    inserirTextoLivre: async (contaId, texto) => {
      chamadas.push(`texto:${contaId}:${texto}`);
    },
    ...sobrescritas,
  };
  registrarIpcRespostas(canal, dependencias);
  const chamar = (nome: string, entrada: unknown): Promise<unknown> => {
    const tarefa = tarefas.get(nome);
    assert.ok(tarefa, `canal ${nome} não registrado`);
    return tarefa(entrada);
  };
  return { chamar, chamadas };
}

const codigoDoErro = (erro: unknown): string | null => (erro instanceof ErroApp ? erro.codigo : null);

describe('canal de texto livre (aba Arthena)', () => {
  it('coloca o texto na caixa da conta ativa como veio', async () => {
    const { chamar, chamadas } = montar();
    await chamar(CANAIS.respostas.inserirTexto, { texto: 'Oi, tudo bem?' });
    assert.deepEqual(chamadas, [`texto:${CONTA}:Oi, tudo bem?`]);
  });

  it('recusa um id no lugar do texto, sem tocar na caixa', async () => {
    const { chamar, chamadas } = montar();
    await assert.rejects(
      chamar(CANAIS.respostas.inserirTexto, { id: 'r1' }),
      (erro: unknown) => codigoDoErro(erro) === 'DADOS_INVALIDOS',
    );
    assert.deepEqual(chamadas, []);
  });

  it('recusa texto só com espaço e quebra de linha', async () => {
    const { chamar, chamadas } = montar();
    await assert.rejects(
      chamar(CANAIS.respostas.inserirTexto, { texto: ' \n\t ' }),
      (erro: unknown) => codigoDoErro(erro) === 'TEXTO_VAZIO',
    );
    assert.deepEqual(chamadas, []);
  });

  it('sem conta ativa, recusa com SEM_CONTA', async () => {
    const { chamar, chamadas } = montar({ contaAtiva: () => null });
    await assert.rejects(
      chamar(CANAIS.respostas.inserirTexto, { texto: 'Oi' }),
      (erro: unknown) => codigoDoErro(erro) === 'SEM_CONTA',
    );
    assert.deepEqual(chamadas, []);
  });
});

describe('canal de inserir resposta pelo id', () => {
  it('acha a resposta pelo id e a insere na conta ativa', async () => {
    const { chamar, chamadas } = montar();
    const resultado = await chamar(CANAIS.respostas.inserir, { id: 'r1' });
    assert.deepEqual(chamadas, [`resposta:${CONTA}:r1`]);
    assert.deepEqual(resultado, { nomeLido: true });
  });

  it('recusa o texto no lugar do id', async () => {
    const { chamar, chamadas } = montar();
    await assert.rejects(
      chamar(CANAIS.respostas.inserir, { texto: 'Oi' }),
      (erro: unknown) => codigoDoErro(erro) === 'DADOS_INVALIDOS',
    );
    assert.deepEqual(chamadas, []);
  });

  it('id de resposta que não existe recusa com RESPOSTA_NAO_ENCONTRADA', async () => {
    const { chamar, chamadas } = montar();
    await assert.rejects(
      chamar(CANAIS.respostas.inserir, { id: 'nao-existe' }),
      (erro: unknown) => codigoDoErro(erro) === 'RESPOSTA_NAO_ENCONTRADA',
    );
    assert.deepEqual(chamadas, []);
  });
});
