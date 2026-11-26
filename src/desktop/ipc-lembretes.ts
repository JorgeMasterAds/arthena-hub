import { CANAIS } from '../core/canais';
import type { DadosNovoLembrete, PedidoLembrete } from '../core/tipos';
import { type CanalIpc, dadosInvalidos, garantirConta, lerObjeto, lerTexto, lerTextoOpcional } from './ipc-base';
import { ehDataIso } from '../core/lembretes';
import type { ServicoLembretes } from './lembretes-servico';

/** Data em ISO 8601. Texto que não é data é recusado antes de chegar ao serviço. */
function lerDataIso(valor: unknown): string {
  const texto = lerTexto(valor);
  if (!ehDataIso(texto)) {
    throw dadosInvalidos();
  }
  return texto;
}

/**
 * Pedido de lembrete que vai do processo principal para o painel (evento lembretes:pedidoMenu).
 * A conta precisa existir e o contato não pode estar vazio. Quem envia usa o valor devolvido, nunca o pedido cru.
 */
export function prepararPedidoLembrete(entrada: unknown): PedidoLembrete {
  const dados = lerObjeto(entrada);
  const contaId = lerTexto(dados.contaId);
  garantirConta(contaId);
  const contato = lerTexto(dados.contato).trim();
  if (contato === '') {
    throw dadosInvalidos();
  }
  return { contaId, contato };
}

/** Canais dos lembretes de retorno. Quando a conta é informada, ela precisa existir. */
export function registrarIpcLembretes(canal: CanalIpc, servico: ServicoLembretes): void {
  canal(CANAIS.lembretes.listar, async (entrada) => {
    const contaId = lerTextoOpcional(lerObjeto(entrada).contaId);
    if (contaId !== undefined) {
      garantirConta(contaId);
    }
    return servico.listar(contaId);
  });
  canal(CANAIS.lembretes.criar, async (entrada) => {
    const dados = lerObjeto(entrada);
    const contaId = lerTexto(dados.contaId);
    garantirConta(contaId);
    const novo: DadosNovoLembrete = {
      contaId,
      contato: lerTexto(dados.contato),
      quando: lerDataIso(dados.quando),
      motivo: lerTexto(dados.motivo)
    };
    return servico.criar(novo);
  });
  canal(CANAIS.lembretes.concluir, async (entrada) => servico.concluir(lerTexto(lerObjeto(entrada).id)));
  canal(CANAIS.lembretes.excluir, async (entrada) => servico.excluir(lerTexto(lerObjeto(entrada).id)));
}
