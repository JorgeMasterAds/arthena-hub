import { app, ipcMain, Menu, Notification, nativeImage, session } from 'electron';
import type { IpcMainInvokeEvent, Session } from 'electron';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ErroApp } from '../../core/erros';
import { lerContagemDoTitulo, descreverNaoLidas, gerarPngDoNumero } from '../../desktop/nao-lidas';
import { lerJson, alterarJson } from '../../desktop/armazenamento';
import { criarCanal } from '../../desktop/ipc-base';
import { lerObjeto, lerTexto } from '../../desktop/ipc-leitura';
import { criarServicoBaixar, LIMITE_HISTORICO } from '../nucleo/baixar-servico';
import { CANAIS_INSTA } from '../nucleo/canais';
import { DICA_LIMITE_ABAS } from '../nucleo/abas';
import { deveLerPerfilAgora, ehPaginaDoPerfilDaConta, idDaContaPeloCookie, type MotivoDaLeituraDoPerfil } from '../nucleo/perfil';
import { criarServicoSeguidores } from '../nucleo/seguidores-servico';
import type { ContaId, RegistroDownload, SnapshotSeguidores } from '../nucleo/tipos';
import { definirCaminhos, nomeParaPasta, pastaDaContaInsta } from './caminhos';
import { criarServicoContasInsta, type ServicoContasInsta } from './contas-servico';
import { definirPastaDeDados } from './diagnostico';
import { registrarDiagnosticoDaBarra } from './diagnostico-player';
import { criarEsperaInstagram } from './espera-instagram';
import { testarConexaoComInstagram } from './diagnostico-conexao';
import {
  contaAtivaId,
  contaPorId,
  definirContaAtiva,
  definirNaoLidas,
  iniciarEstado,
  listarContasInsta,
  naoLidasDa,
  estadoInsta,
  substituirContas,
  totalNaoLidas
} from './estado';
import { criarJanelasInsta, type JanelasInsta } from './janelas';
import { registrarIpcInsta } from './ipc';
import { criarServicoPreferenciasInsta } from './preferencias-servico';
import { baixarArquivoDaConta, clienteDaConta, cookiesDaConta, definirAcessoAsContas, lerPerfilDaPagina, miniaturaDaFotoDoPerfil, obterMidiaDaPagina } from './sessao-instagram';
import { criarLeitorDaPagina } from './seguidores-pagina';
import { particaoDaConta } from '../../core/contas';
import { limparCacheDaConta } from '../../desktop/contas-sessao';

/** Pastas do app. É a primeira operação: define a pasta de dados do Electron antes de qualquer outra coisa. */
const caminhos = definirCaminhos(app);
definirPastaDeDados(caminhos.dados);

/** Teto do CSS que a página pode pedir para inserir na vista (o do player tem poucos KB). */
const LIMITE_CSS_PAGINA_BYTES = 50 * 1024;

let janelasAtivas: JanelasInsta | null = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    janelasAtivas?.focar();
  });
  app.on('window-all-closed', () => {
    app.quit();
  });
  void app.whenReady().then(() => {
    // O painel não usa a barra de menu padrão: sem o menu, o tamanho das vistas bate com a janela.
    Menu.setApplicationMenu(null);
    return iniciar();
  });
}

function codigoDoErro(erro: unknown): string {
  if (erro instanceof ErroApp) return erro.codigo;
  return erro instanceof Error ? erro.name : 'desconhecido';
}

