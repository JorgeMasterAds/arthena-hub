import { BaseWindow, Menu, WebContentsView, session, shell } from 'electron';
import type { MenuItemConstructorOptions, WebContents } from 'electron';
import { idContaValido, particaoDaConta } from '../../core/contas';
import { ErroApp } from '../../core/erros';
import { userAgentChrome } from '../../desktop/janelas';
import { ALTURA_MINIMA_JANELA, LARGURA_MINIMA_JANELA, calcularLayout } from '../../desktop/layout-janelas';
import { PERMISSOES_SIMPLES, permissaoAceita } from '../nucleo/permissoes';
import { CANAIS_INSTA } from '../nucleo/canais';
import { ALTURA_BARRA_ABAS, ID_ABA_PRINCIPAL, abaAtivaAoFechar, abaParaMostrar, podeAbrirAba, podeFecharAba, rotuloDaAba } from '../nucleo/abas';
import type { EstadoAbas } from '../nucleo/abas';
import { itensDoMenuDaPagina } from './menu-pagina';
import type { ContaId, ContaInsta } from '../nucleo/tipos';
import { enderecoDoPerfil, enderecoExterno, navegacaoPermitida, proximoZoom } from './navegacao';

/** Cor de fundo das telas do painel: o escuro do tema, para não aparecer tela branca enquanto a página carrega. */
const COR_FUNDO = '#000000';

/** Permissões simples da sessão padrão (painel e faixa de contas). As contas usam permissaoAceita (nucleo/permissoes.ts). */
const PERMISSOES_PERMITIDAS: ReadonlySet<string> = PERMISSOES_SIMPLES;

export type AcaoMenuConta = 'nova-aba' | 'recarregar' | 'limpar-cache' | 'gerenciar';

export interface JanelasInsta {
  janela: BaseWindow;
  vistaDoPainel: WebContentsView;
  criarVistaDaConta(conta: ContaInsta): void;
  removerVistaDaConta(id: ContaId): void;
  ativarConta(id: ContaId | null): void;
  recolher(valor: boolean): void;
  /** Refaz o tamanho das vistas (ex.: depois de trocar o painel de lado). */
  refazerLayout(): void;
  enviarParaPainel(canal: string, dados: unknown): void;
  vistaDaConta(id: ContaId): WebContentsView | null;
  /** Vista da aba que está na tela da conta (a principal, se nenhuma extra estiver na tela). */
  vistaDaAbaAtiva(id: ContaId): WebContentsView | null;
  /** Vistas de todas as abas da conta (a principal e as extras). */
  vistasDasAbasDaConta(id: ContaId): WebContentsView[];
  contaDaVista(webContentsId: number): ContaId | null;
  recarregarConta(id: ContaId): void;
  /** Leva a vista da conta ao perfil de uma pessoa (o usuário age no Instagram à mão). */
  abrirPerfilNaConta(id: ContaId, usuario: string): void;
  ehVistaDoPainel(webContentsId: number): boolean;
  focar(): void;
  /** Estado da barra de abas: as abas da conta ativa e o que os botões mostram. */
  estadoDasAbas(): EstadoAbas;
  ativarAba(abaId: string): void;
  fecharAba(abaId: string): void;
  /** Abre aba nova na conta ativa. Falso se não há conta ativa ou se ela chegou ao limite. */
  novaAbaDaContaAtiva(): boolean;
  /** Abre aba nova na conta indicada e a mostra (a conta vira a ativa). Falso se não deu. */
  abrirAbaNaConta(id: ContaId, enderecoInicial?: string): boolean;
  voltarAba(): void;
  avancarAba(): void;
  /** Fecha as abas extras da conta (feito antes de limpar o cache). */
  fecharAbasExtrasDaConta(id: ContaId): void;
}

function abrirNoNavegador(texto: string): void {
  const destino = enderecoExterno(texto);
  if (destino === null) return;
  shell.openExternal(destino).catch(() => {
    console.error('Não consegui abrir o link no navegador padrão.');
  });
}

function motivoDoErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : 'erro desconhecido';
}

/** Pausa os vídeos de uma conta que saiu da frente, para o som e a imagem não seguirem em segundo plano. */
function pausarVideos(vista: WebContentsView): void {
  if (vista.webContents.isDestroyed()) return;
  vista.webContents.executeJavaScript("document.querySelectorAll('video').forEach(v=>v.pause())").catch(() => undefined);
}

