/** Campo de data e hora no formato DD/MM/AAAA HH:mm. Funções puras, sem React, para o teste unitário. */

export type LeituraDataHora = { ok: true; iso: string } | { ok: false; erro: string };

const FORMATO_DATA_HORA = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/;

/** Enquanto o usuário digita, deixa só os dígitos e põe as barras, o espaço e os dois-pontos no lugar. */
export function mascararDataHora(valor: string): string {
  const digitos = valor.replace(/\D/g, '').slice(0, 12);
  let texto = digitos.slice(0, 2);
  if (digitos.length > 2) texto += `/${digitos.slice(2, 4)}`;
  if (digitos.length > 4) texto += `/${digitos.slice(4, 8)}`;
  if (digitos.length > 8) texto += ` ${digitos.slice(8, 10)}`;
  if (digitos.length > 10) texto += `:${digitos.slice(10, 12)}`;
  return texto;
}

/**
 * Converte DD/MM/AAAA HH:mm, no horário local, para ISO 8601 em UTC.
 * Recusa dia, mês, ano ou hora que não existem (por exemplo, 31/02).
 */
export function lerDataHora(texto: string): LeituraDataHora {
  const casa = FORMATO_DATA_HORA.exec(texto.trim());
  if (casa === null) {
    return { ok: false, erro: 'Use o formato DD/MM/AAAA HH:mm, por exemplo 14/10/2026 09:30.' };
  }
  const dia = Number(casa[1]);
  const mes = Number(casa[2]);
  const ano = Number(casa[3]);
  const hora = Number(casa[4]);
  const minuto = Number(casa[5]);
  if (ano < 2000 || ano > 2100) {
    return { ok: false, erro: 'Ano inválido. Use um ano entre 2000 e 2100.' };
  }
  if (mes < 1 || mes > 12) {
    return { ok: false, erro: 'Mês inválido. Use de 01 a 12.' };
  }
  const diasNoMes = new Date(ano, mes, 0).getDate();
  if (dia < 1 || dia > diasNoMes) {
    return { ok: false, erro: `Dia inválido para esse mês. Use de 01 a ${String(diasNoMes).padStart(2, '0')}.` };
  }
  if (hora > 23 || minuto > 59) {
    return { ok: false, erro: 'Hora inválida. Use de 00:00 a 23:59.' };
  }
  return { ok: true, iso: new Date(ano, mes - 1, dia, hora, minuto, 0, 0).toISOString() };
}
