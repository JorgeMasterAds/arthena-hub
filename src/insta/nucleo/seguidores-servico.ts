/**
 * Sincronização e consulta das listas de seguidores de uma conta.
 * Puro: a página da conta, a API do perfil, o disco e o relógio entram por DepsSeguidores (quem chama injeta).
 * As listas de seguidores e de seguindo são lidas NA PÁGINA da conta (o diálogo que o próprio Instagram abre).
 * O @ vem do guardado ou da barra lateral da própria página: a API do perfil não entra na leitura. Só leitura no Instagram.
 */
import { descreverErro, ErroApp } from '../../core/erros';
import { type EsperaDaConta, erroDeEspera, mensagemDeEspera } from './espera-instagram';
import {
  type AvisoDaPagina,
  calcularDatasDeSeguidores,
  calcularListas,
  type DatasDeSeguidores,
  ehCompleta,
  filtrarPorBusca,
  type ListaDaPagina,
  listaDoEndereco,
  listaTemGente,
  MENSAGEM_ESPERA,
  MENSAGEM_LISTA_VAZIA,
  MOTIVO_CANCELADO,
  MOTIVO_TROCA_CONTA,
  numeroDoTextoDaLista,
  paginarLista,
  paraCsv,
  type ResultadoPaginacao,
  type RodadaDaPagina,
  resumirListas,
  resumoVazio,
  situacaoDasListas,
  TIPOS_LISTA
} from './seguidores';
import type {
  ContaId,
  PessoaInsta,
  ProgressoSincronizacao,
  ResultadoExtracao,
  ResumoSeguidores,
  SnapshotSeguidores,
  TipoLista
} from './tipos';

/** Quantas sincronizações guardar por conta. Passou do limite, sai a mais antiga. */
export const SNAPSHOTS_MAXIMOS = 10;

const MENSAGEM_NAO_LOGADA = 'Esta conta não está logada no Instagram. Entre na conta e tente de novo.';
/** Em modo celular, o Instagram muda a página e o diálogo da lista não aparece como a leitura espera. */
const MENSAGEM_MODO_CELULAR =
  'Não dá para ler as listas em modo celular. Use a aba normal desta conta ou deixe a janela do Hub com mais de 900 px de largura, e tente de novo.';

/** Leitura das listas pela página da conta. O processo principal implementa; o serviço só pede rodadas e recebe o que a página vê. */
export interface LeitorDaPagina {
  /**
   * Põe a vista da conta no perfil dela, se ainda não estiver, e devolve a função que volta à página de antes.
   * Lança se a conta não estiver logada ou se o perfil não abrir.
   */
  irAoPerfil(contaId: ContaId, usuario: string): Promise<() => Promise<void>>;
  /** Abre o diálogo da lista pelo link da própria conta. Devolve o aviso quando não abriu, ou nulo. */
  abrirLista(contaId: ContaId, usuario: string, lista: ListaDaPagina): Promise<AvisoDaPagina | null>;
  /** Uma rodada: rola até o fim do diálogo, espera o Instagram carregar e devolve só as pessoas novas. */
  rodada(contaId: ContaId): Promise<RodadaDaPagina>;
  /** Fecha o diálogo, se estiver aberto. Não lança. */
  fecharLista(contaId: ContaId): Promise<void>;
  /** A conta é a que está na tela agora? */
  naTela(contaId: ContaId): boolean;
  /**
   * Texto do link da lista no perfil (ex.: "1.234 seguidores"), ou nulo quando a página não mostra. Só lê, não clica.
   * Opcional: sem ele, a lista vazia segue só a regra da base (ver conferirListaVazia).
   */
  textoDoLinkDaLista?(contaId: ContaId, usuario: string, lista: ListaDaPagina): Promise<string | null>;
  /** Endereço da página da conta agora (para saber qual lista está aberta). Opcional: sem ele, não há extração. */
  enderecoAtual?(contaId: ContaId): Promise<string | null>;
  /**
   * Modo da aba da conta agora: 'celular' quando a página está com o identificador de celular (o Instagram muda o layout).
   * Nulo quando a página não está no Instagram. Opcional: sem ele, a leitura não confere o modo.
   */
  modoDaPagina?(contaId: ContaId): Promise<'desktop' | 'celular' | null>;
  /** Passa a ler o diálogo que o usuário já abriu, sem clicar. Devolve o aviso, ou nulo. */
  adotarLista?(contaId: ContaId, usuario: string, lista: ListaDaPagina): Promise<AvisoDaPagina | null>;
  /** Encerra a leitura sem fechar o diálogo do usuário. Não lança. */
  soltarLista?(contaId: ContaId): Promise<void>;
}

