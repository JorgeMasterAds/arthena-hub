/**
 * Contrato compartilhado do Arthena Hub: núcleo puro, processo principal, página do Instagram e painel.
 * Este arquivo não pode importar nada do Electron nem do Node.
 * Aqui só entram tipos. Contas e Resultado vêm do contrato do Arthena Hub (src/core/tipos.ts).
 */
import type { ContaId, Resultado } from '../../core/tipos';

export type { ContaId, Resultado };

/** Uma conta do Instagram conectada ao app. Cada conta tem sessão própria (como um navegador separado). */
export interface ContaInsta {
  id: ContaId;
  nome: string;
  /** ISO 8601. */
  criadaEm: string;
  /** @usuario da conta, lido da sessão logada. Nulo enquanto a conta não fez login. */
  usuario?: string | null;
  /** Conta com login ativo (cookie ds_user_id na sessão). Vem do processo principal, não fica no contas.json. */
  logada?: boolean;
  /** Foto de perfil do Instagram, em data URL pequena. */
  fotoPerfil?: string | null;
  /** Foto que o usuário escolheu (JPEG pequeno, em data URL). Tem prioridade sobre fotoPerfil. */
  fotoPersonalizada?: string;
}

export interface DadosNovaContaInsta {
  nome?: string;
  fotoPersonalizada?: string;
}

export interface EstadoInsta {
  contas: ContaInsta[];
  contaAtivaId: ContaId | null;
  recolhido: boolean;
  /** Quantidade de avisos não lidos por conta (lida do título da página: "(3) Instagram"). */
  naoLidas: Record<ContaId, number>;
}

export interface InfoAppInsta {
  nome: string;
  versao: string;
  plataforma: 'Windows' | 'macOS' | 'Linux';
  pastaDownloads: string;
}

export interface PreferenciasInsta {
  painelADireita: boolean;
  notificacoesDesligadas: boolean;
  /** Modo Pausa ativo: silencia notificações e avisos do Instagram. */
  modoPausa: boolean;
  /** Horário limite do Modo Pausa em formato ISO, ou null se indeterminado (até o usuário desativar). */
  modoPausaAte: string | null;
  /** Modo Foco ativo: bloqueia Página Inicial (Feed) e Reels para uso focado em trabalho. */
  modoFoco?: boolean;
  /** Velocidade que o player aplica a todo vídeo novo. 1 = normal. */
  velocidadePadrao: number;
  /** true: vídeos tocam com som (o Instagram abre mudo por padrão). */
  somLigadoPadrao: boolean;
  /** true: quando um Reel termina (ou volta ao início, no loop), o Instagram passa para o próximo sozinho. */
  avancarReelsSozinho: boolean;
  /** Pasta escolhida para os downloads. Nulo = Downloads\ARTHENA Insta. */
  pastaDownloads: string | null;
}

/** Confere se o Modo Pausa está ativo no momento, respeitando o prazo agendado se houver. */
export function modoPausaEstaAtivo(prefs: PreferenciasInsta | null | undefined): boolean {
  if (!prefs || !prefs.modoPausa) return false;
  if (prefs.modoPausaAte === null) return true;
  const prazo = new Date(prefs.modoPausaAte).getTime();
  return Number.isFinite(prazo) && prazo > Date.now();
}

// ---------- Pessoas, seguidores e listas ----------

export interface PessoaInsta {
  /** Identificador numérico do Instagram (pk), como texto. */
  id: string;
  usuario: string;
  nome: string;
  /** Conta privada? Nulo quando nenhuma leitura disse: a página não mostra, e o serviço usa o último valor conhecido. */
  privado: boolean | null;
  verificado: boolean;
  /** Endereço da foto no Instagram. Pode expirar; serve só para mostrar na lista. */
  foto?: string | null;
  /** ISO: desde quando segue você, pelas leituras guardadas. Só nas listas de quem segue você (ver calcularDatasDeSeguidores). */
  desde?: string;
  /** ISO: quando deixou de seguir você. Só na lista de histórico. */
  saiuEm?: string;
}

