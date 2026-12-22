/**
 * Contrato compartilhado entre o núcleo (src/core), o processo principal (src/desktop),
 * a ponte das páginas do WhatsApp (src/whatsapp) e o painel (src/painel).
 * Este arquivo não pode importar nada do Electron nem do Node.
 */

/** Identificador estável de um número conectado. Gerado pelo app (ver gerarIdConta em contas.ts). */
export type ContaId = string;

/** Cor escolhida para identificar a conta nas abas. */
export type CorConta =
  | 'verde-azulado'
  | 'indigo'
  | 'ambar'
  | 'rosa'
  | 'verde'
  | 'azul'
  | 'violeta'
  | 'cinza';

export type PlataformaConta = 'whatsapp' | 'instagram' | 'telegram';

export interface Conta {
  id: ContaId;
  nome: string;
  cor: CorConta;
  plataforma?: PlataformaConta;
  usuario?: string | null;
  logada?: boolean;
  /** ISO 8601. */
  criadaEm: string;
  /** Foto de perfil do número no WhatsApp, em data URL pequena (JPEG ou PNG). Nulo enquanto a página não a enviou. */
  fotoPerfil?: string | null;
  /** Foto que o próprio usuário escolheu para o número (JPEG 96x96, em data URL). Tem prioridade sobre fotoPerfil. */
  fotoPersonalizada?: string;
}

/** O que o usuário escolhe ao conectar outro número. Tudo opcional: sem nada, o app dá o nome e a cor; a foto vem do perfil. */
export interface DadosNovaConta {
  nome?: string;
  plataforma?: PlataformaConta;
  usuario?: string;
}

/** Retorno padrão de todo canal de pedido. Erros viram ok false, nunca exceção na tela. */
export type Resultado<T = void> =
  | { ok: true; dados: T }
  | { ok: false; erro: string; codigo?: string; contaId?: string; segundos?: number };

export interface Nota {
  contaId: ContaId;
  contato: string;
  texto: string;
  /** ISO 8601: quando a nota foi salva pela última vez. */
  atualizadaEm: string;
  /**
   * Telefone do contato, só dígitos e sem o DDI 55. É a chave preferida: duas pessoas com o mesmo nome
   * não dividem a nota. Notas antigas não têm telefone e continuam achadas pelo nome.
   */
  telefone?: string;
}

/** Aviso do processo principal ao painel: a nota deste contato mudou (pelo painel ou botão direito). */
export interface AvisoNotaMudou {
  contaId: ContaId;
  contato: string;
  telefone: string | null;
}

/** Contato aberto agora numa conta, com o telefone quando a página consegue ler. */
export interface ContatoDaNota {
  contato: string | null;
  telefone: string | null;
}

export interface RespostaPronta {
  id: string;
  /** Nome no menu e na lista. Vazio: o menu mostra o atalho. */
  titulo: string;
  atalho: string;
  texto: string;
  /** Quantas vezes a resposta foi inserida na caixa. Define a ordem do menu. */
  usos: number;
  criadaEm: string;
  atualizadaEm: string;
}

export interface CapturaAudio {
  id: string;
  contaId: ContaId;
  contato: string;
  mime: string;
  tamanhoBytes: number;
  /** Impressão digital do conteúdo. Evita guardar duas vezes o mesmo áudio. */
  sha256: string;
  /** ISO 8601: quando o áudio foi capturado da página. */
  capturadaEm: string;
  /** Preenchidos quando o áudio é salvo na pasta de Documentos. */
  salvaEm: string | null;
  caminhoSalvo: string | null;
}

export interface MensagemConversa {
  autor: string;
  /** true quando a mensagem foi enviada pelo próprio usuário. */
  daMinha: boolean;
  texto: string;
  /** HH:mm, ou vazio se não for possível ler. */
  hora: string;
  /** DD/MM/AAAA, ou vazio se não for possível ler. */
  data: string;
}

export interface Configuracoes {
  /** Pasta onde os áudios salvos são gravados (somente leitura na tela). */
  pastaAudios: string;
}

export interface EstadoPainel {
  contas: Conta[];
  contaAtivaId: ContaId | null;
  recolhido: boolean;
  /** Contato com a conversa aberta em cada conta, ou null quando nenhuma está aberta. */
  contatoPorConta: Record<ContaId, string | null>;
  /** Contas dormindo: a página foi fechada para liberar memória e volta ao clicar na conta. */
  contasDormindo: ContaId[];
}

/** Modo do layout da janela principal: largo (lado a lado), vertical ou celular (painel em gaveta sobre a conta). */
export type ModoLayout = 'largo' | 'vertical' | 'celular';

/** Layout da janela principal, como o painel, a faixa de contas e a barra de abas o veem. */
export interface EstadoLayoutPainel {
  modo: ModoLayout;
  /** Só vale nos modos vertical e celular: true quando a gaveta do painel está aberta sobre a conta. */
  gavetaAberta: boolean;
  /** true: o painel fica no lado direito (preferência). A gaveta abre do mesmo lado. */
  painelADireita: boolean;
}

