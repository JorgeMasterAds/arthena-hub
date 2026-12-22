/**
 * Atualização automática do Hub. Só roda no app instalado (nunca em desenvolvimento). Procura uma versão nova nos
 * lançamentos públicos do GitHub, baixa em segundo plano e instala quando o Hub for fechado. Qualquer falha (sem
 * internet, sem lançamento) é silenciosa: o Hub continua funcionando na versão atual.
 */
import { app } from 'electron';
import { autoUpdater } from 'electron-updater';

/** Intervalo entre as buscas enquanto o Hub fica aberto: 6 horas. */
const INTERVALO_BUSCA_MS = 6 * 60 * 60 * 1000;

export function iniciarAtualizacaoAutomatica(): void {
  if (!app.isPackaged) {
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('error', () => {
    console.error('Não consegui verificar atualizações agora.');
  });
  const buscar = (): void => {
    autoUpdater.checkForUpdates().catch(() => {
      console.error('Não consegui verificar atualizações agora.');
    });
  };
  // Espera o Hub abrir e as contas carregarem antes da primeira busca.
  setTimeout(buscar, 60_000);
  setInterval(buscar, INTERVALO_BUSCA_MS).unref();
}
