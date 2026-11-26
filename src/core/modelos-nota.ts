/**
 * Modelos de nota: textos prontos para colar nas notas dos contatos.
 * Este arquivo é puro (sem Electron e sem disco), para valer no painel e nos testes.
 */

export const LIMITE_TITULO_MODELO = 60;
export const LIMITE_TEXTO_MODELO = 2000;

/** Modelos que vêm prontos na primeira execução. Depois disso a lista é só do usuário. */
export const MODELOS_INICIAIS: ReadonlyArray<{ titulo: string; texto: string }> = [
  {
    titulo: 'Primeiro contato',
    texto: 'Como conheceu: \nInteresse principal: \nMelhor horário para retorno: \nPróximo passo: ',
  },
  {
    titulo: 'Qualificação: dor, orçamento, prazo, decisor',
    texto: 'Dor principal: \nOrçamento: \nPrazo: \nDecisor: \nPróximo passo: ',
  },
  {
    titulo: 'Objeção de preço',
    texto: 'O que ela disse: \nO que está por trás (orçamento, prioridade ou urgência): \nO que podemos oferecer: \nPróximo passo: ',
  },
  {
    titulo: 'Retorno agendado',
    texto: 'Combinado para (data e horário): \nAssunto do retorno: \nO que ficou pendente: ',
  },
  {
    titulo: 'Pós-venda',
    texto: 'Produto ou serviço contratado: \nData da compra: \nSituação atual: \nPróximo contato: ',
  },
];

/** Mensagem para um título inválido, ou null quando ele serve. Espaços nas pontas não contam. */
export function validarTituloModelo(titulo: string): string | null {
  if (titulo.trim() === '') return 'Informe um título para o modelo.';
  if (titulo.trim().length > LIMITE_TITULO_MODELO) {
    return `O título pode ter no máximo ${LIMITE_TITULO_MODELO} caracteres.`;
  }
  return null;
}

/** Mensagem para um texto inválido, ou null quando ele serve. Texto só com espaços ou quebras é vazio. */
export function validarTextoModelo(texto: string): string | null {
  if (texto.trim() === '') return 'Escreva o texto do modelo.';
  if (texto.length > LIMITE_TEXTO_MODELO) {
    return `O texto pode ter no máximo ${LIMITE_TEXTO_MODELO} caracteres.`;
  }
  return null;
}

/** Primeira mensagem de erro do modelo (o título vem antes do texto), ou null quando está tudo certo. */
export function validarModelo(dados: { titulo: string; texto: string }): string | null {
  return validarTituloModelo(dados.titulo) ?? validarTextoModelo(dados.texto);
}

/** Texto da nota com o modelo colado no fim. Quando a nota já tem conteúdo, o modelo vai em nova linha. */
export function juntarTextoModelo(textoNota: string, textoModelo: string): string {
  if (textoNota.trim() === '') return textoModelo;
  return textoNota.endsWith('\n') ? `${textoNota}${textoModelo}` : `${textoNota}\n${textoModelo}`;
}
