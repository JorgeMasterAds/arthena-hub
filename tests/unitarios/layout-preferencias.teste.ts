import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { ErroApp } from '../../src/core/erros';
import type { Caminhos } from '../../src/desktop/caminhos';
import { criarServicoPreferencias } from '../../src/desktop/preferencias-servico';

const CONTA = 'c0123456789ab';
const OUTRA_CONTA = 'c0123456789cd';

const pastas: string[] = [];

after(() => {
  for (const pasta of pastas) {
    rmSync(pasta, { recursive: true, force: true });
  }
});

/** Pasta temporária isolada: cada teste começa sem arquivo de preferências. */
function novaPasta(): string {
  const pasta = mkdtempSync(join(tmpdir(), 'arthena-preferencias-'));
  pastas.push(pasta);
  return pasta;
}

function caminhosDe(pasta: string): Caminhos {
  return { usuario: pasta, dados: join(pasta, 'dados'), audios: join(pasta, 'audios') };
}

function criarNaPasta(pasta: string) {
  return criarServicoPreferencias({ caminhos: caminhosDe(pasta) });
}

function arquivoDe(pasta: string): string {
  return join(pasta, 'dados', 'preferencias.json');
}

function codigoDoErro(erro: unknown): string | null {
  return erro instanceof ErroApp ? erro.codigo : null;
}

describe('preferências: padrões e gravação', () => {
  it('sem arquivo, usa o painel à esquerda do WhatsApp e nenhuma conta silenciada', () => {
    const servico = criarNaPasta(novaPasta());
    assert.deepEqual(servico.obter(), { painelADireita: false, notificacoesDesligadas: [], meuNome: '', modoPrivacidade: false, minutosParaDormir: 120, nuncaDormir: [] });
  });

  it('salvar grava no disco e uma nova instância lê o mesmo valor', () => {
    const pasta = novaPasta();
    const devolvido = criarNaPasta(pasta).salvar({ painelADireita: true });
    assert.deepEqual(devolvido, { painelADireita: true, notificacoesDesligadas: [], meuNome: '', modoPrivacidade: false, minutosParaDormir: 120, nuncaDormir: [] });
    assert.ok(existsSync(arquivoDe(pasta)), 'o arquivo foi criado na pasta de dados');
    assert.deepEqual(criarNaPasta(pasta).obter(), { painelADireita: true, notificacoesDesligadas: [], meuNome: '', modoPrivacidade: false, minutosParaDormir: 120, nuncaDormir: [] });
  });

  it('salvar faz mesclagem: campo ausente mantém o valor anterior', () => {
    const servico = criarNaPasta(novaPasta());
    servico.salvar({ notificacoesDesligadas: [CONTA] });
    servico.salvar({ painelADireita: true });
    assert.deepEqual(servico.obter(), { painelADireita: true, notificacoesDesligadas: [CONTA], meuNome: '', modoPrivacidade: false, minutosParaDormir: 120, nuncaDormir: [] });
  });

  it('obter devolve uma cópia: mexer no retorno não altera o serviço', () => {
    const servico = criarNaPasta(novaPasta());
    servico.salvar({ notificacoesDesligadas: [CONTA] });
    const copia = servico.obter();
    copia.notificacoesDesligadas.push(OUTRA_CONTA);
    assert.deepEqual(servico.obter().notificacoesDesligadas, [CONTA]);
  });

  it('não repete ids numa lista de notificações desligadas', () => {
    const servico = criarNaPasta(novaPasta());
    assert.deepEqual(servico.salvar({ notificacoesDesligadas: [CONTA, CONTA] }).notificacoesDesligadas, [CONTA]);
  });
});

describe('preferências: validação do que chega para salvar', () => {
  it('tipo errado em painelADireita é recusado com DADOS_INVALIDOS e nada muda', () => {
    const pasta = novaPasta();
    const servico = criarNaPasta(pasta);
    servico.salvar({ notificacoesDesligadas: [CONTA] });
    const antes = readFileSync(arquivoDe(pasta), 'utf8');
    assert.throws(
      () => servico.salvar({ painelADireita: 'sim' as unknown as boolean }),
      (erro: unknown) => codigoDoErro(erro) === 'DADOS_INVALIDOS',
    );
    assert.equal(readFileSync(arquivoDe(pasta), 'utf8'), antes, 'o arquivo não foi tocado');
    assert.deepEqual(servico.obter(), { painelADireita: false, notificacoesDesligadas: [CONTA], meuNome: '', modoPrivacidade: false, minutosParaDormir: 120, nuncaDormir: [] });
  });

  it('seu nome: guarda sem espaços nas pontas e recusa mais de 60 caracteres', () => {
    const servico = criarNaPasta(novaPasta());
    assert.equal(servico.salvar({ meuNome: '  Jorge  ' }).meuNome, 'Jorge');
    assert.throws(
      () => servico.salvar({ meuNome: 'a'.repeat(61) }),
      (erro: unknown) => codigoDoErro(erro) === 'NOME_INVALIDO',
    );
    assert.equal(servico.obter().meuNome, 'Jorge');
  });

  it('id de conta fora do padrão em notificacoesDesligadas é recusado', () => {
    const servico = criarNaPasta(novaPasta());
    assert.throws(
      () => servico.salvar({ notificacoesDesligadas: ['../fora'] }),
      (erro: unknown) => codigoDoErro(erro) === 'DADOS_INVALIDOS',
    );
    assert.throws(
      () => servico.salvar({ notificacoesDesligadas: 'c0123456789ab' as unknown as string[] }),
      (erro: unknown) => codigoDoErro(erro) === 'DADOS_INVALIDOS',
    );
  });

  it('entrada que não é objeto é recusada', () => {
    const servico = criarNaPasta(novaPasta());
    assert.throws(
      () => servico.salvar(null as unknown as Partial<{ painelADireita: boolean }>),
      (erro: unknown) => codigoDoErro(erro) === 'DADOS_INVALIDOS',
    );
  });
});