/** Uma sincronização de seguidores e seguindo da conta. Guardada em disco, no máximo SNAPSHOTS_MAXIMOS por conta. */
export interface SnapshotSeguidores {
  /** ISO 8601. */
  em: string;
  seguidores: PessoaInsta[];
  seguindo: PessoaInsta[];
  /** false quando a leitura parou antes do fim (limite, pausa do Instagram ou cancelamento). */
  completoSeguidores: boolean;
  completoSeguindo: boolean;
}

export type TipoLista =
  | 'nao-seguem-de-volta' // eu sigo, a pessoa não me segue
  | 'eu-nao-sigo-de-volta' // a pessoa me segue, eu não sigo
  | 'mutuos'
  | 'novos-seguidores' // seguem agora e não seguiam na sincronização anterior
  | 'deixaram-de-seguir' // seguiam na sincronização anterior e não seguem mais
  | 'historico-deixaram' // saiu de uma leitura completa e não voltou; a data da saída vem em saiuEm
  | 'seguidores'
  | 'seguindo';

export interface ResumoSeguidores {
  /** Há pelo menos uma sincronização guardada. */
  temDados: boolean;
  /** ISO da última sincronização. */
  ultimaEm: string | null;
  /** ISO da sincronização anterior (base de "novos" e "deixaram de seguir"). */
  anteriorEm: string | null;
  totais: Record<TipoLista, number>;
  completoSeguidores: boolean;
  completoSeguindo: boolean;
  /** Novos e deixaram de seguir valem: a leitura atual e a base de comparação estão completas (ver comparacaoPossivel). */
  comparacaoDisponivel: boolean;
  /** ISO: até quando a conta está em espera do Instagram (guardada), ou nulo. Vale mesmo sem nenhuma lista guardada. */
  esperaAte: string | null;
  /** Listas que saem incompletas (pode faltar gente). Opcional para compatibilidade: ausente = nenhuma. */
  parciais?: TipoLista[];
  /** Listas que não dá para montar sem a leitura completa da outra lista. Opcional: ausente = nenhuma. */
  indisponiveis?: TipoLista[];
  /**
   * Leitura mais recente que parou antes do fim, quando as listas vêm de uma leitura completa mais antiga
   * (ultimaEm). Nulo quando a leitura mais recente é a que aparece.
   */
  ultimaIncompletaEm?: string | null;
  /** Há uma leitura em andamento nesta conta (a tela volta a mostrar o progresso ao reabrir a aba). */
  emAndamento?: boolean;
  /** Último progresso da leitura em andamento, ou nulo. */
  progresso?: ProgressoSincronizacao | null;
}

export interface ProgressoSincronizacao {
  contaId: ContaId;
  etapa: 'seguidores' | 'seguindo' | 'fim' | 'erro' | 'cancelado';
  carregados: number;
  /** Total informado pelo perfil. Nulo quando o Instagram não informou. */
  total: number | null;
  mensagem?: string;
  /** Andamento de "Extrair lista aberta" (lista de qualquer perfil), e não da leitura da própria conta. */
  extracao?: boolean;
}

/** Resultado de "Extrair lista aberta": CSV gravado com a lista de um perfil. */
export interface ResultadoExtracao {
  caminho: string;
  usuario: string;
  lista: 'seguidores' | 'seguindo';
  quantidade: number;
  /** A lista foi lida até o fim. Falso: o CSV tem só parte dela (motivo diz por quê). */
  completo: boolean;
  motivo: string | null;
}

// ---------- Mídia e download ----------

export interface ArquivoMidia {
  tipo: 'foto' | 'video';
  url: string;
  largura: number;
  altura: number;
  extensao: 'jpg' | 'mp4';
}

