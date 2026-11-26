import { SELETORES } from './seletores';

/**
 * Leitura dos participantes do grupo aberto (Extrair leads do grupo), feita na página do WhatsApp Web.
 *
 * Só lê a tela. Nunca clica em nada da conversa, nunca digita e nunca envia. O único movimento é a rolagem da lista
 * de participantes, para ver todos. O código roda com executeJavaScript na vista da conta, no processo principal,
 * como as outras leituras de página do app. Este arquivo monta esse código e confere a resposta; quem chama é
 * src/desktop/extrair-grupo-servico.ts.
 *
 * Atenção: o WhatsApp Web muda a estrutura do HTML sem aviso. A gaveta das informações vem de seletores.ts. As linhas
 * de participante e o número (atributo data-id, no padrão de leitura.ts) são deste arquivo, porque só a lista de
 * participantes usa. Nada disto foi conferido contra a lista de participantes real. Se a lista vier vazia ou sem
 * telefones, o ajuste é aqui.
 */

/** Um participante lido da página. Telefone só com dígitos; vazio quando o WhatsApp não mostra o número. */
export interface ParticipanteLido {
  nome: string;
  telefone: string;
}

/** Por que a página não deu a lista: as informações do grupo estão fechadas, ou a lista não apareceu. */
export type MotivoLeituraGrupo = 'gaveta-fechada' | 'sem-participantes';

/** Resposta de um passo de leitura. `fim` é true quando a lista já está no fim (não há mais o que rolar). */
export type LeituraParticipantes =
  | { ok: true; participantes: ParticipanteLido[]; fim: boolean }
  | { ok: false; motivo: MotivoLeituraGrupo };

/** 'topo' volta ao começo da lista e lê; 'avancar' desce uma parte da lista e lê o que apareceu. */
export type AcaoPassoParticipantes = 'topo' | 'avancar';

const SELETOR_GAVETA = SELETORES.gavetaDoContato[0];

/**
 * Corpo do código que a página executa. Recebe a ação e devolve { ok, participantes, fim } ou { ok: false, motivo }.
 * O texto é fixo: só o seletor da gaveta (de seletores.ts) entra nele, em JSON. Escrito com String.raw para que as
 * barras das expressões regulares cheguem à página do mesmo jeito. Só ASCII aqui: os caracteres invisíveis de direção
 * (que o WhatsApp põe em volta de alguns números) são reconhecidos pelo código, não por escape.
 */