/** Uma aba extra de uma conta, com a vista dela. A principal também entra nessa forma (ver abasDaConta). */
interface VistaDeAba {
  id: string;
  vista: WebContentsView;
}

/** Cria a janela principal: faixa de contas, painel de ferramentas e a área do Instagram de cada conta. */
export function criarJanelasInsta(opcoes: {
  recolhido: boolean;
  painelADireita: () => boolean;
  caminhoPreloadPagina: string;
  caminhoPreloadPainel: string;
  caminhoIcone: string | null;
  urlInstagram: string;
  urlPainel: string | null;
  caminhoPainelHtml: string;
  /** Chamado logo depois de criar cada vista (aba principal ou extra), antes de carregar o Instagram nela. */
  aoCriarVistaDeConta?: (vista: WebContentsView, conta: ContaInsta, principal: boolean) => void;
  /** Escolha feita no menu de botão direito da faixa de contas. */
  aoEscolherNoMenu: (acao: AcaoMenuConta, id: ContaId) => void;
}): JanelasInsta {
  // O painel usa a sessão padrão: a mesma regra de permissões vale para ela.
  session.defaultSession.setPermissionRequestHandler((_pagina, permissao, responder) => {
    responder(PERMISSOES_PERMITIDAS.has(permissao));
  });
  session.defaultSession.setPermissionCheckHandler((_pagina, permissao) => PERMISSOES_PERMITIDAS.has(permissao));

  const janela = new BaseWindow({
    width: 1280,
    height: 820,
    minWidth: LARGURA_MINIMA_JANELA,
    minHeight: ALTURA_MINIMA_JANELA,
    title: 'Arthena Hub',
    backgroundColor: COR_FUNDO,
    show: false,
    ...(opcoes.caminhoIcone === null ? {} : { icon: opcoes.caminhoIcone })
  });

  const preferenciasDaTela = {
    preload: opcoes.caminhoPreloadPainel,
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    spellcheck: false,
    // Painel, faixa e barra nunca entram em segundo plano. Sem isso, com a janela sem foco o Chromium trata a tela como
    // escondida: ela deixa de repintar e não aplica a nova largura (o painel ficava com a largura antiga).
    backgroundThrottling: false
  };
  const vistaDoPainel = new WebContentsView({ webPreferences: preferenciasDaTela });
  janela.contentView.addChildView(vistaDoPainel);
  const vistaDoTrilho = new WebContentsView({ webPreferences: preferenciasDaTela });
  janela.contentView.addChildView(vistaDoTrilho);
  // Barra de abas: fica acima da área da conta e é uma tela do painel (?area=abas).
  const vistaDaBarra = new WebContentsView({ webPreferences: preferenciasDaTela });
  janela.contentView.addChildView(vistaDaBarra);

  const vistas = new Map<ContaId, WebContentsView>();
  let recolhidoAtual = opcoes.recolhido;
  let idAtiva: ContaId | null = null;
  // Abas: a principal fica em `vistas`; as extras ficam aqui, na ordem em que foram abertas.
  const extrasDaConta = new Map<ContaId, VistaDeAba[]>();
  // Aba que estava ativa em cada conta (a memória fica só neste processo).
  const abaAtivaDaConta = new Map<ContaId, string>();
  // Conta de cada aba principal. As extras da mesma conta usam a mesma partição.
  const contasDasVistas = new Map<ContaId, ContaInsta>();
  // Vista que está na janela agora: a aba mostrada da conta ativa.
  let vistaMostrada: WebContentsView | null = null;
  let contadorAbas = 0;

  function aplicarLayout(): void {
    if (janela.isDestroyed()) return;
    const { width, height } = janela.getContentBounds();
    const layout = calcularLayout({
      largura: width,
      altura: height,
      painelADireita: opcoes.painelADireita(),
      painelRecolhido: recolhidoAtual
    });
    vistaDoTrilho.setBounds(layout.trilho);
    vistaDoPainel.setBounds(layout.painel);
    // A barra de abas fica no topo da área da conta; a aba que está na tela ocupa o resto.
    const area = layout.contas;
    vistaDaBarra.setBounds(
      idAtiva === null ? { x: 0, y: 0, width: 0, height: 0 } : { x: area.x, y: area.y, width: area.width, height: ALTURA_BARRA_ABAS }
    );
    vistaMostrada?.setBounds({
      x: area.x,
      y: area.y + ALTURA_BARRA_ABAS,
      width: area.width,
      height: area.height - ALTURA_BARRA_ABAS
    });
  }

  // Dimensiona as vistas já na criação e mostra a janela: com ela oculta, o Chromium não carrega as vistas.
  aplicarLayout();
  janela.show();
  aplicarLayout();
  janela.on('resize', aplicarLayout);

  function carregarTela(conteudo: WebContents, parametros: Record<string, string>): Promise<void> {
    if (opcoes.urlPainel !== null) {
      const destino = new URL(opcoes.urlPainel);
      for (const [nome, valor] of Object.entries(parametros)) destino.searchParams.set(nome, valor);
      return conteudo.loadURL(destino.href);
    }
    return conteudo.loadFile(opcoes.caminhoPainelHtml, { query: parametros });
  }

  /** As telas do painel têm acesso à API do app: nunca navegam para outra página. Link https abre no navegador. */
  function travarTela(conteudo: WebContents, nomeDaTela: string): void {
    conteudo.on('did-fail-load', (_evento, codigo, descricao) => {
      console.error(`Não consegui carregar ${nomeDaTela} (código ${codigo}: ${descricao}).`);
    });
    conteudo.on('will-navigate', (evento, url) => {
      evento.preventDefault();
      abrirNoNavegador(url);
    });
    conteudo.setWindowOpenHandler(({ url }) => {
      abrirNoNavegador(url);
      return { action: 'deny' };
    });
  }

  const conteudoPainel = vistaDoPainel.webContents;
  travarTela(conteudoPainel, 'o painel');
  carregarTela(conteudoPainel, {}).catch((erro: unknown) => {
    console.error('Não consegui carregar o painel.', motivoDoErro(erro));
  });

  const conteudoTrilho = vistaDoTrilho.webContents;
  travarTela(conteudoTrilho, 'a faixa de contas');
  carregarTela(conteudoTrilho, { area: 'trilho' }).catch((erro: unknown) => {
    console.error('Não consegui carregar a faixa de contas.', motivoDoErro(erro));
  });
  // Botão direito sobre uma conta da faixa abre o menu dela.
  conteudoTrilho.on('context-menu', (_evento, parametros) => {
    void abrirMenuSobCursor(parametros.x, parametros.y);
  });

  // A barra de abas é uma tela do painel: não navega, e link https abre no navegador.
  const conteudoBarra = vistaDaBarra.webContents;
  travarTela(conteudoBarra, 'a barra de abas');
  carregarTela(conteudoBarra, { area: 'abas' }).catch((erro: unknown) => {
    console.error('Não consegui carregar a barra de abas.', motivoDoErro(erro));
  });

  /** Pergunta à própria faixa qual conta está sob o cursor (só leitura, seletor fixo) e abre o menu nativo dela. */
  async function abrirMenuSobCursor(x: number, y: number): Promise<void> {
    if (!Number.isFinite(x) || !Number.isFinite(y) || janela.isDestroyed()) return;
    let idSobCursor: unknown;
    try {
      idSobCursor = await conteudoTrilho.executeJavaScript(
        `(() => { const alvo = document.elementFromPoint(${Math.round(x)}, ${Math.round(y)}); const conta = alvo ? alvo.closest('[data-conta-id]') : null; return conta ? conta.getAttribute('data-conta-id') : null; })()`
      );
    } catch {
      return;
    }
    if (typeof idSobCursor !== 'string' || !idContaValido(idSobCursor) || !vistas.has(idSobCursor)) return;
    const id = idSobCursor;
    const itens: MenuItemConstructorOptions[] = [
      {
        label: 'Abrir em nova aba',
        enabled: podeAbrirAba(abasDaConta(id).length),
        click: () => opcoes.aoEscolherNoMenu('nova-aba', id)
      },
      { type: 'separator' },
      { label: 'Recarregar', click: () => opcoes.aoEscolherNoMenu('recarregar', id) },
      { label: 'Limpar cache', click: () => opcoes.aoEscolherNoMenu('limpar-cache', id) },
      { type: 'separator' },
      { label: 'Gerenciar contas…', click: () => opcoes.aoEscolherNoMenu('gerenciar', id) }
    ];
    // O popup usa a janela, e x e y vêm da vista da faixa: soma-se o canto dela (a faixa fica em x = 0 e y = 0).
    const canto = vistaDoTrilho.getBounds();
    Menu.buildFromTemplate(itens).popup({ window: janela, x: canto.x + Math.round(x), y: canto.y + Math.round(y) });
  }

  /**
   * Menu de botão direito sobre a página de uma conta ou de uma aba extra: link, texto e campo, como num navegador.
   * As coordenadas do evento são da vista; o popup usa a janela, então soma-se o canto da vista.
   */
  function abrirMenuDaPagina(conta: ContaInsta, vista: WebContentsView, parametros: Electron.ContextMenuParams): void {
    const conteudo = vista.webContents;
    if (janela.isDestroyed() || conteudo.isDestroyed()) return;
    const itens = itensDoMenuDaPagina({
      linkURL: parametros.linkURL,
      isEditable: parametros.isEditable,
      selectionText: parametros.selectionText,
      podeVoltar: conteudo.navigationHistory.canGoToOffset(-1),
      podeAvancar: conteudo.navigationHistory.canGoToOffset(1),
      podeAbrirNovaAba: podeAbrirAba(abasDaConta(conta.id).length)
    });
    if (itens.length === 0) return;
    const modelo = itens.map((item): MenuItemConstructorOptions => {
      switch (item.tipo) {
        case 'separador':
          return { type: 'separator' };
        case 'abrir-link-em-nova-aba':
          return { label: item.rotulo, enabled: item.habilitado, click: () => abrirLinkEmNovaAba(conta.id, item.url) };
        case 'abrir-link-no-navegador':
          return { label: item.rotulo, click: () => abrirNoNavegador(item.url) };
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
    const canto = vista.getBounds();
    Menu.buildFromTemplate(modelo).popup({ window: janela, x: canto.x + Math.round(parametros.x), y: canto.y + Math.round(parametros.y) });
  }

  /** Abre o link numa aba nova da conta (o mesmo caminho de abrirAbaNaConta) e carrega o endereço nela. */
  function abrirLinkEmNovaAba(id: ContaId, url: string): void {
    // Só endereços do Instagram: o menu só oferece esta ação para eles.
    if (!navegacaoPermitida(url)) return;
    abrirAbaNaConta(id, url);
  }

  /**
   * Cria a vista de uma aba da conta. A principal entra em `vistas`; a extra é devolvida para quem chama guardar.
   * As duas usam a mesma partição e as mesmas regras (navegação, pop-up, permissão e teclas).
   */
  function criarVistaDaConta(conta: ContaInsta, principal: boolean, enderecoInicial?: string): WebContentsView | null {
    if (principal && vistas.has(conta.id)) return null;
    const particao = particaoDaConta(conta.id);
    const vista = new WebContentsView({
      webPreferences: {
        partition: particao,
        preload: opcoes.caminhoPreloadPagina,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: false,
        backgroundThrottling: true
      }
    });
    if (principal) {
      vistas.set(conta.id, vista);
      contasDasVistas.set(conta.id, conta);
    }

    const sessaoDaConta = session.fromPartition(particao);
    const userAgent = userAgentChrome();
    sessaoDaConta.setUserAgent(userAgent);
    sessaoDaConta.setPermissionRequestHandler((_pagina, permissao, responder, detalhes) => {
      const tiposDeMidia = (detalhes as Electron.MediaAccessPermissionRequest).mediaTypes;
      responder(permissaoAceita(permissao, detalhes.requestingUrl, tiposDeMidia));
    });
    sessaoDaConta.setPermissionCheckHandler((_pagina, permissao, origem, detalhes) =>
      permissaoAceita(permissao, origem, detalhes.mediaType === undefined ? undefined : [detalhes.mediaType])
    );

    const conteudo = vista.webContents;
    conteudo.setUserAgent(userAgent);
    conteudo.setBackgroundThrottling(true);
    // Conta nova nasce sem som: quem a ativa (ativarConta) é que libera o áudio.
    conteudo.setAudioMuted(true);
    conteudo.on('will-navigate', (evento, url) => {
      if (!navegacaoPermitida(url)) {
        evento.preventDefault();
        abrirNoNavegador(url);
      }
    });
    // Redirecionamento do servidor para fora segue a mesma regra da navegação (só da página principal).
    conteudo.on('will-redirect', (detalhes) => {
      if (detalhes.isMainFrame && !navegacaoPermitida(detalhes.url)) {
        detalhes.preventDefault();
        abrirNoNavegador(detalhes.url);
      }
    });
    // Sem menu de aplicativo: zoom e recarregar são teclas da própria vista.
    conteudo.on('before-input-event', (evento, entrada) => {
      if (entrada.type !== 'keyDown' || entrada.alt) return;
      const comando = entrada.control || entrada.meta;
      const tecla = entrada.key;
      if (comando && (tecla === '=' || tecla === '+')) conteudo.setZoomFactor(proximoZoom(conteudo.getZoomFactor(), 1));
      else if (comando && (tecla === '-' || tecla === '_')) conteudo.setZoomFactor(proximoZoom(conteudo.getZoomFactor(), -1));
      else if (comando && tecla === '0') conteudo.setZoomFactor(proximoZoom(conteudo.getZoomFactor(), 0));
      else if ((comando && (tecla === 'r' || tecla === 'R')) || tecla === 'F5') conteudo.reload();
      else return;
      evento.preventDefault();
    });
    conteudo.setWindowOpenHandler(({ url }) => {
      if (navegacaoPermitida(url)) {
        // Pop-up do Instagram abre na própria vista: mantém a sessão da conta e não cria janela com a sessão padrão.
        conteudo.loadURL(url).catch((erro: unknown) => {
          console.error('Não consegui abrir o endereço nesta conta.', motivoDoErro(erro));
        });
      } else {
        abrirNoNavegador(url);
      }
      return { action: 'deny' };
    });
    // Botão direito na página: link, texto e campo, como num navegador (ver abrirMenuDaPagina).
    conteudo.on('context-menu', (_evento, parametros) => abrirMenuDaPagina(conta, vista, parametros));
    // A barra de abas acompanha endereço, título e histórico de cada aba (a principal e as extras).
    conteudo.on('did-navigate', atualizarBarraDeAbas);
    conteudo.on('did-navigate-in-page', atualizarBarraDeAbas);
    conteudo.on('page-title-updated', atualizarBarraDeAbas);
    conteudo.on('did-finish-load', atualizarBarraDeAbas);
    opcoes.aoCriarVistaDeConta?.(vista, conta, principal);
    conteudo.loadURL(enderecoInicial ?? opcoes.urlInstagram).catch((erro: unknown) => {
      console.error('Não consegui carregar o Instagram nesta conta.', motivoDoErro(erro));
    });
    return vista;
  }

  function removerVistaDaConta(id: ContaId): void {
    const vista = vistas.get(id);
    if (vista === undefined) return;
    // Se a conta está na tela, tira a aba da janela antes de fechar as abas.
    if (idAtiva === id) {
      if (vistaMostrada !== null) janela.contentView.removeChildView(vistaMostrada);
      vistaMostrada = null;
      idAtiva = null;
    }
    // A conta leva todas as abas dela: a principal e as extras.
    for (const aba of extrasDaConta.get(id) ?? []) fecharVistaDeAba(aba.vista);
    extrasDaConta.delete(id);
    abaAtivaDaConta.delete(id);
    contasDasVistas.delete(id);
    vistas.delete(id);
    if (!vista.webContents.isDestroyed()) vista.webContents.close();
    aplicarLayout();
    atualizarBarraDeAbas();
  }

  function ativarConta(id: ContaId | null): void {
    if (id !== null && !vistas.has(id)) {
      throw new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
    }
    // Trocar de conta mostra a aba que estava ativa nela.
    mostrarAba(id, id === null ? null : abaAtivaDe(id));
  }

  /** Recarrega a aba que está na tela da conta. */
  function recarregarConta(id: ContaId): void {
    const vista = vistaDaAba(id, abaAtivaDe(id));
    if (vista !== null && !vista.webContents.isDestroyed()) vista.webContents.reloadIgnoringCache();
  }

  /** Leva a aba que está na tela da conta ao perfil (é nela que o usuário está olhando). */
  function abrirPerfilNaConta(id: ContaId, usuario: string): void {
    const vista = vistaDaAba(id, abaAtivaDe(id));
    const endereco = enderecoDoPerfil(usuario);
    if (vista === null || vista.webContents.isDestroyed()) {
      throw new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
    }
    if (endereco === null) {
      throw new ErroApp('Nome de usuário inválido.', 'USUARIO_INVALIDO');
    }
    vista.webContents.loadURL(endereco).catch((erro: unknown) => {
      console.error('Não consegui abrir o perfil nesta conta.', motivoDoErro(erro));
    });
  }

  function enviarParaPainel(canal: string, dados: unknown): void {
    if (janela.isDestroyed()) return;
    for (const conteudoDaTela of [conteudoPainel, conteudoTrilho]) {
      if (!conteudoDaTela.isDestroyed()) conteudoDaTela.send(canal, dados);
    }
  }

  // ---------- Abas por conta ----------

  /** Abas da conta na ordem da barra: a principal primeiro, depois as extras. */
  function abasDaConta(id: ContaId): VistaDeAba[] {
    const principal = vistas.get(id);
    const extras = extrasDaConta.get(id) ?? [];
    return principal === undefined ? extras : [{ id: ID_ABA_PRINCIPAL, vista: principal }, ...extras];
  }

  function vistaDaAba(id: ContaId, abaId: string): WebContentsView | null {
    return abasDaConta(id).find((aba) => aba.id === abaId)?.vista ?? null;
  }

  /** Aba que deve aparecer para a conta: a última ativa nela, ou a principal. */
  function abaAtivaDe(id: ContaId): string {
    return abaParaMostrar(
      abaAtivaDaConta.get(id),
      abasDaConta(id).map((aba) => aba.id)
    );
  }

  /** Todas as vistas de todas as contas, principais e extras. */
  function todasAsVistas(): WebContentsView[] {
    return [...vistas.keys()].flatMap((id) => abasDaConta(id).map((aba) => aba.vista));
  }

  /** Tira a vista da janela, se ela estiver na tela, e fecha o conteúdo dela. */
  function fecharVistaDeAba(vista: WebContentsView): void {
    if (vistaMostrada === vista) {
      janela.contentView.removeChildView(vista);
      vistaMostrada = null;
    }
    if (!vista.webContents.isDestroyed()) vista.webContents.close();
  }

  /**
   * Põe na tela a aba `abaId` da conta `id` (com id nulo, a janela fica sem conta). Ajusta o som e o segundo plano
   * de todas as abas, refaz o layout e manda o estado para a barra.
   */
  function mostrarAba(id: ContaId | null, abaId: string | null): void {
    idAtiva = id;
    const nova = id === null || abaId === null ? null : vistaDaAba(id, abaId);
    if (id !== null && abaId !== null) abaAtivaDaConta.set(id, abaId);
    if (nova !== vistaMostrada) {
      if (vistaMostrada !== null) {
        janela.contentView.removeChildView(vistaMostrada);
        pausarVideos(vistaMostrada);
      }
      if (nova !== null) janela.contentView.addChildView(nova);
      vistaMostrada = nova;
    }
    // Só a aba que está na tela fica sem limitação de segundo plano e com som (vídeo e som só nela).
    for (const vista of todasAsVistas()) {
      vista.webContents.setBackgroundThrottling(vista !== nova);
      vista.webContents.setAudioMuted(vista !== nova);
    }
    aplicarLayout();
    atualizarBarraDeAbas();
  }

  /** Estado da barra: as abas da conta ativa e se ←, → e + estão ligados. */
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
        principal: aba.id === ID_ABA_PRINCIPAL
      })),
      ativaId,
      // canGoToOffset, e não canGoBack/canGoForward: no Electron 44 esses dois dão falso depois de mudar o endereço
      // dentro da própria página (ex.: hash), mesmo com a entrada anterior no histórico da aba.
      podeVoltar: conteudoAtivo?.navigationHistory.canGoToOffset(-1) ?? false,
      podeAvancar: conteudoAtivo?.navigationHistory.canGoToOffset(1) ?? false,
      podeAbrirNova: podeAbrirAba(abas.length)
    };
  }

  /** Manda o estado atual para a barra de abas. */
  function atualizarBarraDeAbas(): void {
    if (janela.isDestroyed() || conteudoBarra.isDestroyed()) return;
    conteudoBarra.send(CANAIS_INSTA.abas.estadoMudou, estadoDasAbas());
  }

  /** Mostra uma aba da conta ativa. */
  function ativarAba(abaId: string): void {
    const id = idAtiva;
    if (id === null || vistaDaAba(id, abaId) === null) return;
    mostrarAba(id, abaId);
  }

  /** Fecha uma aba extra da conta ativa. Se ela estava na tela, mostra a aba da esquerda. A principal não fecha. */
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

  /** Abre uma aba nova na conta e a mostra (a conta vira a ativa). Falso se a conta não existe ou já chegou ao limite. */
  function abrirAbaNaConta(id: ContaId, enderecoInicial?: string): boolean {
    const conta = contasDasVistas.get(id);
    if (conta === undefined || !podeAbrirAba(abasDaConta(id).length)) return false;
    const vista = criarVistaDaConta(conta, false, enderecoInicial);
    if (vista === null) return false;
    contadorAbas += 1;
    const aba: VistaDeAba = { id: `aba-${contadorAbas}`, vista };
    extrasDaConta.set(id, [...(extrasDaConta.get(id) ?? []), aba]);
    mostrarAba(id, aba.id);
    return true;
  }

  /** Abre aba nova na conta ativa. Falso se não há conta ativa ou se ela chegou ao limite. */
  function novaAbaDaContaAtiva(): boolean {
    const id = idAtiva;
    return id !== null && abrirAbaNaConta(id);
  }

  /**
   * Volta no histórico da aba que está na tela. Usa goToOffset: o goBack do Electron 44 não anda para entradas
   * criadas por mudança de endereço dentro da própria página (o hash), e o goToOffset anda para as duas.
   */
  function voltarAba(): void {
    const conteudo = vistaMostrada?.webContents;
    if (conteudo === undefined || conteudo.isDestroyed()) return;
    if (conteudo.navigationHistory.canGoToOffset(-1)) conteudo.navigationHistory.goToOffset(-1);
  }

  /** Avança no histórico da aba que está na tela (goToOffset, pelo mesmo motivo de voltarAba). */
  function avancarAba(): void {
    const conteudo = vistaMostrada?.webContents;
    if (conteudo === undefined || conteudo.isDestroyed()) return;
    if (conteudo.navigationHistory.canGoToOffset(1)) conteudo.navigationHistory.goToOffset(1);
  }

  /** Fecha as abas extras da conta (antes de limpar o cache). Se uma delas estava na tela, mostra a principal. */
  function fecharAbasExtrasDaConta(id: ContaId): void {
    const extras = extrasDaConta.get(id) ?? [];
    if (extras.length === 0) return;
    if (idAtiva === id && abaAtivaDe(id) !== ID_ABA_PRINCIPAL) mostrarAba(id, ID_ABA_PRINCIPAL);
    for (const aba of extras) fecharVistaDeAba(aba.vista);
    extrasDaConta.delete(id);
    abaAtivaDaConta.delete(id);
  }

  return {
    janela,
    vistaDoPainel,
    criarVistaDaConta(conta) {
      criarVistaDaConta(conta, true);
    },
    removerVistaDaConta,
    ativarConta,
    recolher(valor) {
      recolhidoAtual = valor;
      aplicarLayout();
    },
    refazerLayout: aplicarLayout,
    enviarParaPainel,
    vistaDaConta: (id) => vistas.get(id) ?? null,
    vistaDaAbaAtiva: (id) => vistaDaAba(id, abaAtivaDe(id)),
    vistasDasAbasDaConta: (id) => abasDaConta(id).map((aba) => aba.vista),
    contaDaVista(webContentsId) {
      for (const id of vistas.keys()) {
        if (abasDaConta(id).some((aba) => aba.vista.webContents.id === webContentsId)) return id;
      }
      return null;
    },
    recarregarConta,
    abrirPerfilNaConta,
    // A barra de abas também é tela do painel: é ela que pede as abas.
    ehVistaDoPainel: (webContentsId) =>
      webContentsId === conteudoPainel.id || webContentsId === conteudoTrilho.id || webContentsId === conteudoBarra.id,
    focar() {
      if (!janela.isDestroyed()) janela.focus();
    },
    estadoDasAbas,
    ativarAba,
    fecharAba,
    novaAbaDaContaAtiva,
    abrirAbaNaConta,
    voltarAba,
    avancarAba,
    fecharAbasExtrasDaConta
  };
}
