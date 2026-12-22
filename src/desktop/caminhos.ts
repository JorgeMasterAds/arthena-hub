import { join } from 'node:path';
import type { App } from 'electron';
import { ErroApp } from '../core/erros';

/** Pastas usadas pelo app. Em uso normal ficam em %APPDATA% (ou Application Support no macOS) e em Documentos. */
export interface Caminhos {
  /** Pasta de dados do Electron: sessões do WhatsApp e cache. */
  usuario: string;
  /** Pasta dos arquivos JSON do app: contas, configurações, notas, respostas e capturas. */
  dados: string;
  /** Pasta onde os áudios salvos são gravados. */
  audios: string;
}

/**
 * Define a pasta de dados do Electron antes de qualquer outra operação.
 * A variável ARTHENA_ZAP_PASTA_TESTE existe só para os testes automatizados:
 * redireciona tudo para uma pasta isolada e não toca nos dados reais.
 */
export function definirCaminhos(app: Pick<App, 'getPath' | 'setPath'>): Caminhos {
  const pastaTeste = process.env.ARTHENA_ZAP_PASTA_TESTE?.trim() || null;
  const usuario = pastaTeste ? join(pastaTeste, 'appdata') : join(app.getPath('appData'), 'arthena-zap');
  app.setPath('userData', usuario);
  const documentos = pastaTeste ? join(pastaTeste, 'Documentos') : app.getPath('documents');
  return {
    usuario,
    dados: join(usuario, 'dados'),
    audios: join(documentos, 'ARTHENA Zap', 'Audios')
  };
}

/** Pasta de uma conta: notas, capturas de áudio e arquivos temporários. Recusa ids fora do padrão. */
export function pastaDaConta(caminhos: Caminhos, contaId: string): string {
  if (!/^c[a-f0-9]{12}$/.test(contaId)) {
    throw new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
  }
  return join(caminhos.dados, 'contas', contaId);
}
