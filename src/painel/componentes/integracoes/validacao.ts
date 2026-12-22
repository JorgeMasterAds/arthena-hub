const HOSTS_LOCAIS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Confere um endereço de integração: https em qualquer host, ou http só para localhost.
 * Devolve a mensagem para o campo, ou null quando o endereço vale. Vazio só é erro se o campo for obrigatório.
 */
export function erroEndereco(valor: string, obrigatorio: boolean): string | null {
  const texto = valor.trim();
  if (texto === '') {
    return obrigatorio ? 'Informe o endereço.' : null;
  }
  let destino: URL;
  try {
    destino = new URL(texto);
  } catch {
    return 'Endereço inválido. Confira se começa com https://';
  }
  if (destino.protocol === 'https:') {
    return null;
  }
  if (destino.protocol === 'http:' && HOSTS_LOCAIS.has(destino.hostname)) {
    return null;
  }
  return 'Use https://. Só localhost aceita http://.';
}
