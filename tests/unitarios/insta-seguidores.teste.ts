import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ErroApp } from '../../src/core/erros';
import { formatarDataHora } from '../../src/core/formatacao';
import { MINUTOS_DE_ESPERA } from '../../src/insta/nucleo/espera-instagram';
import {
  type AvisoDaPagina,
  calcularDatasDeSeguidores,
  calcularListas,
  numeroDoTextoDaLista,
  comparacaoPossivel,
  filtrarPorBusca,
  lerAberturaDaPagina,
  lerRodadaDaPagina,
  lerTextoDoLink,
  type ListaDaPagina,
  listaDoEndereco,
  listaTemGente,
  MENSAGEM_LISTA_VAZIA,
  MOTIVO_CANCELADO,
  MOTIVO_LISTA_LONGA,
  MOTIVO_TROCA_CONTA,
  type OpcoesPaginacao,
  paginarLista,
  paraCsv,
  type PessoaDaPagina,
  pessoaDaPagina,
  type RodadaDaPagina,
  resumirListas,
  resumoVazio,
  TETO_MINUTOS_POR_LISTA,
  TETO_RODADAS_POR_LISTA
} from '../../src/insta/nucleo/seguidores';
import {
  criarServicoSeguidores,
  type DepsSeguidores,
  type LeitorDaPagina,
  SNAPSHOTS_MAXIMOS,
  type ServicoSeguidores
} from '../../src/insta/nucleo/seguidores-servico';
import type {
  ContaId,
  PessoaInsta,
  ProgressoSincronizacao,
  SnapshotSeguidores,
  TipoLista
} from '../../src/insta/nucleo/tipos';

const CONTA = 'c0123456789ab';
const OUTRA_CONTA = 'c0123456789cd';
/** 27/10/2026 12:30 em Brasília (15:30 UTC). */
const AGORA = Date.parse('2026-10-27T15:30:00.000Z');
const MENSAGEM_IG_LIMITE = 'O Instagram pediu para esperar um pouco. Aguarde alguns minutos antes de tentar de novo.';
/** Mensagem da espera que a página registra no AGORA do teste (12:30 de Brasília) mais 60 minutos: 13:30. */
const MENSAGEM_DE_ESPERA_DA_CONTA = 'Esta conta está limitada pelo Instagram. O app só volta a tentar depois das 13:30.';

function erroDe(codigo: string) {
  return (erro: unknown): boolean => erro instanceof ErroApp && erro.codigo === codigo;
}

function pessoa(id: string, usuario: string, extras: Partial<PessoaInsta> = {}): PessoaInsta {
  return { id, usuario, nome: `Nome de ${usuario}`, privado: false, verificado: false, foto: null, ...extras };
}

/** Pessoas de id de..ate, com @usuário u<id>. */
function gente(de: number, ate: number): PessoaInsta[] {
  return Array.from({ length: ate - de + 1 }, (_, i) => pessoa(String(de + i), `u${de + i}`));
}

const usuariosDe = (pessoas: PessoaInsta[]): string[] => pessoas.map((p) => p.usuario);

/** Pessoa como a página do Instagram a devolve no diálogo. */
function dado(usuario: string, extras: Partial<PessoaDaPagina> = {}): PessoaDaPagina {
  return { usuario, nome: `Nome de ${usuario}`, foto: null, verificado: false, ...extras };
}

/** Pessoas u<de>..u<ate>, como o diálogo as mostra. */
function pessoasDe(de: number, ate: number): PessoaDaPagina[] {
  return Array.from({ length: ate - de + 1 }, (_, i) => dado(`u${de + i}`));
}

/** Rodada que a página devolveria: só as pessoas novas, o total até aqui, se acabou e se algo impediu. */
function rodadaDe(pessoas: PessoaDaPagina[], extras: Partial<RodadaDaPagina> = {}): RodadaDaPagina {
  return { pessoas, total: pessoas.length, fim: false, aviso: null, ...extras };
}

function snapshot(partes: {
  seguidores?: PessoaInsta[];
  seguindo?: PessoaInsta[];
  completoSeguidores?: boolean;
  completoSeguindo?: boolean;
  em?: string;
}): SnapshotSeguidores {
  return {
    em: partes.em ?? '2026-10-27T15:30:00.000Z',
    seguidores: partes.seguidores ?? [],
    seguindo: partes.seguindo ?? [],
    completoSeguidores: partes.completoSeguidores ?? true,
    completoSeguindo: partes.completoSeguindo ?? true
  };
}

interface Contagem {
  abrir: number;
  rodadas: number;
  fechar: number;
}

/** Opções de paginarLista para os testes: rodadas em fila, abrir e fechar contados, sem cancelamento. */
function opcoesPadrao(
  rodadas: RodadaDaPagina[],
  extras: Partial<OpcoesPaginacao> = {}
): { opcoes: OpcoesPaginacao; contagem: Contagem } {
  const contagem: Contagem = { abrir: 0, rodadas: 0, fechar: 0 };
  const opcoes: OpcoesPaginacao = {
    abrir: async () => {
      contagem.abrir += 1;
      return null;
    },
    rodada: async () => {
      const proxima = rodadas[contagem.rodadas];
      contagem.rodadas += 1;
      if (proxima === undefined) throw new Error('O teste pediu mais rodadas do que preparou.');
      return proxima;
    },
    fechar: async () => {
      contagem.fechar += 1;
    },
    cancelado: () => false,
    naTela: () => true,
    limite: 100,
    aoProgresso: () => undefined,
    ...extras
  };
  return { opcoes, contagem };
}

interface Listas {
  seguidores: PessoaInsta[];
  seguindo: PessoaInsta[];
}

interface OpcoesAmbiente {
  /** Endereço da página da conta (para Extrair lista aberta). */
  endereco?: string;
  seguidores?: PessoaInsta[];
  seguindo?: PessoaInsta[];
  /** Pessoas que a página mostra por rodada. Padrão: 2. */
  porRodada?: number;
  limitePorLeitura?: number;
  /** Aviso que a página dá numa rodada: recebe a lista e o número da rodada nela. */
  avisoNaRodada?: (lista: ListaDaPagina, rodada: number) => AvisoDaPagina | null;
  /** Registra a espera da conta (como o 429 da estatística, no meio da leitura) antes desta rodada, quando devolve true. */
  registrarEsperaAntes?: (lista: ListaDaPagina, rodada: number) => boolean;
  /** Roda antes de cada rodada. Recebe o serviço, para cancelar ou trocar de conta no meio. */
  aoRodada?: (servico: ServicoSeguidores, lista: ListaDaPagina, rodada: number) => Promise<void> | void;
  /** Roda a cada pausa entre as duas listas. */
  aoEsperar?: (servico: ServicoSeguidores) => Promise<void> | void;
  /** @usuário guardado da conta. Padrão: 'minha.conta'. */
  usuarioGuardado?: (contaId: ContaId) => string | null;
  /** Lê o @usuário da barra lateral da página. Padrão: não acha (nulo). */
  lerUsuarioDaPagina?: (contaId: ContaId) => Promise<string | null>;
  /** A conta ainda existe? Padrão: sim. */
  contaExiste?: () => boolean;
  /** A conta está logada? Padrão: sim. */
  estaLogada?: () => boolean;
  /** A conta está na tela? Padrão: sim. */
  naTela?: () => boolean;
  /** Texto do link da lista no perfil, por lista. Padrão: nenhum (nulo), como quando a página não mostra a contagem. */
  textoDoLinkDaLista?: (lista: ListaDaPagina) => string | null;
}

/** O que a página fez, para os testes conferirem. */
interface Log {
  perfis: string[];
  voltas: number;
  aberturas: ListaDaPagina[];
  fechamentos: number;
  rodadas: ListaDaPagina[];
}

interface Ambiente {
  servico: ServicoSeguidores;
  /** Dependências usadas pelo serviço. Permite montar outro serviço sobre o mesmo "disco". */
  deps: DepsSeguidores;
  /** Listas que a página mostra. Pode trocar entre uma sincronização e outra. */
  listas: Listas;
  /** Snapshots guardados por conta, como ficaram no "disco". */
  snapshots: Map<ContaId, SnapshotSeguidores[]>;
  progresso: ProgressoSincronizacao[];
  textos: { nome: string; conteudo: string }[];
  log: Log;
  esperas: { quantas: number };
  relogio: { agora: number };
}

/** Serviço com dependências falsas: a página simulada, o @ guardado falso, disco em memória e relógio controlado. */
function montar(opcoes: OpcoesAmbiente = {}): Ambiente {
  const listas: Listas = { seguidores: opcoes.seguidores ?? [], seguindo: opcoes.seguindo ?? [] };
  const porRodada = opcoes.porRodada ?? 2;
  const snapshots = new Map<ContaId, SnapshotSeguidores[]>();
  const progresso: ProgressoSincronizacao[] = [];
  const textos: { nome: string; conteudo: string }[] = [];
  const relogio = { agora: AGORA };
  const esperas = { quantas: 0 };
  /** Espera guardada da conta (no app, o disco). A página a registra quando o Instagram pede espera. */
  const espera: { ate: Date | null } = { ate: null };
  const log: Log = { perfis: [], voltas: 0, aberturas: [], fechamentos: 0, rodadas: [] };
  const ref: { servico: ServicoSeguidores | null } = { servico: null };
  let listaAberta: ListaDaPagina = 'seguidores';
  let cursor = 0;
  let rodadasNaLista = 0;

  const pagina: LeitorDaPagina = {
    async irAoPerfil(_contaId, usuario) {
      log.perfis.push(usuario);
      return async () => {
        log.voltas += 1;
      };
    },
    async abrirLista(_contaId, _usuario, lista) {
      log.aberturas.push(lista);
      listaAberta = lista;
      cursor = 0;
      rodadasNaLista = 0;
      return null;
    },
    async rodada() {
      const lista = listaAberta;
      rodadasNaLista += 1;
      log.rodadas.push(lista);
      if (opcoes.registrarEsperaAntes?.(lista, rodadasNaLista)) {
        espera.ate = new Date(relogio.agora + MINUTOS_DE_ESPERA * 60_000);
      }
      await opcoes.aoRodada?.(ref.servico as ServicoSeguidores, lista, rodadasNaLista);
      const aviso = opcoes.avisoNaRodada?.(lista, rodadasNaLista) ?? null;
      if (aviso !== null) {
        // Como o processo principal faz: o pedido de espera vira a espera guardada da conta, por 60 minutos.
        if (aviso === 'espera') espera.ate = new Date(relogio.agora + MINUTOS_DE_ESPERA * 60_000);
        return rodadaDe([], { total: cursor, aviso });
      }
      const todas = listas[lista];
      const fatia = todas.slice(cursor, cursor + porRodada);
      cursor += fatia.length;
      return rodadaDe(
        fatia.map((p) => dado(p.usuario, { nome: p.nome, foto: p.foto ?? null, verificado: p.verificado })),
        { total: cursor, fim: cursor >= todas.length }
      );
    },
    async fecharLista() {
      log.fechamentos += 1;
    },
    naTela: () => (opcoes.naTela ?? (() => true))(),
    textoDoLinkDaLista: async (_contaId, _usuario, lista) => opcoes.textoDoLinkDaLista?.(lista) ?? null,
    enderecoAtual: async () => opcoes.endereco ?? null,
    async adotarLista(_contaId, _usuario, lista) {
      log.aberturas.push(lista);
      listaAberta = lista;
      cursor = 0;
      rodadasNaLista = 0;
      return null;
    },
    async soltarLista() {
      log.fechamentos += 1;
    }
  };

  const deps: DepsSeguidores = {
    usuarioGuardado: opcoes.usuarioGuardado ?? (() => 'minha.conta'),
    lerUsuarioDaPagina: opcoes.lerUsuarioDaPagina ?? (async () => null),
    pagina,
    espera: {
      ateQuando: async () => (espera.ate !== null && espera.ate.getTime() > relogio.agora ? espera.ate : null)
    },
    lerSnapshots: async (contaId) => [...(snapshots.get(contaId) ?? [])],
    gravarSnapshots: async (contaId, lista) => {
      snapshots.set(contaId, lista);
    },
    esperar: async () => {
      esperas.quantas += 1;
      await opcoes.aoEsperar?.(ref.servico as ServicoSeguidores);
    },
    agora: () => new Date(relogio.agora),
    emitirProgresso: (progressoAtual) => {
      progresso.push(progressoAtual);
    },
    gravarTexto: async (nomeArquivo, conteudo) => {
      textos.push({ nome: nomeArquivo, conteudo });
      return `C:\\Documentos\\ARTHENA Insta\\Exportações\\${nomeArquivo}`;
    },
    contaExiste: opcoes.contaExiste,
    estaLogada: opcoes.estaLogada,
    limitePorLeitura: opcoes.limitePorLeitura ?? 10_000
  };
  const servico = criarServicoSeguidores(deps);
  ref.servico = servico;
  return { servico, deps, listas, snapshots, progresso, textos, log, esperas, relogio };
}

