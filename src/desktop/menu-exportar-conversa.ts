/**
 * Exportar a conversa aberta para um arquivo de texto ("Exportar conversa para texto" no botão direito).
 * Funções sem o Electron, então são testáveis sem o app: a leitura recebe a ponte por parâmetro.
 * O diálogo de salvar e a gravação ficam em menu-contexto.ts.
 */
import { dataDoArquivoBrasilia, formatarDataHoraBrasilia, nomeSeguro } from '../core/formatacao';
import type { ContaId, MensagemConversa } from '../core/tipos';
import type { PonteWhatsApp } from './ponte-whatsapp';

/** Mensagens da conversa aberta que entram na exportação: as últimas carregadas na página, até este número. */
export const LIMITE_MENSAGENS_EXPORTACAO = 500;

/** Tamanho máximo do nome do contato dentro do nome do arquivo. */
const LIMITE_NOME_NO_ARQUIVO = 60;

export const MENSAGEM_SEM_CONVERSA = 'Abra uma conversa no WhatsApp desta conta para exportar.';
export const MENSAGEM_SEM_MENSAGENS =
  'Não encontrei mensagens com texto carregadas nesta conversa. Role a conversa para cima para carregar mais mensagens e tente de novo.';
export const MENSAGEM_FALHA_AO_SALVAR =
  'Não consegui salvar o arquivo. Confira se a pasta existe, se você pode gravar nela e se o arquivo não está aberto em outro programa.';

/** O que a leitura da página devolve. Contato null quer dizer que nenhuma conversa está aberta. */
export interface LeituraDaConversa {
  contato: string | null;
  mensagens: MensagemConversa[];
}

/**
 * Lê o contato e as mensagens carregadas da conversa aberta. Sem conversa aberta, não pede as mensagens.
 * Só lê a página: nada é enviado ao WhatsApp.
 */
export async function lerConversaParaExportar(
  ponte: Pick<PonteWhatsApp, 'pedirContato' | 'pedirMensagens'>,
  contaId: ContaId
): Promise<LeituraDaConversa> {
  const contato = await ponte.pedirContato(contaId);
  if (contato === null) {
    return { contato: null, mensagens: [] };
  }
  return { contato, mensagens: await ponte.pedirMensagens(contaId, LIMITE_MENSAGENS_EXPORTACAO) };
}

/**
 * Linha de uma mensagem: "DD/MM/AAAA HH:mm - Autor: texto". Sem data ou hora, usa o que houver;
 * sem autor, sai só a data, a hora e o texto.
 */
export function linhaDaMensagem(mensagem: MensagemConversa): string {
  const quando = [mensagem.data, mensagem.hora]
    .map((parte) => parte.trim())
    .filter((parte) => parte !== '')
    .join(' ');
  const autor = mensagem.daMinha ? 'Eu' : mensagem.autor.trim();
  const texto = mensagem.texto.trim();
  if (autor === '') {
    return quando === '' ? texto : `${quando} - ${texto}`;
  }
  return quando === '' ? `${autor}: ${texto}` : `${quando} - ${autor}: ${texto}`;
}

/**
 * Conteúdo do arquivo: cabeçalho com o contato e a hora da exportação (horário de Brasília), linha em branco e
 * uma linha por mensagem. Sai com BOM UTF-8 e fim de linha CRLF, para o Bloco de Notas mostrar os acentos.
 */
export function conteudoDaConversa(entrada: { contato: string; mensagens: MensagemConversa[]; exportadaEm: Date }): string {
  const cabecalho = `Conversa com ${entrada.contato} — exportada em ${formatarDataHoraBrasilia(entrada.exportadaEm)} (horário de Brasília)`;
  const texto = [cabecalho, '', ...entrada.mensagens.map(linhaDaMensagem)].join('\n');
  return `﻿${texto.replace(/\r\n|\r|\n/g, '\r\n')}\r\n`;
}

/** Nome sugerido para o arquivo: "Conversa - <contato> - AAAA-MM-DD.txt", sem caracteres que o Windows não aceita. */
export function nomeDoArquivoDaConversa(contato: string, exportadaEm: Date): string {
  return `Conversa - ${nomeSeguro(contato, 'Contato', LIMITE_NOME_NO_ARQUIVO)} - ${dataDoArquivoBrasilia(exportadaEm)}.txt`;
}
