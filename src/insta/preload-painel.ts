import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { CANAIS_INSTA } from './nucleo/canais';
import type {
  ApiInsta,
  EstadoInsta,
  PreferenciasInsta,
  ProgressoPublicacao,
  ProgressoSincronizacao,
  RegistroDownload,
  TipoPublicacao
} from './nucleo/tipos';
import type { ApiAbas, EstadoAbas } from './nucleo/abas';

/** Envia um pedido ao processo principal. A resposta já vem no formato do contrato (Resultado). */
function chamar<T>(canal: string, ...argumentos: unknown[]): Promise<T> {
  return ipcRenderer.invoke(canal, ...argumentos) as Promise<T>;
}

/** Assina um evento do processo principal e devolve a função que cancela a assinatura. */
function escutar<T>(canal: string, ouvinte: (dados: T) => void): () => void {
  const tratador = (_evento: IpcRendererEvent, dados: T): void => ouvinte(dados);
  ipcRenderer.on(canal, tratador);
  return () => {
    ipcRenderer.removeListener(canal, tratador);
  };
}

/** API exposta ao painel como window.arthenaInsta. Cada método só repassa um canal de CANAIS_INSTA. */
const api: ApiInsta & { abas: ApiAbas } = {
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

contextBridge.exposeInMainWorld('arthenaInsta', api);