describe('espera do Instagram no meio da leitura', () => {
  it('espera registrada no meio da leitura: a rodada seguinte não sai, a leitura fica incompleta e a mensagem leva a hora', async () => {
    const amb = montar({
      seguidores: gente(1, 10),
      porRodada: 2,
      registrarEsperaAntes: (lista, rodada) => lista === 'seguidores' && rodada === 2
    });
    await amb.servico.sincronizar(CONTA);
    assert.deepEqual(amb.log.rodadas, ['seguidores', 'seguidores'], 'a terceira rodada não sai');
    assert.deepEqual(amb.log.aberturas, ['seguidores'], 'a lista de seguindo nem abre');
    assert.equal(amb.snapshots.get(CONTA)?.at(-1)?.completoSeguidores, false);
    assert.equal(amb.progresso.at(-1)?.mensagem, MENSAGEM_DE_ESPERA_DA_CONTA);
  });

  it('espera registrada enquanto a lista de seguidores termina: a lista de seguindo não abre', async () => {
    const amb = montar({
      seguidores: gente(1, 2),
      seguindo: gente(1, 2),
      porRodada: 10,
      registrarEsperaAntes: (lista, rodada) => lista === 'seguidores' && rodada === 1
    });
    await amb.servico.sincronizar(CONTA);
    assert.deepEqual(amb.log.aberturas, ['seguidores']);
    assert.equal(amb.progresso.at(-1)?.mensagem, MENSAGEM_DE_ESPERA_DA_CONTA);
  });

  it('sem espera, as duas listas são lidas até o fim', async () => {
    const amb = montar({ seguidores: gente(1, 3), seguindo: gente(1, 2), porRodada: 10 });
    await amb.servico.sincronizar(CONTA);
    assert.deepEqual(amb.log.aberturas, ['seguidores', 'seguindo']);
  });

  it('paginarLista com espera ativa antes de abrir: a lista não abre e a página não é tocada', async () => {
    const { opcoes, contagem } = opcoesPadrao([], { esperaAtiva: async () => true });
    const resultado = await paginarLista(opcoes);
    assert.equal(resultado.espera, true);
    assert.equal(resultado.completo, false);
    assert.deepEqual(contagem, { abrir: 0, rodadas: 0, fechar: 0 });
  });

  it('paginarLista com espera que chega depois da primeira rodada: a segunda não sai', async () => {
    let checagens = 0;
    const primeira = rodadaDe([dado('ana'), dado('bia')], { total: 2, fim: false });
    const { opcoes, contagem } = opcoesPadrao([primeira], {
      // Conferida antes de abrir, antes da 1ª rodada e antes da 2ª: a partir da terceira, a espera está ativa.
      esperaAtiva: async () => {
        checagens += 1;
        return checagens >= 3;
      }
    });
    const resultado = await paginarLista(opcoes);
    assert.equal(contagem.rodadas, 1);
    assert.equal(resultado.espera, true);
    assert.deepEqual(
      resultado.pessoas.map((pessoa) => pessoa.usuario),
      ['ana', 'bia']
    );
    assert.equal(contagem.fechar, 1, 'o diálogo que abriu é fechado ao sair');
  });
});

describe('lerRodadaDaPagina e lerAberturaDaPagina', () => {
  it('lê pessoas, mantém só foto https e corta o nome em 120 caracteres', () => {
    const rodada = lerRodadaDaPagina({
      pessoas: [
        { usuario: 'ana', nome: '  Ana Souza  ', foto: 'https://cdn.exemplo.test/a.jpg', verificado: true },
        { usuario: 'bruno', nome: 'x'.repeat(200), foto: 'javascript:alert(1)', verificado: false },
        'lixo',
        null
      ],
      total: 2,
      fim: false,
      aviso: null
    });
    assert.deepEqual(rodada.pessoas, [
      { usuario: 'ana', nome: 'Ana Souza', foto: 'https://cdn.exemplo.test/a.jpg', verificado: true },
      { usuario: 'bruno', nome: 'x'.repeat(120), foto: null, verificado: false }
    ]);
    assert.equal(rodada.total, 2);
    assert.equal(rodada.fim, false);
    assert.equal(rodada.aviso, null);
  });

  it('forma que o app não reconhece vira falha, e aviso desconhecido também', () => {
    assert.deepEqual(lerRodadaDaPagina(null), { pessoas: [], total: 0, fim: false, aviso: 'falha' });
    assert.deepEqual(lerRodadaDaPagina({ pessoas: 'não é lista' }), { pessoas: [], total: 0, fim: false, aviso: 'falha' });
    assert.equal(lerRodadaDaPagina({ pessoas: [], aviso: 'qualquer-coisa' }).aviso, 'falha');
  });

  it('aviso conhecido passa; sem aviso fica nulo', () => {
    assert.equal(lerRodadaDaPagina({ pessoas: [], fim: true, aviso: 'espera' }).aviso, 'espera');
    assert.equal(lerRodadaDaPagina({ pessoas: [] }).aviso, null);
  });

  it('abertura: nulo quando abriu; aviso conhecido passa; resposta estranha vira falha', () => {
    assert.equal(lerAberturaDaPagina({ aviso: null }), null);
    assert.equal(lerAberturaDaPagina({}), null);
    assert.equal(lerAberturaDaPagina({ aviso: 'sem-lista' }), 'sem-lista');
    assert.equal(lerAberturaDaPagina(null), 'falha');
    assert.equal(lerAberturaDaPagina({ aviso: 'xpto' }), 'falha');
  });
});

describe('pessoaDaPagina', () => {
  it('o id é o @ em minúsculas; o diálogo não diz se a conta é privada', () => {
    assert.deepEqual(
      pessoaDaPagina(dado('Ana.Souza', { nome: 'Ana Souza', verificado: true, foto: 'https://cdn.exemplo.test/a.jpg' })),
      {
        id: 'ana.souza',
        usuario: 'Ana.Souza',
        nome: 'Ana Souza',
        privado: null,
        verificado: true,
        foto: 'https://cdn.exemplo.test/a.jpg'
      }
    );
  });

  it('usuário fora do formato do Instagram não entra', () => {
    assert.equal(pessoaDaPagina(dado('exemplo<img>')), null);
    assert.equal(pessoaDaPagina(dado('')), null);
  });
});

