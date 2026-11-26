import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { CANAIS } from '../core/canais';
import { CANAIS_INSTA } from '../insta/nucleo/canais';
import type {
  ApiInsta,
  EstadoInsta,
  PreferenciasInsta,
  ProgressoPublicacao,
  ProgressoSincronizacao,
  RegistroDownload,
  TipoPublicacao
} from '../insta/nucleo/tipos';
import type { ApiAbas, EstadoAbas } from '../insta/nucleo/abas';
import type {
  ApiArthenaZap,
  AvisoNotaMudou,
  CapturaAudio,
  EstadoLayoutPainel,
  EstadoNaoLidas,
  EstadoPainel,
  EstadoSemResposta,
  PedidoLembrete,
  PedidoMenuCrm,
  PedidoContatoSemLead,
  PedidoProjetoCrm,
  Preferencias,
  ProgressoExtracaoGrupo
} from '../core/tipos';

/** Envia um pedido ao processo principal. A resposta já vem no formato do contrato (Resultado). */
function chamar<T>(canal: string, ...argumentos: unknown[]): Promise<T> {
  return ipcRenderer.invoke(canal, ...argumentos) as Promise<T>;
}

function escutar<T>(canal: string, ouvinte: (dados: T) => void): () => void {
  const tratador = (_evento: IpcRendererEvent, dados: T): void => ouvinte(dados);
  ipcRenderer.on(canal, tratador);
  return () => {
    ipcRenderer.removeListener(canal, tratador);
  };
}

