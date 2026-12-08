import { join } from 'node:path';
import { existsSync } from 'node:fs';
import {
  app,
  BaseWindow,
  BrowserWindow,
  Menu,
  WebContentsView,
  clipboard,
  ipcMain,
  screen,
  session,
  shell,
  systemPreferences,
  type MenuItemConstructorOptions,
  type WebContents,
} from 'electron';
import { CANAIS } from '../core/canais';
import { idContaValido, particaoDaConta, plataformaDaConta } from '../core/contas';
import { ErroApp } from '../core/erros';
import { ehEnderecoDoTelegram } from '../core/telegram';
import type { Conta, ContaId, EstadoLayoutPainel, ModoLayout, PlataformaConta } from '../core/tipos';
import {
  ALTURA_BARRA_ABAS,
  ID_ABA_PRINCIPAL,
  type EstadoAbas,
  abaAtivaAoFechar,
  abaParaMostrar,
  podeAbrirAba,
  podeFecharAba,
  retanguloModoCelular,
  rotuloDaAba,
  USER_AGENT_CELULAR,
} from '../insta/nucleo/abas';
import { CANAIS_INSTA } from '../insta/nucleo/canais';
import { itensDoMenuDaPagina } from '../insta/principal/menu-pagina';
import { hostDentroDoApp } from '../insta/principal/navegacao';
import { ALTURA_MINIMA_HUB, LARGURA_MINIMA_HUB, calcularLayoutHub, pedeModoCelularNoInstagram } from './layout-responsivo';
import { permissaoDoTelegramLiberada } from './permissoes-telegram';
import type { ServicoPreferencias } from './preferencias-servico';
import { pausarVideosAoEsconder, silenciarEscondida } from './som-em-segundo-plano';
import { vigiarFalhasDaTela } from './recuperacao-falhas';

export { LARGURA_PAINEL, LARGURA_PAINEL_RECOLHIDO, LARGURA_TRILHO, calcularLayout } from './layout-janelas';
export type { LayoutJanela, ParametrosLayout, RetanguloVista } from './layout-janelas';

/** Tamanho do menu de botão direito de uma conta. É uma janela própria, porque a faixa de contas tem só 64 px de largura. */
export const LARGURA_MENU_CONTA = 288;
/** Cabe a lista com até sete opções (inclui Trocar foto e Usar a foto do WhatsApp). */
export const ALTURA_MENU_CONTA = 444;

/** Cor de fundo das telas do painel: o escuro neutro (igual à faixa de contas), para não aparecer tela branca enquanto a página carrega. */
const COR_FUNDO = '#0e0e0e';

/**
 * Canais que pedem ao usuário a tela do painel (configurações, número novo, notas, CRM). Nos modos vertical
 * e celular o painel está numa gaveta fechada: o pedido abre a gaveta antes de chegar ao painel.
 */
const CANAIS_QUE_PEDEM_O_PAINEL = new Set<string>([
  CANAIS.painel.pedidoConfiguracoes,
  CANAIS.painel.pedidoNovaConta,
  CANAIS.painel.pedidoRespostas,
  CANAIS.notas.abrir,
  CANAIS.crm.pedidoDoMenu,
  CANAIS.crm.contatoSemLead,
  CANAIS.crm.projetoNecessario,
  CANAIS.lembretes.pedidoMenu,
]);

/** Permissões que as páginas podem usar. Qualquer outra pedida pelo site é negada. */
const PERMISSOES_PERMITIDAS = new Set<string>(['notifications', 'clipboard-sanitized-write']);

/** Espera até a janela parar de mudar de largura antes de trocar o modo celular da aba normal (evita recarga a cada passo). */
const ATRASO_MODO_CELULAR_MS = 400;

/**
 * Modo celular de uma página (Chrome DevTools Protocol): identificador de iPhone, toque e tela de celular com a largura
 * real da vista. Com ele o Instagram serve o layout de celular, em que o balão de comentários abre a tela de comentários.
 * Fica ligado nas abas em Modo celular e, na aba normal do Instagram, enquanto a janela estiver estreita (ver
 * sincronizarModoCelularDaAba). Mesma partição: sessão e cookies não mudam.
 */
const modoCelularDasPaginas = new WeakMap<WebContents, { ligado: boolean }>();

/** A página está em modo celular agora. */
function modoCelularLigado(conteudo: WebContents): boolean {
  return modoCelularDasPaginas.get(conteudo)?.ligado === true;
}

/** Manda a emulação de celular para a página. Falha aqui não derruba a aba: ela segue com o identificador de iPhone. */
async function aplicarEmulacaoCelular(conteudo: WebContents): Promise<void> {
  if (conteudo.isDestroyed()) return;
  const depurador = conteudo.debugger;
  try {
    if (!depurador.isAttached()) depurador.attach('1.3');
    await depurador.sendCommand('Emulation.setUserAgentOverride', { userAgent: USER_AGENT_CELULAR, platform: 'iPhone' });
    await depurador.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await depurador.sendCommand('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' });
    await depurador.sendCommand('Emulation.setDeviceMetricsOverride', {
      width: 0,
      height: 0,
      deviceScaleFactor: 0,
      mobile: true,
    });
  } catch (erro) {
    console.error('Modo celular: não consegui ligar a emulação.', motivoDoErro(erro));
  }
}

/** Solta a emulação. Desanexar o depurador desfaz os overrides dessa sessão (identificador, toque e tamanho da tela). */
function soltarEmulacaoCelular(conteudo: WebContents): void {
  if (conteudo.isDestroyed()) return;
  try {
    if (conteudo.debugger.isAttached()) conteudo.debugger.detach();
  } catch (erro) {
    console.error('Modo celular: não consegui desligar a emulação.', motivoDoErro(erro));
  }
}

/**
 * Liga ou desliga o modo celular da página. Ligar põe o identificador de iPhone já no processo (a primeira requisição
 * sai com ele) e manda a emulação. Desligar volta ao identificador de desktop e solta a emulação.
 */
function definirModoCelularDaPagina(conteudo: WebContents, ligado: boolean): void {
  if (conteudo.isDestroyed()) return;
  const estado = modoCelularDasPaginas.get(conteudo);
  if (estado === undefined) {
    if (!ligado) return;
    modoCelularDasPaginas.set(conteudo, { ligado: true });
    // A emulação vale por documento em alguns casos: reaplica a cada navegação principal enquanto estiver ligada.
    conteudo.on('did-start-navigation', (_evento, _url, _naPagina, principal) => {
      if (principal && modoCelularLigado(conteudo)) void aplicarEmulacaoCelular(conteudo);
    });
  } else {
    if (estado.ligado === ligado) return;
    estado.ligado = ligado;
  }
  if (ligado) {
    conteudo.setUserAgent(USER_AGENT_CELULAR);
    void aplicarEmulacaoCelular(conteudo);
  } else {
    conteudo.setUserAgent(userAgentChrome());
    soltarEmulacaoCelular(conteudo);
  }
}

/** Endereço da própria página do Instagram (https em instagram.com ou subdomínio). */
function origemDoInstagram(url: string | undefined): boolean {
  if (typeof url !== 'string') return false;
  try {
    const endereco = new URL(url);
    return endereco.protocol === 'https:' && (endereco.hostname === 'instagram.com' || endereco.hostname.endsWith('.instagram.com'));
  } catch {
    return false;
  }
}

/** Pedido de microfone vindo do WhatsApp Web: só áudio (nunca câmera) e só da origem do WhatsApp. */
function microfoneDoWhatsApp(url: string | undefined, tipos: readonly string[] | undefined, urlBase: URL): boolean {
  if (!url || !tipos || tipos.length === 0 || tipos.some((tipo) => tipo !== 'audio')) {
    return false;
  }
  try {
    return new URL(url).origin === urlBase.origin;
  } catch {
    return false;
  }
}

