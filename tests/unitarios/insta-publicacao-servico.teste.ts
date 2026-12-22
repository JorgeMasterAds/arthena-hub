import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ErroApp } from '../../src/core/erros';
import { LIMITE_MODELOS } from '../../src/insta/nucleo/publicacao';
import {
  type AvisoDePublicacao,
  type DepsPublicacao,
  type PedidoFluxo,
  criarServicoPublicacao,
  NOME_ARQUIVO_AGENDAMENTOS,
  NOME_ARQUIVO_MODELOS,
} from '../../src/insta/nucleo/publicacao-servico';
import type { ArquivoPublicacao, PedidoPublicacao } from '../../src/insta/nucleo/tipos';

const CONTA = 'c0123456789ab';
const OUTRA = 'cabcdef012345';
/** 13/11/2026 às 12:00 em Brasília. */
const AGORA_ISO = '2026-11-13T15:00:00.000Z';
const AGORA = Date.parse(AGORA_ISO);
const CAMINHO_VIDEO = 'C:/midia/video.mp4';
const CAMINHO_FOTO = 'C:/midia/foto.jpg';

function video(caminho = CAMINHO_VIDEO): ArquivoPublicacao {
  const nome = caminho.split('/').pop() ?? caminho;
  return {
    caminho,
    nome,
    extensao: 'mp4',
    tipo: 'video',
    tamanhoBytes: 12 * 1024 * 1024,
    largura: 1080,
    altura: 1920,
    duracaoSegundos: 45,
    codecVideo: 'avc1',
    codecAudio: 'mp4a',
  };
}

function foto(caminho = CAMINHO_FOTO): ArquivoPublicacao {
  const nome = caminho.split('/').pop() ?? caminho;
  return {
    caminho,
    nome,
    extensao: 'jpg',
    tipo: 'foto',
    tamanhoBytes: 2 * 1024 * 1024,
    largura: 1080,
    altura: 1350,
    duracaoSegundos: null,
    codecVideo: null,
    codecAudio: null,
  };
}

/** Disco de mentira: o mesmo contrato de lerJson e alterarJson, guardado em memória. */
function criarDisco() {
  const arquivos = new Map<string, unknown>();
  return {
    arquivos,
    lerJson: async <T>(arquivo: string, padrao: T): Promise<T> =>
      arquivos.has(arquivo) ? (structuredClone(arquivos.get(arquivo)) as T) : structuredClone(padrao),
    alterarJson: async <T>(arquivo: string, padrao: T, alterar: (atual: T) => T): Promise<T> => {
      const atual = arquivos.has(arquivo) ? (structuredClone(arquivos.get(arquivo)) as T) : structuredClone(padrao);
      const novo = alterar(atual);
      arquivos.set(arquivo, structuredClone(novo));
      return novo;
    },
  };
}

function criarTudo() {
  let agora = AGORA;
  let contador = 0;
  let falhaFluxo: unknown = null;
  let temporizadores: (() => void)[] = [];
  const disco = criarDisco();
  const midia = new Map<string, ArquivoPublicacao>();
  const contas: string[] = [CONTA, OUTRA];
  const fluxos: PedidoFluxo[] = [];
  const avisos: AvisoDePublicacao[] = [];
  const mudancas: string[] = [];
  const deps: DepsPublicacao = {
    arquivoDaConta: (contaId, nome) => `/dados/contas/${contaId}/${nome}`,
    lerJson: disco.lerJson,
    alterarJson: disco.alterarJson,
    lerArquivo: async (caminho) => midia.get(caminho) ?? null,
    nomeDaConta: (contaId) => (contaId === CONTA ? 'Conta A' : null),
    contaExiste: (contaId) => contas.includes(contaId),
    listarContaIds: () => contas,
    prepararFluxo: async (pedido) => {
      if (falhaFluxo !== null) throw falhaFluxo;
      fluxos.push(pedido);
    },
    notificar: (aviso) => {
      avisos.push(aviso);
    },
    avisarMudanca: (contaId) => {
      mudancas.push(contaId);
    },
    agora: () => agora,
    novoId: () => `id${++contador}`,
    agendar: (passo) => {
      temporizadores.push(passo);
      return () => {
        temporizadores = temporizadores.filter((item) => item !== passo);
      };
    },
  };
  return {
    servico: criarServicoPublicacao(deps),
    disco,
    midia,
    contas,
    fluxos,
    avisos,
    mudancas,
    temporizadores: () => temporizadores,
    avancar: (ms: number) => {
      agora += ms;
    },
    falharFluxo: (erro: unknown) => {
      falhaFluxo = erro;
    },
  };
}

function pedido(extra: Partial<PedidoPublicacao> = {}): PedidoPublicacao {
  return { contaId: CONTA, tipo: 'reel', caminhos: [CAMINHO_VIDEO], legenda: 'Oi', ...extra };
}