export interface DepsSeguidores {
  /** @usuário guardado da conta (contas.json), ou nulo. A leitura não chama a API do perfil. */
  usuarioGuardado(contaId: ContaId): string | null;
  /** Lê o @usuário da barra lateral da própria página e guarda na conta. Devolve o @usuário, ou nulo se a página não mostrar. */
  lerUsuarioDaPagina(contaId: ContaId): Promise<string | null>;
  /** Leitura das listas pela página da conta. */
  pagina: LeitorDaPagina;
  /** Espera guardada da conta (disco). Conferida antes de cada leitura: com espera ativa, a leitura nem começa. */
  espera: EsperaDaConta;
  /** Snapshots guardados da conta, do mais antigo para o mais recente. */
  lerSnapshots(contaId: ContaId): Promise<SnapshotSeguidores[]>;
  /** Recebe a lista já cortada no máximo de SNAPSHOTS_MAXIMOS, na mesma ordem. */
  gravarSnapshots(contaId: ContaId, lista: SnapshotSeguidores[]): Promise<void>;
  /** Pausa entre as duas listas. */
  esperar(): Promise<void>;
  agora(): Date;
  emitirProgresso(progresso: ProgressoSincronizacao): void;
  /** Grava o texto em Documentos\ARTHENA Insta\Exportações\<nomeArquivo> e devolve o caminho completo. */
  gravarTexto(nomeArquivo: string, conteudo: string): Promise<string>;
  /** A conta ainda existe? Se não (foi removida no meio da leitura), nada é gravado. Padrão: sempre existe. */
  contaExiste?(contaId: ContaId): boolean;
  /** A conta está logada no Instagram? Conferido antes de ler, para a mensagem de login sair antes da do @. Padrão: sempre logada. */
  estaLogada?(contaId: ContaId): boolean;
  /** Máximo de pessoas por leitura de cada lista. */
  limitePorLeitura: number;
}

export interface ServicoSeguidores {
  /** Totais da última sincronização e a espera do Instagram da conta, se houver. Sem sincronização: resumo vazio. */
  resumo(contaId: ContaId): Promise<ResumoSeguidores>;
  /** Lê seguidores e depois seguindo, pela página da conta, devagar. Só uma leitura por conta por vez. */
  sincronizar(contaId: ContaId): Promise<void>;
  /** Pede para parar a leitura da conta. Sem leitura em andamento, não faz nada. */
  cancelar(contaId: ContaId): void;
  listar(contaId: ContaId, lista: TipoLista, busca?: string): Promise<PessoaInsta[]>;
  /**
   * Lê a lista (seguidores ou seguindo) aberta na página, de qualquer perfil, e grava um CSV. Só leitura, no mesmo
   * ritmo da leitura da conta. Divide a trava com sincronizar: uma leitura por conta por vez.
   */
  extrairListaAberta(contaId: ContaId): Promise<ResultadoExtracao>;
  /** Grava o CSV da lista (só quem passa na busca, se houver) e devolve o caminho. */
  exportarCsv(contaId: ContaId, lista: TipoLista, busca?: string): Promise<string>;
}

/** Estado de uma leitura em andamento. */
interface Leitura {
  /** Último progresso emitido: volta para a tela quando ela reabre no meio da leitura. */
  progresso: ProgressoSincronizacao | null;
  cancelado: boolean;
  /** true quando o Instagram pediu espera: não lê mais nada nesta rodada. */
  pausado: boolean;
}

