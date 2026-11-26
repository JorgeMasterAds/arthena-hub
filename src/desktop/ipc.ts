import { app, dialog, nativeImage, shell } from 'electron';
import { mkdir, stat } from 'node:fs/promises';
import { CANAIS } from '../core/canais';
import { corValida, plataformaValida } from '../core/contas';
import { ErroApp } from '../core/erros';
import { AUTOR_APP, INSTAGRAM_AUTOR, NOME_APP } from '../core/marca';
import type {
  ContaId,
  CorConta,
  DadosNovaConta,
  RespostaPronta
} from '../core/tipos';
import type { ServicoAudios } from './audios-servico';
import type { Caminhos } from './caminhos';
import type { ServicoConfiguracoes } from './configuracoes';
import { apagarSessaoDaConta, limparCacheDaConta } from './contas-sessao';
import type { ServicoContas } from './contas-servico';
import type { ServicoCrm } from './crm-servico';
import { escolherFotoDoArquivo } from './miniatura-foto';
import {
  contaAtivaId,
  definirContaAtiva,
  definirRecolhido,
  estadoPainel,
  nomeDaConta,
  removerEstadoDaConta,
  substituirContas
} from './estado';
import {
  criarCanal,
  garantirConta,
  lerBooleano,
  lerObjeto,
  lerTexto,
  lerTextoOpcional,
  lerTextoOuNulo
} from './ipc-base';
import { registrarIpcExtrairGrupo } from './ipc-extrair-grupo';
import { registrarIpcRespostas } from './ipc-respostas';
import type { Janelas } from './janelas';
import { contatoDaNota } from './notas-contato';
import type { ServicoNotas } from './notas-servico';
import type { PonteWhatsApp } from './ponte-whatsapp';
import type { ServicoRespostas } from './respostas-servico';

export interface DependenciasIpc {
  caminhos: Caminhos;
  janelas: () => Janelas;
  ponte: PonteWhatsApp;
  servicoContas: ServicoContas;
  servicoNotas: ServicoNotas;
  servicoRespostas: ServicoRespostas;
  /** Insere a resposta na caixa da conta, com as variáveis trocadas, e conta o uso. Devolve se o nome do contato foi lido. */
  inserirResposta: (contaId: ContaId, resposta: RespostaPronta) => Promise<{ nomeLido: boolean }>;
  servicoAudios: ServicoAudios;
  servicoConfiguracoes: ServicoConfiguracoes;
  abrirSobre: () => void;
  remetenteAutorizado: (webContentsId: number) => boolean;
  /** Antes de remover a conta: para leituras em andamento dela (seguidores do Instagram, por exemplo). */
  aoRemoverConta?: (contaId: ContaId) => void;
  /** CRM do Nexus, para o passo do Kanban de "Extrair leads do grupo". Opcional: sem ele, esse passo avisa que o CRM não está ligado. */
  servicoCrm?: ServicoCrm;
}

const URL_INSTAGRAM = 'https://www.instagram.com/jorgemaster.ads/';

function erroPastaNaoAberta(caminho: string): ErroApp {
  return new ErroApp(`Não consegui abrir a pasta. Abra manualmente: ${caminho}`, 'PASTA_NAO_ABERTA');
}

function lerCor(valor: unknown): CorConta {
  if (!corValida(valor)) {
    throw new ErroApp('Cor de conta desconhecida.', 'COR_INVALIDA');
  }
  return valor;
}

/** Dados do número novo que o painel envia. Sem entrada, o app decide o nome e a cor. */
function lerDadosNovaConta(entrada: unknown): DadosNovaConta | undefined {
  if (entrada === undefined) {
    return undefined;
  }
  const dados = lerObjeto(entrada);
  return {
    nome: lerTextoOpcional(dados.nome),
    plataforma: plataformaValida(dados.plataforma) ? dados.plataforma : 'whatsapp',
    usuario: lerTextoOpcional(dados.usuario),
  };
}

function nomePlataforma(): 'Windows' | 'macOS' | 'Linux' {
  if (process.platform === 'win32') {
    return 'Windows';
  }
  if (process.platform === 'darwin') {
    return 'macOS';
  }
  return 'Linux';
}

/**
 * Seletor da foto escolhida no computador. Só PNG e JPG: é o que o Electron decodifica. Devolve a foto reduzida
 * (96x96), ou null se o usuário cancelar. O tamanho do arquivo é conferido antes de abrir a imagem.
 */
