import { CANAIS } from '../core/canais';
import type { IdIntegracao } from '../core/tipos';
import { type CanalIpc, dadosInvalidos, lerBooleano, lerObjeto } from './ipc-base';
import type { ServicoIntegracoes } from './integracoes-servico';

const IDS_INTEGRACAO: readonly IdIntegracao[] = ['crm', 'google-agenda'];

function lerIdIntegracao(valor: unknown): IdIntegracao {
  const id = IDS_INTEGRACAO.find((item) => item === valor);
  if (id === undefined) {
    throw dadosInvalidos();
  }
  return id;
}

function lerIdDetectavel(valor: unknown): 'crm' {
  if (valor === 'crm') {
    return valor;
  }
  throw dadosInvalidos();
}

function lerIdGoogleAgenda(valor: unknown): 'google-agenda' {
  if (valor === 'google-agenda') {
    return valor;
  }
  throw dadosInvalidos();
}

/** Canais da tela Integrações. Cada ação recebe o id de uma integração conhecida. */
export function registrarIpcIntegracoes(canal: CanalIpc, servico: ServicoIntegracoes): void {
  canal(CANAIS.integracoes.listar, async () => servico.listar());
  canal(CANAIS.integracoes.testar, async (entrada) => servico.testar(lerIdIntegracao(lerObjeto(entrada).id)));
  canal(CANAIS.integracoes.desconectar, async (entrada) => servico.desconectar(lerIdIntegracao(lerObjeto(entrada).id)));
  canal(CANAIS.integracoes.ativar, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.ativar(lerIdGoogleAgenda(dados.id), lerBooleano(dados.ativo));
  });
  canal(CANAIS.integracoes.detectar, async (entrada) => servico.detectar(lerIdDetectavel(lerObjeto(entrada).id)));
}