interface ParSnapshots {
  atual: SnapshotSeguidores;
  /** Última leitura completa antes da atual: base de comparação de novos e deixaram de seguir (ver comparacaoPossivel). Nulo se não houver. */
  anterior: SnapshotSeguidores | null;
  /** Leitura mais recente, quando ela parou antes do fim e as listas vêm de uma completa mais antiga. */
  incompletaMaisNova: SnapshotSeguidores | null;
}

/** Leitura guardada da conta: o par de comparação e as datas (desde e histórico) das leituras completas. */
interface LeituraGuardada extends ParSnapshots {
  datas: DatasDeSeguidores;
}

/** AAAAMMDD-HHmmss no horário de Brasília, mesmo que o computador esteja em outro fuso. */
const FORMATO_BRASILIA = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
});

function carimboDoArquivo(data: Date): string {
  const partes: Record<string, string> = {};
  for (const parte of FORMATO_BRASILIA.formatToParts(data)) partes[parte.type] = parte.value;
  return `${partes.year}${partes.month}${partes.day}-${partes.hour}${partes.minute}${partes.second}`;
}

/** Só letras, números, ponto, traço e sublinhado: o nome vai para o disco. */
function nomeSeguro(usuario: string): string {
  return usuario.replace(/[^A-Za-z0-9._-]/g, '_') || 'conta';
}

function validarLista(lista: TipoLista): void {
  if (!TIPOS_LISTA.includes(lista)) throw new ErroApp('Lista desconhecida.', 'LISTA_INVALIDA');
}

/** Último valor conhecido de "privado" por @ (em minúsculas), da leitura mais nova para a mais antiga. Sem valor, fica de fora. */
function privadoConhecido(snapshots: SnapshotSeguidores[]): Map<string, boolean> {
  const conhecidos = new Map<string, boolean>();
  for (let indice = snapshots.length - 1; indice >= 0; indice -= 1) {
    for (const pessoa of [...snapshots[indice].seguidores, ...snapshots[indice].seguindo]) {
      const chave = pessoa.usuario.toLowerCase();
      if (typeof pessoa.privado === 'boolean' && !conhecidos.has(chave)) conhecidos.set(chave, pessoa.privado);
    }
  }
  return conhecidos;
}

/** A leitura completa mais recente da lista, ou nulo. É a base de comparação da leitura seguinte. */
function ultimaCompleta(snapshots: SnapshotSeguidores[]): SnapshotSeguidores | null {
  for (let indice = snapshots.length - 1; indice >= 0; indice -= 1) {
    if (ehCompleta(snapshots[indice])) return snapshots[indice];
  }
  return null;
}

/**
 * Corta o histórico no máximo de SNAPSHOTS_MAXIMOS, do mais antigo para o mais recente. A base da última leitura (a
 * completa mais recente antes dela) nunca sai: se ficou de fora do corte, entra no lugar da mais antiga que sobrou.
 */
function cortarSnapshots(lista: SnapshotSeguidores[]): SnapshotSeguidores[] {
  if (lista.length <= SNAPSHOTS_MAXIMOS) return lista;
  const recentes = lista.slice(-SNAPSHOTS_MAXIMOS);
  const base = ultimaCompleta(lista.slice(0, -1));
  if (base === null || recentes.includes(base)) return recentes;
  return [base, ...recentes.slice(1)];
}