const CORPO_DO_PASSO = String.raw`async function (acao) {
  var SELETOR_GAVETA = ${JSON.stringify(SELETOR_GAVETA)};
  var SELETORES_LINHA = ['[role="listitem"]', '[data-testid="cell-frame-container"]'];
  function esperar(ms) {
    return new Promise(function (resolver) { setTimeout(resolver, ms); });
  }
  function limpar(texto) {
    var original = String(texto || '');
    var saida = '';
    for (var i = 0; i < original.length; i += 1) {
      var codigo = original.charCodeAt(i);
      var invisivel = codigo < 32 || codigo === 127 || codigo === 0x200e || codigo === 0x200f ||
        (codigo >= 0x202a && codigo <= 0x202e) || (codigo >= 0x2066 && codigo <= 0x2069);
      saida += invisivel ? ' ' : original.charAt(i);
    }
    return saida.replace(/\s+/g, ' ').replace(/^~\s*/, '').trim();
  }
  function telefoneDoTexto(texto) {
    if (!/^\+?[\d\s().-]+$/.test(texto)) return '';
    var digitos = texto.replace(/\D/g, '');
    return digitos.length >= 8 && digitos.length <= 15 ? digitos : '';
  }
  function linhasDaGaveta(gaveta) {
    for (var i = 0; i < SELETORES_LINHA.length; i += 1) {
      var achadas = gaveta.querySelectorAll(SELETORES_LINHA[i]);
      if (achadas.length > 0) return Array.prototype.slice.call(achadas);
    }
    return [];
  }
  function listaRolavel(gaveta) {
    var linhas = linhasDaGaveta(gaveta);
    var inicio = linhas.length > 0 ? linhas[0].parentElement : null;
    for (var atual = inicio; atual && gaveta.contains(atual); atual = atual.parentElement) {
      var estilo = window.getComputedStyle(atual);
      var rola = estilo.overflowY === 'auto' || estilo.overflowY === 'scroll';
      if (rola && atual.scrollHeight > atual.clientHeight + 4) return atual;
    }
    return null;
  }
  function lerParticipante(linha) {
    var nome = null;
    var telefone = '';
    var titulos = linha.querySelectorAll('span[title]');
    for (var i = 0; i < titulos.length; i += 1) {
      var texto = limpar(titulos[i].getAttribute('title'));
      if (texto === '') continue;
      var fone = telefoneDoTexto(texto);
      if (fone !== '') {
        if (telefone === '') telefone = fone;
      } else if (nome === null) {
        nome = texto;
      }
    }
    var elementos = [linha].concat(Array.prototype.slice.call(linha.querySelectorAll('[data-id]')));
    for (var j = 0; j < elementos.length && telefone === ''; j += 1) {
      var achado = /(?:^|_)(\d{8,15})@c\.us(?:_|$)/.exec(elementos[j].getAttribute('data-id') || '');
      if (achado !== null) telefone = achado[1];
    }
    if (nome !== null && /^(você|voce|you)$/i.test(nome)) return null;
    if (nome === null && telefone === '') return null;
    return { nome: nome === null ? '' : nome.slice(0, 120), telefone: telefone };
  }
  var gaveta = document.querySelector(SELETOR_GAVETA);
  if (gaveta === null) return { ok: false, motivo: 'gaveta-fechada' };
  var lista = listaRolavel(gaveta);
  if (lista !== null && acao === 'topo') lista.scrollTop = 0;
  if (lista !== null && acao === 'avancar') lista.scrollTop = lista.scrollTop + Math.floor(lista.clientHeight * 0.8);
  await esperar(300);
  gaveta = document.querySelector(SELETOR_GAVETA);
  if (gaveta === null) return { ok: false, motivo: 'gaveta-fechada' };
  var linhas = linhasDaGaveta(gaveta);
  if (linhas.length === 0) return { ok: false, motivo: 'sem-participantes' };
  var participantes = [];
  for (var k = 0; k < linhas.length; k += 1) {
    var lido = lerParticipante(linhas[k]);
    if (lido !== null) participantes.push(lido);
  }
  var depois = listaRolavel(gaveta);
  var fim = depois === null || depois.scrollTop + depois.clientHeight >= depois.scrollHeight - 4;
  return { ok: true, participantes: participantes, fim: fim };
}`;

/**
 * Código de um passo de leitura, pronto para executeJavaScript. A ação entra só como um de dois valores fixos.
 * Nenhum dado da página entra no código: o que a página devolve passa por lerRespostaParticipantes.
 */
export function montarScriptParticipantes(acao: AcaoPassoParticipantes): string {
  const acaoSegura: AcaoPassoParticipantes = acao === 'avancar' ? 'avancar' : 'topo';
  return `(${CORPO_DO_PASSO})(${JSON.stringify(acaoSegura)})`;
}

/** Limite de participantes aceitos de um único passo. A lista visível cabe bem abaixo disso. */
const LIMITE_POR_PASSO = 1000;

/**
 * Confere a resposta da página antes de usar. Devolve null quando o formato não bate. Telefone que não tem de 8 a 15
 * dígitos vira vazio; nome vazio e telefone vazio juntos são descartados.
 */
export function lerRespostaParticipantes(bruto: unknown): LeituraParticipantes | null {
  if (typeof bruto !== 'object' || bruto === null) {
    return null;
  }
  const dados = bruto as Record<string, unknown>;
  if (dados.ok === false) {
    if (dados.motivo === 'gaveta-fechada' || dados.motivo === 'sem-participantes') {
      return { ok: false, motivo: dados.motivo };
    }
    return null;
  }
  if (dados.ok !== true || !Array.isArray(dados.participantes) || typeof dados.fim !== 'boolean') {
    return null;
  }
  const participantes: ParticipanteLido[] = [];
  for (const item of dados.participantes.slice(0, LIMITE_POR_PASSO)) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const { nome, telefone } = item as Record<string, unknown>;
    const nomeLimpo = typeof nome === 'string' ? nome.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 120) : '';
    const digitos = typeof telefone === 'string' ? telefone.replace(/\D/g, '') : '';
    const telefoneLimpo = digitos.length >= 8 && digitos.length <= 15 ? digitos : '';
    if (nomeLimpo === '' && telefoneLimpo === '') {
      continue;
    }
    participantes.push({ nome: nomeLimpo, telefone: telefoneLimpo });
  }
  return { ok: true, participantes, fim: dados.fim };
}