export interface InfoApp {
  nome: string;
  versao: string;
  autor: string;
  instagram: string;
  plataforma: string;
}

/** Ponte exposta ao painel pelo preload do painel (window.arthenaZap). */
export interface ApiArthenaZap {
  app: {
    info(): Promise<Resultado<InfoApp>>;
    abrirSobre(): Promise<Resultado<void>>;
    abrirInstagram(): Promise<Resultado<void>>;
  };
  painel: {
    estado(): Promise<Resultado<EstadoPainel>>;
    recolher(recolhido: boolean): Promise<Resultado<EstadoPainel>>;
    /** Modo do layout e estado da gaveta, na hora. */
    layout(): Promise<Resultado<EstadoLayoutPainel>>;
    /** Abre (true) ou fecha (false) a gaveta do painel. Só tem efeito nos modos vertical e celular. */
    gaveta(aberta: boolean): Promise<Resultado<EstadoLayoutPainel>>;
    /** Engrenagem da faixa de contas: abre a tela de configurações no painel (expande se estiver recolhido). */
    abrirConfiguracoes(): Promise<Resultado<void>>;
    /** "+" da faixa e botão Conectar número: o painel abre o diálogo de número novo (expande se estiver recolhido). */
    abrirNovaConta(): Promise<Resultado<void>>;
  };
  contas: {
    /** Cria um número novo e o torna ativo. Sem dados, o app dá o nome "WhatsApp N" e uma cor livre. */
    criar(dados?: DadosNovaConta): Promise<Resultado<EstadoPainel>>;
    ativar(id: ContaId): Promise<Resultado<EstadoPainel>>;
    renomear(id: ContaId, nome: string): Promise<Resultado<EstadoPainel>>;
    mudarCor(id: ContaId, cor: CorConta): Promise<Resultado<EstadoPainel>>;
    /** Abre o seletor de imagem e devolve a foto reduzida (JPEG 96x96, em data URL). null se o usuário cancelar. */
    escolherArquivoFoto(): Promise<Resultado<string | null>>;
    /** Guarda a foto escolhida pelo usuário. null volta à foto do WhatsApp. */
    definirFotoPersonalizada(id: ContaId, dataUrl: string | null): Promise<Resultado<EstadoPainel>>;
    /** Limpa só o cache HTTP da conta. Nunca desconecta a conta. */
    limparCache(id: ContaId): Promise<Resultado<void>>;
    /** Recarrega a página do WhatsApp da conta. A sessão continua; serve para quando a conta cai ou trava. */
    reconectar(id: ContaId): Promise<Resultado<void>>;
    /** Remove o número e apaga os dados dessa conta (login, notas e capturas). */
    remover(id: ContaId): Promise<Resultado<EstadoPainel>>;
  };
  conversas: {
    /** Abre a conversa de um número na conta do WhatsApp, com o texto já na caixa. Nunca envia: quem aperta Enter é o usuário. */
    abrirPorNumero(dados: { contaId: ContaId; numero: string; texto?: string }): Promise<Resultado<void>>;
  };
  notas: {
    listar(contaId: ContaId): Promise<Resultado<Nota[]>>;
    /** Com telefone, procura primeiro pelo telefone; sem nota pelo telefone, usa a nota antiga pelo nome. */
    obter(contaId: ContaId, contato: string, telefone?: string | null): Promise<Resultado<Nota | null>>;
    /** Texto vazio remove a nota e retorna null. */
    salvar(contaId: ContaId, contato: string, texto: string, telefone?: string | null): Promise<Resultado<Nota | null>>;
    /** Nome e telefone do contato aberto agora na conta. Telefone null quando a página não mostra o número. */
    contatoAberto(contaId: ContaId): Promise<Resultado<ContatoDaNota>>;
  };
  respostas: {
    listar(): Promise<Resultado<RespostaPronta[]>>;
    salvar(dados: { id?: string; titulo?: string; atalho: string; texto: string }): Promise<Resultado<RespostaPronta>>;
    excluir(id: string): Promise<Resultado<void>>;
    /** Insere a resposta na caixa de digitação da conta ativa, com as variáveis trocadas, e conta o uso. Nunca envia. Devolve se o nome do contato foi lido. */
    inserir(id: string): Promise<Resultado<{ nomeLido: boolean }>>;
    /** Insere o texto livre na caixa de digitação da conta ativa, como ele é. Não conta uso. Nunca envia. */
    inserirTexto(texto: string): Promise<Resultado<void>>;
  };
  audios: {
    /** contato null lista todos os áudios da conta. */
    listar(contaId: ContaId, contato: string | null): Promise<Resultado<CapturaAudio[]>>;
    salvar(contaId: ContaId, id: string): Promise<Resultado<CapturaAudio>>;
    /** Abre a pasta da conta (ou do contato) no gerenciador de arquivos e devolve o caminho. */
    abrirPasta(contaId: ContaId, contato: string | null): Promise<Resultado<string>>;
  };
  configuracoes: {
    obter(): Promise<Resultado<Configuracoes>>;
    abrirPastaAudios(): Promise<Resultado<string>>;
  };
  modelosNota: {
    listar(): Promise<Resultado<ModeloNota[]>>;
    salvar(dados: { id?: string; titulo: string; texto: string }): Promise<Resultado<ModeloNota>>;
    excluir(id: string): Promise<Resultado<void>>;
  };
  modelosAudio: {
    listar(): Promise<Resultado<ModeloAudio[]>>;
    salvar(dados: {
      id?: string;
      titulo: string;
      mime?: string;
      base64?: string;
      duracaoSegundos?: number | null;
    }): Promise<Resultado<ModeloAudio>>;
    escolherArquivo(): Promise<Resultado<ArquivoAudioEscolhido | null>>;
    obterAudio(id: string): Promise<Resultado<{ mime: string; base64: string }>>;
    excluir(id: string): Promise<Resultado<void>>;
    enviarComoGravado(contaId: ContaId, id: string, enviarDireto?: boolean): Promise<Resultado<void>>;
  };
  integracoes: {
    listar(): Promise<Resultado<EstadoIntegracao[]>>;
    testar(id: IdIntegracao): Promise<Resultado<ResultadoTesteIntegracao>>;
    desconectar(id: IdIntegracao): Promise<Resultado<EstadoIntegracao[]>>;
    ativar(id: 'google-agenda', ativo: boolean): Promise<Resultado<EstadoIntegracao[]>>;
    detectar(id: 'crm'): Promise<Resultado<ResultadoDeteccaoIntegracao>>;
  };
  crm: {
    obterConfig(): Promise<Resultado<ConfigCrm>>;
    salvarConfig(dados: DadosSalvarCrm): Promise<Resultado<ConfigCrm>>;
    /** Projetos disponíveis no CRM conectado, para o usuário escolher pelo nome. */
    projetos(opcoes?: { atualizar?: boolean }): Promise<Resultado<ProjetoCrm[]>>;
    /** Repete uma ação da página (ver-lead, mover-lead...) depois de escolher o projeto. */
    repetirAcaoDaPagina(contaId: ContaId, pedido: PedidoAcaoRepetivel): Promise<Resultado<void>>;
    /** Escolhe o projeto do Nexus desta conta. "sem-crm" marca que o número não usa o CRM. */
    definirProjeto(contaId: ContaId, projeto: string): Promise<Resultado<ConfigCrm>>;
    /** Situação do CRM para o chip do topo do painel, na conta. */
    situacaoChip(contaId: ContaId): Promise<Resultado<SituacaoChipNexus>>;
    /** Colunas e leads ativos do projeto para visualização em Kanban. */
    quadroKanban(contaId: ContaId, opcoes?: { atualizar?: boolean }): Promise<Resultado<QuadroKanbanCrm>>;
    /** Cria o lead no Nexus (na etapa escolhida ou na primeira do funil) e grava o vínculo com a conversa quando houver. */
    criarLead(
      contaId: ContaId,
      dados: { chave: string; chaves: string[]; nome: string; telefone: string; email?: string; colunaId?: string },
    ): Promise<Resultado<LeadCrm>>;
    /** Liga o contato a um lead que já existe no Nexus do mesmo projeto. */
    vincularLead(contaId: ContaId, contato: { chave: string; chaves: string[] }, leadId: string): Promise<Resultado<LeadCrm>>;
    /** Desfaz os vínculos do contato da conversa aberta agora. */
    desvincularContato(contaId: ContaId): Promise<Resultado<void>>;
    /** Cria uma categoria (etiqueta) no projeto, se ela ainda não existir. */
    criarEtiqueta(contaId: ContaId, nome: string): Promise<Resultado<void>>;
    negocio(contaId: ContaId, leadId: string): Promise<Resultado<NegocioCrm>>;
    tarefas(contaId: ContaId, leadId: string): Promise<Resultado<TarefaCrm[]>>;
    criarTarefa(contaId: ContaId, leadId: string, dados: DadosNovaTarefa): Promise<Resultado<TarefaCrm[]>>;
    salvarNegocio(contaId: ContaId, leadId: string, dados: DadosSalvarNegocio): Promise<Resultado<NegocioCrm>>;
    /** Com deFundo, é busca de fundo: sem vaga na cota do Nexus, é descartada sem aviso. */
    leadDaConversa(contaId: ContaId, opcoes?: { deFundo?: boolean; atualizar?: boolean }): Promise<Resultado<LeadDaConversa>>;
    /** Ficha completa do lead: contato, etapa, etiquetas, dados do lead, compras e histórico. */
    ficha(contaId: ContaId, leadId: string): Promise<Resultado<FichaLead>>;
    /** Grava os dados de contato no Nexus e devolve a ficha atualizada. */
    salvarContato(contaId: ContaId, leadId: string, dados: DadosContatoLead): Promise<Resultado<FichaLead>>;
    /** Grava os dados do lead (campos personalizados), pela chave `CampoLead.nome`, e devolve a ficha atualizada. */
    salvarCampos(contaId: ContaId, leadId: string, valores: Record<string, string>): Promise<Resultado<FichaLead>>;
    buscar(contaId: ContaId, texto: string): Promise<Resultado<LeadCrm[]>>;
    colunas(contaId: ContaId): Promise<Resultado<ColunaCrm[]>>;
    etiquetas(contaId: ContaId): Promise<Resultado<string[]>>;
    notas(contaId: ContaId, leadId: string): Promise<Resultado<NotaCrm[]>>;
    mover(contaId: ContaId, leadId: string, colunaId: string): Promise<Resultado<LeadCrm>>;
    etiquetar(contaId: ContaId, leadId: string, etiqueta: string, remover: boolean): Promise<Resultado<LeadCrm>>;
    adicionarNota(contaId: ContaId, leadId: string, texto: string, titulo: string | null): Promise<Resultado<NotaCrm>>;
    /** Apaga a nota do lead no Nexus. Não tem volta: a tela pede confirmação antes de chamar. */
    apagarNota(contaId: ContaId, leadId: string, notaId: string): Promise<Resultado<void>>;
    /** Guarda a ordem dos cards de uma etapa (ids dos leads, de cima para baixo). Fica neste computador, não no Nexus. */
    ordenarColuna(contaId: ContaId, colunaId: string, leadIds: string[]): Promise<Resultado<void>>;
  };
  preferencias: {
    obter(): Promise<Resultado<Preferencias>>;
    salvar(dados: Partial<Preferencias>): Promise<Resultado<Preferencias>>;
  };
  naoLidas: {
    obter(): Promise<Resultado<EstadoNaoLidas>>;
  };
  semResposta: {
    /** Conversas individuais sem resposta de todas as contas, da mais antiga para a mais nova. */
    obter(): Promise<Resultado<EstadoSemResposta>>;
    /** Abre a conversa da lista na conta dela: a página clica na linha. Nunca envia mensagem. */
    abrir(contaId: ContaId, nome: string, telefone: string | null): Promise<Resultado<void>>;
  };
  lembretes: {
    /** Sem contaId, lista os lembretes de todas as contas. */
    listar(contaId?: ContaId): Promise<Resultado<Lembrete[]>>;
    criar(dados: DadosNovoLembrete): Promise<Resultado<Lembrete>>;
    /** Marca o lembrete como concluído e devolve o lembrete atualizado. */
    concluir(id: string): Promise<Resultado<Lembrete>>;
    excluir(id: string): Promise<Resultado<void>>;
  };
  eventos: {
    aoMudarEstado(cb: (estado: EstadoPainel) => void): () => void;
    /** Modo do layout ou gaveta mudaram (troca de tamanho da janela, abrir ou fechar a gaveta). */
    aoMudarLayout(cb: (estado: EstadoLayoutPainel) => void): () => void;
    aoCapturarAudio(cb: (captura: CapturaAudio) => void): () => void;
    /** A nota de um contato mudou fora da tela (botão direito) ou pela própria tela. */
    aoMudarNotas(cb: (aviso: AvisoNotaMudou) => void): () => void;
    aoPedirAcaoCrm(cb: (pedido: PedidoMenuCrm) => void): () => void;
    /** Uma ação do CRM foi pedida numa conta sem projeto: o painel abre a escolha do projeto. */
    aoPedirProjetoCrm(cb: (pedido: PedidoProjetoCrm) => void): () => void;
    /** Uma ação do CRM foi pedida para um contato sem lead: o painel abre criar ou vincular. */
    aoPedirContatoSemLead(cb: (pedido: PedidoContatoSemLead) => void): () => void;
    /** A situação do CRM mudou (chave recusada, teste de início, projeto salvo): o painel lê o chip de novo. */
    aoMudarSituacaoCrm(cb: () => void): () => void;
    /** Pedido da engrenagem da faixa de contas: o painel abre a tela de configurações. */
    aoPedirConfiguracoes(cb: () => void): () => void;
    /** Pedido do "+" da faixa de contas ou do botão Conectar número: o painel abre o diálogo de número novo. */
    aoPedirNovaConta(cb: () => void): () => void;
    /** "Gerenciar respostas…" no botão Az ou no botão direito: o painel abre a aba Respostas. */
    aoPedirRespostas(cb: () => void): () => void;
    aoMudarNaoLidas(cb: (estado: EstadoNaoLidas) => void): () => void;
    /** A lista de conversas sem resposta mudou (leitura nova de uma conta, conta removida ou o tempo passou de 2 horas). */
    aoMudarSemResposta(cb: (estado: EstadoSemResposta) => void): () => void;
    aoMudarPreferencias(cb: (preferencias: Preferencias) => void): () => void;
    /** Pedido vindo do menu de botão direito, com a conta e o contato. null quando o formulário abre sem contato. */
    aoPedirLembrete(cb: (pedido: PedidoLembrete | null) => void): () => void;
    /** Chip Nota do cabeçalho da conversa: o painel mostra a aba Notas. Nunca escreve a nota nem a caixa de mensagem. */
    aoAbrirNotas(cb: () => void): () => void;
  };
  /** Leads do grupo aberto: lê os participantes (só leitura), grava um CSV e, se pedido, leva ao Kanban do Nexus. */
  extrairGrupo: {
    /** Se a conversa aberta é de grupo. O motivo vem preenchido quando não dá para extrair agora. */
    situacao(contaId: ContaId): Promise<Resultado<SituacaoExtracaoGrupo>>;
    /** Lê os participantes, pergunta onde salvar (diálogo do sistema) e grava o CSV. Nada é enviado no WhatsApp. */
    extrair(contaId: ContaId): Promise<Resultado<ResultadoExtracaoGrupo>>;
    /** Leva os leads com telefone da extração ao Kanban, na coluna escolhida. Quem já tem lead com o telefone não é duplicado. */
    adicionarAoCrm(contaId: ContaId, extracaoId: string, colunaId: string): Promise<Resultado<ResultadoCrmExtracaoGrupo>>;
    /** Andamento da leitura, da escolha do arquivo e do Kanban. */
    aoProgresso(cb: (progresso: ProgressoExtracaoGrupo) => void): () => void;
  };
}