describe('paginarLista', () => {
  it('lê todas as rodadas até a página dizer que acabou, e fecha o diálogo no fim', async () => {
    const progresso: number[] = [];
    const { opcoes, contagem } = opcoesPadrao(
      [rodadaDe(pessoasDe(1, 2)), rodadaDe(pessoasDe(3, 4)), rodadaDe(pessoasDe(5, 5), { fim: true })],
      {
        aoProgresso: (lidos) => {
          progresso.push(lidos);
        }
      }
    );
    const resultado = await paginarLista(opcoes);
    assert.deepEqual(usuariosDe(resultado.pessoas), ['u1', 'u2', 'u3', 'u4', 'u5']);
    assert.equal(resultado.completo, true);
    assert.equal(resultado.motivo, null);
    assert.equal(resultado.espera, false);
    assert.deepEqual(progresso, [2, 4, 5]);
    assert.deepEqual(contagem, { abrir: 1, rodadas: 3, fechar: 1 });
  });

  it('não conta a mesma pessoa duas vezes, mesmo em rodadas diferentes', async () => {
    const { opcoes } = opcoesPadrao([
      rodadaDe([dado('u1'), dado('u2')]),
      rodadaDe([dado('u2'), dado('u3')], { fim: true })
    ]);
    const resultado = await paginarLista(opcoes);
    assert.deepEqual(resultado.pessoas.map((p) => p.id), ['u1', 'u2', 'u3']);
    assert.equal(resultado.completo, true);
  });

  it('para ao chegar no limite, avisa e não pede mais rodadas', async () => {
    const { opcoes, contagem } = opcoesPadrao(
      [rodadaDe(pessoasDe(1, 2)), rodadaDe(pessoasDe(3, 4))],
      { limite: 3 }
    );
    const resultado = await paginarLista(opcoes);
    assert.deepEqual(usuariosDe(resultado.pessoas), ['u1', 'u2', 'u3']);
    assert.equal(resultado.completo, false);
    assert.equal(resultado.motivo, 'Limite de 3 pessoas por leitura.');
    assert.equal(contagem.rodadas, 2);
  });

  it(`teto de ${TETO_RODADAS_POR_LISTA} rodadas por lista: para, fica incompleta e avisa que a lista é longa`, async () => {
    const { opcoes, contagem } = opcoesPadrao(Array.from({ length: TETO_RODADAS_POR_LISTA }, () => rodadaDe([])));
    const resultado = await paginarLista(opcoes);
    assert.equal(resultado.completo, false);
    assert.equal(resultado.motivo, MOTIVO_LISTA_LONGA);
    assert.equal(contagem.rodadas, TETO_RODADAS_POR_LISTA, 'não pede a rodada que passa do teto');
    assert.equal(contagem.fechar, 1, 'fecha o diálogo ao parar');
  });

  it(`teto de ${TETO_MINUTOS_POR_LISTA} minutos por lista: para quando o relógio passa do teto`, async () => {
    let relogio = 0;
    const { opcoes, contagem } = opcoesPadrao([], { agora: () => relogio });
    opcoes.rodada = async () => {
      contagem.rodadas += 1;
      relogio += 30 * 60_000;
      return rodadaDe([]);
    };
    const resultado = await paginarLista(opcoes);
    assert.equal(resultado.completo, false);
    assert.equal(resultado.motivo, MOTIVO_LISTA_LONGA);
    assert.equal(contagem.rodadas, 2, 'rodadas aos 0 e aos 30 minutos; aos 60 o teto para');
  });

  it('limite grande aparece com separador de milhar', async () => {
    const { opcoes } = opcoesPadrao([rodadaDe(pessoasDe(1, 10_001))], { limite: 10_000 });
    const resultado = await paginarLista(opcoes);
    assert.equal(resultado.pessoas.length, 10_000);
    assert.equal(resultado.completo, false);
    assert.equal(resultado.motivo, 'Limite de 10.000 pessoas por leitura.');
  });

  it('cancelado no meio devolve o que já leu, não pede a próxima rodada e fecha o diálogo', async () => {
    let cancelar = false;
    const { opcoes, contagem } = opcoesPadrao(
      [rodadaDe([dado('u1'), dado('u2')]), rodadaDe([dado('u3')], { fim: true })],
      {
        cancelado: () => cancelar,
        aoProgresso: () => {
          cancelar = true;
        }
      }
    );
    const resultado = await paginarLista(opcoes);
    assert.deepEqual(usuariosDe(resultado.pessoas), ['u1', 'u2']);
    assert.equal(resultado.completo, false);
    assert.equal(resultado.motivo, MOTIVO_CANCELADO);
    assert.equal(contagem.rodadas, 1);
    assert.equal(contagem.fechar, 1);
  });

  it('pedido de espera do Instagram no meio para a leitura e guarda o que já foi lido', async () => {
    const { opcoes, contagem } = opcoesPadrao([rodadaDe([dado('u1'), dado('u2')]), rodadaDe([], { aviso: 'espera' })]);
    const resultado = await paginarLista(opcoes);
    assert.deepEqual(usuariosDe(resultado.pessoas), ['u1', 'u2']);
    assert.equal(resultado.completo, false);
    assert.equal(resultado.motivo, MENSAGEM_IG_LIMITE);
    assert.equal(resultado.espera, true);
    assert.equal(contagem.rodadas, 2);
  });

  it('pedido de espera logo na primeira rodada: lista vazia, incompleta e com espera', async () => {
    const { opcoes } = opcoesPadrao([rodadaDe([], { aviso: 'espera' })]);
    assert.deepEqual(await paginarLista(opcoes), {
      pessoas: [],
      completo: false,
      motivo: MENSAGEM_IG_LIMITE,
      espera: true
    });
  });

  it('aviso ao abrir: nada lido, motivo da página, e tenta fechar o diálogo', async () => {
    const { opcoes, contagem } = opcoesPadrao([], { abrir: async () => 'sem-lista' });
    const resultado = await paginarLista(opcoes);
    assert.deepEqual(resultado, {
      pessoas: [],
      completo: false,
      motivo: 'Não consegui abrir a lista na conta. Tente de novo.',
      espera: false
    });
    assert.equal(contagem.rodadas, 0);
    assert.equal(contagem.fechar, 1);
  });

  it('conta fora da tela no começo: não abre a lista e não lê nada', async () => {
    const { opcoes, contagem } = opcoesPadrao([rodadaDe([dado('u1')], { fim: true })], { naTela: () => false });
    const resultado = await paginarLista(opcoes);
    assert.deepEqual(resultado, { pessoas: [], completo: false, motivo: MOTIVO_TROCA_CONTA, espera: false });
    assert.equal(contagem.abrir, 0);
    assert.equal(contagem.rodadas, 0);
  });

  it('conta que sai da tela no meio: para antes da próxima rodada e fecha o diálogo', async () => {
    let ativa = true;
    const { opcoes, contagem } = opcoesPadrao(
      [rodadaDe([dado('u1'), dado('u2')]), rodadaDe([dado('u3')], { fim: true })],
      {
        naTela: () => ativa,
        aoProgresso: () => {
          ativa = false;
        }
      }
    );
    const resultado = await paginarLista(opcoes);
    assert.deepEqual(usuariosDe(resultado.pessoas), ['u1', 'u2']);
    assert.equal(resultado.completo, false);
    assert.equal(resultado.motivo, MOTIVO_TROCA_CONTA);
    assert.equal(contagem.rodadas, 1);
    assert.equal(contagem.fechar, 1);
  });

  it('erro numa rodada sem ninguém lido é relançado', async () => {
    const { opcoes } = opcoesPadrao([], {
      rodada: async () => {
        throw new ErroApp('Não consegui falar com o Instagram. Confira a internet e tente de novo.', 'IG_REDE');
      }
    });
    await assert.rejects(paginarLista(opcoes), erroDe('IG_REDE'));
  });

  it('erro numa rodada depois de já ter lido alguém devolve o parcial com a mensagem', async () => {
    let chamadas = 0;
    const { opcoes } = opcoesPadrao([], {
      rodada: async () => {
        chamadas += 1;
        if (chamadas === 1) return rodadaDe([dado('u1')]);
        throw new ErroApp('O Instagram respondeu com erro (500). Tente de novo mais tarde.', 'IG_FALHA');
      }
    });
    const resultado = await paginarLista(opcoes);
    assert.deepEqual(resultado, {
      pessoas: [pessoaDaPagina(dado('u1')) as PessoaInsta],
      completo: false,
      motivo: 'O Instagram respondeu com erro (500). Tente de novo mais tarde.',
      espera: false
    });
  });

  it('fechar que falha não estraga o resultado da leitura', async () => {
    const { opcoes } = opcoesPadrao([rodadaDe([dado('u1')], { fim: true })], {
      fechar: async () => {
        throw new Error('falhou ao fechar');
      }
    });
    const resultado = await paginarLista(opcoes);
    assert.equal(resultado.completo, true);
    assert.deepEqual(usuariosDe(resultado.pessoas), ['u1']);
  });
});

describe('calcularListas', () => {
  const ana = pessoa('1', 'ana');
  const bruno = pessoa('2', 'bruno');
  const carla = pessoa('3', 'carla');
  const dani = pessoa('4', 'dani');
  const eva = pessoa('5', 'Eva');
  const zeca = pessoa('9', 'zeca');
  const atual = snapshot({ seguidores: [ana, bruno, carla], seguindo: [bruno, dani, eva] });
  const anterior = snapshot({ seguidores: [ana, bruno, zeca], em: '2026-10-26T15:30:00.000Z' });

  it('separa quem não segue de volta, quem eu não sigo de volta e mútuos, e compara com a anterior', () => {
    const listas = calcularListas(atual, anterior);
    assert.deepEqual(usuariosDe(listas['nao-seguem-de-volta']), ['dani', 'Eva']);
    assert.deepEqual(usuariosDe(listas['eu-nao-sigo-de-volta']), ['ana', 'carla']);
    assert.deepEqual(usuariosDe(listas.mutuos), ['bruno']);
    assert.deepEqual(usuariosDe(listas['novos-seguidores']), ['carla']);
    assert.deepEqual(usuariosDe(listas['deixaram-de-seguir']), ['zeca']);
    assert.deepEqual(usuariosDe(listas.seguidores), ['ana', 'bruno', 'carla']);
    assert.deepEqual(usuariosDe(listas.seguindo), ['bruno', 'dani', 'Eva'], 'ordem A-Z sem diferenciar maiúscula');
  });

  it('sem sincronização anterior, novos e deixaram ficam vazios e as outras listas saem', () => {
    const listas = calcularListas(atual, null);
    assert.deepEqual(listas['novos-seguidores'], []);
    assert.deepEqual(listas['deixaram-de-seguir'], []);
    assert.equal(listas.mutuos.length, 1);
  });

  it('leitura de seguidores incompleta, na atual ou na anterior, deixa novos e deixaram vazios', () => {
    const atualIncompleta = calcularListas({ ...atual, completoSeguidores: false }, anterior);
    assert.deepEqual(atualIncompleta['novos-seguidores'], []);
    assert.deepEqual(atualIncompleta['deixaram-de-seguir'], []);
    const anteriorIncompleta = calcularListas(atual, { ...anterior, completoSeguidores: false });
    assert.deepEqual(anteriorIncompleta['novos-seguidores'], []);
    assert.deepEqual(anteriorIncompleta['deixaram-de-seguir'], []);
  });

  it('leitura de seguindo incompleta: não seguem de volta e mútuos saem com o que foi lido; eu não sigo de volta fica vazio', () => {
    const listas = calcularListas({ ...atual, completoSeguindo: false }, anterior);
    assert.deepEqual(usuariosDe(listas['nao-seguem-de-volta']), ['dani', 'Eva'], 'seguidores completos: quem foi lido em seguindo e não segue');
    assert.deepEqual(listas['eu-nao-sigo-de-volta'], [], 'precisa de seguindo completo');
    assert.deepEqual(usuariosDe(listas.mutuos), ['bruno']);
    assert.deepEqual(listas['novos-seguidores'], [], 'novos e deixaram exigem a leitura atual completa, seguidores e seguindo');
    assert.deepEqual(listas['deixaram-de-seguir'], []);
    assert.deepEqual(usuariosDe(listas.seguindo), ['bruno', 'dani', 'Eva'], 'seguindo mostra o que foi lido');
  });

  it('leitura de seguidores incompleta: eu não sigo de volta e mútuos saem com o que foi lido; não seguem de volta fica vazio', () => {
    const listas = calcularListas({ ...atual, completoSeguidores: false }, anterior);
    assert.deepEqual(listas['nao-seguem-de-volta'], [], 'precisa de seguidores completo');
    assert.deepEqual(usuariosDe(listas['eu-nao-sigo-de-volta']), ['ana', 'carla']);
    assert.deepEqual(usuariosDe(listas.mutuos), ['bruno']);
    assert.deepEqual(usuariosDe(listas.seguidores), ['ana', 'bruno', 'carla'], 'seguidores mostra o que foi lido');
  });

  it('compara pelo @ e não pelo id: base da API (id numérico) e leitura da página (id = @) batem', () => {
    const daApi = snapshot({ seguidores: [pessoa('1234567', 'Ana'), pessoa('7654321', 'bruno')] });
    const daPagina = snapshot({
      seguidores: [pessoa('ana', 'ana'), pessoa('bruno', 'bruno'), pessoa('carla', 'carla')],
      seguindo: [pessoa('ana', 'ana')]
    });
    const listas = calcularListas(daPagina, daApi);
    assert.deepEqual(usuariosDe(listas['novos-seguidores']), ['carla'], 'só a Carla é nova: Ana e bruno já estavam');
    assert.deepEqual(listas['deixaram-de-seguir'], [], 'ninguém deixou de seguir');
  });

  it('base com seguindo incompleto, ou sem nenhuma pessoa em seguidores: novos e deixaram ficam vazios', () => {
    const baseSemSeguindo = { ...anterior, completoSeguindo: false };
    const baseVazia = snapshot({ seguidores: [], em: '2026-10-26T15:30:00.000Z' });
    for (const base of [baseSemSeguindo, baseVazia]) {
      const listas = calcularListas(atual, base);
      assert.deepEqual(listas['novos-seguidores'], []);
      assert.deepEqual(listas['deixaram-de-seguir'], []);
      assert.equal(listas.mutuos.length, 1, 'as listas da leitura atual continuam valendo');
    }
  });
});

describe('comparacaoPossivel: novos e deixaram de seguir só com as duas leituras completas', () => {
  const atualCompleta = snapshot({ seguidores: [pessoa('1', 'ana')] });
  const baseCompleta = snapshot({ seguidores: [pessoa('1', 'ana')] });

  it('vale com a leitura atual e a base completas, e a base com pelo menos uma pessoa', () => {
    assert.equal(comparacaoPossivel(atualCompleta, baseCompleta), true);
  });

  it('não vale sem base (primeira leitura)', () => {
    assert.equal(comparacaoPossivel(atualCompleta, null), false);
  });

  it('não vale com a leitura atual incompleta, em seguidores ou em seguindo', () => {
    assert.equal(comparacaoPossivel({ ...atualCompleta, completoSeguidores: false }, baseCompleta), false);
    assert.equal(comparacaoPossivel({ ...atualCompleta, completoSeguindo: false }, baseCompleta), false);
  });

  it('não vale com a base incompleta, em seguidores ou em seguindo', () => {
    assert.equal(comparacaoPossivel(atualCompleta, { ...baseCompleta, completoSeguidores: false }), false);
    assert.equal(comparacaoPossivel(atualCompleta, { ...baseCompleta, completoSeguindo: false }), false);
  });

  it('não vale com a base vazia: zero seguidores lidos não serve de base', () => {
    assert.equal(comparacaoPossivel(atualCompleta, snapshot({ seguidores: [] })), false);
  });
});

