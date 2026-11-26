import { BrowserWindow, type BaseWindow } from 'electron';
import { NOME_APP } from '../core/marca';

/** Única janela Sobre aberta por vez. */
let janelaSobre: BrowserWindow | null = null;

/** Abre a janela Sobre do painel, ou traz para frente a que já estiver aberta. */
export function abrirJanelaSobre(opcoes: {
  janelaPai: BaseWindow;
  caminhoPreloadPainel: string;
  urlPainel: string | null;
  caminhoPainelHtml: string;
}): void {
  if (janelaSobre !== null && !janelaSobre.isDestroyed()) {
    janelaSobre.focus();
    return;
  }
  const janela = new BrowserWindow({
    width: 380,
    height: 420,
    resizable: false,
    minimizable: false,
    maximizable: false,
    autoHideMenuBar: true,
    title: `Sobre o ${NOME_APP}`,
    parent: opcoes.janelaPai,
    modal: false,
    webPreferences: {
      preload: opcoes.caminhoPreloadPainel,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  // Página informativa: não navega e não abre janelas novas. A página usa a API do app para o que precisa.
  janela.webContents.on('will-navigate', (evento) => {
    evento.preventDefault();
  });
  janela.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  janelaSobre = janela;
  janela.on('closed', () => {
    janelaSobre = null;
  });
  const carregamento =
    opcoes.urlPainel !== null
      ? janela.loadURL(`${opcoes.urlPainel}?tela=sobre`)
      : janela.loadFile(opcoes.caminhoPainelHtml, { query: { tela: 'sobre' } });
  carregamento.catch((erro: unknown) => {
    console.error('Não consegui carregar a janela Sobre.', erro instanceof Error ? erro.message : 'erro desconhecido');
  });
}

/** Confere se o remetente de uma chamada é a janela Sobre. */
export function ehJanelaSobre(webContentsId: number): boolean {
  return janelaSobre !== null && !janelaSobre.isDestroyed() && janelaSobre.webContents.id === webContentsId;
}