/** Post, reel ou story do Instagram, reduzido ao que o download precisa. */
export interface MidiaInsta {
  /** Código do post (shortcode) ou id do story. */
  codigo: string;
  autor: string;
  legenda: string;
  /** Segundos desde 1970. 0 quando o Instagram não informou. */
  tiradaEm: number;
  tipo: 'post' | 'reel' | 'story';
  /** Um item por foto ou vídeo. Carrossel tem vários. */
  arquivos: ArquivoMidia[];
}

export interface RegistroDownload {
  id: string;
  contaId: ContaId;
  /** ISO 8601. */
  em: string;
  autor: string;
  codigo: string;
  /** Caminhos completos dos arquivos gravados. */
  arquivos: string[];
  pasta: string;
}

// ---------- Diagnóstico de conexão ----------

/** Resultado do teste de conexão: a primeira linha é a data e hora, depois uma linha por teste. */
export interface ResultadoDiagnosticoConexao {
  linhas: string[];
  /** Caminho do arquivo gravado. Nulo quando a gravação falhou. */
  arquivo: string | null;
}

// ---------- Publicar (Instagram Web da própria conta, sem API oficial) ----------

/** Post e carrossel (feed), reel ou story. */
export type TipoPublicacao = 'post' | 'reel' | 'story';

/** Arquivo escolhido para publicar. Medidas e duração vêm do cabeçalho do arquivo; nulas quando não deu para ler. */
export interface ArquivoPublicacao {
  /** Caminho completo no computador. A tela mostra só o nome; a publicação usa o caminho. */
  caminho: string;
  nome: string;
  /** Minúscula, sem o ponto: jpg, jpeg, png, webp, mp4 ou mov. */
  extensao: string;
  tipo: 'foto' | 'video';
  tamanhoBytes: number;
  /** Largura e altura como o arquivo aparece (já com a rotação do vídeo). */
  largura: number | null;
  altura: number | null;
  duracaoSegundos: number | null;
  /** Codec de vídeo e de áudio do MP4 ou MOV: avc1 é H.264 e mp4a é AAC. Nulos quando não deu para ler. */
  codecVideo: string | null;
  codecAudio: string | null;
}

/** Modelo de legenda ou de bloco de hashtags, salvo por conta. */
export interface ModeloLegenda {
  id: string;
  nome: string;
  tipo: 'legenda' | 'hashtags';
  texto: string;
  /** ISO 8601. */
  atualizadoEm: string;
}

/** O que vai para o Instagram: a conta, o tipo, os arquivos (caminhos) e a legenda. */
export interface PedidoPublicacao {
  contaId: ContaId;
  tipo: TipoPublicacao;
  caminhos: string[];
  legenda: string;
}

/** Lembrete de publicação. No horário, o app abre o fluxo pronto e avisa. Nunca publica sozinho. */
export interface Agendamento {
  id: string;
  contaId: ContaId;
  tipo: TipoPublicacao;
  caminhos: string[];
  legenda: string;
  /** ISO 8601: quando o lembrete deve sair. */
  quando: string;
  /** ISO 8601. */
  criadoEm: string;
  situacao: 'agendada' | 'disparada';
  /** ISO 8601 de quando disparou. Nulo enquanto está agendado. */
  disparadaEm: string | null;
  /** Por que não deu para preparar no horário (arquivo sumiu, conta removida...). Nulo quando deu certo. */
  motivo: string | null;
}

/** Publicação preparada no Instagram: aguarda a pergunta "Publicou?" ou já está no histórico. */
export interface RegistroPublicacao {
  id: string;
  contaId: ContaId;
  tipo: TipoPublicacao;
  quantidade: number;
  /** Só os nomes dos arquivos, sem o caminho completo. */
  arquivos: string[];
  /** ISO 8601 de quando foi preparada. */
  em: string;
  origem: 'agora' | 'agendada';
  /** aguardando: ainda não respondeu a pergunta. publicada: entra no histórico. descartada: foi cancelada. */
  situacao: 'aguardando' | 'publicada' | 'descartada';
  /** ISO 8601 da resposta à pergunta "Publicou?". Nulo enquanto aguarda. */
  confirmadaEm: string | null;
}