/** API exposta ao painel como window.arthenaZap. Cada método só repassa um canal de CANAIS. */
const api: ApiArthenaZap = {
  app: {
    info: () => chamar(CANAIS.app.info),
    abrirSobre: () => chamar(CANAIS.app.abrirSobre),
    abrirInstagram: () => chamar(CANAIS.app.abrirInstagram),
  },
  painel: {
    estado: () => chamar(CANAIS.painel.estado),
    recolher: (recolhido) => chamar(CANAIS.painel.recolher, { recolhido }),
    layout: () => chamar(CANAIS.painel.layout),
    gaveta: (aberta) => chamar(CANAIS.painel.gaveta, { aberta }),
    abrirConfiguracoes: () => chamar(CANAIS.painel.abrirConfiguracoes),
    abrirNovaConta: () => chamar(CANAIS.painel.abrirNovaConta),
  },
  contas: {
    criar: (dados) => chamar(CANAIS.contas.criar, dados),
    ativar: (id) => chamar(CANAIS.contas.ativar, { id }),
    renomear: (id, nome) => chamar(CANAIS.contas.renomear, { id, nome }),
    mudarCor: (id, cor) => chamar(CANAIS.contas.mudarCor, { id, cor }),
    escolherArquivoFoto: () => chamar(CANAIS.contas.escolherArquivoFoto),
    definirFotoPersonalizada: (id, dataUrl) => chamar(CANAIS.contas.definirFotoPersonalizada, { id, dataUrl }),
    limparCache: (id) => chamar(CANAIS.contas.limparCache, { id }),
    reconectar: (id) => chamar(CANAIS.contas.reconectar, { id }),
    remover: (id) => chamar(CANAIS.contas.remover, { id }),
  },
  notas: {
    listar: (contaId) => chamar(CANAIS.notas.listar, { contaId }),
    obter: (contaId, contato, telefone) => chamar(CANAIS.notas.obter, { contaId, contato, telefone: telefone ?? null }),
    salvar: (contaId, contato, texto, telefone) =>
      chamar(CANAIS.notas.salvar, { contaId, contato, texto, telefone: telefone ?? null }),
    contatoAberto: (contaId) => chamar(CANAIS.notas.contatoAberto, { contaId }),
  },
  respostas: {
    listar: () => chamar(CANAIS.respostas.listar),
    salvar: (dados) => chamar(CANAIS.respostas.salvar, dados),
    excluir: (id) => chamar(CANAIS.respostas.excluir, { id }),
    inserir: (id) => chamar(CANAIS.respostas.inserir, { id }),
    inserirTexto: (texto) => chamar(CANAIS.respostas.inserirTexto, { texto }),
  },
  audios: {
    listar: (contaId, contato) => chamar(CANAIS.audios.listar, { contaId, contato }),
    salvar: (contaId, id) => chamar(CANAIS.audios.salvar, { contaId, id }),
    abrirPasta: (contaId, contato) => chamar(CANAIS.audios.abrirPasta, { contaId, contato }),
  },
  configuracoes: {
    obter: () => chamar(CANAIS.configuracoes.obter),
    abrirPastaAudios: () => chamar(CANAIS.configuracoes.abrirPastaAudios),
  },
  modelosNota: {
    listar: () => chamar(CANAIS.modelosNota.listar),
    salvar: (dados) => chamar(CANAIS.modelosNota.salvar, dados),
    excluir: (id) => chamar(CANAIS.modelosNota.excluir, { id }),
  },
  modelosAudio: {
    listar: () => chamar(CANAIS.modelosAudio.listar),
    salvar: (dados) => chamar(CANAIS.modelosAudio.salvar, dados),
    escolherArquivo: () => chamar(CANAIS.modelosAudio.escolherArquivo),
    obterAudio: (id) => chamar(CANAIS.modelosAudio.obterAudio, { id }),
    excluir: (id) => chamar(CANAIS.modelosAudio.excluir, { id }),
    enviarComoGravado: (contaId, id, enviarDireto) =>
      chamar(CANAIS.modelosAudio.enviarComoGravado, { contaId, id, enviarDireto: enviarDireto !== false }),
  },
  integracoes: {
    listar: () => chamar(CANAIS.integracoes.listar),
    testar: (id) => chamar(CANAIS.integracoes.testar, { id }),
    desconectar: (id) => chamar(CANAIS.integracoes.desconectar, { id }),
    ativar: (id, ativo) => chamar(CANAIS.integracoes.ativar, { id, ativo }),
    detectar: (id) => chamar(CANAIS.integracoes.detectar, { id }),
  },
  crm: {
    obterConfig: () => chamar(CANAIS.crm.obterConfig),
    salvarConfig: (dados) => chamar(CANAIS.crm.salvarConfig, dados),
    leadDaConversa: (contaId, opcoes) =>
      chamar(CANAIS.crm.leadDaConversa, { contaId, deFundo: opcoes?.deFundo === true, atualizar: opcoes?.atualizar === true }),
    buscar: (contaId, texto) => chamar(CANAIS.crm.buscar, { contaId, texto }),
    projetos: (opcoes?: { atualizar?: boolean }) => chamar(CANAIS.crm.projetos, { atualizar: opcoes?.atualizar === true }),
    definirProjeto: (contaId, projeto) => chamar(CANAIS.crm.definirProjeto, { contaId, projeto }),
    situacaoChip: (contaId) => chamar(CANAIS.crm.situacaoChip, { contaId }),
    quadroKanban: (contaId, opcoes) => chamar(CANAIS.crm.quadroKanban, { contaId, atualizar: opcoes?.atualizar === true }),
    criarLead: (contaId, dados) => chamar(CANAIS.crm.criarLead, { contaId, dados }),
    vincularLead: (contaId, contato, leadId) => chamar(CANAIS.crm.vincularLead, { contaId, contato, leadId }),
    desvincularContato: (contaId) => chamar(CANAIS.crm.desvincular, { contaId }),
    repetirAcaoDaPagina: (contaId, pedido) => chamar(CANAIS.crm.repetirAcaoDaPagina, { contaId, pedido }),
    criarEtiqueta: (contaId, nome) => chamar(CANAIS.crm.criarEtiqueta, { contaId, nome }),
    negocio: (contaId, leadId) => chamar(CANAIS.crm.negocio, { contaId, leadId }),
    ficha: (contaId, leadId) => chamar(CANAIS.crm.ficha, { contaId, leadId }),
    salvarContato: (contaId, leadId, dados) => chamar(CANAIS.crm.salvarContato, { contaId, leadId, dados }),
    salvarCampos: (contaId, leadId, valores) => chamar(CANAIS.crm.salvarCampos, { contaId, leadId, valores }),
    tarefas: (contaId, leadId) => chamar(CANAIS.crm.tarefas, { contaId, leadId }),
    criarTarefa: (contaId, leadId, dados) => chamar(CANAIS.crm.criarTarefa, { contaId, leadId, dados }),
    salvarNegocio: (contaId, leadId, dados) => chamar(CANAIS.crm.salvarNegocio, { contaId, leadId, dados }),
    colunas: (contaId) => chamar(CANAIS.crm.colunas, { contaId }),
    etiquetas: (contaId) => chamar(CANAIS.crm.etiquetas, { contaId }),
    notas: (contaId, leadId) => chamar(CANAIS.crm.notas, { contaId, leadId }),
    mover: (contaId, leadId, colunaId) => chamar(CANAIS.crm.mover, { contaId, leadId, colunaId }),
    etiquetar: (contaId, leadId, etiqueta, remover) =>
      chamar(CANAIS.crm.etiquetar, { contaId, leadId, etiqueta, remover }),
    adicionarNota: (contaId, leadId, texto, titulo) =>
      chamar(CANAIS.crm.adicionarNota, { contaId, leadId, texto, titulo }),
    apagarNota: (contaId, leadId, notaId) => chamar(CANAIS.crm.apagarNota, { contaId, leadId, notaId }),
    ordenarColuna: (contaId, colunaId, leadIds) => chamar(CANAIS.crm.ordenarColuna, { contaId, colunaId, leadIds }),
  },
  preferencias: {
    obter: () => chamar(CANAIS.preferencias.obter),
    salvar: (dados) => chamar(CANAIS.preferencias.salvar, dados),
  },
  naoLidas: {
    obter: () => chamar(CANAIS.naoLidas.obter),
  },
  semResposta: {
    obter: () => chamar(CANAIS.semResposta.obter),
    abrir: (contaId, nome, telefone) => chamar(CANAIS.semResposta.abrir, { contaId, nome, telefone }),
  },
  lembretes: {
    listar: (contaId) => chamar(CANAIS.lembretes.listar, { contaId }),
    criar: (dados) => chamar(CANAIS.lembretes.criar, dados),
    concluir: (id) => chamar(CANAIS.lembretes.concluir, { id }),
    excluir: (id) => chamar(CANAIS.lembretes.excluir, { id }),
  },
  conversas: {
    abrirPorNumero: (dados) => chamar(CANAIS.conversas.abrirPorNumero, dados),
  },
  extrairGrupo: {
    situacao: (contaId) => chamar(CANAIS.extrairGrupo.situacao, { contaId }),
    extrair: (contaId) => chamar(CANAIS.extrairGrupo.extrair, { contaId }),
    adicionarAoCrm: (contaId, extracaoId, colunaId) =>
      chamar(CANAIS.extrairGrupo.adicionarAoCrm, { contaId, extracaoId, colunaId }),
    aoProgresso: (cb) => escutar<ProgressoExtracaoGrupo>(CANAIS.extrairGrupo.progresso, cb),
  },
  eventos: {
    aoMudarEstado: (cb) => {
      const ouvinte = (_evento: IpcRendererEvent, estado: EstadoPainel): void => cb(estado);
      ipcRenderer.on(CANAIS.painel.estadoMudou, ouvinte);
      return () => {
        ipcRenderer.removeListener(CANAIS.painel.estadoMudou, ouvinte);
      };
    },
    aoMudarLayout: (cb) => {
      const ouvinte = (_evento: IpcRendererEvent, estado: EstadoLayoutPainel): void => cb(estado);
      ipcRenderer.on(CANAIS.painel.layoutMudou, ouvinte);
      return () => {
        ipcRenderer.removeListener(CANAIS.painel.layoutMudou, ouvinte);
      };
    },
    aoCapturarAudio: (cb) => {
      const ouvinte = (_evento: IpcRendererEvent, captura: CapturaAudio): void => cb(captura);
      ipcRenderer.on(CANAIS.audios.capturado, ouvinte);
      return () => {
        ipcRenderer.removeListener(CANAIS.audios.capturado, ouvinte);
      };
    },
    aoMudarNotas: (cb) => {
      const ouvinte = (_evento: IpcRendererEvent, aviso: AvisoNotaMudou): void => cb(aviso);
      ipcRenderer.on(CANAIS.notas.mudou, ouvinte);
      return () => {
        ipcRenderer.removeListener(CANAIS.notas.mudou, ouvinte);
      };
    },
    aoPedirAcaoCrm: (cb) => {
      const ouvinte = (_evento: IpcRendererEvent, pedido: PedidoMenuCrm): void => cb(pedido);
      ipcRenderer.on(CANAIS.crm.pedidoDoMenu, ouvinte);
      return () => {
        ipcRenderer.removeListener(CANAIS.crm.pedidoDoMenu, ouvinte);
      };
    },
    aoPedirContatoSemLead: (cb) => {
      const ouvinte = (_evento: IpcRendererEvent, pedido: PedidoContatoSemLead): void => cb(pedido);
      ipcRenderer.on(CANAIS.crm.contatoSemLead, ouvinte);
      return () => {
        ipcRenderer.removeListener(CANAIS.crm.contatoSemLead, ouvinte);
      };
    },
    aoMudarSituacaoCrm: (cb) => {
      const ouvinte = (): void => cb();
      ipcRenderer.on(CANAIS.crm.situacaoMudou, ouvinte);
      return () => {
        ipcRenderer.removeListener(CANAIS.crm.situacaoMudou, ouvinte);
      };
    },
    aoPedirProjetoCrm: (cb) => {
      const ouvinte = (_evento: IpcRendererEvent, pedido: PedidoProjetoCrm): void => cb(pedido);
      ipcRenderer.on(CANAIS.crm.projetoNecessario, ouvinte);
      return () => {
        ipcRenderer.removeListener(CANAIS.crm.projetoNecessario, ouvinte);
      };
    },
    aoMudarNaoLidas: (cb) => {
      const ouvinte = (_evento: IpcRendererEvent, estado: EstadoNaoLidas): void => cb(estado);
      ipcRenderer.on(CANAIS.naoLidas.mudou, ouvinte);
      return () => {
        ipcRenderer.removeListener(CANAIS.naoLidas.mudou, ouvinte);
      };
    },
    aoMudarSemResposta: (cb) => {
      const ouvinte = (_evento: IpcRendererEvent, estado: EstadoSemResposta): void => cb(estado);
      ipcRenderer.on(CANAIS.semResposta.mudou, ouvinte);
      return () => {
        ipcRenderer.removeListener(CANAIS.semResposta.mudou, ouvinte);
      };
    },
    aoMudarPreferencias: (cb) => {
      const ouvinte = (_evento: IpcRendererEvent, preferencias: Preferencias): void => cb(preferencias);
      ipcRenderer.on(CANAIS.preferencias.mudou, ouvinte);
      return () => {
        ipcRenderer.removeListener(CANAIS.preferencias.mudou, ouvinte);
      };
    },
    aoPedirLembrete: (cb) => {
      const ouvinte = (_evento: IpcRendererEvent, pedido?: PedidoLembrete | null): void => cb(pedido ?? null);
      ipcRenderer.on(CANAIS.lembretes.pedidoMenu, ouvinte);
      return () => {
        ipcRenderer.removeListener(CANAIS.lembretes.pedidoMenu, ouvinte);
      };
    },
    aoAbrirNotas: (cb) => {
      const ouvinte = (): void => cb();
      ipcRenderer.on(CANAIS.notas.abrir, ouvinte);
      return () => {
        ipcRenderer.removeListener(CANAIS.notas.abrir, ouvinte);
      };
    },
    aoPedirConfiguracoes: (cb) => {
      const ouvinte = (): void => cb();
      ipcRenderer.on(CANAIS.painel.pedidoConfiguracoes, ouvinte);
      return () => {
        ipcRenderer.removeListener(CANAIS.painel.pedidoConfiguracoes, ouvinte);
      };
    },
    aoPedirNovaConta: (cb) => {
      const ouvinte = (): void => cb();
      ipcRenderer.on(CANAIS.painel.pedidoNovaConta, ouvinte);
      return () => {
        ipcRenderer.removeListener(CANAIS.painel.pedidoNovaConta, ouvinte);
      };
    },
    aoPedirRespostas: (cb) => {
      const ouvinte = (): void => cb();
      ipcRenderer.on(CANAIS.painel.pedidoRespostas, ouvinte);
      return () => {
        ipcRenderer.removeListener(CANAIS.painel.pedidoRespostas, ouvinte);
      };
    },
  },
};

