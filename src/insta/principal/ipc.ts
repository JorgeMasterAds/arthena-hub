import { app, dialog, nativeImage, shell } from 'electron';
import { mkdir, stat } from 'node:fs/promises';
import { ErroApp } from '../../core/erros';
import { criarCanal } from '../../desktop/ipc-base';
import { dadosInvalidos, lerBooleano, lerObjeto, lerTexto, lerTextoOpcional } from '../../desktop/ipc-leitura';
import { escolherFotoDoArquivo } from '../../desktop/miniatura-foto';
import { apagarSessaoDaConta, limparCacheDaConta } from '../../desktop/contas-sessao';
import { CANAIS_INSTA } from '../nucleo/canais';
import type { ServicoBaixar } from '../nucleo/baixar-servico';
import type { ServicoSeguidores } from '../nucleo/seguidores-servico';
import type {
  ContaId,
  DadosNovaContaInsta,
  InfoAppInsta,
  PreferenciasInsta,
  ResultadoDiagnosticoConexao,
  TipoLista
} from '../nucleo/tipos';
import type { CaminhosInsta } from './caminhos';
import type { ServicoContasInsta } from './contas-servico';
import {
  aoMudarEstado,
  contaAtivaId,
  contaPorId,
  definirContaAtiva,
  definirRecolhido,
  estadoInsta,
  listarContasInsta,
  substituirContas
} from './estado';
import type { JanelasInsta } from './janelas';
import type { ServicoPreferenciasInsta } from './preferencias-servico';

const LISTAS: readonly TipoLista[] = [
  'nao-seguem-de-volta',
  'eu-nao-sigo-de-volta',
  'mutuos',
  'novos-seguidores',
  'deixaram-de-seguir',
  'historico-deixaram',
  'seguidores',
  'seguindo'
];

export interface DependenciasIpcInsta {
  caminhos: CaminhosInsta;
  janelas: () => JanelasInsta;
  servicoContas: ServicoContasInsta;
  servicoPreferencias: ServicoPreferenciasInsta;
  servicoBaixar: ServicoBaixar;
  servicoSeguidores: ServicoSeguidores;
  /** Pasta onde os downloads da conta ficam (cria se faltar). */
  pastaDeDownloads: (contaId: ContaId) => Promise<string>;
  /** Teste de conexão com o Instagram da conta (principal/diagnostico-conexao.ts). */
  testarConexao: (contaId: ContaId) => Promise<ResultadoDiagnosticoConexao>;
}

function garantirConta(id: string): ContaId {
  if (contaPorId(id) === null) throw new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
  return id;
}

function lerContaId(entrada: unknown): ContaId {
  return garantirConta(lerTexto(lerObjeto(entrada).id ?? lerObjeto(entrada).contaId));
}

function lerLista(valor: unknown): TipoLista {
  const lista = LISTAS.find((item) => item === valor);
  if (lista === undefined) throw dadosInvalidos();
  return lista;
}

function lerDadosNovaConta(entrada: unknown): DadosNovaContaInsta | undefined {
  if (entrada === undefined || entrada === null) return undefined;
  const dados = lerObjeto(entrada);
  return {
    nome: lerTextoOpcional(dados.nome),
    fotoPersonalizada: lerTextoOpcional(dados.fotoPersonalizada)
  };
}

function nomePlataforma(): InfoAppInsta['plataforma'] {
  if (process.platform === 'win32') return 'Windows';
  if (process.platform === 'darwin') return 'macOS';
  return 'Linux';
}

/**
 * Inicia uma tarefa longa e responde logo. Se ela falhar na largada (ex.: já existe uma leitura em andamento),
 * o erro volta ao painel; falhas depois disso chegam como evento de andamento.
 */
async function iniciarEmSegundoPlano(tarefa: Promise<unknown>): Promise<void> {
  const largada = Symbol('largada');
  const vencedora = await Promise.race([tarefa.then(() => 'fim' as const), new Promise<typeof largada>((r) => setTimeout(() => r(largada), 80))]);
  if (vencedora !== largada) return;
  tarefa.catch(() => undefined);
}

