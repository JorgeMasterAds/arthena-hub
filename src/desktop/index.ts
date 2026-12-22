import { app, clipboard, dialog, ipcMain, Menu, nativeImage, session, shell, type MenuItemConstructorOptions, type Session } from 'electron';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { lerJson, alterarJson } from './armazenamento';
import { criarGravacaoLimitada } from './gravacao-limitada';
import { CANAIS_INSTA } from '../insta/nucleo/canais';
import { deveLerPerfilAgora, ehPaginaDoPerfilDaConta, idDaContaPeloCookie, type MotivoDaLeituraDoPerfil } from '../insta/nucleo/perfil';
import { pastaDaContaInsta, nomeParaPasta } from '../insta/principal/caminhos';
import { cookiesDaConta, miniaturaDaFotoDoPerfil, lerPerfilDaPagina } from '../insta/principal/sessao-instagram';
import {
  iniciarEstado as iniciarEstadoInsta,
  substituirContas as substituirContasInsta,
  definirContaAtiva as definirContaAtivaInsta
} from '../insta/principal/estado';
import type { JanelasInsta } from '../insta/principal/janelas';
import { modoPausaEstaAtivo, type RegistroDownload, type SnapshotSeguidores } from '../insta/nucleo/tipos';
import { rotaBloqueadaModoFoco, URL_DESTINO_MODO_FOCO } from '../insta/nucleo/modo-foco';
import { criarServicoBaixar, LIMITE_HISTORICO } from '../insta/nucleo/baixar-servico';
import { criarServicoSeguidores } from '../insta/nucleo/seguidores-servico';
import { extensoesDoSeletor } from '../insta/nucleo/publicacao';
import { criarServicoPublicacao } from '../insta/nucleo/publicacao-servico';
import { registrarIpcPublicacao } from '../insta/principal/ipc-publicacao';
import { lerArquivoDePublicacao } from '../insta/principal/publicacao-arquivos';
import { criarFluxoPublicacao } from '../insta/principal/publicacao-fluxo';
import { criarEsperaInstagram } from '../insta/principal/espera-instagram';
import { testarConexaoComInstagram } from '../insta/principal/diagnostico-conexao';
import { registrarDiagnosticoDaBarra } from '../insta/principal/diagnostico-player';
import { criarServicoPreferenciasInsta } from '../insta/principal/preferencias-servico';
import { registrarIpcInsta } from '../insta/principal/ipc';
import { baixarArquivoDaConta, clienteDaConta, definirAcessoAsContas, obterMidiaDaPagina } from '../insta/principal/sessao-instagram';
import { criarLeitorDaPagina } from '../insta/principal/seguidores-pagina';
import type { CaminhosInsta } from '../insta/principal/caminhos';
import type { ServicoContasInsta } from '../insta/principal/contas-servico';

import { CANAIS } from '../core/canais';
import { particaoDaConta, plataformaDaConta } from '../core/contas';
import { ENDERECO_TELEGRAM, lerContagemDoTituloTelegram, proximaLeituraFotoTelegram } from '../core/telegram';
import { lerFotoDoTelegram } from './foto-perfil-telegram';
import { ErroApp } from '../core/erros';
import { previaDaNota } from '../core/notas';
import { AVISO_NOME_NAO_LIDO, aplicarVariaveis, lerNomeComPrazo } from '../core/respostas';
import { limparMotivo, montarDiagnosticoFoto, nomeDoErro, type RespostaFotoPerfil } from '../whatsapp/diagnostico-foto';
import { criarRegistroSobCursor, criarServicoAcoesPagina, type ServicoAcoesPagina } from './acoes-pagina';
import { criarServicoAudios } from './audios-servico';
import { definirCaminhos } from './caminhos';
import { criarServicoConfiguracoes } from './configuracoes';
import { criarServicoContas, fotoPerfilValida, urlFotoPerfilValida } from './contas-servico';
import { baixarFotoPerfil } from './foto-perfil-baixar';
import { criarServicoCrm } from './crm-servico';
import { detectarNexusClaudeCode } from './detectar-claude-code';
import { criarServicoVinculos } from './vinculos-servico';
import { aoMudarEstado, contaAtivaId, definirContasDormindo, definirRecolhido, estadoPainel, iniciarEstado, listarContas, nomeDaConta, substituirContas } from './estado';
import { registrarIpc } from './ipc';
import { criarCanal, dadosInvalidos, garantirConta, lerObjeto, lerTexto } from './ipc-base';
import { registrarIpcCrm } from './ipc-crm';
import { registrarIpcIntegracoes } from './ipc-integracoes';
import { registrarIpcModelosAudio } from './ipc-modelos-audio';
import { registrarIpcModelosNota } from './ipc-modelos-nota';
import { criarServicoIntegracoes } from './integracoes-servico';
import { abrirJanelaSobre, ehJanelaSobre } from './janela-sobre';
import { criarJanelas, type Janelas } from './janelas';
import { iniciarModoDormir } from './modo-dormir';
import { instalarMenuDeContexto, itensDeRespostas, type DepsTextosProntos } from './menu-contexto';
import { lerConversaParaExportar } from './menu-exportar-conversa';
import { AVISO_COPIADO, lerPontoDaImagem } from './menu-imagem';
import {
  calcularPosicaoMenuRespostas,
  montarDiagnosticoBotaoAz,
  prenderPosicaoNaJanela,
  validarPedidoDoBotaoAz,
  type DiagnosticoBotaoAz,
} from './menu-respostas';
import { criarServicoModelosAudio } from './modelos-audio-servico';
import { criarServicoModelosNota } from './modelos-nota-servico';
import { contatoDaNota } from './notas-contato';
import { criarServicoNotas } from './notas-servico';
import { registrarPonteWhatsApp } from './ponte-whatsapp';
import { criarServicoRespostas } from './respostas-servico';
// v1.1b
import { Notification } from 'electron';
import { definirContaAtiva } from './estado';
import { registrarIpcConversas } from './ipc-conversas';
import { registrarIpcLembretes } from './ipc-lembretes';
import { registrarIpcPreferencias } from './ipc-preferencias';
import { criarServicoLembretes, telefoneDoContato } from './lembretes-servico';
import { criarServicoLembrarConversa } from './lembrar-conversa-servico';
import type { Conta, ContaId, EstadoNotaDaPagina, RespostaPronta } from '../core/tipos';
import { criarServicoNaoLidas, descreverNaoLidas, gerarPngDoNumero, lerQuantidadeDaPagina } from './nao-lidas';
import { criarServicoSemResposta, validarPedidoAbrirSemResposta } from './sem-resposta-servico';
import { criarServicoPreferencias } from './preferencias-servico';
import { iniciarAtualizacaoAutomatica } from './atualizacao';

/** Pastas do app. É a primeira operação: define a pasta de dados do Electron antes de qualquer outra coisa. */
const caminhos = definirCaminhos(app);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

/** Janelas criadas na inicialização. A segunda instância usa para trazer a janela para frente. */
let janelasAtivas: Janelas | null = null;

/** Quantos caracteres da primeira linha da nota aparecem no chip do cabeçalho. */
const TAMANHO_PREVIA_NOTA = 40;
/** Limite da primeira linha que vai no título (tooltip) do chip. Acima disso a linha é cortada. */
const LIMITE_LINHA_CHIP = 300;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    janelasAtivas?.focar();
  });
  app.on('window-all-closed', () => {
    app.quit();
  });
  // O painel não usa a barra de menu padrão (Arquivo, Editar, Exibir, Janela). Quando ela aparece, a área de
  // conteúdo da janela encolhe e o rodapé do painel sai da tela. Sem o menu, o tamanho das vistas bate com a janela.
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    iniciarAtualizacaoAutomatica();
    return iniciar();
  });
}

/** Código do erro para o console. A mensagem fica de fora: pode conter trechos de arquivos do app. */
function codigoDoErro(erro: unknown): string {
  if (erro instanceof ErroApp) {
    return erro.codigo;
  }
  return erro instanceof Error ? erro.name : 'desconhecido';
}

/** Só link https abre no navegador padrão. Os outros endereços são descartados. */
function abrirLinkExterno(endereco: string): void {
  let destino: URL;
  try {
    destino = new URL(endereco);
  } catch {
    return;
  }
  if (destino.protocol !== 'https:') {
    return;
  }
  shell.openExternal(destino.href).catch(() => {
    console.error('Não consegui abrir o link no navegador padrão.');
  });
}