describe('resumirListas e resumoVazio', () => {
  it('conta cada lista e guarda as datas e a completude', () => {
    const atual = snapshot({
      seguidores: [pessoa('1', 'ana'), pessoa('2', 'bruno'), pessoa('3', 'carla')],
      seguindo: [pessoa('2', 'bruno'), pessoa('4', 'dani'), pessoa('5', 'Eva')]
    });
    const anterior = snapshot({
      seguidores: [pessoa('1', 'ana'), pessoa('2', 'bruno'), pessoa('9', 'zeca')],
      em: '2026-10-26T15:30:00.000Z'
    });
    const resumo = resumirListas(calcularListas(atual, anterior), atual, anterior);
    assert.equal(resumo.temDados, true);
    assert.equal(resumo.ultimaEm, atual.em);
    assert.equal(resumo.anteriorEm, anterior.em);
    assert.deepEqual(resumo.totais, {
      'nao-seguem-de-volta': 2,
      'eu-nao-sigo-de-volta': 2,
      mutuos: 1,
      'novos-seguidores': 1,
      'deixaram-de-seguir': 1,
      'historico-deixaram': 0,
      seguidores: 3,
      seguindo: 3
    });
    assert.equal(resumo.completoSeguidores, true);
    assert.equal(resumo.completoSeguindo, true);
    assert.equal(resumo.comparacaoDisponivel, true);
  });

  it('base incompleta: a comparação fica indisponível, e a base continua sendo a leitura anterior', () => {
    const atual = snapshot({ seguidores: [pessoa('1', 'ana')] });
    const anterior = snapshot({ seguidores: [pessoa('1', 'ana')], completoSeguindo: false, em: '2026-10-26T15:30:00.000Z' });
    const resumo = resumirListas(calcularListas(atual, anterior), atual, anterior);
    assert.equal(resumo.comparacaoDisponivel, false);
    assert.equal(resumo.anteriorEm, anterior.em);
  });

  it('resumo vazio tem zeros, temDados falso e sem espera', () => {
    assert.deepEqual(resumoVazio(), {
      temDados: false,
      ultimaEm: null,
      anteriorEm: null,
      totais: {
        'nao-seguem-de-volta': 0,
        'eu-nao-sigo-de-volta': 0,
        mutuos: 0,
        'novos-seguidores': 0,
        'deixaram-de-seguir': 0,
        'historico-deixaram': 0,
        seguidores: 0,
        seguindo: 0
      },
      completoSeguidores: false,
      completoSeguindo: false,
      comparacaoDisponivel: false,
      esperaAte: null
    });
  });
});

describe('filtrarPorBusca', () => {
  const lista = [
    pessoa('1', 'joao.silva', { nome: 'João Silva' }),
    pessoa('2', 'maria_luz', { nome: 'Maria' }),
    pessoa('3', 'ana.k', { nome: 'Ângela Reis' })
  ];

  it('busca vazia devolve tudo', () => {
    assert.deepEqual(filtrarPorBusca(lista, '   '), lista);
  });

  it('ignora acento e maiúscula, e procura no usuário e no nome', () => {
    assert.deepEqual(usuariosDe(filtrarPorBusca(lista, 'JOAO')), ['joao.silva']);
    assert.deepEqual(usuariosDe(filtrarPorBusca(lista, 'angela')), ['ana.k']);
    assert.deepEqual(usuariosDe(filtrarPorBusca(lista, 'LUZ')), ['maria_luz']);
    assert.deepEqual(usuariosDe(filtrarPorBusca(lista, 'silva')), ['joao.silva']);
    assert.deepEqual(filtrarPorBusca(lista, 'ninguém'), []);
  });
});

describe('paraCsv', () => {
  it('começa com BOM, tem cabeçalho, usa ; e quebra linha em CRLF', () => {
    const csv = paraCsv([pessoa('1', 'ana', { nome: 'Ana Souza', privado: true })]);
    assert.equal(csv.charCodeAt(0), 0xfeff);
    assert.deepEqual(csv.slice(1).split('\r\n'), [
      'usuario;nome;privado;verificado;id;link;seguindo_desde;deixou_de_seguir_em',
      'ana;Ana Souza;sim;não;1;https://www.instagram.com/ana/;;',
      ''
    ]);
  });

  it('privado desconhecido (nulo) sai vazio no CSV, e não como "não"', () => {
    const csv = paraCsv([pessoa('1', 'ana', { nome: 'Ana', privado: null })]);
    assert.equal(csv.slice(1).split('\r\n')[1], 'ana;Ana;;não;1;https://www.instagram.com/ana/;;');
  });

  it('põe o campo entre aspas quando tem ;, aspas ou quebra de linha, e dobra as aspas', () => {
    const csv = paraCsv([pessoa('1', 'ana', { nome: 'Ana; "Vendas"\nLinha 2' })]);
    assert.equal(
      csv.slice(1).split('\r\n')[1],
      'ana;"Ana; ""Vendas""\nLinha 2";não;não;1;https://www.instagram.com/ana/;;'
    );
  });

  it('protege contra fórmula: texto que começa com = + - @ ou tab ganha apóstrofo', () => {
    const csv = paraCsv([
      pessoa('1', 'ana', { nome: '=HYPERLINK("http://x")' }),
      pessoa('2', 'bruno', { nome: '+55 11' }),
      pessoa('3', 'carla', { nome: '-1' }),
      pessoa('4', 'dani', { nome: '@admin' }),
      pessoa('5', 'eva', { nome: '\tCMD' })
    ]);
    const linhas = csv.slice(1).split('\r\n');
    assert.equal(linhas[1], 'ana;"\'=HYPERLINK(""http://x"")";não;não;1;https://www.instagram.com/ana/;;');
    assert.equal(linhas[2], "bruno;'+55 11;não;não;2;https://www.instagram.com/bruno/;;");
    assert.equal(linhas[3], "carla;'-1;não;não;3;https://www.instagram.com/carla/;;");
    assert.equal(linhas[4], "dani;'@admin;não;não;4;https://www.instagram.com/dani/;;");
    assert.equal(linhas[5], "eva;'\tCMD;não;não;5;https://www.instagram.com/eva/;;");
  });
});