export function criarServicoSeguidores(deps: DepsSeguidores): ServicoSeguidores {
  const leituras = new Map<ContaId, Leitura>();
  const existe = deps.contaExiste ?? (() => true);
  const logada = deps.estaLogada ?? (() => true);

  /** Conta removida no meio de uma operação: não grava nada. */
  function conferirConta(contaId: ContaId): void {
    if (!existe(contaId)) throw new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
  }

  /** A leitura das listas só acha o diálogo em modo desktop: em modo celular para antes de começar, com a orientação. */
  async function conferirModoDesktop(contaId: ContaId): Promise<void> {
    if ((await deps.pagina.modoDaPagina?.(contaId)) === 'celular') {
      throw new ErroApp(MENSAGEM_MODO_CELULAR, 'IG_MODO_CELULAR');
    }
  }

  /** Mensagem da espera com a hora, quando a espera já está guardada. Sem hora conhecida, a mensagem de reserva. */
  async function motivoDeEspera(contaId: ContaId): Promise<string> {
    const ate = await deps.espera.ateQuando(contaId);
    return ate === null ? MENSAGEM_ESPERA : mensagemDeEspera(ate, deps.agora());
  }

  /** Até quando a conta está em espera do Instagram (ISO), ou nulo. É a mesma espera que a leitura confere. */
  async function esperaDaConta(contaId: ContaId): Promise<string | null> {
    const ate = await deps.espera.ateQuando(contaId);
    return ate === null ? null : ate.toISOString();
  }

  /** Leitura guardada da conta: a atual, a base de comparação e as datas. Nulo sem nenhuma sincronização. */
  async function leituraDaConta(contaId: ContaId): Promise<LeituraGuardada | null> {
    const snapshots = await deps.lerSnapshots(contaId);
    if (snapshots.length === 0) return null;
    // A atual é a última gravada. Se ela parou antes do fim e existe uma completa antes, as listas saem da completa:
    // uma leitura interrompida não apaga Mútuos, Não seguem de volta e a comparação que já existiam.
    let indiceAtual = snapshots.length - 1;
    let incompletaMaisNova: SnapshotSeguidores | null = null;
    if (!ehCompleta(snapshots[indiceAtual])) {
      for (let indice = indiceAtual - 1; indice >= 0; indice -= 1) {
        if (ehCompleta(snapshots[indice])) {
          incompletaMaisNova = snapshots[indiceAtual];
          indiceAtual = indice;
          break;
        }
      }
    }
    const atual = snapshots[indiceAtual];
    // A base é a leitura completa mais recente antes dela; incompletas são puladas.
    let anterior: SnapshotSeguidores | null = null;
    for (let indice = indiceAtual - 1; indice >= 0; indice -= 1) {
      const candidato = snapshots[indice];
      if (candidato.completoSeguidores && candidato.completoSeguindo) {
        anterior = candidato;
        break;
      }
    }
    return { atual, anterior, incompletaMaisNova, datas: calcularDatasDeSeguidores(snapshots) };
  }

  /** Emite o progresso e guarda o último na leitura em andamento (ver resumo). */
  function emitir(progresso: ProgressoSincronizacao): void {
    const leitura = leituras.get(progresso.contaId);
    if (leitura) leitura.progresso = progresso;
    deps.emitirProgresso(progresso);
  }

  async function listaDe(contaId: ContaId, lista: TipoLista): Promise<PessoaInsta[]> {
    const leitura = await leituraDaConta(contaId);
    if (leitura === null) throw new ErroApp('Sincronize os seguidores primeiro.', 'SEM_DADOS');
    return calcularListas(leitura.atual, leitura.anterior, leitura.datas)[lista];
  }

  /** @usuário para o nome do CSV: o guardado. Exportar não lê nada no Instagram; sem ele, o nome sai genérico. */
  function usuarioDa(contaId: ContaId): string {
    return deps.usuarioGuardado(contaId) ?? '';
  }

  /**
   * @usuário para a leitura: o guardado (sem chamar a API do perfil). Sem ele, lê da barra lateral da página e guarda.
   * Se mesmo assim não houver, para com a mensagem para esperar a página carregar.
   */
  async function usuarioParaLeitura(contaId: ContaId): Promise<string> {
    const guardado = deps.usuarioGuardado(contaId);
    if (guardado) return guardado;
    const lido = await deps.lerUsuarioDaPagina(contaId);
    if (lido) return lido;
    throw new ErroApp('Não achei o seu perfil na barra lateral do Instagram. Espere a página carregar e tente de novo.', 'PERFIL_SEM_USUARIO');
  }

  async function gravarSnapshot(contaId: ContaId, snapshot: SnapshotSeguidores): Promise<void> {
    const anteriores = await deps.lerSnapshots(contaId);
    conferirConta(contaId);
    await deps.gravarSnapshots(contaId, cortarSnapshots([...anteriores, snapshot]));
  }

  /**
   * Lista que a página deu como completa, mas sem ninguém lido. Não vale como completa quando o perfil mostra gente nela,
   * ou quando o perfil não mostra a contagem e a base de comparação tem gente (vazio não substitui base com dados).
   * Com a contagem do perfil em zero, a lista vazia vale: uma conta que perdeu todo mundo não fica presa.
   */
  async function conferirListaVazia(
    contaId: ContaId,
    usuario: string,
    base: SnapshotSeguidores | null,
    lista: ListaDaPagina,
    lida: ResultadoPaginacao
  ): Promise<ResultadoPaginacao> {
    if (!lida.completo || lida.pessoas.length > 0) return lida;
    let texto: string | null = null;
    try {
      texto = (await deps.pagina.textoDoLinkDaLista?.(contaId, usuario, lista)) ?? null;
    } catch {
      texto = null;
    }
    const perfil = listaTemGente(texto);
    const baseTemGente = base !== null && (lista === 'seguidores' ? base.seguidores : base.seguindo).length > 0;
    const vale = perfil === null ? !baseTemGente : !perfil;
    return vale ? lida : { ...lida, completo: false, motivo: MENSAGEM_LISTA_VAZIA };
  }

  return {
    async resumo(contaId) {
      const leitura = await leituraDaConta(contaId);
      const esperaAte = await esperaDaConta(contaId);
      const leituraEmCurso = leituras.get(contaId);
      const andamento = { emAndamento: leituraEmCurso !== undefined, progresso: leituraEmCurso?.progresso ?? null };
      if (leitura === null) return { ...resumoVazio(esperaAte), ...andamento };
      const listas = calcularListas(leitura.atual, leitura.anterior, leitura.datas);
      return {
        ...resumirListas(listas, leitura.atual, leitura.anterior, esperaAte),
        ...situacaoDasListas(leitura.atual),
        ultimaIncompletaEm: leitura.incompletaMaisNova?.em ?? null,
        ...andamento
      };
    },

    async sincronizar(contaId) {
      if (leituras.has(contaId)) {
        throw new ErroApp('Já existe uma leitura em andamento nesta conta.', 'SINC_EM_ANDAMENTO');
      }
      // A trava entra antes de qualquer await: uma segunda leitura da mesma conta é recusada desde já.
      const leitura: Leitura = { cancelado: false, pausado: false, progresso: null };
      leituras.set(contaId, leitura);
      try {
        // Conta em espera do Instagram (guardada em disco): nada é lido, e a mensagem traz a hora.
        const ate = await deps.espera.ateQuando(contaId);
        if (ate !== null) throw erroDeEspera(ate, deps.agora());
        // A leitura só anda com a conta na tela.
        if (!deps.pagina.naTela(contaId)) throw new ErroApp(MOTIVO_TROCA_CONTA, 'CONTA_NAO_ATIVA');
      } catch (erro) {
        // Recusa antes de começar: a trava sai e a tela recebe o motivo (senão fica parada em "Iniciando a leitura").
        leituras.delete(contaId);
        deps.emitirProgresso({ contaId, etapa: 'erro', carregados: 0, total: null, mensagem: descreverErro(erro).erro });
        throw erro;
      }
      let carregados = 0;
      let voltarAoQueEstava: (() => Promise<void>) | null = null;
      // Volta à página de antes, uma vez só. Chamada ao fim da leitura e também se algo falhar no meio.
      const voltar = async (): Promise<void> => {
        const destino = voltarAoQueEstava;
        voltarAoQueEstava = null;
        if (destino !== null) await destino().catch(() => undefined);
      };

      // A trava é liberada no finally: qualquer falha daqui para baixo não deixa a conta presa.
      try {
        // Sem login, a mensagem é a de não logada: a checagem do @ vem depois.
        if (!logada(contaId)) throw new ErroApp(MENSAGEM_NAO_LOGADA, 'IG_NAO_LOGADO');
        await conferirModoDesktop(contaId);
        const usuario = await usuarioParaLeitura(contaId);
        voltarAoQueEstava = await deps.pagina.irAoPerfil(contaId, usuario);
        // Histórico guardado: o último valor conhecido de "privado" por @ (a página não mostra) e a base de comparação.
        const anteriores = await deps.lerSnapshots(contaId);
        const privados = privadoConhecido(anteriores);
        const base = ultimaCompleta(anteriores);

        const lerLista = async (lista: ListaDaPagina): Promise<ResultadoPaginacao> => {
          carregados = 0;
          // Total que o perfil mostra ("1.234 seguidores"): vira "X de Y" na tela. Sem ele, só a contagem.
          let total: number | null = null;
          try {
            total = numeroDoTextoDaLista((await deps.pagina.textoDoLinkDaLista?.(contaId, usuario, lista)) ?? null);
          } catch {
            total = null;
          }
          emitir({ contaId, etapa: lista, carregados, total });
          const resultado = await paginarLista({
            abrir: () => deps.pagina.abrirLista(contaId, usuario, lista),
            rodada: () => deps.pagina.rodada(contaId),
            fechar: () => deps.pagina.fecharLista(contaId),
            cancelado: () => leitura.cancelado,
            naTela: () => deps.pagina.naTela(contaId),
            // Espera guardada da conta (disco ou memória): conferida antes de abrir a lista e antes de cada rodada.
            esperaAtiva: async () => (await deps.espera.ateQuando(contaId)) !== null,
            limite: deps.limitePorLeitura,
            agora: () => deps.agora().getTime(),
            aoProgresso: (lidos) => {
              carregados = lidos;
              emitir({ contaId, etapa: lista, carregados: lidos, total });
            }
          });
          if (resultado.espera) leitura.pausado = true;
          const pessoas = resultado.pessoas.map((pessoa) => ({
            ...pessoa,
            privado: privados.get(pessoa.usuario.toLowerCase()) ?? null
          }));
          return { ...resultado, pessoas };
        };

        const seguidores = await conferirListaVazia(contaId, usuario, base, 'seguidores', await lerLista('seguidores'));
        // Cancelado, com pedido de espera do Instagram ou com a conta fora da tela: não começa a lista de seguindo.
        let seguindo: ResultadoPaginacao = {
          pessoas: [],
          completo: false,
          motivo: leitura.cancelado ? MOTIVO_CANCELADO : seguidores.motivo,
          espera: false
        };
        if (!leitura.cancelado && !leitura.pausado) {
          await deps.esperar();
          if (!leitura.cancelado) {
            seguindo = await conferirListaVazia(contaId, usuario, base, 'seguindo', await lerLista('seguindo'));
          }
        }

        await voltar();
        // Espera do Instagram: a página já guardou a espera na conta. A mensagem leva a hora dela.
        const motivoDaEspera = seguidores.espera || seguindo.espera ? await motivoDeEspera(contaId) : null;

        const lidas = seguidores.pessoas.length + seguindo.pessoas.length;
        const interrompida = !seguidores.completo || !seguindo.completo;
        // Leitura parcial sem nada lido não vira sincronização: não apagaria a comparação com a anterior.
        if (lidas > 0 || !interrompida) {
          await gravarSnapshot(contaId, {
            em: deps.agora().toISOString(),
            seguidores: seguidores.pessoas,
            seguindo: seguindo.pessoas,
            completoSeguidores: seguidores.completo,
            completoSeguindo: seguindo.completo
          });
        }
        if (leitura.cancelado && interrompida) {
          deps.emitirProgresso({ contaId, etapa: 'cancelado', carregados: lidas, total: null, mensagem: MOTIVO_CANCELADO });
          return;
        }
        deps.emitirProgresso({
          contaId,
          etapa: 'fim',
          carregados: lidas,
          total: null,
          mensagem: motivoDaEspera ?? seguidores.motivo ?? seguindo.motivo ?? undefined
        });
      } catch (erro) {
        deps.emitirProgresso({ contaId, etapa: 'erro', carregados, total: null, mensagem: descreverErro(erro).erro });
        throw erro;
      } finally {
        await voltar();
        leituras.delete(contaId);
      }
    },

    async extrairListaAberta(contaId) {
      const { enderecoAtual, adotarLista, soltarLista, rodada } = deps.pagina;
      if (!enderecoAtual || !adotarLista) throw new ErroApp('Função indisponível nesta versão.', 'SEM_SUPORTE');
      if (leituras.has(contaId)) {
        throw new ErroApp('Já existe uma leitura em andamento nesta conta.', 'SINC_EM_ANDAMENTO');
      }
      const leitura: Leitura = { cancelado: false, pausado: false, progresso: null };
      leituras.set(contaId, leitura);
      let lidos = 0;
      try {
        const ate = await deps.espera.ateQuando(contaId);
        if (ate !== null) throw erroDeEspera(ate, deps.agora());
        if (!deps.pagina.naTela(contaId)) throw new ErroApp(MOTIVO_TROCA_CONTA, 'CONTA_NAO_ATIVA');
        if (!logada(contaId)) throw new ErroApp(MENSAGEM_NAO_LOGADA, 'IG_NAO_LOGADO');
        await conferirModoDesktop(contaId);
        const aberta = listaDoEndereco(await enderecoAtual(contaId));
        if (aberta === null) {
          throw new ErroApp(
            'Abra na conta o perfil e clique em "seguidores" ou "seguindo" para abrir a lista. Depois toque em Extrair de novo.',
            'IG_SEM_LISTA_ABERTA'
          );
        }
        let total: number | null = null;
        try {
          total = numeroDoTextoDaLista((await deps.pagina.textoDoLinkDaLista?.(contaId, aberta.usuario, aberta.lista)) ?? null);
        } catch {
          total = null;
        }
        emitir({ contaId, etapa: aberta.lista, carregados: 0, total, extracao: true });
        const resultado = await paginarLista({
          abrir: () => adotarLista(contaId, aberta.usuario, aberta.lista),
          rodada: () => rodada(contaId),
          fechar: async () => {
            await soltarLista?.(contaId);
          },
          cancelado: () => leitura.cancelado,
          naTela: () => deps.pagina.naTela(contaId),
          esperaAtiva: async () => (await deps.espera.ateQuando(contaId)) !== null,
          limite: deps.limitePorLeitura,
          agora: () => deps.agora().getTime(),
          aoProgresso: (quantos) => {
            lidos = quantos;
            emitir({ contaId, etapa: aberta.lista, carregados: quantos, total, extracao: true });
          }
        });
        if (resultado.pessoas.length === 0) {
          throw new ErroApp(resultado.motivo ?? 'A lista aberta não mostrou ninguém. Role a lista na página e tente de novo.', 'LISTA_VAZIA');
        }
        conferirConta(contaId);
        const nomeArquivo = `${nomeSeguro(aberta.usuario)}_${aberta.lista}_${carimboDoArquivo(deps.agora())}.csv`;
        const caminho = await deps.gravarTexto(nomeArquivo, paraCsv(resultado.pessoas));
        const motivo = resultado.espera ? await motivoDeEspera(contaId) : resultado.motivo;
        deps.emitirProgresso({ contaId, etapa: 'fim', carregados: resultado.pessoas.length, total, extracao: true, mensagem: motivo ?? undefined });
        const saida: ResultadoExtracao = {
          caminho,
          usuario: aberta.usuario,
          lista: aberta.lista,
          quantidade: resultado.pessoas.length,
          completo: resultado.completo,
          motivo
        };
        return saida;
      } catch (erro) {
        deps.emitirProgresso({ contaId, etapa: 'erro', carregados: lidos, total: null, extracao: true, mensagem: descreverErro(erro).erro });
        throw erro;
      } finally {
        leituras.delete(contaId);
      }
    },

    cancelar(contaId) {
      const leitura = leituras.get(contaId);
      if (leitura) leitura.cancelado = true;
    },

    async listar(contaId, lista, busca = '') {
      validarLista(lista);
      return filtrarPorBusca(await listaDe(contaId, lista), busca);
    },

    async exportarCsv(contaId, lista, busca = '') {
      validarLista(lista);
      // Com busca na tela, exporta só o que a tela mostra.
      const pessoas = filtrarPorBusca(await listaDe(contaId, lista), busca);
      if (pessoas.length === 0) throw new ErroApp('Não há ninguém nesta lista para exportar.', 'LISTA_VAZIA');
      const usuario = usuarioDa(contaId);
      conferirConta(contaId);
      const nomeArquivo = `${nomeSeguro(usuario)}_${lista}_${carimboDoArquivo(deps.agora())}.csv`;
      return deps.gravarTexto(nomeArquivo, paraCsv(pessoas));
    }
  };
}
