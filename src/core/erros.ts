/** Dados extras que a tela precisa para agir sobre o erro (ex.: qual conta não tem projeto, quantos segundos esperar). */
interface DetalhesErro {
  contaId?: string;
  segundos?: number;
}

/**
 * Erro com mensagem pronta para o usuário (pt-BR).
 * O código identifica a causa, para a tela decidir o que mostrar (por exemplo, oferecer "Tentar de novo").
 */
export class ErroApp extends Error {
  readonly codigo: string;
  readonly detalhes: DetalhesErro;

  constructor(mensagem: string, codigo = 'ERRO', detalhes: DetalhesErro = {}) {
    super(mensagem);
    this.name = 'ErroApp';
    this.codigo = codigo;
    this.detalhes = detalhes;
  }
}

/**
 * Converte qualquer erro em texto seguro para a tela.
 * Erros inesperados vão para o console do processo, sem detalhes na tela.
 */
export function descreverErro(erro: unknown): { erro: string; codigo: string } & DetalhesErro {
  if (erro instanceof ErroApp) return { erro: erro.message, codigo: erro.codigo, ...erro.detalhes };
  // Registra só o código e a mensagem do erro, nunca o objeto inteiro (pilha e propriedades extras podem trazer dados).
  const codigoOriginal = typeof (erro as { code?: unknown } | null)?.code === 'string'
    ? (erro as { code: string }).code
    : 'sem-codigo';
  const mensagemOriginal = erro instanceof Error ? erro.message : 'erro sem mensagem';
  console.error(`[Arthena Hub] erro inesperado (código: ${codigoOriginal}): ${mensagemOriginal}`);
  return { erro: 'Algo inesperado aconteceu. Tente de novo.', codigo: 'INESPERADO' };
}
