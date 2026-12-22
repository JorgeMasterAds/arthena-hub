import { join } from 'node:path';
import { type ClienteMcp, type CodigoFalhaMcp, criarClienteMcp, type RespostaFerramentaMcp } from '../core/cliente-mcp';
import { criarCacheCrm } from '../core/cache-crm';
import { criarLimitador, LIMITES_NEXUS, type Limitador } from '../core/limite-chamadas';
import {
  chavesDoContato,
  completarMapa,
  type ConfiguracaoCrmSalva,
  configuracaoPadrao,
  digitosDoTelefone,
  escolherLeadDoTelefone,
  ferramentasAusentes,
  fichaDoLead,
  leadDaResposta,
  limparIdsDaEtapa,
  lerConfiguracaoSalva,
  lerOrdemKanban,
  LIMITE_CATEGORIA,
  MENSAGEM_BUSCA_VAZIA,
  MENSAGEM_CONVERSA_EM_GRUPO,
  MENSAGEM_CATEGORIA_LONGA,
  MENSAGEM_ETAPA_INEXISTENTE,
  MENSAGEM_ETIQUETA_VAZIA,
  MENSAGEM_ID_VAZIO,
  MENSAGEM_LEAD_OUTRO_PROJETO,
  MENSAGEM_NAO_ENCONTRADO,
  MENSAGEM_NOME_LEAD_VAZIO,
  MENSAGEM_NOTA_OUTRO_LEAD,
  MENSAGEM_NOTA_VAZIA,
  MENSAGEM_NUMERO_NAO_VISIVEL,
  MENSAGEM_RESPOSTA_INVALIDA,
  MENSAGEM_SEM_CONFIGURACAO,
  MENSAGEM_SEM_CONVERSA,
  MENSAGEM_SEM_ETAPAS,
  MENSAGEM_SEM_PROJETO,
  MENSAGEM_TELEFONE_CURTO,
  MENSAGEM_TELEFONE_LEAD_INVALIDO,
  MENSAGEM_URL_INVALIDA,
  mapaDoPreset,
  montarNegocio,
  normalizarTarefas,
  montarArgumentos,
  normalizarColunas,
  normalizarEtiquetas,
  normalizarLead,
  normalizarLeads,
  normalizarLeadsComTelefones,
  normalizarNotas,
  notaDaResposta,
  operacoesSemFerramenta,
  ordenarLeadsDoKanban,
  origemDaUrl,
  ROTULOS_OPERACAO,
  pareceTituloDeGrupo,
  telefonesIguais,
  textoDeBuscaPeloFinalDoTelefone,
  textosDeBuscaDoTelefone,
  tituloEhSoNumero,
  validarUrlMcp,
  VALOR_SEM_CRM,
} from '../core/crm';
import { definicoesDeCampos, type DefinicaoCampoLead, montarFichaLead, valorParaNexus } from '../core/ficha-lead';
import { ErroApp } from '../core/erros';
import type { AdaptadorIntegracao } from '../core/integracoes';
import type {
  ColunaCrm,
  ConfigCrm,
  ContaId,
  DadosSalvarCrm,
  LeadCrm,
  LeadDaConversa,
  MapaCrm,
  NotaCrm,
  OperacaoCrm,
  ProjetoCrm,
  QuadroKanbanCrm,
  NegocioCrm,
  DadosSalvarNegocio,
  DadosContatoLead,
  FichaLead,
  DadosNovaTarefa,
  SituacaoChipNexus,
  TarefaCrm,
  SituacaoLeadDaConversa,
} from '../core/tipos';
import { alterarJson, lerJson, removerArquivo } from './armazenamento';
import type { Caminhos } from './caminhos';
import type { PonteWhatsApp } from './ponte-whatsapp';
import type { CofreSegredos } from './segredos';
import type { ServicoVinculos } from './vinculos-servico';

/** CRM via MCP. Não confirma nada: quem chama já confirmou a ação com o usuário. */
export interface ServicoCrm extends AdaptadorIntegracao {
  obterConfig(): Promise<ConfigCrm>;
  salvarConfig(dados: DadosSalvarCrm): Promise<ConfigCrm>;
  /** Salva no cofre os valores encontrados e devolve os nomes dos campos preenchidos. */
  aplicarDeteccao(valores: { urlMcp?: string; bearer?: string }): Promise<string[]>;
  /** Projetos do CRM conectado (id e nome), para escolher por nome na tela. */
  /** Sem atualizar, volta a lista guardada quando há (a tela abre na hora e atualiza por trás). */
  projetos(opcoes?: { atualizar?: boolean }): Promise<ProjetoCrm[]>;
  /** Escolhe o projeto do Nexus desta conta. Use VALOR_SEM_CRM para dizer que o número não usa o CRM. */
  definirProjeto(contaId: ContaId, projeto: string): Promise<ConfigCrm>;
  /** Situação do CRM para o chip do topo do painel, na conta. */
  situacaoChip(contaId: ContaId): Promise<SituacaoChipNexus>;
  /** Colunas do funil e leads ativos do projeto para visualização em Kanban. */
  quadroKanban(contaId: ContaId, opcoes?: { atualizar?: boolean }): Promise<QuadroKanbanCrm>;
  /** Negócio (Kanban), valor e pagamentos do lead. Só com o preset Nexus Metrics. */
  negocio(contaId: ContaId, leadId: string): Promise<NegocioCrm>;
  salvarNegocio(contaId: ContaId, leadId: string, dados: DadosSalvarNegocio): Promise<NegocioCrm>;
  /** Ficha completa do lead: contato, etapa, etiquetas, campos personalizados, compras e histórico. */
  ficha(contaId: ContaId, leadId: string): Promise<FichaLead>;
  /** Grava no Nexus só o que mudou no contato e devolve a ficha atualizada. */
  salvarContato(contaId: ContaId, leadId: string, dados: DadosContatoLead): Promise<FichaLead>;
  /** Grava campos personalizados pelo nome do campo. Texto vazio apaga o valor. */
  salvarCampos(contaId: ContaId, leadId: string, valores: Record<string, string>): Promise<FichaLead>;
  /** Tarefas do quadro de tarefas ligadas ao lead. Só com o preset Nexus Metrics. */
  tarefas(contaId: ContaId, leadId: string): Promise<TarefaCrm[]>;
  /** Cria uma tarefa ligada ao lead e devolve a lista atualizada. */
  criarTarefa(contaId: ContaId, leadId: string, dados: DadosNovaTarefa): Promise<TarefaCrm[]>;
  /** Lead da conversa aberta. Com deFundo, é uma busca de fundo: sem vaga na cota, é descartada sem aviso. */
  /** Com atualizar, a busca do contato é refeita no Nexus (Verificar de novo), não lida do cache. */
  leadDaConversa(contaId: ContaId, opcoes?: { deFundo?: boolean; atualizar?: boolean }): Promise<LeadDaConversa>;
  buscar(contaId: ContaId, texto: string): Promise<LeadCrm[]>;
  colunas(contaId: ContaId): Promise<ColunaCrm[]>;
  etiquetas(contaId: ContaId): Promise<string[]>;
  notas(contaId: ContaId, leadId: string): Promise<NotaCrm[]>;
  mover(contaId: ContaId, leadId: string, colunaId: string): Promise<LeadCrm>;
  etiquetar(contaId: ContaId, leadId: string, etiqueta: string, remover: boolean): Promise<LeadCrm>;
  adicionarNota(contaId: ContaId, leadId: string, texto: string, titulo: string | null): Promise<NotaCrm>;
  /** Apaga uma nota do lead no Nexus, sem volta. Quem chama já confirmou com o usuário. Recusa nota que não é do lead. */
  apagarNota(contaId: ContaId, leadId: string, notaId: string): Promise<void>;
  /** Guarda a ordem dos cards de uma etapa, neste computador (o Nexus não guarda posição). Vale para o projeto da conta. */
  ordenarColuna(contaId: ContaId, colunaId: string, leadIds: string[]): Promise<void>;
  /** Cria o lead no Nexus (na etapa escolhida ou na primeira do funil) e grava o vínculo quando houver. */
  criarLead(
    contaId: ContaId,
    dados: { chave: string; chaves: string[]; nome: string; telefone: string; email?: string; colunaId?: string },
    /**
     * jaConferido: quem chama já comparou o telefone com a lista completa de leads do projeto (quadro completo),
     * então a busca de lead repetido é dispensada. Usado ao levar muitos leads de uma vez (Extrair grupo).
     */
    opcoes?: { jaConferido?: boolean },
  ): Promise<LeadCrm>;
  /** Liga o contato a um lead do projeto e grava o vínculo com a conversa. */
  vincularLead(contaId: ContaId, contato: { chave: string; chaves: string[] }, leadId: string): Promise<LeadCrm>;
  /** Desfaz os vínculos do contato da conversa aberta agora (telefone, @lid e nome). */
  desvincularContato(contaId: ContaId): Promise<void>;
  /** Teste de início: abre a sessão e lê os projetos, em uma chamada. Não grava nada. */
  verificarConexao(): Promise<{ ok: boolean; mensagem: string }>;
  /** Cria a categoria (etiqueta) no projeto. Se já existir, o Nexus devolve a que existe. */
  criarEtiqueta(contaId: ContaId, nome: string): Promise<void>;
}

/** Dependências do serviço. Os dois últimos existem para os testes: o padrão é o relógio e a espera reais. */
export interface DependenciasCrm {
  caminhos: Caminhos;
  cofre: CofreSegredos;
  ponte: PonteWhatsApp;
  /** Vínculos entre o contato da conversa e o lead do Nexus. */
  vinculos: ServicoVinculos;
  /** Procura de novo a chave do Nexus no Claude Code. Usada quando o Nexus recusa a chave. Null quando não acha. */
  detectarNexus?: () => Promise<{ bearer?: string } | null>;
  /** Relógio do limite de chamadas e do cache, em milissegundos. */
  relogio?: () => number;
  /** Espera do limite de chamadas, em milissegundos. */
  esperar?: (ms: number) => Promise<void>;
  /** Chamado quando a situação do CRM muda (chave recusada, chave aceita de novo). O painel lê o chip de novo. */
  aoMudarSituacao?: () => void;
}

