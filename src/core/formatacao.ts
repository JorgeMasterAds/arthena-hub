const doisDigitos = (valor: number): string => String(valor).padStart(2, '0');

function dataValida(iso: string): Date | null {
  const data = new Date(iso);
  return Number.isNaN(data.getTime()) ? null : data;
}

/** DD/MM/AAAA HH:mm no horário local. Vazio se a data for inválida. */
export function formatarDataHora(iso: string): string {
  const data = dataValida(iso);
  if (!data) return '';
  const dia = doisDigitos(data.getDate());
  const mes = doisDigitos(data.getMonth() + 1);
  const hora = doisDigitos(data.getHours());
  const minuto = doisDigitos(data.getMinutes());
  return `${dia}/${mes}/${data.getFullYear()} ${hora}:${minuto}`;
}

/** HH:mm no horário local. Vazio se a data for inválida. */
export function formatarHora(iso: string): string {
  const data = dataValida(iso);
  if (!data) return '';
  return `${doisDigitos(data.getHours())}:${doisDigitos(data.getMinutes())}`;
}

/** AAAA-MM-DD_HHmmss no horário local. Usado no nome dos arquivos de áudio. */
export function carimboDeArquivo(iso: string): string {
  const data = dataValida(iso) ?? new Date();
  const dataParte = `${data.getFullYear()}-${doisDigitos(data.getMonth() + 1)}-${doisDigitos(data.getDate())}`;
  const horaParte = `${doisDigitos(data.getHours())}${doisDigitos(data.getMinutes())}${doisDigitos(data.getSeconds())}`;
  return `${dataParte}_${horaParte}`;
}

/** Deixa um texto seguro como nome de pasta ou de arquivo no Windows e no macOS. */
export function nomeSeguro(texto: string, padrao: string, maximo = 80): string {
  const limpo = texto
    .replace(/[\u0000-\u001f\u007f<>:"\/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, maximo)
    .replace(/[. ]+$/, '');
  if (!limpo) return padrao;
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(limpo)) return `_${limpo}`;
  return limpo;
}

/** Texto normalizado para busca: sem acento e sem diferença de maiúsculas. */
export function normalizarBusca(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

const FUSO_BRASILIA = 'America/Sao_Paulo';
const FORMATO_BRASILIA = new Intl.DateTimeFormat('en-US', {
  timeZone: FUSO_BRASILIA,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Partes da data no horário de Brasília, qualquer que seja o fuso do computador. */
function partesEmBrasilia(instante: Date): Record<string, string> {
  const partes: Record<string, string> = {};
  for (const parte of FORMATO_BRASILIA.formatToParts(instante)) partes[parte.type] = parte.value;
  return partes;
}

/** DD/MM/AAAA HH:mm no horário de Brasília. Vazio se a data for inválida. */
export function formatarDataHoraBrasilia(instante: Date): string {
  if (Number.isNaN(instante.getTime())) return '';
  const partes = partesEmBrasilia(instante);
  return `${partes.day}/${partes.month}/${partes.year} ${partes.hour}:${partes.minute}`;
}

/** AAAA-MM-DD no horário de Brasília. Usado no nome do arquivo exportado. Vazio se a data for inválida. */
export function dataDoArquivoBrasilia(instante: Date): string {
  if (Number.isNaN(instante.getTime())) return '';
  const partes = partesEmBrasilia(instante);
  return `${partes.year}-${partes.month}-${partes.day}`;
}