/** Situação da conversa aberta para extrair leads. */
export interface SituacaoExtracaoGrupo {
  aberta: boolean;
  grupo: boolean;
  /** Nome do grupo como aparece na conversa. */
  nomeDoGrupo: string | null;
  /** Texto para o usuário quando não dá para extrair agora. Nulo quando o grupo está aberto. */
  motivo: string | null;
}

/** Resultado da extração. Com `salvo` falso, o usuário cancelou o diálogo e nada foi gravado. */
export interface ResultadoExtracaoGrupo {
  salvo: boolean;
  /** Id da lista guardada para o passo do Kanban. Nulo quando nada foi salvo. */
  extracaoId: string | null;
  caminho: string | null;
  nomeDoGrupo: string;
  /** Participantes lidos, sem repetir. */
  total: number;
  comTelefone: number;
  semTelefone: number;
}

/** Resultado do passo do Kanban: quantos entraram, quantos já tinham lead pelo telefone e quantos deram erro. */
export interface ResultadoCrmExtracaoGrupo {
  adicionados: number;
  jaExistiam: number;
  erros: number;
  /** Mensagem do primeiro erro, para o usuário ver o motivo. Nulo quando não houve erro. */
  primeiroErro: string | null;
}

/** Andamento: 'lendo' (participantes encontrados), 'salvar' (escolha do arquivo), 'kanban' (leads processados de `total`). */
export interface ProgressoExtracaoGrupo {
  etapa: 'lendo' | 'salvar' | 'kanban';
  atual: number;
  total: number | null;
  /** No Kanban: segundos de pausa pedidos pelo limite de chamadas do Nexus antes de tentar o mesmo lead de novo. */
  esperaSegundos?: number;
}