async function iniciar(): Promise<void> {
  try {
    // Logada não vai para o contas.json: é memória do processo, lida do cookie ds_user_id ao iniciar e a cada carregamento.
    const logadas = new Set<ContaId>();
    const servicoContasBase = criarServicoContasInsta(caminhos);
    const servicoContas: ServicoContasInsta = {
      ...servicoContasBase,
      async listar() {
        const lidas = await servicoContasBase.listar();
        return lidas.map((conta) => ({ ...conta, logada: logadas.has(conta.id) }));
      }
    };
    const servicoPreferencias = criarServicoPreferenciasInsta(caminhos);
    await servicoPreferencias.carregar();
    const contas = await servicoContas.listar();
    for (const conta of contas) {
      try {
        if (idDaContaPeloCookie(await cookiesDaConta(conta.id)) !== null) logadas.add(conta.id);
      } catch {
        // Cookie que não dá para ler: a conta fica como não logada até a próxima página confirmar.
      }
    }
    iniciarEstado(await servicoContas.listar(), contas[0]?.id ?? null);
    // Login do Instagram: o Chromium grava cookies e armazenamento aos poucos. Gravar a cada 30 s e ao fechar evita
    // perder o login num fechamento brusco ou numa atualização do app.
    let sessoesParaSalvar: Session[] = [];
    const salvarSessoesDasContas = async (): Promise<void> => {
      try {
        sessoesParaSalvar = (await servicoContas.listar()).map((conta) => session.fromPartition(particaoDaConta(conta.id)));
        for (const sessaoDaConta of sessoesParaSalvar) {
          sessaoDaConta.flushStorageData();
          await sessaoDaConta.cookies.flushStore();
        }
      } catch {
        // Falha ao gravar não derruba o app: a próxima rodada tenta de novo.
      }
    };
    const relogioDeSessoes = setInterval(() => void salvarSessoesDasContas(), 30000);
    void salvarSessoesDasContas();
    app.on('before-quit', () => {
      clearInterval(relogioDeSessoes);
      clearInterval(relogioDoPerfil);
      for (const sessaoDaConta of sessoesParaSalvar) {
        sessaoDaConta.flushStorageData();
        void sessaoDaConta.cookies.flushStore();
      }
    });

    const urlInstagram = process.env.ARTHENA_INSTA_URL?.trim() || 'https://www.instagram.com/';
    const urlPainel = process.env.ELECTRON_RENDERER_URL ?? null;
    const arquivoIcone = join(__dirname, '../../build/insta/icone.png');
    const caminhoIcone = existsSync(arquivoIcone) ? arquivoIcone : null;
    let janelas: JanelasInsta;

    // ---------- Download ----------
    async function pastaDeDownloads(contaId: ContaId): Promise<string> {
      const conta = contaPorId(contaId);
      const base = servicoPreferencias.obter().pastaDownloads ?? caminhos.downloads;
      return join(base, nomeParaPasta(conta?.usuario ?? conta?.nome ?? 'conta'));
    }
    const arquivoHistorico = (contaId: ContaId): string => join(pastaDaContaInsta(caminhos, contaId), 'downloads.json');
    const servicoBaixar = criarServicoBaixar({
      cliente: clienteDaConta,
      gravarArquivo: (url, caminho, contaId) => baixarArquivoDaConta(contaId, url, caminho),
      pastaDaConta: async (contaId) => {
        const pasta = await pastaDeDownloads(contaId);
        await mkdir(pasta, { recursive: true });
        return pasta;
      },
      lerHistorico: (contaId) => lerJson<RegistroDownload[]>(arquivoHistorico(contaId), []),
      // Uma operação só, na fila do arquivo: dois downloads ao mesmo tempo não apagam o registro um do outro.
      acrescentarHistorico: (contaId, registro) =>
        alterarJson<RegistroDownload[]>(arquivoHistorico(contaId), [], (atual) => [registro, ...atual].slice(0, LIMITE_HISTORICO)),
      contaExiste: (contaId) => contaPorId(contaId) !== null,
      agora: () => new Date(),
      novoId: () => randomUUID(),
      juntar: (...partes) => join(...partes),
      obterMidiaDaPagina: (contaId) => obterMidiaDaPagina(contaId)
    });

    // ---------- Seguidores ----------
    // Espera do Instagram por conta (guardada em disco): toda chamada à conta confere antes de sair.
    const espera = criarEsperaInstagram(caminhos);
    const arquivoSeguidores = (contaId: ContaId): string => join(pastaDaContaInsta(caminhos, contaId), 'seguidores.json');
    const servicoSeguidores = criarServicoSeguidores({
      pagina: criarLeitorDaPagina(espera),
      espera,
      // O @ vem do contas.json (sem chamada à API do perfil). Sem ele, lê da barra lateral da página e guarda.
      usuarioGuardado: (contaId) => contaPorId(contaId)?.usuario ?? null,
      lerUsuarioDaPagina: async (contaId) => {
        await salvarPerfilDaPagina(contaId);
        return contaPorId(contaId)?.usuario ?? null;
      },
      lerSnapshots: (contaId) => lerJson<SnapshotSeguidores[]>(arquivoSeguidores(contaId), []),
      gravarSnapshots: async (contaId, lista) => {
        await alterarJson<SnapshotSeguidores[]>(arquivoSeguidores(contaId), [], () => lista);
      },
      // Pausa aleatória entre as duas listas (dentro da página, cada rodada já espera): leitura devagar.
      esperar: () => new Promise<void>((resolver) => setTimeout(resolver, 1200 + Math.random() * 1400)),
      agora: () => new Date(),
      emitirProgresso: (progresso) => janelas.enviarParaPainel(CANAIS_INSTA.seguidores.progresso, progresso),
      gravarTexto: async (nomeArquivo, conteudo) => {
        const arquivo = join(caminhos.exportacoes, nomeArquivo);
        await mkdir(dirname(arquivo), { recursive: true });
        await writeFile(arquivo, conteudo, 'utf8');
        return arquivo;
      },
      contaExiste: (contaId) => contaPorId(contaId) !== null,
      estaLogada: (contaId) => logadas.has(contaId),
      limitePorLeitura: 30_000
    });

    // ---------- Avisos (não lidas) ----------
    const avisos = new Set<Notification>();
    function atualizarIconeDaBarra(): void {
      const total = totalNaoLidas();
      if (process.platform === 'darwin') {
        app.setBadgeCount(total);
        return;
      }
      if (process.platform !== 'win32' || janelas.janela.isDestroyed()) return;
      if (total <= 0) {
        janelas.janela.setOverlayIcon(null, '');
        return;
      }
      janelas.janela.setOverlayIcon(nativeImage.createFromBuffer(gerarPngDoNumero(total)), descreverNaoLidas(total));
    }
    function notificar(contaId: ContaId): void {
      const conta = contaPorId(contaId);
      if (conta === null || !Notification.isSupported() || servicoPreferencias.obter().notificacoesDesligadas) return;
      const aviso = new Notification({ title: 'Arthena Hub', body: `Novidade na conta ${conta.nome}` });
      avisos.add(aviso);
      aviso.on('click', () => {
        if (janelas.vistaDaConta(contaId) === null) return;
        definirContaAtiva(contaId);
        janelas.ativarConta(contaId);
        janelas.focar();
      });
      aviso.on('close', () => avisos.delete(aviso));
      aviso.show();
    }

    // ---------- Perfil da conta (usuário e foto, lidos da sessão logada) ----------
    /** Intervalo mínimo entre duas leituras do perfil da mesma conta. */
    const ESPERA_DO_PERFIL_MS = 60_000;
    /** Falha de rede ou do Instagram: tenta de novo, a cada ESPERA_DO_PERFIL_MS, até este número de vezes. Sem laço. */
    const NOVAS_TENTATIVAS_DO_PERFIL = 3;
    const ultimaTentativaDoPerfil = new Map<ContaId, number>();
    const novasTentativasDoPerfil = new Map<ContaId, number>();
    const perfisEmLeitura = new Set<ContaId>();

    /** Guarda se a conta está logada. Quando muda, manda a lista nova ao painel. */
    async function marcarLogada(contaId: ContaId, logada: boolean): Promise<void> {
      if (logadas.has(contaId) === logada) return;
      if (logada) logadas.add(contaId);
      else logadas.delete(contaId);
      substituirContas(await servicoContas.listar());
    }

    /**
     * Confere o login (cookie ds_user_id) a cada chamada. Logada, lê usuário e foto da barra lateral quando
     * deveLerPerfilAgora manda: a cada 10 minutos com os dois guardados; a cada 1 minuto sem eles ou no próprio perfil.
     * Sem login não tenta de novo: o próximo carregamento da página (ou o relógio) confere.
     */
    async function detectarPerfil(contaId: ContaId, motivo: MotivoDaLeituraDoPerfil = 'pagina'): Promise<void> {
      const conta = contaPorId(contaId);
      if (conta === null) return;
      try {
        // O login é conferido sempre, até com leitura em andamento: a saída do login não pode esperar a leitura acabar.
        const id = idDaContaPeloCookie(await cookiesDaConta(contaId));
        await marcarLogada(contaId, id !== null);
        if (id === null || perfisEmLeitura.has(contaId)) return;
        // Conta em espera do Instagram: a leitura automática do perfil não chama a API nem a foto.
        if ((await espera.ateQuando(contaId)) !== null) return;
        const agora = Date.now();
        const devoLer = deveLerPerfilAgora({
          usuarioEFotoGuardados: Boolean(conta.usuario && conta.fotoPerfil),
          motivo,
          ultimaLeitura: ultimaTentativaDoPerfil.get(contaId) ?? 0,
          agora
        });
        if (!devoLer) return;
        ultimaTentativaDoPerfil.set(contaId, agora);
        perfisEmLeitura.add(contaId);
        try {
          // Só a barra lateral da própria página. A consulta automática à API limitava a conta a cada minuto.
          if (await salvarPerfilDaPagina(contaId)) novasTentativasDoPerfil.delete(contaId);
          else agendarNovaTentativaDoPerfil(contaId);
        } finally {
          perfisEmLeitura.delete(contaId);
        }
      } catch (erro) {
        if (codigoDoErro(erro) === 'IG_NAO_LOGADO' || codigoDoErro(erro) === 'IG_ESPERA') return;
        console.error('Não consegui ler o perfil da conta.', codigoDoErro(erro));
        // A API falhou: usuário e foto saem da barra lateral da própria página, sem chamada extra à API.
        if (await salvarPerfilDaPagina(contaId)) {
          novasTentativasDoPerfil.delete(contaId);
        } else {
          agendarNovaTentativaDoPerfil(contaId);
        }
      }
    }

    /**
     * Guarda usuário e foto lidos da barra lateral da própria página, do mesmo jeito que a API.
     * True se guardou tudo o que a página trouxe. False se não achou o link (nada é guardado) ou se a foto não baixou.
     */
    async function salvarPerfilDaPagina(contaId: ContaId): Promise<boolean> {
      try {
        const lido = await lerPerfilDaPagina(contaId, contaPorId(contaId)?.usuario ?? null);
        if (lido === null) return false;
        const foto = await miniaturaDaFotoDoPerfil(contaId, lido.fotoUrl);
        await servicoContas.salvarPerfil(contaId, { usuario: lido.usuario, fotoPerfil: foto, nomeAutomatico: true });
        substituirContas(await servicoContas.listar());
        // Foto que existe mas não baixou também conta como falha, como na API.
        return lido.fotoUrl === null || foto !== null;
      } catch {
        return false;
      }
    }

    /** Agenda uma nova leitura do perfil daqui a ESPERA_DO_PERFIL_MS, até NOVAS_TENTATIVAS_DO_PERFIL vezes por página. */
    function agendarNovaTentativaDoPerfil(contaId: ContaId): void {
      const feitas = novasTentativasDoPerfil.get(contaId) ?? 0;
      if (feitas >= NOVAS_TENTATIVAS_DO_PERFIL) return;
      novasTentativasDoPerfil.set(contaId, feitas + 1);
      setTimeout(() => void detectarPerfil(contaId, 'nova-tentativa'), ESPERA_DO_PERFIL_MS);
    }

    /** Motivo da leitura quando a página da conta carrega ou muda: no próprio perfil, a foto é lida logo. */
    function motivoDaPagina(contaId: ContaId, endereco: string): MotivoDaLeituraDoPerfil {
      const usuario = contaPorId(contaId)?.usuario ?? null;
      return ehPaginaDoPerfilDaConta(endereco, usuario) ? 'perfil-proprio' : 'pagina';
    }

    // Com o app aberto, a foto e o @ de cada conta são relidos a cada 10 minutos. Este relógio só confere a cada minuto:
    // deveLerPerfilAgora decide quando a leitura acontece de fato. Só a barra lateral da página, sem chamada à API.
    const relogioDoPerfil = setInterval(() => {
      for (const conta of listarContasInsta()) void detectarPerfil(conta.id, 'periodica');
    }, 60_000);

    janelas = criarJanelasInsta({
      recolhido: false,
      painelADireita: () => servicoPreferencias.obter().painelADireita,
      caminhoPreloadPagina: join(__dirname, '../preload/pagina.js'),
      caminhoPreloadPainel: join(__dirname, '../preload/painel.js'),
      caminhoIcone,
      urlInstagram,
      urlPainel,
      caminhoPainelHtml: join(__dirname, '../renderer/index.html'),
      aoCriarVistaDeConta: (vista, conta, principal) => {
        // Selo de não lidas e leitura do perfil são só da aba principal: as abas extras não entram aqui.
        if (!principal) return;
        const conteudo = vista.webContents;
        // O título da página ("(3) Instagram") alimenta o selo da conta, mesmo com a conta em segundo plano.
        conteudo.on('page-title-updated', (_evento, titulo) => {
          const anterior = naoLidasDa(conta.id);
          const quantidade = lerContagemDoTitulo(titulo);
          if (!definirNaoLidas(conta.id, quantidade)) return;
          atualizarIconeDaBarra();
          if (quantidade > anterior && (conta.id !== contaAtivaId() || !janelas.janela.isFocused())) notificar(conta.id);
        });
        // Carregamento novo da página zera as novas tentativas do perfil. Navegação dentro da página só tenta de novo.
        conteudo.on('did-finish-load', () => {
          novasTentativasDoPerfil.delete(conta.id);
          void detectarPerfil(conta.id, motivoDaPagina(conta.id, conteudo.getURL()));
        });
        conteudo.on('did-navigate-in-page', (_evento, endereco) =>
          void detectarPerfil(conta.id, motivoDaPagina(conta.id, endereco))
        );
      },
      aoEscolherNoMenu: (acao, id) => {
        if (acao === 'nova-aba') {
          // A conta do menu vira a ativa (painel e faixa acompanham) e a aba nova aparece na tela.
          definirContaAtiva(id);
          janelas.abrirAbaNaConta(id);
        } else if (acao === 'recarregar') janelas.recarregarConta(id);
        else if (acao === 'limpar-cache') {
          // As abas extras fecham antes da limpeza: elas usam a mesma sessão da conta.
          janelas.fecharAbasExtrasDaConta(id);
          limparCacheDaConta(id).catch(() => console.error('Não consegui limpar o cache desta conta.'));
        }
        else {
          janelas.focar();
          janelas.enviarParaPainel(CANAIS_INSTA.painel.pedidoGerenciarContas, null);
        }
      }
    });
    // As chamadas de dados rodam dentro da página de cada conta: o acesso à vista e o endereço da conta vêm daqui.
    definirAcessoAsContas({ vistaDaConta: (id) => janelas.vistaDaConta(id), urlDaConta: urlInstagram, espera });
    janelasAtivas = janelas;
    // Layout refeito quando "painel à direita" muda.
    servicoPreferencias.aoMudar(() => janelas.refazerLayout());
    // Preferências do player chegam às contas abertas na hora.
    servicoPreferencias.aoMudar((preferencias) => {
      const config = { velocidadePadrao: preferencias.velocidadePadrao, somLigadoPadrao: preferencias.somLigadoPadrao, avancarReelsSozinho: preferencias.avancarReelsSozinho };
      for (const conta of listarContasInsta()) {
        // Todas as abas da conta, não só a principal: as extras também têm o player.
        for (const vista of janelas.vistasDasAbasDaConta(conta.id)) {
          const conteudo = vista.webContents;
          if (!conteudo.isDestroyed()) conteudo.send(CANAIS_INSTA.pagina.playerConfigMudou, config);
        }
      }
    });

    // Pedidos que vêm das páginas do Instagram (preload da página). Só a página principal de uma conta aberta pode chamar.
    const contaDoPedidoDaPagina = (evento: IpcMainInvokeEvent): ContaId | null => {
      if (evento.senderFrame !== evento.sender.mainFrame) return null;
      return janelas.contaDaVista(evento.sender.id);
    };
    ipcMain.handle(CANAIS_INSTA.pagina.playerConfig, async (evento) => {
      if (contaDoPedidoDaPagina(evento) === null) return null;
      const preferencias = servicoPreferencias.obter();
      return { velocidadePadrao: preferencias.velocidadePadrao, somLigadoPadrao: preferencias.somLigadoPadrao, avancarReelsSozinho: preferencias.avancarReelsSozinho };
    });
    ipcMain.handle(CANAIS_INSTA.baixar.daPagina, async (evento): Promise<{ ok: boolean; mensagem: string }> => {
      const contaId = contaDoPedidoDaPagina(evento);
      if (contaId === null) return { ok: false, mensagem: 'Pedido de origem desconhecida.' };
      try {
        const registro = await servicoBaixar.baixarDoUrlAberto(contaId, evento.sender.getURL());
        janelas.enviarParaPainel(CANAIS_INSTA.baixar.concluido, registro);
        const quantidade = registro.arquivos.length;
        return { ok: true, mensagem: quantidade === 1 ? 'Baixado.' : `${quantidade} arquivos baixados.` };
      } catch (erro) {
        return { ok: false, mensagem: erro instanceof ErroApp ? erro.message : 'Não consegui baixar. Tente de novo.' };
      }
    });
    // CSS do player, quando a página bloqueia o <style> (CSP). Só a página principal de uma conta, até o teto de tamanho.
    ipcMain.handle(CANAIS_INSTA.pagina.inserirCss, async (evento, css: unknown): Promise<boolean> => {
      if (typeof css !== 'string' || Buffer.byteLength(css, 'utf8') >= LIMITE_CSS_PAGINA_BYTES) return false;
      if (contaDoPedidoDaPagina(evento) === null) return false;
      await evento.sender.insertCSS(css);
      return true;
    });
    // Diagnóstico do player (vídeo tocando sem barra). A página manda no máximo uma leitura a cada 30 s; grava em dados\diagnostico.
    ipcMain.handle(CANAIS_INSTA.pagina.diagnosticoBarra, async (evento, dados: unknown): Promise<boolean> => {
      if (contaDoPedidoDaPagina(evento) === null) return false;
      await registrarDiagnosticoDaBarra(caminhos.dados, dados);
      return true;
    });

    // ---------- Abas (barra acima da área da conta) ----------
    // A barra é uma tela do painel: o mesmo guarda de remetente confere quem pede.
    const canalAbas = criarCanal((id) => janelas.ehVistaDoPainel(id));
    canalAbas(CANAIS_INSTA.abas.estado, async () => janelas.estadoDasAbas());
    canalAbas(CANAIS_INSTA.abas.ativar, async (entrada) => {
      janelas.ativarAba(lerTexto(lerObjeto(entrada).id));
    });
    canalAbas(CANAIS_INSTA.abas.fechar, async (entrada) => {
      janelas.fecharAba(lerTexto(lerObjeto(entrada).id));
    });
    canalAbas(CANAIS_INSTA.abas.nova, async () => {
      if (!janelas.novaAbaDaContaAtiva()) throw new ErroApp(DICA_LIMITE_ABAS, 'LIMITE_ABAS');
    });
    canalAbas(CANAIS_INSTA.abas.novaCelular, async () => {
      throw new ErroApp('O Modo celular está disponível no Arthena Hub.', 'SEM_SUPORTE');
    });
    canalAbas(CANAIS_INSTA.baixar.paraStory, async () => {
      throw new ErroApp('Postar no story está disponível no Arthena Hub.', 'SEM_SUPORTE');
    });
    canalAbas(CANAIS_INSTA.abas.voltar, async () => janelas.voltarAba());
    canalAbas(CANAIS_INSTA.abas.avancar, async () => janelas.avancarAba());

    registrarIpcInsta({
      caminhos,
      janelas: () => janelas,
      servicoContas,
      servicoPreferencias,
      servicoBaixar,
      servicoSeguidores,
      pastaDeDownloads,
      testarConexao: (contaId) =>
        testarConexaoComInstagram(contaId, {
          pastaDeDados: caminhos.dados,
          agora: () => new Date(),
          esperar: (ms) => new Promise<void>((resolver) => setTimeout(resolver, ms)),
          espera
        })
    });

    for (const conta of contas) janelas.criarVistaDaConta(conta);
    janelas.ativarConta(contaAtivaId());
    // Sem este envio inicial o painel só saberia do estado quando ele mudasse.
    janelas.enviarParaPainel(CANAIS_INSTA.painel.estadoMudou, estadoInsta());
  } catch (erro) {
    console.error('Não consegui iniciar o Arthena Hub.', codigoDoErro(erro));
    app.quit();
  }
}
