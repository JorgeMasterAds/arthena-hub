/**
 * Nomes dos canais entre processos (invoke = pedido e resposta; evento = aviso).
 * Fica no núcleo para que o processo principal, as pontes e o painel usem exatamente os mesmos nomes.
 */
export const CANAIS = {
  app: {
    info: 'app:info',
    abrirSobre: 'app:abrir-sobre',
    abrirInstagram: 'app:abrir-instagram'
  },
  painel: {
    estado: 'painel:estado',
    recolher: 'painel:recolher',
    estadoMudou: 'painel:estado-mudou',
    /** Layout da janela (modo largo, vertical ou celular) e estado da gaveta. Pedido (invoke) do painel. */
    layout: 'painel:layout',
    /** Evento: o modo do layout ou a gaveta mudaram. Vai para o painel, a faixa de contas e a barra de abas. */
    layoutMudou: 'painel:layout-mudou',
    /** Painel -> processo principal (pedido): abre (true) ou fecha (false) a gaveta nos modos vertical e celular. */
    gaveta: 'painel:gaveta',
    /** Faixa de contas -> processo principal (pedido): abre a tela de configurações no painel. */
    abrirConfiguracoes: 'painel:abrir-configuracoes',
    /** Evento: o processo principal pede ao painel que mostre a tela de configurações. */
    pedidoConfiguracoes: 'painel:pedido-configuracoes',
    /** "+" da faixa de contas ou botão Conectar número -> processo principal (pedido): abre o diálogo de número novo. */
    abrirNovaConta: 'painel:abrir-nova-conta',
    /** Evento: o processo principal pede ao painel que mostre o diálogo de número novo. */
    pedidoNovaConta: 'painel:pedido-nova-conta',
    /** Evento: o processo principal pede ao painel que abra a aba Respostas. */
    pedidoRespostas: 'painel:pedido-respostas'
  },
  contas: {
    criar: 'contas:criar',
    ativar: 'contas:ativar',
    renomear: 'contas:renomear',
    mudarCor: 'contas:mudar-cor',
    limparCache: 'contas:limpar-cache',
    reconectar: 'contas:reconectar',
    remover: 'contas:remover',
    escolherArquivoFoto: 'contas:escolher-arquivo-foto',
    definirFotoPersonalizada: 'contas:definir-foto-personalizada'
  },
  conversas: {
    /** Painel -> processo principal (pedido): abre a conversa de um número na conta do WhatsApp, com o texto já na caixa. Nunca envia. */
    abrirPorNumero: 'conversas:abrir-por-numero'
  },
  notas: {
    listar: 'notas:listar',
    obter: 'notas:obter',
    salvar: 'notas:salvar',
    contatoAberto: 'notas:contato-aberto',
    /** Evento: o processo principal avisa o painel que a nota de um contato mudou. */
    mudou: 'notas:mudou',
    /** Evento: o processo principal pede ao painel que mostre a aba Notas (chip Nota do cabeçalho da conversa). Nunca escreve a nota. */
    abrir: 'notas:abrir'
  },
  respostas: {
    listar: 'respostas:listar',
    salvar: 'respostas:salvar',
    excluir: 'respostas:excluir',
    inserir: 'respostas:inserir',
    inserirTexto: 'respostas:inserir-texto'
  },
  audios: {
    listar: 'audios:listar',
    salvar: 'audios:salvar',
    abrirPasta: 'audios:abrir-pasta',
    /** Evento: o processo principal avisa o painel de um áudio novo capturado. */
    capturado: 'audios:capturado'
  },
  configuracoes: {
    obter: 'configuracoes:obter',
    abrirPastaAudios: 'configuracoes:abrir-pasta-audios'
  },
  modelosNota: {
    listar: 'modelos-nota:listar',
    salvar: 'modelos-nota:salvar',
    excluir: 'modelos-nota:excluir'
  },
  modelosAudio: {
    listar: 'modelos-audio:listar',
    salvar: 'modelos-audio:salvar',
    escolherArquivo: 'modelos-audio:escolher-arquivo',
    obterAudio: 'modelos-audio:obter-audio',
    excluir: 'modelos-audio:excluir',
    enviarComoGravado: 'modelos-audio:enviar-como-gravado'
  },
  integracoes: {
    listar: 'integracoes:listar',
    testar: 'integracoes:testar',
    desconectar: 'integracoes:desconectar',
    ativar: 'integracoes:ativar',
    detectar: 'integracoes:detectar'
  },
  crm: {
    obterConfig: 'crm:obter-config',
    projetos: 'crm:projetos',
    definirProjeto: 'crm:definir-projeto',
    situacaoChip: 'crm:situacao-chip',
    quadroKanban: 'crm:quadro-kanban',
    negocio: 'crm:negocio',
    ficha: 'crm:ficha',
    salvarContato: 'crm:salvar-contato',
    salvarCampos: 'crm:salvar-campos',
    tarefas: 'crm:tarefas',
    criarTarefa: 'crm:criar-tarefa',
    salvarNegocio: 'crm:salvar-negocio',
    salvarConfig: 'crm:salvar-config',
    leadDaConversa: 'crm:lead-da-conversa',
    buscar: 'crm:buscar',
    colunas: 'crm:colunas',
    etiquetas: 'crm:etiquetas',
    notas: 'crm:notas',
    mover: 'crm:mover',
    etiquetar: 'crm:etiquetar',
    adicionarNota: 'crm:adicionar-nota',
    apagarNota: 'crm:apagar-nota',
    ordenarColuna: 'crm:ordenar-coluna',
    /** Evento: o processo principal pede ao painel a ação escolhida no menu de botão direito do CRM. */
    pedidoDoMenu: 'crm:pedido-do-menu',
    /** Evento: uma ação do CRM foi pedida numa conta sem projeto do Nexus. O painel abre a escolha do projeto. */
    projetoNecessario: 'crm:projeto-necessario',
    /** Evento: uma ação do CRM foi pedida para um contato sem lead. O painel abre criar ou vincular. */
    contatoSemLead: 'crm:contato-sem-lead',
    criarLead: 'crm:criar-lead',
    vincularLead: 'crm:vincular-lead',
    criarEtiqueta: 'crm:criar-etiqueta',
    desvincular: 'crm:desvincular',
    repetirAcaoDaPagina: 'crm:repetir-acao-da-pagina',
    /** Evento: a situação do CRM mudou. O painel lê o chip de novo. */
    situacaoMudou: 'crm:situacao-mudou'
  },
  whatsapp: {
    /** Página do WhatsApp -> processo principal (evento): contato aberto mudou. */
    contato: 'whatsapp:contato',
    /** Página do WhatsApp -> processo principal (evento): áudio carregado na página. */
    audio: 'whatsapp:audio',
    /** Processo principal -> página do WhatsApp (pedido): últimas mensagens visíveis. */
    pedirMensagens: 'whatsapp:pedir-mensagens',
    /** Processo principal -> página do WhatsApp (pedido): contato aberto agora. */
    pedirContato: 'whatsapp:pedir-contato',
    /** Processo principal -> página do WhatsApp (pedido): inserir texto sem enviar. */
    inserirTexto: 'whatsapp:inserir-texto',
    /** Processo principal -> página do WhatsApp (pedido): telefone do contato aberto agora. */
    pedirTelefone: 'whatsapp:pedir-telefone',
    /** Página do WhatsApp -> processo principal (resposta a um pedido). */
    resposta: 'whatsapp:resposta',
    /** Página do WhatsApp -> processo principal (evento): quantidade de conversas não lidas na lista. */
    naoLidas: 'whatsapp:nao-lidas',
    /** Página do WhatsApp -> processo principal (evento): linha da lista sob o cursor, no botão direito. */
    linhaSobCursor: 'whatsapp:linha-sob-cursor',
    /** Página do WhatsApp -> processo principal (evento): mensagem sob o cursor, dentro da conversa. */
    mensagemSobCursor: 'whatsapp:mensagem-sob-cursor',
    /** Página do WhatsApp -> processo principal (pedido; a resposta vem por invoke): ação escolhida no menu ou no botão da página. */
    acaoDaPagina: 'whatsapp:acao',
    /** Processo principal -> página do WhatsApp (evento): abre a linha da lista por clique programático. */
    abrirLinha: 'whatsapp:abrir-linha',
    /** Processo principal -> página do WhatsApp (evento): etapa e nome do lead da conversa aberta. */
    estadoLead: 'whatsapp:estado-lead',
    /** Página do WhatsApp -> processo principal (evento): botão Az da caixa clicado, com o retângulo do botão para abrir o menu junto dele. */
    abrirRespostas: 'whatsapp:abrir-respostas',
    /** Página do WhatsApp -> processo principal (evento): foto de perfil do número, como data URL pequena. */
    fotoPerfil: 'whatsapp:foto-perfil',
    /** Processo principal -> página do WhatsApp (evento): modo privacidade ligado ou desligado, ao carregar e a cada mudança. */
    modoPrivacidade: 'whatsapp:modo-privacidade',
    /** Página do WhatsApp -> processo principal (evento): o atalho Ctrl+Shift+X pede a troca do modo privacidade. */
    alternarModoPrivacidade: 'whatsapp:alternar-modo-privacidade',
    /** Página do WhatsApp -> processo principal (pedido; a resposta vem por invoke): respostas prontas e o seu nome, para o atalho "/" da caixa. */
    listarRespostas: 'whatsapp:listar-respostas',
    /** Processo principal -> página do WhatsApp (evento): aviso curto (toast) com o resultado de uma ação, como "Copiado.". */
    aviso: 'whatsapp:aviso',
    /** Página do WhatsApp -> processo principal (evento): Ctrl+C com o visualizador de imagem aberto; leva o ponto da imagem. */
    copiarImagemAberta: 'whatsapp:copiar-imagem-aberta',
    /** Página do WhatsApp -> processo principal (evento): conversas individuais sem resposta da lista (última mensagem do contato, 2 horas ou mais). */
    semResposta: 'whatsapp:sem-resposta',
    /** Processo principal -> página do WhatsApp (evento): modo do layout da janela (largo, vertical ou celular). */
    modoLayout: 'whatsapp:modo-layout',
    /** Página do WhatsApp -> processo principal (pedido; a resposta vem por invoke): qual é o modo do layout agora. */
    pedirModoLayout: 'whatsapp:pedir-modo-layout',
    /** Processo principal -> página do WhatsApp (evento): primeira linha da nota do contato aberto, para o chip Nota do cabeçalho. */
    notaRapida: 'whatsapp:nota-rapida',
    /** Processo principal -> página do WhatsApp (pedido): grava e envia template de áudio pelo gravador nativo da conversa. */
    enviarAudioGravado: 'whatsapp:enviar-audio-gravado'
  },
  preferencias: {
    obter: 'preferencias:obter',
    salvar: 'preferencias:salvar',
    /** Evento: o processo principal avisa o painel quando as preferências mudam. */
    mudou: 'preferencias:mudou'
  },
  naoLidas: {
    obter: 'nao-lidas:obter',
    /** Evento: a contagem de não lidas mudou (publicado com debounce de 300 ms). */
    mudou: 'nao-lidas:mudou'
  },
  semResposta: {
    /** Painel -> processo principal (pedido): conversas sem resposta de todas as contas. */
    obter: 'sem-resposta:obter',
    /** Painel -> processo principal (pedido): abre a conversa da lista na conta dela, com a página clicando na linha. Nunca envia. */
    abrir: 'sem-resposta:abrir',
    /** Evento: a lista de conversas sem resposta mudou. */
    mudou: 'sem-resposta:mudou'
  },
  lembretes: {
    listar: 'lembretes:listar',
    criar: 'lembretes:criar',
    concluir: 'lembretes:concluir',
    excluir: 'lembretes:excluir',
    /** Evento: o processo principal pede ao painel o formulário de lembrete do menu de botão direito. */
    pedidoMenu: 'lembretes:pedido-do-menu'
  },
  extrairGrupo: {
    /** Painel -> processo principal (pedido): se a conversa aberta é de grupo e se as informações do grupo estão abertas. */
    situacao: 'extrair-grupo:situacao',
    /** Painel -> processo principal (pedido): lê os participantes do grupo aberto (só leitura) e grava o CSV. */
    extrair: 'extrair-grupo:extrair',
    /** Painel -> processo principal (pedido): leva os leads com telefone da última extração ao Kanban do Nexus. */
    adicionarAoCrm: 'extrair-grupo:adicionar-ao-crm',
    /** Evento: o processo principal avisa o painel do andamento (lendo, escolhendo o arquivo, Kanban). */
    progresso: 'extrair-grupo:progresso'
  }
} as const;