/** No Mac o sistema também precisa liberar o microfone para o app. No Windows a resposta é direta. */
function liberarMicrofoneNoSistema(): Promise<boolean> {
  if (process.platform !== 'darwin') {
    return Promise.resolve(true);
  }
  return systemPreferences.askForMediaAccess('microphone').catch(() => false);
}

export interface Janelas {
  janela: BaseWindow;
  vistaDoPainel: WebContentsView;
  criarVistaDaConta(conta: Conta): void;
  removerVistaDaConta(id: ContaId): Promise<void>;
  ativarConta(id: ContaId | null): void;
  recolher(valor: boolean): void;
  /** Abre (true) ou fecha (false) a gaveta do painel. Só tem efeito nos modos vertical e celular. */
  gaveta(aberta: boolean): void;
  /** Abre a gaveta do painel quando ele precisa aparecer e o modo não é o largo. */
  revelarPainel(): void;
  /** Estado do layout para o painel: modo, gaveta e lado do painel. */
  estadoLayout(): EstadoLayoutPainel;
  /** Modo atual do layout da janela (largo, vertical ou celular). */
  modoLayout(): ModoLayout;
  enviarParaPainel(canal: string, dados: unknown): void;
  vistaDaConta(id: ContaId): WebContentsView | null;
  contaDaVista(webContentsId: number): ContaId | null;
  /** Recarrega a página ativa da conta, sem apagar a sessão. */
  recarregarConta(id: ContaId): void;
  abrirPerfilNaConta?(id: ContaId, usuario: string): void;
  ehVistaDoPainel(webContentsId: number): boolean;
  focar(): void;
  /** Roda um seletor de arquivo sem deixar o menu do número fechar enquanto ele está aberto. */
  aguardarEscolhaDeArquivo<T>(escolha: () => Promise<T>): Promise<T>;
  // Métodos de abas do Instagram
  vistasDasAbasDaConta(id: ContaId): WebContentsView[];
  estadoDasAbas(): EstadoAbas;
  ativarAba(abaId: string): void;
  fecharAba(abaId: string): void;
  novaAbaDaContaAtiva(): boolean;
  abrirAbaNaConta(id: ContaId, endereco?: string, celular?: boolean): boolean;
  /** Abre uma aba em Modo celular na conta ativa (Instagram). Falso se não houver conta do Instagram ou no limite. */
  novaAbaCelularDaContaAtiva(endereco?: string): boolean;
  /** A aba que está na tela da conta (a principal, se a conta só tem uma). Nulo sem vista. */
  vistaDaAbaAtiva(id: ContaId): WebContentsView | null;
  fecharAbasExtrasDaConta(id: ContaId): void;
  voltarAba(): void;
  avancarAba(): void;
  // Modo dormir: a conta fora da tela fecha a página para liberar memória e reabre ao ser escolhida.
  /** Conta que está na tela agora, ou null. */
  contaAtivaId(): ContaId | null;
  /** Contas com a página aberta (acordadas). */
  contasAcordadas(): ContaId[];
  /** Contas dormindo (página fechada, sessão guardada). */
  contasDormindo(): ContaId[];
  contaDormindo(id: ContaId): boolean;
  /** Último momento em que a conta esteve na tela. Nulo se a conta não existe. */
  ultimaAtividadeDaConta(id: ContaId): number | null;
  /** true se alguma página da conta está tocando som agora (mensagem de voz, vídeo). */
  contaTocandoSom(id: ContaId): boolean;
  /** Fecha as páginas da conta e guarda o endereço. Recusa (false) a conta na tela. */
  dormirConta(id: ContaId): boolean;
  /** Reabre a página de uma conta dormindo, com a mesma sessão e o mesmo endereço. Não muda a conta na tela. */
  acordarConta(id: ContaId): void;
}

/** Identificador de navegador que a página do WhatsApp aceita: versão do motor do Electron no formato padrão. */
export function userAgentChrome(): string {
  const sistema =
    process.platform === 'win32'
      ? 'Windows NT 10.0; Win64; x64'
      : process.platform === 'darwin'
        ? 'Macintosh; Intel Mac OS X 10_15_7'
        : 'X11; Linux x86_64';
  return `Mozilla/5.0 (${sistema}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`;
}

function lerUrl(texto: string): URL | null {
  try {
    return new URL(texto);
  } catch {
    return null;
  }
}

/** Permite https nos domínios do WhatsApp. Na página de teste (arquivo), permite só a própria página. */
function navegacaoPermitida(texto: string, urlBase: URL): boolean {
  const destino = lerUrl(texto);
  if (destino === null) {
    return false;
  }
  if (destino.protocol === 'file:') {
    return destino.href === urlBase.href;
  }
  if (destino.protocol !== 'https:') {
    return false;
  }
  const host = destino.hostname;
  return host === 'whatsapp.com' || host.endsWith('.whatsapp.com') || host.endsWith('.whatsapp.net');
}

function navegacaoPermitidaInsta(texto: string): boolean {
  const destino = lerUrl(texto);
  if (destino === null) return false;
  // Página local só nos testes (app não empacotado): no app instalado, nada de file: com a sessão da conta.
  if (destino.protocol === 'file:') return !app.isPackaged;
  if (destino.protocol !== 'https:') return false;
  return hostDentroDoApp(destino.hostname);
}

/** Link https fora do app abre no navegador padrão do sistema. Os outros tipos de link são descartados. */
function abrirSeExterno(texto: string): void {
  const destino = lerUrl(texto);
  if (destino === null || destino.protocol !== 'https:') {
    return;
  }
  shell.openExternal(destino.href).catch(() => {
    console.error('Não consegui abrir o link no navegador padrão.');
  });
}

function motivoDoErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : 'erro desconhecido';
}

/**
 * Diz se a página tem áudio ou vídeo com som tocando agora (mensagem de voz do WhatsApp). Mídia pausada, terminada
 * ou muda não conta, nem o GIF, que toca em silêncio. Nunca lança: se não der para ler, responde que não toca.
 */
function temMidiaComSomTocando(conteudo: WebContents): Promise<boolean> {
  if (conteudo.isDestroyed()) return Promise.resolve(false);
  return conteudo
    .executeJavaScript(
      "[...document.querySelectorAll('audio,video')].some((m) => !m.paused && !m.ended && !m.muted && m.volume > 0)",
    )
    .then((valor: unknown) => valor === true)
    .catch(() => false);
}

interface VistaDeAba {
  id: string;
  vista: WebContentsView;
}