describe('criarServicoSeguidores', () => {
  it('sincroniza seguidores (3 rodadas) e depois seguindo, guarda o snapshot e avisa o fim', async () => {
    const amb = montar({ seguidores: gente(1, 5), seguindo: [pessoa('2', 'u2')] });
    await amb.servico.sincronizar(CONTA);
    const guardados = amb.snapshots.get(CONTA) ?? [];
    assert.equal(guardados.length, 1);
    assert.deepEqual(usuariosDe(guardados[0].seguidores), ['u1', 'u2', 'u3', 'u4', 'u5']);
    assert.deepEqual(usuariosDe(guardados[0].seguindo), ['u2']);
    assert.equal(guardados[0].completoSeguidores, true);
    assert.equal(guardados[0].completoSeguindo, true);
    assert.equal(guardados[0].em, new Date(AGORA).toISOString());
    assert.deepEqual(amb.progresso.map((p) => p.etapa), [
      'seguidores',
      'seguidores',
      'seguidores',
      'seguidores',
      'seguindo',
      'seguindo',
      'fim'
    ]);
    assert.equal(amb.progresso[0].total, null, 'sem a API do perfil, a leitura não tem total');
    assert.equal(amb.progresso.at(-1)?.mensagem, undefined);
    // Uma pausa entre as duas listas. As pausas entre as rodadas ficam dentro da própria página.
    assert.equal(amb.esperas.quantas, 1);
    assert.deepEqual(amb.log.aberturas, ['seguidores', 'seguindo']);
    assert.equal(amb.log.fechamentos, 2, 'fecha o diálogo de cada lista');
  });

  it('leva a conta ao perfil dela antes de ler e volta à página de antes ao terminar', async () => {
    const amb = montar({ seguidores: gente(1, 2), seguindo: gente(1, 1) });
    await amb.servico.sincronizar(CONTA);
    assert.deepEqual(amb.log.perfis, ['minha.conta']);
    assert.equal(amb.log.voltas, 1);
  });

  it('erro no meio da leitura também volta à página de antes', async () => {
    const amb = montar({
      seguidores: gente(1, 2),
      aoRodada: () => {
        throw new Error('socket hang up');
      }
    });
    await assert.rejects(amb.servico.sincronizar(CONTA), (erro: unknown) => erro instanceof Error && erro.message === 'socket hang up');
    assert.equal(amb.log.voltas, 1);
    assert.equal(amb.progresso.at(-1)?.etapa, 'erro');
  });

  it('não começa seguindo quando cancelam durante a pausa entre as listas', async () => {
    let quantasPausas = 0;
    const amb = montar({
      seguidores: gente(1, 2),
      seguindo: [pessoa('1', 'u1')],
      aoEsperar: (servico) => {
        quantasPausas += 1;
        servico.cancelar(CONTA);
      }
    });
    await amb.servico.sincronizar(CONTA);
    assert.equal(quantasPausas, 1);
    assert.deepEqual(amb.log.aberturas, ['seguidores'], 'não abre seguindo depois de cancelar');
    const [guardado] = amb.snapshots.get(CONTA) ?? [];
    assert.deepEqual(usuariosDe(guardado.seguidores), ['u1', 'u2']);
    assert.equal(guardado.completoSeguidores, true);
    assert.equal(amb.progresso.at(-1)?.etapa, 'cancelado');
  });

  it('cancelado no meio: guarda o parcial, não lê seguindo e avisa o cancelamento', async () => {
    const amb = montar({
      seguidores: gente(1, 5),
      seguindo: [pessoa('1', 'u1')],
      aoRodada: (servico, _lista, rodada) => {
        if (rodada === 2) servico.cancelar(CONTA);
      }
    });
    await amb.servico.sincronizar(CONTA);
    const guardados = amb.snapshots.get(CONTA) ?? [];
    assert.equal(guardados.length, 1);
    assert.deepEqual(usuariosDe(guardados[0].seguidores), ['u1', 'u2', 'u3', 'u4']);
    assert.equal(guardados[0].completoSeguidores, false);
    assert.deepEqual(guardados[0].seguindo, []);
    assert.equal(guardados[0].completoSeguindo, false);
    assert.deepEqual(amb.log.aberturas, ['seguidores'], 'não abre seguindo depois de cancelar');
    const ultimo = amb.progresso.at(-1);
    assert.equal(ultimo?.etapa, 'cancelado');
    assert.equal(ultimo?.mensagem, 'Leitura cancelada.');
    assert.equal(amb.progresso.some((p) => p.etapa === 'fim'), false);
  });

  it('pedido de espera do Instagram na lista de seguidores: guarda o que leu, não lê seguindo e avisa', async () => {
    const amb = montar({
      seguidores: gente(1, 5),
      seguindo: gente(1, 1),
      avisoNaRodada: (lista, rodada) => (lista === 'seguidores' && rodada === 3 ? 'espera' : null)
    });
    await amb.servico.sincronizar(CONTA);
    const [guardado] = amb.snapshots.get(CONTA) ?? [];
    assert.deepEqual(usuariosDe(guardado.seguidores), ['u1', 'u2', 'u3', 'u4']);
    assert.equal(guardado.completoSeguidores, false);
    assert.equal(amb.log.aberturas.includes('seguindo'), false, 'não abre seguindo depois do pedido de espera');
    const ultimo = amb.progresso.at(-1);
    assert.equal(ultimo?.etapa, 'fim');
    assert.equal(ultimo?.mensagem, MENSAGEM_DE_ESPERA_DA_CONTA);
  });

  it('pedido de espera na lista de seguindo: seguidores completos ficam, seguindo fica parcial', async () => {
    const amb = montar({
      seguidores: gente(1, 2),
      seguindo: gente(1, 5),
      avisoNaRodada: (lista, rodada) => (lista === 'seguindo' && rodada === 2 ? 'espera' : null)
    });
    await amb.servico.sincronizar(CONTA);
    const [guardado] = amb.snapshots.get(CONTA) ?? [];
    assert.equal(guardado.completoSeguidores, true);
    assert.equal(guardado.completoSeguindo, false);
    assert.deepEqual(usuariosDe(guardado.seguindo), ['u1', 'u2']);
    assert.equal(amb.progresso.at(-1)?.mensagem, MENSAGEM_DE_ESPERA_DA_CONTA);
  });

  it('pedido de espera grava a espera da conta: sem leitura até o fim dela (60 minutos), depois volta a ler', async () => {
    let pedirEspera = true;
    const amb = montar({
      seguidores: gente(1, 5),
      seguindo: gente(1, 1),
      avisoNaRodada: (lista, rodada) => (pedirEspera && lista === 'seguidores' && rodada === 1 ? 'espera' : null)
    });
    await amb.servico.sincronizar(CONTA);
    pedirEspera = false;
    amb.relogio.agora += 60_000;
    await assert.rejects(
      amb.servico.sincronizar(CONTA),
      (erro: unknown) => erroDe('IG_ESPERA')(erro) && (erro as Error).message === MENSAGEM_DE_ESPERA_DA_CONTA
    );
    assert.equal(amb.log.perfis.length, 1, 'com a espera ativa, a conta nem é aberta de novo');
    amb.relogio.agora += MINUTOS_DE_ESPERA * 60_000;
    await amb.servico.sincronizar(CONTA);
    assert.equal(amb.log.perfis.length, 2);
    assert.equal(amb.snapshots.get(CONTA)?.length, 1);
  });

  it('leitura parada antes de ler ninguém: nada é guardado, e o resumo leva a espera até quando volta', async () => {
    const amb = montar({
      seguidores: gente(1, 5),
      seguindo: gente(1, 1),
      avisoNaRodada: (lista, rodada) => (lista === 'seguidores' && rodada === 1 ? 'espera' : null)
    });
    await amb.servico.sincronizar(CONTA);
    assert.equal(amb.snapshots.get(CONTA), undefined, 'sem nada lido, nada vira sincronização');
    const resumo = await amb.servico.resumo(CONTA);
    assert.equal(resumo.temDados, false);
    assert.equal(resumo.esperaAte, new Date(AGORA + MINUTOS_DE_ESPERA * 60_000).toISOString());
    assert.equal(amb.progresso.at(-1)?.mensagem, MENSAGEM_DE_ESPERA_DA_CONTA);
  });

  it('espera numa leitura seguinte: a sincronização guardada continua na tela, com a hora da espera', async () => {
    let pedirEspera = false;
    const amb = montar({
      seguidores: gente(1, 3),
      seguindo: gente(1, 1),
      avisoNaRodada: (lista, rodada) => (pedirEspera && lista === 'seguidores' && rodada === 1 ? 'espera' : null)
    });
    await amb.servico.sincronizar(CONTA);
    pedirEspera = true;
    amb.relogio.agora += 60_000;
    await amb.servico.sincronizar(CONTA);
    assert.equal(amb.snapshots.get(CONTA)?.length, 1, 'a leitura que não leu ninguém não entra no histórico');
    const resumo = await amb.servico.resumo(CONTA);
    assert.equal(resumo.temDados, true);
    assert.equal(resumo.completoSeguidores, true);
    assert.equal(resumo.completoSeguindo, true);
    assert.equal(resumo.esperaAte, new Date(amb.relogio.agora + MINUTOS_DE_ESPERA * 60_000).toISOString());
  });

  it('limite por leitura: para na quantidade, marca a lista como incompleta e ainda lê seguindo', async () => {
    const amb = montar({ seguidores: gente(1, 5), seguindo: gente(1, 1), limitePorLeitura: 3 });
    await amb.servico.sincronizar(CONTA);
    const [guardado] = amb.snapshots.get(CONTA) ?? [];
    assert.equal(guardado.seguidores.length, 3);
    assert.equal(guardado.completoSeguidores, false);
    assert.equal(guardado.completoSeguindo, true);
    assert.equal(amb.log.aberturas.includes('seguindo'), true);
    assert.equal(amb.progresso.at(-1)?.mensagem, 'Limite de 3 pessoas por leitura.');
  });

  it('conta que sai da tela no meio: guarda o que leu, não lê seguindo e avisa o motivo', async () => {
    let ativa = true;
    const amb = montar({
      seguidores: gente(1, 5),
      seguindo: gente(1, 1),
      naTela: () => ativa,
      aoRodada: (_servico, _lista, rodada) => {
        if (rodada === 2) ativa = false;
      }
    });
    await amb.servico.sincronizar(CONTA);
    const [guardado] = amb.snapshots.get(CONTA) ?? [];
    assert.deepEqual(usuariosDe(guardado.seguidores), ['u1', 'u2', 'u3', 'u4']);
    assert.equal(guardado.completoSeguidores, false);
    assert.deepEqual(amb.log.aberturas, ['seguidores'], 'não abre seguindo com a conta fora da tela');
    const ultimo = amb.progresso.at(-1);
    assert.equal(ultimo?.etapa, 'fim');
    assert.equal(ultimo?.mensagem, MOTIVO_TROCA_CONTA);
  });

  it('não começa a leitura com a conta fora da tela: recusa antes de mexer na página', async () => {
    const amb = montar({ seguidores: gente(1, 2), naTela: () => false });
    await assert.rejects(
      amb.servico.sincronizar(CONTA),
      (erro: unknown) => erroDe('CONTA_NAO_ATIVA')(erro) && (erro as Error).message === MOTIVO_TROCA_CONTA
    );
    assert.deepEqual(amb.log.perfis, []);
    assert.deepEqual(amb.log.aberturas, []);
    // A tela recebe o motivo, senão fica parada em "Iniciando a leitura".
    assert.deepEqual(amb.progresso.map((p) => [p.etapa, p.mensagem]), [['erro', MOTIVO_TROCA_CONTA]]);
  });

  it('compara com a sincronização anterior: novos seguidores e deixaram de seguir', async () => {
    const amb = montar({ seguidores: [pessoa('1', 'ana'), pessoa('2', 'bruno'), pessoa('3', 'carla')] });
    await amb.servico.sincronizar(CONTA);
    const primeiraEm = amb.snapshots.get(CONTA)?.[0].em;
    amb.listas.seguidores = [pessoa('2', 'bruno'), pessoa('3', 'carla'), pessoa('4', 'dani')];
    amb.relogio.agora += 24 * 60 * 60_000;
    await amb.servico.sincronizar(CONTA);
    const resumo = await amb.servico.resumo(CONTA);
    assert.equal(resumo.totais['novos-seguidores'], 1);
    assert.equal(resumo.totais['deixaram-de-seguir'], 1);
    assert.equal(resumo.anteriorEm, primeiraEm);
    assert.deepEqual(usuariosDe(await amb.servico.listar(CONTA, 'novos-seguidores')), ['dani']);
    assert.deepEqual(usuariosDe(await amb.servico.listar(CONTA, 'deixaram-de-seguir')), ['ana']);
  });

  it(`guarda no máximo ${SNAPSHOTS_MAXIMOS} sincronizações por conta, e a mais antiga sai`, async () => {
    const amb = montar({ seguidores: [pessoa('1', 'ana')] });
    for (let i = 1; i <= SNAPSHOTS_MAXIMOS + 2; i += 1) {
      amb.relogio.agora = AGORA + i * 60_000;
      await amb.servico.sincronizar(CONTA);
    }
    const guardados = amb.snapshots.get(CONTA) ?? [];
    assert.equal(SNAPSHOTS_MAXIMOS, 10);
    assert.equal(guardados.length, 10);
    assert.equal(guardados[0].em, new Date(AGORA + 3 * 60_000).toISOString());
    assert.equal(guardados[9].em, new Date(AGORA + 12 * 60_000).toISOString());
  });

  it('segunda sincronização da mesma conta enquanto a primeira roda é recusada', async () => {
    let liberar!: () => void;
    const preso = new Promise<void>((resolver) => {
      liberar = resolver;
    });
    const amb = montar({ seguidores: gente(1, 3), aoRodada: async () => preso });
    const primeira = amb.servico.sincronizar(CONTA);
    await assert.rejects(amb.servico.sincronizar(CONTA), (erro: unknown) => {
      return erroDe('SINC_EM_ANDAMENTO')(erro) && (erro as Error).message === 'Já existe uma leitura em andamento nesta conta.';
    });
    liberar();
    await primeira;
    assert.equal(amb.snapshots.get(CONTA)?.length, 1);
  });

  it('erro inesperado: avisa com mensagem segura, relança e libera a conta', async (t) => {
    t.mock.method(console, 'error', () => undefined);
    let falhar = true;
    const amb = montar({
      seguidores: gente(1, 1),
      usuarioGuardado: () => null,
      lerUsuarioDaPagina: async () => {
        if (falhar) {
          falhar = false;
          throw new Error('socket hang up');
        }
        return 'minha.conta';
      }
    });
    await assert.rejects(
      amb.servico.sincronizar(CONTA),
      (erro: unknown) => erro instanceof Error && erro.message === 'socket hang up'
    );
    assert.equal(amb.progresso.at(-1)?.etapa, 'erro');
    assert.equal(amb.progresso.at(-1)?.mensagem, 'Algo inesperado aconteceu. Tente de novo.');
    await amb.servico.sincronizar(CONTA);
    assert.equal(amb.snapshots.get(CONTA)?.length, 1);
  });

  it('sem nenhuma leitura completa antes da atual, novos e deixaram ficam vazios e o resumo avisa', async () => {
    const amb = montar();
    const b = snapshot({
      em: '2026-10-21T10:00:00.000Z',
      seguidores: [pessoa('2', 'bruno')],
      completoSeguidores: false,
      completoSeguindo: false
    });
    const c = snapshot({ em: '2026-10-22T10:00:00.000Z', seguidores: [pessoa('2', 'bruno'), pessoa('3', 'carla')] });
    amb.snapshots.set(CONTA, [b, c]);
    const resumo = await amb.servico.resumo(CONTA);
    assert.equal(resumo.anteriorEm, null, 'a leitura incompleta não serve de base');
    assert.equal(resumo.comparacaoDisponivel, false);
    assert.equal(resumo.totais['novos-seguidores'], 0);
    assert.deepEqual(await amb.servico.listar(CONTA, 'novos-seguidores'), []);
    assert.deepEqual(await amb.servico.listar(CONTA, 'deixaram-de-seguir'), []);
  });

  it('com a leitura anterior incompleta, a base é a completa mais antiga antes dela', async () => {
    const amb = montar();
    const a = snapshot({
      em: '2026-10-20T10:00:00.000Z',
      seguidores: [pessoa('1', 'ana'), pessoa('2', 'bruno'), pessoa('9', 'zeca')]
    });
    const b = snapshot({
      em: '2026-10-21T10:00:00.000Z',
      seguidores: [pessoa('2', 'bruno')],
      completoSeguidores: false,
      completoSeguindo: false
    });
    const c = snapshot({ em: '2026-10-22T10:00:00.000Z', seguidores: [pessoa('2', 'bruno'), pessoa('3', 'carla')] });
    amb.snapshots.set(CONTA, [a, b, c]);
    const resumo = await amb.servico.resumo(CONTA);
    assert.equal(resumo.anteriorEm, a.em, 'pula a leitura incompleta e usa a completa mais antiga');
    assert.equal(resumo.comparacaoDisponivel, true);
    assert.deepEqual(usuariosDe(await amb.servico.listar(CONTA, 'novos-seguidores')), ['carla']);
    assert.deepEqual(usuariosDe(await amb.servico.listar(CONTA, 'deixaram-de-seguir')), ['ana', 'zeca']);
  });

  it('com a leitura anterior completa, novos e deixaram voltam a valer', async () => {
    const amb = montar();
    const a = snapshot({
      em: '2026-10-20T10:00:00.000Z',
      seguidores: [pessoa('1', 'ana'), pessoa('2', 'bruno'), pessoa('9', 'zeca')]
    });
    const c = snapshot({ em: '2026-10-22T10:00:00.000Z', seguidores: [pessoa('2', 'bruno'), pessoa('3', 'carla')] });
    amb.snapshots.set(CONTA, [a, c]);
    const resumo = await amb.servico.resumo(CONTA);
    assert.equal(resumo.anteriorEm, a.em);
    assert.equal(resumo.comparacaoDisponivel, true);
    assert.deepEqual(usuariosDe(await amb.servico.listar(CONTA, 'novos-seguidores')), ['carla']);
    assert.deepEqual(usuariosDe(await amb.servico.listar(CONTA, 'deixaram-de-seguir')), ['ana', 'zeca']);
  });

  it('leitura de seguindo incompleta: o resumo diz quais listas são parciais e quais não dá para montar', async () => {
    const amb = montar();
    amb.snapshots.set(CONTA, [
      snapshot({ seguidores: [pessoa('1', 'ana')], seguindo: [pessoa('1', 'ana')], completoSeguindo: false })
    ]);
    const resumo = await amb.servico.resumo(CONTA);
    assert.equal(resumo.totais['nao-seguem-de-volta'], 0);
    assert.equal(resumo.totais['eu-nao-sigo-de-volta'], 0);
    assert.equal(resumo.totais.mutuos, 1);
    assert.equal(resumo.totais.seguindo, 1);
    assert.equal(resumo.completoSeguindo, false);
    assert.deepEqual(resumo.indisponiveis, ['eu-nao-sigo-de-volta']);
    assert.deepEqual(resumo.parciais, ['nao-seguem-de-volta', 'mutuos', 'seguindo']);
    assert.deepEqual(usuariosDe(await amb.servico.listar(CONTA, 'mutuos')), ['ana']);
  });

  it('leitura nova incompleta não apaga as listas da última leitura completa', async () => {
    const amb = montar();
    const completa = snapshot({ seguidores: [pessoa('1', 'ana'), pessoa('2', 'bruno')], seguindo: [pessoa('1', 'ana'), pessoa('3', 'carla')] });
    const parcial = { ...snapshot({ seguidores: [pessoa('1', 'ana')], seguindo: [] }), em: '2026-10-28T10:00:00.000Z', completoSeguidores: false, completoSeguindo: false };
    amb.snapshots.set(CONTA, [completa, parcial]);
    const resumo = await amb.servico.resumo(CONTA);
    assert.equal(resumo.ultimaEm, completa.em, 'as listas vêm da completa');
    assert.equal(resumo.ultimaIncompletaEm, parcial.em);
    assert.equal(resumo.totais['nao-seguem-de-volta'], 1);
    assert.equal(resumo.totais['eu-nao-sigo-de-volta'], 1);
    assert.equal(resumo.totais.mutuos, 1);
    assert.deepEqual(usuariosDe(await amb.servico.listar(CONTA, 'nao-seguem-de-volta')), ['carla']);
  });

  it('resumo mostra a leitura em andamento e o último progresso', async () => {
    let liberar: () => void = () => undefined;
    const amb = montar({ seguidores: [pessoa('1', 'ana')], seguindo: [pessoa('1', 'ana')] });
    const esperarOriginal = amb.deps.esperar;
    const servico = criarServicoSeguidores({
      ...amb.deps,
      esperar: () => new Promise<void>((resolver) => { liberar = () => { void esperarOriginal().then(resolver); }; })
    });
    const leitura = servico.sincronizar(CONTA);
    // Dá tempo de a lista de seguidores terminar e a leitura parar na pausa entre as listas.
    for (let volta = 0; volta < 50; volta += 1) await Promise.resolve();
    await new Promise((resolver) => setTimeout(resolver, 0));
    const durante = await servico.resumo(CONTA);
    assert.equal(durante.emAndamento, true);
    assert.equal(durante.progresso?.etapa, 'seguidores');
    liberar();
    await leitura;
    const depois = await servico.resumo(CONTA);
    assert.equal(depois.emAndamento, false);
    assert.equal(depois.progresso, null);
  });

  it('conta removida no meio da leitura: não grava nada e lança CONTA_NAO_ENCONTRADA', async () => {
    const amb = montar({ seguidores: gente(1, 2), seguindo: gente(1, 1), contaExiste: () => false });
    await assert.rejects(amb.servico.sincronizar(CONTA), erroDe('CONTA_NAO_ENCONTRADA'));
    assert.equal(amb.snapshots.get(CONTA), undefined);
  });

  it('exportar de conta removida não grava o CSV', async () => {
    const amb = montar({ seguidores: [pessoa('1', 'ana')] });
    await amb.servico.sincronizar(CONTA);
    // Mesmo disco, mas a conta já não existe quando o CSV vai ser gravado.
    const removida = criarServicoSeguidores({ ...amb.deps, contaExiste: () => false });
    await assert.rejects(removida.exportarCsv(CONTA, 'seguidores'), erroDe('CONTA_NAO_ENCONTRADA'));
    assert.equal(amb.textos.length, 0);
  });

  it('sem sincronização: resumo vazio, listar e exportar pedem para sincronizar, cancelar não quebra', async () => {
    const amb = montar();
    assert.deepEqual(await amb.servico.resumo(CONTA), { ...resumoVazio(), emAndamento: false, progresso: null });
    assert.doesNotThrow(() => amb.servico.cancelar(CONTA));
    await assert.rejects(amb.servico.listar(CONTA, 'seguidores'), erroDe('SEM_DADOS'));
    await assert.rejects(amb.servico.exportarCsv(CONTA, 'seguidores'), erroDe('SEM_DADOS'));
  });

  it('cada conta tem os próprios snapshots', async () => {
    const amb = montar({ seguidores: [pessoa('1', 'ana')] });
    await amb.servico.sincronizar(CONTA);
    assert.equal((await amb.servico.resumo(CONTA)).temDados, true);
    assert.equal((await amb.servico.resumo(OUTRA_CONTA)).temDados, false);
  });

  it('busca na lista e recusa lista desconhecida', async () => {
    const amb = montar({ seguidores: [pessoa('1', 'ana'), pessoa('2', 'bruno')] });
    await amb.servico.sincronizar(CONTA);
    assert.deepEqual(usuariosDe(await amb.servico.listar(CONTA, 'seguidores', 'BRU')), ['bruno']);
    await assert.rejects(amb.servico.listar(CONTA, 'qualquer' as unknown as TipoLista), erroDe('LISTA_INVALIDA'));
  });

  it('exporta o CSV com o nome da conta, a lista e a data de Brasília; lista vazia não grava nada', async () => {
    const amb = montar({ seguidores: [pessoa('1', 'ana'), pessoa('2', 'bruno')], seguindo: [pessoa('1', 'ana')] });
    await amb.servico.sincronizar(CONTA);
    const caminho = await amb.servico.exportarCsv(CONTA, 'eu-nao-sigo-de-volta');
    assert.equal(amb.textos.length, 1);
    assert.equal(amb.textos[0].nome, 'minha.conta_eu-nao-sigo-de-volta_20261027-123000.csv');
    assert.equal(amb.textos[0].conteudo.startsWith('\uFEFF'), true);
    assert.match(amb.textos[0].conteudo, /bruno;/);
    assert.equal(caminho, 'C:\\Documentos\\ARTHENA Insta\\Exportações\\minha.conta_eu-nao-sigo-de-volta_20261027-123000.csv');
    await assert.rejects(amb.servico.exportarCsv(CONTA, 'nao-seguem-de-volta'), erroDe('LISTA_VAZIA'));
    assert.equal(amb.textos.length, 1);
  });

  it('exporta mesmo sem o @ guardado da conta, com nome genérico no arquivo', async () => {
    const amb = montar({ seguidores: [pessoa('1', 'ana'), pessoa('2', 'bruno')], seguindo: [pessoa('1', 'ana')] });
    await amb.servico.sincronizar(CONTA);
    // Serviço novo, sem o @ guardado, sobre o mesmo disco.
    const semLogin = criarServicoSeguidores({ ...amb.deps, usuarioGuardado: () => null });
    await semLogin.exportarCsv(CONTA, 'eu-nao-sigo-de-volta');
    assert.equal(amb.textos.at(-1)?.nome, 'conta_eu-nao-sigo-de-volta_20261027-123000.csv');
    assert.match(amb.textos.at(-1)?.conteudo ?? '', /bruno;/);
  });

  it('com @ guardado, não lê a barra lateral e leva a conta direto a esse perfil, sem total', async () => {
    let lidos = 0;
    const amb = montar({
      seguidores: [pessoa('1', 'ana')],
      usuarioGuardado: () => 'ana.guardada',
      lerUsuarioDaPagina: async () => {
        lidos += 1;
        return 'outro';
      }
    });
    await amb.servico.sincronizar(CONTA);
    assert.equal(lidos, 0, 'o @ guardado basta');
    assert.deepEqual(amb.log.perfis, ['ana.guardada']);
    assert.equal(amb.progresso[0].total, null);
  });

  it('sem @ guardado, usa o da barra lateral da página e leva a conta a esse perfil', async () => {
    const amb = montar({
      seguidores: [pessoa('1', 'ana')],
      usuarioGuardado: () => null,
      lerUsuarioDaPagina: async () => 'minha.conta'
    });
    await amb.servico.sincronizar(CONTA);
    assert.deepEqual(amb.log.perfis, ['minha.conta']);
    assert.equal(amb.snapshots.get(CONTA)?.length, 1);
  });

  it('sem @ em lugar nenhum, para com a mensagem para esperar a página, sem ler nada', async () => {
    const mensagem = 'Não achei o seu perfil na barra lateral do Instagram. Espere a página carregar e tente de novo.';
    const amb = montar({
      seguidores: [pessoa('1', 'ana')],
      estaLogada: () => true,
      usuarioGuardado: () => null,
      lerUsuarioDaPagina: async () => null
    });
    await assert.rejects(
      amb.servico.sincronizar(CONTA),
      (erro: unknown) => erroDe('PERFIL_SEM_USUARIO')(erro) && (erro as Error).message === mensagem
    );
    assert.deepEqual(amb.log.perfis, []);
    assert.deepEqual(amb.log.aberturas, []);
    assert.equal(amb.snapshots.get(CONTA), undefined);
    assert.equal(amb.progresso.at(-1)?.etapa, 'erro');
    assert.equal(amb.progresso.at(-1)?.mensagem, mensagem);
  });

  it('conta sem login e sem @: para com a mensagem de não logada, antes de procurar o @ e sem abrir a conta', async () => {
    const mensagem = 'Esta conta não está logada no Instagram. Entre na conta e tente de novo.';
    let lidos = 0;
    const amb = montar({
      seguidores: [pessoa('1', 'ana')],
      estaLogada: () => false,
      usuarioGuardado: () => null,
      lerUsuarioDaPagina: async () => {
        lidos += 1;
        return null;
      }
    });
    await assert.rejects(
      amb.servico.sincronizar(CONTA),
      (erro: unknown) => erroDe('IG_NAO_LOGADO')(erro) && (erro as Error).message === mensagem
    );
    assert.equal(lidos, 0, 'a checagem de login vem antes da leitura do @');
    assert.deepEqual(amb.log.perfis, []);
    assert.deepEqual(amb.log.aberturas, []);
    assert.equal(amb.progresso.at(-1)?.etapa, 'erro');
    assert.equal(amb.progresso.at(-1)?.mensagem, mensagem);
  });

  it('privado: a página não mostra; sai o último valor conhecido do mesmo @, e nulo quando nunca se soube', async () => {
    const amb = montar({ seguidores: [pessoa('1', 'ana'), pessoa('2', 'bruno')] });
    amb.snapshots.set(CONTA, [
      snapshot({ em: '2026-10-20T10:00:00.000Z', seguidores: [pessoa('9', 'Ana', { privado: true })] }),
      snapshot({ em: '2026-10-21T10:00:00.000Z', seguidores: [pessoa('9', 'Ana', { privado: null })] })
    ]);
    await amb.servico.sincronizar(CONTA);
    const ultima = amb.snapshots.get(CONTA)?.at(-1);
    const privadoDe = (usuario: string) => ultima?.seguidores.find((p) => p.usuario === usuario)?.privado;
    assert.equal(privadoDe('ana'), true, 'o último valor conhecido passa por cima do nulo');
    assert.equal(privadoDe('bruno'), null, 'nunca se soube: nulo');
  });

  it('uma leitura completa e 12 interrompidas depois: a base continua a completa, e novos e deixaram seguem certos', async () => {
    let interromper = false;
    const amb = montar({
      seguidores: [pessoa('1', 'ana'), pessoa('2', 'bruno'), pessoa('3', 'caio')],
      seguindo: [pessoa('1', 'ana')],
      porRodada: 1,
      avisoNaRodada: (lista, rodada) => (interromper && lista === 'seguidores' && rodada === 2 ? 'carregamento' : null)
    });
    await amb.servico.sincronizar(CONTA);
    interromper = true;
    for (let i = 0; i < SNAPSHOTS_MAXIMOS + 2; i += 1) {
      amb.relogio.agora += 60_000;
      await amb.servico.sincronizar(CONTA);
    }
    interromper = false;
    amb.listas.seguidores = [pessoa('1', 'ana'), pessoa('2', 'bruno'), pessoa('4', 'dani')];
    amb.relogio.agora += 60_000;
    await amb.servico.sincronizar(CONTA);
    assert.equal(amb.snapshots.get(CONTA)?.length, SNAPSHOTS_MAXIMOS);
    assert.equal((await amb.servico.resumo(CONTA)).anteriorEm, new Date(AGORA).toISOString(), 'a base é a leitura completa do começo');
    assert.deepEqual(usuariosDe(await amb.servico.listar(CONTA, 'novos-seguidores')), ['dani']);
    assert.deepEqual(usuariosDe(await amb.servico.listar(CONTA, 'deixaram-de-seguir')), ['caio']);
  });

  it('lista de seguidores vazia com base cheia não vira leitura completa: a base continua a mesma', async () => {
    const amb = montar({ seguidores: [pessoa('1', 'ana'), pessoa('2', 'bruno')], seguindo: [pessoa('1', 'ana')] });
    await amb.servico.sincronizar(CONTA);
    const primeiraEm = amb.snapshots.get(CONTA)?.[0].em;
    // O diálogo não mostrou ninguém: a página dá a lista como acabada, mas o perfil mostra que tinha gente.
    amb.listas.seguidores = [];
    amb.relogio.agora += 60_000;
    await amb.servico.sincronizar(CONTA);
    assert.equal(amb.snapshots.get(CONTA)?.at(-1)?.completoSeguidores, false);
    assert.equal(amb.progresso.at(-1)?.mensagem, MENSAGEM_LISTA_VAZIA);
    const resumoDepois = await amb.servico.resumo(CONTA);
    assert.equal(resumoDepois.ultimaEm, primeiraEm, 'a lista vazia não vira base: as listas seguem da leitura completa');
    assert.notEqual(resumoDepois.ultimaIncompletaEm, null);
    amb.listas.seguidores = [pessoa('1', 'ana'), pessoa('3', 'carla')];
    amb.relogio.agora += 60_000;
    await amb.servico.sincronizar(CONTA);
    assert.deepEqual(usuariosDe(await amb.servico.listar(CONTA, 'novos-seguidores')), ['carla']);
    assert.deepEqual(usuariosDe(await amb.servico.listar(CONTA, 'deixaram-de-seguir')), ['bruno']);
  });

  it('perfil mostrando gente com a lista vazia: não vira leitura completa, mesmo sem base', async () => {
    const amb = montar({
      seguindo: [pessoa('1', 'ana')],
      textoDoLinkDaLista: (lista) => (lista === 'seguidores' ? '1.234 seguidores' : null)
    });
    await amb.servico.sincronizar(CONTA);
    const [guardado] = amb.snapshots.get(CONTA) ?? [];
    assert.equal(guardado.completoSeguidores, false);
    assert.equal(guardado.completoSeguindo, true);
    assert.equal(amb.progresso.at(-1)?.mensagem, MENSAGEM_LISTA_VAZIA);
  });

  it('perfil mostrando zero seguidores: a lista vazia vale como completa, mesmo com base cheia', async () => {
    let textoDoPerfil = '1 seguidor';
    const amb = montar({
      seguidores: [pessoa('1', 'ana')],
      seguindo: [pessoa('1', 'ana')],
      textoDoLinkDaLista: (lista) => (lista === 'seguidores' ? textoDoPerfil : null)
    });
    await amb.servico.sincronizar(CONTA);
    amb.listas.seguidores = [];
    textoDoPerfil = '0 seguidores';
    amb.relogio.agora += 60_000;
    await amb.servico.sincronizar(CONTA);
    const ultima = amb.snapshots.get(CONTA)?.at(-1);
    assert.equal(ultima?.completoSeguidores, true);
    assert.deepEqual(ultima?.seguidores, []);
    assert.equal(amb.progresso.at(-1)?.mensagem, undefined);
  });

  it('sem base e sem contagem visível, a lista vazia segue completa, como antes', async () => {
    const amb = montar({ seguindo: [pessoa('1', 'ana')] });
    await amb.servico.sincronizar(CONTA);
    const [guardado] = amb.snapshots.get(CONTA) ?? [];
    assert.equal(guardado.completoSeguidores, true);
    assert.equal(amb.progresso.at(-1)?.mensagem, undefined);
  });

  it('lista de seguindo vazia com base cheia também não vira completa: não seguem de volta e eu não sigo ficam vazios', async () => {
    const amb = montar({ seguidores: [pessoa('1', 'ana')], seguindo: [pessoa('1', 'ana')] });
    await amb.servico.sincronizar(CONTA);
    amb.listas.seguindo = [];
    amb.relogio.agora += 60_000;
    await amb.servico.sincronizar(CONTA);
    assert.equal(amb.snapshots.get(CONTA)?.at(-1)?.completoSeguindo, false);
    assert.deepEqual(usuariosDe(await amb.servico.listar(CONTA, 'eu-nao-sigo-de-volta')), []);
    assert.deepEqual(usuariosDe(await amb.servico.listar(CONTA, 'nao-seguem-de-volta')), []);
  });
});

