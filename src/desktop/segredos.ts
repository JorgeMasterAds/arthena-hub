import { join } from 'node:path';
import { safeStorage } from 'electron';
import { ErroApp } from '../core/erros';
import { alterarJson, lerJson } from './armazenamento';
import type { Caminhos } from './caminhos';

/** Guarda segredos (como o token do CRM) criptografados pelo cofre do sistema. O valor nunca vai para o disco em texto puro. */
export interface CofreSegredos {
  /** true quando o sistema oferece criptografia para os segredos. */
  disponivel(): boolean;
  salvar(nome: string, valor: string): Promise<void>;
  /** Devolve o valor, ou null quando o segredo não existe. */
  ler(nome: string): Promise<string | null>;
  remover(nome: string): Promise<void>;
  existe(nome: string): Promise<boolean>;
}

/** Conteúdo do arquivo segredos.json: nome do segredo para o valor cifrado em base64. */
type SegredosCifrados = Record<string, string>;

const MENSAGEM_CHAVE_ILEGIVEL =
  'Não consigo abrir a chave guardada neste computador. Informe a chave de novo em Configurações.';

export function criarCofreSegredos(caminhos: Caminhos): CofreSegredos {
  const arquivo = join(caminhos.dados, 'segredos.json');
  const disponivel = (): boolean => safeStorage.isEncryptionAvailable();

  return {
    disponivel,

    async salvar(nome, valor) {
      if (!disponivel()) {
        throw new ErroApp(
          'Este computador não oferece armazenamento seguro para a chave. Não foi possível salvar.',
          'COFRE_INDISPONIVEL'
        );
      }
      const cifrado = safeStorage.encryptString(valor).toString('base64');
      await alterarJson<SegredosCifrados>(arquivo, {}, (atual) => ({ ...atual, [nome]: cifrado }));
    },

    async ler(nome) {
      const segredos = await lerJson<SegredosCifrados>(arquivo, {});
      if (!Object.hasOwn(segredos, nome)) {
        return null;
      }
      if (!disponivel()) {
        throw new ErroApp(MENSAGEM_CHAVE_ILEGIVEL, 'COFRE_INDISPONIVEL');
      }
      try {
        return safeStorage.decryptString(Buffer.from(segredos[nome], 'base64'));
      } catch {
        throw new ErroApp(MENSAGEM_CHAVE_ILEGIVEL, 'CHAVE_ILEGIVEL');
      }
    },

    async remover(nome) {
      await alterarJson<SegredosCifrados>(arquivo, {}, (atual) => {
        const restante = { ...atual };
        delete restante[nome];
        return restante;
      });
    },

    async existe(nome) {
      const segredos = await lerJson<SegredosCifrados>(arquivo, {});
      return Object.hasOwn(segredos, nome);
    }
  };
}
