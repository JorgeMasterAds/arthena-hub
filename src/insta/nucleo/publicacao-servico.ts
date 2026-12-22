/**
 * Publicar no Instagram Web: modelos de legenda, lembretes, histórico e a pergunta "Publicou?".
 * As regras (limites, avisos, formatos) ficam em publicacao.ts. Aqui fica o que mexe em disco e no fluxo, com tudo de
 * fora trocável (os testes usam memória falsa). Nunca publica: o clique final em Compartilhar é sempre do usuário.
 * Os lembretes seguem o padrão do "Lembrar desta conversa" do WhatsApp: guardados por conta, marcados antes do aviso.
 */
import { ErroApp } from '../../core/erros';
import type { ContaId } from '../../core/tipos';
import {
  agendamentosVencidos,
  analisarPublicacao,
  classificarArquivo,
  ehTipoPublicacao,
  LIMITE_AGENDAMENTOS,
  LIMITE_MODELOS,
  LIMITE_PUBLICACOES,
  lerAgendamento,
  lerModelo,
  lerRegistro,
  nomeDoArquivo,
  ordenarAgendamentos,
  ordenarModelos,
  ordenarPublicacoes,
  rotuloDoTipo,
  validarModelo,
  validarQuandoAgendar,
} from './publicacao';
import type { Agendamento, ArquivoPublicacao, ModeloLegenda, PedidoPublicacao, RegistroPublicacao, TipoPublicacao } from './tipos';

export const NOME_ARQUIVO_MODELOS = 'publicacao-modelos.json';
export const NOME_ARQUIVO_AGENDAMENTOS = 'publicacao-agendadas.json';
export const NOME_ARQUIVO_PUBLICACOES = 'publicacoes.json';

/** Intervalo da verificação dos lembretes vencidos. Igual ao do WhatsApp. */
export const INTERVALO_VERIFICACAO_MS = 30_000;
/** Maior número de arquivos que uma publicação lê de uma vez (o carrossel aceita 20). */
const MAXIMO_ARQUIVOS_LIDOS = 50;
/** Texto acima disto é recusado antes de qualquer análise. A legenda passa do limite do Instagram só como aviso. */
const LIMITE_TEXTO_PEDIDO = 20_000;
const EXPRESSAO_ID = /^[\w-]{1,64}$/;

/** O que o fluxo precisa para abrir a aba e preparar o campo de arquivo. */
export interface PedidoFluxo {
  contaId: ContaId;
  /** Id do registro da publicação: o andamento do fluxo volta com ele para a tela certa. */
  registroId: string;
  tipo: TipoPublicacao;
  /** Caminhos completos, já conferidos. */
  caminhos: string[];
  legenda: string;
}

/** Aviso nativo do sistema (lembrete que saiu). O clique é tratado por quem cria o serviço. */
export interface AvisoDePublicacao {
  contaId: ContaId;
  titulo: string;
  corpo: string;
}

/** Resultado de um lembrete que disparou nesta passada. */
export interface DisparoAgendamento {
  agendamento: Agendamento;
  /** preparado: a aba abriu e o fluxo está em andamento. falhou: não deu, e o motivo vai no agendamento. */
  situacao: 'preparado' | 'falhou';
  motivo: string | null;
}