function escolherFotoNoComputador(): Promise<string | null> {
  return escolherFotoDoArquivo({
    escolherCaminho: async () => {
      const escolha = await dialog.showOpenDialog({
        title: 'Escolher foto do número',
        properties: ['openFile'],
        filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg'] }],
      });
      return escolha.canceled || escolha.filePaths.length === 0 ? null : escolha.filePaths[0];
    },
    tamanhoDoArquivo: async (caminho) => (await stat(caminho)).size,
    lerImagem: (caminho) => nativeImage.createFromPath(caminho),
  });
}

export function registrarIpc(dependencias: DependenciasIpc): void {
  const {
    caminhos,
    janelas,
    ponte,
    servicoContas,
    servicoNotas,
    servicoRespostas,
    inserirResposta,
    servicoAudios,
    servicoConfiguracoes,
    abrirSobre,
    remetenteAutorizado,
    aoRemoverConta
  } = dependencias;

  const canal = criarCanal(remetenteAutorizado);

  // Aplicativo e painel.
  canal(CANAIS.app.info, async () => ({
    nome: NOME_APP,
    versao: app.getVersion(),
    autor: AUTOR_APP,
    instagram: INSTAGRAM_AUTOR,
    plataforma: nomePlataforma()
  }));
  canal(CANAIS.app.abrirSobre, async () => {
    abrirSobre();
  });
  canal(CANAIS.app.abrirInstagram, async () => {
    await shell.openExternal(URL_INSTAGRAM);
  });

  canal(CANAIS.painel.estado, async () => estadoPainel());
  canal(CANAIS.painel.recolher, async (entrada) => {
    const recolhido = lerBooleano(lerObjeto(entrada).recolhido);
    definirRecolhido(recolhido);
    janelas().recolher(recolhido);
    return estadoPainel();
  });
  // Layout responsivo: o painel lê o modo e a gaveta; a gaveta abre e fecha nos modos vertical e celular.
  canal(CANAIS.painel.layout, async () => janelas().estadoLayout());
  canal(CANAIS.painel.gaveta, async (entrada) => {
    janelas().gaveta(lerBooleano(lerObjeto(entrada).aberta));
    return janelas().estadoLayout();
  });
  // Engrenagem da faixa de contas: abre a tela de configurações dentro do painel. Se o painel estiver recolhido,
  // expande antes, porque a tela de configurações fica no painel. definirRecolhido já avisa o painel do novo estado.
  canal(CANAIS.painel.abrirConfiguracoes, async () => {
    if (estadoPainel().recolhido) {
      definirRecolhido(false);
      janelas().recolher(false);
    }
    janelas().enviarParaPainel(CANAIS.painel.pedidoConfiguracoes, null);
  });
  // "+" da faixa de contas e Conectar número: o painel mostra o diálogo de número novo (expande se estiver recolhido).
  canal(CANAIS.painel.abrirNovaConta, async () => {
    if (estadoPainel().recolhido) {
      definirRecolhido(false);
      janelas().recolher(false);
    }
    janelas().enviarParaPainel(CANAIS.painel.pedidoNovaConta, null);
  });

  // Contas (números conectados).
  canal(CANAIS.contas.criar, async (entrada) => {
    const conta = await servicoContas.criar(lerDadosNovaConta(entrada));
    substituirContas(await servicoContas.listar());
    janelas().criarVistaDaConta(conta);
    definirContaAtiva(conta.id);
    janelas().ativarConta(conta.id);
    return estadoPainel();
  });
  canal(CANAIS.contas.ativar, async (entrada) => {
    const id = lerTexto(lerObjeto(entrada).id);
    garantirConta(id);
    definirContaAtiva(id);
    janelas().ativarConta(id);
    return estadoPainel();
  });
  canal(CANAIS.contas.renomear, async (entrada) => {
    const dados = lerObjeto(entrada);
    await servicoContas.renomear(lerTexto(dados.id), lerTexto(dados.nome));
    substituirContas(await servicoContas.listar());
    return estadoPainel();
  });
  canal(CANAIS.contas.mudarCor, async (entrada) => {
    const dados = lerObjeto(entrada);
    await servicoContas.mudarCor(lerTexto(dados.id), lerCor(dados.cor));
    substituirContas(await servicoContas.listar());
    return estadoPainel();
  });
  canal(CANAIS.contas.limparCache, async (entrada) => {
    const id = lerTexto(lerObjeto(entrada).id);
    garantirConta(id);
    await limparCacheDaConta(id);
  });
  canal(CANAIS.contas.reconectar, async (entrada) => {
    const id = lerTexto(lerObjeto(entrada).id);
    garantirConta(id);
    janelas().recarregarConta(id);
  });
  canal(CANAIS.contas.remover, async (entrada) => {
    const id = lerTexto(lerObjeto(entrada).id);
    garantirConta(id);
    const eraAtiva = contaAtivaId() === id;
    aoRemoverConta?.(id);
    await janelas().removerVistaDaConta(id);
    await apagarSessaoDaConta(id);
    await servicoContas.remover(id);
    const restantes = await servicoContas.listar();
    substituirContas(restantes);
    removerEstadoDaConta(id);
    if (eraAtiva) {
      const proxima = restantes.at(0)?.id ?? null;
      definirContaAtiva(proxima);
      janelas().ativarConta(proxima);
    }
    return estadoPainel();
  });

  // Foto escolhida pelo usuário: o seletor abre pela janela que pediu (painel ou menu do número) e devolve a foto reduzida.
  canal(CANAIS.contas.escolherArquivoFoto, async () => janelas().aguardarEscolhaDeArquivo(escolherFotoNoComputador));
  canal(CANAIS.contas.definirFotoPersonalizada, async (entrada) => {
    const dados = lerObjeto(entrada);
    const id = lerTexto(dados.id);
    garantirConta(id);
    const dataUrl = dados.dataUrl === null ? null : lerTexto(dados.dataUrl);
    await servicoContas.definirFotoPersonalizada(id, dataUrl);
    substituirContas(await servicoContas.listar());
    return estadoPainel();
  });

  // Notas por contato.
  canal(CANAIS.notas.listar, async (entrada) => servicoNotas.listar(lerTexto(lerObjeto(entrada).contaId)));
  canal(CANAIS.notas.obter, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servicoNotas.obter(lerTexto(dados.contaId), lerTexto(dados.contato), lerTextoOuNulo(dados.telefone));
  });
  canal(CANAIS.notas.salvar, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servicoNotas.salvar(
      lerTexto(dados.contaId),
      lerTexto(dados.contato),
      lerTexto(dados.texto),
      lerTextoOuNulo(dados.telefone)
    );
  });
  // Telefone do contato aberto: a aba Notas usa como chave preferida da nota.
  canal(CANAIS.notas.contatoAberto, async (entrada) => {
    const contaId = lerTexto(lerObjeto(entrada).contaId);
    garantirConta(contaId);
    const aberto = estadoPainel().contatoPorConta[contaId] ?? null;
    if (aberto === null) {
      return { contato: null, telefone: null };
    }
    return contatoDaNota(ponte, contaId, aberto);
  });

  // Respostas prontas: a inserção de resposta usa a conta ativa, as variáveis e o uso; o texto livre não usa nada disso.
  registrarIpcRespostas(canal, {
    servico: servicoRespostas,
    contaAtiva: contaAtivaId,
    inserirResposta,
    inserirTextoLivre: (contaId, texto) => ponte.inserirTexto(contaId, texto)
  });

  // Extrair leads do grupo aberto: leitura da página, CSV pelo diálogo de salvar e Kanban do Nexus, se o usuário pedir.
  registrarIpcExtrairGrupo(canal, { janelas, ponte, crm: dependencias.servicoCrm ?? null });

  // Áudios capturados.
  canal(CANAIS.audios.listar, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servicoAudios.listar(lerTexto(dados.contaId), lerTextoOuNulo(dados.contato));
  });
  canal(CANAIS.audios.salvar, async (entrada) => {
    const dados = lerObjeto(entrada);
    const contaId = lerTexto(dados.contaId);
    return servicoAudios.salvar(contaId, lerTexto(dados.id), nomeDaConta(contaId) ?? contaId);
  });
  canal(CANAIS.audios.abrirPasta, async (entrada) => {
    const dados = lerObjeto(entrada);
    const contaId = lerTexto(dados.contaId);
    const caminho = await servicoAudios.abrirPasta(
      contaId,
      lerTextoOuNulo(dados.contato),
      nomeDaConta(contaId) ?? contaId
    );
    const erro = await shell.openPath(caminho);
    if (erro !== '') {
      throw erroPastaNaoAberta(caminho);
    }
    return caminho;
  });
  // Configurações.
  canal(CANAIS.configuracoes.obter, async () => servicoConfiguracoes.obterApi());
  canal(CANAIS.configuracoes.abrirPastaAudios, async () => {
    await mkdir(caminhos.audios, { recursive: true });
    const erro = await shell.openPath(caminhos.audios);
    if (erro !== '') {
      throw erroPastaNaoAberta(caminhos.audios);
    }
    return caminhos.audios;
  });
}
