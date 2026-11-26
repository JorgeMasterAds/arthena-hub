import type { Configuracoes } from '../core/tipos';
import type { Caminhos } from './caminhos';
import { type CofreSegredos, criarCofreSegredos } from './segredos';

export type { CofreSegredos } from './segredos';

export interface ServicoConfiguracoes {
  /** Dados da tela Configurações: hoje, só a pasta onde os áudios salvos são gravados. */
  obterApi(): Promise<Configuracoes>;
  /** Cofre do sistema para os segredos (hoje, a chave do Nexus). */
  cofre: CofreSegredos;
}

export function criarServicoConfiguracoes(caminhos: Caminhos): ServicoConfiguracoes {
  return {
    async obterApi() {
      return { pastaAudios: caminhos.audios };
    },
    cofre: criarCofreSegredos(caminhos)
  };
}