describe('preferências: leitura de arquivo estragado', () => {
  it('arquivo com JSON inválido vira cópia com a data e volta aos padrões', () => {
    const pasta = novaPasta();
    mkdirSync(join(pasta, 'dados'), { recursive: true });
    writeFileSync(arquivoDe(pasta), '{ isto não é json', 'utf8');
    const servico = criarNaPasta(pasta);
    assert.deepEqual(servico.obter(), { painelADireita: false, notificacoesDesligadas: [], meuNome: '', modoPrivacidade: false, minutosParaDormir: 120, nuncaDormir: [] });
    const copias = readdirSync(join(pasta, 'dados')).filter((nome) => nome.startsWith('preferencias.json.corrompido-'));
    assert.equal(copias.length, 1, 'o arquivo original ficou guardado');
  });

  it('entradas inválidas num arquivo válido são descartadas, e o resto é mantido', () => {
    const pasta = novaPasta();
    mkdirSync(join(pasta, 'dados'), { recursive: true });
    writeFileSync(
      arquivoDe(pasta),
      JSON.stringify({ painelADireita: true, notificacoesDesligadas: [CONTA, '../x', 5, CONTA] }),
      'utf8',
    );
    assert.deepEqual(criarNaPasta(pasta).obter(), { painelADireita: true, notificacoesDesligadas: [CONTA], meuNome: '', modoPrivacidade: false, minutosParaDormir: 120, nuncaDormir: [] });
  });

  it('campo com tipo errado no arquivo volta ao padrão só nesse campo', () => {
    const pasta = novaPasta();
    mkdirSync(join(pasta, 'dados'), { recursive: true });
    writeFileSync(arquivoDe(pasta), JSON.stringify({ painelADireita: 'sim', notificacoesDesligadas: [OUTRA_CONTA] }), 'utf8');
    assert.deepEqual(criarNaPasta(pasta).obter(), { painelADireita: false, notificacoesDesligadas: [OUTRA_CONTA], meuNome: '', modoPrivacidade: false, minutosParaDormir: 120, nuncaDormir: [] });
  });
});

describe('preferências: modo privacidade', () => {
  it('começa desligado, e o valor salvo sobrevive a uma nova instância', () => {
    const pasta = novaPasta();
    assert.equal(criarNaPasta(pasta).obter().modoPrivacidade, false);
    assert.equal(criarNaPasta(pasta).salvar({ modoPrivacidade: true }).modoPrivacidade, true);
    assert.equal(criarNaPasta(pasta).obter().modoPrivacidade, true);
  });

  it('tipo errado é recusado com DADOS_INVALIDOS e o valor atual fica', () => {
    const servico = criarNaPasta(novaPasta());
    servico.salvar({ modoPrivacidade: true });
    assert.throws(
      () => servico.salvar({ modoPrivacidade: 'sim' as unknown as boolean }),
      (erro: unknown) => codigoDoErro(erro) === 'DADOS_INVALIDOS',
    );
    assert.equal(servico.obter().modoPrivacidade, true);
  });

  it('valor de tipo errado no arquivo volta ao desligado', () => {
    const pasta = novaPasta();
    mkdirSync(join(pasta, 'dados'), { recursive: true });
    writeFileSync(arquivoDe(pasta), JSON.stringify({ modoPrivacidade: 'sim' }), 'utf8');
    assert.equal(criarNaPasta(pasta).obter().modoPrivacidade, false);
  });

  it('avisa cada mudança do modo privacidade', () => {
    const servico = criarNaPasta(novaPasta());
    const recebidos: boolean[] = [];
    servico.aoMudar((preferencias) => {
      recebidos.push(preferencias.modoPrivacidade);
    });
    servico.salvar({ modoPrivacidade: true });
    servico.salvar({ modoPrivacidade: false });
    assert.deepEqual(recebidos, [true, false]);
  });
});

describe('preferências: aviso de mudança', () => {
  it('avisa só quando a mudança é de verdade, e para de avisar depois de cancelar', () => {
    const servico = criarNaPasta(novaPasta());
    const recebidos: boolean[] = [];
    const cancelar = servico.aoMudar((preferencias) => {
      recebidos.push(preferencias.painelADireita);
    });

    servico.salvar({ painelADireita: false });
    assert.deepEqual(recebidos, [], 'valor igual ao atual não avisa');

    servico.salvar({ painelADireita: true });
    assert.deepEqual(recebidos, [true]);

    cancelar();
    servico.salvar({ painelADireita: false });
    assert.deepEqual(recebidos, [true], 'depois de cancelar, o aviso não chega mais');
  });

  it('um ouvinte que falha não impede o salvamento nem os outros ouvintes', () => {
    const pasta = novaPasta();
    const servico = criarNaPasta(pasta);
    const chamados: string[] = [];
    servico.aoMudar(() => {
      throw new Error('falha de teste');
    });
    servico.aoMudar(() => {
      chamados.push('segundo');
    });
    const erroOriginal = console.error;
    console.error = () => undefined;
    try {
      servico.salvar({ painelADireita: true });
    } finally {
      console.error = erroOriginal;
    }
    assert.deepEqual(chamados, ['segundo']);
    assert.equal(criarNaPasta(pasta).obter().painelADireita, true);
  });
});
