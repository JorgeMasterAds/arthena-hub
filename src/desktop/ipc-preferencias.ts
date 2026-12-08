// STUB: l9-layout substitui este arquivo.
// O registro já confere os dados recebidos. O serviço, por ora, recusa com 'Em construção.'.
import { CANAIS } from '../core/canais';
import { idContaValido } from '../core/contas';
import { minutosParaDormirValido } from '../core/modo-dormir';
import type { ContaId, Preferencias } from '../core/tipos';
import { type CanalIpc, dadosInvalidos, lerBooleano, lerObjeto, lerTexto } from './ipc-base';
import type { ServicoPreferencias } from './preferencias-servico';

/** Lista de contas: só ids válidos. Qualquer outro formato é recusado. */
function lerContas(valor: unknown): ContaId[] {
  if (!Array.isArray(valor) || !valor.every((item) => typeof item === 'string' && idContaValido(item))) {
    throw dadosInvalidos();
  }
  return valor as ContaId[];
}

/** Só os campos enviados entram na mudança. Campo presente com tipo errado é recusado. */
function lerParcial(entrada: unknown): Partial<Preferencias> {
  const dados = lerObjeto(entrada);
  const parcial: Partial<Preferencias> = {};
  if (dados.painelADireita !== undefined) {
    parcial.painelADireita = lerBooleano(dados.painelADireita);
  }
  if (dados.notificacoesDesligadas !== undefined) {
    parcial.notificacoesDesligadas = lerContas(dados.notificacoesDesligadas);
  }
  if (dados.modoPrivacidade !== undefined) {
    parcial.modoPrivacidade = lerBooleano(dados.modoPrivacidade);
  }
  if (dados.minutosParaDormir !== undefined) {
    if (!minutosParaDormirValido(dados.minutosParaDormir)) throw dadosInvalidos();
    parcial.minutosParaDormir = dados.minutosParaDormir;
  }
  if (dados.nuncaDormir !== undefined) {
    parcial.nuncaDormir = lerContas(dados.nuncaDormir);
  }
  if (dados.meuNome !== undefined) {
    parcial.meuNome = lerTexto(dados.meuNome);
  }
  return parcial;
}

/** Canais das preferências: obter e salvar (parcial). */
export function registrarIpcPreferencias(canal: CanalIpc, servico: ServicoPreferencias): void {
  canal(CANAIS.preferencias.obter, async () => servico.obter());
  canal(CANAIS.preferencias.salvar, async (entrada) => servico.salvar(lerParcial(entrada)));
}