/** Cria a janela principal: faixa de contas, painel lateral e área de exibição das contas. */
export function criarJanelas(opcoes: {
  contas: Conta[];
  contaAtivaId: ContaId | null;
  recolhido: boolean;
  urlWhatsApp: string;
  urlTelegram: string;
  caminhoPreloadWhatsApp: string;
  urlInstagram?: string;
  caminhoPreloadInstagram?: string;
  caminhoPreloadPainel: string;
  urlPainel: string | null;
  caminhoPainelHtml: string;
  preferencias: ServicoPreferencias;
  aoCriarVistaDeConta?: (vista: WebContentsView, conta: Conta, principal?: boolean) => void;
  /** Avisa a lista de contas dormindo sempre que uma conta dorme ou acorda. */
  aoMudarDormindo?: (ids: ContaId[]) => void;
}): Janelas {
  const urlBase = new URL(opcoes.urlWhatsApp);
  const urlTelegramBase = new URL(opcoes.urlTelegram);

  const janela = new BaseWindow({
    width: 1280,
    height: 820,
    minWidth: LARGURA_MINIMA_HUB,
    minHeight: ALTURA_MINIMA_HUB,
    title: 'Arthena Hub',
    ...(existsSync(join(__dirname, '../../build/icon.ico')) ? { icon: join(__dirname, '../../build/icon.ico') } : existsSync(join(process.resourcesPath || '', 'recursos/icon.ico')) ? { icon: join(process.resourcesPath || '', 'recursos/icon.ico') } : {}),
    backgroundColor: COR_FUNDO,
    show: false,
  });

  const preferenciasTelaFixa = {
    preload: opcoes.caminhoPreloadPainel,
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    spellcheck: false,
    backgroundThrottling: false,
  };

  const vistaDoPainel = new WebContentsView({ webPreferences: preferenciasTelaFixa });
  janela.contentView.addChildView(vistaDoPainel);

  // Faixa de contas: a mesma página do painel, em outra vista (?area=trilho). Ela só mostra as contas.
  const vistaDoTrilho = new WebContentsView({ webPreferences: preferenciasTelaFixa });
  janela.contentView.addChildView(vistaDoTrilho);

  // Barra de abas do Instagram (?area=abas): fica acima da área da conta no topo quando uma conta Instagram está ativa.
  const vistaDaBarra = new WebContentsView({ webPreferences: preferenciasTelaFixa });
  janela.contentView.addChildView(vistaDaBarra);

  // Se o processo de uma tela fixa cair, ela volta sozinha (com limite de recargas).
  vigiarFalhasDaTela(vistaDoPainel.webContents, 'do painel');
  vigiarFalhasDaTela(vistaDoTrilho.webContents, 'da faixa de contas');
  vigiarFalhasDaTela(vistaDaBarra.webContents, 'da barra de abas');

  const vistas = new Map<ContaId, WebContentsView>();
  const contasMap = new Map<ContaId, Conta>();
  for (const c of opcoes.contas) contasMap.set(c.id, c);

  // Abas por conta (Instagram): a principal fica em `vistas`; as extras ficam aqui.
  const extrasDaConta = new Map<ContaId, VistaDeAba[]>();
  const abaAtivaDaConta = new Map<ContaId, string>();
  /** Abas em Modo celular (identificador de iPhone, toque e largura de celular). */
  const abasCelular = new WeakSet<WebContentsView>();
  /** Plataforma de cada vista (WhatsApp, Instagram ou Telegram): decide o som quando ela sai da tela. */
  const plataformaDasVistas = new WeakMap<WebContentsView, PlataformaConta>();
  let vistaMostrada: WebContentsView | null = null;
  let contadorAbas = 0;
  let ultimoLinkSobCursor: string | null = null;
  /** Contas dormindo e o endereço da página principal na hora de dormir (null: usa o endereço inicial). */
  const dormindo = new Map<ContaId, string | null>();
  /** Último momento em que cada conta esteve na tela. Base do modo dormir. */
  const ultimaAtividade = new Map<ContaId, number>();

  // Telas que podem chamar a API do painel: a vista do painel, a faixa, a barra de abas e menus abertos.
  const telasDoPainel = new Set<number>([
    vistaDoPainel.webContents.id,
    vistaDoTrilho.webContents.id,
    vistaDaBarra.webContents.id,
  ]);

  session.defaultSession.setPermissionRequestHandler((pagina, permissao, responder, detalhes) => {
    if (permissao === 'media' && telasDoPainel.has(pagina.id)) {
      const tipos = 'mediaTypes' in detalhes ? detalhes.mediaTypes : undefined;
      if (tipos === undefined || tipos.includes('audio')) {
        void liberarMicrofoneNoSistema().then(responder);
        return;
      }
    }
    responder(PERMISSOES_PERMITIDAS.has(permissao));
  });
  let recolhidoAtual = opcoes.recolhido;
  let idAtiva: ContaId | null = null;
  let menuAberto: BrowserWindow | null = null;
  let escolhasEmAndamento = 0;
  // Layout responsivo: o modo vem da largura da janela. A gaveta do painel só existe nos modos vertical e celular.
  let modoAtual: ModoLayout = 'largo';
  let gavetaAberta = false;
  let assinaturaLayoutEnviada = '';

  function aplicarLayout(): void {
    if (janela.isDestroyed()) {
      return;
    }
    const { width, height } = janela.getContentBounds();
    const contaDoLayout = idAtiva !== null ? contasMap.get(idAtiva) : undefined;
    const semPainel = contaDoLayout !== undefined && plataformaDaConta(contaDoLayout) === 'telegram';
    if (semPainel) gavetaAberta = false;
    const layout = calcularLayoutHub({
      largura: width,
      altura: height,
      painelADireita: opcoes.preferencias.obter().painelADireita,
      painelRecolhido: recolhidoAtual,
      gavetaAberta,
      semPainel,
    });
    // No modo largo não há gaveta: ela fecha sozinha.
    if (layout.modo === 'largo') gavetaAberta = false;
    modoAtual = layout.modo;
    vistaDoTrilho.setBounds(layout.trilho);
    vistaDoPainel.setBounds(layout.painel);

    const area = layout.contas;
    const contaAtiva = idAtiva !== null ? contasMap.get(idAtiva) : null;
    const ehInstagram = contaAtiva?.plataforma === 'instagram';

    if (ehInstagram && idAtiva !== null) {
      vistaDaBarra.setBounds({ x: area.x, y: area.y, width: area.width, height: ALTURA_BARRA_ABAS });
      const areaDaAba = {
        x: area.x,
        y: area.y + ALTURA_BARRA_ABAS,
        width: area.width,
        height: area.height - ALTURA_BARRA_ABAS,
      };
      // Aba em Modo celular: largura de celular, no centro.
      const celular = vistaMostrada !== null && abasCelular.has(vistaMostrada);
      vistaMostrada?.setBounds(celular ? retanguloModoCelular(areaDaAba) : areaDaAba);
    } else {
      vistaDaBarra.setBounds({ x: 0, y: 0, width: 0, height: 0 });
      vistaMostrada?.setBounds(area);
    }
    if (vistaMostrada !== null) agendarModoCelularDaAba(vistaMostrada);
    avisarMudancaDeLayout();
  }

  /** Atraso da troca de modo celular de cada aba: a página só recarrega quando a janela para de mudar de largura. */
  const temporizadoresDeModo = new WeakMap<WebContentsView, ReturnType<typeof setTimeout>>();

  /** Aba normal do Instagram: liga o modo celular na janela estreita e volta ao desktop na larga. */
  function agendarModoCelularDaAba(vista: WebContentsView): void {
    if (abasCelular.has(vista) || plataformaDaVista(vista) !== 'instagram') return;
    const anterior = temporizadoresDeModo.get(vista);
    if (anterior !== undefined) clearTimeout(anterior);
    temporizadoresDeModo.set(
      vista,
      setTimeout(() => {
        temporizadoresDeModo.delete(vista);
        sincronizarModoCelularDaAba(vista);
      }, ATRASO_MODO_CELULAR_MS),
    );
  }

  function sincronizarModoCelularDaAba(vista: WebContentsView): void {
    const conteudo = vista.webContents;
    if (conteudo.isDestroyed() || abasCelular.has(vista) || vista !== vistaMostrada) return;
    const desejado = pedeModoCelularNoInstagram(modoAtual);
    if (modoCelularLigado(conteudo) === desejado) return;
    definirModoCelularDaPagina(conteudo, desejado);
    // O layout de celular e o de desktop vêm da navegação: a mesma URL recarrega, com a mesma sessão.
    conteudo.reload();
  }

  /** Estado do layout para o painel: modo, gaveta e lado do painel. */
  function estadoLayout(): EstadoLayoutPainel {
    return { modo: modoAtual, gavetaAberta, painelADireita: opcoes.preferencias.obter().painelADireita };
  }

  /** Avisa o painel e a faixa quando o modo ou a gaveta mudam. Só manda quando algo mudou. */
  function avisarMudancaDeLayout(): void {
    const estado = estadoLayout();
    const assinatura = JSON.stringify(estado);
    if (assinatura === assinaturaLayoutEnviada) return;
    assinaturaLayoutEnviada = assinatura;
    enviarParaPainel(CANAIS.painel.layoutMudou, estado);
    // As páginas do WhatsApp recebem o modo: nos modos vertical e celular mostram a lista ou a conversa, uma por vez.
    for (const vista of todasAsVistas()) {
      if (plataformaDaVista(vista) === 'whatsapp' && !vista.webContents.isDestroyed()) {
        vista.webContents.send(CANAIS.whatsapp.modoLayout, { modo: modoAtual });
      }
    }
  }

  /** Põe o painel por cima das outras vistas: a conta que entra enquanto a gaveta está aberta fica embaixo dela. */
  function trazerPainelParaFrente(): void {
    if (janela.isDestroyed()) return;
    janela.contentView.removeChildView(vistaDoPainel);
    janela.contentView.addChildView(vistaDoPainel);
  }

  /** Abre ou fecha a gaveta do painel. No modo largo não existe gaveta: o pedido não faz nada. */
  function definirGaveta(aberta: boolean): void {
    gavetaAberta = aberta && modoAtual !== 'largo';
    aplicarLayout();
    if (gavetaAberta) {
      trazerPainelParaFrente();
      // O foco vai para o painel: a tecla Esc fecha a gaveta a partir dele.
      if (!vistaDoPainel.webContents.isDestroyed()) vistaDoPainel.webContents.focus();
    }
  }

  /** Abre a gaveta quando o painel precisa aparecer e o modo não é o largo. */
  function revelarPainel(): void {
    if (modoAtual !== 'largo' && !gavetaAberta) definirGaveta(true);
  }

  aplicarLayout();
  janela.show();
  aplicarLayout();

  const conteudoPainel = vistaDoPainel.webContents;
  conteudoPainel.on('did-fail-load', (_evento, codigo, descricao) => {
    console.error(`Não consegui carregar o painel (código ${codigo}: ${descricao}).`);
  });
  conteudoPainel.on('will-navigate', (evento, url) => {
    evento.preventDefault();
    abrirSeExterno(url);
  });
  conteudoPainel.setWindowOpenHandler(({ url }) => {
    abrirSeExterno(url);
    return { action: 'deny' };
  });
  carregarTela(conteudoPainel, {}).catch((erro: unknown) => {
    console.error('Não consegui carregar o painel.', motivoDoErro(erro));
  });

  // Clique de volta na janela principal fecha o menu da conta (vale mesmo se o menu nunca recebeu foco).
  janela.on('focus', () => {
    if (menuAberto !== null && escolhasEmAndamento === 0) fecharMenuDaConta();
  });
  // Maximizar, restaurar e tela cheia nem sempre disparam resize: o layout é refeito também nesses eventos.
  janela.on('maximize', () => aplicarLayout());
  janela.on('unmaximize', () => aplicarLayout());
  janela.on('enter-full-screen', () => aplicarLayout());
  janela.on('leave-full-screen', () => aplicarLayout());
  janela.on('resize', () => {
    aplicarLayout();
  });

  opcoes.preferencias.aoMudar((preferencias) => {
    aplicarLayout();
    enviarParaPainel(CANAIS.preferencias.mudou, preferencias);
    // Modo privacidade vale para o WhatsApp e para o Direct do Instagram.
    for (const vista of vistas.values()) {
      enviarModoPrivacidade(vista, preferencias.modoPrivacidade);
    }
  });

  const conteudoTrilho = vistaDoTrilho.webContents;
  conteudoTrilho.on('did-fail-load', (_evento, codigo, descricao) => {
    console.error(`Não consegui carregar a faixa de contas (código ${codigo}: ${descricao}).`);
  });
  conteudoTrilho.on('will-navigate', (evento, url) => {
    evento.preventDefault();
    abrirSeExterno(url);
  });
  conteudoTrilho.setWindowOpenHandler(({ url }) => {
    abrirSeExterno(url);
    return { action: 'deny' };
  });
  conteudoTrilho.on('context-menu', (_evento, parametros) => {
    void abrirMenuSobCursor(parametros.x, parametros.y);
  });
  carregarTela(conteudoTrilho, { area: 'trilho' }).catch((erro: unknown) => {
    console.error('Não consegui carregar a faixa de contas.', motivoDoErro(erro));
  });

  const conteudoBarra = vistaDaBarra.webContents;
  conteudoBarra.on('will-navigate', (evento, url) => {
    evento.preventDefault();
    abrirSeExterno(url);
  });
  conteudoBarra.setWindowOpenHandler(({ url }) => {
    abrirSeExterno(url);
    return { action: 'deny' };
  });
  carregarTela(conteudoBarra, { area: 'abas' }).catch((erro: unknown) => {
    console.error('Não consegui carregar a barra de abas.', motivoDoErro(erro));
  });

  // ---------- Comunicação direta entre página do Instagram e Processo Principal ----------

  ipcMain.on(CANAIS_INSTA.pagina.linkSobCursor, (evento, url: unknown) => {
    if (contaDaVista(evento.sender.id) === null) return;
    if (typeof url === 'string' && navegacaoPermitidaInsta(url)) {
      ultimoLinkSobCursor = url;
      setTimeout(() => {
        if (ultimoLinkSobCursor === url) ultimoLinkSobCursor = null;
      }, 2000);
    }
  });

  ipcMain.handle(CANAIS_INSTA.pagina.abrirAba, (evento, url: unknown) => {
    // Só a página de uma conta do Instagram pede aba, e a aba nova é da mesma conta de quem pediu.
    const conta = contaDaVista(evento.sender.id);
    if (conta === null || evento.senderFrame !== evento.sender.mainFrame) return;
    if (typeof url !== 'string') return;
    if (!navegacaoPermitidaInsta(url)) {
      abrirSeExterno(url);
      return;
    }
    abrirAbaNaConta(conta, url);
  });

  // ---------- Gerenciamento de Abas ----------

  function abasDaConta(id: ContaId): VistaDeAba[] {
    const principal = vistas.get(id);
    const extras = extrasDaConta.get(id) ?? [];
    return principal === undefined ? extras : [{ id: ID_ABA_PRINCIPAL, vista: principal }, ...extras];
  }

  function vistaDaAba(id: ContaId, abaId: string): WebContentsView | null {
    return abasDaConta(id).find((aba) => aba.id === abaId)?.vista ?? null;
  }

  function abaAtivaDe(id: ContaId): string {
    return abaParaMostrar(
      abaAtivaDaConta.get(id),
      abasDaConta(id).map((aba) => aba.id)
    );
  }

  function todasAsVistas(): WebContentsView[] {
    return [...vistas.keys()].flatMap((id) => abasDaConta(id).map((aba) => aba.vista));
  }

  function fecharVistaDeAba(vista: WebContentsView): void {
    abasCelular.delete(vista);
    if (vistaMostrada === vista) {
      janela.contentView.removeChildView(vista);
      vistaMostrada = null;
    }
    if (!vista.webContents.isDestroyed()) vista.webContents.close();
  }

  function pausarVideos(vista: WebContentsView): void {
    if (!vista.webContents.isDestroyed()) {
      vista.webContents
        .executeJavaScript("document.querySelectorAll('video').forEach(v=>v.pause())")
        .catch(() => undefined);
    }
  }

  /** Plataforma da vista. Vista sem plataforma conhecida segue o jeito antigo (muda e pausa), por segurança. */
  function plataformaDaVista(vista: WebContentsView): PlataformaConta {
    return plataformaDasVistas.get(vista) ?? 'instagram';
  }

  /**
   * Som e throttling de uma vista. A vista mostrada tem som. Escondida, o Instagram fica mudo; o WhatsApp só fica mudo
   * se nenhum áudio ou vídeo estiver tocando nele (uma mensagem de voz continua). O throttling segue ligado nas
   * escondidas para poupar CPU: ele só reduz timers, não corta o som.
   */
  function aplicarSomDaVista(vista: WebContentsView, mostrada: boolean): void {
    const conteudo = vista.webContents;
    if (conteudo.isDestroyed()) return;
    conteudo.setBackgroundThrottling(!mostrada);
    if (mostrada) {
      conteudo.setAudioMuted(false);
      return;
    }
    const plataforma = plataformaDaVista(vista);
    if (plataforma === 'instagram') {
      conteudo.setAudioMuted(silenciarEscondida(plataforma, false));
      return;
    }
    // Enquanto a checagem não responde, o som fica como está: a conta que acabou de sair da tela continua com som.
    const audivel = conteudo.isCurrentlyAudible();
    void temMidiaComSomTocando(conteudo).then((tocando) => {
      if (vista !== vistaMostrada && !conteudo.isDestroyed()) {
        conteudo.setAudioMuted(silenciarEscondida(plataforma, audivel || tocando));
      }
    });
  }

  function mostrarAba(id: ContaId | null, abaId: string | null): void {
    // A conta que sai da tela e a que entra contam como usadas agora: o tempo até dormir começa ao sair.
    const agora = Date.now();
    if (idAtiva !== null && contasMap.has(idAtiva)) ultimaAtividade.set(idAtiva, agora);
    if (id !== null) ultimaAtividade.set(id, agora);
    idAtiva = id;
    const nova = id === null || abaId === null ? null : vistaDaAba(id, abaId);
    if (id !== null && abaId !== null) abaAtivaDaConta.set(id, abaId);
    if (nova !== vistaMostrada) {
      if (vistaMostrada !== null) {
        janela.contentView.removeChildView(vistaMostrada);
        // Vídeos são pausados só ao sair da tela do Instagram. A mensagem de voz do WhatsApp segue tocando.
        if (pausarVideosAoEsconder(plataformaDaVista(vistaMostrada))) pausarVideos(vistaMostrada);
      }
      if (nova !== null) janela.contentView.addChildView(nova);
      // A gaveta aberta continua por cima da conta que acabou de entrar.
      if (gavetaAberta) trazerPainelParaFrente();
      vistaMostrada = nova;
    }
    for (const vista of todasAsVistas()) {
      aplicarSomDaVista(vista, vista === nova);
    }
    aplicarLayout();
    atualizarBarraDeAbas();
    // Teclado vai para a conta mostrada: digitar depois de trocar de conta já cai no WhatsApp ou no Instagram.
    if (nova !== null && !nova.webContents.isDestroyed() && menuAberto === null) nova.webContents.focus();
  }

  function estadoDasAbas(): EstadoAbas {
    const id = idAtiva;
    if (id === null) {
      return { contaId: null, abas: [], ativaId: null, podeVoltar: false, podeAvancar: false, podeAbrirNova: false };
    }
    const abas = abasDaConta(id);
    const ativaId = abaAtivaDe(id);
    const vistaAtiva = vistaDaAba(id, ativaId);
    const conteudoAtivo = vistaAtiva === null || vistaAtiva.webContents.isDestroyed() ? null : vistaAtiva.webContents;
    return {
      contaId: id,
      abas: abas.map((aba) => ({
        id: aba.id,
        titulo: rotuloDaAba(aba.vista.webContents.isDestroyed() ? null : aba.vista.webContents.getTitle()),
        principal: aba.id === ID_ABA_PRINCIPAL,
        celular: abasCelular.has(aba.vista),
      })),
      ativaId,
      podeVoltar: conteudoAtivo?.navigationHistory.canGoToOffset(-1) ?? false,
      podeAvancar: conteudoAtivo?.navigationHistory.canGoToOffset(1) ?? false,
      podeAbrirNova: podeAbrirAba(abas.length),
    };
  }

  function atualizarBarraDeAbas(): void {
    if (janela.isDestroyed()) return;
    const estado = estadoDasAbas();
    if (!vistaDaBarra.webContents.isDestroyed()) {
      vistaDaBarra.webContents.send(CANAIS_INSTA.abas.estadoMudou, estado);
    }
    if (!conteudoPainel.isDestroyed()) {
      conteudoPainel.send(CANAIS_INSTA.abas.estadoMudou, estado);
    }
  }

  function ativarAba(abaId: string): void {
    const id = idAtiva;
    if (id === null || vistaDaAba(id, abaId) === null) return;
    mostrarAba(id, abaId);
  }

  function fecharAba(abaId: string): void {
    const id = idAtiva;
    if (id === null || !podeFecharAba(abaId)) return;
    const extras = extrasDaConta.get(id) ?? [];
    const alvo = extras.find((aba) => aba.id === abaId);
    if (alvo === undefined) return;
    const novaAtiva = abaAtivaAoFechar(
      abasDaConta(id).map((aba) => aba.id),
      abaAtivaDe(id),
      abaId
    );
    extrasDaConta.set(id, extras.filter((aba) => aba !== alvo));
    fecharVistaDeAba(alvo.vista);
    mostrarAba(id, novaAtiva);
  }

  function abrirAbaNaConta(id: ContaId, enderecoInicial?: string, celular = false): boolean {
    const conta = contasMap.get(id);
    // Telegram não tem abas extras: a conta tem uma página só.
    if (conta === undefined || plataformaDaConta(conta) === 'telegram' || !podeAbrirAba(abasDaConta(id).length)) return false;
    const vista = criarVistaDaContaInterno(conta, false, enderecoInicial, celular && plataformaDaConta(conta) === 'instagram');
    if (vista === null) return false;
    contadorAbas += 1;
    const abaId = `extra-${contadorAbas}`;
    const extras = extrasDaConta.get(id) ?? [];
    extras.push({ id: abaId, vista });
    extrasDaConta.set(id, extras);
    mostrarAba(id, abaId);
    return true;
  }

  function novaAbaCelularDaContaAtiva(endereco?: string): boolean {
    if (idAtiva === null || contasMap.get(idAtiva)?.plataforma !== 'instagram') return false;
    return abrirAbaNaConta(idAtiva, endereco ?? opcoes.urlInstagram ?? 'https://www.instagram.com', true);
  }

  function novaAbaDaContaAtiva(): boolean {
    if (idAtiva === null) return false;
    return abrirAbaNaConta(idAtiva, opcoes.urlInstagram ?? 'https://www.instagram.com');
  }

  function fecharAbasExtrasDaConta(id: ContaId): void {
    for (const aba of extrasDaConta.get(id) ?? []) fecharVistaDeAba(aba.vista);
    extrasDaConta.delete(id);
    if (idAtiva === id) mostrarAba(id, ID_ABA_PRINCIPAL);
  }

  function voltarAba(): void {
    if (idAtiva === null) return;
    const vista = vistaDaAba(idAtiva, abaAtivaDe(idAtiva));
    if (vista !== null && !vista.webContents.isDestroyed() && vista.webContents.navigationHistory.canGoToOffset(-1)) {
      vista.webContents.navigationHistory.goToOffset(-1);
    }
  }

  function avancarAba(): void {
    if (idAtiva === null) return;
    const vista = vistaDaAba(idAtiva, abaAtivaDe(idAtiva));
    if (vista !== null && !vista.webContents.isDestroyed() && vista.webContents.navigationHistory.canGoToOffset(1)) {
      vista.webContents.navigationHistory.goToOffset(1);
    }
  }

  // ---------- Menu de Contexto da Página do Instagram ----------

  function abrirMenuDaPaginaInsta(conta: Conta, vista: WebContentsView, parametros: Electron.ContextMenuParams): void {
    const conteudo = vista.webContents;
    if (janela.isDestroyed() || conteudo.isDestroyed()) return;
    const linkURL = parametros.linkURL || ultimoLinkSobCursor || '';
    ultimoLinkSobCursor = null;

    const itens = itensDoMenuDaPagina({
      linkURL,
      isEditable: parametros.isEditable,
      selectionText: parametros.selectionText,
      podeVoltar: conteudo.navigationHistory.canGoToOffset(-1),
      podeAvancar: conteudo.navigationHistory.canGoToOffset(1),
      podeAbrirNovaAba: podeAbrirAba(abasDaConta(conta.id).length),
    });
    if (itens.length === 0) return;

    const modelo: MenuItemConstructorOptions[] = itens.map((item): MenuItemConstructorOptions => {
      switch (item.tipo) {
        case 'separador':
          return { type: 'separator' };
        case 'abrir-link-em-nova-aba':
          return { label: item.rotulo, enabled: item.habilitado, click: () => abrirAbaNaConta(conta.id, item.url) };
        case 'abrir-link-no-navegador':
          return { label: item.rotulo, click: () => shell.openExternal(item.url) };
        case 'recortar':
          return { label: item.rotulo, click: () => conteudo.cut() };
        case 'copiar':
          return { label: item.rotulo, click: () => conteudo.copy() };
        case 'colar':
          return { label: item.rotulo, click: () => conteudo.paste() };
        case 'selecionar-tudo':
          return { label: item.rotulo, click: () => conteudo.selectAll() };
        case 'voltar':
          return { label: item.rotulo, enabled: item.habilitado, click: () => voltarAba() };
        case 'avancar':
          return { label: item.rotulo, enabled: item.habilitado, click: () => avancarAba() };
        case 'recarregar':
          return { label: item.rotulo, click: () => conteudo.reload() };
      }
    });

    if (linkURL && !modelo.some((m) => m.label === 'Copiar link')) {
      modelo.splice(1, 0, {
        label: 'Copiar link',
        click: () => clipboard.writeText(linkURL),
      });
    }

    const canto = vista.getBounds();
    Menu.buildFromTemplate(modelo).popup({
      window: janela,
      x: canto.x + Math.round(parametros.x),
      y: canto.y + Math.round(parametros.y),
    });
  }

  // ---------- Criação e Gestão de Vistas ----------

  function criarVistaDaContaInterno(
    conta: Conta,
    principal: boolean,
    enderecoInicial?: string,
    celular = false
  ): WebContentsView | null {
    if (principal && vistas.has(conta.id)) {
      return null;
    }
    const particao = particaoDaConta(conta.id);
    const plataforma = plataformaDaConta(conta);
    const ehInstagram = plataforma === 'instagram';
    const ehTelegram = plataforma === 'telegram';
    // O Telegram não usa preload: o do WhatsApp é só para a página do WhatsApp.
    const preload = ehInstagram
      ? (opcoes.caminhoPreloadInstagram ?? opcoes.caminhoPreloadWhatsApp)
      : ehTelegram
        ? undefined
        : opcoes.caminhoPreloadWhatsApp;

    const vista = new WebContentsView({
      webPreferences: {
        partition: particao,
        preload,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: false,
        backgroundThrottling: true,
      },
    });
    plataformaDasVistas.set(vista, plataforma);

    if (principal) {
      vistas.set(conta.id, vista);
      contasMap.set(conta.id, conta);
      ultimaAtividade.set(conta.id, Date.now());
    }

    const sessaoDaConta = session.fromPartition(particao);
    const userAgent = userAgentChrome();
    sessaoDaConta.setUserAgent(userAgent);
    sessaoDaConta.setPermissionRequestHandler((_pagina, permissao, responder, detalhes) => {
      if (ehInstagram) {
        // Microfone e câmera (áudio e chamada do direct) só para a própria página do Instagram.
        if (permissao === 'media') {
          responder(origemDoInstagram(detalhes.requestingUrl));
          return;
        }
        responder(PERMISSOES_PERMITIDAS.has(permissao) || permissao === 'fullscreen');
        return;
      }
      if (ehTelegram) {
        const tipos = 'mediaTypes' in detalhes ? detalhes.mediaTypes : undefined;
        const liberada = permissaoDoTelegramLiberada(permissao, detalhes.requestingUrl, tipos, urlTelegramBase.origin);
        if (liberada && permissao === 'media') {
          void liberarMicrofoneNoSistema().then(responder);
          return;
        }
        responder(liberada);
        return;
      }
      if (permissao === 'media') {
        const tipos = 'mediaTypes' in detalhes ? detalhes.mediaTypes : undefined;
        if (!microfoneDoWhatsApp(detalhes.requestingUrl, tipos, urlBase)) {
          responder(false);
          return;
        }
        void liberarMicrofoneNoSistema().then(responder);
        return;
      }
      responder(PERMISSOES_PERMITIDAS.has(permissao));
    });
    sessaoDaConta.setPermissionCheckHandler((_pagina, permissao, origem, detalhes) => {
      if (ehInstagram) {
        return permissao === 'media' || permissao === 'notifications' || permissao === 'clipboard-sanitized-write';
      }
      if (ehTelegram) {
        const tipo = detalhes.mediaType;
        return permissaoDoTelegramLiberada(permissao, origem, tipo ? [tipo] : ['audio'], urlTelegramBase.origin);
      }
      if (permissao === 'media') {
        if (ehInstagram) return origemDoInstagram(origem);
        const tipo = detalhes.mediaType;
        return microfoneDoWhatsApp(origem, tipo ? [tipo] : ['audio'], urlBase);
      }
      // A checagem segue a mesma lista do pedido: o que não é pedido liberado também não aparece como liberado.
      return PERMISSOES_PERMITIDAS.has(permissao) || (ehInstagram && permissao === 'fullscreen');
    });

    const conteudo = vista.webContents;
    conteudo.setUserAgent(celular ? USER_AGENT_CELULAR : userAgent);
    if (celular) abasCelular.add(vista);
    // Antes do primeiro carregamento, para a página nascer no layout certo: aba em Modo celular sempre; aba normal do
    // Instagram enquanto a janela estiver estreita.
    definirModoCelularDaPagina(conteudo, celular || (ehInstagram && pedeModoCelularNoInstagram(modoAtual)));
    conteudo.setBackgroundThrottling(true);
    conteudo.setAudioMuted(true);

    // Navegação da própria página: cada conta tem a sua regra. O Telegram fica só em web.telegram.org.
    const navegacaoPermitidaDaConta = (url: string): boolean => {
      if (ehInstagram) return navegacaoPermitidaInsta(url);
      if (ehTelegram) return ehEnderecoDoTelegram(url);
      return navegacaoPermitida(url, urlBase);
    };

    conteudo.on('will-navigate', (evento, url) => {
      const permitida = navegacaoPermitidaDaConta(url);
      if (!permitida) {
        evento.preventDefault();
        abrirSeExterno(url);
      }
    });

    conteudo.setWindowOpenHandler(({ url }) => {
      if (ehInstagram) {
        if (navegacaoPermitidaInsta(url)) {
          if (podeAbrirAba(abasDaConta(conta.id).length)) {
            abrirAbaNaConta(conta.id, url);
          } else {
            conteudo.loadURL(url).catch((erro: unknown) => {
              console.error('Não consegui abrir o endereço nesta conta.', motivoDoErro(erro));
            });
          }
        } else {
          abrirSeExterno(url);
        }
        return { action: 'deny' };
      }
      const permitida = navegacaoPermitidaDaConta(url);
      if (permitida) {
        conteudo.loadURL(url).catch((erro: unknown) => {
          console.error('Não consegui abrir o endereço nesta conta.', motivoDoErro(erro));
        });
      } else {
        abrirSeExterno(url);
      }
      return { action: 'deny' };
    });

    vigiarFalhasDaTela(conteudo, `da conta ${conta.nome}${principal ? '' : ' (aba extra)'}`);

    conteudo.on('did-navigate', atualizarBarraDeAbas);
    conteudo.on('did-navigate-in-page', atualizarBarraDeAbas);
    conteudo.on('page-title-updated', atualizarBarraDeAbas);
    conteudo.on('did-finish-load', atualizarBarraDeAbas);
    {
      // Modo privacidade (WhatsApp e Direct do Instagram): a página recebe o valor atual ao ficar pronta e de novo ao
      // terminar de carregar. O dom-ready vem antes do fim do carregamento, então o desfoque entra mais cedo.
      const avisarPrivacidade = (): void => enviarModoPrivacidade(vista, opcoes.preferencias.obter().modoPrivacidade);
      conteudo.on('dom-ready', avisarPrivacidade);
      conteudo.on('did-finish-load', avisarPrivacidade);
    }

    if (ehInstagram) {
      conteudo.on('context-menu', (_evento, params) => abrirMenuDaPaginaInsta(conta, vista, params));
    }

    opcoes.aoCriarVistaDeConta?.(vista, conta, principal);

    const urlInicial =
      enderecoInicial ??
      (ehInstagram
        ? (opcoes.urlInstagram ?? 'https://www.instagram.com')
        : ehTelegram
          ? opcoes.urlTelegram
          : opcoes.urlWhatsApp);

    conteudo.loadURL(urlInicial).catch((erro: unknown) => {
      console.error('Não consegui carregar a página nesta conta.', motivoDoErro(erro));
    });

    return vista;
  }

  function criarVistaDaConta(conta: Conta): void {
    criarVistaDaContaInterno(conta, true);
  }

  /** Avisa quem acompanha (a faixa de contas, pelo estado do painel) a lista de contas dormindo. */
  function avisarDormindo(): void {
    opcoes.aoMudarDormindo?.([...dormindo.keys()]);
  }

  /** Endereço da página principal para reabrir depois: só se for da própria plataforma da conta. */
  function enderecoParaAcordar(conta: Conta, vista: WebContentsView): string | null {
    if (vista.webContents.isDestroyed()) return null;
    const url = vista.webContents.getURL();
    if (url === '') return null;
    const plataforma = plataformaDaConta(conta);
    if (plataforma === 'instagram') return navegacaoPermitidaInsta(url) ? url : null;
    if (plataforma === 'telegram') return ehEnderecoDoTelegram(url) ? url : null;
    // WhatsApp: a página é sempre a mesma; reabre no endereço inicial.
    return null;
  }

  /**
   * Modo dormir: fecha a página principal e as abas extras da conta para liberar a memória. A sessão (partição) fica
   * no disco, então a conta volta conectada. A conta na tela nunca dorme.
   */
  function dormirConta(id: ContaId): boolean {
    const vista = vistas.get(id);
    const conta = contasMap.get(id);
    if (vista === undefined || conta === undefined || id === idAtiva || dormindo.has(id)) return false;
    const endereco = enderecoParaAcordar(conta, vista);
    for (const aba of extrasDaConta.get(id) ?? []) fecharVistaDeAba(aba.vista);
    extrasDaConta.delete(id);
    abaAtivaDaConta.delete(id);
    vistas.delete(id);
    fecharVistaDeAba(vista);
    dormindo.set(id, endereco);
    avisarDormindo();
    atualizarBarraDeAbas();
    return true;
  }

  /** Reabre a conta dormindo pelo mesmo caminho da criação (preloads, foto, contador e menus voltam juntos). */
  function acordarConta(id: ContaId): void {
    if (!dormindo.has(id)) return;
    const conta = contasMap.get(id);
    const endereco = dormindo.get(id) ?? undefined;
    dormindo.delete(id);
    if (conta !== undefined) criarVistaDaContaInterno(conta, true, endereco);
    ultimaAtividade.set(id, Date.now());
    avisarDormindo();
  }

  async function removerVistaDaConta(id: ContaId): Promise<void> {
    if (dormindo.has(id)) {
      // Conta dormindo não tem página aberta: só sai das listas.
      dormindo.delete(id);
      contasMap.delete(id);
      abaAtivaDaConta.delete(id);
      ultimaAtividade.delete(id);
      avisarDormindo();
      return;
    }
    const vista = vistas.get(id);
    if (vista === undefined) {
      return;
    }
    ultimaAtividade.delete(id);
    if (idAtiva === id) {
      if (vistaMostrada !== null) {
        janela.contentView.removeChildView(vistaMostrada);
        vistaMostrada = null;
      }
      idAtiva = null;
    }
    fecharAbasExtrasDaConta(id);
    abaAtivaDaConta.delete(id);
    contasMap.delete(id);
    vistas.delete(id);
    if (!vista.webContents.isDestroyed()) {
      vista.webContents.close();
    }
    aplicarLayout();
    atualizarBarraDeAbas();
  }

  function ativarConta(id: ContaId | null): void {
    // Conta dormindo acorda ao ser escolhida: a página reabre já conectada.
    if (id !== null) acordarConta(id);
    if (id !== null && !vistas.has(id)) {
      throw new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
    }
    // Trocar de conta fecha a gaveta: a conta escolhida é que aparece.
    if (gavetaAberta) definirGaveta(false);
    mostrarAba(id, id === null ? null : abaAtivaDe(id));
  }

  function recolher(valor: boolean): void {
    recolhidoAtual = valor;
    aplicarLayout();
  }

  /** Carrega uma tela do painel (painel, faixa, abas ou menu de conta) pela mesma página, com a query ?area=... */
  function carregarTela(conteudo: WebContents, parametros: Record<string, string>): Promise<void> {
    if (opcoes.urlPainel !== null) {
      const destino = new URL(opcoes.urlPainel);
      for (const [nome, valor] of Object.entries(parametros)) {
        destino.searchParams.set(nome, valor);
      }
      return conteudo.loadURL(destino.href);
    }
    return conteudo.loadFile(opcoes.caminhoPainelHtml, { query: parametros });
  }

  /** Pergunta à própria faixa qual conta está sob o cursor (só leitura, com seletor fixo) e abre o menu dela. */
  async function abrirMenuSobCursor(x: number, y: number): Promise<void> {
    if (!Number.isFinite(x) || !Number.isFinite(y) || janela.isDestroyed()) {
      return;
    }
    const pontoX = Math.round(x);
    const pontoY = Math.round(y);
    let idSobCursor: unknown;
    try {
      idSobCursor = await conteudoTrilho.executeJavaScript(
        `(() => { const alvo = document.elementFromPoint(${pontoX}, ${pontoY}); const conta = alvo ? alvo.closest('[data-conta-id]') : null; return conta ? conta.getAttribute('data-conta-id') : null; })()`,
      );
    } catch {
      return;
    }
    // A conta dormindo também tem menu (para marcar "Nunca dormir", por exemplo).
    if (typeof idSobCursor !== 'string' || !idContaValido(idSobCursor) || !contasMap.has(idSobCursor)) {
      return;
    }
    abrirMenuDaConta(idSobCursor, pontoX, pontoY);
  }

  /** Abre o menu de uma conta numa janela pequena, junto do cursor. Só existe um menu por vez. */
  function abrirMenuDaConta(id: ContaId, xTrilho: number, yTrilho: number): void {
    if (janela.isDestroyed()) {
      return;
    }
    fecharMenuDaConta();
    const conteudoJanela = janela.getContentBounds();
    // A faixa fica sempre na borda esquerda da janela: o ponto só soma a posição da janela.
    const xTela = conteudoJanela.x + xTrilho;
    const yTela = conteudoJanela.y + yTrilho;
    const area = screen.getDisplayNearestPoint({ x: xTela, y: yTela }).workArea;
    const x = Math.min(Math.max(xTela, area.x), area.x + area.width - LARGURA_MENU_CONTA);
    const y = Math.min(Math.max(yTela, area.y), area.y + area.height - ALTURA_MENU_CONTA);
    const menu = new BrowserWindow({
      x,
      y,
      width: LARGURA_MENU_CONTA,
      height: ALTURA_MENU_CONTA,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      // Filha da janela principal: fica por cima dela, mas não por cima de outros programas, e some junto com ela.
      parent: janela as unknown as BrowserWindow,
      show: false,
      title: 'Opções da conta',
      backgroundColor: COR_FUNDO,
      webPreferences: {
        preload: opcoes.caminhoPreloadPainel,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: false,
      },
    });
    menuAberto = menu;
    const idDaTela = menu.webContents.id;
    telasDoPainel.add(idDaTela);
    let teveFoco = false;
    menu.once('ready-to-show', () => {
      if (!menu.isDestroyed()) {
        menu.show();
        menu.focus();
      }
    });
    menu.on('focus', () => {
      teveFoco = true;
    });
    menu.on('blur', () => {
      if (teveFoco && menuAberto === menu && escolhasEmAndamento === 0) {
        fecharMenuDaConta();
      }
    });
    menu.on('closed', () => {
      telasDoPainel.delete(idDaTela);
      if (menuAberto === menu) {
        menuAberto = null;
      }
    });
    menu.webContents.on('will-navigate', (evento) => {
      evento.preventDefault();
    });
    // Esc fecha o menu, mesmo se o foco nunca chegou nele.
    menu.webContents.on('before-input-event', (_evento, entrada) => {
      if (entrada.type === 'keyDown' && entrada.key === 'Escape' && escolhasEmAndamento === 0) fecharMenuDaConta();
    });
    menu.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    carregarTela(menu.webContents, { area: 'menu-conta', id }).catch((erro: unknown) => {
      console.error('Não consegui abrir o menu da conta.', motivoDoErro(erro));
    });
  }

  function recarregarConta(id: ContaId): void {
    // Reconectar uma conta dormindo é acordá-la: a página nova já nasce carregada.
    if (dormindo.has(id)) {
      acordarConta(id);
      return;
    }
    const vista = vistaDaConta(id);
    if (vista !== null && !vista.webContents.isDestroyed()) {
      vista.webContents.reloadIgnoringCache();
    }
  }

  function fecharMenuDaConta(): void {
    const menu = menuAberto;
    menuAberto = null;
    if (menu !== null && !menu.isDestroyed()) {
      menu.close();
    }
  }

  /** Avisa a página de uma conta do WhatsApp do valor do modo privacidade. */
  function enviarModoPrivacidade(vista: WebContentsView, ativo: boolean): void {
    if (!vista.webContents.isDestroyed()) {
      vista.webContents.send(CANAIS.whatsapp.modoPrivacidade, { ativo });
    }
  }

  function enviarParaPainel(canal: string, dados: unknown): void {
    if (janela.isDestroyed()) {
      return;
    }
    if (CANAIS_QUE_PEDEM_O_PAINEL.has(canal)) revelarPainel();
    // Usa as vistas (criadas antes do primeiro layout), não as constantes de conteúdo que são declaradas mais abaixo.
    for (const vista of [vistaDoPainel, vistaDoTrilho, vistaDaBarra]) {
      if (!vista.webContents.isDestroyed()) {
        vista.webContents.send(canal, dados);
      }
    }
  }

  function vistaDaConta(id: ContaId): WebContentsView | null {
    const ativaId = abaAtivaDe(id);
    return vistaDaAba(id, ativaId);
  }

  function contaDaVista(webContentsId: number): ContaId | null {
    for (const [id] of contasMap) {
      for (const aba of abasDaConta(id)) {
        if (!aba.vista.webContents.isDestroyed() && aba.vista.webContents.id === webContentsId) {
          return id;
        }
      }
    }
    return null;
  }

  function ehVistaDoPainel(webContentsId: number): boolean {
    return telasDoPainel.has(webContentsId);
  }

  function focar(): void {
    if (!janela.isDestroyed()) {
      if (janela.isMinimized()) {
        janela.restore();
      }
      janela.show();
      janela.focus();
    }
  }

  async function aguardarEscolhaDeArquivo<T>(escolha: () => Promise<T>): Promise<T> {
    escolhasEmAndamento += 1;
    try {
      return await escolha();
    } finally {
      escolhasEmAndamento -= 1;
      if (menuAberto !== null && !menuAberto.isDestroyed()) {
        menuAberto.focus();
      }
    }
  }

  return {
    janela,
    vistaDoPainel,
    criarVistaDaConta,
    removerVistaDaConta,
    ativarConta,
    recolher,
    gaveta: definirGaveta,
    revelarPainel,
    estadoLayout,
    modoLayout: (): ModoLayout => modoAtual,
    enviarParaPainel,
    vistaDaConta,
    contaDaVista,
    recarregarConta,
    abrirPerfilNaConta(id: ContaId, usuario: string): void {
      const vista = vistaDaConta(id);
      if (!vista || vista.webContents.isDestroyed()) return;
      const destino = `https://www.instagram.com/${encodeURIComponent(usuario)}/`;
      vista.webContents.loadURL(destino).catch(() => undefined);
    },
    ehVistaDoPainel,
    focar,
    aguardarEscolhaDeArquivo,
    vistasDasAbasDaConta(id: ContaId): WebContentsView[] {
      return abasDaConta(id).map((aba) => aba.vista);
    },
    estadoDasAbas,
    ativarAba,
    fecharAba,
    novaAbaDaContaAtiva,
    novaAbaCelularDaContaAtiva,
    vistaDaAbaAtiva: (id: ContaId) => vistaDaAba(id, abaAtivaDe(id)),
    abrirAbaNaConta,
    fecharAbasExtrasDaConta,
    voltarAba,
    avancarAba,
    contaAtivaId: () => idAtiva,
    contasAcordadas: () => [...vistas.keys()],
    contasDormindo: () => [...dormindo.keys()],
    contaDormindo: (id: ContaId) => dormindo.has(id),
    ultimaAtividadeDaConta: (id: ContaId) => ultimaAtividade.get(id) ?? null,
    contaTocandoSom: (id: ContaId) =>
      abasDaConta(id).some((aba) => !aba.vista.webContents.isDestroyed() && aba.vista.webContents.isCurrentlyAudible()),
    dormirConta,
    acordarConta,
  };
}