/** Nome do segredo do token no cofre. O token nunca vai para o arquivo de configuração. */
const SEGREDO_BEARER = 'crm.bearer';
/** Por quanto tempo vale a consulta do lead de um contato. Abrir a mesma conversa de novo não gasta o limite do Nexus. */
const VALIDADE_LEAD_MS = 5 * 60_000;
/** Por quanto tempo valem as listas do projeto (colunas, etiquetas e projetos). */
const VALIDADE_LISTAS_MS = 10 * 60_000;
/** Quantos segundos esperar quando o Nexus não diz (o limite é por minuto). */
const SEGUNDOS_PADRAO_LIMITE = 60;
/** Leads que o quadro pede numa busca. */
const LIMITE_LEADS_DO_QUADRO = 200;
/** Quantos leads a busca pelo telefone da conversa traz. */
const LIMITE_BUSCA_TELEFONE = 100;
/** Quantos leads a busca da tela traz. */
const LIMITE_BUSCA_TELA = 50;
/** Chave das listas que não são de uma conta (os projetos do Nexus). */
const CHAVE_LISTAS_NEXUS = '_nexus';
/** Texto do chip quando o projeto está escolhido mas o nome nunca chegou. Nunca se mostra o UUID. */
const NOME_PROJETO_SEM_NOME = 'Projeto selecionado';
/** Depois de falhar ao buscar a lista de projetos, espera este tempo antes de tentar de novo. */
const PAUSA_APOS_FALHA_DE_PROJETOS_MS = 60_000;
/** Por quanto tempo vale a ficha crua de um lead (get_lead). Ficha, negócio, tarefas e notas do mesmo lead a usam. */
const VALIDADE_LEAD_BRUTO_MS = 30_000;
/** Prefixo da chave da ficha crua no cache. */
const PREFIXO_LEAD_BRUTO = 'lead-bruto:';
const MENSAGEM_FALHA_CRM = 'Não consegui falar com o CRM agora. Tente de novo.';
const MENSAGEM_LEAD_PODE_TER_SIDO_CRIADO = 'O lead pode ter sido criado. Confira no Nexus antes de tentar de novo.';
/** Por quanto tempo o Criar lead do contato fica bloqueado quando não se sabe se o lead foi criado. */
const VALIDADE_BLOQUEIO_CRIACAO_MS = 5 * 60_000;
const MENSAGEM_LEAD_SEM_DADOS = 'O CRM não devolveu os dados do lead. Atualize a lista e tente de novo.';
const MENSAGEM_NEXUS_RECUSOU =
  'O Nexus recusou a chave. Em Configurações > Integrações > Nexus, clique em Conectar de novo ou cole uma chave nova (no Nexus: Configurações > Chaves de API).';
const MENSAGEM_SEM_PROJETO_NUMERO_SEM_CRM =
  'Este número não usa o CRM. Escolha o projeto do Nexus para usar.';

/**
 * Id do lead numa resposta de criação. O Nexus pode trazer em lead.id, id ou data.id (e data.lead.id).
 * Null quando não há nenhum dos quatro.
 */
function idDoLeadCriado(dados: unknown): string | null {
  const bruto = dados as { lead?: { id?: unknown }; id?: unknown; data?: { id?: unknown; lead?: { id?: unknown } } } | null;
  const candidatos = [bruto?.lead?.id, bruto?.id, bruto?.data?.id, bruto?.data?.lead?.id];
  for (const candidato of candidatos) {
    if (typeof candidato === 'string' && candidato.trim() !== '') return candidato.trim();
    if (typeof candidato === 'number' && Number.isFinite(candidato)) return String(candidato);
  }
  return null;
}

/** Mensagem que pode ir para a tela. Erro inesperado não mostra detalhe: só o tipo vai para o console. */
function mensagemSegura(erro: unknown): string {
  if (erro instanceof ErroApp) {
    return erro.message;
  }
  console.error(`[Arthena Hub] CRM: falha inesperada (${erro instanceof Error ? erro.name : 'desconhecido'}).`);
  return MENSAGEM_FALHA_CRM;
}

function exigirTexto(valor: string, mensagem: string): string {
  const limpo = valor.trim();
  if (limpo === '') {
    throw new ErroApp(mensagem, 'DADOS_INVALIDOS');
  }
  return limpo;
}

/** Conteúdo útil da resposta de uma ferramenta: o estruturado, ou o texto lido como JSON. */
function conteudoDaFerramenta(resposta: RespostaFerramentaMcp): unknown {
  if (resposta.estruturado !== null && resposta.estruturado !== undefined) {
    return resposta.estruturado;
  }
  try {
    return JSON.parse(resposta.texto) as unknown;
  } catch {
    throw new ErroApp(MENSAGEM_RESPOSTA_INVALIDA, 'RESPOSTA_INVALIDA');
  }
}

function origemDoNexus(cfg: ConfiguracaoCrmSalva): string | null {
  return cfg.preset === 'nexus-metrics' ? origemDaUrl(cfg.urlMcp) : null;
}

/** Projeto do Nexus desta conta. Null quando a conta não escolheu projeto ou marcou que não usa o CRM. */
function projetoDaConta(cfg: ConfiguracaoCrmSalva, contaId: ContaId): string | null {
  const projeto = cfg.projetoPorConta[contaId];
  if (typeof projeto !== 'string') return null;
  const limpo = projeto.trim();
  return limpo === '' || limpo === VALOR_SEM_CRM ? null : limpo;
}

function exigirProjeto(cfg: ConfiguracaoCrmSalva, contaId: ContaId): string {
  const projeto = projetoDaConta(cfg, contaId);
  if (projeto === null) {
    const mensagem =
      cfg.projetoPorConta[contaId] === VALOR_SEM_CRM ? MENSAGEM_SEM_PROJETO_NUMERO_SEM_CRM : MENSAGEM_SEM_PROJETO;
    throw new ErroApp(mensagem, 'SEM_PROJETO', { contaId });
  }
  return projeto;
}

function semLead(
  situacao: SituacaoLeadDaConversa,
  mensagem: string,
  telefone: string | null = null
): LeadDaConversa {
  return { situacao, mensagem, telefone, lead: null };
}

/** Lista de projetos de uma resposta do Nexus (lista pura ou dentro de "projects"). Item sem id ou nome sai da lista. */
function lerListaDeProjetos(conteudo: unknown): ProjetoCrm[] {
  const lista = Array.isArray(conteudo)
    ? conteudo
    : conteudo !== null && typeof conteudo === 'object' && Array.isArray((conteudo as { projects?: unknown }).projects)
      ? (conteudo as { projects: unknown[] }).projects
      : null;
  if (lista === null) {
    throw new ErroApp(MENSAGEM_RESPOSTA_INVALIDA, 'RESPOSTA_INVALIDA');
  }
  const projetos: ProjetoCrm[] = [];
  for (const item of lista) {
    const projeto = item as { id?: unknown; name?: unknown; nome?: unknown; is_active?: unknown };
    const nome = typeof projeto.name === 'string' ? projeto.name : projeto.nome;
    if (typeof projeto.id === 'string' && typeof nome === 'string' && projeto.is_active !== false) {
      projetos.push({ id: projeto.id, nome });
    }
  }
  return projetos;
}

const MAXIMO_CAMPO_CONTATO = 200;
const EXPRESSAO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Campos de contato e a chave de cada um no Nexus (update_lead). */
const CAMPOS_DO_CONTATO_NO_NEXUS: ReadonlyArray<[keyof DadosContatoLead, string]> = [
  ['nome', 'name'],
  ['email', 'email'],
  ['telefone', 'phone'],
  ['empresa', 'organization'],
  ['cargo', 'job_title'],
  ['site', 'website'],
  ['instagram', 'instagram'],
  ['origem', 'source'],
];

/** Dados de contato sem espaço nas pontas. Erro de formato lança com mensagem para a tela. */
function validarContato(dados: DadosContatoLead): DadosContatoLead {
  const limpos: DadosContatoLead = {
    nome: dados.nome.trim(),
    email: dados.email.trim(),
    telefone: dados.telefone.trim(),
    empresa: dados.empresa.trim(),
    cargo: dados.cargo.trim(),
    site: dados.site.trim(),
    instagram: dados.instagram.trim(),
    origem: dados.origem.trim(),
  };
  if (limpos.nome === '') {
    throw new ErroApp('Escreva o nome do contato.', 'DADOS_INVALIDOS');
  }
  for (const valor of Object.values(limpos)) {
    if (valor.length > MAXIMO_CAMPO_CONTATO) {
      throw new ErroApp('Um dos campos passou de 200 caracteres.', 'DADOS_INVALIDOS');
    }
  }
  if (limpos.email !== '' && !EXPRESSAO_EMAIL.test(limpos.email)) {
    throw new ErroApp('Informe um e-mail válido.', 'DADOS_INVALIDOS');
  }
  if (limpos.site !== '' && !/^https?:\/\/\S+$/i.test(limpos.site)) {
    throw new ErroApp('O site precisa começar com http:// ou https://.', 'DADOS_INVALIDOS');
  }
  if (limpos.telefone !== '' && digitosDoTelefone(limpos.telefone).length < 8) {
    throw new ErroApp('Informe um telefone com DDD.', 'DADOS_INVALIDOS');
  }
  return limpos;
}

/**
 * Serviço do CRM via MCP. A configuração (sem segredo) fica em integracoes/crm.json; o token fica no cofre
 * com o nome "crm.bearer". Cada chamada de escrita confere se o lead é do projeto da conta antes de gravar.
 * Toda chamada ao Nexus passa pelo limite de chamadas. Se o Nexus recusar a chave, a chave é procurada de novo
 * no Claude Code e a chamada é repetida uma vez.
 */
