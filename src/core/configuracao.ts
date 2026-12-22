const EXPRESSAO_ASPAS = /^(["'])(.*)\1$/;

function removerAspas(valor: string): string {
  const casamento = EXPRESSAO_ASPAS.exec(valor);
  return casamento ? casamento[2] : valor;
}

/** Lê um arquivo .env: linhas CHAVE=valor, ignorando vazias e comentários com #. */
export function parseArquivoEnv(conteudo: string): Record<string, string> {
  const variaveis: Record<string, string> = {};
  for (const linhaBruta of conteudo.split(/\r?\n/)) {
    const linha = linhaBruta.trim();
    if (linha === '' || linha.startsWith('#')) {
      continue;
    }
    const posicaoIgual = linha.indexOf('=');
    if (posicaoIgual === -1) {
      continue;
    }
    const chave = linha.slice(0, posicaoIgual).trim();
    if (chave === '') {
      continue;
    }
    variaveis[chave] = removerAspas(linha.slice(posicaoIgual + 1).trim());
  }
  return variaveis;
}
