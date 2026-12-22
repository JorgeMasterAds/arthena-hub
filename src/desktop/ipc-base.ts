import { ipcMain } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { idContaValido } from '../core/contas';
import { ErroApp, descreverErro } from '../core/erros';
import type { ContaId, Resultado } from '../core/tipos';
import { listarContas } from './estado';

/** Liga um nome de canal a uma tarefa. A tarefa recebe o dado que o painel enviou. */
export type CanalIpc = (nome: string, tarefa: (entrada: unknown) => Promise<unknown>) => void;

// As leituras de dados vindos do painel moraram em ipc-leitura.ts (sem Electron). Reexportadas aqui para os canais.
export { dadosInvalidos, lerBooleano, lerObjeto, lerTexto, lerTextoOpcional, lerTextoOuNulo } from './ipc-leitura';

/** Confere se o id é de uma conta conhecida. Qualquer outro id é recusado antes de qualquer ação. */
export function garantirConta(id: ContaId): void {
  if (!idContaValido(id) || !listarContas().some((conta) => conta.id === id)) {
    throw new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
  }
}

/** Roda a tarefa e devolve o resultado padrão. Nenhuma exceção sai daqui: erro vira ok false. */
export async function executar<T>(tarefa: () => Promise<T>): Promise<Resultado<T>> {
  try {
    return { ok: true, dados: await tarefa() };
  } catch (erro) {
    return { ok: false, ...descreverErro(erro) };
  }
}

/** Cria o ligador de canais de pedido. Confere o remetente antes de tudo e sempre devolve um Resultado. */
export function criarCanal(remetenteAutorizado: (id: number) => boolean): CanalIpc {
  return (nome, tarefa) => {
    ipcMain.handle(nome, async (evento: IpcMainInvokeEvent, entrada: unknown): Promise<Resultado<unknown>> => {
      if (!remetenteAutorizado(evento.sender.id)) {
        return { ok: false, erro: 'Ação não permitida.', codigo: 'REMETENTE_NAO_AUTORIZADO' };
      }
      return executar(() => tarefa(entrada));
    });
  };
}