/** Dependências do serviço. Disco, fluxo, aviso e relógio entram de fora. */
export interface DepsPublicacao {
  /** Caminho de um arquivo de dados da conta (pasta da conta + nome). */
  arquivoDaConta(contaId: ContaId, nome: string): string;
  lerJson<T>(arquivo: string, padrao: T): Promise<T>;
  alterarJson<T>(arquivo: string, padrao: T, alterar: (atual: T) => T): Promise<T>;
  /** Lê o arquivo do disco (tipo, tamanho, medidas, duração). Nulo quando não existe ou não é foto ou vídeo. */
  lerArquivo(caminho: string): Promise<ArquivoPublicacao | null>;
  /** Nome da conta para o aviso. */
  nomeDaConta(contaId: ContaId): string | null;
  contaExiste(contaId: ContaId): boolean;
  /** Contas do Instagram (a verificação lê cada uma). */
  listarContaIds(): readonly ContaId[];
  /**
   * Abre a aba em Modo celular, copia a legenda e prepara o campo de arquivo em segundo plano. Devolve quando a aba
   * abriu (o preparo segue depois). Lança ErroApp quando não consegue abrir a aba.
   */
  prepararFluxo(pedido: PedidoFluxo): Promise<void>;
  /** Mostra um aviso nativo. Chamado uma vez por lembrete. */
  notificar(aviso: AvisoDePublicacao): void;
  /** Avisa a tela que as listas de uma conta mudaram. */
  avisarMudanca(contaId: ContaId): void;
  /** Relógio em milissegundos desde 1970. */
  agora(): number;
  novoId(): string;
  /** Repete o passo no intervalo e devolve a função que cancela. Padrão: setInterval. */
  agendar?(passo: () => void, intervaloMs: number): () => void;
}

export interface ServicoPublicacao {
  /** Confere os caminhos e lê medidas e duração. Recusa o que não é foto ou vídeo do Instagram. */
  lerArquivos(caminhos: string[]): Promise<ArquivoPublicacao[]>;
  listarModelos(contaId: ContaId): Promise<ModeloLegenda[]>;
  /** Sem id, cria o modelo; com id, altera o existente. Devolve a lista atualizada. */
  salvarModelo(contaId: ContaId, entrada: { id?: unknown; nome?: unknown; tipo?: unknown; texto?: unknown }): Promise<ModeloLegenda[]>;
  excluirModelo(contaId: ContaId, id: string): Promise<ModeloLegenda[]>;
  /** Prepara a publicação agora: abre a aba, copia a legenda e registra a pergunta "Publicou?". Não publica. */
  executar(pedido: PedidoPublicacao): Promise<RegistroPublicacao>;
  /** Grava o lembrete para o horário (ISO 8601). Não abre nada agora. */
  agendar(pedido: PedidoPublicacao, quando: unknown): Promise<Agendamento>;
  listarAgendamentos(contaId: ContaId): Promise<Agendamento[]>;
  cancelarAgendamento(contaId: ContaId, id: string): Promise<Agendamento[]>;
  listarPublicacoes(contaId: ContaId): Promise<RegistroPublicacao[]>;
  /** Resposta à pergunta "Publicou?": true vai para o histórico; false descarta. */
  confirmarPublicacao(contaId: ContaId, id: string, publicou: boolean): Promise<RegistroPublicacao[]>;
  /** Liga a verificação dos lembretes (a cada 30 s, e uma passada logo). Chamar de novo não agenda outra. */
  iniciarVerificacao(): void;
  pararVerificacao(): void;
  /** Uma passada agora: dispara os lembretes vencidos que ainda não dispararam. */
  verificarAgora(): Promise<DisparoAgendamento[]>;
}

function erroDeDados(mensagem: string, codigo: string): ErroApp {
  return new ErroApp(mensagem, codigo);
}

/** Lista do disco, só com os itens que o leitor aceita. Arquivo que não é lista vira lista vazia. */
function lerLista<T>(bruto: unknown, ler: (valor: unknown) => T | null): T[] {
  if (!Array.isArray(bruto)) return [];
  return bruto.map((item) => ler(item)).filter((item): item is T => item !== null);
}

/**
 * Altera a lista do disco mexendo só nos itens válidos. Itens com formato errado (editados à mão) não somem:
 * voltam para o fim do arquivo, do jeito que estavam.
 */
function alterarLista<T>(bruto: unknown, ler: (valor: unknown) => T | null, mudar: (itens: T[]) => T[]): unknown[] {
  const itens: unknown[] = Array.isArray(bruto) ? bruto : [];
  const validos: T[] = [];
  const invalidos: unknown[] = [];
  for (const item of itens) {
    const lido = ler(item);
    if (lido === null) invalidos.push(item);
    else validos.push(lido);
  }
  return [...mudar(validos), ...invalidos];
}

