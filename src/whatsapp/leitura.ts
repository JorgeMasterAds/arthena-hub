import { dataDaMensagem, type UltimaMensagemDaConversa } from '../core/falta-responder';
import type { MensagemConversa } from '../core/tipos';
import { interpretarCabecalhoMensagem, limitarMensagens, normalizarTituloContato } from '../core/whatsapp';
import { SELETORES } from './seletores';

/**
 * Nome do contato com a conversa aberta, ou null quando nenhuma conversa está aberta.
 * Só lê a página: não altera nada. Qualquer falha de leitura vira null.
 */
export function lerTituloContato(): string | null {
  try {
    if (!document.querySelector(SELETORES.cabecalhoConversa)) {
      return null;
    }
    for (const seletor of SELETORES.tituloConversa) {
      for (const elemento of document.querySelectorAll(seletor)) {
        // Prefere o atributo title (nome completo). Se não houver texto útil nele, usa o texto visível.
        for (const candidato of [elemento.getAttribute('title'), elemento.textContent]) {
          const nome = normalizarTituloContato(candidato);
          if (nome !== null) {
            return nome;
          }
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Últimas mensagens visíveis da conversa aberta, na ordem da tela, com no máximo `limite` itens.
 * Mensagens sem texto são ignoradas. Pode lançar exceção se a estrutura da página mudar:
 * quem chama deve tratar o erro.
 */
export function lerMensagens(limite: number): MensagemConversa[] {
  const lista: MensagemConversa[] = [];
  for (const linha of document.querySelectorAll(SELETORES.linhaDeMensagem)) {
    const meta = linha.getAttribute('data-pre-plain-text') ?? '';
    const cabecalho = interpretarCabecalhoMensagem(meta);
    const daMinha = linha.closest(SELETORES.mensagemMinha) !== null;
    const texto = ((linha.querySelector(SELETORES.textoDaMensagem) ?? linha).textContent ?? '').trim();
    if (texto === '') {
      continue;
    }
    lista.push({
      autor: daMinha ? 'Eu' : (cabecalho?.autor ?? ''),
      daMinha,
      texto,
      hora: cabecalho?.hora ?? '',
      data: cabecalho?.data ?? '',
    });
  }
  return limitarMensagens(lista, limite);
}

/**
 * Última mensagem da conversa aberta: quem enviou e a data do cabeçalho. Vale a última linha da conversa, mesmo sem
 * texto (áudio e imagem sem legenda contam). Null sem conversa aberta ou sem mensagem. Só lê a página: falha vira null.
 */
export function lerUltimaMensagemDaConversa(): UltimaMensagemDaConversa | null {
  try {
    if (!document.querySelector(SELETORES.cabecalhoConversa)) {
      return null;
    }
    const linhas = document.querySelectorAll(SELETORES.linhaDeMensagem);
    if (linhas.length === 0) {
      return null;
    }
    const ultima = linhas[linhas.length - 1];
    return {
      deQuem: ultima.closest(SELETORES.mensagemMinha) !== null ? 'eu' : 'contato',
      quando: dataDaMensagem(ultima.getAttribute('data-pre-plain-text') ?? ''),
    };
  } catch {
    return null;
  }
}

/**
 * Número de telefone de um identificador de mensagem, só com dígitos, ou null.
 * Só aceita contato individual (@c.us). Grupos, listas de transmissão e identificadores @lid não dão número.
 */
export function numeroDoIdentificador(identificador: string | null): string | null {
  if (identificador === null) {
    return null;
  }
  const achado = /^(?:true|false)_(\d{8,15})@c\.us(?:_|$)/.exec(identificador);
  return achado === null ? null : achado[1];
}

/** Identificador @lid de um identificador de mensagem ("123456789012345@lid"), ou null. Sem número, não serve ao CRM por telefone. */
export function lidDoIdentificador(identificador: string | null): string | null {
  if (identificador === null) {
    return null;
  }
  const achado = /^(?:true|false)_(\d{4,25}@lid)(?:_|$)/.exec(identificador);
  return achado === null ? null : achado[1];
}

/** true quando o identificador de mensagem é de um grupo (@g.us). Conversa de grupo não usa o CRM. */
export function ehGrupoDoIdentificador(identificador: string | null): boolean {
  return identificador !== null && /^(?:true|false)_\d[\d-]*@g\.us(?:_|$)/.test(identificador);
}

/** Número exibido no cabeçalho quando o contato não está salvo (ex.: "+55 11 99999-9999"). Nome com letra não conta. */
export function numeroDeTituloFormatado(texto: string | null): string | null {
  if (texto === null) {
    return null;
  }
  const aparado = texto.trim();
  if (!/^\+?[\d\s().-]+$/.test(aparado)) {
    return null;
  }
  const digitos = aparado.replace(/\D/g, '');
  return digitos.length >= 8 && digitos.length <= 15 ? digitos : null;
}

/**
 * Identificador do chat (data-id) da linha da lista de conversas que tem o nome da conversa aberta. Só vale quando
 * todas as linhas com esse nome trazem o mesmo identificador: nome repetido em dois chats não escolhe sozinho.
 * Não depende de mensagem carregada, então serve logo depois de trocar de conversa. Só lê a página: falha vira null.
 */
export function lerIdentificadorDaLinhaAberta(): string | null {
  try {
    const titulo = lerTituloContato();
    if (titulo === null) {
      return null;
    }
    const identificadores = new Set<string>();
    for (const seletorLinha of SELETORES.linhaDaLista) {
      for (const linha of document.querySelectorAll(seletorLinha)) {
        const nomeCasa = Array.from(linha.querySelectorAll(SELETORES.tituloDaLinha.join(', '))).some(
          (elemento) => normalizarTituloContato(elemento.getAttribute('title')) === titulo,
        );
        if (!nomeCasa) {
          continue;
        }
        const comIdentificador = linha.hasAttribute(SELETORES.atributoIdentificador)
          ? linha
          : linha.querySelector(`[${SELETORES.atributoIdentificador}]`);
        const identificador = comIdentificador?.getAttribute(SELETORES.atributoIdentificador) ?? null;
        if (identificador !== null) {
          identificadores.add(identificador);
        }
      }
    }
    return identificadores.size === 1 ? (Array.from(identificadores)[0] ?? null) : null;
  } catch {
    return null;
  }
}

/** Número de telefone de um identificador de chat da lista ("false_5511999999999@c.us" ou "5511999999999@c.us"), ou null. */
function numeroDoIdentificadorDaLinha(identificador: string): string | null {
  const achado = /(?:^|_)(\d{8,15})@c\.us(?:_|$)/.exec(identificador);
  return achado === null ? null : (achado[1] ?? null);
}

/** Identificador @lid de um identificador de chat da lista, ou null. */
function lidDoIdentificadorDaLinha(identificador: string): string | null {
  const achado = /(?:^|_)(\d{4,25}@lid)(?:_|$)/.exec(identificador);
  return achado === null ? null : (achado[1] ?? null);
}

/**
 * Identificadores da conversa aberta, lidos das mensagens: número (@c.us), id @lid e se é grupo.
 * Só lê a página: não altera nada. Qualquer falha de leitura vira vazio.
 */
export function lerIdentificadoresDaConversa(): { telefone: string | null; lid: string | null; grupo: boolean } {
  const vazio = { telefone: null, lid: null, grupo: false };
  try {
    if (!document.querySelector(SELETORES.cabecalhoConversa)) {
      return vazio;
    }
    let telefone: string | null = null;
    let lid: string | null = null;
    for (const elemento of document.querySelectorAll(SELETORES.identificadorDeMensagem)) {
      const identificador = elemento.getAttribute(SELETORES.atributoIdentificador);
      // Em conversa de grupo, todas as mensagens são do grupo: basta uma para saber.
      if (ehGrupoDoIdentificador(identificador)) {
        return { telefone: null, lid: null, grupo: true };
      }
      telefone = telefone ?? numeroDoIdentificador(identificador);
      lid = lid ?? lidDoIdentificador(identificador);
    }
    if (telefone === null && lid === null) {
      // Sem mensagem lida (conversa recém-aberta, ou mensagens fora da tela): vale o identificador do chat na lista.
      const daLista = lerIdentificadorDaLinhaAberta();
      if (daLista !== null) {
        if (daLista.includes('@g.us')) {
          return { telefone: null, lid: null, grupo: true };
        }
        telefone = numeroDoIdentificadorDaLinha(daLista);
        lid = lidDoIdentificadorDaLinha(daLista);
      }
    }
    return { telefone, lid, grupo: false };
  } catch {
    return vazio;
  }
}

/**
 * Telefone do contato com a conversa aberta, só com dígitos (ex.: "5511999999999"), ou null.
 * Primeiro procura no identificador das mensagens; depois no cabeçalho, quando o contato não está salvo.
 * Só lê a página: não altera nada. Qualquer falha de leitura vira null.
 */
export function lerTelefoneContato(): string | null {
  try {
    if (!document.querySelector(SELETORES.cabecalhoConversa)) {
      return null;
    }
    for (const elemento of document.querySelectorAll(SELETORES.identificadorDeMensagem)) {
      const numero = numeroDoIdentificador(elemento.getAttribute(SELETORES.atributoIdentificador));
      if (numero !== null) {
        return numero;
      }
    }
    for (const seletor of SELETORES.tituloConversa) {
      for (const elemento of document.querySelectorAll(seletor)) {
        for (const candidato of [elemento.getAttribute('title'), elemento.textContent]) {
          const numero = numeroDeTituloFormatado(candidato);
          if (numero !== null) {
            return numero;
          }
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

/** Identificadores da conversa aberta, como a ponte manda ao CRM. */
export interface IdentificadoresDaConversa {
  telefone: string | null;
  lid: string | null;
  grupo: boolean;
}

/** Leitores da página usados na espera. Os testes passam leitores falsos. */
export interface LeitoresDaConversa {
  conversaAberta: () => boolean;
  identificadores: () => IdentificadoresDaConversa;
  telefoneDoCabecalho: () => string | null;
}

/**
 * Lê os identificadores da conversa e, se a conversa já abriu mas as mensagens ainda não chegaram (nem número,
 * nem @lid, nem grupo), espera um pouco e lê de novo. Sem a espera, o CRM recebia só o nome e mostrava
 * "não encontrado" para um contato que tem lead. Conversa sem mensagens responde depois das tentativas.
 */
export async function lerIdentificadoresComEspera(
  leitores: LeitoresDaConversa,
  esperar: (ms: number) => Promise<void>,
  tentativas = 8,
  intervaloMs = 150,
): Promise<IdentificadoresDaConversa> {
  let lidos = leitores.identificadores();
  for (let tentativa = 0; tentativa < tentativas; tentativa += 1) {
    const incompleto = lidos.telefone === null && lidos.lid === null && !lidos.grupo;
    if (!incompleto || !leitores.conversaAberta() || leitores.telefoneDoCabecalho() !== null) {
      break;
    }
    await esperar(intervaloMs);
    lidos = leitores.identificadores();
  }
  return { ...lidos, telefone: lidos.telefone ?? leitores.telefoneDoCabecalho() };
}
