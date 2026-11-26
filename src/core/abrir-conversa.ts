/**
 * Abrir conversa por número: limpa o número digitado e monta o link do WhatsApp Web que abre a conversa
 * com o texto já na caixa. O link nunca envia nada: quem aperta Enter é o usuário.
 * Fica no núcleo (sem Electron) para o painel mostrar o mesmo erro que o processo principal confere.
 */

const ENDERECO_CONVERSA = 'https://web.whatsapp.com/send';

/** Código do Brasil: quem digita só o DDD (10 ou 11 dígitos) ganha o 55 na frente. */
const DDI_BRASIL = '55';

/**
 * Mínimo de 10 dígitos (DDD + número): sem DDD o WhatsApp abriria a conversa com outra pessoa ou com número inexistente.
 * O máximo é o mesmo do telefoneValido (src/whatsapp/injecao/pedidos.ts): 15 dígitos.
 */
const DIGITOS_MINIMOS = 10;
const DIGITOS_MAXIMOS = 15;

export type ResultadoAbrirConversa = { ok: true; numero: string; url: string } | { ok: false; erro: string };

/** Só os dígitos do que foi digitado: "+55 (11) 99999-0000" vira "5511999990000". */
export function somenteDigitos(valor: string): string {
  return valor.replace(/\D/g, '');
}

/** Põe o 55 quando o número vier só com DDD (10 ou 11 dígitos). Não confere a quantidade total de dígitos. */
export function numeroComDdi(valor: string): string {
  const digitos = somenteDigitos(valor);
  return digitos.length === 10 || digitos.length === 11 ? `${DDI_BRASIL}${digitos}` : digitos;
}

/** Confere o número e monta o link da conversa. Texto vazio ou só com espaços não entra no link. */
export function montarLinkConversa(entrada: { numero: string; texto?: string }): ResultadoAbrirConversa {
  const numero = numeroComDdi(entrada.numero);
  if (numero.length === 0) {
    return { ok: false, erro: 'Digite o número com DDD.' };
  }
  if (numero.length < DIGITOS_MINIMOS) {
    return { ok: false, erro: 'Número incompleto. Digite o número com DDD.' };
  }
  if (numero.length > DIGITOS_MAXIMOS) {
    return { ok: false, erro: 'Número longo demais. Confira os dígitos.' };
  }
  const texto = (entrada.texto ?? '').trim();
  const url =
    texto === ''
      ? `${ENDERECO_CONVERSA}?phone=${numero}`
      : `${ENDERECO_CONVERSA}?phone=${numero}&text=${encodeURIComponent(texto)}`;
  return { ok: true, numero, url };
}
