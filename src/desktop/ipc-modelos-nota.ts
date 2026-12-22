import { CANAIS } from '../core/canais';
import { type CanalIpc, lerObjeto, lerTexto, lerTextoOpcional } from './ipc-base';
import type { ServicoModelosNota } from './modelos-nota-servico';

/** Canais dos modelos de nota: listar, salvar (criar ou editar) e excluir. */
export function registrarIpcModelosNota(canal: CanalIpc, servico: ServicoModelosNota): void {
  canal(CANAIS.modelosNota.listar, async () => servico.listar());
  canal(CANAIS.modelosNota.salvar, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.salvar({
      id: lerTextoOpcional(dados.id),
      titulo: lerTexto(dados.titulo),
      texto: lerTexto(dados.texto)
    });
  });
  canal(CANAIS.modelosNota.excluir, async (entrada) => {
    await servico.excluir(lerTexto(lerObjeto(entrada).id));
  });
}