export function criarServicoCrm(deps: DependenciasCrm): ServicoCrm {
  const { cofre, ponte, vinculos } = deps;
  const arquivo = join(deps.caminhos.dados, 'integracoes', 'crm.json');
  // Ordem dos cards de cada etapa. Fica em arquivo (e não no cache de memória), para sobreviver a reiniciar o app.
  const arquivoOrdem = join(deps.caminhos.dados, 'integracoes', 'crm-ordem.json');
  const agora = deps.relogio ?? (() => Date.now());
  const limitador: Limitador = criarLimitador(LIMITES_NEXUS, agora, deps.esperar);
  // Busca de fundo: a mesma cota, mas descartada na hora quando não há vaga (sem fila e sem aviso de pausa).
  const limitadorDeFundo: Limitador = {
    executar: <T,>(tarefa: () => Promise<T>) => limitador.executar(tarefa, { descartarSemVaga: true }),
  };
  const novoCache = () => criarCacheCrm({ ttlLeadMs: VALIDADE_LEAD_MS, ttlListasMs: VALIDADE_LISTAS_MS }, agora);
  let cache = novoCache();
  let clienteAtual: { url: string; bearer: string; cliente: ClienteMcp } | null = null;
  let clienteDeFundoAtual: { url: string; bearer: string; cliente: ClienteMcp } | null = null;
  /** Verdadeiro quando a última chamada foi recusada por chave, mesmo depois de tentar a chave detectada. */
  let chaveRecusada = false;
  /** Criações que podem ter ficado sem confirmação: o Criar lead do contato fica bloqueado até este instante. */
  const criacoesEmConfirmacao = new Map<string, number>();
  /**
   * Buscas do lead da conversa em andamento, por conta e contato. Ao abrir uma conversa, a aba CRM, o chip do botão Az
   * e a leitura da conversa aberta pedem o mesmo lead ao mesmo tempo: sem isto, cada um gastava as próprias chamadas do limite.
   */
  const buscasEmAndamento = new Map<string, { promessa: Promise<LeadDaConversa>; deFundo: boolean }>();
  /** Instante até o qual a lista de projetos não é pedida de novo, depois de uma falha (Nexus fora do ar). */
  let semListaDeProjetosAte = 0;
  /** Busca de projetos em andamento: quem pede enquanto ela roda espera a mesma resposta. */
  let buscaProjetosEmAndamento: Promise<ProjetoCrm[]> | null = null;
  /** Buscas da ficha crua do lead em andamento, por projeto e lead. Chamadas simultâneas esperam a mesma. */
  const buscasLeadEmAndamento = new Map<string, Promise<unknown>>();

  /** Troca de configuração ou de token: descarta o cliente, o cache e o aviso de chave recusada. */
  function esquecerEstado(): void {
    cache = novoCache();
    clienteAtual = null;
    clienteDeFundoAtual = null;
    chaveRecusada = false;
    semListaDeProjetosAte = 0;
  }

  async function lerConfiguracao(): Promise<ConfiguracaoCrmSalva> {
    return lerConfiguracaoSalva(await lerJson<unknown>(arquivo, null));
  }

  async function configurado(): Promise<boolean> {
    try {
      const cfg = await lerConfiguracao();
      return cfg.urlMcp !== '' && validarUrlMcp(cfg.urlMcp) !== null && (await cofre.existe(SEGREDO_BEARER));
    } catch {
      return false;
    }
  }

  async function lerConfigCrm(): Promise<ConfigCrm> {
    const cfg = await lerConfiguracao();
    return {
      preset: cfg.preset,
      urlMcp: cfg.urlMcp,
      bearerSalvo: await cofre.existe(SEGREDO_BEARER),
      projetoPorConta: cfg.projetoPorConta,
      mapa: cfg.mapa,
    };
  }

  /** Muda o aviso de chave recusada e avisa o painel, para o chip ser lido de novo. Só avisa quando muda. */
  function definirChaveRecusada(valor: boolean): void {
    if (chaveRecusada === valor) {
      return;
    }
    chaveRecusada = valor;
    deps.aoMudarSituacao?.();
  }

  /**
   * Cliente do Nexus. O limite de requisições é aplicado pelo próprio cliente MCP, a cada POST. Quando o Nexus
   * recusa a chave (401), a chave atual é procurada no Claude Code: se for outra, vai para o cofre e a chamada é
   * repetida uma vez. Se for a mesma, não repete.
   */
  function criarClienteNexus(url: string, bearer: string, deFundo: boolean): ClienteMcp {
    const limitadorDaChamada = deFundo ? limitadorDeFundo : limitador;
    let atual = criarClienteMcp({ url, bearer, limitador: limitadorDaChamada });
    let bearerAtual = bearer;

    /** Confere a chave atual no Claude Code. Devolve true se trocou a chave e recriou o cliente. */
    async function trocarChaveSeMudou(): Promise<boolean> {
      const detectado = deps.detectarNexus === undefined ? null : await deps.detectarNexus();
      const novo = detectado?.bearer?.trim() ?? '';
      if (novo === '' || novo === bearerAtual) {
        return false;
      }
      await cofre.salvar(SEGREDO_BEARER, novo);
      bearerAtual = novo;
      atual = criarClienteMcp({ url, bearer: novo, limitador: limitadorDaChamada });
      return true;
    }

    async function executar<T extends { ok: boolean; codigo?: CodigoFalhaMcp }>(
      operacao: (cliente: ClienteMcp) => Promise<T>
    ): Promise<T> {
      let resultado = await operacao(atual);
      if (!resultado.ok && resultado.codigo === 'TOKEN_RECUSADO' && (await trocarChaveSeMudou())) {
        resultado = await operacao(atual);
      }
      if (resultado.ok) {
        definirChaveRecusada(false);
      } else if (resultado.codigo === 'TOKEN_RECUSADO') {
        definirChaveRecusada(true);
      }
      return resultado;
    }

    return {
      iniciar: () => executar((cliente) => cliente.iniciar()),
      listarFerramentas: () => executar((cliente) => cliente.listarFerramentas()),
      chamarFerramenta: (nome, argumentos) => executar((cliente) => cliente.chamarFerramenta(nome, argumentos)),
    };
  }

  function clienteParaUso(url: string, bearer: string, deFundo: boolean): ClienteMcp {
    const guardado = deFundo ? clienteDeFundoAtual : clienteAtual;
    if (guardado !== null && guardado.url === url && guardado.bearer === bearer) {
      return guardado.cliente;
    }
    const cliente = criarClienteNexus(url, bearer, deFundo);
    if (deFundo) {
      clienteDeFundoAtual = { url, bearer, cliente };
    } else {
      clienteAtual = { url, bearer, cliente };
    }
    return cliente;
  }

  /** Configuração completa para usar o CRM: URL válida, token salvo e cliente pronto. Senão, lança SEM_CONFIGURACAO. */
  async function exigirCliente(deFundo = false): Promise<{ cfg: ConfiguracaoCrmSalva; cliente: ClienteMcp }> {
    const cfg = await lerConfiguracao();
    const bearer = await cofre.ler(SEGREDO_BEARER);
    if (cfg.urlMcp === '' || validarUrlMcp(cfg.urlMcp) === null || bearer === null) {
      throw new ErroApp(MENSAGEM_SEM_CONFIGURACAO, 'SEM_CONFIGURACAO');
    }
    return { cfg, cliente: clienteParaUso(cfg.urlMcp, bearer, deFundo) };
  }

  /** Converte a falha do cliente no erro da tela. Recusa de chave e pedido de pausa têm texto e código próprios. */
  function erroDoCliente(falha: { mensagem: string; codigo?: CodigoFalhaMcp; segundos?: number }): ErroApp {
    if (falha.codigo === 'CHAMADA_DESCARTADA') {
      return new ErroApp(falha.mensagem, 'CHAMADA_DESCARTADA');
    }
    if (falha.codigo === 'TOKEN_RECUSADO') {
      return new ErroApp(MENSAGEM_NEXUS_RECUSOU, 'TOKEN_RECUSADO');
    }
    if (falha.codigo === 'LIMITE_CHAMADAS') {
      const segundos = falha.segundos ?? SEGUNDOS_PADRAO_LIMITE;
      return new ErroApp(`O Nexus pediu uma pausa. Tente de novo em ${segundos} s.`, 'LIMITE_NEXUS', { segundos });
    }
    return new ErroApp(falha.mensagem, 'CRM_FALHOU');
  }

  /** Chama uma ferramenta do Nexus pelo nome. Só vale com o preset Nexus Metrics. */
  async function chamarNexus(cliente: ClienteMcp, ferramenta: string, argumentos: Record<string, unknown>): Promise<unknown> {
    const resposta = await cliente.chamarFerramenta(ferramenta, argumentos);
    if (!resposta.ok) {
      throw erroDoCliente(resposta);
    }
    return conteudoDaFerramenta(resposta.valor);
  }

  /** Tarefas ligadas a um lead. Confere antes que o lead é do projeto da conta. */
  async function listarTarefas(cliente: ClienteMcp, cfg: ConfiguracaoCrmSalva, projeto: string, leadId: string): Promise<TarefaCrm[]> {
    if (cfg.preset !== 'nexus-metrics') {
      throw new ErroApp('Tarefas só funcionam com o Nexus Metrics.', 'SEM_SUPORTE');
    }
    await conferirLeadDoProjeto(cliente, cfg, projeto, leadId);
    const dados = await chamarNexus(cliente, 'list_crm_tasks', { project_id: projeto, lead_id: leadId, limit: 20 });
    return normalizarTarefas(dados);
  }

  /**
   * Ficha crua do lead (get_lead), guardada 30 s sob o projeto. Ficha, negócio, tarefas e notas do mesmo lead usam uma
   * só consulta ao Nexus. Chamada que chega enquanto a mesma busca roda espera por ela. Escrita no lead tira a entrada
   * (invalidarLead). Com atualizar, vai ao Nexus.
   */
  async function lerLeadBruto(
    projeto: string,
    leadId: string,
    buscar: () => Promise<unknown>,
    atualizar = false
  ): Promise<unknown> {
    const chave = `${PREFIXO_LEAD_BRUTO}${leadId}`;
    if (!atualizar) {
      const guardado = cache.obterLead<unknown>(projeto, chave);
      if (guardado !== undefined) {
        return guardado;
      }
    }
    const chaveBusca = `${projeto}|${leadId}`;
    const emAndamento = buscasLeadEmAndamento.get(chaveBusca);
    if (emAndamento !== undefined && !atualizar) {
      return emAndamento;
    }
    const busca = buscar().then((dados) => {
      cache.guardarLead(projeto, chave, dados, leadId, VALIDADE_LEAD_BRUTO_MS);
      return dados;
    });
    buscasLeadEmAndamento.set(chaveBusca, busca);
    try {
      return await busca;
    } finally {
      if (buscasLeadEmAndamento.get(chaveBusca) === busca) {
        buscasLeadEmAndamento.delete(chaveBusca);
      }
    }
  }

  /** Definições dos campos personalizados do lead no projeto (inclui os campos de toda a conta). Guardadas 10 min. */
  async function lerDefinicoesCampos(cliente: ClienteMcp, projeto: string): Promise<DefinicaoCampoLead[]> {
    const guardadas = cache.obterLista<DefinicaoCampoLead[]>(projeto, 'camposLead');
    if (guardadas !== undefined) {
      return guardadas;
    }
    const definicoes = definicoesDeCampos(
      await chamarNexus(cliente, 'list_custom_fields', { project_id: projeto, object_type: 'lead' }),
    );
    cache.guardarLista(projeto, 'camposLead', definicoes);
    return definicoes;
  }

  /** Quadros de negócio do projeto (list_crm_deal_boards). Guardados 10 min. */
  async function lerQuadrosDeNegocio(cliente: ClienteMcp, projeto: string): Promise<unknown> {
    const guardados = cache.obterLista<unknown>(projeto, 'quadrosNegocio');
    if (guardados !== undefined) {
      return guardados;
    }
    const quadros = await chamarNexus(cliente, 'list_crm_deal_boards', { project_id: projeto });
    cache.guardarLista(projeto, 'quadrosNegocio', quadros);
    return quadros;
  }

  /** Ficha do lead: confere que ele é do projeto da conta e junta o lead com as definições dos campos. */
  async function lerFicha(
    cliente: ClienteMcp,
    cfg: ConfiguracaoCrmSalva,
    projeto: string,
    leadId: string,
    opcoes?: { atualizar?: boolean }
  ): Promise<FichaLead> {
    if (cfg.preset !== 'nexus-metrics') {
      throw new ErroApp('A ficha do lead só funciona com o Nexus Metrics.', 'SEM_SUPORTE');
    }
    const [dadosLead, definicoes] = await Promise.all([
      lerLeadBruto(projeto, leadId, () => chamarNexus(cliente, 'get_lead', { lead_id: leadId }), opcoes?.atualizar === true),
      lerDefinicoesCampos(cliente, projeto),
    ]);
    const leadBruto = ((dadosLead ?? {}) as { lead?: { project_id?: unknown } }).lead;
    if (typeof leadBruto?.project_id === 'string' && leadBruto.project_id !== projeto) {
      throw new ErroApp(MENSAGEM_LEAD_OUTRO_PROJETO, 'LEAD_OUTRO_PROJETO');
    }
    const ficha = montarFichaLead(dadosLead, definicoes);
    if (ficha === null) {
      throw new ErroApp(MENSAGEM_LEAD_SEM_DADOS, 'RESPOSTA_INVALIDA');
    }
    return ficha;
  }

  /** Lê o negócio, os quadros e os pagamentos de um lead. Confere que o lead é do projeto da conta. */
  async function lerNegocio(
    cliente: ClienteMcp,
    cfg: ConfiguracaoCrmSalva,
    projeto: string,
    leadId: string,
    opcoes?: { atualizar?: boolean }
  ): Promise<NegocioCrm> {
    if (cfg.preset !== 'nexus-metrics') {
      throw new ErroApp('Negócio e pagamentos só funcionam com o Nexus Metrics.', 'SEM_SUPORTE');
    }
    const [ficha, quadros] = await Promise.all([
      lerLeadBruto(projeto, leadId, () => chamarNexus(cliente, 'get_lead', { lead_id: leadId }), opcoes?.atualizar === true),
      lerQuadrosDeNegocio(cliente, projeto),
    ]);
    const lead = ((ficha ?? {}) as { lead?: { project_id?: unknown } }).lead;
    if (typeof lead?.project_id === 'string' && lead.project_id !== projeto) {
      throw new ErroApp(MENSAGEM_LEAD_OUTRO_PROJETO, 'LEAD_OUTRO_PROJETO');
    }
    return montarNegocio(ficha, quadros);
  }

  /** Chama uma operação do mapa. Falha do servidor vira ErroApp com a mensagem em português. */
  async function chamarOperacao(
    cliente: ClienteMcp,
    mapa: MapaCrm,
    operacao: OperacaoCrm,
    valores: Record<string, unknown>
  ): Promise<unknown> {
    const ferramenta = mapa[operacao];
    if (ferramenta.ferramenta.trim() === '') {
      throw new ErroApp(
        `Falta preencher a ferramenta de "${ROTULOS_OPERACAO[operacao]}" no mapeamento do CRM (Integrações).`,
        'MAPA_INCOMPLETO'
      );
    }
    const resposta = await cliente.chamarFerramenta(ferramenta.ferramenta, montarArgumentos(ferramenta, valores));
    if (!resposta.ok) {
      throw erroDoCliente(resposta);
    }
    return conteudoDaFerramenta(resposta.valor);
  }

  /**
   * Confere que o lead é do projeto da conta, antes de qualquer leitura ou escrita sobre ele.
   * Só vale quando a ficha do lead está mapeada e o servidor informa o projeto do lead.
   */
  async function conferirLeadDoProjeto(
    cliente: ClienteMcp,
    cfg: ConfiguracaoCrmSalva,
    projeto: string,
    leadId: string
  ): Promise<void> {
    if (cfg.mapa.obterLead.ferramenta.trim() === '') {
      return;
    }
    const ficha = fichaDoLead(
      await lerLeadBruto(projeto, leadId, () => chamarOperacao(cliente, cfg.mapa, 'obterLead', { leadId })),
    );
    if (ficha === null) {
      throw new ErroApp(MENSAGEM_LEAD_SEM_DADOS, 'RESPOSTA_INVALIDA');
    }
    if (typeof ficha.project_id === 'string' && ficha.project_id !== projeto) {
      throw new ErroApp(MENSAGEM_LEAD_OUTRO_PROJETO, 'LEAD_OUTRO_PROJETO');
    }
  }

  /** Dados atuais do lead depois de uma escrita. Null quando a ficha não está mapeada ou a leitura falha. */
  async function lerLeadAtual(cliente: ClienteMcp, cfg: ConfiguracaoCrmSalva, leadId: string): Promise<LeadCrm | null> {
    if (cfg.mapa.obterLead.ferramenta.trim() === '') {
      return null;
    }
    try {
      const ficha = fichaDoLead(await chamarOperacao(cliente, cfg.mapa, 'obterLead', { leadId }));
      return ficha === null ? null : normalizarLead(ficha, origemDoNexus(cfg));
    } catch {
      return null;
    }
  }

  function leadDaEscrita(dados: unknown, cfg: ConfiguracaoCrmSalva, leadId: string): LeadCrm {
    const lead = normalizarLead(leadDaResposta(dados), origemDoNexus(cfg));
    if (lead !== null) {
      return lead;
    }
    // Sem dados do lead na resposta e sem ficha mapeada: devolve só o identificador.
    return { id: leadId, nome: '', telefone: null, colunaId: null, colunaNome: null, etiquetas: [], valor: null, atualizadoEm: null, url: null };
  }

  /** Depois de gravar no lead, a consulta guardada dele deixa de valer. */
  function invalidarLead(contaId: ContaId, leadId: string): void {
    cache.invalidarLeadPorId(contaId, leadId);
    // A ficha crua do lead fica guardada sob o projeto, não sob a conta: tira por lead em todas as contas.
    cache.invalidarLeadEmTodas(leadId);
    // O Kanban mostra nome, valor e etiquetas do lead: a lista guardada da conta também deixa de valer.
    cache.invalidarLista(contaId, 'kanbanLeads');
    cache.invalidarLista(contaId, 'kanbanCompleto');
    cache.invalidarLista(contaId, 'kanbanTotal');
  }

  async function lerConfiguracaoParaTeste(): Promise<{ cfg: ConfiguracaoCrmSalva; bearer: string } | null> {
    const cfg = await lerConfiguracao();
    const bearer = await cofre.ler(SEGREDO_BEARER);
    if (cfg.urlMcp === '' || bearer === null) {
      return null;
    }
    return { cfg, bearer };
  }

  /** Guarda em crm.json o nome dos projetos que chegaram, para mostrar o nome mesmo com o Nexus fora do ar. */
  async function guardarNomesDosProjetos(projetos: ProjetoCrm[]): Promise<void> {
    try {
      const novos = projetos.filter((projeto) => projeto.nome !== '');
      const guardados = (await lerConfiguracao()).nomesProjetos;
      // Só grava quando algum nome é novo ou mudou: a lista chega muitas vezes e o arquivo não deve ser regravado à toa.
      if (novos.every((projeto) => guardados[projeto.id] === projeto.nome)) {
        return;
      }
      await alterarJson<unknown>(arquivo, configuracaoPadrao(), (atual) => {
        const cfg = lerConfiguracaoSalva(atual);
        const nomes = { ...cfg.nomesProjetos };
        for (const projeto of novos) {
          nomes[projeto.id] = projeto.nome;
        }
        return { ...cfg, nomesProjetos: nomes };
      });
    } catch {
      // O nome guardado é só um reforço: se não gravar, o painel segue com o nome que veio do servidor.
    }
  }

  /** Projetos do Nexus, direto do servidor. Guarda a lista no cache e os nomes no disco para o chip usar o nome. */
  async function buscarProjetos(cliente: ClienteMcp): Promise<ProjetoCrm[]> {
    const projetos = lerListaDeProjetos(await chamarNexus(cliente, 'list_projects', {}));
    cache.guardarLista(CHAVE_LISTAS_NEXUS, 'projetos', projetos);
    await guardarNomesDosProjetos(projetos);
    return projetos;
  }

  /**
   * Nome do projeto para o chip. Se a lista não puder ser lida, usa o nome guardado em crm.json; sem nome nenhum,
   * mostra "Projeto selecionado". Nunca devolve o id (UUID) cru.
   */
  async function nomeDoProjeto(cliente: ClienteMcp, id: string, cfg: ConfiguracaoCrmSalva): Promise<string> {
    const guardado = cfg.nomesProjetos[id] ?? NOME_PROJETO_SEM_NOME;
    const emCache = cache.obterLista<ProjetoCrm[]>(CHAVE_LISTAS_NEXUS, 'projetos');
    // Nexus fora do ar: depois de uma falha, não tenta de novo por um tempo (o chip é lido a cada troca de conta e conversa).
    if (emCache === undefined && agora() < semListaDeProjetosAte) {
      return guardado;
    }
    try {
      const lista = emCache ?? (await buscarProjetos(cliente));
      return lista.find((projeto) => projeto.id === id)?.nome ?? guardado;
    } catch {
      semListaDeProjetosAte = agora() + PAUSA_APOS_FALHA_DE_PROJETOS_MS;
      return guardado;
    }
  }

  /** Etapas do funil do projeto. Vêm do cache quando há, a menos que "forcar" peça a lista nova. */
  async function lerColunas(
    contaId: ContaId,
    cliente: ClienteMcp,
    cfg: ConfiguracaoCrmSalva,
    projeto: string,
    forcar = false
  ): Promise<ColunaCrm[]> {
    const guardadas = forcar ? undefined : cache.obterLista<ColunaCrm[]>(contaId, 'colunas');
    if (guardadas !== undefined) {
      return guardadas;
    }
    const colunas = normalizarColunas(await chamarOperacao(cliente, cfg.mapa, 'listarColunas', { projeto }));
    if (colunas === null) {
      throw new ErroApp(MENSAGEM_RESPOSTA_INVALIDA, 'RESPOSTA_INVALIDA');
    }
    cache.guardarLista(contaId, 'colunas', colunas);
    return colunas;
  }

  /**
   * Confere que a etapa existe no funil antes de mover, sem chamar o Nexus para escrever. Se a lista guardada
   * não tiver a etapa, pede a lista nova antes de recusar: uma etapa criada há pouco não vira erro.
   */
  async function conferirEtapa(
    contaId: ContaId,
    cliente: ClienteMcp,
    cfg: ConfiguracaoCrmSalva,
    projeto: string,
    colunaId: string
  ): Promise<void> {
    if (cfg.mapa.listarColunas.ferramenta.trim() === '') {
      return;
    }
    const existe = (colunas: ColunaCrm[]) => colunas.some((coluna) => coluna.id === colunaId);
    if (existe(await lerColunas(contaId, cliente, cfg, projeto))) {
      return;
    }
    if (!existe(await lerColunas(contaId, cliente, cfg, projeto, true))) {
      throw new ErroApp(MENSAGEM_ETAPA_INEXISTENTE, 'ETAPA_INEXISTENTE');
    }
  }

  /** Lead ligado ao contato pelo vínculo gravado. Null quando não há vínculo ou o lead não serve (outro projeto, apagado). */
  async function lerLeadVinculado(
    cliente: ClienteMcp,
    cfg: ConfiguracaoCrmSalva,
    projeto: string,
    contaId: ContaId,
    chave: string
  ): Promise<LeadCrm | null> {
    const leadId = await vinculos.obter(contaId, chave);
    if (leadId === null || cfg.mapa.obterLead.ferramenta.trim() === '') {
      return null;
    }
    try {
      const ficha = fichaDoLead(await chamarOperacao(cliente, cfg.mapa, 'obterLead', { leadId }));
      if (ficha === null) {
        return null;
      }
      if (typeof ficha.project_id === 'string' && ficha.project_id !== projeto) {
        return null;
      }
      return normalizarLead(ficha, origemDoNexus(cfg));
    } catch (erro) {
      // Chave recusada, limite de chamadas e chamada de fundo descartada chegam à tela. Descartada não pode virar
      // "não encontrado" e ir para o cache. O resto (lead apagado, por exemplo) só deixa o vínculo sem uso.
      if (
        erro instanceof ErroApp &&
        (erro.codigo === 'TOKEN_RECUSADO' || erro.codigo === 'LIMITE_NEXUS' || erro.codigo === 'CHAMADA_DESCARTADA')
      ) {
        throw erro;
      }
      return null;
    }
  }

  /** Dados do contato da conversa, já lidos da página: telefone (só dígitos, ou vazio), nome e as chaves em ordem. */
  interface ContatoDaConversa {
    telefone: string;
    nome: string | null;
    chaves: string[];
  }

  /**
   * Lead do Nexus que tem este telefone, tentando as variantes de busca (com e sem o 9) e, por último, os 4 dígitos
   * finais: telefone salvo com espaço, traço ou parênteses não casa com a busca só de dígitos. Null quando não acha.
   */
  async function buscarLeadPorTelefone(
    cliente: ClienteMcp,
    cfg: ConfiguracaoCrmSalva,
    projeto: string,
    telefone: string
  ): Promise<LeadCrm | null> {
    const final = textoDeBuscaPeloFinalDoTelefone(telefone);
    const textos = textosDeBuscaDoTelefone(telefone);
    for (const texto of final === null ? textos : [...textos, final]) {
      const dados = await chamarOperacao(cliente, cfg.mapa, 'buscarLead', {
        projeto,
        texto,
        limite: LIMITE_BUSCA_TELEFONE,
      });
      const candidatos = normalizarLeadsComTelefones(dados, origemDoNexus(cfg));
      if (candidatos === null) {
        throw new ErroApp(MENSAGEM_RESPOSTA_INVALIDA, 'RESPOSTA_INVALIDA');
      }
      const lead = escolherLeadDoTelefone(candidatos, telefone);
      if (lead !== null) {
        return lead;
      }
    }
    return null;
  }

  /** Lead do quadro (Kanban) já carregado com este telefone. Null quando o quadro não está guardado ou não tem o lead. */
  function leadNoQuadroCarregado(contaId: ContaId, telefone: string): LeadCrm | null {
    const leads = cache.obterLista<LeadCrm[]>(contaId, 'kanbanLeads');
    if (leads === undefined) {
      return null;
    }
    return leads.find((lead) => lead.telefone !== null && telefonesIguais(lead.telefone, telefone)) ?? null;
  }

  /**
   * Acha o lead do contato, nesta ordem: vínculo por telefone ou @lid, quadro já carregado, busca pelo telefone (com e
   * sem o 9) e só então vínculo por nome. O vínculo por nome só existe porque a pessoa clicou em Vincular ou Criar.
   * Com usarQuadro falso (Verificar de novo, criar lead), o quadro guardado não é usado.
   */
  async function acharLeadDoContato(
    cliente: ClienteMcp,
    cfg: ConfiguracaoCrmSalva,
    projeto: string,
    contaId: ContaId,
    contato: ContatoDaConversa,
    usarQuadro: boolean
  ): Promise<{ lead: LeadCrm; origem: 'telefone' | 'vinculo' } | null> {
    for (const chave of contato.chaves.filter((item) => !item.startsWith('nome:'))) {
      const lead = await lerLeadVinculado(cliente, cfg, projeto, contaId, chave);
      if (lead !== null) {
        return { lead, origem: 'vinculo' };
      }
    }
    if (contato.telefone !== '') {
      // Com o quadro guardado, o lead desse telefone já está na tela: a busca no Nexus não é preciso.
      const doQuadro = usarQuadro ? leadNoQuadroCarregado(contaId, contato.telefone) : null;
      if (doQuadro !== null) {
        return { lead: doQuadro, origem: 'telefone' };
      }
      const lead = await buscarLeadPorTelefone(cliente, cfg, projeto, contato.telefone);
      if (lead !== null) {
        return { lead, origem: 'telefone' };
      }
    }
    const chaveNome = contato.chaves.find((item) => item.startsWith('nome:'));
    if (chaveNome !== undefined) {
      const lead = await lerLeadVinculado(cliente, cfg, projeto, contaId, chaveNome);
      if (lead !== null) {
        return { lead, origem: 'vinculo' };
      }
    }
    return null;
  }

  /** Grava o vínculo do contato com o lead e tira do cache o "não encontrado" de todas as chaves do contato. */
  async function ligarLeadAoContato(
    cliente: ClienteMcp,
    cfg: ConfiguracaoCrmSalva,
    contaId: ContaId,
    chavePrincipal: string,
    chaves: string[],
    leadId: string,
    lead: LeadCrm | null
  ): Promise<LeadCrm> {
    if (chavePrincipal !== '') {
      await vinculos.gravar(contaId, chavePrincipal, leadId);
    }
    for (const chave of new Set([chavePrincipal, ...chaves])) {
      if (chave !== '') {
        cache.invalidarLead(contaId, chave);
      }
    }
    return lead ?? (await lerLeadAtual(cliente, cfg, leadId)) ?? leadDaEscrita({}, cfg, leadId);
  }

  /** Procura o lead do contato e devolve a situação para a tela. Sem lead, traz nome e telefone para criar ou vincular. */
  async function procurarLeadDoContato(
    cliente: ClienteMcp,
    cfg: ConfiguracaoCrmSalva,
    projeto: string,
    contaId: ContaId,
    contato: ContatoDaConversa,
    usarQuadro: boolean
  ): Promise<LeadDaConversa> {
    const telefoneLido = contato.telefone === '' ? null : contato.telefone;
    if (contato.telefone !== '' && textosDeBuscaDoTelefone(contato.telefone).length === 0) {
      return { situacao: 'nao-encontrado', mensagem: MENSAGEM_TELEFONE_CURTO, telefone: contato.telefone, lead: null };
    }
    const achado = await acharLeadDoContato(cliente, cfg, projeto, contaId, contato, usarQuadro);
    if (achado !== null) {
      return {
        situacao: 'encontrado',
        mensagem: 'Lead encontrado.',
        telefone: telefoneLido,
        lead: achado.lead,
        origem: achado.origem,
      };
    }
    return {
      situacao: 'nao-encontrado',
      mensagem: MENSAGEM_NAO_ENCONTRADO,
      telefone: telefoneLido,
      lead: null,
      codigo: 'LEAD_NAO_ENCONTRADO',
      contato: {
        nome: contato.nome,
        telefone: telefoneLido,
        chave: contato.chaves[0] ?? '',
        chaves: contato.chaves,
      },
    };
  }

  return {
    configurado,

    /**
     * Teste de conexão: lista as ferramentas, confere as do mapa, lê os projetos e, com projeto escolhido,
     * lê as colunas. Usa o mesmo caminho das outras chamadas, então a chave recusada e o limite valem aqui também.
     */
    async testar() {
      try {
        const salva = await lerConfiguracaoParaTeste();
        if (salva === null) {
          return { ok: false, mensagem: MENSAGEM_SEM_CONFIGURACAO };
        }
        const { cfg, bearer } = salva;
        // Teste sempre com cliente novo: o resultado reflete o token e a URL salvos agora.
        const cliente = criarClienteNexus(cfg.urlMcp, bearer, false);
        const ferramentas = await cliente.listarFerramentas();
        if (!ferramentas.ok) {
          return { ok: false, mensagem: erroDoCliente(ferramentas).message };
        }
        const nomes = ferramentas.valor.map((ferramenta) => ferramenta.nome);
        const faltam = operacoesSemFerramenta(cfg.mapa);
        if (faltam.length > 0) {
          return {
            ok: false,
            mensagem: `Falta preencher o mapeamento de: ${faltam.map((operacao) => ROTULOS_OPERACAO[operacao]).join(', ')}.`,
          };
        }
        const ausentes = ferramentasAusentes(cfg.mapa, nomes);
        if (ausentes.length > 0) {
          return {
            ok: false,
            mensagem: `O servidor não tem estas ferramentas: ${ausentes.join(', ')}. Ajuste o mapeamento em Integrações.`,
          };
        }
        const projetos = lerListaDeProjetos(await chamarNexus(cliente, 'list_projects', {}));
        const projeto = Object.values(cfg.projetoPorConta).find(
          (valor) => typeof valor === 'string' && valor.trim() !== '' && valor.trim() !== VALOR_SEM_CRM,
        );
        if (projeto === undefined || projeto === null) {
          return {
            ok: true,
            mensagem: `Servidor conectado, com ${nomes.length} ferramentas e ${projetos.length} projetos. Escolha o projeto de cada conta para testar a leitura.`,
          };
        }
        const colunas = normalizarColunas(
          await chamarOperacao(cliente, cfg.mapa, 'listarColunas', { projeto: projeto.trim() })
        );
        if (colunas === null) {
          return { ok: false, mensagem: MENSAGEM_RESPOSTA_INVALIDA };
        }
        return {
          ok: true,
          mensagem: `Conexão testada: ${nomes.length} ferramentas, ${projetos.length} projetos e ${colunas.length} colunas no projeto.`,
        };
      } catch (erro) {
        return { ok: false, mensagem: mensagemSegura(erro) };
      }
    },

    async desconectar() {
      await removerArquivo(arquivo);
      await removerArquivo(arquivoOrdem);
      await cofre.remover(SEGREDO_BEARER);
      esquecerEstado();
    },

    obterConfig: lerConfigCrm,

    async salvarConfig(dados) {
      const urlDigitada = dados.urlMcp.trim();
      const urlMcp = urlDigitada === '' ? '' : validarUrlMcp(urlDigitada);
      if (urlMcp === null) {
        throw new ErroApp(MENSAGEM_URL_INVALIDA, 'URL_INVALIDA');
      }
      // Campo de token vazio mantém o token que já está no cofre.
      const bearer = dados.bearer?.trim() ?? '';
      if (bearer !== '') {
        await cofre.salvar(SEGREDO_BEARER, bearer);
      }
      const projetoPorConta: Record<ContaId, string | null> = {};
      for (const [contaId, projeto] of Object.entries(dados.projetoPorConta)) {
        projetoPorConta[contaId] = projeto?.trim() || null;
      }
      const cfg: ConfiguracaoCrmSalva = {
        preset: dados.preset,
        urlMcp,
        projetoPorConta,
        nomesProjetos: {},
        mapa: completarMapa(dados.mapa, mapaDoPreset(dados.preset)),
      };
      // Os nomes de projeto já guardados continuam valendo: não são campo da tela.
      await alterarJson<unknown>(arquivo, configuracaoPadrao(), (atual) => ({
        ...cfg,
        nomesProjetos: lerConfiguracaoSalva(atual).nomesProjetos,
      }));
      esquecerEstado();
      return lerConfigCrm();
    },

    async aplicarDeteccao(valores) {
      const preenchidos: string[] = [];
      // Campo ausente, nulo ou fora do tipo texto simplesmente não é preenchido.
      const urlEncontrada = typeof valores.urlMcp === 'string' ? validarUrlMcp(valores.urlMcp) : null;
      if (urlEncontrada !== null) {
        await alterarJson<unknown>(arquivo, configuracaoPadrao(), (atual) => ({
          ...lerConfiguracaoSalva(atual),
          urlMcp: urlEncontrada,
        }));
        preenchidos.push('URL do servidor MCP');
      }
      const bearer = typeof valores.bearer === 'string' ? valores.bearer.trim() : '';
      if (bearer !== '') {
        await cofre.salvar(SEGREDO_BEARER, bearer);
        preenchidos.push('Bearer (token)');
      }
      esquecerEstado();
      return preenchidos;
    },

    async definirProjeto(contaId, projeto) {
      const valor = projeto.trim();
      if (valor === '') {
        throw new ErroApp('Escolha o projeto do Nexus para este número.', 'DADOS_INVALIDOS');
      }
      await alterarJson<unknown>(arquivo, configuracaoPadrao(), (atual) => {
        const cfg = lerConfiguracaoSalva(atual);
        return { ...cfg, projetoPorConta: { ...cfg.projetoPorConta, [contaId]: valor } };
      });
      // Trocar de projeto muda tudo o que estava guardado para a conta.
      cache.invalidarConta(contaId);
      return lerConfigCrm();
    },

    async situacaoChip(contaId) {
      if (!(await configurado())) {
        return { tipo: 'desligado' };
      }
      if (chaveRecusada) {
        return { tipo: 'chave-recusada' };
      }
      const cfg = await lerConfiguracao();
      const projeto = projetoDaConta(cfg, contaId);
      if (projeto !== null) {
        const { cliente } = await exigirCliente();
        return { tipo: 'projeto', id: projeto, nome: await nomeDoProjeto(cliente, projeto, cfg) };
      }
      return cfg.projetoPorConta[contaId] === VALOR_SEM_CRM ? { tipo: 'sem-crm' } : { tipo: 'escolher-projeto' };
    },

    /**
     * Lead ligado à conversa aberta. Ordem: vínculo por telefone ou @lid, busca pelo telefone (com e sem o 9),
     * e só então vínculo por nome. Conversa em grupo não usa o CRM. Sem lead, a situação LEAD_NAO_ENCONTRADO
     * traz nome e telefone do contato, para criar ou vincular. Não lança: qualquer falha vira uma situação.
     */
    async leadDaConversa(contaId, opcoes) {
      try {
        const { cfg, cliente } = await exigirCliente(opcoes?.deFundo === true);
        const projeto = projetoDaConta(cfg, contaId);
        if (projeto === null) {
          const mensagem =
            cfg.projetoPorConta[contaId] === VALOR_SEM_CRM ? MENSAGEM_SEM_PROJETO_NUMERO_SEM_CRM : MENSAGEM_SEM_PROJETO;
          return semLead('sem-projeto', mensagem);
        }
        const pedido = await ponte.pedirTelefone(contaId);
        if (pedido.grupo === true) {
          return semLead('grupo', MENSAGEM_CONVERSA_EM_GRUPO);
        }
        const telefone = digitosDoTelefone(pedido.telefone);
        const lid = pedido.lid ?? null;
        if (telefone === '' && lid === null && !pedido.conversaAberta) {
          return semLead('sem-conversa', MENSAGEM_SEM_CONVERSA);
        }
        // Sem número nem @lid, título com participantes separados por vírgula é grupo, não contato.
        if (telefone === '' && lid === null && pareceTituloDeGrupo(pedido.contato)) {
          return semLead('grupo', MENSAGEM_CONVERSA_EM_GRUPO);
        }
        // Título que é só número (contato sem nome salvo) não é nome: o número já vai no telefone.
        const nome = pedido.contato === null || tituloEhSoNumero(pedido.contato) ? null : pedido.contato;
        const chavesIniciais = chavesDoContato({ telefone: telefone === '' ? null : telefone, lid, nome });
        if (chavesIniciais.length === 0) {
          return semLead('nao-encontrado', MENSAGEM_NUMERO_NAO_VISIVEL);
        }
        const chavePrincipal = chavesIniciais[0] ?? '';
        // Verificar de novo: a busca deste contato é refeita no Nexus, então a entrada guardada sai antes.
        if (opcoes?.atualizar === true) {
          cache.invalidarLead(contaId, chavePrincipal);
        }
        const guardada = cache.obterLead<LeadDaConversa>(contaId, chavePrincipal);
        if (guardada !== undefined) {
          return guardada;
        }
        const chaveBusca = `${contaId}|${chavePrincipal}`;
        const deFundo = opcoes?.deFundo === true;
        const emAndamento = buscasEmAndamento.get(chaveBusca);
        // Uma busca de fundo pode ser descartada pelo limite: quem não é de fundo não espera por ela.
        if (emAndamento !== undefined && opcoes?.atualizar !== true && (!emAndamento.deFundo || deFundo)) {
          return await emAndamento.promessa;
        }
        const promessa = (async () => {
          const contato: ContatoDaConversa = { telefone, nome, chaves: chavesIniciais };
          const resultado = await procurarLeadDoContato(cliente, cfg, projeto, contaId, contato, opcoes?.atualizar !== true);
          cache.guardarLead(contaId, chavePrincipal, resultado, resultado.lead?.id ?? null);
          return resultado;
        })();
        buscasEmAndamento.set(chaveBusca, { promessa, deFundo });
        try {
          return await promessa;
        } finally {
          if (buscasEmAndamento.get(chaveBusca)?.promessa === promessa) {
            buscasEmAndamento.delete(chaveBusca);
          }
        }
      } catch (erro) {
        const situacao: SituacaoLeadDaConversa =
          erro instanceof ErroApp && erro.codigo === 'SEM_CONFIGURACAO' ? 'sem-configuracao' : 'erro';
        return { ...semLead(situacao, mensagemSegura(erro)), codigo: erro instanceof ErroApp ? erro.codigo : null };
      }
    },

    async buscar(contaId, texto) {
      const termo = exigirTexto(texto, MENSAGEM_BUSCA_VAZIA);
      const { cfg, cliente } = await exigirCliente();
      const projeto = exigirProjeto(cfg, contaId);
      const dados = await chamarOperacao(cliente, cfg.mapa, 'buscarLead', {
        projeto,
        texto: termo,
        limite: LIMITE_BUSCA_TELA,
      });
      const leads = normalizarLeads(dados, origemDoNexus(cfg));
      if (leads === null) {
        throw new ErroApp(MENSAGEM_RESPOSTA_INVALIDA, 'RESPOSTA_INVALIDA');
      }
      return leads;
    },

    async quadroKanban(contaId, opcoes) {
      const { cfg, cliente } = await exigirCliente();
      const projeto = exigirProjeto(cfg, contaId);
      if (opcoes?.atualizar === true) {
        cache.invalidarLista(contaId, 'colunas');
        cache.invalidarLista(contaId, 'kanbanLeads');
      }
      const colunas = await lerColunas(contaId, cliente, cfg, projeto);
      let leads = cache.obterLista<LeadCrm[]>(contaId, 'kanbanLeads');
      let completo = cache.obterLista<boolean>(contaId, 'kanbanCompleto') === true;
      let total = cache.obterLista<number>(contaId, 'kanbanTotal') ?? null;
      if (leads === undefined) {
        const bruto = await chamarOperacao(cliente, cfg.mapa, 'buscarLead', {
          projeto,
          limite: LIMITE_LEADS_DO_QUADRO,
        });
        const normalizados = normalizarLeads(bruto, origemDoNexus(cfg));
        if (normalizados === null) {
          throw new ErroApp(MENSAGEM_RESPOSTA_INVALIDA, 'RESPOSTA_INVALIDA');
        }
        leads = normalizados;
        // Completo só quando o Nexus informa o total e a lista bate com ele: sem o total, não dá para saber.
        total =
          typeof bruto === 'object' && bruto !== null && typeof (bruto as { total?: unknown }).total === 'number'
            ? (bruto as { total: number }).total
            : null;
        completo = total !== null && normalizados.length >= total;
        cache.guardarLista(contaId, 'kanbanLeads', leads, 60_000);
        cache.guardarLista(contaId, 'kanbanCompleto', completo, 60_000);
        if (total !== null) cache.guardarLista(contaId, 'kanbanTotal', total, 60_000);
      }
      // A ordem escolhida na tela vale por cima da que o Nexus trouxe (o Nexus não tem posição de card).
      const ordem = lerOrdemKanban(await lerJson<unknown>(arquivoOrdem, {}));
      return {
        colunas,
        leads: ordenarLeadsDoKanban(leads, colunas.map((coluna) => coluna.id), ordem[projeto] ?? {}),
        completo,
        ...(total !== null ? { total } : {}),
      };
    },

    async ficha(contaId, leadId) {
      const lead = exigirTexto(leadId, MENSAGEM_ID_VAZIO);
      const { cfg, cliente } = await exigirCliente();
      return lerFicha(cliente, cfg, exigirProjeto(cfg, contaId), lead);
    },

    async salvarContato(contaId, leadId, dados) {
      const lead = exigirTexto(leadId, MENSAGEM_ID_VAZIO);
      const limpos = validarContato(dados);
      const { cfg, cliente } = await exigirCliente();
      const projeto = exigirProjeto(cfg, contaId);
      const atual = (await lerFicha(cliente, cfg, projeto, lead, { atualizar: true })).contato;
      const mudancas: Record<string, string> = {};
      for (const [campo, chaveNoNexus] of CAMPOS_DO_CONTATO_NO_NEXUS) {
        if (limpos[campo] !== atual[campo]) {
          mudancas[chaveNoNexus] = limpos[campo];
        }
      }
      if (Object.keys(mudancas).length > 0) {
        await chamarNexus(cliente, 'update_lead', { lead_id: lead, ...mudancas });
      }
      invalidarLead(contaId, lead);
      return lerFicha(cliente, cfg, projeto, lead);
    },

    async salvarCampos(contaId, leadId, valores) {
      const lead = exigirTexto(leadId, MENSAGEM_ID_VAZIO);
      const { cfg, cliente } = await exigirCliente();
      const projeto = exigirProjeto(cfg, contaId);
      await lerFicha(cliente, cfg, projeto, lead);
      const definicoes = await lerDefinicoesCampos(cliente, projeto);
      const gravar: Record<string, unknown> = {};
      for (const [nome, texto] of Object.entries(valores)) {
        const definicao = definicoes.find((item) => item.nome === nome);
        if (definicao === undefined) {
          throw new ErroApp(`O campo "${nome}" não existe mais no Nexus. Atualize a tela.`, 'CAMPO_INEXISTENTE');
        }
        const convertido = valorParaNexus(definicao, texto);
        if (!convertido.ok) {
          throw new ErroApp(convertido.erro, 'VALOR_INVALIDO');
        }
        gravar[nome] = convertido.valor;
      }
      if (Object.keys(gravar).length > 0) {
        await chamarNexus(cliente, 'set_custom_field_values', { record_id: lead, object_type: 'lead', values: gravar });
      }
      invalidarLead(contaId, lead);
      return lerFicha(cliente, cfg, projeto, lead);
    },

    async tarefas(contaId, leadId) {
      const lead = exigirTexto(leadId, MENSAGEM_ID_VAZIO);
      const { cfg, cliente } = await exigirCliente();
      return listarTarefas(cliente, cfg, exigirProjeto(cfg, contaId), lead);
    },

    async criarTarefa(contaId, leadId, dados) {
      const lead = exigirTexto(leadId, MENSAGEM_ID_VAZIO);
      const titulo = dados.titulo.trim();
      if (titulo === '') {
        throw new ErroApp('Escreva o título da tarefa.', 'DADOS_INVALIDOS');
      }
      const { cfg, cliente } = await exigirCliente();
      const projeto = exigirProjeto(cfg, contaId);
      await listarTarefas(cliente, cfg, projeto, lead);
      await chamarNexus(cliente, 'create_crm_task', {
        project_id: projeto,
        title: titulo,
        lead_id: lead,
        priority: dados.prioridade,
        // Meio-dia no horário de Brasília: a data não escorrega de dia ao mudar de fuso.
        ...(dados.prazo !== null ? { due_date: `${dados.prazo}T12:00:00-03:00` } : {}),
      });
      return listarTarefas(cliente, cfg, projeto, lead);
    },

    async negocio(contaId, leadId) {
      const lead = exigirTexto(leadId, MENSAGEM_ID_VAZIO);
      const { cfg, cliente } = await exigirCliente();
      return lerNegocio(cliente, cfg, exigirProjeto(cfg, contaId), lead);
    },

    async salvarNegocio(contaId, leadId, dados) {
      const lead = exigirTexto(leadId, MENSAGEM_ID_VAZIO);
      const titulo = dados.titulo.trim();
      if (titulo === '') {
        throw new ErroApp('Escreva um título para o negócio.', 'DADOS_INVALIDOS');
      }
      const { cfg, cliente } = await exigirCliente();
      const projeto = exigirProjeto(cfg, contaId);
      const atual = await lerNegocio(cliente, cfg, projeto, lead, { atualizar: true });
      if (dados.negocioId === null) {
        if (atual.negocio !== null) {
          throw new ErroApp('Este contato já tem um negócio. Atualize a tela.', 'NEGOCIO_EXISTENTE');
        }
        await chamarNexus(cliente, 'create_crm_deal', {
          project_id: projeto,
          title: titulo,
          lead_id: lead,
          ...(dados.valor !== null ? { deal_value: dados.valor } : {}),
          ...(dados.quadroId !== null ? { board_id: dados.quadroId } : {}),
          ...(dados.colunaId !== null ? { column_id: dados.colunaId } : {}),
        });
      } else {
        if (atual.negocio === null || atual.negocio.id !== dados.negocioId) {
          throw new ErroApp('Esse negócio não é deste contato.', 'NEGOCIO_OUTRO_LEAD');
        }
        await chamarNexus(cliente, 'update_crm_deal', {
          deal_id: dados.negocioId,
          title: titulo,
          ...(dados.valor !== null ? { deal_value: dados.valor } : {}),
          ...(dados.colunaId !== null && dados.colunaId !== atual.negocio.colunaId ? { column_id: dados.colunaId } : {}),
          ...(dados.motivoPerda !== null ? { lost_reason: dados.motivoPerda } : {}),
        });
      }
      invalidarLead(contaId, lead);
      return lerNegocio(cliente, cfg, projeto, lead);
    },

    async criarLead(contaId, dados, opcoes) {
      const nome = dados.nome.trim();
      if (nome === '') {
        throw new ErroApp(MENSAGEM_NOME_LEAD_VAZIO, 'DADOS_INVALIDOS');
      }
      const telefone = digitosDoTelefone(dados.telefone);
      if (telefone.length < 8) {
        throw new ErroApp(MENSAGEM_TELEFONE_LEAD_INVALIDO, 'DADOS_INVALIDOS');
      }
      const email = typeof dados.email === 'string' && dados.email.trim() !== '' ? dados.email.trim() : undefined;
      if (email !== undefined && !EXPRESSAO_EMAIL.test(email)) {
        throw new ErroApp('Informe um e-mail válido.', 'DADOS_INVALIDOS');
      }
      // Criação que pode ter ficado sem confirmação: não cria de novo para este contato até o bloqueio passar.
      const chaveBloqueio = `${contaId}|${dados.chave.trim() || telefone}`;
      const bloqueadoAte = criacoesEmConfirmacao.get(chaveBloqueio);
      if (bloqueadoAte !== undefined && bloqueadoAte > agora()) {
        throw new ErroApp(MENSAGEM_LEAD_PODE_TER_SIDO_CRIADO, 'CRIACAO_EM_CONFIRMACAO');
      }
      const { cfg, cliente } = await exigirCliente();
      const projeto = exigirProjeto(cfg, contaId);
      const chaveInformada = dados.chave.trim();
      const chaveFinal = chaveInformada !== '' ? chaveInformada : `tel:${telefone}`;
      const chavesBase = dados.chaves.map((chave) => chave.trim()).filter((chave) => chave !== '');
      const chaves = chavesBase.length > 0 ? chavesBase : [chaveFinal];
      // Antes de criar, confere se o contato já tem lead. A busca é a de agora, sem cache: não cria lead repetido.
      const contato: ContatoDaConversa = { telefone, nome, chaves };
      const existente =
        opcoes?.jaConferido === true ? null : await acharLeadDoContato(cliente, cfg, projeto, contaId, contato, false);
      if (existente !== null) {
        cache.invalidarLista(contaId, 'kanbanLeads');
        return ligarLeadAoContato(cliente, cfg, contaId, chaveFinal, chaves, existente.lead.id, existente.lead);
      }
      const etapas = await lerColunas(contaId, cliente, cfg, projeto);
      if (etapas.length === 0) {
        throw new ErroApp(MENSAGEM_SEM_ETAPAS, 'SEM_ETAPAS');
      }
      const colunaPedida = typeof dados.colunaId === 'string' && dados.colunaId.trim() !== '' ? dados.colunaId.trim() : null;
      const etapaEscolhida = colunaPedida !== null ? etapas.find((etapa) => etapa.id === colunaPedida) : etapas[0];
      if (etapaEscolhida === undefined) {
        throw new ErroApp(MENSAGEM_ETAPA_INEXISTENTE, 'ETAPA_INEXISTENTE');
      }
      const resposta = await chamarOperacao(cliente, cfg.mapa, 'criarLead', {
        projeto,
        nome,
        telefone,
        colunaId: etapaEscolhida.id,
        ...(email !== undefined ? { email } : {}),
      });
      cache.invalidarLista(contaId, 'kanbanLeads');
      // O id do lead criado pode vir em lead.id, id ou data.id. Se não vier em nenhum, procura pelo telefone.
      let leadId = idDoLeadCriado(resposta);
      // Resposta com o lead inteiro (com nome) dispensa a releitura da ficha: uma chamada a menos ao Nexus.
      const daResposta = normalizarLead(leadDaResposta(resposta), origemDoNexus(cfg));
      let criado: LeadCrm | null =
        daResposta !== null && daResposta.nome !== '' && daResposta.id === leadId
          ? { ...daResposta, colunaId: daResposta.colunaId ?? etapaEscolhida.id, colunaNome: daResposta.colunaNome ?? etapaEscolhida.nome }
          : null;
      if (leadId === null) {
        const achado = await buscarLeadPorTelefone(cliente, cfg, projeto, telefone);
        if (achado === null) {
          // Não dá para saber se o lead foi criado: bloqueia novo Criar para este contato por 5 minutos.
          criacoesEmConfirmacao.set(chaveBloqueio, agora() + VALIDADE_BLOQUEIO_CRIACAO_MS);
          throw new ErroApp(MENSAGEM_LEAD_PODE_TER_SIDO_CRIADO, 'LEAD_PODE_TER_SIDO_CRIADO');
        }
        leadId = achado.id;
        criado = achado;
      }
      return ligarLeadAoContato(cliente, cfg, contaId, chaveFinal, chaves, leadId, criado);
    },

    async vincularLead(contaId, contato, leadId) {
      const lead = exigirTexto(leadId, MENSAGEM_ID_VAZIO);
      const chavePrincipal = exigirTexto(contato.chave, MENSAGEM_ID_VAZIO);
      const { cfg, cliente } = await exigirCliente();
      const projeto = exigirProjeto(cfg, contaId);
      await conferirLeadDoProjeto(cliente, cfg, projeto, lead);
      return ligarLeadAoContato(cliente, cfg, contaId, chavePrincipal, contato.chaves, lead, null);
    },

    async desvincularContato(contaId) {
      // Lê a conversa aberta agora: as chaves que valem são as dela, não as de uma leitura antiga do cache.
      const pedido = await ponte.pedirTelefone(contaId);
      const telefone = digitosDoTelefone(pedido.telefone);
      const nome = await ponte.pedirContato(contaId);
      const chaves = chavesDoContato({ telefone: telefone === '' ? null : telefone, lid: pedido.lid ?? null, nome });
      for (const chave of chaves) {
        await vinculos.remover(contaId, chave);
        cache.invalidarLead(contaId, chave);
      }
    },

    async verificarConexao() {
      try {
        const salva = await lerConfiguracaoParaTeste();
        if (salva === null) {
          return { ok: false, mensagem: MENSAGEM_SEM_CONFIGURACAO };
        }
        // Teste de início: uma chamada só ao Nexus depois de abrir a sessão (list_projects).
        const cliente = criarClienteNexus(salva.cfg.urlMcp, salva.bearer, false);
        const projetos = lerListaDeProjetos(await chamarNexus(cliente, 'list_projects', {}));
        cache.guardarLista(CHAVE_LISTAS_NEXUS, 'projetos', projetos);
        return { ok: true, mensagem: `Conexão com o Nexus: ${projetos.length} projetos.` };
      } catch (erro) {
        return { ok: false, mensagem: mensagemSegura(erro) };
      }
    },

    async criarEtiqueta(contaId, nome) {
      const limpo = nome.trim().replace(/\s+/g, ' ');
      if (limpo === '') {
        throw new ErroApp(MENSAGEM_ETIQUETA_VAZIA, 'DADOS_INVALIDOS');
      }
      if (Array.from(limpo).length > LIMITE_CATEGORIA) {
        throw new ErroApp(MENSAGEM_CATEGORIA_LONGA, 'DADOS_INVALIDOS');
      }
      const { cfg, cliente } = await exigirCliente();
      const projeto = exigirProjeto(cfg, contaId);
      await chamarOperacao(cliente, cfg.mapa, 'criarEtiqueta', { projeto, etiqueta: limpo });
      cache.invalidarLista(contaId, 'etiquetas');
    },

    async projetos(opcoes) {
      // Lista guardada volta na hora. Com atualizar (ou sem lista guardada), vai ao Nexus; busca em andamento é aproveitada.
      if (opcoes?.atualizar !== true) {
        const guardada = cache.obterLista<ProjetoCrm[]>(CHAVE_LISTAS_NEXUS, 'projetos');
        if (guardada !== undefined) {
          return guardada;
        }
      }
      if (buscaProjetosEmAndamento !== null) {
        return buscaProjetosEmAndamento;
      }
      const { cliente } = await exigirCliente();
      const busca = (async () => {
        const projetos = lerListaDeProjetos(await chamarNexus(cliente, 'list_projects', {}));
        cache.guardarLista(CHAVE_LISTAS_NEXUS, 'projetos', projetos);
        return projetos;
      })();
      buscaProjetosEmAndamento = busca;
      try {
        return await busca;
      } finally {
        if (buscaProjetosEmAndamento === busca) {
          buscaProjetosEmAndamento = null;
        }
      }
    },

    async colunas(contaId) {
      const { cfg, cliente } = await exigirCliente();
      return lerColunas(contaId, cliente, cfg, exigirProjeto(cfg, contaId));
    },

    async etiquetas(contaId) {
      const { cfg, cliente } = await exigirCliente();
      const projeto = exigirProjeto(cfg, contaId);
      const guardadas = cache.obterLista<string[]>(contaId, 'etiquetas');
      if (guardadas !== undefined) {
        return guardadas;
      }
      const etiquetas = normalizarEtiquetas(await chamarOperacao(cliente, cfg.mapa, 'listarEtiquetas', { projeto }));
      if (etiquetas === null) {
        throw new ErroApp(MENSAGEM_RESPOSTA_INVALIDA, 'RESPOSTA_INVALIDA');
      }
      cache.guardarLista(contaId, 'etiquetas', etiquetas);
      return etiquetas;
    },

    async notas(contaId, leadId) {
      const lead = exigirTexto(leadId, MENSAGEM_ID_VAZIO);
      const { cfg, cliente } = await exigirCliente();
      await conferirLeadDoProjeto(cliente, cfg, exigirProjeto(cfg, contaId), lead);
      const notas = normalizarNotas(await chamarOperacao(cliente, cfg.mapa, 'listarNotas', { leadId: lead }));
      if (notas === null) {
        throw new ErroApp(MENSAGEM_RESPOSTA_INVALIDA, 'RESPOSTA_INVALIDA');
      }
      return notas;
    },

    async mover(contaId, leadId, colunaId) {
      const lead = exigirTexto(leadId, MENSAGEM_ID_VAZIO);
      const coluna = exigirTexto(colunaId, MENSAGEM_ID_VAZIO);
      const { cfg, cliente } = await exigirCliente();
      const projeto = exigirProjeto(cfg, contaId);
      // Lead do Kanban carregado já veio da busca filtrada pelo projeto da conta: não precisa ler a ficha para conferir.
      // Cada consulta a menos conta: o app faz no máximo 15 chamadas por minuto ao Nexus.
      const doQuadro = cache.obterLista<LeadCrm[]>(contaId, 'kanbanLeads')?.some((item) => item.id === lead) === true;
      if (!doQuadro) {
        await conferirLeadDoProjeto(cliente, cfg, projeto, lead);
      }
      await conferirEtapa(contaId, cliente, cfg, projeto, coluna);
      const escrita = await chamarOperacao(cliente, cfg.mapa, 'moverLead', { leadId: lead, colunaId: coluna });
      invalidarLead(contaId, lead);
      cache.invalidarLista(contaId, 'kanbanLeads');
      // Resposta da escrita com o lead inteiro (nome e etapa nova) dispensa a releitura da ficha.
      const daEscrita = normalizarLead(leadDaResposta(escrita), origemDoNexus(cfg));
      if (daEscrita !== null && daEscrita.nome !== '' && daEscrita.colunaId === coluna) {
        const nomeDaEtapa = cache.obterLista<ColunaCrm[]>(contaId, 'colunas')?.find((item) => item.id === coluna)?.nome ?? null;
        return { ...daEscrita, colunaNome: daEscrita.colunaNome ?? nomeDaEtapa };
      }
      return (await lerLeadAtual(cliente, cfg, lead)) ?? leadDaEscrita(escrita, cfg, lead);
    },

    async etiquetar(contaId, leadId, etiqueta, remover) {
      const lead = exigirTexto(leadId, MENSAGEM_ID_VAZIO);
      const nome = exigirTexto(etiqueta, MENSAGEM_ETIQUETA_VAZIA);
      const { cfg, cliente } = await exigirCliente();
      await conferirLeadDoProjeto(cliente, cfg, exigirProjeto(cfg, contaId), lead);
      const escrita = await chamarOperacao(cliente, cfg.mapa, remover ? 'removerEtiqueta' : 'etiquetarLead', {
        leadId: lead,
        etiqueta: nome,
      });
      invalidarLead(contaId, lead);
      return (await lerLeadAtual(cliente, cfg, lead)) ?? leadDaEscrita(escrita, cfg, lead);
    },

    async adicionarNota(contaId, leadId, texto, titulo) {
      const lead = exigirTexto(leadId, MENSAGEM_ID_VAZIO);
      const conteudo = exigirTexto(texto, MENSAGEM_NOTA_VAZIA);
      const tituloLimpo = titulo?.trim() ?? '';
      const { cfg, cliente } = await exigirCliente();
      await conferirLeadDoProjeto(cliente, cfg, exigirProjeto(cfg, contaId), lead);
      const nota = notaDaResposta(
        await chamarOperacao(cliente, cfg.mapa, 'adicionarNota', {
          leadId: lead,
          texto: conteudo,
          titulo: tituloLimpo === '' ? null : tituloLimpo,
        })
      );
      invalidarLead(contaId, lead);
      if (nota === null) {
        throw new ErroApp(MENSAGEM_RESPOSTA_INVALIDA, 'RESPOSTA_INVALIDA');
      }
      return nota;
    },

    async apagarNota(contaId, leadId, notaId) {
      const lead = exigirTexto(leadId, MENSAGEM_ID_VAZIO);
      const nota = exigirTexto(notaId, 'Escolha a nota antes de apagar.');
      const { cfg, cliente } = await exigirCliente();
      await conferirLeadDoProjeto(cliente, cfg, exigirProjeto(cfg, contaId), lead);
      // O Nexus apaga pelo id da nota e não olha de qual lead ela é: confere antes que a nota é deste lead.
      const notas = normalizarNotas(await chamarOperacao(cliente, cfg.mapa, 'listarNotas', { leadId: lead }));
      if (notas === null) {
        throw new ErroApp(MENSAGEM_RESPOSTA_INVALIDA, 'RESPOSTA_INVALIDA');
      }
      if (!notas.some((item) => item.id === nota)) {
        throw new ErroApp(MENSAGEM_NOTA_OUTRO_LEAD, 'NOTA_OUTRO_LEAD');
      }
      await chamarOperacao(cliente, cfg.mapa, 'apagarNota', { notaId: nota, confirmar: true });
      invalidarLead(contaId, lead);
    },

    async ordenarColuna(contaId, colunaId, leadIds) {
      const coluna = exigirTexto(colunaId, MENSAGEM_ID_VAZIO);
      const ids = limparIdsDaEtapa(leadIds);
      const { cfg, cliente } = await exigirCliente();
      const projeto = exigirProjeto(cfg, contaId);
      await conferirEtapa(contaId, cliente, cfg, projeto, coluna);
      await alterarJson<unknown>(arquivoOrdem, {}, (atual) => {
        const ordem = lerOrdemKanban(atual);
        return { ...ordem, [projeto]: { ...(ordem[projeto] ?? {}), [coluna]: ids } };
      });
    },
  };
}