/** Resposta de uma página do WhatsApp a um pedido do processo principal. */
export interface RespostaPonteWhatsApp {
  requisicaoId: string;
  ok: boolean;
  erro?: string;
  mensagens?: MensagemConversa[];
  contato?: string | null;
  telefone?: string | null;
  /** Id @lid da conversa, quando o contato não tem número visível. */
  lid?: string | null;
  /** true quando a conversa aberta é de grupo. */
  grupo?: boolean;
}

/** Áudio que a página do WhatsApp carregou. Os bytes vão em base64. */
export interface AudioDoWhatsApp {
  mime: string;
  base64: string;
  contato: string | null;
}

declare global {
  interface Window {
    arthenaZap: ApiArthenaZap;
    arthenaInsta: import('../insta/nucleo/tipos').ApiInsta;
  }
}

// ---------- Modelos de nota ----------

export interface ModeloNota {
  id: string;
  titulo: string;
  texto: string;
  criadoEm: string;
  atualizadoEm: string;
}

export interface ModeloAudio {
  id: string;
  titulo: string;
  mime: string;
  tamanhoBytes: number;
  duracaoSegundos: number | null;
  usos: number;
  criadoEm: string;
  atualizadoEm: string;
}

export interface ArquivoAudioEscolhido {
  nomeSugerido: string;
  mime: string;
  base64: string;
  tamanhoBytes: number;
}

