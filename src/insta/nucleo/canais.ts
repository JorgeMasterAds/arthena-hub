/**
 * Nomes dos canais entre processos do Arthena Hub (invoke = pedido e resposta; evento = aviso).
 * O preload da página do Instagram NÃO importa este arquivo: ele usa pagina/canais-locais.ts (preload em modo sandbox
 * não carrega módulos locais). Se mudar um nome aqui, mude lá também.
 */
export const CANAIS_INSTA = {
  app: { info: 'insta-app:info' },
  painel: {
    estado: 'insta-painel:estado',
    recolher: 'insta-painel:recolher',
    abrirNovaConta: 'insta-painel:abrir-nova-conta',
    abrirGerenciarContas: 'insta-painel:abrir-gerenciar-contas',
    /** Evento: o main pede ao painel o diálogo de conta nova. */
    pedidoNovaConta: 'insta-painel:pedido-nova-conta',
    pedidoGerenciarContas: 'insta-painel:pedido-gerenciar-contas',
    /** Evento: a página pediu uma aba do painel (ex.: 'baixar'). */
    pedidoAba: 'insta-painel:pedido-aba',
    estadoMudou: 'insta-painel:estado-mudou'
  },
  contas: {
    criar: 'insta-contas:criar',
    ativar: 'insta-contas:ativar',
    renomear: 'insta-contas:renomear',
    escolherArquivoFoto: 'insta-contas:escolher-arquivo-foto',
    definirFotoPersonalizada: 'insta-contas:definir-foto-personalizada',
    limparCache: 'insta-contas:limpar-cache',
    recarregar: 'insta-contas:recarregar',
    remover: 'insta-contas:remover'
  },
  seguidores: {
    resumo: 'insta-seguidores:resumo',
    sincronizar: 'insta-seguidores:sincronizar',
    cancelar: 'insta-seguidores:cancelar',
    listar: 'insta-seguidores:listar',
    exportarCsv: 'insta-seguidores:exportar-csv',
    abrirPerfil: 'insta-seguidores:abrir-perfil',
    extrairListaAberta: 'insta-seguidores:extrair-lista-aberta',
    /** Evento: andamento da leitura. */
    progresso: 'insta-seguidores:progresso'
  },
  baixar: {
    doAberto: 'insta-baixar:do-aberto',
    /** Baixa o que está aberto e abre a aba em Modo celular para postar no story. */
    paraStory: 'insta-baixar:para-story',
    doLink: 'insta-baixar:do-link',
    historico: 'insta-baixar:historico',
    abrirPasta: 'insta-baixar:abrir-pasta',
    abrirArquivo: 'insta-baixar:abrir-arquivo',
    /** Página -> main (pedido): botão "Baixar" da página clicado. */
    daPagina: 'insta-baixar:da-pagina',
    /** Evento: um download terminou. */
    concluido: 'insta-baixar:concluido'
  },
  /** Publicar: prepara arquivos e legenda, abre o Instagram em Modo celular e agenda lembretes. Nunca publica sozinho. */
  publicar: {
    escolherArquivos: 'insta-publicar:escolher-arquivos',
    listarModelos: 'insta-publicar:listar-modelos',
    salvarModelo: 'insta-publicar:salvar-modelo',
    excluirModelo: 'insta-publicar:excluir-modelo',
    executar: 'insta-publicar:executar',
    agendar: 'insta-publicar:agendar',
    listarAgendamentos: 'insta-publicar:listar-agendamentos',
    cancelarAgendamento: 'insta-publicar:cancelar-agendamento',
    listarPublicacoes: 'insta-publicar:listar-publicacoes',
    confirmarPublicacao: 'insta-publicar:confirmar-publicacao',
    copiarTexto: 'insta-publicar:copiar-texto',
    /** Evento: a lista de publicações ou de agendamentos de uma conta mudou (um lembrete disparou, por exemplo). */
    mudou: 'insta-publicar:mudou',
    /** Evento: andamento de uma publicação preparada (procurando o campo, arquivos prontos ou falha). */
    progresso: 'insta-publicar:progresso'
  },
  /** Teste de conexão com o Instagram (Configurações). Pedido do painel; a resposta traz as linhas do teste. */
  diagnostico: { conexao: 'insta-diagnostico:conexao' },
  preferencias: {
    obter: 'insta-preferencias:obter',
    salvar: 'insta-preferencias:salvar',
    escolherPastaDownloads: 'insta-preferencias:escolher-pasta-downloads',
    mudou: 'insta-preferencias:mudou'
  },
  pagina: {
    /** Página -> main (pedido): preferências do player (velocidade e som padrão). */
    playerConfig: 'insta-pagina:player-config',
    /** Main -> página (evento): preferências do player mudaram no painel; o player aplica na hora. */
    playerConfigMudou: 'insta-pagina:player-config-mudou',
    /** Página -> main (pedido): CSS do player, quando a página bloqueia o <style> (CSP). Só vistas de conta, até 50 KB. */
    inserirCss: 'insta-pagina:inserir-css',
    /** Página -> main (pedido): leitura de diagnóstico quando um vídeo tocando sob o ponteiro não recebe barra (no máximo a cada 30 s). */
    diagnosticoBarra: 'insta-pagina:diagnostico-barra',
    /** Página -> main: informa URL do link sob o cursor para enriquecer o menu de contexto. */
    linkSobCursor: 'insta-pagina:link-sob-cursor',
    /** Página -> main: pede abertura direta de URL em nova aba da conta. */
    abrirAba: 'insta-pagina:abrir-aba',
    /** Página -> main (pedido; a resposta vem por invoke): respostas prontas e nome da conta para o atalho "/" do Direct. */
    listarRespostas: 'insta-pagina:listar-respostas'
  },
  /** Barra de abas acima da área da conta (tela ?area=abas). Os pedidos vêm da barra; estadoMudou vai para ela. */
  abas: {
    estado: 'insta-abas:estado',
    ativar: 'insta-abas:ativar',
    fechar: 'insta-abas:fechar',
    nova: 'insta-abas:nova',
    novaCelular: 'insta-abas:nova-celular',
    voltar: 'insta-abas:voltar',
    avancar: 'insta-abas:avancar',
    /** Evento: o estado da barra mudou (conta, abas, aba ativa ou histórico). */
    estadoMudou: 'insta-abas:estado-mudou'
  }
} as const;
