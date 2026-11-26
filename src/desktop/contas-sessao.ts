import { session } from 'electron';
import { particaoDaConta } from '../core/contas';
import type { ContaId } from '../core/tipos';

/** Limpa só o cache HTTP da conta. Login, notas e capturas continuam: a conta não é desconectada. */
export async function limparCacheDaConta(id: ContaId): Promise<void> {
  await session.fromPartition(particaoDaConta(id)).clearCache();
}

/**
 * Apaga login, armazenamento local, IndexedDB, service workers e cache da conta.
 * Chamar só ao remover o número, depois da confirmação do usuário e com a vista da conta já removida.
 */
export async function apagarSessaoDaConta(id: ContaId): Promise<void> {
  const sessaoDaConta = session.fromPartition(particaoDaConta(id));
  await sessaoDaConta.clearStorageData({
    storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage'],
  });
  await sessaoDaConta.clearCache();
}
