import { join } from 'node:path';
import type { App } from 'electron';
import { ErroApp } from '../../core/erros';

/** Pastas usadas pelo ARTHENA Insta. Em uso normal ficam em %APPDATA%\arthena-insta, em Downloads e em Documentos. */
export interface CaminhosInsta {
  /** Pasta de dados do Electron: sessões das contas e cache. */
  usuario: string;
  /** Pasta dos arquivos JSON do app: contas, preferências, seguidores e histórico de downloads. */
  dados: string;
  /** Pasta padrão dos downloads (a pessoa pode escolher outra nas preferências). */
  downloads: string;
  /** Pasta dos CSV exportados. */
  exportacoes: string;
}

/**
 * Define a pasta de dados do Electron antes de qualquer outra operação.
 * A variável ARTHENA_INSTA_PASTA_TESTE existe só para os testes automatizados:
 * redireciona tudo para uma pasta isolada e não toca nos dados reais.
 */
export function definirCaminhos(app: Pick<App, 'getPath' | 'setPath'>): CaminhosInsta {
  const pastaTeste = process.env.ARTHENA_INSTA_PASTA_TESTE?.trim() || null;
  const usuario = pastaTeste ? join(pastaTeste, 'appdata') : join(app.getPath('appData'), 'arthena-insta');
  app.setPath('userData', usuario);
  const documentos = pastaTeste ? join(pastaTeste, 'Documentos') : app.getPath('documents');
  const baixados = pastaTeste ? join(pastaTeste, 'Downloads') : app.getPath('downloads');
  return {
    usuario,
    dados: join(usuario, 'dados'),
    downloads: join(baixados, 'ARTHENA Insta'),
    exportacoes: join(documentos, 'ARTHENA Insta', 'Exportações')
  };
}

/** Pasta de uma conta: seguidores e histórico de downloads. Recusa ids fora do padrão. */
export function pastaDaContaInsta(caminhos: CaminhosInsta, contaId: string): string {
  if (!/^c[a-f0-9]{12}$/.test(contaId)) {
    throw new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
  }
  return join(caminhos.dados, 'contas', contaId);
}

/** Nomes que o Windows reserva para dispositivos (com ou sem extensão): CON, PRN, AUX, NUL, COM1-9 e LPT1-9. */
const NOMES_RESERVADOS_WINDOWS = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;

/**
 * Nome seguro para pasta: sem barras, caracteres que o Windows não aceita, pontos ou espaços no fim,
 * e sem nome reservado (CON vira CON_). Nome vazio vira "conta".
 */
export function nomeParaPasta(nome: string): string {
  const limpo = nome.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/g, '').trim();
  const curto = limpo.slice(0, 60).replace(/[. ]+$/g, '');
  if (curto === '') return 'conta';
  return NOMES_RESERVADOS_WINDOWS.test(curto) ? `${curto}_` : curto;
}
