// Leitura dos dados que chegam do painel. Fica sem Electron de propósito: os testes unitários importam este arquivo.
import { ErroApp } from '../core/erros';

export function dadosInvalidos(): ErroApp {
  return new ErroApp('Dados inválidos. Tente de novo.', 'DADOS_INVALIDOS');
}

/** Os dados que chegam do painel são conferidos antes de usar. Qualquer formato fora do esperado é recusado. */
export function lerObjeto(entrada: unknown): Record<string, unknown> {
  if (typeof entrada !== 'object' || entrada === null || Array.isArray(entrada)) {
    throw dadosInvalidos();
  }
  return entrada as Record<string, unknown>;
}

export function lerTexto(valor: unknown): string {
  if (typeof valor !== 'string') {
    throw dadosInvalidos();
  }
  return valor;
}

/** Texto opcional: ausente vira undefined. Nulo ou de outro tipo é recusado. */
export function lerTextoOpcional(valor: unknown): string | undefined {
  return valor === undefined ? undefined : lerTexto(valor);
}

/** Texto que pode ser nulo, como o contato da conversa. Ausente conta como nulo. */
export function lerTextoOuNulo(valor: unknown): string | null {
  return valor === undefined || valor === null ? null : lerTexto(valor);
}

export function lerBooleano(valor: unknown): boolean {
  if (typeof valor !== 'boolean') {
    throw dadosInvalidos();
  }
  return valor;
}