export interface QuadroKanbanCrm {
  colunas: ColunaCrm[];
  leads: LeadCrm[];
  /** true quando a busca trouxe todos os leads do projeto (o Nexus informou o total e a lista bate com ele). */
  completo?: boolean;
  /** Total de leads do projeto, quando o Nexus informa. Maior que leads.length quando a lista foi cortada. */
  total?: number;
}

// ---------- Integrações ----------

export type IdIntegracao = 'crm' | 'google-agenda';
export type StatusIntegracao = 'conectado' | 'nao-configurado' | 'erro';

export interface EstadoIntegracao {
  id: IdIntegracao;
  nome: string;
  status: StatusIntegracao;
  detalhe: string;
  testadaEm: string | null;
}

export interface ResultadoTesteIntegracao {
  ok: boolean;
  mensagem: string;
  estado: EstadoIntegracao;
}

export interface ResultadoDeteccaoIntegracao {
  encontrado: boolean;
  mensagem: string;
  preenchidos: string[];
}

// ---------- CRM via MCP ----------

export type PresetCrm = 'nexus-metrics' | 'personalizado';

export type OperacaoCrm =
  | 'buscarLead'
  | 'obterLead'
  | 'listarColunas'
  | 'listarEtiquetas'
  | 'moverLead'
  | 'etiquetarLead'
  | 'removerEtiqueta'
  | 'adicionarNota'
  | 'listarNotas'
  | 'apagarNota'
  | 'criarLead'
  | 'criarEtiqueta';

