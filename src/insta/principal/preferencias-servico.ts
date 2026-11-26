import { join } from 'node:path';
import { alterarJson, lerJson } from '../../desktop/armazenamento';
import type { PreferenciasInsta } from '../nucleo/tipos';
import type { CaminhosInsta } from './caminhos';

export const PREFERENCIAS_PADRAO: PreferenciasInsta = {
  painelADireita: false,
  notificacoesDesligadas: false,
  modoPausa: false,
  modoPausaAte: null,
  modoFoco: false,
  velocidadePadrao: 1,
  somLigadoPadrao: false,
  avancarReelsSozinho: false,
  pastaDownloads: null
};

const VELOCIDADES_VALIDAS = [1, 1.5, 2];

/** Mistura o que veio do disco ou do painel com o padrão, descartando qualquer valor de tipo errado. */
export function normalizarPreferencias(bruto: unknown): PreferenciasInsta {
  const base = typeof bruto === 'object' && bruto !== null ? (bruto as Record<string, unknown>) : {};
  const velocidade =
    typeof base.velocidadePadrao === 'number' ? base.velocidadePadrao : PREFERENCIAS_PADRAO.velocidadePadrao;
  return {
    painelADireita: typeof base.painelADireita === 'boolean' ? base.painelADireita : PREFERENCIAS_PADRAO.painelADireita,
    notificacoesDesligadas:
      typeof base.notificacoesDesligadas === 'boolean'
        ? base.notificacoesDesligadas
        : PREFERENCIAS_PADRAO.notificacoesDesligadas,
    modoPausa: typeof base.modoPausa === 'boolean' ? base.modoPausa : PREFERENCIAS_PADRAO.modoPausa,
    modoPausaAte:
      typeof base.modoPausaAte === 'string' && base.modoPausaAte.trim() !== '' ? base.modoPausaAte : null,
    modoFoco: typeof base.modoFoco === 'boolean' ? base.modoFoco : false,
    velocidadePadrao: VELOCIDADES_VALIDAS.includes(velocidade) ? velocidade : PREFERENCIAS_PADRAO.velocidadePadrao,
    somLigadoPadrao:
      typeof base.somLigadoPadrao === 'boolean' ? base.somLigadoPadrao : PREFERENCIAS_PADRAO.somLigadoPadrao,
    avancarReelsSozinho:
      typeof base.avancarReelsSozinho === 'boolean'
        ? base.avancarReelsSozinho
        : PREFERENCIAS_PADRAO.avancarReelsSozinho,
    pastaDownloads:
      typeof base.pastaDownloads === 'string' && base.pastaDownloads.trim() !== '' && base.pastaDownloads.length < 500
        ? base.pastaDownloads
        : null
  };
}

export interface ServicoPreferenciasInsta {
  obter(): PreferenciasInsta;
  carregar(): Promise<PreferenciasInsta>;
  salvar(parcial: Partial<PreferenciasInsta>): Promise<PreferenciasInsta>;
  aoMudar(ouvinte: (preferencias: PreferenciasInsta) => void): void;
}

export function criarServicoPreferenciasInsta(caminhos: CaminhosInsta): ServicoPreferenciasInsta {
  const arquivo = join(caminhos.dados, 'preferencias.json');
  let atual: PreferenciasInsta = { ...PREFERENCIAS_PADRAO };
  const ouvintes: Array<(preferencias: PreferenciasInsta) => void> = [];

  return {
    obter: () => ({ ...atual }),
    async carregar() {
      atual = normalizarPreferencias(await lerJson<unknown>(arquivo, {}));
      return { ...atual };
    },
    async salvar(parcial) {
      const gravada = await alterarJson<unknown>(arquivo, {}, (disco) =>
        normalizarPreferencias({ ...normalizarPreferencias(disco), ...parcial })
      );
      atual = normalizarPreferencias(gravada);
      for (const ouvinte of ouvintes) ouvinte({ ...atual });
      return { ...atual };
    },
    aoMudar(ouvinte) {
      ouvintes.push(ouvinte);
    }
  };
}