/** Registra todos os canais de pedido do painel. Só as telas do painel (painel e faixa) podem chamá-los. */
export function registrarIpcInsta(deps: DependenciasIpcInsta): void {
  const canal = criarCanal((id) => deps.janelas().ehVistaDoPainel(id));
  const estadoDepois = async <T>(tarefa: () => Promise<T>) => {
    await tarefa();
    substituirContas(await deps.servicoContas.listar());
    return estadoInsta();
  };

  function sincronizarVistas(): void {
    const janelas = deps.janelas();
    for (const conta of listarContasInsta()) {
      if (janelas.vistaDaConta(conta.id) === null) janelas.criarVistaDaConta(conta);
    }
  }

  function mostrarPainel(): void {
    const janelas = deps.janelas();
    if (estadoInsta().recolhido) {
      definirRecolhido(false);
      janelas.recolher(false);
    }
    janelas.focar();
  }

  canal(CANAIS_INSTA.app.info, async () => {
    const preferencias = deps.servicoPreferencias.obter();
    const info: InfoAppInsta = {
      nome: 'Arthena Hub',
      versao: app.getVersion(),
      plataforma: nomePlataforma(),
      pastaDownloads: preferencias.pastaDownloads ?? deps.caminhos.downloads
    };
    return info;
  });

  canal(CANAIS_INSTA.painel.estado, async () => estadoInsta());
  canal(CANAIS_INSTA.painel.recolher, async (entrada) => {
    const recolhido = lerBooleano(lerObjeto(entrada).recolhido);
    definirRecolhido(recolhido);
    deps.janelas().recolher(recolhido);
    return estadoInsta();
  });
  canal(CANAIS_INSTA.painel.abrirNovaConta, async () => {
    mostrarPainel();
    deps.janelas().enviarParaPainel(CANAIS_INSTA.painel.pedidoNovaConta, null);
  });
  canal(CANAIS_INSTA.painel.abrirGerenciarContas, async () => {
    mostrarPainel();
    deps.janelas().enviarParaPainel(CANAIS_INSTA.painel.pedidoGerenciarContas, null);
  });

  // ---------- Contas ----------
  canal(CANAIS_INSTA.contas.criar, async (entrada) => {
    const nova = await deps.servicoContas.criar(lerDadosNovaConta(entrada));
    substituirContas(await deps.servicoContas.listar());
    sincronizarVistas();
    definirContaAtiva(nova.id);
    deps.janelas().ativarConta(nova.id);
    return estadoInsta();
  });
  canal(CANAIS_INSTA.contas.ativar, async (entrada) => {
    const id = lerContaId(entrada);
    definirContaAtiva(id);
    deps.janelas().ativarConta(id);
    return estadoInsta();
  });
  canal(CANAIS_INSTA.contas.renomear, async (entrada) => {
    const dados = lerObjeto(entrada);
    const id = lerContaId(dados);
    return estadoDepois(() => deps.servicoContas.renomear(id, lerTexto(dados.nome)));
  });
  canal(CANAIS_INSTA.contas.escolherArquivoFoto, async () =>
    escolherFotoDoArquivo({
      escolherCaminho: async () => {
        const escolha = await dialog.showOpenDialog({
          title: 'Escolher foto da conta',
          properties: ['openFile'],
          filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg'] }]
        });
        return escolha.canceled || escolha.filePaths.length === 0 ? null : escolha.filePaths[0];
      },
      tamanhoDoArquivo: async (caminho) => (await stat(caminho)).size,
      lerImagem: (caminho) => nativeImage.createFromPath(caminho)
    })
  );
  canal(CANAIS_INSTA.contas.definirFotoPersonalizada, async (entrada) => {
    const dados = lerObjeto(entrada);
    const id = lerContaId(dados);
    const foto = dados.dataUrl === null ? null : lerTexto(dados.dataUrl);
    return estadoDepois(() => deps.servicoContas.definirFotoPersonalizada(id, foto));
  });
  canal(CANAIS_INSTA.contas.limparCache, async (entrada) => {
    const id = lerContaId(entrada);
    // Fecha as abas extras antes de limpar: elas usam a mesma sessão da conta.
    deps.janelas().fecharAbasExtrasDaConta(id);
    return limparCacheDaConta(id);
  });
  canal(CANAIS_INSTA.contas.recarregar, async (entrada) => {
    deps.janelas().recarregarConta(lerContaId(entrada));
  });
  canal(CANAIS_INSTA.contas.remover, async (entrada) => {
    const id = lerContaId(entrada);
    // Para a leitura de seguidores dessa conta antes de apagar. O que ela tentar gravar depois é recusado.
    deps.servicoSeguidores.cancelar(id);
    deps.janelas().removerVistaDaConta(id);
    await apagarSessaoDaConta(id);
    await deps.servicoContas.remover(id);
    substituirContas(await deps.servicoContas.listar());
    sincronizarVistas();
    const primeira = listarContasInsta()[0]?.id ?? null;
    definirContaAtiva(primeira);
    deps.janelas().ativarConta(primeira);
    return estadoInsta();
  });

  // ---------- Seguidores ----------
  canal(CANAIS_INSTA.seguidores.resumo, async (entrada) => deps.servicoSeguidores.resumo(lerContaId(entrada)));
  canal(CANAIS_INSTA.seguidores.sincronizar, async (entrada) => {
    await iniciarEmSegundoPlano(deps.servicoSeguidores.sincronizar(lerContaId(entrada)));
  });
  canal(CANAIS_INSTA.seguidores.cancelar, async (entrada) => {
    deps.servicoSeguidores.cancelar(lerContaId(entrada));
  });
  canal(CANAIS_INSTA.seguidores.listar, async (entrada) => {
    const dados = lerObjeto(entrada);
    return deps.servicoSeguidores.listar(lerContaId(dados), lerLista(dados.lista), lerTextoOpcional(dados.busca));
  });
  canal(CANAIS_INSTA.seguidores.exportarCsv, async (entrada) => {
    const dados = lerObjeto(entrada);
    const caminho = await deps.servicoSeguidores.exportarCsv(lerContaId(dados), lerLista(dados.lista), lerTextoOpcional(dados.busca));
    shell.showItemInFolder(caminho);
    return caminho;
  });
  canal(CANAIS_INSTA.seguidores.extrairListaAberta, async (entrada) => {
    const resultado = await deps.servicoSeguidores.extrairListaAberta(lerContaId(entrada));
    shell.showItemInFolder(resultado.caminho);
    return resultado;
  });
  canal(CANAIS_INSTA.seguidores.abrirPerfil, async (entrada) => {
    const dados = lerObjeto(entrada);
    deps.janelas().abrirPerfilNaConta(lerContaId(dados), lerTexto(dados.usuario));
  });

  // ---------- Baixar ----------
  canal(CANAIS_INSTA.baixar.doAberto, async (entrada) => {
    const id = lerContaId(entrada);
    // Baixar lê a aba que está na tela (a principal, se a conta só tem uma).
    const vista = deps.janelas().vistaDaAbaAtiva(id);
    const registro = await deps.servicoBaixar.baixarDoUrlAberto(
      id,
      vista === null || vista.webContents.isDestroyed() ? null : vista.webContents.getURL()
    );
    deps.janelas().enviarParaPainel(CANAIS_INSTA.baixar.concluido, registro);
    return registro;
  });
  canal(CANAIS_INSTA.baixar.doLink, async (entrada) => {
    const dados = lerObjeto(entrada);
    const registro = await deps.servicoBaixar.baixarLink(lerContaId(dados), lerTexto(dados.link));
    deps.janelas().enviarParaPainel(CANAIS_INSTA.baixar.concluido, registro);
    return registro;
  });
  canal(CANAIS_INSTA.baixar.historico, async (entrada) => deps.servicoBaixar.historico(lerContaId(entrada)));
  canal(CANAIS_INSTA.baixar.abrirPasta, async (entrada) => {
    const pasta = await deps.pastaDeDownloads(lerContaId(entrada));
    await mkdir(pasta, { recursive: true });
    const erro = await shell.openPath(pasta);
    if (erro !== '') throw new ErroApp(`Não consegui abrir a pasta. Abra manualmente: ${pasta}`, 'PASTA_NAO_ABERTA');
  });
  canal(CANAIS_INSTA.baixar.abrirArquivo, async (entrada) => {
    const dados = lerObjeto(entrada);
    const caminho = lerTexto(dados.caminho);
    // Só abre arquivos que o próprio app baixou (estão no histórico de alguma conta).
    for (const conta of listarContasInsta()) {
      const historico = await deps.servicoBaixar.historico(conta.id);
      if (historico.some((registro) => registro.arquivos.includes(caminho))) {
        const erro = await shell.openPath(caminho);
        if (erro !== '') throw new ErroApp('Não consegui abrir o arquivo. Ele pode ter sido movido ou apagado.', 'ARQUIVO_NAO_ABERTO');
        return;
      }
    }
    throw new ErroApp('Esse arquivo não está no histórico de downloads.', 'ARQUIVO_DESCONHECIDO');
  });

  // ---------- Diagnóstico ----------
  canal(CANAIS_INSTA.diagnostico.conexao, async () => {
    const contaId = contaAtivaId();
    if (contaId === null) throw new ErroApp('Crie uma conta antes de testar a conexão.', 'CONTA_NAO_ENCONTRADA');
    return deps.testarConexao(contaId);
  });

  // ---------- Preferências ----------
  canal(CANAIS_INSTA.preferencias.obter, async () => deps.servicoPreferencias.obter());
  canal(CANAIS_INSTA.preferencias.salvar, async (entrada) => {
    const parcial = lerObjeto(entrada).parcial;
    return deps.servicoPreferencias.salvar(lerObjeto(parcial) as Partial<PreferenciasInsta>);
  });
  canal(CANAIS_INSTA.preferencias.escolherPastaDownloads, async () => {
    const escolha = await dialog.showOpenDialog({
      title: 'Escolher a pasta dos downloads',
      properties: ['openDirectory', 'createDirectory']
    });
    return escolha.canceled || escolha.filePaths.length === 0 ? null : escolha.filePaths[0];
  });

  // O painel é avisado de toda mudança de estado.
  aoMudarEstado((estado) => deps.janelas().enviarParaPainel(CANAIS_INSTA.painel.estadoMudou, estado));
  deps.servicoPreferencias.aoMudar((preferencias) =>
    deps.janelas().enviarParaPainel(CANAIS_INSTA.preferencias.mudou, preferencias)
  );
}