async function capturarErro(promessa: Promise<unknown>): Promise<ErroApp> {
  const resultado: unknown = await promessa.then(
    () => null,
    (erro: unknown) => erro,
  );
  assert.ok(resultado instanceof ErroApp, `esperava ErroApp, veio ${String(resultado)}`);
  return resultado;
}

describe('Publicar: preparar agora', () => {
  it('abre o fluxo com tipo, caminhos e legenda, e registra a pergunta "Publicou?"', async () => {
    const t = criarTudo();
    t.midia.set(CAMINHO_VIDEO, video());
    const registro = await t.servico.executar(pedido());
    assert.equal(registro.situacao, 'aguardando');
    assert.equal(registro.origem, 'agora');
    assert.equal(registro.quantidade, 1);
    assert.deepEqual(registro.arquivos, ['video.mp4']);
    assert.equal(registro.em, AGORA_ISO);
    assert.deepEqual(t.fluxos, [{ contaId: CONTA, registroId: 'id1', tipo: 'reel', caminhos: [CAMINHO_VIDEO], legenda: 'Oi' }]);
    assert.deepEqual(await t.servico.listarPublicacoes(CONTA), [registro]);
    assert.deepEqual(t.mudancas, [CONTA]);
  });

  it('recusa conta que não existe antes de ler qualquer arquivo', async () => {
    const t = criarTudo();
    const erro = await capturarErro(t.servico.executar(pedido({ contaId: 'cffffffffffff' })));
    assert.equal(erro.codigo, 'CONTA_NAO_ENCONTRADA');
    assert.deepEqual(t.fluxos, []);
  });

  it('publicação que o Instagram recusa não abre nada e diz o motivo', async () => {
    const t = criarTudo();
    t.midia.set(CAMINHO_VIDEO, video());
    t.midia.set('C:/midia/outro.mp4', video('C:/midia/outro.mp4'));
    const erro = await capturarErro(t.servico.executar(pedido({ caminhos: [CAMINHO_VIDEO, 'C:/midia/outro.mp4'] })));
    assert.equal(erro.codigo, 'PUBLICACAO_INVALIDA');
    assert.match(erro.message, /Reel leva um vídeo só/);
    assert.deepEqual(t.fluxos, []);
  });

  it('arquivo que sumiu do disco é recusado e o nome aparece na mensagem', async () => {
    const t = criarTudo();
    const erro = await capturarErro(t.servico.executar(pedido()));
    assert.equal(erro.codigo, 'ARQUIVO_NAO_ENCONTRADO');
    assert.match(erro.message, /video\.mp4/);
  });

  it('extensão que o Instagram não aceita é recusada com a lista do que serve', async () => {
    const t = criarTudo();
    const erro = await capturarErro(t.servico.executar(pedido({ caminhos: ['C:/midia/animacao.gif'] })));
    assert.equal(erro.codigo, 'ARQUIVO_NAO_SUPORTADO');
    assert.match(erro.message, /JPG, PNG, WEBP, MP4 ou MOV/);
  });

  it('se a aba não abre, nada é registrado', async () => {
    const t = criarTudo();
    t.midia.set(CAMINHO_VIDEO, video());
    t.falharFluxo(new ErroApp('Não consegui abrir uma aba do Instagram.', 'LIMITE_ABAS'));
    const erro = await capturarErro(t.servico.executar(pedido()));
    assert.equal(erro.codigo, 'LIMITE_ABAS');
    assert.deepEqual(await t.servico.listarPublicacoes(CONTA), []);
  });

  it('caminho repetido conta uma vez só no carrossel', async () => {
    const t = criarTudo();
    t.midia.set(CAMINHO_FOTO, foto());
    const registro = await t.servico.executar(pedido({ tipo: 'post', caminhos: [CAMINHO_FOTO, CAMINHO_FOTO], legenda: '' }));
    assert.equal(registro.quantidade, 1);
  });
});