export interface MapaFerramentaCrm {
  ferramenta: string;
  argumentos: Record<string, string>;
}

export type MapaCrm = Record<OperacaoCrm, MapaFerramentaCrm>;

export interface ConfigCrm {
  preset: PresetCrm;
  urlMcp: string;
  bearerSalvo: boolean;
  projetoPorConta: Record<ContaId, string | null>;
  mapa: MapaCrm;
}

export interface DadosSalvarCrm {
  preset: PresetCrm;
  urlMcp: string;
  bearer?: string;
  projetoPorConta: Record<ContaId, string | null>;
  mapa: MapaCrm;
}

/** Coluna de um quadro de negócios. O tipo diz se o negócio nela está aberto, ganho ou perdido. */
export interface ColunaNegocio {
  id: string;
  nome: string;
  tipo: 'aberta' | 'ganha' | 'perdida';
}

/** Quadro (Kanban) de negócios do projeto, com as colunas na ordem. */
export interface QuadroNegocio {
  id: string;
  nome: string;
  moeda: string;
  colunas: ColunaNegocio[];
}

export interface DadosNegocio {
  id: string;
  titulo: string;
  valor: number | null;
  moeda: string;
  quadroId: string | null;
  colunaId: string | null;
  ganhoEm: string | null;
  perdidoEm: string | null;
}

/** Tipo de campo personalizado do lead no Nexus. Decide o controle da tela e como o valor é gravado. */
export type TipoCampoLead =
  | 'texto'
  | 'longo'
  | 'numero'
  | 'moeda'
  | 'data'
  | 'datahora'
  | 'selecao'
  | 'multipla'
  | 'marcado'
  | 'link'
  | 'telefone'
  | 'email';

/** Campo personalizado do lead (Dados do lead no Nexus), já com o valor atual. */
export interface CampoLead {
  /** Nome do campo no Nexus. É a chave usada para gravar. */
  nome: string;
  rotulo: string;
  tipo: TipoCampoLead;
  /** Opções para seleção única ou múltipla. Vazio nos outros tipos. */
  opcoes: string[];
  /** Valor atual como texto. Vazio quando não há valor. Campo marcado usa 'sim' ou 'nao'. Múltipla usa vírgula. */
  valor: string;
}

/** Dados de contato do lead que a tela edita. Texto vazio apaga o campo no Nexus. */
export interface DadosContatoLead {
  nome: string;
  email: string;
  telefone: string;
  empresa: string;
  cargo: string;
  site: string;
  instagram: string;
  origem: string;
}

export type TipoEventoLead = 'criacao' | 'nota' | 'negocio' | 'tarefa' | 'compra';

/** Linha do histórico do lead (criação, notas, negócios, tarefas e compras), da mais recente para a mais antiga. */
export interface EventoLead {
  tipo: TipoEventoLead;
  titulo: string;
  /** Detalhe curto: valor, situação ou trecho da nota. Nulo quando não há. */
  detalhe: string | null;
  /** ISO 8601. Nulo quando o Nexus não informa a data. */
  data: string | null;
}

/** Ficha completa do lead no CRM: a tela de editar lead e o bloco de dados do lead usam este formato. */
export interface FichaLead {
  id: string;
  nome: string;
  contato: DadosContatoLead;
  /** Etapa do funil do lead (coluna do Kanban de leads), ou nulo. */
  etapa: string | null;
  etiquetas: string[];
  campos: CampoLead[];
  compras: PagamentoCrm[];
  historico: EventoLead[];
  /** Link da ficha no Nexus. */
  url: string | null;
}

export interface PagamentoCrm {
  produto: string;
  valor: number;
  metodo: string | null;
  status: string;
  data: string | null;
}

/** Compras do lead registradas pelo Nexus (Hotmart, Cakto etc.). Não se edita aqui: vem da plataforma de venda. */
export interface ResumoPagamentos {
  aprovados: number;
  receitaBrl: number;
  itens: PagamentoCrm[];
}