async function iniciar(): Promise<void> {
  try {
    const servicoContas = criarServicoContas(caminhos);
    const contas = await servicoContas.listar();
    // Toda nota gravada (painel, botão direito ou MCP) avisa o painel, que mostra o texto novo.
    const servicoNotas = criarServicoNotas(caminhos, {
      aoMudar: (aviso) => {
        janelasAtivas?.enviarParaPainel(CANAIS.notas.mudou, aviso);
        // Com uma conversa aberta nessa conta, o chip Nota do cabeçalho mostra a nota nova sem trocar de conversa.
        if ((estadoPainel().contatoPorConta[aviso.contaId] ?? null) !== null) {
          void atualizarNotaRapida(aviso.contaId);
        }
      }
    });
    const servicoRespostas = criarServicoRespostas(caminhos);
    const servicoAudios = criarServicoAudios(caminhos);
    const servicoConfiguracoes = criarServicoConfiguracoes(caminhos);
    const servicoModelosNota = criarServicoModelosNota({ caminhos });
    const servicoModelosAudio = criarServicoModelosAudio(caminhos);
    // v1.1b: as preferências vêm antes das janelas, porque o layout lê o painel à direita na criação.
    const servicoPreferencias = criarServicoPreferencias({ caminhos });

    const caminhosInsta: CaminhosInsta = {
      usuario: caminhos.usuario,
      dados: caminhos.dados,
      downloads: join(app.getPath('downloads'), 'Arthena Hub'),
      exportacoes: join(app.getPath('documents'), 'Arthena Hub', 'Exportações')
    };
    const servicoPreferenciasInsta = criarServicoPreferenciasInsta(caminhosInsta);
    await servicoPreferenciasInsta.carregar();
    const esperaInsta = criarEsperaInstagram(caminhosInsta);

    const logadasInsta = new Set<ContaId>();
    for (const conta of contas) {
      if (conta.plataforma === 'instagram') {
        try {
          if (idDaContaPeloCookie(await cookiesDaConta(conta.id)) !== null || Boolean(conta.usuario)) {
            logadasInsta.add(conta.id);
          }
        } catch {
          if (conta.usuario) logadasInsta.add(conta.id);
        }
      }
    }

    const comEstadoLogado = (lista: Conta[]): Conta[] =>
      lista.map((c) => ({
        ...c,
        logada: c.plataforma === 'instagram' ? (logadasInsta.has(c.id) || Boolean(c.usuario)) : true
      }));

    iniciarEstado(comEstadoLogado(contas), contas[0]?.id ?? null);
    const contasInstaIniciais = contas
      .filter((c) => c.plataforma === 'instagram')
      .map((c) => ({
        id: c.id,
        nome: c.nome,
        usuario: c.usuario ?? null,
        fotoPerfil: c.fotoPerfil,
        fotoPersonalizada: c.fotoPersonalizada,
        criadaEm: c.criadaEm,
        logada: logadasInsta.has(c.id)
      }));
    iniciarEstadoInsta(contasInstaIniciais, contasInstaIniciais[0]?.id ?? null);

    // Sessões de todas as contas (WhatsApp e Instagram) gravadas em disco a cada 30 s e ao fechar:
    // queda ou fechamento logo depois de parear não pede o QR de novo.
    let sessoesInstaParaSalvar: Session[] = [];
    const salvarSessoesInsta = async (): Promise<void> => {
      try {
        const contasAtuais = await servicoContas.listar();
        sessoesInstaParaSalvar = contasAtuais.map((c) => session.fromPartition(particaoDaConta(c.id)));
        for (const sessao of sessoesInstaParaSalvar) {
          sessao.flushStorageData();
          await sessao.cookies.flushStore();
        }
      } catch {}
    };
    const relogioDeSessoesInsta = setInterval(() => void salvarSessoesInsta(), 30000);
    void salvarSessoesInsta();
    // O app espera a gravação (no máximo 3 s) antes de fechar de verdade.
    let sessoesSalvasAoSair = false;
    app.on('before-quit', (evento) => {
      clearInterval(relogioDeSessoesInsta);
      clearInterval(relogioDoPerfilInsta);
      if (sessoesSalvasAoSair) return;
      evento.preventDefault();
      const prazo = new Promise<void>((resolver) => setTimeout(resolver, 3000));
      void Promise.race([salvarSessoesInsta(), prazo]).finally(() => {
        sessoesSalvasAoSair = true;
        app.quit();
      });
    });

    /** Guarda se a conta está logada. Só manda a lista ao painel quando a situação muda. */
    async function marcarLogada(contaId: ContaId, logada: boolean): Promise<void> {
      if (logadasInsta.has(contaId) === logada) return;
      if (logada) logadasInsta.add(contaId);
      else logadasInsta.delete(contaId);
      const todas = await servicoContas.listar();
      substituirContas(comEstadoLogado(todas));
    }

    async function salvarPerfilDaPagina(contaId: ContaId): Promise<boolean> {
      try {
        // O @ guardado é a identidade da conta: a coluna esquerda da página só vale com ele (perfilDaPaginaValido).
        const conta = (await servicoContas.listar()).find((c) => c.id === contaId);
        const lido = await lerPerfilDaPagina(contaId, conta?.usuario ?? null);
        if (lido === null) return false;
        const foto = await miniaturaDaFotoDoPerfil(contaId, lido.fotoUrl);
        await servicoContas.salvarUsuarioInstagram(contaId, lido.usuario);
        if (foto !== null) {
          await servicoContas.salvarFotoPerfil(contaId, foto);
        }
        logadasInsta.add(contaId);
        const todas = await servicoContas.listar();
        substituirContas(comEstadoLogado(todas));
        return lido.fotoUrl === null || foto !== null;
      } catch {
        return false;
      }
    }

    const ESPERA_DO_PERFIL_MS = 60_000;
    const NOVAS_TENTATIVAS_DO_PERFIL = 3;
    const ultimaTentativaDoPerfil = new Map<ContaId, number>();
    const novasTentativasDoPerfil = new Map<ContaId, number>();
    const perfisEmLeitura = new Set<ContaId>();

    function agendarNovaTentativaDoPerfil(contaId: ContaId): void {
      const feitas = novasTentativasDoPerfil.get(contaId) ?? 0;
      if (feitas >= NOVAS_TENTATIVAS_DO_PERFIL) return;
      novasTentativasDoPerfil.set(contaId, feitas + 1);
      setTimeout(() => void detectarPerfil(contaId, 'nova-tentativa'), ESPERA_DO_PERFIL_MS);
    }

    /** Motivo da leitura quando a página da conta carrega ou muda: no próprio perfil, a foto é lida logo. */
    function motivoDaPagina(contaId: ContaId, endereco: string): MotivoDaLeituraDoPerfil {
      const usuario = listarContas().find((c) => c.id === contaId)?.usuario ?? null;
      return ehPaginaDoPerfilDaConta(endereco, usuario) ? 'perfil-proprio' : 'pagina';
    }

    /**
     * Confere o login (cookie ds_user_id) a cada chamada. Logada, lê usuário e foto da barra lateral da própria página
     * quando deveLerPerfilAgora manda: a cada 10 minutos com os dois guardados; a cada 1 minuto sem eles ou no próprio
     * perfil. Nunca chama a API. Respeita a espera do Instagram (429) antes de qualquer leitura.
     */
    async function detectarPerfil(contaId: ContaId, motivo: MotivoDaLeituraDoPerfil = 'pagina'): Promise<void> {
      const contasAtuais = await servicoContas.listar();
      const conta = contasAtuais.find((c) => c.id === contaId);
      if (!conta || conta.plataforma !== 'instagram') return;
      try {
        const id = idDaContaPeloCookie(await cookiesDaConta(contaId));
        await marcarLogada(contaId, id !== null);
        if (id === null || perfisEmLeitura.has(contaId)) return;
        if ((await esperaInsta.ateQuando(contaId)) !== null) return;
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
          if (await salvarPerfilDaPagina(contaId)) novasTentativasDoPerfil.delete(contaId);
          else agendarNovaTentativaDoPerfil(contaId);
        } finally {
          perfisEmLeitura.delete(contaId);
        }
      } catch (erro) {
        if (codigoDoErro(erro) === 'IG_NAO_LOGADO' || codigoDoErro(erro) === 'IG_ESPERA') return;
        if (await salvarPerfilDaPagina(contaId)) {
          novasTentativasDoPerfil.delete(contaId);
        } else {
          agendarNovaTentativaDoPerfil(contaId);
        }
      }
    }

    // Com o app aberto, a foto e o @ de cada conta Instagram são relidos a cada 10 minutos. Este relógio só confere a
    // cada minuto: deveLerPerfilAgora decide quando a leitura acontece de fato.
    const relogioDoPerfilInsta = setInterval(() => {
      for (const conta of listarContas()) {
        if (conta.plataforma === 'instagram') void detectarPerfil(conta.id, 'periodica');
      }
    }, 60_000);

    // Foto do Telegram: confere a cada minuto; atualizarFotoDoTelegram só lê quando a leitura está vencida (a cada 10 min).
    const relogioDaFotoTelegram = setInterval(() => {
      for (const conta of listarContas()) {
        if (plataformaDaConta(conta) === 'telegram') void atualizarFotoDoTelegram(conta.id);
      }
    }, 60_000);
    app.on('before-quit', () => clearInterval(relogioDaFotoTelegram));

    // Criado depois do CRM e das notas; o menu de botão direito só o usa quando a pessoa clica.
    let servicoAcoesPagina: ServicoAcoesPagina | null = null;
    const registroSobCursor = criarRegistroSobCursor();

    const urlWhatsApp = process.env.ARTHENA_ZAP_URL_WHATSAPP?.trim() || 'https://web.whatsapp.com';
    const urlTelegram = process.env.ARTHENA_ZAP_URL_TELEGRAM?.trim() || ENDERECO_TELEGRAM;
    const urlPainel = process.env.ELECTRON_RENDERER_URL ?? null;
    const caminhoPreloadPainel = join(__dirname, '../preload/painel.js');
    const caminhoPainelHtml = join(__dirname, '../renderer/index.html');

    // Foto do próprio perfil do Telegram (a página não tem preload): lida do menu da conta, só com a conta na frente.
    // Uma leitura por vez por conta; a próxima vem de proximaLeituraFotoTelegram (10 min, ou 1 min quando a página estava oculta).
    const proximaFotoTelegram = new Map<ContaId, number>();
    const lendoFotoTelegram = new Set<ContaId>();
    async function atualizarFotoDoTelegram(contaId: ContaId, forcar = false): Promise<void> {
      if (lendoFotoTelegram.has(contaId) || (!forcar && Date.now() < (proximaFotoTelegram.get(contaId) ?? 0))) return;
      const conteudo = janelas.vistaDaConta(contaId)?.webContents ?? null;
      if (conteudo === null || conteudo.isDestroyed()) return;
      lendoFotoTelegram.add(contaId);
      let proxima: number;
      try {
        const resultado = await lerFotoDoTelegram(conteudo);
        if (resultado.tipo === 'foto') {
          await servicoContas.salvarFotoPerfil(contaId, resultado.dataUrl);
          substituirContas(comEstadoLogado(await servicoContas.listar()));
        }
        proxima = proximaLeituraFotoTelegram(resultado, Date.now());
      } catch {
        proxima = proximaLeituraFotoTelegram({ tipo: 'falha', motivo: 'Erro inesperado ao guardar a foto do Telegram.' }, Date.now());
      } finally {
        lendoFotoTelegram.delete(contaId);
      }
      proximaFotoTelegram.set(contaId, proxima);
    }

    // Cada conta recebe o menu de botão direito, que usa o CRM. As vistas só são criadas no fim desta função,
    // quando o CRM já existe.
    const janelas = criarJanelas({
      contas,
      contaAtivaId: contaAtivaId(),
      recolhido: false,
      urlWhatsApp,
      urlTelegram,
      caminhoPreloadWhatsApp: join(__dirname, '../preload/whatsapp.js'),
      urlInstagram: process.env.ARTHENA_INSTA_URL?.trim() || 'https://www.instagram.com',
      caminhoPreloadInstagram: join(__dirname, '../preload/paginaInsta.js'),
      caminhoPreloadPainel,
      urlPainel,
      caminhoPainelHtml,
      preferencias: servicoPreferencias,
      // Modo dormir: a faixa de contas mostra as contas dormindo apagadinhas.
      aoMudarDormindo: (ids) => definirContasDormindo(ids),
      aoCriarVistaDeConta: (vista, conta, principal) => {
        if (conta.plataforma === 'instagram') {
          // Só a aba principal conta as não lidas e lê o perfil. O título de uma aba extra (um post, outro perfil)
          // não diz nada sobre as mensagens e bagunçaria o contador.
          if (principal !== true) {
            return;
          }
          servicoNaoLidas.acompanharConta(conta.id);
          vista.webContents.on('page-title-updated', (_evento, titulo) => {
            servicoNaoLidas.registrarTitulo(conta.id, titulo);
          });
          vista.webContents.on('did-finish-load', () => {
            novasTentativasDoPerfil.delete(conta.id);
            void detectarPerfil(conta.id, motivoDaPagina(conta.id, vista.webContents.getURL()));
          });
          vista.webContents.on('did-navigate-in-page', (_evento, endereco) =>
            void detectarPerfil(conta.id, motivoDaPagina(conta.id, endereco))
          );
          return;
        }
        // Telegram: sem menu de botão direito e sem ponte com a página. Só conta as não lidas, pelo título da página.
        if (plataformaDaConta(conta) === 'telegram') {
          servicoNaoLidas.acompanharConta(conta.id);
          vista.webContents.on('page-title-updated', (_evento, titulo) => {
            servicoNaoLidas.registrarTitulo(conta.id, titulo, lerContagemDoTituloTelegram);
          });
          // Ao carregar a página, a foto é lida logo (com a conta oculta a página responde adiada e a leitura espera).
          vista.webContents.on('did-finish-load', () => {
            setTimeout(() => void atualizarFotoDoTelegram(conta.id, true), 3000);
          });
          return;
        }
        instalarMenuDeContexto(vista.webContents, conta.id, {
          crm: servicoCrm,
          acoes: () => servicoAcoesPagina,
          registro: registroSobCursor,
          respostas: async () => servicoRespostas.listar(),
          inserirResposta: inserirRespostaDoBotaoDireito,
          abrirRespostas: abrirTelaDeRespostas,
          abrirPainelCrm: (pedido) => {
            // O diálogo do CRM precisa estar visível: se o painel estiver recolhido, expande antes de enviar o pedido.
            if (estadoPainel().recolhido) {
              definirRecolhido(false);
              janelas.recolher(false);
              janelas.enviarParaPainel(CANAIS.painel.estadoMudou, estadoPainel());
            }
            janelas.focar();
            janelas.enviarParaPainel(CANAIS.crm.pedidoDoMenu, pedido);
          },
          abrirProjeto: (contaId) => mostrarNoPainel(CANAIS.crm.projetoNecessario, { contaId, tipo: null, acao: null }),
          abrirExterno: abrirLinkExterno,
          // A ponte é criada logo abaixo; a função só roda no clique, quando ela já existe.
          lerConversa: (contaId) => lerConversaParaExportar(ponte, contaId),
          janelaPrincipal: () => janelasAtivas?.janela ?? null,
          ondeAbrir: (contaId) => {
            const vistaDaConta = janelas.vistaDaConta(contaId);
            if (vistaDaConta === null) return null;
            const canto = vistaDaConta.getBounds();
            return { janela: janelas.janela, canto: { x: canto.x, y: canto.y } };
          }
        });
        // v1.1b: o título da página ("(N) WhatsApp") alimenta o contador da conta, mesmo com a conta em segundo plano.
        servicoNaoLidas.acompanharConta(conta.id);
        vista.webContents.on('page-title-updated', (_evento, titulo) => {
          servicoNaoLidas.registrarTitulo(conta.id, titulo);
        });
      }
    });
    janelasAtivas = janelas;

    // Modo dormir: a conta fora da tela, parada pelo tempo escolhido em Configurações, fecha a página para liberar memória.
    const pararModoDormir = iniciarModoDormir({ contas: janelas, preferencias: () => servicoPreferencias.obter() });
    app.on('before-quit', pararModoDormir);

    definirAcessoAsContas({
      vistaDaConta: (id) => janelas.vistaDaConta(id),
      urlDaConta: process.env.ARTHENA_INSTA_URL?.trim() || 'https://www.instagram.com',
      espera: esperaInsta
    });

    const ponte = registrarPonteWhatsApp({
      obterJanelas: () => janelas,
      aoCapturarAudio: async (entrada) => {
        const nome = nomeDaConta(entrada.contaId) ?? entrada.contaId;
        const { captura, nova } = await servicoAudios.registrarCaptura({ ...entrada, nomeDaConta: nome });
        if (nova) {
          janelas.enviarParaPainel(CANAIS.audios.capturado, captura);
        }
      },
    });

    // Chave do Nexus: quando o Nexus recusa a chave, o CRM procura a atual no Claude Code e repete a chamada uma vez.
    const servicoCrm = criarServicoCrm({
      caminhos,
      cofre: servicoConfiguracoes.cofre,
      ponte,
      vinculos: criarServicoVinculos({ caminhos }),
      // Quando a situação muda (chave recusada, chave aceita de novo), o painel lê o chip de novo.
      aoMudarSituacao: () => janelas.enviarParaPainel(CANAIS.crm.situacaoMudou, null),
      detectarNexus: async () => {
        const detectado = await detectarNexusClaudeCode();
        return detectado.encontrado ? { bearer: detectado.valores.bearer } : null;
      }
    });


    const servicoIntegracoes = criarServicoIntegracoes({
      caminhos,
      adaptadores: { crm: servicoCrm },
      crm: servicoCrm
    });

    // Canais da v1.1: só a vista do painel pode chamá-los. A janela Sobre usa o mesmo preload, mas fica de fora.
    const canalDoPainel = criarCanal((id) => janelas.ehVistaDoPainel(id));
    // Repete uma ação da página (ver lead, mover...) depois de o painel salvar o projeto da conta.
    canalDoPainel(CANAIS.crm.repetirAcaoDaPagina, async (entrada) => {
      const dados = lerObjeto(entrada);
      const contaId = lerTexto(dados.contaId);
      garantirConta(contaId);
      const resultado = await servicoAcoesPagina?.tratar(lerObjeto(dados.pedido), contaId);
      if (resultado === undefined || !resultado.ok) {
        throw new ErroApp(resultado?.erro ?? 'Não consegui repetir a ação.', resultado?.codigo ?? 'FALHA');
      }
      return undefined;
    });
    registrarIpcConversas(canalDoPainel, { janelas, listarContas, definirContaAtiva });
    registrarIpcModelosNota(canalDoPainel, servicoModelosNota);
    registrarIpcModelosAudio(canalDoPainel, { servico: servicoModelosAudio, ponte, janelas: () => janelas });
    registrarIpcCrm(canalDoPainel, servicoCrm);
    registrarIpcIntegracoes(canalDoPainel, servicoIntegracoes);

    // v1.1b: preferências, lembretes e contador de não lidas.
    // O canal de não lidas é registrado aqui para responder com Resultado, e não com erro de canal sem handler.
    // Ações pedidas pela página do WhatsApp (botão Az, botão ao lado da caixa e botão direito).
    /** Mostra o painel (expande se estiver recolhido) e envia o canal. */
    function mostrarNoPainel(canal: string, dados: unknown): void {
      if (estadoPainel().recolhido) {
        definirRecolhido(false);
        janelas.recolher(false);
        janelas.enviarParaPainel(CANAIS.painel.estadoMudou, estadoPainel());
      }
      janelas.focar();
      janelas.enviarParaPainel(canal, dados);
    }
    /** Traz a conta do contato para frente e pede à página a linha dele, como um clique na lista. Nunca envia mensagem. */
    function abrirConversaDoAviso(contaId: ContaId, nome: string, telefone: string | null): void {
      if (janelas.contaDormindo(contaId)) {
        // Conta dormindo: acorda e vem para a frente. A página ainda está carregando, então a conversa não é aberta.
        definirContaAtiva(contaId);
        janelas.ativarConta(contaId);
        janelas.focar();
        return;
      }
      const vista = janelas.vistaDaConta(contaId);
      if (vista === null || vista.webContents.isDestroyed()) {
        return;
      }
      definirContaAtiva(contaId);
      janelas.ativarConta(contaId);
      janelas.focar();
      vista.webContents.send(CANAIS.whatsapp.abrirLinha, { nome, telefone });
    }
    // Lembrar desta conversa: o aviso nativo sai na hora marcada, e o clique abre a conversa (como o aviso de retorno).
    // Fica antes do serviço de ações da página, que grava o lembrete por ele.
    const avisosDeLembrarConversa = new Set<Notification>();
    const servicoLembrarConversa = criarServicoLembrarConversa({
      caminhos,
      podeNotificar: () => Notification.isSupported(),
      listarContaIds: () => listarContas().filter((conta) => plataformaDaConta(conta) === 'whatsapp').map((conta) => conta.id),
      notificar: (lembrete) => {
        if (!Notification.isSupported()) {
          return;
        }
        const aviso = new Notification({ title: `Retorno: ${lembrete.contato}`, body: 'Clique para abrir a conversa.' });
        // Guarda a referência até o aviso fechar: sem ela, o clique pode se perder na coleta de lixo.
        avisosDeLembrarConversa.add(aviso);
        aviso.on('click', () => {
          abrirConversaDoAviso(lembrete.contaId, lembrete.contato, lembrete.telefone ?? telefoneDoContato(lembrete.contato));
        });
        aviso.on('close', () => {
          avisosDeLembrarConversa.delete(aviso);
        });
        aviso.show();
      },
    });
    app.on('before-quit', () => {
      servicoLembrarConversa.pararVerificacao();
    });
    // Verificação a cada 30 s. A primeira passada roda na abertura: lembretes que venceram com o app fechado avisam uma vez.
    void servicoLembrarConversa.iniciarVerificacao();
    servicoAcoesPagina = criarServicoAcoesPagina({
      crm: servicoCrm,
      notas: servicoNotas,
      respostas: servicoRespostas,
      nomeDaConta,
      contatoAberto: (contaId) => estadoPainel().contatoPorConta[contaId] ?? null,
      telefoneDoContato: async (contaId, contato) => (await contatoDaNota(ponte, contaId, contato)).telefone,
      lembrarDaConversa: (contaId, contato, telefone, opcao) =>
        servicoLembrarConversa.criar(contaId, contato, telefone, opcao),
      abrirLink: abrirLinkExterno,
      mostrarNoPainel,
      abrirLinhaNaPagina: (contaId, linha) => {
        // Abrir uma linha é ação da página do WhatsApp. Outra conta (Telegram, Instagram) não tem essa página.
        const conta = listarContas().find((item) => item.id === contaId);
        if (conta !== undefined && plataformaDaConta(conta) !== 'whatsapp') {
          return false;
        }
        const vista = janelas.vistaDaConta(contaId);
        if (vista === null || vista.webContents.isDestroyed()) {
          return false;
        }
        vista.webContents.send(CANAIS.whatsapp.abrirLinha, { nome: linha.nome, telefone: linha.telefone });
        return true;
      },
      esperar: (ms) => new Promise<void>((resolver) => setTimeout(resolver, ms)),
    });
    // Conexão com o Nexus testada ao abrir o app: uma chamada só (list_projects) depois da sessão aberta.
    // O resultado vai para o último teste do card de Integrações, sem rodar o teste completo.
    void servicoCrm
      .configurado()
      .then(async (configurado) => {
        if (configurado) {
          await servicoIntegracoes.registrarTesteAutomatico('crm', await servicoCrm.verificarConexao());
        }
      })
      .catch(() => undefined);
    ipcMain.on(CANAIS.whatsapp.linhaSobCursor, (evento, dados: unknown) => {
      if (janelas.contaDaVista(evento.sender.id) !== null) {
        registroSobCursor.guardarLinha(evento.sender.id, dados);
      }
    });
    ipcMain.on(CANAIS.whatsapp.mensagemSobCursor, (evento, dados: unknown) => {
      if (janelas.contaDaVista(evento.sender.id) !== null) {
        registroSobCursor.guardarMensagem(evento.sender.id, dados);
      }
    });
    ipcMain.handle(CANAIS.whatsapp.acaoDaPagina, async (evento, pedido: unknown) => {
      const contaId = janelas.contaDaVista(evento.sender.id);
      if (contaId === null) {
        return { ok: false, acao: null, codigo: 'ORIGEM_INVALIDA', erro: 'Pedido de origem desconhecida.' };
      }
      return servicoAcoesPagina?.tratar(pedido, contaId);
    });
    // Atalho "/" da caixa, no WhatsApp e no Direct do Instagram: as respostas prontas e o nome da conta para {meu_nome}.
    // Só responde a vistas de conta abertas (a origem do pedido tem que ser uma conta conhecida).
    const respostasDaVista = async (remetenteId: number): Promise<{ respostas: RespostaPronta[]; meuNome: string }> => {
      if (janelas.contaDaVista(remetenteId) === null) {
        return { respostas: [], meuNome: '' };
      }
      return { respostas: await servicoRespostas.listar(), meuNome: servicoPreferencias.obter().meuNome };
    };
    ipcMain.handle(CANAIS.whatsapp.listarRespostas, (evento) => respostasDaVista(evento.sender.id));
    ipcMain.handle(CANAIS_INSTA.pagina.listarRespostas, (evento) => respostasDaVista(evento.sender.id));
    // Botão Az da caixa: menu nativo junto do botão, com as respostas prontas na ordem de uso.
    // Escolher um item insere o texto na caixa, com as variáveis trocadas; nunca envia.
    // Diagnóstico (diagnostico/botao-az.txt): cada passo sobrescreve o arquivo. Só números, posições e resultados.
    let tentativaBotaoAz: DiagnosticoBotaoAz | null = null;
    let filaDoDiagnosticoBotaoAz: Promise<void> = Promise.resolve();
    // Sem ARTHENA_DIAGNOSTICO=1, grava no máximo uma vez por minuto (a última tentativa), para não escrever no disco a cada clique.
    const gravarDiagnosticoBotaoAz =
      process.env.ARTHENA_DIAGNOSTICO === '1'
        ? gravarDiagnosticoBotaoAzAgora
        : criarGravacaoLimitada(gravarDiagnosticoBotaoAzAgora, 60_000);
    function gravarDiagnosticoBotaoAzAgora(diagnostico: DiagnosticoBotaoAz): void {
      const conteudo = montarDiagnosticoBotaoAz(diagnostico, new Date());
      // Uma gravação de cada vez, para duas gravações não se misturarem no mesmo arquivo.
      filaDoDiagnosticoBotaoAz = filaDoDiagnosticoBotaoAz.then(async () => {
        try {
          const pasta = join(caminhos.dados, 'diagnostico');
          await mkdir(pasta, { recursive: true });
          await writeFile(join(pasta, 'botao-az.txt'), conteudo, 'utf8');
        } catch {
          console.error('[Arthena Hub] Não consegui gravar o diagnóstico do botão Az.');
        }
      });
    }
    /**
     * Texto da resposta para a caixa: as variáveis trocadas pela conversa aberta (mesma leitura do CRM) e pelo seu nome.
     * A leitura tem 1,5 s; se ela falhar ou passar do prazo, o texto segue sem o nome e `nomeLido` vira falso.
     */
    async function textoDaRespostaNaCaixa(contaId: ContaId, texto: string): Promise<{ texto: string; nomeLido: boolean }> {
      const leitura = await lerNomeComPrazo(() => ponte.pedirTelefone(contaId).then((resposta) => resposta.contato));
      return {
        texto: aplicarVariaveis(texto, {
          nomeContato: leitura.nome,
          meuNome: servicoPreferencias.obter().meuNome,
          agora: new Date()
        }),
        nomeLido: leitura.lido
      };
    }

    /** Soma 1 ao uso da resposta depois que o texto entrou na caixa. Falha aqui não desfaz a inserção. */
    async function contarUsoDaResposta(id: string): Promise<void> {
      await servicoRespostas.registrarUso(id).catch(() => {
        console.error('[Arthena Hub] Não consegui contar o uso de uma resposta pronta.');
      });
    }

    /** Insere a resposta na caixa da conta, sem enviar, e conta o uso. Devolve se o nome do contato foi lido. */
    async function inserirRespostaNaCaixa(contaId: ContaId, resposta: RespostaPronta): Promise<{ nomeLido: boolean }> {
      const { texto, nomeLido } = await textoDaRespostaNaCaixa(contaId, resposta.texto);
      await ponte.inserirTexto(contaId, texto);
      await contarUsoDaResposta(resposta.id);
      return { nomeLido };
    }

    /** Aviso do sistema: o texto já está na caixa, mas o nome do contato não pôde ser lido. A pessoa confere antes de enviar. */
    function avisarNomeNaoLido(): void {
      if (Notification.isSupported()) {
        new Notification({ title: 'Arthena Hub', body: AVISO_NOME_NAO_LIDO }).show();
      }
    }

    /** Submenu "Respostas rápidas" do botão direito: insere a resposta e avisa se o nome não pôde ser lido. */
    async function inserirRespostaDoBotaoDireito(contaId: ContaId, resposta: RespostaPronta): Promise<void> {
      const { nomeLido } = await inserirRespostaNaCaixa(contaId, resposta);
      if (!nomeLido) {
        avisarNomeNaoLido();
      }
    }

    /** Insere a resposta escolhida no botão Az e registra o resultado no diagnóstico. */
    async function inserirRespostaDoBotaoAz(contaId: ContaId, resposta: RespostaPronta, indice: number): Promise<void> {
      const { texto, nomeLido } = await textoDaRespostaNaCaixa(contaId, resposta.texto);
      const atual = tentativaBotaoAz;
      if (atual !== null) {
        atual.escolhido = { indice, tamanho: texto.length };
      }
      try {
        await ponte.inserirTexto(contaId, texto);
        if (atual !== null) {
          atual.presente = true;
          atual.motivo = null;
        }
      } catch (erro) {
        if (atual !== null) {
          atual.presente = false;
          atual.motivo = atual.motivo ?? (erro instanceof Error ? erro.message : 'Falha desconhecida.');
        }
        throw erro;
      } finally {
        if (atual !== null) {
          gravarDiagnosticoBotaoAz(atual);
        }
      }
      await contarUsoDaResposta(resposta.id);
      if (!nomeLido) {
        avisarNomeNaoLido();
      }
    }

    /** Abre a aba Respostas no painel, expandindo o painel se ele estiver recolhido. */
    function abrirTelaDeRespostas(): void {
      mostrarNoPainel(CANAIS.painel.pedidoRespostas, null);
    }

    /** As respostas do botão Az: as mesmas do submenu, com o diagnóstico da inserção. */
    const depsRespostasDoBotaoAz: DepsTextosProntos = {
      respostas: async () => servicoRespostas.listar(),
      inserirResposta: inserirRespostaDoBotaoAz,
      abrirRespostas: abrirTelaDeRespostas
    };
    async function itensDoBotaoAz(contaId: ContaId): Promise<MenuItemConstructorOptions[]> {
      return itensDeRespostas(contaId, depsRespostasDoBotaoAz);
    }
    ipcMain.on(CANAIS.whatsapp.abrirRespostas, (evento, dados: unknown) => {
      const contaId = janelas.contaDaVista(evento.sender.id);
      const pedido = validarPedidoDoBotaoAz(dados);
      if (contaId === null || pedido === null) {
        return;
      }
      if (pedido.tipo === 'insercao') {
        // Método da inserção que a página acabou de tentar: vale só para o item escolhido e à espera do resultado.
        const atual = tentativaBotaoAz;
        if (atual !== null && atual.escolhido !== null && atual.presente === null) {
          atual.metodo = pedido.metodo;
          atual.motivo = pedido.motivo;
        }
        return;
      }
      const tentativa: DiagnosticoBotaoAz = {
        cliqueNoBotao: pedido.cliqueNoBotao,
        centro: pedido.centro,
        posicao: null,
        quantidadeDeItens: null,
        escolhido: null,
        metodo: null,
        presente: null,
        motivo: null,
      };
      tentativaBotaoAz = tentativa;
      gravarDiagnosticoBotaoAz(tentativa);
      const vista = pedido.cliqueNoBotao ? janelas.vistaDaConta(contaId) : null;
      if (vista === null || vista.webContents.isDestroyed()) {
        return;
      }
      itensDoBotaoAz(contaId)
        .then((itens) => {
          if (vista.webContents.isDestroyed()) {
            return;
          }
          // Posição do botão na janela, presa dentro da área dela: o menu não nasce fora da janela.
          const area = janelas.janela.getContentBounds();
          const posicao = prenderPosicaoNaJanela(
            calcularPosicaoMenuRespostas(pedido.retangulo, vista.getBounds(), itens.length),
            { largura: area.width, altura: area.height }
          );
          tentativa.posicao = posicao;
          tentativa.quantidadeDeItens = itens.length;
          gravarDiagnosticoBotaoAz(tentativa);
          Menu.buildFromTemplate(itens).popup({ window: janelas.janela, x: posicao.x, y: posicao.y });
        })
        .catch(() => {
          console.error('[Arthena Hub] Não consegui abrir o menu do botão Az.');
        });
    });
    /** Só as contas do WhatsApp recebem o chip do lead e a nota rápida: as páginas do Telegram e do Instagram não ouvem esses canais. */
    function ehContaDoWhatsApp(contaId: ContaId): boolean {
      const conta = listarContas().find((item) => item.id === contaId);
      return conta !== undefined && plataformaDaConta(conta) === 'whatsapp';
    }
    // Etapa do lead da conversa aberta, para o chip do botão Az. Só a etapa e o nome vão para a página.
    const contatoDoChip = new Map<ContaId, string | null>();
    async function atualizarEstadoDoLead(contaId: ContaId): Promise<void> {
      const vista = janelas.vistaDaConta(contaId);
      const contato = estadoPainel().contatoPorConta[contaId] ?? null;
      if (vista === null || vista.webContents.isDestroyed() || !ehContaDoWhatsApp(contaId)) {
        return;
      }
      let etapa: string | null = null;
      if (contato !== null) {
        const consulta = await servicoCrm.leadDaConversa(contaId);
        etapa = consulta.lead?.colunaNome ?? null;
      }
      // A pessoa pode ter trocado de conversa durante a consulta: a próxima mudança de contato refaz o envio.
      if ((estadoPainel().contatoPorConta[contaId] ?? null) !== contato || vista.webContents.isDestroyed()) {
        return;
      }
      vista.webContents.send(CANAIS.whatsapp.estadoLead, { etapa, nome: contato });
    }
    // Primeira linha da nota do contato aberto, para o chip Nota do cabeçalho. Só lê a nota e manda à página: nunca escreve.
    async function lerNotaRapida(contaId: ContaId, contato: string): Promise<EstadoNotaDaPagina> {
      // O telefone separa contatos com o mesmo nome: é o número do contato que a página mostra agora.
      const telefone = (await contatoDaNota(ponte, contaId, contato)).telefone;
      const nota = await servicoNotas.obter(contaId, contato, telefone);
      if (nota === null) {
        return { contato, previa: null, linha: null };
      }
      const linha = previaDaNota(nota.texto, LIMITE_LINHA_CHIP);
      if (linha === '') {
        return { contato, previa: null, linha: null };
      }
      return { contato, previa: previaDaNota(nota.texto, TAMANHO_PREVIA_NOTA), linha };
    }
    const leiturasDaNotaRapida = new Map<ContaId, number>();
    async function atualizarNotaRapida(contaId: ContaId): Promise<void> {
      const vista = janelas.vistaDaConta(contaId);
      if (vista === null || vista.webContents.isDestroyed() || !ehContaDoWhatsApp(contaId)) {
        return;
      }
      const contato = estadoPainel().contatoPorConta[contaId] ?? null;
      const numero = (leiturasDaNotaRapida.get(contaId) ?? 0) + 1;
      leiturasDaNotaRapida.set(contaId, numero);
      let estado: EstadoNotaDaPagina = { contato: null, previa: null, linha: null };
      if (contato !== null) {
        try {
          estado = await lerNotaRapida(contaId, contato);
        } catch {
          // Nota que não pôde ser lida: o chip some até a próxima leitura da conversa.
        }
      }
      // Uma leitura mais nova já começou, ou a conversa mudou durante a espera: este resultado não vale mais.
      if (
        leiturasDaNotaRapida.get(contaId) !== numero ||
        (estadoPainel().contatoPorConta[contaId] ?? null) !== contato ||
        vista.webContents.isDestroyed()
      ) {
        return;
      }
      vista.webContents.send(CANAIS.whatsapp.notaRapida, estado);
    }
    function sincronizarChips(): void {
      for (const conta of estadoPainel().contas) {
        const contato = estadoPainel().contatoPorConta[conta.id] ?? null;
        if (contatoDoChip.get(conta.id) !== contato) {
          contatoDoChip.set(conta.id, contato);
          void atualizarEstadoDoLead(conta.id);
          void atualizarNotaRapida(conta.id);
        }
      }
    }
    // A etapa também muda no CRM sem o contato mudar (mover, ganho): refaz a consulta da conta ativa de tempos em tempos.
    // A nota segue o mesmo ritmo: uma recarga da página do WhatsApp apaga o chip até a próxima passada.
    const atualizarChipsDaContaAtiva = (): void => {
      const ativa = contaAtivaId();
      if (ativa !== null) {
        void atualizarEstadoDoLead(ativa);
        void atualizarNotaRapida(ativa);
      }
    };
    // Com o Hub minimizado ou escondido ninguém vê o chip: a passada é pulada (poupa a página e o Nexus) e refeita assim
    // que a janela volta, para o chip não aparecer velho.
    const janelaVisivel = (): boolean =>
      !janelas.janela.isDestroyed() && janelas.janela.isVisible() && !janelas.janela.isMinimized();
    const relogioDoChip = setInterval(() => {
      if (janelaVisivel()) atualizarChipsDaContaAtiva();
    }, 60_000);
    janelas.janela.on('restore', atualizarChipsDaContaAtiva);
    janelas.janela.on('show', atualizarChipsDaContaAtiva);
    app.on('before-quit', () => clearInterval(relogioDoChip));
    // Não lidas: a conta soma o maior entre o título da página e a contagem lida pela página do WhatsApp.
    const avisosDeMensagem = new Set<Notification>();

    /** Badge do Dock (Mac) e ícone de sobreposição da barra de tarefas (Windows), com o total de não lidas. */
    function atualizarIconeDaBarra(total: number): void {
      if (process.platform === 'darwin') {
        app.setBadgeCount(total);
        return;
      }
      if (process.platform !== 'win32' || janelas.janela.isDestroyed()) {
        return;
      }
      if (total <= 0) {
        janelas.janela.setOverlayIcon(null, '');
        return;
      }
      janelas.janela.setOverlayIcon(nativeImage.createFromBuffer(gerarPngDoNumero(total)), descreverNaoLidas(total));
    }

    /** Aviso nativo de nova mensagem: mostra só o nome da conta, nunca o conteúdo da mensagem. */
    function notificarNovaMensagem(contaId: ContaId): void {
      // Lista atual: contas criadas depois da abertura do app também seguem a pausa do Instagram.
      const conta = listarContas().find((c) => c.id === contaId);
      const prefsInsta = servicoPreferenciasInsta.obter();
      // Modo Pausa vale para todas as contas (WhatsApp, Instagram e Telegram).
      if (modoPausaEstaAtivo(prefsInsta)) {
        return;
      }
      if (conta?.plataforma === 'instagram' && prefsInsta.notificacoesDesligadas) {
        return;
      }
      const nome = nomeDaConta(contaId);
      if (nome === null || !Notification.isSupported()) {
        return;
      }
      const titulo = 'Arthena Hub';
      const aviso = new Notification({ title: titulo, body: `Nova mensagem na conta ${nome}` });
      // Guarda a referência até o aviso fechar: sem ela, o clique pode se perder na coleta de lixo.
      avisosDeMensagem.add(aviso);
      aviso.on('click', () => {
        if (janelas.vistaDaConta(contaId) === null) {
          return;
        }
        definirContaAtiva(contaId);
        janelas.ativarConta(contaId);
        janelas.focar();
      });
      aviso.on('close', () => {
        avisosDeMensagem.delete(aviso);
      });
      aviso.show();
    }

    const servicoNaoLidas = criarServicoNaoLidas({
      publicar: (estado) => {
        janelas.enviarParaPainel(CANAIS.naoLidas.mudou, estado);
        atualizarIconeDaBarra(estado.total);
      },
      contaAtivaId,
      notificacoesDesligadas: () => {
        const zapDesligadas = servicoPreferencias.obter().notificacoesDesligadas;
        const prefsInsta = servicoPreferenciasInsta.obter();
        if (modoPausaEstaAtivo(prefsInsta)) {
          return [...new Set([...zapDesligadas, ...listarContas().map((c) => c.id)])];
        }
        if (prefsInsta.notificacoesDesligadas) {
          const idsInsta = listarContas().filter((c) => c.plataforma === 'instagram').map((c) => c.id);
          return [...new Set([...zapDesligadas, ...idsInsta])];
        }
        return zapDesligadas;
      },
      notificar: notificarNovaMensagem,
    });
    // Sem resposta: conversas individuais em que a última mensagem é do contato e já passaram de 2 horas. Só em memória.
    const servicoSemResposta = criarServicoSemResposta({
      publicar: (estado) => janelas.enviarParaPainel(CANAIS.semResposta.mudou, estado),
    });
    app.on('before-quit', () => servicoSemResposta.parar());
    // A página do WhatsApp informa quantas conversas têm não lidas na lista. Só o número: nenhum texto de conversa.
    // Foto de perfil do número, enviada pela página do WhatsApp: miniatura em data URL, ou o endereço da imagem
    // (quando a página não consegue lê-la). O endereço só é baixado se for do WhatsApp. Responde {ok: true} quando a
    // foto foi guardada; senão responde {ok: false, motivo} e grava o diagnóstico (ver falharFotoPerfil).
    ipcMain.handle(CANAIS.whatsapp.fotoPerfil, async (evento, dados: unknown): Promise<RespostaFotoPerfil> => {
      const campos = typeof dados === 'object' && dados !== null ? (dados as Record<string, unknown>) : {};
      const contaId = janelas.contaDaVista(evento.sender.id);
      if (contaId === null) {
        return falharFotoPerfil(null, 'A página que enviou a foto não pertence a uma conta aberta.', campos);
      }
      try {
        return await guardarFotoPerfil(contaId, campos);
      } catch (erro) {
        return falharFotoPerfil(contaId, `Erro inesperado ao guardar a foto (${nomeDoErro(erro)}).`, campos);
      }
    });
    async function guardarFotoPerfil(contaId: ContaId, campos: Record<string, unknown>): Promise<RespostaFotoPerfil> {
      // A própria página informa o motivo quando não conseguiu ler a foto: aqui só se grava o diagnóstico.
      if (typeof campos.motivo === 'string') {
        return falharFotoPerfil(contaId, campos.motivo, campos);
      }
      let foto = fotoPerfilValida(campos.dataUrl);
      if (foto === null) {
        const endereco = urlFotoPerfilValida(campos.url);
        if (endereco === null) {
          const motivo =
            campos.url === undefined
              ? 'A miniatura da foto não ficou no formato ou tamanho aceito pelo app.'
              : 'O endereço da foto não é do WhatsApp, em https.';
          return falharFotoPerfil(contaId, motivo, campos);
        }
        const baixada = await baixarFotoPerfil(endereco, sessaoDaConta(contaId));
        if (!baixada.ok) {
          return falharFotoPerfil(contaId, baixada.motivo, campos);
        }
        foto = baixada.dataUrl;
      }
      try {
        await servicoContas.salvarFotoPerfil(contaId, foto);
        const todasContas = await servicoContas.listar();
        substituirContas(comEstadoLogado(todasContas));
        // Deu certo: o diagnóstico antigo deixa de valer, então o arquivo some para não mostrar uma falha que já passou.
        await rm(join(caminhos.dados, 'diagnostico', 'foto-perfil.txt'), { force: true }).catch(() => undefined);
        return { ok: true };
      } catch (erro) {
        return falharFotoPerfil(contaId, `Não consegui guardar a foto na conta (${nomeDoErro(erro)}).`, campos);
      }
    }
    /** Sessão da conta: a mesma partição da janela do WhatsApp. Null se a conta não estiver aberta. */
    function sessaoDaConta(contaId: ContaId): Session | null {
      if (janelas.vistaDaConta(contaId) === null) {
        return null;
      }
      try {
        return session.fromPartition(particaoDaConta(contaId));
      } catch {
        return null;
      }
    }
    /** Grava o diagnóstico da foto em diagnostico/foto-perfil.txt (sobrescreve) e devolve a falha à página. */
    async function falharFotoPerfil(
      contaId: ContaId | null,
      motivo: string,
      campos: Record<string, unknown>
    ): Promise<RespostaFotoPerfil> {
      const esqueleto = typeof campos.esqueleto === 'string' ? campos.esqueleto : 'Esqueleto não enviado pela página.';
      const conteudo = montarDiagnosticoFoto({ dataHora: new Date(), contaId, motivo, esqueleto });
      try {
        const pasta = join(caminhos.dados, 'diagnostico');
        await mkdir(pasta, { recursive: true });
        await writeFile(join(pasta, 'foto-perfil.txt'), conteudo, 'utf8');
      } catch {
        console.error('[Arthena Hub] Não consegui gravar o diagnóstico da foto de perfil.');
      }
      return { ok: false, motivo: limparMotivo(motivo) };
    }
    ipcMain.on(CANAIS.whatsapp.naoLidas, (evento, dados: unknown) => {
      const contaId = janelas.contaDaVista(evento.sender.id);
      const quantidade = lerQuantidadeDaPagina(dados);
      if (contaId === null || quantidade === null) {
        return;
      }
      servicoNaoLidas.registrarContagemDaPagina(contaId, quantidade);
    });
    // Lista de conversas sem resposta, lida pela página do WhatsApp (só números, nomes e horas; nunca texto de mensagem).
    ipcMain.on(CANAIS.whatsapp.semResposta, (evento, dados: unknown) => {
      const contaId = janelas.contaDaVista(evento.sender.id);
      if (contaId === null) {
        return;
      }
      servicoSemResposta.registrar(contaId, dados);
    });
    // Atalho Ctrl+Shift+X na página do WhatsApp: inverte o modo privacidade. Salvar avisa o painel e todas as páginas.
    ipcMain.on(CANAIS.whatsapp.alternarModoPrivacidade, (evento) => {
      if (janelas.contaDaVista(evento.sender.id) === null) {
        return;
      }
      try {
        servicoPreferencias.salvar({ modoPrivacidade: !servicoPreferencias.obter().modoPrivacidade });
      } catch {
        console.error('Não consegui trocar o modo privacidade.');
      }
    });
    // Layout: a página do WhatsApp pede o modo ao abrir. Nos modos vertical e celular ela mostra a lista ou a conversa
    // em tela cheia (modo app), com a coluna de ícones do WhatsApp à esquerda.
    ipcMain.handle(CANAIS.whatsapp.pedirModoLayout, async () => janelas.modoLayout());
    // Ctrl+C com o visualizador de imagem aberto: copia a imagem no ponto que a página informa e avisa com "Copiado.".
    ipcMain.on(CANAIS.whatsapp.copiarImagemAberta, (evento, dados: unknown) => {
      if (janelas.contaDaVista(evento.sender.id) === null) {
        return;
      }
      const ponto = lerPontoDaImagem(dados);
      if (ponto === null) {
        return;
      }
      evento.sender.copyImageAt(ponto.x, ponto.y);
      evento.sender.send(CANAIS.whatsapp.aviso, { ok: true, mensagem: AVISO_COPIADO });
    });
    // Lembretes de retorno: o aviso nativo abre a conta do contato e pede à página a linha dele (clique).
    const avisosDeRetorno = new Set<Notification>();
    const servicoLembretes = criarServicoLembretes({
      caminhos,
      // Sem suporte a avisos no sistema, o lembrete não é marcado como avisado: fica para quando puder avisar.
      podeNotificar: () => Notification.isSupported(),
      notificar: (lembrete) => {
        if (!Notification.isSupported()) {
          return;
        }
        const aviso = new Notification({ title: `Retorno com ${lembrete.contato}`, body: lembrete.motivo });
        // Guarda a referência até o aviso fechar: sem ela, o clique pode se perder na coleta de lixo.
        avisosDeRetorno.add(aviso);
        aviso.on('click', () => {
          abrirConversaDoAviso(lembrete.contaId, lembrete.contato, telefoneDoContato(lembrete.contato));
        });
        aviso.on('close', () => {
          avisosDeRetorno.delete(aviso);
        });
        aviso.show();
      }
    });
    app.on('before-quit', () => {
      servicoLembretes.pararVerificacao();
    });
    // Verificação a cada 30 s. A primeira passada roda na abertura: lembretes atrasados avisam uma vez.
    void servicoLembretes.iniciarVerificacao();
    registrarIpcPreferencias(canalDoPainel, servicoPreferencias);
    registrarIpcLembretes(canalDoPainel, servicoLembretes);
    canalDoPainel(CANAIS.naoLidas.obter, async () => servicoNaoLidas.obter());
    canalDoPainel(CANAIS.semResposta.obter, async () => servicoSemResposta.obter());
    // Painel pede para abrir uma conversa da lista: a conta vira a ativa e a página clica na linha (como o aviso de lembrete).
    // Nunca envia mensagem.
    canalDoPainel(CANAIS.semResposta.abrir, async (entrada) => {
      const dados = lerObjeto(entrada);
      const contaId = lerTexto(dados.contaId);
      garantirConta(contaId);
      const conta = listarContas().find((item) => item.id === contaId);
      if (conta !== undefined && plataformaDaConta(conta) !== 'whatsapp') {
        throw new ErroApp('Essa conta não é do WhatsApp. Escolha uma conta do WhatsApp.', 'CONTA_NAO_WHATSAPP');
      }
      const pedido = validarPedidoAbrirSemResposta(dados);
      if (pedido === null) {
        throw dadosInvalidos();
      }
      const vista = janelas.vistaDaConta(contaId);
      if (vista === null || vista.webContents.isDestroyed()) {
        throw new ErroApp('A conta ainda não está pronta. Tente de novo em instantes.', 'CONTA_SEM_PAGINA');
      }
      definirContaAtiva(contaId);
      janelas.ativarConta(contaId);
      janelas.focar();
      vista.webContents.send(CANAIS.whatsapp.abrirLinha, { nome: pedido.nome, telefone: pedido.telefone });
      return undefined;
    });

    async function pastaDeDownloadsInsta(contaId: ContaId): Promise<string> {
      const todas = await servicoContas.listar();
      const conta = todas.find((c) => c.id === contaId);
      const base = servicoPreferenciasInsta.obter().pastaDownloads ?? caminhosInsta.downloads;
      return join(base, nomeParaPasta(conta?.usuario ?? conta?.nome ?? 'conta'));
    }
    const arquivoHistoricoInsta = (contaId: ContaId): string => join(pastaDaContaInsta(caminhosInsta, contaId), 'downloads.json');
    const servicoBaixar = criarServicoBaixar({
      cliente: clienteDaConta,
      gravarArquivo: (url, caminho, contaId) => baixarArquivoDaConta(contaId, url, caminho),
      // Legenda em UTF-8 com BOM e CRLF: o Bloco de Notas mostra os acentos.
      gravarTexto: (caminho, texto) => writeFile(caminho, '\uFEFF' + texto.replace(/\r?\n/g, '\r\n'), 'utf8'),
      pastaDaConta: async (contaId) => {
        const pasta = await pastaDeDownloadsInsta(contaId);
        await mkdir(pasta, { recursive: true });
        return pasta;
      },
      lerHistorico: (contaId) => lerJson<RegistroDownload[]>(arquivoHistoricoInsta(contaId), []),
      acrescentarHistorico: (contaId, registro) =>
        alterarJson<RegistroDownload[]>(arquivoHistoricoInsta(contaId), [], (atual) => [registro, ...atual].slice(0, LIMITE_HISTORICO)),
      contaExiste: (contaId) => listarContas().some((c) => c.id === contaId),
      agora: () => new Date(),
      novoId: () => randomUUID(),
      juntar: (...partes) => join(...partes),
      obterMidiaDaPagina: (contaId) => obterMidiaDaPagina(contaId)
    });

    const arquivoSeguidoresInsta = (contaId: ContaId): string => join(pastaDaContaInsta(caminhosInsta, contaId), 'seguidores.json');
    const servicoSeguidores = criarServicoSeguidores({
      pagina: criarLeitorDaPagina(esperaInsta),
      espera: esperaInsta,
      usuarioGuardado: (contaId) => {
        const c = listarContas().find((x) => x.id === contaId);
        return c?.usuario ?? null;
      },
      lerUsuarioDaPagina: async (contaId) => {
        await salvarPerfilDaPagina(contaId);
        const c = listarContas().find((x) => x.id === contaId);
        return c?.usuario ?? null;
      },
      lerSnapshots: (contaId) => lerJson<SnapshotSeguidores[]>(arquivoSeguidoresInsta(contaId), []),
      gravarSnapshots: async (contaId, lista) => {
        await alterarJson<SnapshotSeguidores[]>(arquivoSeguidoresInsta(contaId), [], () => lista);
      },
      esperar: () => new Promise<void>((resolver) => setTimeout(resolver, 1200 + Math.random() * 1400)),
      agora: () => new Date(),
      emitirProgresso: (progresso) => janelas.enviarParaPainel(CANAIS_INSTA.seguidores.progresso, progresso),
      gravarTexto: async (nomeArquivo, conteudo) => {
        const arquivo = join(caminhosInsta.exportacoes, nomeArquivo);
        await mkdir(dirname(arquivo), { recursive: true });
        await writeFile(arquivo, conteudo, 'utf8');
        return arquivo;
      },
      contaExiste: (contaId) => listarContas().some((c) => c.id === contaId),
      estaLogada: (contaId) => logadasInsta.has(contaId),
      limitePorLeitura: 30_000
    });

    servicoPreferenciasInsta.aoMudar((preferencias) => {
      const config = {
        velocidadePadrao: preferencias.velocidadePadrao,
        somLigadoPadrao: preferencias.somLigadoPadrao,
        avancarReelsSozinho: preferencias.avancarReelsSozinho,
        modoFoco: preferencias.modoFoco === true,
      };
      for (const c of listarContas()) {
        if (c.plataforma === 'instagram') {
          for (const vista of janelas.vistasDasAbasDaConta(c.id)) {
            if (vista && !vista.webContents.isDestroyed()) {
              vista.webContents.send(CANAIS_INSTA.pagina.playerConfigMudou, config);
              if (config.modoFoco && rotaBloqueadaModoFoco(vista.webContents.getURL())) {
                vista.webContents.loadURL(URL_DESTINO_MODO_FOCO).catch(() => undefined);
              }
            }
          }
        }
      }
    });

    const LIMITE_CSS_PAGINA_BYTES = 50 * 1024;
    const contaDoPedidoDaPaginaInsta = (evento: Electron.IpcMainInvokeEvent): ContaId | null => {
      if (evento.senderFrame !== evento.sender.mainFrame) return null;
      return janelas.contaDaVista(evento.sender.id);
    };
    ipcMain.handle(CANAIS_INSTA.pagina.playerConfig, async (evento) => {
      if (contaDoPedidoDaPaginaInsta(evento) === null) return null;
      const preferencias = servicoPreferenciasInsta.obter();
      return {
        velocidadePadrao: preferencias.velocidadePadrao,
        somLigadoPadrao: preferencias.somLigadoPadrao,
        avancarReelsSozinho: preferencias.avancarReelsSozinho,
        modoFoco: preferencias.modoFoco === true,
      };
    });
    ipcMain.handle(CANAIS_INSTA.baixar.daPagina, async (evento): Promise<{ ok: boolean; mensagem: string }> => {
      const contaId = contaDoPedidoDaPaginaInsta(evento);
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
    ipcMain.handle(CANAIS_INSTA.pagina.inserirCss, async (evento, css: unknown): Promise<boolean> => {
      if (typeof css !== 'string' || Buffer.byteLength(css, 'utf8') >= LIMITE_CSS_PAGINA_BYTES) return false;
      if (contaDoPedidoDaPaginaInsta(evento) === null) return false;
      await evento.sender.insertCSS(css);
      return true;
    });
    ipcMain.handle(CANAIS_INSTA.pagina.diagnosticoBarra, async (evento, dados: unknown): Promise<boolean> => {
      if (contaDoPedidoDaPaginaInsta(evento) === null) return false;
      await registrarDiagnosticoDaBarra(caminhos.dados, dados);
      return true;
    });

    const janelasInstaAdapter: JanelasInsta = {
      janela: janelas.janela,
      vistaDoPainel: janelas.vistaDoPainel,
      criarVistaDaConta: (conta) => janelas.criarVistaDaConta(conta as unknown as Conta),
      removerVistaDaConta: (id) => void janelas.removerVistaDaConta(id),
      ativarConta: (id) => janelas.ativarConta(id),
      recolher: (v) => janelas.recolher(v),
      refazerLayout: () => {},
      enviarParaPainel: (canal, dados) => janelas.enviarParaPainel(canal, dados),
      vistaDaConta: (id) => janelas.vistaDaConta(id),
      vistaDaAbaAtiva: (id) => janelas.vistaDaAbaAtiva(id),
      vistasDasAbasDaConta: (id) => janelas.vistasDasAbasDaConta(id),
      contaDaVista: (id) => janelas.contaDaVista(id),
      recarregarConta: (id) => janelas.recarregarConta(id),
      abrirPerfilNaConta: (id, u) => janelas.abrirPerfilNaConta?.(id, u),
      ehVistaDoPainel: (id) => janelas.ehVistaDoPainel(id),
      focar: () => janelas.focar(),
      estadoDasAbas: () => janelas.estadoDasAbas(),
      ativarAba: (id) => janelas.ativarAba(id),
      fecharAba: (id) => janelas.fecharAba(id),
      novaAbaDaContaAtiva: () => janelas.novaAbaDaContaAtiva(),
      abrirAbaNaConta: (id, endereco) => janelas.abrirAbaNaConta(id, endereco),
      fecharAbasExtrasDaConta: (id) => janelas.fecharAbasExtrasDaConta(id),
      voltarAba: () => janelas.voltarAba(),
      avancarAba: () => janelas.avancarAba(),

    };

    const servicoContasInsta: ServicoContasInsta = {
      async listar() {
        const todas = await servicoContas.listar();
        return todas
          .filter((c) => c.plataforma === 'instagram')
          .map((c) => ({
            id: c.id,
            nome: c.nome,
            usuario: c.usuario ?? null,
            fotoPerfil: c.fotoPerfil,
            fotoPersonalizada: c.fotoPersonalizada,
            criadaEm: c.criadaEm,
            logada: logadasInsta.has(c.id)
          }));
      },
      async criar(dados) {
        const criada = await servicoContas.criar({
          nome: dados?.nome ?? 'Instagram',
          plataforma: 'instagram',
          usuario: undefined
        });
        return {
          id: criada.id,
          nome: criada.nome,
          usuario: criada.usuario ?? null,
          fotoPerfil: criada.fotoPerfil,
          fotoPersonalizada: criada.fotoPersonalizada,
          criadaEm: criada.criadaEm,
          logada: false
        };
      },
      async renomear(id, nome) {
        const atualizada = await servicoContas.renomear(id, nome);
        return {
          id: atualizada.id,
          nome: atualizada.nome,
          usuario: atualizada.usuario ?? null,
          fotoPerfil: atualizada.fotoPerfil,
          fotoPersonalizada: atualizada.fotoPersonalizada,
          criadaEm: atualizada.criadaEm,
          logada: logadasInsta.has(id)
        };
      },
      async salvarPerfil(id, perfil) {
        await servicoContas.salvarUsuarioInstagram(id, perfil.usuario);
        if (perfil.fotoPerfil) {
          await servicoContas.salvarFotoPerfil(id, perfil.fotoPerfil);
        }
        const todas = await servicoContas.listar();
        const c = todas.find((item) => item.id === id);
        if (!c) throw new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
        return {
          id: c.id,
          nome: c.nome,
          usuario: c.usuario ?? null,
          fotoPerfil: c.fotoPerfil,
          fotoPersonalizada: c.fotoPersonalizada,
          criadaEm: c.criadaEm,
          logada: logadasInsta.has(id)
        };
      },
      async definirFotoPersonalizada(id, dataUrl) {
        const c = await servicoContas.definirFotoPersonalizada(id, dataUrl);
        return {
          id: c.id,
          nome: c.nome,
          usuario: c.usuario ?? null,
          fotoPerfil: c.fotoPerfil,
          fotoPersonalizada: c.fotoPersonalizada,
          criadaEm: c.criadaEm,
          logada: logadasInsta.has(id)
        };
      },
      async remover(id) {
        await servicoContas.remover(id);
      }
    };

    registrarIpcInsta({
      caminhos: caminhosInsta,
      janelas: () => janelasInstaAdapter,
      servicoContas: servicoContasInsta,
      servicoPreferencias: servicoPreferenciasInsta,
      servicoBaixar,
      servicoSeguidores,
      pastaDeDownloads: pastaDeDownloadsInsta,
      testarConexao: (contaId) =>
        testarConexaoComInstagram(contaId, {
          pastaDeDados: caminhosInsta.dados,
          agora: () => new Date(),
          esperar: (ms) => new Promise<void>((resolver) => setTimeout(resolver, ms)),
          espera: esperaInsta
        })
    });

    canalDoPainel(CANAIS_INSTA.abas.estado, async () => janelas.estadoDasAbas());
    canalDoPainel(CANAIS_INSTA.abas.ativar, async (entrada) => {
      janelas.ativarAba(lerTexto(lerObjeto(entrada).id));
    });
    canalDoPainel(CANAIS_INSTA.abas.fechar, async (entrada) => {
      janelas.fecharAba(lerTexto(lerObjeto(entrada).id));
    });
    canalDoPainel(CANAIS_INSTA.abas.nova, async () => {
      janelas.novaAbaDaContaAtiva();
    });
    canalDoPainel(CANAIS_INSTA.abas.novaCelular, async () => {
      if (!janelas.novaAbaCelularDaContaAtiva()) {
        throw new ErroApp('Abra uma conta do Instagram e feche uma aba se já houver muitas abertas.', 'LIMITE_ABAS');
      }
    });
    // Postar no story a partir do post aberto: baixa, copia o caminho do arquivo e abre a aba em Modo celular. O
    // usuário cria o story e escolhe o arquivo. O app nunca publica nada sozinho.
    canalDoPainel(CANAIS_INSTA.baixar.paraStory, async (entrada) => {
      const contaId = lerTexto(lerObjeto(entrada).contaId);
      if (!listarContas().some((c) => c.id === contaId)) throw new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
      const vista = janelas.vistaDaAbaAtiva(contaId);
      const registro = await servicoBaixar.baixarDoUrlAberto(
        contaId,
        vista === null || vista.webContents.isDestroyed() ? null : vista.webContents.getURL()
      );
      janelas.enviarParaPainel(CANAIS_INSTA.baixar.concluido, registro);
      const primeiro = registro.arquivos.at(0);
      if (primeiro !== undefined) clipboard.writeText(primeiro);
      if (!janelas.novaAbaCelularDaContaAtiva()) {
        throw new ErroApp('Baixei o post, mas não consegui abrir a aba celular. Feche uma aba e tente de novo.', 'LIMITE_ABAS');
      }
      return registro;
    });
    canalDoPainel(CANAIS_INSTA.abas.voltar, async () => janelas.voltarAba());
    canalDoPainel(CANAIS_INSTA.abas.avancar, async () => janelas.avancarAba());

    // ---------- Publicar (Instagram Web da própria conta, sem API oficial) ----------
    // Prepara arquivo e legenda na aba em Modo celular e para antes do botão de publicar. Os lembretes saem no horário,
    // avisam e preparam de novo. Nada aqui clica em Compartilhar: essa parte é sempre do usuário.
    const fluxoPublicacao = criarFluxoPublicacao({
      abrirAba: (contaId, endereco) => {
        if (!janelas.abrirAbaNaConta(contaId, endereco, true)) return null;
        const vista = janelas.vistaDaAbaAtiva(contaId);
        return vista === null || vista.webContents.isDestroyed() ? null : vista.webContents;
      },
      copiarTexto: (texto) => clipboard.writeText(texto),
      emitir: (progresso) => janelas.enviarParaPainel(CANAIS_INSTA.publicar.progresso, progresso)
    });
    const avisosDePublicar = new Set<Notification>();
    const servicoPublicacao = criarServicoPublicacao({
      arquivoDaConta: (contaId, nome) => join(pastaDaContaInsta(caminhosInsta, contaId), nome),
      lerJson,
      alterarJson,
      lerArquivo: (caminho) => lerArquivoDePublicacao(caminho),
      nomeDaConta: (contaId) => listarContas().find((conta) => conta.id === contaId)?.nome ?? null,
      contaExiste: (contaId) => listarContas().some((conta) => conta.id === contaId && plataformaDaConta(conta) === 'instagram'),
      listarContaIds: () => listarContas().filter((conta) => plataformaDaConta(conta) === 'instagram').map((conta) => conta.id),
      prepararFluxo: (pedido) => fluxoPublicacao.preparar(pedido),
      notificar: (aviso) => {
        if (!Notification.isSupported()) return;
        const notificacao = new Notification({ title: aviso.titulo, body: aviso.corpo });
        // Guarda a referência até o aviso fechar: sem ela, o clique pode se perder na coleta de lixo.
        avisosDePublicar.add(notificacao);
        notificacao.on('click', () => {
          if (janelas.vistaDaConta(aviso.contaId) === null) return;
          definirContaAtiva(aviso.contaId);
          janelas.ativarConta(aviso.contaId);
          mostrarNoPainel(CANAIS_INSTA.painel.pedidoAba, 'publicar');
        });
        notificacao.on('close', () => avisosDePublicar.delete(notificacao));
        notificacao.show();
      },
      avisarMudanca: (contaId) => janelas.enviarParaPainel(CANAIS_INSTA.publicar.mudou, { contaId }),
      agora: () => Date.now(),
      novoId: () => randomUUID(),
      agendar: (passo, intervaloMs) => {
        const temporizador = setInterval(passo, intervaloMs);
        return () => clearInterval(temporizador);
      }
    });
    app.on('before-quit', () => {
      servicoPublicacao.pararVerificacao();
    });
    registrarIpcPublicacao(canalDoPainel, {
      servico: servicoPublicacao,
      escolherCaminhos: (tipo) =>
        janelas.aguardarEscolhaDeArquivo(async () => {
          const escolha = await dialog.showOpenDialog({
            title: 'Escolher arquivos para publicar',
            properties: tipo === 'post' ? ['openFile', 'multiSelections'] : ['openFile'],
            filters: [{ name: 'Fotos e vídeos', extensions: extensoesDoSeletor(tipo) }]
          });
          return escolha.canceled ? [] : escolha.filePaths;
        }),
      copiarTexto: (texto) => clipboard.writeText(texto)
    });

    for (const conta of contas) {
      janelas.criarVistaDaConta(conta);
    }
    janelas.ativarConta(contaAtivaId());
    // Lembretes de publicação vencidos com o app fechado saem agora, uma vez só. Só depois das abas existirem.
    servicoPublicacao.iniciarVerificacao();
    aoMudarEstado((estado) => {
      janelas.enviarParaPainel(CANAIS.painel.estadoMudou, estado);
      sincronizarChips();
      // v1.1b: conta removida deixa de contar nas não lidas.
      servicoNaoLidas.sincronizarContas(estado.contas.map((conta) => conta.id));
      servicoSemResposta.sincronizarContas(estado.contas.map((conta) => conta.id));
      const contasInsta = estado.contas
        .filter((c) => c.plataforma === 'instagram')
        .map((c) => ({
          id: c.id,
          nome: c.nome,
          usuario: c.usuario ?? null,
          fotoPerfil: c.fotoPerfil,
          fotoPersonalizada: c.fotoPersonalizada,
          criadaEm: c.criadaEm,
          logada: logadasInsta.has(c.id)
        }));
      substituirContasInsta(contasInsta);
      if (estado.contaAtivaId) {
        definirContaAtivaInsta(estado.contaAtivaId);
      }
    });

    registrarIpc({
      caminhos,
      janelas: () => janelas,
      ponte,
      servicoContas,
      servicoNotas,
      servicoCrm,
      servicoRespostas,
      inserirResposta: inserirRespostaNaCaixa,
      servicoAudios,
      servicoConfiguracoes,
      abrirSobre: () =>
        abrirJanelaSobre({
          janelaPai: janelas.janela,
          caminhoPreloadPainel,
          urlPainel,
          caminhoPainelHtml,
        }),
      remetenteAutorizado: (id) => janelas.ehVistaDoPainel(id) || ehJanelaSobre(id),
      aoRemoverConta: (id) => servicoSeguidores.cancelar(id),
    });
  } catch (erro) {
    console.error('Não consegui iniciar o Arthena Hub.', codigoDoErro(erro));
    // Sem a mensagem, o app só "não abre". Mostra o código para o suporte antes de sair.
    dialog.showErrorBox(
      'O Arthena Hub não conseguiu abrir',
      `Algo falhou ao iniciar (código: ${codigoDoErro(erro)}). Feche e abra o app de novo. Se repetir, reinicie o computador e envie este código ao suporte.`
    );
    app.quit();
  }
}