describe('Publicar: lembretes', () => {
  it('agendar grava o lembrete e não abre nada agora', async () => {
    const t = criarTudo();
    t.midia.set(CAMINHO_VIDEO, video());
    const agendamento = await t.servico.agendar(pedido(), '2026-11-13T18:00:00.000Z');
    assert.equal(agendamento.situacao, 'agendada');
    assert.equal(agendamento.quando, '2026-11-13T18:00:00.000Z');
    assert.equal(agendamento.disparadaEm, null);
    assert.deepEqual(t.fluxos, []);
    assert.deepEqual(await t.servico.listarAgendamentos(CONTA), [agendamento]);
  });

  it('horário que já passou é recusado', async () => {
    const t = criarTudo();
    t.midia.set(CAMINHO_VIDEO, video());
    const erro = await capturarErro(t.servico.agendar(pedido(), '2026-11-13T14:00:00.000Z'));
    assert.equal(erro.codigo, 'DATA_INVALIDA');
  });

  it('no horário, o lembrete abre o fluxo, avisa e não dispara de novo', async () => {
    const t = criarTudo();
    t.midia.set(CAMINHO_VIDEO, video());
    await t.servico.agendar(pedido(), '2026-11-13T18:00:00.000Z');
    t.avancar(3 * 60 * 60_000);
    const disparos = await t.servico.verificarAgora();
    assert.equal(disparos.length, 1);
    assert.equal(disparos[0].situacao, 'preparado');
    assert.equal(t.fluxos.length, 1);
    assert.equal(t.avisos[0].titulo, 'Hora de publicar');
    assert.match(t.avisos[0].corpo, /não publica sozinho/);
    const publicacoes = await t.servico.listarPublicacoes(CONTA);
    assert.equal(publicacoes[0].origem, 'agendada');
    assert.equal(publicacoes[0].situacao, 'aguardando');
    const [agendado] = await t.servico.listarAgendamentos(CONTA);
    assert.equal(agendado.situacao, 'disparada');
    assert.equal(agendado.disparadaEm, '2026-11-13T18:00:00.000Z');
    assert.deepEqual(await t.servico.verificarAgora(), []);
    assert.equal(t.fluxos.length, 1);
  });

  it('arquivo que sumiu até o horário: não abre, avisa o motivo e guarda no lembrete', async () => {
    const t = criarTudo();
    t.midia.set(CAMINHO_VIDEO, video());
    await t.servico.agendar(pedido(), '2026-11-13T18:00:00.000Z');
    t.midia.delete(CAMINHO_VIDEO);
    t.avancar(3 * 60 * 60_000);
    const [disparo] = await t.servico.verificarAgora();
    assert.equal(disparo.situacao, 'falhou');
    assert.match(disparo.motivo ?? '', /video\.mp4/);
    assert.equal(t.fluxos.length, 0);
    assert.equal(t.avisos[0].titulo, 'Não consegui preparar a publicação');
    const [agendado] = await t.servico.listarAgendamentos(CONTA);
    assert.match(agendado.motivo ?? '', /video\.mp4/);
    assert.deepEqual(await t.servico.listarPublicacoes(CONTA), []);
  });

  it('aba que não abre no horário vira motivo, sem registro', async () => {
    const t = criarTudo();
    t.midia.set(CAMINHO_VIDEO, video());
    await t.servico.agendar(pedido(), '2026-11-13T18:00:00.000Z');
    t.falharFluxo(new ErroApp('Não consegui abrir uma aba do Instagram.', 'LIMITE_ABAS'));
    t.avancar(3 * 60 * 60_000);
    const [disparo] = await t.servico.verificarAgora();
    assert.equal(disparo.motivo, 'Não consegui abrir uma aba do Instagram.');
    assert.deepEqual(await t.servico.listarPublicacoes(CONTA), []);
  });

  it('cancelar tira o lembrete da lista; cancelar de novo avisa que não existe', async () => {
    const t = criarTudo();
    t.midia.set(CAMINHO_VIDEO, video());
    const agendamento = await t.servico.agendar(pedido(), '2026-11-13T18:00:00.000Z');
    assert.deepEqual(await t.servico.cancelarAgendamento(CONTA, agendamento.id), []);
    const erro = await capturarErro(t.servico.cancelarAgendamento(CONTA, agendamento.id));
    assert.equal(erro.codigo, 'NAO_ENCONTRADO');
  });

  it('a verificação liga uma só passada periódica, e pararVerificacao a desliga', () => {
    const t = criarTudo();
    t.servico.iniciarVerificacao();
    t.servico.iniciarVerificacao();
    assert.equal(t.temporizadores().length, 1);
    t.servico.pararVerificacao();
    assert.equal(t.temporizadores().length, 0);
  });

  it('o lembrete fica guardado por conta: a outra conta não vê', async () => {
    const t = criarTudo();
    t.midia.set(CAMINHO_VIDEO, video());
    await t.servico.agendar(pedido(), '2026-11-13T18:00:00.000Z');
    assert.deepEqual(await t.servico.listarAgendamentos(OUTRA), []);
    assert.ok(t.disco.arquivos.has(`/dados/contas/${CONTA}/${NOME_ARQUIVO_AGENDAMENTOS}`));
  });
});