/** Tudo que a aba Negócio mostra de um lead: quadros, o negócio atual (se houver) e os pagamentos. */
export interface NegocioCrm {
  quadros: QuadroNegocio[];
  negocio: DadosNegocio | null;
  pagamentos: ResumoPagamentos;
  /** Link da ficha do lead no Nexus. */
  url: string | null;
}

export interface DadosSalvarNegocio {
  /** Nulo: cria um negócio novo para o lead. */
  negocioId: string | null;
  titulo: string;
  valor: number | null;
  quadroId: string | null;
  colunaId: string | null;
  motivoPerda: string | null;
}

export type PrioridadeTarefa = 'baixa' | 'normal' | 'alta' | 'urgente';

/** Tarefa do quadro de tarefas do CRM, ligada ao lead. */
export interface TarefaCrm {
  id: string;
  titulo: string;
  /** Data limite no formato AAAA-MM-DD, ou null. */
  prazo: string | null;
  prioridade: PrioridadeTarefa;
  coluna: string | null;
  atrasada: boolean;
}

export interface DadosNovaTarefa {
  titulo: string;
  /** AAAA-MM-DD, ou null para tarefa sem prazo. */
  prazo: string | null;
  prioridade: PrioridadeTarefa;
}

/** Projeto do CRM (no Nexus, uma marca ou cliente). */
export interface ProjetoCrm {
  id: string;
  nome: string;
}

/** Situação do CRM para o chip do topo do painel, na conta ativa. */
export type SituacaoChipNexus =
  | { tipo: 'desligado' }
  | { tipo: 'chave-recusada' }
  | { tipo: 'escolher-projeto' }
  | { tipo: 'sem-crm' }
  | { tipo: 'projeto'; id: string; nome: string };

export interface ColunaCrm {
  id: string;
  nome: string;
}

export interface LeadCrm {
  id: string;
  nome: string;
  telefone: string | null;
  colunaId: string | null;
  colunaNome: string | null;
  etiquetas: string[];
  valor: number | null;
  atualizadoEm: string | null;
  url: string | null;
}

export interface NotaCrm {
  id: string;
  titulo: string | null;
  texto: string;
  criadaEm: string | null;
}

export type SituacaoLeadDaConversa =
  | 'encontrado'
  | 'nao-encontrado'
  | 'sem-conversa'
  | 'sem-projeto'
  | 'sem-configuracao'
  | 'grupo'
  | 'erro';

/** Contato da conversa que ainda não tem lead no Nexus: o que o diálogo de criar ou vincular precisa. */
export interface ContatoSemLead {
  nome: string | null;
  telefone: string | null;
  /** Chave principal do contato (chaveDoContato), usada para gravar o vínculo com o lead. */
  chave: string;
  /** Todas as chaves do contato (telefone, @lid e nome). O "não encontrado" de cada uma sai do cache ao criar ou vincular. */
  chaves: string[];
}

export interface LeadDaConversa {
  situacao: SituacaoLeadDaConversa;
  mensagem: string;
  telefone: string | null;
  lead: LeadCrm | null;
  /** Causa que a tela pode tratar: LEAD_NAO_ENCONTRADO, TOKEN_RECUSADO, LIMITE_NEXUS... Null quando não há. */
  codigo?: string | null;
  /** Dados do contato quando não há lead: nome, telefone e a chave do vínculo. */
  contato?: ContatoSemLead | null;
  /** Como o lead foi achado: pelo vínculo gravado ou pelo telefone no Nexus. */
  origem?: 'telefone' | 'vinculo' | null;
}

/** Ação do CRM pedida para um contato sem lead (main -> painel): o painel abre criar ou vincular. */
export interface PedidoContatoSemLead {
  contaId: ContaId;
  tipo: 'mover' | 'etiqueta' | 'nota' | null;
  contato: ContatoSemLead;
}

/** Ação do CRM pedida numa conta sem projeto (main -> painel). tipo diz o que repetir depois de escolher o projeto. */
/** Pedido de uma ação da página, já conferido, com a etapa e o resto do que foi escolhido. Volta ao processo principal para a repetição. */
export interface PedidoAcaoRepetivel {
  acao: AcaoDaPagina;
  contato: string | null;
  telefone: string | null;
  colunaNome: string | null;
}

export interface PedidoProjetoCrm {
  contaId: ContaId;
  tipo: 'mover' | 'etiqueta' | 'nota' | null;
  /** Ação da página que foi pedida, inteira. Quando há, o painel a repete pelo processo principal, com a mesma escolha. */
  pedido: PedidoAcaoRepetivel | null;
}

/** Pedido do menu de botão direito (main -> painel): abre o diálogo correspondente no CRM. */
export interface PedidoMenuCrm {
  /** 'editar' abre a tela de editar lead (ficha completa). 'desvincular' pede a confirmação e desfaz o vínculo do contato. */
  tipo: 'mover' | 'nota' | 'etiqueta' | 'editar' | 'desvincular';
  contaId: ContaId;
  leadId: string;
  leadNome: string;
  colunaId: string | null;
  colunaNome: string | null;
}