/** Primeiro erro da análise, para mostrar na tela. */
function primeiroErro(avisos: { nivel: 'erro' | 'aviso'; mensagem: string }[]): string {
  return avisos.find((item) => item.nivel === 'erro')?.mensagem ?? 'Esta publicação não pode ser preparada.';
}

/** Publicar: modelos, lembretes, histórico e a pergunta "Publicou?", conta por conta. */
export function criarServicoPublicacao(deps: DepsPublicacao): ServicoPublicacao {
  const arquivoModelos = (contaId: ContaId): string => deps.arquivoDaConta(contaId, NOME_ARQUIVO_MODELOS);
  const arquivoAgendamentos = (contaId: ContaId): string => deps.arquivoDaConta(contaId, NOME_ARQUIVO_AGENDAMENTOS);
  const arquivoPublicacoes = (contaId: ContaId): string => deps.arquivoDaConta(contaId, NOME_ARQUIVO_PUBLICACOES);
  const agendarPadrao = (passo: () => void, intervaloMs: number): (() => void) => {
    const temporizador = setInterval(passo, intervaloMs);
    return () => clearInterval(temporizador);
  };
  const agendar = deps.agendar ?? agendarPadrao;
  let cancelarAgenda: (() => void) | null = null;
  let verificando = false;

  function garantirConta(contaId: ContaId): void {
    if (!deps.contaExiste(contaId)) throw erroDeDados('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
  }

  function tipoValido(valor: unknown): TipoPublicacao {
    if (!ehTipoPublicacao(valor)) throw erroDeDados('Escolha o tipo: post, reel ou story.', 'TIPO_INVALIDO');
    return valor;
  }

  function legendaValida(valor: unknown): string {
    if (typeof valor !== 'string') return '';
    if (Array.from(valor).length > LIMITE_TEXTO_PEDIDO) throw erroDeDados('A legenda está longa demais.', 'LEGENDA_LONGA');
    return valor;
  }

  /** Caminhos sem repetição, cada um com foto ou vídeo do Instagram e o arquivo existente. Lança o primeiro problema. */
  async function lerArquivosValidos(caminhos: unknown): Promise<ArquivoPublicacao[]> {
    if (!Array.isArray(caminhos) || caminhos.length === 0) {
      throw erroDeDados('Escolha pelo menos um arquivo.', 'SEM_ARQUIVO');
    }
    if (caminhos.length > MAXIMO_ARQUIVOS_LIDOS) {
      throw erroDeDados(`Escolha no máximo ${MAXIMO_ARQUIVOS_LIDOS} arquivos de uma vez.`, 'MUITOS_ARQUIVOS');
    }
    const unicos = [...new Set(caminhos)];
    const lidos: ArquivoPublicacao[] = [];
    for (const caminho of unicos) {
      if (typeof caminho !== 'string' || caminho.trim() === '') {
        throw erroDeDados('Um dos arquivos não foi reconhecido. Escolha de novo.', 'ARQUIVO_INVALIDO');
      }
      const nome = nomeDoArquivo(caminho);
      if (classificarArquivo(caminho) === null) {
        throw erroDeDados(`${nome} não é foto nem vídeo do Instagram. Use JPG, PNG, WEBP, MP4 ou MOV.`, 'ARQUIVO_NAO_SUPORTADO');
      }
      const arquivo = await deps.lerArquivo(caminho);
      if (arquivo === null) throw erroDeDados(`Não encontrei o arquivo ${nome}. Escolha de novo.`, 'ARQUIVO_NAO_ENCONTRADO');
      lidos.push(arquivo);
    }
    return lidos;
  }

  /** Confere tudo o que uma publicação precisa antes de preparar ou agendar. Devolve arquivos e legenda prontos. */
  async function conferirPedido(pedido: PedidoPublicacao): Promise<{ tipo: TipoPublicacao; legenda: string; arquivos: ArquivoPublicacao[] }> {
    garantirConta(pedido.contaId);
    const tipo = tipoValido(pedido.tipo);
    const legenda = legendaValida(pedido.legenda);
    const arquivos = await lerArquivosValidos(pedido.caminhos);
    const analise = analisarPublicacao(tipo, arquivos, legenda);
    if (!analise.podeContinuar) throw erroDeDados(primeiroErro(analise.avisos), 'PUBLICACAO_INVALIDA');
    return { tipo, legenda, arquivos };
  }

  async function alterarPublicacoes(contaId: ContaId, mudar: (lista: RegistroPublicacao[]) => RegistroPublicacao[]): Promise<RegistroPublicacao[]> {
    const bruto = await deps.alterarJson<unknown[]>(arquivoPublicacoes(contaId), [], (atual) =>
      alterarLista(atual, lerRegistro, mudar),
    );
    return ordenarPublicacoes(lerLista(bruto, lerRegistro));
  }

  async function alterarAgendamentos(
    contaId: ContaId,
    mudar: (lista: Agendamento[]) => Agendamento[],
  ): Promise<Agendamento[]> {
    const bruto = await deps.alterarJson<unknown[]>(arquivoAgendamentos(contaId), [], (atual) =>
      alterarLista(atual, lerAgendamento, mudar),
    );
    return ordenarAgendamentos(lerLista(bruto, lerAgendamento));
  }

  /**
   * Abre o fluxo e registra a pergunta "Publicou?". Usado pelo "Executar agora" e pelo lembrete que dispara.
   * Se a aba não abre, nada é registrado.
   */
  async function prepararERegistrar(
    contaId: ContaId,
    origem: 'agora' | 'agendada',
    tipo: TipoPublicacao,
    legenda: string,
    arquivos: ArquivoPublicacao[],
  ): Promise<RegistroPublicacao> {
    const id = deps.novoId();
    await deps.prepararFluxo({ contaId, registroId: id, tipo, caminhos: arquivos.map((arquivo) => arquivo.caminho), legenda });
    const registro: RegistroPublicacao = {
      id,
      contaId,
      tipo,
      quantidade: arquivos.length,
      arquivos: arquivos.map((arquivo) => arquivo.nome),
      em: new Date(deps.agora()).toISOString(),
      origem,
      situacao: 'aguardando',
      confirmadaEm: null,
    };
    await alterarPublicacoes(contaId, (lista) => [registro, ...lista].slice(0, LIMITE_PUBLICACOES));
    deps.avisarMudanca(contaId);
    return registro;
  }

  /** Prepara um lembrete no horário. Devolve null quando deu certo, ou o motivo para mostrar. */
  async function tentarPrepararLembrete(agendamento: Agendamento): Promise<string | null> {
    if (!deps.contaExiste(agendamento.contaId)) return 'A conta foi removida.';
    const arquivos: ArquivoPublicacao[] = [];
    for (const caminho of agendamento.caminhos) {
      const arquivo = await deps.lerArquivo(caminho);
      if (arquivo === null) return `Não encontrei o arquivo ${nomeDoArquivo(caminho)}. Prepare de novo.`;
      arquivos.push(arquivo);
    }
    try {
      await prepararERegistrar(agendamento.contaId, 'agendada', agendamento.tipo, agendamento.legenda, arquivos);
      return null;
    } catch (erro) {
      return erro instanceof ErroApp ? erro.message : 'Não consegui abrir o Instagram. Tente de novo.';
    }
  }

  async function dispararUm(agendamento: Agendamento, marca: string): Promise<DisparoAgendamento> {
    const motivo = await tentarPrepararLembrete(agendamento);
    if (motivo !== null) {
      await alterarAgendamentos(agendamento.contaId, (lista) =>
        lista.map((item) => (item.id === agendamento.id ? { ...item, motivo } : item)),
      ).catch(() => undefined);
    }
    const nome = deps.nomeDaConta(agendamento.contaId) ?? 'do Instagram';
    try {
      deps.notificar(
        motivo === null
          ? {
              contaId: agendamento.contaId,
              titulo: 'Hora de publicar',
              corpo: `${rotuloDoTipo(agendamento.tipo)} na conta ${nome}: confira a legenda e os arquivos e clique em Compartilhar. O app não publica sozinho.`,
            }
          : {
              contaId: agendamento.contaId,
              titulo: 'Não consegui preparar a publicação',
              corpo: motivo,
            },
      );
    } catch {
      console.error('Não consegui mostrar o aviso de uma publicação agendada.');
    }
    const disparado: Agendamento = { ...agendamento, situacao: 'disparada', disparadaEm: marca, motivo };
    return { agendamento: disparado, situacao: motivo === null ? 'preparado' : 'falhou', motivo };
  }

  async function verificarAgora(): Promise<DisparoAgendamento[]> {
    // Passada anterior ainda rodando: esta não roda, para nenhum lembrete sair duas vezes.
    if (verificando) return [];
    verificando = true;
    try {
      const agoraMs = deps.agora();
      const marca = new Date(agoraMs).toISOString();
      const disparos: DisparoAgendamento[] = [];
      for (const contaId of deps.listarContaIds()) {
        let vencidos: Agendamento[];
        try {
          vencidos = agendamentosVencidos(lerLista(await deps.lerJson<unknown[]>(arquivoAgendamentos(contaId), []), lerAgendamento), agoraMs);
        } catch {
          console.error('Não consegui ler os lembretes de publicação de uma conta.');
          continue;
        }
        for (const vencido of vencidos) {
          // Marca antes de preparar: se o app fechar no meio, o lembrete não se repete ao reabrir.
          try {
            await alterarAgendamentos(contaId, (lista) =>
              lista.map((item) => (item.id === vencido.id ? { ...item, situacao: 'disparada', disparadaEm: marca } : item)),
            );
          } catch {
            console.error('Não consegui marcar um lembrete de publicação como disparado.');
            continue;
          }
          disparos.push(await dispararUm(vencido, marca));
        }
        if (vencidos.length > 0) deps.avisarMudanca(contaId);
      }
      return disparos;
    } finally {
      verificando = false;
    }
  }

  /** Passada que não lança: falha de disco vira aviso no console e a verificação segue nas próximas. */
  async function passoSeguro(): Promise<void> {
    try {
      await verificarAgora();
    } catch {
      console.error('Não consegui verificar os lembretes de publicação.');
    }
  }

  return {
    lerArquivos: (caminhos) => lerArquivosValidos(caminhos),

    async listarModelos(contaId) {
      garantirConta(contaId);
      return ordenarModelos(lerLista(await deps.lerJson<unknown[]>(arquivoModelos(contaId), []), lerModelo));
    },

    async salvarModelo(contaId, entrada) {
      garantirConta(contaId);
      const id = typeof entrada.id === 'string' && entrada.id !== '' ? entrada.id : null;
      if (id !== null && !EXPRESSAO_ID.test(id)) throw erroDeDados('Modelo não encontrado.', 'NAO_ENCONTRADO');
      const dados = validarModelo(entrada);
      if (!dados.ok) throw erroDeDados(dados.erro, 'MODELO_INVALIDO');
      const agora = new Date(deps.agora()).toISOString();
      const bruto = await deps.alterarJson<unknown[]>(arquivoModelos(contaId), [], (atual) =>
        alterarLista(atual, lerModelo, (itens) => {
          if (id !== null) {
            if (!itens.some((item) => item.id === id)) throw erroDeDados('Modelo não encontrado.', 'NAO_ENCONTRADO');
            return itens.map((item) => (item.id === id ? { ...item, ...dados.dados, atualizadoEm: agora } : item));
          }
          if (itens.length >= LIMITE_MODELOS) {
            throw erroDeDados(`Você já tem ${LIMITE_MODELOS} modelos. Exclua algum antes de criar outro.`, 'LIMITE_MODELOS');
          }
          return [...itens, { id: deps.novoId(), ...dados.dados, atualizadoEm: agora }];
        }),
      );
      return ordenarModelos(lerLista(bruto, lerModelo));
    },

    async excluirModelo(contaId, id) {
      garantirConta(contaId);
      const bruto = await deps.alterarJson<unknown[]>(arquivoModelos(contaId), [], (atual) =>
        alterarLista(atual, lerModelo, (itens) => {
          if (!itens.some((item) => item.id === id)) throw erroDeDados('Modelo não encontrado.', 'NAO_ENCONTRADO');
          return itens.filter((item) => item.id !== id);
        }),
      );
      return ordenarModelos(lerLista(bruto, lerModelo));
    },

    async executar(pedido) {
      const { tipo, legenda, arquivos } = await conferirPedido(pedido);
      return prepararERegistrar(pedido.contaId, 'agora', tipo, legenda, arquivos);
    },

    async agendar(pedido, quando) {
      const { tipo, legenda, arquivos } = await conferirPedido(pedido);
      const horario = validarQuandoAgendar(quando, deps.agora());
      if (!horario.ok) throw erroDeDados(horario.erro, 'DATA_INVALIDA');
      const agendamento: Agendamento = {
        id: deps.novoId(),
        contaId: pedido.contaId,
        tipo,
        caminhos: arquivos.map((arquivo) => arquivo.caminho),
        legenda,
        quando: horario.iso,
        criadoEm: new Date(deps.agora()).toISOString(),
        situacao: 'agendada',
        disparadaEm: null,
        motivo: null,
      };
      await alterarAgendamentos(pedido.contaId, (lista) => {
        if (lista.filter((item) => item.situacao === 'agendada').length >= LIMITE_AGENDAMENTOS) {
          throw erroDeDados(`Você já tem ${LIMITE_AGENDAMENTOS} lembretes pendentes. Cancele algum antes.`, 'LIMITE_AGENDAMENTOS');
        }
        return [...lista, agendamento];
      });
      deps.avisarMudanca(pedido.contaId);
      return agendamento;
    },

    async listarAgendamentos(contaId) {
      garantirConta(contaId);
      return ordenarAgendamentos(lerLista(await deps.lerJson<unknown[]>(arquivoAgendamentos(contaId), []), lerAgendamento));
    },

    async cancelarAgendamento(contaId, id) {
      garantirConta(contaId);
      const lista = await alterarAgendamentos(contaId, (itens) => {
        if (!itens.some((item) => item.id === id)) throw erroDeDados('Lembrete não encontrado.', 'NAO_ENCONTRADO');
        return itens.filter((item) => item.id !== id);
      });
      deps.avisarMudanca(contaId);
      return lista;
    },

    async listarPublicacoes(contaId) {
      garantirConta(contaId);
      return ordenarPublicacoes(lerLista(await deps.lerJson<unknown[]>(arquivoPublicacoes(contaId), []), lerRegistro));
    },

    async confirmarPublicacao(contaId, id, publicou) {
      garantirConta(contaId);
      const agora = new Date(deps.agora()).toISOString();
      const lista = await alterarPublicacoes(contaId, (itens) => {
        if (!itens.some((item) => item.id === id)) throw erroDeDados('Publicação não encontrada.', 'NAO_ENCONTRADO');
        return itens.map((item) =>
          item.id === id && item.situacao === 'aguardando'
            ? { ...item, situacao: publicou ? 'publicada' : 'descartada', confirmadaEm: agora }
            : item,
        );
      });
      deps.avisarMudanca(contaId);
      return lista;
    },

    iniciarVerificacao() {
      if (cancelarAgenda !== null) return;
      cancelarAgenda = agendar(() => {
        void passoSeguro();
      }, INTERVALO_VERIFICACAO_MS);
      void passoSeguro();
    },

    pararVerificacao() {
      cancelarAgenda?.();
      cancelarAgenda = null;
    },

    verificarAgora,
  };
}