describe('Publicar: pergunta "Publicou?" e histórico', () => {
  it('"sim" vai para o histórico com a data da resposta; responder de novo não muda nada', async () => {
    const t = criarTudo();
    t.midia.set(CAMINHO_VIDEO, video());
    const registro = await t.servico.executar(pedido());
    const [confirmado] = await t.servico.confirmarPublicacao(CONTA, registro.id, true);
    assert.equal(confirmado.situacao, 'publicada');
    assert.equal(confirmado.confirmadaEm, AGORA_ISO);
    const [depois] = await t.servico.confirmarPublicacao(CONTA, registro.id, false);
    assert.equal(depois.situacao, 'publicada');
  });

  it('"não" descarta e a publicação sai da espera sem entrar no histórico', async () => {
    const t = criarTudo();
    t.midia.set(CAMINHO_VIDEO, video());
    const registro = await t.servico.executar(pedido());
    const [descartado] = await t.servico.confirmarPublicacao(CONTA, registro.id, false);
    assert.equal(descartado.situacao, 'descartada');
  });

  it('responder uma publicação que não existe é recusado', async () => {
    const t = criarTudo();
    const erro = await capturarErro(t.servico.confirmarPublicacao(CONTA, 'nao-existe', true));
    assert.equal(erro.codigo, 'NAO_ENCONTRADO');
  });
});

describe('Publicar: modelos de legenda', () => {
  it('salva, altera e exclui modelos; a lista vem com legendas antes das hashtags', async () => {
    const t = criarTudo();
    const primeiro = await t.servico.salvarModelo(CONTA, { nome: 'Zeta', tipo: 'hashtags', texto: '#a' });
    assert.deepEqual(primeiro.map((item) => item.nome), ['Zeta']);
    const lista = await t.servico.salvarModelo(CONTA, { nome: 'Alfa', tipo: 'legenda', texto: 'Oi' });
    assert.deepEqual(lista.map((item) => item.nome), ['Alfa', 'Zeta']);
    const alfa = lista[0];
    const alterada = await t.servico.salvarModelo(CONTA, { id: alfa.id, nome: 'Alfa 2', tipo: 'legenda', texto: 'Oi de novo' });
    assert.equal(alterada.find((item) => item.id === alfa.id)?.nome, 'Alfa 2');
    const restante = await t.servico.excluirModelo(CONTA, alfa.id);
    assert.deepEqual(restante.map((item) => item.nome), ['Zeta']);
  });

  it('modelo inválido, modelo inexistente e id desconhecido são recusados', async () => {
    const t = criarTudo();
    assert.equal((await capturarErro(t.servico.salvarModelo(CONTA, { nome: '', tipo: 'legenda', texto: 'x' }))).codigo, 'MODELO_INVALIDO');
    assert.equal((await capturarErro(t.servico.excluirModelo(CONTA, 'nao-existe'))).codigo, 'NAO_ENCONTRADO');
    assert.equal(
      (await capturarErro(t.servico.salvarModelo(CONTA, { id: 'nao-existe', nome: 'a', tipo: 'legenda', texto: 'x' }))).codigo,
      'NAO_ENCONTRADO',
    );
  });

  it('o limite de modelos por conta é respeitado', async () => {
    const t = criarTudo();
    for (let i = 0; i < LIMITE_MODELOS; i++) {
      await t.servico.salvarModelo(CONTA, { nome: `Modelo ${i}`, tipo: 'legenda', texto: 'x' });
    }
    const erro = await capturarErro(t.servico.salvarModelo(CONTA, { nome: 'Mais um', tipo: 'legenda', texto: 'x' }));
    assert.equal(erro.codigo, 'LIMITE_MODELOS');
  });

  it('item estragado no arquivo não some quando outro modelo é salvo', async () => {
    const t = criarTudo();
    const caminho = `/dados/contas/${CONTA}/${NOME_ARQUIVO_MODELOS}`;
    t.disco.arquivos.set(caminho, [{ lixo: true }]);
    const lista = await t.servico.salvarModelo(CONTA, { nome: 'Novo', tipo: 'legenda', texto: 'Oi' });
    assert.deepEqual(lista.map((item) => item.nome), ['Novo']);
    const noDisco = t.disco.arquivos.get(caminho) as unknown[];
    assert.equal(noDisco.length, 2);
    assert.deepEqual(noDisco[1], { lixo: true });
  });
});

describe('Publicar: leitura dos arquivos', () => {
  it('recusa o que não é foto ou vídeo do Instagram e junta caminhos repetidos', async () => {
    const t = criarTudo();
    t.midia.set(CAMINHO_FOTO, foto());
    const erro = await capturarErro(t.servico.lerArquivos(['C:/midia/animacao.gif']));
    assert.equal(erro.codigo, 'ARQUIVO_NAO_SUPORTADO');
    const lidos = await t.servico.lerArquivos([CAMINHO_FOTO, CAMINHO_FOTO]);
    assert.equal(lidos.length, 1);
    assert.equal(lidos[0].nome, 'foto.jpg');
  });
});