// ---------- v1.1b: preferências, não lidas e lembretes ----------

/** Preferências do app. Ficam em arquivo próprio: o painel lê e grava pelos canais. */
export interface Preferencias {
  /** true: trilho à esquerda, WhatsApp no meio e painel no extremo direito. */
  painelADireita: boolean;
  /** Contas com a notificação desligada. */
  notificacoesDesligadas: ContaId[];
  /** Seu nome, usado no lugar de {meu_nome} nas respostas prontas. Vazio quando não foi informado. */
  meuNome: string;
  /** true: a página do WhatsApp fica desfocada (conversas, mensagens e fotos) até o mouse passar por cima. */
  modoPrivacidade: boolean;
  /** Minutos sem uso até a conta fora da tela dormir (liberar memória). 0 é "Desligado". */
  minutosParaDormir: number;
  /** Contas marcadas com "Nunca dormir". */
  nuncaDormir: ContaId[];
}

/** Mensagens não lidas por conta e o total de todas as contas. */
export interface EstadoNaoLidas {
  porConta: Record<ContaId, number>;
  total: number;
}

/**
 * Conversa individual sem resposta: a última mensagem é do contato e já passou de 2 horas. Só nome, telefone e hora;
 * nunca texto de mensagem.
 */
export interface ItemSemResposta {
  /** Conta da conversa. A página não envia: o processo principal põe ao guardar a leitura. */
  contaId?: ContaId;
  nome: string;
  /** Só dígitos (8 a 15). Null quando a conversa não tem telefone visível. */
  telefone: string | null;
  /** Hora como aparece na lista do WhatsApp: "10:32", "Ontem", "Segunda" ou "11/11/2026". */
  rotuloHora: string;
  /** Momento, em milissegundos, a partir do qual a conversa conta como sem resposta (o mais conservador possível). */
  quandoMs: number;
}

/** Conversas sem resposta de todas as contas, da mais antiga para a mais nova. */
export interface EstadoSemResposta {
  itens: ItemSemResposta[];
}

/** Lembrete de retorno com um contato. As datas são ISO 8601. */
export interface Lembrete {
  id: string;
  contaId: ContaId;
  contato: string;
  /** Quando o lembrete vence. */
  quando: string;
  motivo: string;
  criadoEm: string;
  /** null enquanto o lembrete não foi concluído. */
  concluidoEm: string | null;
}

export interface DadosNovoLembrete {
  contaId: ContaId;
  contato: string;
  /** Quando o lembrete vence. */
  quando: string;
  motivo: string;
}

/** Pedido do menu de botão direito (processo principal -> painel): conta e contato já vêm preenchidos. */
export interface PedidoLembrete {
  contaId: ContaId;
  contato: string;
}

/** Ações que a página do WhatsApp pode pedir ao processo principal. */
export type AcaoDaPagina =
  | 'ver-lead'
  | 'mover-lead'
  | 'etiquetar-lead'
  | 'nota-lead'
  | 'lembrete-retorno'
  | 'salvar-resposta'
  | 'nota-trecho'
  | 'tarefa-crm'
  | 'lembrar-1h'
  | 'lembrar-amanha-9h'
  | 'lembrar-3-dias'
  | 'abrir-nota';

/** Linha da lista de conversas sob o cursor (página -> processo principal). Posição em pixels. */
export interface LinhaSobCursor {
  nome: string;
  /** Dígitos do telefone, quando a página consegue encontrá-los. */
  telefone: string | null;
  x: number;
  y: number;
}

/** Mensagem sob o cursor dentro da conversa (página -> processo principal). Posição em pixels. */
export interface MensagemSobCursor {
  /** Texto usado pelas ações (a seleção, quando há uma dentro da mensagem; senão o texto da bolha). */
  texto: string;
  /** Texto inteiro da bolha, sem seleção, hora nem status. Usado por "Copiar mensagem". Null sem texto. */
  textoDaBolha: string | null;
  ehAudio: boolean;
  idMensagem: string | null;
  x: number;
  y: number;
}

/** Etapa e nome do lead da conversa aberta, para o chip do cabeçalho (processo principal -> página). */
export interface EstadoLeadDaPagina {
  etapa: string | null;
  nome: string | null;
}

/** Nota do contato aberto, para o chip Nota do cabeçalho (processo principal -> página). Leva só a primeira linha, nunca o texto inteiro. */
export interface EstadoNotaDaPagina {
  /** Contato da nota. Nulo quando não há conversa aberta. */
  contato: string | null;
  /** Primeira linha com conteúdo, cortada em 40 caracteres com reticências. Nulo quando não há nota. */
  previa: string | null;
  /** Primeira linha inteira, para o título do chip. Nulo quando não há nota. */
  linha: string | null;
}
