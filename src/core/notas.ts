import { normalizarBusca } from './formatacao';
import type { Nota } from './tipos';

export const LIMITE_CONTATO = 200;
export const LIMITE_TEXTO_NOTA = 20000;

/** Remove espaços das pontas e exige de 1 a 200 caracteres. */
export function validarContato(contato: string): { ok: true; contato: string } | { ok: false; erro: string } {
  const limpo = contato.trim();
  const tamanho = Array.from(limpo).length;
  if (tamanho < 1 || tamanho > LIMITE_CONTATO) {
    return { ok: false, erro: 'Não encontrei o contato desta conversa.' };
  }
  return { ok: true, contato: limpo };
}

/** Texto vazio é aceito e significa remover a nota. Limite de 20 mil caracteres. */
export function validarTextoNota(texto: string): { ok: true; texto: string } | { ok: false; erro: string } {
  const limpo = texto.trim();
  if (Array.from(limpo).length > LIMITE_TEXTO_NOTA) {
    return { ok: false, erro: 'A nota está muito grande. Limite: 20 mil caracteres.' };
  }
  return { ok: true, texto: limpo };
}

/** Cópia das notas com a mais recentemente salva primeiro. */
export function ordenarNotas(notas: Nota[]): Nota[] {
  return [...notas].sort((a, b) => Date.parse(b.atualizadaEm) - Date.parse(a.atualizadaEm));
}

/** Busca sem diferença de maiúsculas nem acentos, no contato e no texto. Busca vazia devolve tudo. */
export function filtrarNotas(notas: Nota[], busca: string): Nota[] {
  const termo = normalizarBusca(busca);
  if (termo === '') {
    return [...notas];
  }
  return notas.filter(
    (nota) => normalizarBusca(nota.contato).includes(termo) || normalizarBusca(nota.texto).includes(termo),
  );
}

/** Primeira linha com conteúdo da nota, cortada com reticências quando passa do máximo. */
export function previaDaNota(texto: string, maximo = 80): string {
  const primeiraLinha =
    texto
      .split(/\r\n|\r|\n/)
      .map((linha) => linha.trim())
      .find((linha) => linha !== '') ?? '';
  const caracteres = Array.from(primeiraLinha);
  if (caracteres.length <= maximo) {
    return primeiraLinha;
  }
  return `${caracteres.slice(0, Math.max(0, maximo - 1)).join('').trimEnd()}…`;
}

/**
 * Telefone usado como chave da nota: só dígitos, sem o DDI 55 do Brasil. Assim o mesmo número lido
 * com ou sem o DDI dá a mesma chave. Menos de 8 ou mais de 15 dígitos não identifica ninguém: null.
 */
export function chaveDoTelefone(telefone: string | null | undefined): string | null {
  let digitos = (telefone ?? '').replace(/\D/g, '');
  if (digitos.startsWith('55') && (digitos.length === 12 || digitos.length === 13)) {
    digitos = digitos.slice(2);
  }
  return digitos.length >= 8 && digitos.length <= 15 ? digitos : null;
}

/**
 * Nota de um contato. Com telefone: primeiro a nota daquele telefone; se não houver, a nota antiga
 * gravada só pelo nome (ela passa a usar o telefone no próximo salvamento). Sem telefone: a nota pelo
 * nome; se só houver notas com telefone e esse nome, usa a única, e com mais de uma não escolhe nenhuma.
 */
export function encontrarNota(notas: Nota[], contato: string, telefone?: string | null): Nota | null {
  const nome = contato.trim();
  const chave = chaveDoTelefone(telefone);
  if (chave !== null) {
    const doTelefone = notas.find((nota) => nota.telefone === chave);
    if (doTelefone !== undefined) return doTelefone;
  }
  const soPeloNome = notas.find((nota) => nota.contato === nome && !nota.telefone);
  if (soPeloNome !== undefined) return soPeloNome;
  if (chave !== null) return null;
  const comTelefone = notas.filter((nota) => nota.contato === nome && nota.telefone);
  return comTelefone.length === 1 ? comTelefone[0] : null;
}

export interface DadosGravarNota {
  contaId: Nota['contaId'];
  contato: string;
  telefone?: string | null;
  /** Texto já validado. Vazio remove a nota. */
  texto: string;
  agora: string;
}

/**
 * Lista nova depois de gravar a nota. Troca só a nota achada por encontrarNota, então nenhuma outra nota
 * some. A nota guarda o nome mais recente do contato e o telefone (o novo ou o que ela já tinha).
 */
export function gravarNota(notas: Nota[], dados: DadosGravarNota): Nota[] {
  const alvo = encontrarNota(notas, dados.contato, dados.telefone);
  const demais = alvo === null ? [...notas] : notas.filter((nota) => nota !== alvo);
  if (dados.texto === '') {
    return demais;
  }
  const telefone = chaveDoTelefone(dados.telefone) ?? alvo?.telefone ?? null;
  const nova: Nota = {
    contaId: dados.contaId,
    contato: dados.contato.trim(),
    texto: dados.texto,
    atualizadaEm: dados.agora,
    ...(telefone !== null ? { telefone } : {}),
  };
  return [...demais, nova];
}

/** Acrescenta um texto ao fim da nota, depois de uma linha em branco e da data entre colchetes. Nunca apaga o que já existe. */
export function acrescentarNaNota(anterior: string, acrescimo: string, carimbo: string): string {
  const bloco = `[${carimbo}]\n${acrescimo.trim()}`;
  const atual = anterior.trim();
  return atual === '' ? bloco : `${atual}\n\n${bloco}`;
}

/** Identidade de uma nota para listas e comparações: o telefone quando houver, senão o nome. */
export function idDaNota(nota: Pick<Nota, 'contato' | 'telefone'>): string {
  return nota.telefone ? `tel:${nota.telefone}` : `nome:${nota.contato}`;
}