/** Andamento de uma publicação preparada, para a tela mostrar o que falta. */
export interface ProgressoPublicacao {
  contaId: ContaId;
  registroId: string;
  etapa: 'procurando' | 'arquivos-prontos' | 'sem-campo' | 'falhou';
  mensagem: string;
}

// ---------- API do painel (window.arthenaInsta) ----------

export interface ApiInsta {
  app: {
    info(): Promise<Resultado<InfoAppInsta>>;
  };
  painel: {
    estado(): Promise<Resultado<EstadoInsta>>;
    recolher(recolhido: boolean): Promise<Resultado<EstadoInsta>>;
    /** Faixa de contas -> painel: abre o diálogo de conta nova. */
    abrirNovaConta(): Promise<Resultado>;
    abrirGerenciarContas(): Promise<Resultado>;
  };
  contas: {
    criar(dados?: DadosNovaContaInsta): Promise<Resultado<EstadoInsta>>;
    ativar(id: ContaId): Promise<Resultado<EstadoInsta>>;
    renomear(id: ContaId, nome: string): Promise<Resultado<EstadoInsta>>;
    escolherArquivoFoto(): Promise<Resultado<string | null>>;
    definirFotoPersonalizada(id: ContaId, dataUrl: string | null): Promise<Resultado<EstadoInsta>>;
    limparCache(id: ContaId): Promise<Resultado>;
    recarregar(id: ContaId): Promise<Resultado>;
    /** Apaga login, cache e dados da conta. A tela confirma antes de chamar. */
    remover(id: ContaId): Promise<Resultado<EstadoInsta>>;
  };
  seguidores: {
    resumo(contaId: ContaId): Promise<Resultado<ResumoSeguidores>>;
    /** Lê seguidores e seguindo da conta (só leitura, devagar). O andamento chega por eventos.aoProgresso. */
    sincronizar(contaId: ContaId): Promise<Resultado>;
    cancelar(contaId: ContaId): Promise<Resultado>;
    listar(contaId: ContaId, lista: TipoLista, busca?: string): Promise<Resultado<PessoaInsta[]>>;
    /** Grava um CSV da lista em Documentos\ARTHENA Insta\Exportações e devolve o caminho. */
    exportarCsv(contaId: ContaId, lista: TipoLista, busca?: string): Promise<Resultado<string>>;
    /** Abre o perfil da pessoa na vista da conta (para o usuário agir à mão). */
    abrirPerfil(contaId: ContaId, usuario: string): Promise<Resultado>;
    /**
     * Lê a lista de seguidores ou de seguindo que está aberta na página (de qualquer perfil), devagar, e grava um CSV.
     * O andamento chega por eventos.aoProgresso com extracao = true. Cancelar usa o mesmo cancelar da conta.
     */
    extrairListaAberta(contaId: ContaId): Promise<Resultado<ResultadoExtracao>>;
  };
  baixar: {
    /** Baixa a mídia que está aberta na vista da conta (post, reel ou story). */
    doAberto(contaId: ContaId): Promise<Resultado<RegistroDownload>>;
    /**
     * Postar no story: baixa o post aberto, copia o caminho do arquivo e abre a aba em Modo celular. O usuário cria o
     * story e escolhe o arquivo (colar o caminho na janela de escolher arquivo). O app nunca publica sozinho.
     */
    paraStory(contaId: ContaId): Promise<Resultado<RegistroDownload>>;
    /** Baixa a mídia de um link do Instagram colado pelo usuário. */
    doLink(contaId: ContaId, link: string): Promise<Resultado<RegistroDownload>>;
    historico(contaId: ContaId): Promise<Resultado<RegistroDownload[]>>;
    abrirPasta(contaId: ContaId): Promise<Resultado>;
    abrirArquivo(caminho: string): Promise<Resultado>;
  };
  publicar: {
    /** Diálogo de arquivo (fotos e vídeos). Devolve os arquivos com as medidas lidas; lista vazia se cancelou. */
    escolherArquivos(tipo: TipoPublicacao): Promise<Resultado<ArquivoPublicacao[]>>;
    listarModelos(contaId: ContaId): Promise<Resultado<ModeloLegenda[]>>;
    /** Sem id, cria o modelo; com id, altera o existente. Devolve a lista atualizada. */
    salvarModelo(
      contaId: ContaId,
      dados: { id?: string; nome: string; tipo: ModeloLegenda['tipo']; texto: string }
    ): Promise<Resultado<ModeloLegenda[]>>;
    excluirModelo(contaId: ContaId, id: string): Promise<Resultado<ModeloLegenda[]>>;
    /** Abre o Instagram em Modo celular, copia a legenda e preenche o campo de arquivo. Quem publica é o usuário. */
    executar(pedido: PedidoPublicacao): Promise<Resultado<RegistroPublicacao>>;
    /** Grava o lembrete para o horário (ISO 8601). No horário, o app abre o fluxo pronto e avisa. */
    agendar(pedido: PedidoPublicacao, quando: string): Promise<Resultado<Agendamento>>;
    listarAgendamentos(contaId: ContaId): Promise<Resultado<Agendamento[]>>;
    cancelarAgendamento(contaId: ContaId, id: string): Promise<Resultado<Agendamento[]>>;
    /** Publicações da conta, da mais nova para a mais antiga (inclui as que aguardam a pergunta "Publicou?"). */
    listarPublicacoes(contaId: ContaId): Promise<Resultado<RegistroPublicacao[]>>;
    /** Resposta à pergunta "Publicou?": true registra no histórico; false descarta. */
    confirmarPublicacao(contaId: ContaId, id: string, publicou: boolean): Promise<Resultado<RegistroPublicacao[]>>;
    copiarTexto(texto: string): Promise<Resultado>;
  };
  diagnostico: {
    /** Roda o teste de conexão na conta ativa (uns 20 segundos, só leitura). Grava o resultado em dados\diagnostico. */
    testarConexao(): Promise<Resultado<ResultadoDiagnosticoConexao>>;
  };
  preferencias: {
    obter(): Promise<Resultado<PreferenciasInsta>>;
    salvar(parcial: Partial<PreferenciasInsta>): Promise<Resultado<PreferenciasInsta>>;
    escolherPastaDownloads(): Promise<Resultado<string | null>>;
  };
  eventos: {
    aoMudarEstado(ouvinte: (estado: EstadoInsta) => void): () => void;
    aoProgresso(ouvinte: (progresso: ProgressoSincronizacao) => void): () => void;
    aoPreferenciasMudarem(ouvinte: (preferencias: PreferenciasInsta) => void): () => void;
    /** Evento: o main pede ao painel o diálogo de conta nova. */
    aoPedirNovaConta(ouvinte: () => void): () => void;
    aoPedirGerenciarContas(ouvinte: () => void): () => void;
    /** Evento: a página pediu para abrir uma aba do painel. */
    aoPedirAba(ouvinte: (aba: string) => void): () => void;
    /** Evento: um download terminou (pelo botão da página ou pelo painel). */
    aoBaixar(ouvinte: (registro: RegistroDownload) => void): () => void;
    /** Evento: a lista de publicações ou de agendamentos de uma conta mudou. */
    aoMudarPublicacoes(ouvinte: (contaId: ContaId) => void): () => void;
    /** Evento: andamento de uma publicação preparada no Instagram. */
    aoProgressoPublicacao(ouvinte: (progresso: ProgressoPublicacao) => void): () => void;
  };
}