contextBridge.exposeInMainWorld('arthenaZap', api);

const apiInsta: ApiInsta & { abas: ApiAbas } = {
  app: {
    info: () => chamar(CANAIS_INSTA.app.info)
  },
  painel: {
    estado: () => chamar(CANAIS_INSTA.painel.estado),
    recolher: (recolhido) => chamar(CANAIS_INSTA.painel.recolher, { recolhido }),
    abrirNovaConta: () => chamar(CANAIS_INSTA.painel.abrirNovaConta),
    abrirGerenciarContas: () => chamar(CANAIS_INSTA.painel.abrirGerenciarContas)
  },
  contas: {
    criar: (dados) => chamar(CANAIS_INSTA.contas.criar, dados),
    ativar: (id) => chamar(CANAIS_INSTA.contas.ativar, { id }),
    renomear: (id, nome) => chamar(CANAIS_INSTA.contas.renomear, { id, nome }),
    escolherArquivoFoto: () => chamar(CANAIS_INSTA.contas.escolherArquivoFoto),
    definirFotoPersonalizada: (id, dataUrl) => chamar(CANAIS_INSTA.contas.definirFotoPersonalizada, { id, dataUrl }),
    limparCache: (id) => chamar(CANAIS_INSTA.contas.limparCache, { id }),
    recarregar: (id) => chamar(CANAIS_INSTA.contas.recarregar, { id }),
    remover: (id) => chamar(CANAIS_INSTA.contas.remover, { id })
  },
  seguidores: {
    resumo: (contaId) => chamar(CANAIS_INSTA.seguidores.resumo, { contaId }),
    sincronizar: (contaId) => chamar(CANAIS_INSTA.seguidores.sincronizar, { contaId }),
    cancelar: (contaId) => chamar(CANAIS_INSTA.seguidores.cancelar, { contaId }),
    listar: (contaId, lista, busca) => chamar(CANAIS_INSTA.seguidores.listar, { contaId, lista, busca }),
    exportarCsv: (contaId, lista, busca) => chamar(CANAIS_INSTA.seguidores.exportarCsv, { contaId, lista, busca }),
    extrairListaAberta: (contaId) => chamar(CANAIS_INSTA.seguidores.extrairListaAberta, { contaId }),
    abrirPerfil: (contaId, usuario) => chamar(CANAIS_INSTA.seguidores.abrirPerfil, { contaId, usuario })
  },
  baixar: {
    doAberto: (contaId) => chamar(CANAIS_INSTA.baixar.doAberto, { contaId }),
    paraStory: (contaId) => chamar(CANAIS_INSTA.baixar.paraStory, { contaId }),
    doLink: (contaId, link) => chamar(CANAIS_INSTA.baixar.doLink, { contaId, link }),
    historico: (contaId) => chamar(CANAIS_INSTA.baixar.historico, { contaId }),
    abrirPasta: (contaId) => chamar(CANAIS_INSTA.baixar.abrirPasta, { contaId }),
    abrirArquivo: (caminho) => chamar(CANAIS_INSTA.baixar.abrirArquivo, { caminho })
  },
  publicar: {
    escolherArquivos: (tipo: TipoPublicacao) => chamar(CANAIS_INSTA.publicar.escolherArquivos, { tipo }),
    listarModelos: (contaId) => chamar(CANAIS_INSTA.publicar.listarModelos, { contaId }),
    salvarModelo: (contaId, modelo) => chamar(CANAIS_INSTA.publicar.salvarModelo, { contaId, modelo }),
    excluirModelo: (contaId, id) => chamar(CANAIS_INSTA.publicar.excluirModelo, { contaId, id }),
    executar: (pedido) => chamar(CANAIS_INSTA.publicar.executar, pedido),
    agendar: (pedido, quando) => chamar(CANAIS_INSTA.publicar.agendar, { ...pedido, quando }),
    listarAgendamentos: (contaId) => chamar(CANAIS_INSTA.publicar.listarAgendamentos, { contaId }),
    cancelarAgendamento: (contaId, id) => chamar(CANAIS_INSTA.publicar.cancelarAgendamento, { contaId, id }),
    listarPublicacoes: (contaId) => chamar(CANAIS_INSTA.publicar.listarPublicacoes, { contaId }),
    confirmarPublicacao: (contaId, id, publicou) => chamar(CANAIS_INSTA.publicar.confirmarPublicacao, { contaId, id, publicou }),
    copiarTexto: (texto) => chamar(CANAIS_INSTA.publicar.copiarTexto, { texto })
  },
  diagnostico: {
    testarConexao: () => chamar(CANAIS_INSTA.diagnostico.conexao)
  },
  preferencias: {
    obter: () => chamar(CANAIS_INSTA.preferencias.obter),
    salvar: (parcial) => chamar(CANAIS_INSTA.preferencias.salvar, { parcial }),
    escolherPastaDownloads: () => chamar(CANAIS_INSTA.preferencias.escolherPastaDownloads)
  },
  abas: {
    estado: () => chamar(CANAIS_INSTA.abas.estado),
    ativar: (id) => chamar(CANAIS_INSTA.abas.ativar, { id }),
    fechar: (id) => chamar(CANAIS_INSTA.abas.fechar, { id }),
    nova: () => chamar(CANAIS_INSTA.abas.nova),
    novaCelular: () => chamar(CANAIS_INSTA.abas.novaCelular),
    voltar: () => chamar(CANAIS_INSTA.abas.voltar),
    avancar: () => chamar(CANAIS_INSTA.abas.avancar),
    aoMudarEstado: (ouvinte) => escutar<EstadoAbas>(CANAIS_INSTA.abas.estadoMudou, ouvinte)
  },
  eventos: {
    aoMudarEstado: (ouvinte) => escutar<EstadoInsta>(CANAIS_INSTA.painel.estadoMudou, ouvinte),
    aoProgresso: (ouvinte) => escutar<ProgressoSincronizacao>(CANAIS_INSTA.seguidores.progresso, ouvinte),
    aoPreferenciasMudarem: (ouvinte) => escutar<PreferenciasInsta>(CANAIS_INSTA.preferencias.mudou, ouvinte),
    aoPedirNovaConta: (ouvinte) => escutar<null>(CANAIS_INSTA.painel.pedidoNovaConta, () => ouvinte()),
    aoPedirGerenciarContas: (ouvinte) => escutar<null>(CANAIS_INSTA.painel.pedidoGerenciarContas, () => ouvinte()),
    aoPedirAba: (ouvinte) => escutar<string>(CANAIS_INSTA.painel.pedidoAba, ouvinte),
    aoBaixar: (ouvinte) => escutar<RegistroDownload>(CANAIS_INSTA.baixar.concluido, ouvinte),
    aoMudarPublicacoes: (ouvinte) => escutar<{ contaId: string }>(CANAIS_INSTA.publicar.mudou, (dados) => ouvinte(dados.contaId)),
    aoProgressoPublicacao: (ouvinte) => escutar<ProgressoPublicacao>(CANAIS_INSTA.publicar.progresso, ouvinte)
  }
};

contextBridge.exposeInMainWorld('arthenaInsta', apiInsta);