/** Leitura completa do dia n (20/10/2026 + n, 10:00 UTC). */
const dia = (n: number): string => new Date(Date.UTC(2026, 9, 20 + n, 10)).toISOString();
/** Leitura completa do dia n, com as pessoas dadas. */
const leituraDoDia = (n: number, seguidores: PessoaInsta[], extras: Partial<SnapshotSeguidores> = {}): SnapshotSeguidores =>
  snapshot({ em: dia(n), seguidores, ...extras });

describe('calcularDatasDeSeguidores: desde e histórico de quem deixou de seguir', () => {
  it('desde é a leitura em que a pessoa entrou na sequência atual (quem já estava na primeira leitura fica sem)', () => {
    const datas = calcularDatasDeSeguidores([
      leituraDoDia(0, [pessoa('1', 'ana'), pessoa('2', 'bruno')]),
      leituraDoDia(1, [pessoa('1', 'ana'), pessoa('2', 'bruno'), pessoa('3', 'carla')]),
      leituraDoDia(2, [pessoa('1', 'ana'), pessoa('3', 'carla')])
    ]);
    assert.equal(datas.desde.has('ana'), false, 'estava na primeira leitura guardada: sem desde');
    assert.equal(datas.desde.get('carla'), dia(1));
    assert.equal(datas.desde.has('bruno'), false, 'quem saiu não segue mais: sem desde');
  });

  it('quem já estava na primeira leitura guardada fica sem desde', () => {
    const datas = calcularDatasDeSeguidores([
      leituraDoDia(0, [pessoa('1', 'ana')]),
      leituraDoDia(1, [pessoa('1', 'ana'), pessoa('2', 'carla')])
    ]);
    assert.equal(datas.desde.has('ana'), false, 'começou antes da primeira leitura guardada: a data seria enganosa');
    assert.equal(datas.desde.get('carla'), dia(1));
  });

  it('desde recomeça quando a pessoa some de uma leitura completa e volta depois', () => {
    const datas = calcularDatasDeSeguidores([
      leituraDoDia(0, [pessoa('1', 'ana')]),
      leituraDoDia(1, []),
      leituraDoDia(2, [pessoa('1', 'ana')])
    ]);
    assert.equal(datas.desde.get('ana'), dia(2));
    assert.deepEqual(datas.historico, [], 'quem voltou não entra no histórico');
  });

  it('leitura incompleta do meio é ignorada: não quebra a sequência nem conta como saída', () => {
    const datas = calcularDatasDeSeguidores([
      leituraDoDia(0, [pessoa('1', 'ana'), pessoa('2', 'bruno')]),
      leituraDoDia(1, [pessoa('1', 'ana')], { completoSeguidores: false }),
      leituraDoDia(2, [pessoa('1', 'ana'), pessoa('2', 'bruno')])
    ]);
    assert.equal(datas.desde.has('ana'), false, 'estava na primeira leitura guardada: sem desde');
    assert.equal(datas.desde.has('bruno'), false, 'estava na primeira leitura guardada: sem desde');
    assert.deepEqual(datas.historico, []);
  });

  it('leitura incompleta como a última: as datas valem pela última completa', () => {
    const datas = calcularDatasDeSeguidores([
      leituraDoDia(0, [pessoa('1', 'ana')]),
      leituraDoDia(1, [pessoa('2', 'bruno')], { completoSeguindo: false })
    ]);
    assert.equal(datas.desde.has('ana'), false, 'estava na primeira leitura guardada: sem desde');
    assert.equal(datas.desde.has('bruno'), false);
    assert.deepEqual(datas.historico, []);
  });

  it('sem leitura completa não há datas; uma leitura completa sozinha não dá desde (é a primeira guardada) e histórico fica vazio', () => {
    const incompleta = calcularDatasDeSeguidores([leituraDoDia(0, [pessoa('1', 'ana')], { completoSeguidores: false })]);
    assert.equal(incompleta.desde.size, 0);
    assert.deepEqual(incompleta.historico, []);
    const unica = calcularDatasDeSeguidores([leituraDoDia(0, [pessoa('1', 'ana')])]);
    assert.equal(unica.desde.has('ana'), false);
    assert.deepEqual(unica.historico, []);
  });

  it('histórico: quem sumiu de uma leitura completa para a seguinte, com a data em que sumiu, do mais recente para o mais antigo', () => {
    const datas = calcularDatasDeSeguidores([
      leituraDoDia(0, [pessoa('1', 'ana'), pessoa('2', 'bruno'), pessoa('3', 'zeca')]),
      leituraDoDia(1, [pessoa('1', 'ana'), pessoa('2', 'bruno')]),
      leituraDoDia(2, [pessoa('1', 'ana')])
    ]);
    assert.deepEqual(datas.historico.map((p) => [p.usuario, p.saiuEm]), [
      ['bruno', dia(2)],
      ['zeca', dia(1)]
    ]);
  });

  it('quem saiu, voltou e saiu de novo aparece uma vez, com a saída mais recente', () => {
    const datas = calcularDatasDeSeguidores([
      leituraDoDia(0, [pessoa('1', 'ana'), pessoa('2', 'bruno')]),
      leituraDoDia(1, [pessoa('1', 'ana')]),
      leituraDoDia(2, [pessoa('1', 'ana'), pessoa('2', 'bruno')]),
      leituraDoDia(3, [pessoa('1', 'ana')])
    ]);
    assert.deepEqual(datas.historico.map((p) => [p.usuario, p.saiuEm]), [['bruno', dia(3)]]);
  });

  it('várias saídas na mesma leitura saem em ordem de @, sem repetir ninguém', () => {
    const datas = calcularDatasDeSeguidores([
      leituraDoDia(0, [pessoa('1', 'carla'), pessoa('2', 'bruno')]),
      leituraDoDia(1, [])
    ]);
    assert.deepEqual(datas.historico.map((p) => [p.usuario, p.saiuEm]), [
      ['bruno', dia(1)],
      ['carla', dia(1)]
    ]);
  });

  it('compara pelo @ sem diferenciar maiúscula: a mesma conta não vira duas pessoas', () => {
    const datas = calcularDatasDeSeguidores([
      leituraDoDia(0, [pessoa('1', 'Ana'), pessoa('2', 'bruno')]),
      leituraDoDia(1, [pessoa('1', 'ana')]),
      leituraDoDia(2, [pessoa('1', 'ana')])
    ]);
    assert.equal(datas.desde.has('ana'), false, 'estava na primeira leitura guardada: sem desde');
    assert.deepEqual(datas.historico.map((p) => [p.usuario, p.saiuEm]), [['bruno', dia(1)]]);
  });

  it('lista completa vazia conta como saída de quem estava na leitura anterior', () => {
    const datas = calcularDatasDeSeguidores([leituraDoDia(0, [pessoa('1', 'ana')]), leituraDoDia(1, [])]);
    assert.deepEqual(datas.historico.map((p) => [p.usuario, p.saiuEm]), [['ana', dia(1)]]);
    assert.equal(datas.desde.size, 0);
  });

  it('calcularListas: quem estava na primeira leitura fica sem desde nas listas; saiuEm vai ao histórico, que vem das datas', () => {
    const anterior = leituraDoDia(0, [pessoa('1', 'ana'), pessoa('2', 'bruno')]);
    const atual = leituraDoDia(1, [pessoa('1', 'ana')], { seguindo: [pessoa('4', 'dani')] });
    const datas = calcularDatasDeSeguidores([anterior, atual]);
    const listas = calcularListas(atual, anterior, datas);
    assert.deepEqual(listas['eu-nao-sigo-de-volta'].map((p) => [p.usuario, p.desde]), [['ana', undefined]]);
    assert.equal(listas.seguidores[0].desde, undefined, 'estava na primeira leitura guardada: sem desde');
    assert.equal(listas['deixaram-de-seguir'][0].desde, undefined, 'quem saiu não tem desde');
    assert.deepEqual(listas['historico-deixaram'].map((p) => [p.usuario, p.saiuEm]), [['bruno', dia(1)]]);
    assert.deepEqual(listas['historico-deixaram'], datas.historico);
  });
});

describe('datas no CSV e na lista da conta', () => {
  it('CSV: a data de quem segue você e a data de saída ficam nas duas últimas colunas, no formato da tela', () => {
    const csv = paraCsv([pessoa('1', 'ana', { desde: dia(0) }), pessoa('2', 'bruno', { saiuEm: dia(1) }), pessoa('3', 'carla')]);
    const linhas = csv.slice(1).split('\r\n').map((linha) => linha.split(';'));
    assert.deepEqual(linhas[0].slice(-2), ['seguindo_desde', 'deixou_de_seguir_em']);
    assert.deepEqual(linhas[1].slice(-2), [formatarDataHora(dia(0)), '']);
    assert.deepEqual(linhas[2].slice(-2), ['', formatarDataHora(dia(1))]);
    assert.deepEqual(linhas[3].slice(-2), ['', '']);
  });

  it('listar não traz desde a quem estava na primeira leitura, o histórico é uma lista própria e o CSV leva a data de saída', async () => {
    const amb = montar({ seguidores: [pessoa('1', 'ana'), pessoa('2', 'bruno')] });
    await amb.servico.sincronizar(CONTA);
    amb.listas.seguidores = [pessoa('1', 'ana')];
    amb.relogio.agora += 24 * 60 * 60_000;
    await amb.servico.sincronizar(CONTA);
    const segunda = amb.snapshots.get(CONTA)?.at(-1)?.em ?? '';
    assert.deepEqual((await amb.servico.listar(CONTA, 'seguidores')).map((p) => [p.usuario, p.desde]), [['ana', undefined]]);
    assert.deepEqual(
      (await amb.servico.listar(CONTA, 'historico-deixaram')).map((p) => [p.usuario, p.saiuEm]),
      [['bruno', segunda]]
    );
    assert.equal((await amb.servico.resumo(CONTA)).totais['historico-deixaram'], 1);
    await amb.servico.exportarCsv(CONTA, 'historico-deixaram');
    const colunas = (amb.textos.at(-1)?.conteudo ?? '').split('\r\n')[1].split(';');
    assert.equal(colunas.at(-1), formatarDataHora(segunda));
    assert.equal(colunas.at(-2), '');
  });
});

describe('texto do link da lista no perfil', () => {
  it('diz se a lista tem gente pelo primeiro número: dígito diferente de zero é gente, zero não, sem número é nulo', () => {
    assert.equal(listaTemGente('1.234 seguidores'), true);
    assert.equal(listaTemGente('1 seguidor'), true);
    assert.equal(listaTemGente('1,2 mil seguidores'), true);
    assert.equal(listaTemGente('0 seguidores'), false);
    assert.equal(listaTemGente('0,0 mil seguidores'), false);
    assert.equal(listaTemGente('seguidores'), null);
    assert.equal(listaTemGente(null), null);
  });

  it('o texto que chega da página passa só se for curto e for texto', () => {
    assert.equal(lerTextoDoLink({ texto: '1.234 seguidores' }), '1.234 seguidores');
    assert.equal(lerTextoDoLink({ texto: '' }), null);
    assert.equal(lerTextoDoLink({ texto: 'x'.repeat(61) }), null);
    assert.equal(lerTextoDoLink({}), null);
    assert.equal(lerTextoDoLink(null), null);
  });
});

describe('numeroDoTextoDaLista', () => {
  it('lê o número do link da lista no perfil, com milhar, "mil", "mi" e K', () => {
    assert.equal(numeroDoTextoDaLista('1.234 seguidores'), 1234);
    assert.equal(numeroDoTextoDaLista('1,234 followers'), 1234);
    assert.equal(numeroDoTextoDaLista('987 seguindo'), 987);
    assert.equal(numeroDoTextoDaLista('1,2 mil seguidores'), 1200);
    assert.equal(numeroDoTextoDaLista('12,5 mil seguidores'), 12500);
    assert.equal(numeroDoTextoDaLista('3,4 mi seguidores'), 3_400_000);
    assert.equal(numeroDoTextoDaLista('12.5K followers'), 12500);
    assert.equal(numeroDoTextoDaLista('seguidores'), null);
    assert.equal(numeroDoTextoDaLista(null), null);
  });
});

describe('listaDoEndereco', () => {
  it('reconhece a lista aberta pelo endereço do Instagram', () => {
    assert.deepEqual(listaDoEndereco('https://www.instagram.com/fulano/followers/'), { usuario: 'fulano', lista: 'seguidores' });
    assert.deepEqual(listaDoEndereco('https://www.instagram.com/fulano.de_tal/following/'), { usuario: 'fulano.de_tal', lista: 'seguindo' });
    assert.equal(listaDoEndereco('https://www.instagram.com/fulano/'), null);
    assert.equal(listaDoEndereco('https://www.instagram.com/p/ABC/'), null);
    assert.equal(listaDoEndereco('https://evil.test/fulano/followers/'), null);
    assert.equal(listaDoEndereco(null), null);
  });
});

describe('extrairListaAberta', () => {
  it('lê a lista aberta de outro perfil e grava o CSV com o nome do perfil, sem mexer nas listas da conta', async () => {
    const amb = montar({
      endereco: 'https://www.instagram.com/outra.pessoa/followers/',
      seguidores: [pessoa('1', 'ana'), pessoa('2', 'bruno'), pessoa('3', 'carla')],
      textoDoLinkDaLista: () => '3 seguidores'
    });
    const resultado = await amb.servico.extrairListaAberta(CONTA);
    assert.equal(resultado.usuario, 'outra.pessoa');
    assert.equal(resultado.lista, 'seguidores');
    assert.equal(resultado.quantidade, 3);
    assert.equal(resultado.completo, true);
    assert.equal(amb.textos.length, 1);
    assert.match(amb.textos[0].nome, /^outra\.pessoa_seguidores_\d{8}-\d{6}\.csv$/);
    assert.match(amb.textos[0].conteudo, /carla;/);
    assert.equal(amb.snapshots.get(CONTA), undefined, 'a extração não vira leitura da conta');
    assert.deepEqual(amb.log.perfis, [], 'não navega: usa a lista que já está aberta');
    assert.equal(amb.progresso.every((p) => p.extracao === true), true);
    assert.equal(amb.progresso.find((p) => p.etapa === 'seguidores')?.total, 3);
  });

  it('sem lista aberta na página, explica o que fazer e não grava nada', async () => {
    const amb = montar({ endereco: 'https://www.instagram.com/outra.pessoa/' });
    await assert.rejects(amb.servico.extrairListaAberta(CONTA), erroDe('IG_SEM_LISTA_ABERTA'));
    assert.equal(amb.textos.length, 0);
  });

  it('não roda junto com a leitura da conta', async () => {
    const amb = montar({
      endereco: 'https://www.instagram.com/outra.pessoa/following/',
      seguidores: gente(1, 4),
      aoEsperar: async (servico) => {
        await assert.rejects(servico.extrairListaAberta(CONTA), erroDe('SINC_EM_ANDAMENTO'));
      }
    });
    await amb.servico.sincronizar(CONTA);
  });
});
