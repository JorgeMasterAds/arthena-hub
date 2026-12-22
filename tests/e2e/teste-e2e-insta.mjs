/**
 * Teste E2E do Arthena Hub contra o app real compilado (out-insta/main/index.js).
 * Sobe o Electron com depuração remota (CDP), conecta no painel, na faixa de contas e nas páginas simuladas do
 * Instagram (fixture) e exercita a interface e os arquivos em disco numa pasta de teste nova (tests/e2e/.tmp-insta).
 * Nunca usa dados reais e nunca acessa instagram.com.
 * Uso: npm run teste:insta (faz o build antes) ou node tests/e2e/teste-e2e-insta.mjs (com o build pronto).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PASTA_BASE = path.join(RAIZ, 'tests', 'e2e', '.tmp-insta');
const PASTA_FIXTURE = path.join(RAIZ, 'tests', 'e2e', 'fixtures', 'instagram-simulado.html');
const ARQUIVO_PRINCIPAL = path.join(RAIZ, 'out-insta', 'main', 'index.js');
const NOME_CONTA_1 = 'Instagram';
const NOME_CONTA_2 = 'Loja';
const NOME_CONTA_2_NOVO = 'Loja 2';
// Link de outro site: a validação recusa antes de qualquer acesso à rede. Nenhum link do Instagram é usado aqui.
const LINK_INVALIDO = 'https://exemplo.com/post/123';
// Limites: nenhuma etapa passa de 20 s e o teste inteiro não passa de 240 s (o I15 reinicia o app).
const LIMITE_TOTAL_MS = 240000;
const LIMITE_ETAPA_MS = 20000;
const TEMPO = { curto: 5000, medio: 10000, longo: 15000 };
const SELETOR_TOAST = {
  erro: '[data-sonner-toast][data-type="error"]',
  sucesso: '[data-sonner-toast][data-type="success"]',
};

/**
 * Limita uma promessa. Se passar do prazo, rejeita com "estourou ..." e a promessa original fica para trás.
 * Isso impede que uma chamada travada (CDP, fetch, WebSocket) prenda o teste.
 */
function comLimite(promessa, ms, descricao) {
  let temporizador;
  const prazo = new Promise((_, rejeitar) => {
    temporizador = setTimeout(() => rejeitar(new Error(`estourou ${ms / 1000} s em ${descricao}`)), ms);
  });
  return Promise.race([promessa, prazo]).finally(() => clearTimeout(temporizador));
}

const estado = {
  pasta: '',
  portaCdp: 0,
  executavel: '',
  urlFixture: '',
  logFd: null,
  ids: { conta1: null, conta2: null },
  paginaConta: new Map(), // id da conta -> conexão CDP da página dela
};
const resultados = [];
const conexoes = new Map(); // id do alvo -> { alvo, tipo, conexao }
const eventos = []; // erros de tela (painel, faixa e contas) para o passo I14
const falhasConexao = new Map(); // id do alvo -> instante da última falha de conexão
// A barra de abas só entra na lista de conexões quando um passo a pede (ver barra()): no início, a conexão extra atrasava o painel.
let barraPedida = false;
let electron = null;
let filaSincronizacao = Promise.resolve();

// ---------- Registro de resultados ----------

function registrar(check, resultado, detalhe = '') {
  const completo = String(detalhe).replace(/\s+/g, ' ').trim();
  resultados.push({ check, resultado, detalhe: completo.slice(0, 160), completo });
}

async function passo(check, fn) {
  console.log(`> ${check}`);
  try {
    const retorno = await comLimite(Promise.resolve().then(fn), LIMITE_ETAPA_MS, check);
    if (retorno && typeof retorno === 'object') registrar(check, retorno.resultado, retorno.detalhe);
    else registrar(check, 'PASS', retorno ?? 'ok');
  } catch (erro) {
    registrar(check, 'FAIL', erro?.message ?? String(erro));
    // Etapa travada: o estado do app fica incerto, então o roteiro para aqui.
    if (String(erro?.message ?? '').startsWith('estourou')) throw erro;
  }
}

function imprimirResumo() {
  console.log('');
  console.table(resultados.map((r) => ({ check: r.check, resultado: r.resultado, detalhe: r.detalhe })));
  const contar = (tipo) => resultados.filter((r) => r.resultado === tipo).length;
  console.log(`Total: ${contar('PASS')} PASS, ${contar('FAIL')} FAIL, ${contar('INFO')} INFO`);
  // A tabela corta o detalhe; a falha completa sai aqui.
  for (const r of resultados.filter((item) => item.resultado === 'FAIL')) console.log(`FALHA ${r.check}: ${r.completo}`);
}

// ---------- Esperas e arquivos ----------

const dormir = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

// Repete fn a cada 250 ms até devolver algo verdadeiro ou estourar o limite.
async function esperarAte(descricao, fn, ms = TEMPO.curto, capMs = 4000) {
  const fim = Date.now() + ms;
  let ultimoErro = null;
  for (;;) {
    try {
      // Cada verificação tem teto próprio: uma chamada travada não pode impedir o controle de prazo.
      const valor = await comLimite(Promise.resolve().then(fn), capMs, descricao);
      if (valor) return valor;
    } catch (erro) {
      if (erro.fatal) throw erro;
      ultimoErro = erro;
    }
    if (Date.now() >= fim) break;
    await dormir(250);
  }
  const motivo = ultimoErro ? ` Último erro: ${ultimoErro.message}` : '';
  throw new Error(`tempo esgotado (${ms / 1000} s) esperando ${descricao}.${motivo}`);
}

const caminhoDados = (...partes) => path.join(estado.pasta, 'appdata', 'dados', ...partes);
const caminhoConta = (id, ...partes) => path.join(caminhoDados('contas'), id, ...partes);

async function lerJsonSeExistir(caminho) {
  if (!fs.existsSync(caminho)) return undefined;
  return JSON.parse(await fsp.readFile(caminho, 'utf8'));
}

// Espera um arquivo JSON cumprir a condição. Se não cumprir, a falha mostra o conteúdo que ficou no disco.
async function esperarArquivo(descricao, caminho, condicao, ms = TEMPO.curto) {
  try {
    return await esperarAte(
      descricao,
      async () => {
        const dados = await lerJsonSeExistir(caminho);
        return dados !== undefined && condicao(dados) ? dados : false;
      },
      ms,
    );
  } catch (erro) {
    const atual = await lerJsonSeExistir(caminho).catch(() => 'ilegível');
    throw new Error(`${erro.message} Conteúdo agora: ${JSON.stringify(atual ?? null).slice(0, 300)}`);
  }
}

async function lerContas() {
  const lista = await lerJsonSeExistir(caminhoDados('contas.json'));
  return Array.isArray(lista) ? lista : [];
}

async function listarArquivos(pasta) {
  if (!fs.existsSync(pasta)) return [];
  const saida = [];
  for (const item of await fsp.readdir(pasta, { withFileTypes: true })) {
    const caminho = path.join(pasta, item.name);
    if (item.isDirectory()) saida.push(...(await listarArquivos(caminho)));
    else saida.push(caminho);
  }
  return saida;
}

// ---------- Preparação ----------

function verificarPreRequisitos() {
  const faltando = [
    ARQUIVO_PRINCIPAL,
    path.join(RAIZ, 'out-insta', 'preload', 'pagina.js'),
    path.join(RAIZ, 'out-insta', 'preload', 'painel.js'),
    path.join(RAIZ, 'out-insta', 'renderer', 'index.html'),
    PASTA_FIXTURE,
  ]
    .filter((caminho) => !fs.existsSync(caminho))
    .map((caminho) => path.relative(RAIZ, caminho));
  if (faltando.length > 0) throw new Error(`arquivos ausentes: ${faltando.join(', ')}. Rode npm run build:app:insta antes.`);

  const arquivoPathTxt = path.join(RAIZ, 'node_modules', 'electron', 'path.txt');
  if (!fs.existsSync(arquivoPathTxt)) {
    throw new Error('node_modules/electron/path.txt não existe: o Electron não está instalado (npm install).');
  }
  const relativo = fs.readFileSync(arquivoPathTxt, 'utf8').replaceAll(String.fromCharCode(0xfeff), '').trim();
  const executavel = path.join(RAIZ, 'node_modules', 'electron', 'dist', relativo);
  if (!fs.existsSync(executavel)) throw new Error(`executável do Electron não encontrado: ${executavel}`);
  return executavel;
}

async function criarPastaTeste() {
  const agora = new Date();
  const dois = (n) => String(n).padStart(2, '0');
  const nome = `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}_${dois(agora.getHours())}${dois(agora.getMinutes())}${dois(agora.getSeconds())}`;
  const base = path.join(PASTA_BASE, nome);
  let pasta = base;
  for (let n = 2; fs.existsSync(pasta); n++) pasta = `${base}-${n}`;
  await fsp.mkdir(path.join(pasta, 'appdata'), { recursive: true });
  await fsp.mkdir(path.join(pasta, 'Documentos'), { recursive: true });
  await fsp.mkdir(path.join(pasta, 'Downloads'), { recursive: true });
  return pasta;
}

function portaLivre() {
  return new Promise((resolver, rejeitar) => {
    const temporario = http.createServer();
    temporario.once('error', rejeitar);
    temporario.listen(0, '127.0.0.1', () => {
      const { port } = temporario.address();
      temporario.close(() => resolver(port));
    });
  });
}

// ---------- Processo do Electron ----------

/**
 * Argumentos extras do sistema, só no Linux:
 * - como root (ex.: contêiner de CI) o Chromium não abre sem --no-sandbox;
 * - com uma sessão D-Bus, usa o chaveiro do GNOME (libsecret) para o cofre das chaves. Sem área de trabalho
 *   (xvfb) o Chromium não acha o chaveiro sozinho e o safeStorage fica indisponível. Para rodar sem tela:
 *   dbus-run-session -- sh -c "printf x | gnome-keyring-daemon --unlock --components=secrets >/dev/null; xvfb-run -a node <este arquivo>"
 * Fora do Linux nada muda.
 */
function argumentosDoSistema() {
  if (process.platform !== 'linux') return [];
  const ehRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  const chaveiro = process.env.DBUS_SESSION_BUS_ADDRESS ? ['--password-store=gnome-libsecret'] : [];
  return [...(ehRoot ? ['--no-sandbox'] : []), ...chaveiro];
}

function iniciarElectron(fdLog) {
  const ambiente = { ...process.env, ARTHENA_INSTA_PASTA_TESTE: estado.pasta, ARTHENA_INSTA_URL: estado.urlFixture };
  // Variáveis de desenvolvimento não podem trocar o painel por um servidor de dev nem virar o Electron em Node puro.
  delete ambiente.ELECTRON_RENDERER_URL;
  delete ambiente.ELECTRON_RUN_AS_NODE;
  // Sem windowsHide: no Windows ele faz a janela do app nascer escondida (o app precisa aparecer).
  const filho = spawn(estado.executavel, [ARQUIVO_PRINCIPAL, `--remote-debugging-port=${estado.portaCdp}`, ...argumentosDoSistema()], {
    env: ambiente,
    stdio: ['ignore', fdLog, fdLog],
  });
  filho.on('error', (erro) => {
    filho.erroInicio = erro;
  });
  return filho;
}

async function esperarCdp() {
  await esperarAte('o Electron abrir o depurador (CDP)', async () => {
    const encerrou = electron.exitCode !== null || electron.signalCode !== null;
    if (electron.erroInicio || encerrou) {
      const erro = new Error(
        electron.erroInicio
          ? `não foi possível iniciar o Electron: ${electron.erroInicio.message}`
          : `o Electron encerrou antes de abrir o CDP (código ${electron.exitCode ?? electron.signalCode}). Veja electron.log; se outra instância do Arthena Hub estiver aberta, feche-a.`,
      );
      erro.fatal = true;
      throw erro;
    }
    const resposta = await fetch(`http://127.0.0.1:${estado.portaCdp}/json/list`, { signal: AbortSignal.timeout(2000) });
    await resposta.text();
    return resposta.ok;
  }, TEMPO.longo);
}

// ---------- Cliente CDP mínimo ----------

async function listarAlvos() {
  const resposta = await fetch(`http://127.0.0.1:${estado.portaCdp}/json/list`, { signal: AbortSignal.timeout(3000) });
  const lista = await resposta.json();
  return lista.filter((alvo) => (alvo.type === 'page' || alvo.type === 'webview') && alvo.webSocketDebuggerUrl);
}

// Classifica pela URL de quando a página apareceu. Depois disso, a conexão guarda o tipo (o pushState muda a URL).
function classificarAlvo(url) {
  const endereco = String(url ?? '');
  if (endereco.includes('instagram-simulado')) return 'conta';
  // A faixa (?area=trilho) usa a mesma página do painel, mas não é o painel.
  if (endereco.includes('area=trilho')) return 'trilho';
  // A barra de abas (?area=abas) é outra vista do painel: tem as abas, o voltar, o avançar e o +.
  if (endereco.includes('area=abas')) return 'barra';
  if (endereco.includes('area=')) return null;
  if (endereco.includes('index.html')) return 'painel';
  return null;
}

function abrirConexao(alvo, tipo) {
  return new Promise((resolver, rejeitar) => {
    const ws = new WebSocket(alvo.webSocketDebuggerUrl);
    const conexao = {
      alvo,
      tipo,
      ws,
      proximoId: 0,
      pendentes: new Map(),
      fechada: false,
      fechar() {
        conexao.fechada = true;
        try {
          ws.close();
        } catch {
          // já fechado
        }
      },
    };
    const limite = setTimeout(() => {
      conexao.fechar();
      rejeitar(new Error('a página não respondeu à conexão'));
    }, 5000);
    ws.addEventListener('message', (evento) => receberMensagem(conexao, evento.data));
    ws.addEventListener('close', () => {
      conexao.fechada = true;
      for (const pendente of conexao.pendentes.values()) {
        clearTimeout(pendente.temporizador);
        pendente.rejeitar(new Error('conexão com a página foi fechada'));
      }
      conexao.pendentes.clear();
    });
    ws.addEventListener('error', () => {
      clearTimeout(limite);
      conexao.fechar();
      rejeitar(new Error('falha na conexão com a página'));
    });
    ws.addEventListener('open', async () => {
      try {
        await enviar(conexao, 'Runtime.enable', {}, 5000);
        await enviar(conexao, 'Log.enable', {}, 5000);
        clearTimeout(limite);
        resolver(conexao);
      } catch (erro) {
        clearTimeout(limite);
        conexao.fechar();
        rejeitar(erro);
      }
    });
  });
}

function receberMensagem(conexao, bruto) {
  let msg;
  try {
    msg = JSON.parse(String(bruto));
  } catch {
    return;
  }
  if (msg.id !== undefined && conexao.pendentes.has(msg.id)) {
    const pendente = conexao.pendentes.get(msg.id);
    conexao.pendentes.delete(msg.id);
    clearTimeout(pendente.temporizador);
    if (msg.error) pendente.rejeitar(new Error(msg.error.message ?? 'erro do CDP'));
    else pendente.resolver(msg.result ?? {});
    return;
  }
  const params = msg.params ?? {};
  if (msg.method === 'Runtime.exceptionThrown') {
    const detalhes = params.exceptionDetails ?? {};
    const texto = detalhes.exception?.description ?? detalhes.text ?? 'erro não tratado';
    eventos.push({ origem: conexao.tipo, tipo: 'excecao', fonte: 'javascript', texto: String(texto).split('\n')[0] });
  } else if (msg.method === 'Runtime.consoleAPICalled' && params.type === 'error') {
    // console.error da página: não chega pelo Log, então é contado aqui.
    const texto = (params.args ?? []).map((arg) => arg.value ?? arg.description ?? '').join(' ');
    eventos.push({ origem: conexao.tipo, tipo: 'log', fonte: 'console', texto: String(texto).split('\n')[0] || 'console.error' });
  } else if (msg.method === 'Log.entryAdded' && params.entry?.level === 'error') {
    eventos.push({
      origem: conexao.tipo,
      tipo: 'log',
      fonte: params.entry.source ?? 'outra',
      texto: String(params.entry.text ?? '').split('\n')[0],
    });
  }
}

function enviar(conexao, metodo, params = {}, limiteMs = 10000) {
  return new Promise((resolver, rejeitar) => {
    if (conexao.fechada) {
      rejeitar(new Error('conexão já fechada'));
      return;
    }
    const id = ++conexao.proximoId;
    const temporizador = setTimeout(() => {
      conexao.pendentes.delete(id);
      rejeitar(new Error(`${metodo} sem resposta em ${limiteMs / 1000} s`));
    }, limiteMs);
    conexao.pendentes.set(id, { resolver, rejeitar, temporizador });
    try {
      conexao.ws.send(JSON.stringify({ id, method: metodo, params }));
    } catch (erro) {
      clearTimeout(temporizador);
      conexao.pendentes.delete(id);
      rejeitar(erro);
    }
  });
}

async function avaliar(conexao, expressao) {
  const resposta = await enviar(conexao, 'Runtime.evaluate', {
    expression: expressao,
    awaitPromise: true,
    returnByValue: true,
  });
  if (resposta.exceptionDetails) {
    const detalhes = resposta.exceptionDetails;
    const motivo = detalhes.exception?.description ?? detalhes.text ?? 'erro ao executar na página';
    throw new Error(String(motivo).split('\n')[0]);
  }
  return resposta.result?.value;
}

// Executa uma função definida neste arquivo dentro da página (ela é serializada com toString).
function executarNaPagina(conexao, funcao, ...argumentos) {
  const args = argumentos.map((arg) => JSON.stringify(arg ?? null)).join(', ');
  return avaliar(conexao, `(${funcao.toString()})(${args})`);
}

// Como executarNaPagina, mas a execução conta como gesto do usuário (userGesture do CDP). Um áudio com som só toca assim.
async function executarNaPaginaComGesto(conexao, funcao, ...argumentos) {
  const args = argumentos.map((arg) => JSON.stringify(arg ?? null)).join(', ');
  const resposta = await enviar(conexao, 'Runtime.evaluate', {
    expression: `(${funcao.toString()})(${args})`,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (resposta.exceptionDetails) {
    const detalhes = resposta.exceptionDetails;
    const motivo = detalhes.exception?.description ?? detalhes.text ?? 'erro ao executar na página';
    throw new Error(String(motivo).split('\n')[0]);
  }
  return resposta.result?.value;
}

// Mantém um mapa de conexões alinhado com /json/list (contas são criadas e removidas o tempo todo).
function sincronizar() {
  const execucao = filaSincronizacao.then(fazerSincronizacao);
  filaSincronizacao = execucao.catch(() => {});
  return execucao;
}

async function fazerSincronizacao() {
  const alvos = await listarAlvos();
  const vivos = new Set(alvos.map((alvo) => alvo.id));
  for (const [id, registro] of conexoes) {
    if (!vivos.has(id) || registro.conexao.fechada) {
      registro.conexao.fechar();
      conexoes.delete(id);
    }
  }
  for (const alvo of alvos) {
    const tipo = classificarAlvo(alvo.url);
    if (!tipo || conexoes.has(alvo.id)) continue;
    if (tipo === 'barra' && !barraPedida) continue;
    const ultimaFalha = falhasConexao.get(alvo.id);
    if (ultimaFalha !== undefined && Date.now() - ultimaFalha < 3000) continue;
    try {
      conexoes.set(alvo.id, { alvo, tipo, conexao: await abrirConexao(alvo, tipo) });
      falhasConexao.delete(alvo.id);
    } catch {
      // ainda não aceita conexão; tenta de novo depois de 3 s
      falhasConexao.set(alvo.id, Date.now());
    }
  }
}

function conexaoDo(tipo) {
  for (const registro of conexoes.values()) {
    if (registro.tipo === tipo && !registro.conexao.fechada) return registro.conexao;
  }
  return null;
}

async function painel() {
  let conexao = conexaoDo('painel');
  if (!conexao) {
    await sincronizar();
    conexao = conexaoDo('painel');
  }
  if (!conexao) throw new Error('o painel não está conectado');
  return conexao;
}

async function faixa() {
  let conexao = conexaoDo('trilho');
  if (!conexao) {
    await sincronizar();
    conexao = conexaoDo('trilho');
  }
  if (!conexao) throw new Error('a faixa de contas não está conectada');
  return conexao;
}

// Barra de abas (?area=abas): voltar, avançar, uma aba por página aberta e o botão +.
async function barra() {
  barraPedida = true;
  let conexao = conexaoDo('barra');
  if (!conexao) {
    await sincronizar();
    conexao = conexaoDo('barra');
  }
  if (!conexao) throw new Error('a barra de abas não está conectada');
  return conexao;
}

function paginasConta() {
  return [...conexoes.values()].filter((r) => r.tipo === 'conta' && !r.conexao.fechada).map((r) => r.conexao);
}

// Páginas das contas com visibilityState 'visible' (só a conta ativa aparece na janela).
async function paginasVisiveis() {
  await sincronizar();
  const visiveis = [];
  for (const conexao of paginasConta()) {
    try {
      if ((await avaliar(conexao, 'document.visibilityState')) === 'visible') visiveis.push(conexao);
    } catch {
      // página em fechamento
    }
  }
  return visiveis;
}

// ---------- Funções que rodam dentro das páginas (serializadas: não podem usar nada de fora) ----------

// Lê uma informação de um elemento. Com idDaConta, procura só dentro do cartão dessa conta (tela Contas).
function pgLer(seletor, campo, nomeAtributo, idDaConta) {
  const raiz = idDaConta
    ? (document.getElementById(`nome-conta-${idDaConta}`)?.closest('[data-testid="cartao-conta"]') ?? null)
    : document;
  if (!raiz) return null;
  const visivelEm = (el) => el.offsetWidth > 0 && el.offsetHeight > 0;
  const todos = Array.from(raiz.querySelectorAll(seletor));
  if (campo === 'existe') return todos.length > 0;
  if (campo === 'visivel') return todos.some(visivelEm);
  if (campo === 'textos') return todos.map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim());
  const el = todos.find(visivelEm) ?? todos[0];
  if (!el) return null;
  if (campo === 'texto') return (el.textContent || '').replace(/\s+/g, ' ').trim();
  if (campo === 'valor') return typeof el.value === 'string' ? el.value : null;
  if (campo === 'atributo') return el.getAttribute(nomeAtributo);
  return null;
}

// Ação na página. Modos:
// 'clicar' (pointer, mouse e click, como um clique real); 'digitar' (campo React);
// 'pressionar' e 'pressionarTexto' (só pointerdown e pointerup: o Radix abre no pointerdown, sem o click());
// 'enter' e 'enterTexto' (foco e tecla Enter: o Radix escolhe a opção pelo teclado);
// 'textoExato' (clica no elemento com esse texto).
// Devolve o motivo quando não acha o elemento.
function pgAcao(seletor, modo, valor, idDaConta) {
  const raiz = idDaConta
    ? (document.getElementById(`nome-conta-${idDaConta}`)?.closest('[data-testid="cartao-conta"]') ?? null)
    : document;
  if (!raiz) return { ok: false, motivo: 'cartão da conta não encontrado' };
  const visivelEm = (el) => el.offsetWidth > 0 && el.offsetHeight > 0;
  const todos = Array.from(raiz.querySelectorAll(seletor));
  let el = null;
  if (modo === 'textoExato' || modo === 'pressionarTexto' || modo === 'enterTexto') {
    el = todos.find((e) => (e.textContent || '').trim() === valor) ?? null;
  } else {
    el = todos.find(visivelEm) ?? todos[0] ?? null;
  }
  if (!el) return { ok: false, motivo: `${seletor} não encontrado` };
  if (modo === 'digitar') {
    let proto = null;
    if (el instanceof HTMLTextAreaElement) proto = HTMLTextAreaElement.prototype;
    else if (el instanceof HTMLInputElement) proto = HTMLInputElement.prototype;
    if (!proto) return { ok: false, motivo: `${seletor} não é campo de texto` };
    el.focus();
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, valor);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return { ok: true };
  }
  if (modo === 'enter' || modo === 'enterTexto') {
    el.focus();
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    return { ok: true, valor: el.getAttribute('value') };
  }
  const base = { bubbles: true, cancelable: true, composed: true, button: 0, pointerType: 'mouse', isPrimary: true };
  if (modo === 'pressionar' || modo === 'pressionarTexto') {
    el.dispatchEvent(new PointerEvent('pointerdown', { ...base, buttons: 1 }));
    el.dispatchEvent(new PointerEvent('pointerup', { ...base, buttons: 0 }));
    return { ok: true, valor: el.getAttribute('value') };
  }
  // Clique completo (pointer, mouse e click): os componentes que não são Radix reagem ao click().
  el.dispatchEvent(new PointerEvent('pointerdown', { ...base, buttons: 1 }));
  el.dispatchEvent(new MouseEvent('mousedown', { ...base, buttons: 1 }));
  el.dispatchEvent(new PointerEvent('pointerup', { ...base, buttons: 0 }));
  el.dispatchEvent(new MouseEvent('mouseup', { ...base, buttons: 0 }));
  el.click();
  return { ok: true, valor: el.getAttribute('value') };
}

function pgContasDaFaixa() {
  return Array.from(document.querySelectorAll('[data-testid="botao-conta-trilho"]')).map((el) => ({
    id: el.getAttribute('data-conta-id'),
    nome: el.getAttribute('aria-label') || '',
    ativa: el.getAttribute('aria-pressed') === 'true',
  }));
}

// Mensagem de aviso (toast) nova, que contém o trecho e não estava na lista "antes".
function pgAvisoNovo(seletor, antes, trecho) {
  const textos = Array.from(document.querySelectorAll(seletor)).map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim());
  return textos.find((t) => !antes.includes(t) && t.includes(trecho)) ?? null;
}

// Barra à mostra (com dois vídeos, só uma aparece; sem nenhuma visível, a primeira). Diz o que tem e onde está.
function pgEstadoDoPlayer() {
  const barras = Array.from(document.querySelectorAll('[data-arthena-insta="player"]'));
  const visiveis = barras.filter((b) => !b.hidden);
  const barra = visiveis[0] ?? barras[0] ?? null;
  if (barra === null) return { barras: 0, visiveis: 0 };
  const caixaBarra = barra.getBoundingClientRect();
  // A barra fica sobre o vídeo a que pertence: o vídeo de maior sobreposição com ela.
  let video = null;
  let maiorSobreposicao = 0;
  for (const candidato of Array.from(document.querySelectorAll('video'))) {
    const c = candidato.getBoundingClientRect();
    const largura = Math.min(c.right, caixaBarra.right) - Math.max(c.left, caixaBarra.left);
    const altura = Math.min(c.bottom, caixaBarra.bottom) - Math.max(c.top, caixaBarra.top);
    const sobreposicao = Math.max(0, largura) * Math.max(0, altura);
    if (sobreposicao > maiorSobreposicao) {
      video = candidato;
      maiorSobreposicao = sobreposicao;
    }
  }
  const caixaVideo = video ? video.getBoundingClientRect() : null;
  const sobreOVideo =
    caixaVideo !== null &&
    caixaBarra.width > 0 &&
    caixaBarra.left < caixaVideo.right &&
    caixaBarra.right > caixaVideo.left &&
    caixaBarra.top < caixaVideo.bottom &&
    caixaBarra.bottom > caixaVideo.top;
  const controles = barra.querySelector('.ai-controles');
  const fina = barra.querySelector('.ai-linha-fina');
  const caixaFina = fina === null ? null : fina.getBoundingClientRect();
  return {
    barras: barras.length,
    visiveis: visiveis.length,
    visivel: !barra.hidden && caixaBarra.width > 0 && caixaBarra.height > 0,
    sobreOVideo,
    // Barra completa na tela (visibilidade calculada): com o vídeo tocando e o mouse fora, fica falso.
    controlesNaTela: controles !== null && getComputedStyle(controles).visibility === 'visible',
    // Linha fina de progresso: à mostra (opacidade 1), com a altura e a posição na base da barra.
    linhaFina:
      caixaFina === null
        ? null
        : {
            visivel: getComputedStyle(fina).opacity === '1' && caixaFina.height > 0,
            altura: caixaFina.height,
            naBase: Math.abs(caixaFina.bottom - caixaBarra.bottom) < 1,
          },
    // Botões que a barra não tem mais (volume, voltar, avançar e repetir): tem de ser zero. O tocar/pausar voltou à
    // barra no commit 64b3d09 (play/pause no feed expandido).
    botoesRemovidos: barra.querySelectorAll('.ai-som, .ai-volume, .ai-voltar, .ai-avancar, .ai-repetir').length,
    // Botão tocar/pausar: um só, com o rótulo do que ele faz agora ("Tocar" com o vídeo parado, "Pausar" tocando).
    botoesPlay: barra.querySelectorAll('.ai-play').length,
    rotuloPlay: barra.querySelector('.ai-play')?.getAttribute('aria-label') ?? null,
    rotuloVelocidade: barra.querySelector('.ai-velocidade')?.textContent?.trim() ?? null,
    temLinhaDoTempo: barra.querySelector('input[aria-label="Posição no vídeo"]') !== null,
    opcoesDeVelocidade: barra.querySelectorAll('.ai-item-velocidade').length,
  };
}

// Quantas barras existem (uma por vídeo) e quantas estão à mostra (no máximo uma).
function pgContarBarras() {
  const barras = Array.from(document.querySelectorAll('[data-arthena-insta="player"]'));
  return { total: barras.length, visiveis: barras.filter((b) => !b.hidden).length };
}

// Clica no rótulo de velocidade da barra à mostra: o mesmo que o usuário faz (1x → 1,5x → 2x → 1x).
function pgClicarVelocidade() {
  const barra = Array.from(document.querySelectorAll('[data-arthena-insta="player"]')).find((b) => !b.hidden) ?? null;
  const botao = barra ? barra.querySelector('.ai-velocidade') : null;
  if (!botao) return false;
  botao.click();
  return true;
}

// Velocidade real do vídeo da primeira barra (a barra cria uma por vídeo, na ordem da página).
function pgVelocidadeDoVideo() {
  const video = document.querySelector('video');
  return video ? video.playbackRate : null;
}

// Põe o vídeo para tocar (o primeiro da página, ou o do seletor). Repete em loop para não acabar durante o teste (o vídeo da fixture é curto).
function pgTocarVideo(seletor = 'video') {
  const video = document.querySelector(seletor);
  if (!video) return false;
  video.loop = true;
  video.play().catch(() => undefined);
  return true;
}

// Pausa o vídeo e desfaz a repetição que o teste ligou.
function pgPausarVideo() {
  const video = document.querySelector('video');
  if (!video) return false;
  video.pause();
  video.loop = false;
  return true;
}

function pgVideoPausado() {
  const video = document.querySelector('video');
  return video ? video.paused : null;
}

// Tira o mouse de cima dos vídeos: o player lê a posição do ponteiro na janela.
function pgTirarMouseDoVideo() {
  window.dispatchEvent(
    new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerType: 'mouse', clientX: -10, clientY: -10 })
  );
  return true;
}

// Botão Baixar da barra à mostra: se aparece na tela (visibilidade calculada, não só o atributo hidden).
function pgBaixarNaBarra() {
  const botoes = Array.from(document.querySelectorAll('button[data-arthena-insta="baixar"]'));
  const botao = botoes.find((b) => b.offsetWidth > 0) ?? botoes[0] ?? null;
  if (botao === null) return { existe: false, visivel: false };
  return {
    existe: true,
    visivel: !botao.hidden && botao.offsetWidth > 0 && getComputedStyle(botao).visibility === 'visible',
  };
}

// Botão de tela pequena (picture-in-picture) da barra à mostra: se aparece na tela.
function pgPipNaBarra() {
  const barra = Array.from(document.querySelectorAll('[data-arthena-insta="player"]')).find((b) => !b.hidden) ?? null;
  const botao = barra ? barra.querySelector('.ai-pequena') : null;
  if (botao === null) return { existe: false, visivel: false };
  return { existe: true, visivel: botao.offsetWidth > 0 && getComputedStyle(botao).visibility === 'visible' };
}

// Amplia o vídeo por transform (escala), como uma ampliação da página. Escala 1 volta ao tamanho normal.
function pgAmpliarVideo(escala) {
  const video = document.querySelector('video');
  if (!video) return false;
  video.style.transform = escala === 1 ? '' : `scale(${escala})`;
  return true;
}

// Distância, em px, entre a base da barra à mostra e a base visível do vídeo (a que a janela e os contêineres deixam ver).
function pgDistanciaDaBarraAoVideo() {
  const barra = Array.from(document.querySelectorAll('[data-arthena-insta="player"]')).find((b) => !b.hidden) ?? null;
  const video = document.querySelector('video');
  if (barra === null || video === null) return null;
  let base = video.getBoundingClientRect().bottom;
  for (let pai = video.parentElement; pai !== null && pai !== document.body; pai = pai.parentElement) {
    if (getComputedStyle(pai).overflowY !== 'visible') base = Math.min(base, pai.getBoundingClientRect().bottom);
  }
  base = Math.min(base, document.documentElement.clientHeight);
  return Math.abs(barra.getBoundingClientRect().bottom - base);
}

// Caminho atual da página (para voltar à mesma rota depois do teste).
function pgCaminhoAtual() {
  return location.pathname;
}

// Aperta uma tecla na página. O player ouve o teclado na janela. Devolve se ele consumiu a tecla.
function pgApertarTecla(tecla) {
  const evento = new KeyboardEvent('keydown', { key: tecla, bubbles: true, cancelable: true });
  document.body.dispatchEvent(evento);
  return evento.defaultPrevented;
}

function pgBotaoBaixar() {
  const botao = document.querySelector('button[data-arthena-insta="baixar"]');
  if (botao === null) return { existe: false };
  return {
    existe: true,
    oculto: botao.hidden,
    visivel: !botao.hidden && botao.offsetWidth > 0,
    texto: (botao.textContent || '').trim(),
  };
}

function pgIrParaRota(caminho) {
  history.pushState({}, '', caminho);
  return location.pathname;
}

function pgTamanhoDoPainel() {
  return { largura: window.innerWidth, recolhido: document.querySelector('.app--recolhido') !== null };
}

// Dá foco à janela da página e espera dois quadros (rAF). Sem quadro novo, o layout e o hover do player ainda
// não refletem o estado recém-mudado. Se o quadro não vier em 1 s, devolve false e o teste segue.
function pgPedirQuadro() {
  window.focus();
  return new Promise((resolver) => {
    const fim = setTimeout(() => resolver(false), 1000);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(fim);
        resolver(true);
      })
    );
  });
}

function pgLargura() {
  return window.innerWidth;
}

// Área do primeiro vídeo que cabe na janela (o player escolhe o vídeo do atalho de teclado por essa área).
function pgJanelaPronta() {
  const video = document.querySelector('video');
  if (!video) return { area: 0 };
  const r = video.getBoundingClientRect();
  const largura = Math.max(0, Math.min(r.right, window.innerWidth) - Math.max(r.left, 0));
  const altura = Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0));
  return { area: largura * altura, innerWidth: window.innerWidth, innerHeight: window.innerHeight };
}

// Põe o mouse no centro do primeiro vídeo. O hover do player é por posição do ponteiro, não por alvo do evento.
function pgPassarMouseNaBarra() {
  const video = document.querySelector('video');
  if (!video) return false;
  const caixa = video.getBoundingClientRect();
  window.dispatchEvent(
    new PointerEvent('pointermove', {
      bubbles: true,
      cancelable: true,
      pointerType: 'mouse',
      clientX: caixa.left + caixa.width / 2,
      clientY: caixa.top + caixa.height / 2
    })
  );
  return true;
}

// Medidas da página: a viewport (innerWidth), a viewport visual e a largura da raiz do painel (.app).
function pgMedidas() {
  const app = document.querySelector('.app');
  return {
    innerWidth: window.innerWidth,
    clientWidth: document.documentElement.clientWidth,
    visualWidth: window.visualViewport ? Math.round(window.visualViewport.width) : null,
    larguraDoApp: app ? Math.round(app.getBoundingClientRect().width) : null,
  };
}

// O que o processo principal informa sobre o painel (a fonte da verdade do "recolhido").
function pgPedirEstadoAoProcessoPrincipal() {
  return window.arthenaInsta.painel.estado();
}

// Estado da tela para a mensagem de falha: avisos, tamanho do painel e o que está no seletor de velocidade.
function pgDiagnosticoPainel(idDaConta) {
  const avisos = Array.from(document.querySelectorAll('[data-sonner-toast]')).map(
    (e) => `${e.getAttribute('data-type')}: ${(e.textContent || '').replace(/\s+/g, ' ').trim()}`,
  );
  const gatilho = document.querySelector('[data-testid="pref-velocidade"]');
  const recolher = document.querySelector('[data-testid="botao-recolher"]');
  const ativo = document.activeElement;
  const cartao = idDaConta ? document.getElementById(`nome-conta-${idDaConta}`)?.closest('[data-testid="cartao-conta"]') : null;
  const app = document.querySelector('.app');
  return {
    largura: window.innerWidth,
    larguraDoApp: app ? Math.round(app.getBoundingClientRect().width) : null,
    recolhido: document.querySelector('.app--recolhido') !== null,
    botaoRecolher: recolher ? recolher.getAttribute('aria-label') : null,
    avisos,
    velocidadeNoGatilho: gatilho ? (gatilho.textContent || '').trim() : null,
    opcoesAbertas: document.querySelectorAll('[role="option"]').length,
    foco: ativo ? `${ativo.tagName} ${ativo.getAttribute('data-testid') || ''}`.trim() : null,
    cartao: cartao
      ? Array.from(cartao.querySelectorAll('[data-testid]')).map(
          (e) => `${e.getAttribute('data-testid')}${e.disabled ? ' (desabilitado)' : ''}${e.getAttribute('aria-checked') ? ` [${e.getAttribute('aria-checked')}]` : ''}`,
        )
      : null,
    texto: (document.body.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 240),
  };
}

// Estado de um botão ou aba (painel ou barra de abas): se existe, se está desabilitado e se é a aba ativa.
function pgEstadoDeBotao(seletor) {
  const el = document.querySelector(seletor);
  if (el === null) return { existe: false, desabilitado: false, ativo: false };
  return { existe: true, desabilitado: el.disabled === true, ativo: el.getAttribute('aria-current') === 'page' };
}

// Quantas abas a barra mostra (a principal incluída).
function pgContarAbas() {
  return document.querySelectorAll('[data-testid^="aba-item-"]').length;
}

// Liga ou desliga a camada de teste da barra. A fixture só cria a camada quando liga.
function pgCamadaDeTeste(ligar) {
  const camada = window.camadaDeTeste;
  if (!camada) return false;
  return ligar ? camada.ligar() : camada.desligar();
}

// Liga ou desliga o cenário de perfil (janela com vídeo sobre fundo opaco). A fixture só cria o cenário quando liga.
function pgCenarioDePerfil(ligar) {
  const cenario = window.cenarioDePerfil;
  if (!cenario) return false;
  return ligar ? cenario.ligar() : cenario.desligar();
}

// Cenário de feed em tela inteira (cenarioDeFeedTelaCheia, na fixture). Liga ou desliga o cenário; só existe com o teste ligado.
function pgCenarioDeFeed(ligar) {
  const cenario = window.cenarioDeFeedTelaCheia;
  if (!cenario) return false;
  return ligar ? cenario.ligar() : cenario.desligar();
}

// Menu com texto por cima do vídeo do feed, menor que o vídeo e sobre a faixa da barra. aninhado: menu transparente, com o
// texto dois níveis abaixo dele (ver ligarMenu na fixture).
function pgMenuDoFeed(ligar, aninhado) {
  const cenario = window.cenarioDeFeedTelaCheia;
  if (!cenario) return false;
  return ligar ? cenario.ligarMenu(aninhado === true) : cenario.desligarMenu();
}

// Rótulo sr-only ("Reproduzir") dentro do degradê decorativo do feed (ligarRotuloSrOnly na fixture).
function pgRotuloSrOnlyDoFeed(ligar) {
  const cenario = window.cenarioDeFeedTelaCheia;
  if (!cenario) return false;
  return ligar ? cenario.ligarRotuloSrOnly() : cenario.desligarRotuloSrOnly();
}

// Estado do rótulo sr-only: o texto que o innerText devolve e a largura da caixa dele na tela (1 px = escondido).
function pgSrOnlyDoFeed() {
  const degrade = document.querySelector('[data-testid="degrade-controles"]');
  const rotulo = degrade ? degrade.querySelector('[data-testid="rotulo-sr-only"]') : null;
  if (!rotulo) return null;
  return { innerText: degrade.innerText.trim(), largura: Math.round(rotulo.getBoundingClientRect().width) };
}

// Muda só a opacidade do menu: a árvore do DOM fica igual, então a varredura (que roda em mudança de nós) não corre.
function pgOpacidadeDoMenuDoFeed(opacidade) {
  const menu = document.querySelector('[data-testid="menu-feed"]');
  if (!menu) return false;
  menu.style.opacity = opacidade;
  return true;
}

// Põe o mouse no centro do vídeo do feed. O hover do player é por posição do ponteiro na janela.
function pgPassarMouseNoFeed() {
  const video = document.querySelector('[data-testid="feed-tela-cheia"] video');
  if (!video) return false;
  const caixa = video.getBoundingClientRect();
  window.dispatchEvent(
    new PointerEvent('pointermove', {
      bubbles: true,
      cancelable: true,
      pointerType: 'mouse',
      clientX: caixa.left + caixa.width / 2,
      clientY: caixa.top + caixa.height / 2
    })
  );
  return true;
}

// Barra à mostra contra o vídeo indicado (mesmas medidas de pgBarraContraVideoDaJanela). sobrepoeOMenu diz se a barra
// encosta no menu do feed (quando há menu).
function pgBarraContraVideoEm(seletorDoVideo) {
  const barra = Array.from(document.querySelectorAll('[data-arthena-insta="player"]')).find((b) => !b.hidden) ?? null;
  if (barra === null) return { existe: false };
  const video = document.querySelector(seletorDoVideo);
  const caixaBarra = barra.getBoundingClientRect();
  const caixaVideo = video ? video.getBoundingClientRect() : null;
  const menu = document.querySelector('[data-testid="menu-feed"]');
  const caixaMenu = menu ? menu.getBoundingClientRect() : null;
  const sobrepoeOMenu =
    caixaMenu !== null &&
    caixaBarra.left < caixaMenu.right &&
    caixaBarra.right > caixaMenu.left &&
    caixaBarra.top < caixaMenu.bottom &&
    caixaBarra.bottom > caixaMenu.top;
  return {
    existe: true,
    barraEsquerda: caixaBarra.left,
    barraDireita: caixaBarra.right,
    barraTopo: caixaBarra.top,
    barraBase: caixaBarra.bottom,
    barraAltura: caixaBarra.height,
    videoEsquerda: caixaVideo ? caixaVideo.left : null,
    videoDireita: caixaVideo ? caixaVideo.right : null,
    videoTopo: caixaVideo ? caixaVideo.top : null,
    videoBase: caixaVideo ? caixaVideo.bottom : null,
    sobrepoeOMenu
  };
}

// Diagnóstico da barra escondida, para um vídeo qualquer: o que está por cima no ponto da linha do meio da barra (84 px
// acima da base do vídeo) e a que nível do vídeo fica. Só o atributo data-testid entra, nunca texto.
function pgCoberturaDoVideoEm(seletorDoVideo) {
  const video = document.querySelector(seletorDoVideo);
  if (!video) return { videoNaPagina: false };
  const caixa = video.getBoundingClientRect();
  const x = caixa.left + caixa.width / 2;
  const y = caixa.bottom - 42;
  const topo = document.elementsFromPoint(x, y).find((no) => no.closest('[data-arthena-insta]') === null) ?? null;
  let nivelDoTopo = -1;
  if (topo !== null) {
    let atual = video;
    for (let nivel = 0; atual !== null && atual !== document.body; nivel++) {
      if (atual.contains(topo)) {
        nivelDoTopo = nivel;
        break;
      }
      atual = atual.parentElement;
    }
  }
  const marca = topo ? topo.getAttribute('data-testid') || '' : '';
  return {
    videoNaPagina: true,
    topo: topo === null ? null : `<${topo.tagName.toLowerCase()}${marca ? ` ${marca}` : ''}>`,
    nivelDoTopo
  };
}

// Botão de velocidade da barra à mostra (a barra não tem botão de play: ver botoesRemovidos). Centro na tela, se os controles
// estão visíveis e se é ele (ou algo dentro dele) que recebe o clique naquele ponto.
function pgBotaoDeVelocidadeDaBarra() {
  const barra = Array.from(document.querySelectorAll('[data-arthena-insta="player"]')).find((b) => !b.hidden) ?? null;
  const botao = barra ? barra.querySelector('.ai-velocidade') : null;
  if (botao === null) return { existe: false };
  const controles = barra.querySelector('.ai-controles');
  const caixa = botao.getBoundingClientRect();
  const x = caixa.left + caixa.width / 2;
  const y = caixa.top + caixa.height / 2;
  const topo = document.elementFromPoint(x, y);
  return {
    existe: true,
    // Texto que o botão mostra agora (1x, 1,5x, 2x): a troca de velocidade é confirmada por ele, não só pelo vídeo.
    rotulo: botao.textContent.trim(),
    controlesNaTela: controles !== null && getComputedStyle(controles).visibility === 'visible',
    x,
    y,
    recebeOClique: topo !== null && (topo === botao || botao.contains(topo)),
    descricao: topo === null ? 'nada' : `<${topo.tagName.toLowerCase()}>`
  };
}

// Estado da janela da página: se o documento está visível e com foco, e quantos quadros de animação (rAF) rodam em 1 s.
// Só lê. Sem nenhum quadro em 1,5 s, devolve semQuadroEm1s.
function pgEstadoDaJanela() {
  return new Promise((resolver) => {
    const visibilidade = document.visibilityState;
    const foco = document.hasFocus();
    // Altura útil da página (a que o player usa para cortar o vídeo) e altura da janela.
    const alturaDaPagina = document.documentElement.clientHeight;
    const alturaDaJanela = window.innerHeight;
    let quadros = 0;
    const inicio = performance.now();
    const contar = () => {
      quadros++;
      if (performance.now() - inicio < 1000) requestAnimationFrame(contar);
      else resolver({ visibilidade, foco, alturaDaPagina, alturaDaJanela, quadrosEm1s: quadros });
    };
    requestAnimationFrame(contar);
    setTimeout(
      () => resolver({ visibilidade, foco, alturaDaPagina, alturaDaJanela, quadrosEm1s: quadros, semQuadroEm1s: true }),
      1500
    );
  });
}

// Pausado e velocidade do vídeo indicado.
function pgEstadoDoVideoEm(seletorDoVideo) {
  const video = document.querySelector(seletorDoVideo);
  return video ? { pausado: video.paused, velocidade: video.playbackRate } : null;
}

// Sonda do canto inferior esquerdo (A2): um avatar simulado de 32 px, 8 px da borda esquerda do vídeo do feed e 12 px do
// rodapé. Com ligar, cria a sonda e mede: se a barra cobre o centro dele, se o botão de play cai por cima e a que distância
// da borda o botão está. Sem ligar, tira a sonda.
function pgSondaDoAvatar(ligar) {
  const existente = document.querySelector('[data-testid="avatar-simulado"]');
  if (!ligar) {
    if (existente) existente.remove();
    return null;
  }
  const video = document.querySelector('[data-testid="feed-tela-cheia"] video');
  const fundo = document.querySelector('[data-testid="cenario-feed-tela-cheia"]');
  if (!video || !fundo) return null;
  const caixaVideo = video.getBoundingClientRect();
  let avatar = existente;
  if (avatar === null) {
    avatar = document.createElement('div');
    avatar.setAttribute('data-testid', 'avatar-simulado');
    avatar.style.cssText = `position:fixed;left:${caixaVideo.left + 8}px;top:${caixaVideo.bottom - 44}px;width:32px;height:32px;border-radius:50%;background:#ff00ff;z-index:101;`;
    fundo.appendChild(avatar);
  }
  const caixaAvatar = avatar.getBoundingClientRect();
  const noCentro = document.elementFromPoint(caixaAvatar.left + caixaAvatar.width / 2, caixaAvatar.top + caixaAvatar.height / 2);
  const barra = Array.from(document.querySelectorAll('[data-arthena-insta="player"]')).find((b) => !b.hidden) ?? null;
  const botao = barra ? barra.querySelector('.ai-velocidade') : null;
  const caixaBotao = botao ? botao.getBoundingClientRect() : null;
  return {
    barraNoCentroDoAvatar: barra !== null && noCentro !== null && barra.contains(noCentro),
    botaoDeVelocidadeSobreOAvatar:
      caixaBotao !== null &&
      caixaBotao.left < caixaAvatar.right &&
      caixaBotao.right > caixaAvatar.left &&
      caixaBotao.top < caixaAvatar.bottom &&
      caixaBotao.bottom > caixaAvatar.top,
    deslocamentoDoBotaoDaBorda: caixaBotao !== null ? Math.round(caixaBotao.left - caixaVideo.left) : null
  };
}

// Pausa o vídeo indicado. Com ele parado, a barra fica com os controles à mostra (ver modoDaBarra), com o mouse sobre ele ou não.
function pgPausarVideoEm(seletorDoVideo) {
  const video = document.querySelector(seletorDoVideo);
  if (!video) return false;
  video.pause();
  return video.paused;
}

// Estado da barra e do vídeo do feed, para a mensagem de falha: classes da barra, se o vídeo está pausado, a visibilidade
// calculada dos controles e o que está no centro do vídeo. Só nomes de tag, data-testid e valores de estilo.
function pgDiagnosticoDoFeed() {
  const barra = Array.from(document.querySelectorAll('[data-arthena-insta="player"]')).find((b) => !b.hidden) ?? null;
  const video = document.querySelector('[data-testid="feed-tela-cheia"] video');
  const controles = barra ? barra.querySelector('.ai-controles') : null;
  const caixa = video ? video.getBoundingClientRect() : null;
  const topo = caixa ? document.elementFromPoint(caixa.left + caixa.width / 2, caixa.top + caixa.height / 2) : null;
  const marca = topo ? topo.getAttribute('data-testid') || '' : '';
  return {
    barraVisivel: barra !== null,
    classesDaBarra: barra ? barra.className : null,
    pausadoDoFeed: video ? video.paused : null,
    visibilidadeDosControles: controles ? getComputedStyle(controles).visibility : null,
    noCentroDoFeed: topo ? `<${topo.tagName.toLowerCase()}${marca ? ` ${marca}` : ''}>` : null
  };
}

// Barra à mostra medida contra o vídeo da janela. Não usa o vídeo de maior sobreposição (pgDadosDaBarra): a barra e o vídeo
// do feed, atrás do fundo opaco, dividem a mesma faixa de tela, e o empate iria para o primeiro vídeo da página.
function pgBarraContraVideoDaJanela() {
  const barra = Array.from(document.querySelectorAll('[data-arthena-insta="player"]')).find((b) => !b.hidden) ?? null;
  if (barra === null) return { existe: false };
  const video = document.querySelector('[role="dialog"] video');
  const caixaBarra = barra.getBoundingClientRect();
  const caixaVideo = video ? video.getBoundingClientRect() : null;
  return {
    existe: true,
    barraEsquerda: caixaBarra.left,
    barraDireita: caixaBarra.right,
    barraTopo: caixaBarra.top,
    barraBase: caixaBarra.bottom,
    barraAltura: caixaBarra.height,
    videoEsquerda: caixaVideo ? caixaVideo.left : null,
    videoDireita: caixaVideo ? caixaVideo.right : null,
    videoTopo: caixaVideo ? caixaVideo.top : null,
    videoBase: caixaVideo ? caixaVideo.bottom : null,
  };
}

// Diagnóstico da barra escondida: o que a página põe por cima do vídeo da janela, no ponto da linha do meio da barra
// (84 px acima da base do vídeo), e a que nível dele fica o elemento de cima (o limite do player é 6 níveis).
function pgCoberturaDoVideoDaJanela() {
  const video = document.querySelector('[role="dialog"] video');
  if (!video) return { videoNaJanela: false };
  const caixa = video.getBoundingClientRect();
  const x = caixa.left + caixa.width / 2;
  const y = caixa.bottom - 42;
  const descrever = (no) => {
    const marca = no.getAttribute('data-testid') || no.getAttribute('role') || '';
    return `<${no.tagName.toLowerCase()}${marca ? ` ${marca}` : ''}> fundo ${getComputedStyle(no).backgroundColor}`;
  };
  const pilha = document.elementsFromPoint(x, y).filter((no) => no.closest('[data-arthena-insta]') === null);
  const topo = pilha[0] ?? null;
  let nivelDoTopo = -1;
  if (topo !== null) {
    let atual = video;
    for (let nivel = 0; atual !== null && atual !== document.body; nivel++) {
      if (atual.contains(topo)) {
        nivelDoTopo = nivel;
        break;
      }
      atual = atual.parentElement;
    }
  }
  return {
    videoNaJanela: true,
    topo: topo === null ? null : descrever(topo),
    nivelDoTopo,
    pilha: pilha.slice(0, 4).map(descrever),
  };
}

// Toca o áudio da fixture (chamada com gesto do usuário, ver executarNaPaginaComGesto). Em loop: o áudio tem 1 s.
async function pgTocarAudio() {
  const audio = document.querySelector('audio');
  if (!audio) return { tocou: false, motivo: 'a página não tem elemento de áudio' };
  audio.loop = true;
  try {
    await audio.play();
    return { tocou: true, motivo: '' };
  } catch (erro) {
    return { tocou: false, motivo: `${erro.name}: ${erro.message}` };
  }
}

// Pausa o áudio e volta ao início. Sem tempo tocado, o botão de velocidade some.
function pgPausarAudio() {
  const audio = document.querySelector('audio');
  if (!audio) return false;
  audio.pause();
  audio.currentTime = 0;
  audio.loop = false;
  return true;
}

// Velocidade real do áudio, se está pausado e o tempo.
function pgEstadoDoAudio() {
  const audio = document.querySelector('audio');
  if (!audio) return { existe: false };
  return { existe: true, velocidade: audio.playbackRate, pausado: audio.paused, tempo: audio.currentTime };
}

// Barra à mostra (a do vídeo sob o mouse ou, sem vídeo sob o mouse, a do vídeo principal): caixas da barra e do vídeo
// dela, o centro da linha do tempo, o texto do Baixar e se os controles estão na tela.
function pgDadosDaBarra() {
  const barras = Array.from(document.querySelectorAll('[data-arthena-insta="player"]'));
  const barra = barras.find((b) => !b.hidden) ?? null;
  if (barra === null) return { existe: false };
  const caixaBarra = barra.getBoundingClientRect();
  const videos = Array.from(document.querySelectorAll('video'));
  let video = null;
  let maiorSobreposicao = 0;
  for (const candidato of videos) {
    const c = candidato.getBoundingClientRect();
    const largura = Math.min(c.right, caixaBarra.right) - Math.max(c.left, caixaBarra.left);
    const altura = Math.min(c.bottom, caixaBarra.bottom) - Math.max(c.top, caixaBarra.top);
    const sobreposicao = Math.max(0, largura) * Math.max(0, altura);
    if (sobreposicao > maiorSobreposicao) {
      video = candidato;
      maiorSobreposicao = sobreposicao;
    }
  }
  const caixaVideo = video ? video.getBoundingClientRect() : null;
  const linha = barra.querySelector('input[aria-label="Posição no vídeo"]');
  const caixaLinha = linha ? linha.getBoundingClientRect() : null;
  const controles = barra.querySelector('.ai-controles');
  const botoesBaixar = Array.from(document.querySelectorAll('button[data-arthena-insta="baixar"]'));
  const baixar = botoesBaixar.find((b) => b.offsetWidth > 0) ?? botoesBaixar[0] ?? null;
  return {
    existe: true,
    indiceDoVideo: video ? videos.indexOf(video) : -1,
    barraEsquerda: caixaBarra.left,
    barraDireita: caixaBarra.right,
    barraTopo: caixaBarra.top,
    barraBase: caixaBarra.bottom,
    barraAltura: caixaBarra.height,
    videoEsquerda: caixaVideo ? caixaVideo.left : null,
    videoDireita: caixaVideo ? caixaVideo.right : null,
    videoTopo: caixaVideo ? caixaVideo.top : null,
    videoBase: caixaVideo ? caixaVideo.bottom : null,
    linhaX: caixaLinha ? caixaLinha.left + caixaLinha.width / 2 : null,
    linhaY: caixaLinha ? caixaLinha.top + caixaLinha.height / 2 : null,
    controlesNaTela: controles !== null && getComputedStyle(controles).visibility === 'visible',
    textoBaixar: baixar ? (baixar.textContent || '').replace(/\s+/g, ' ').trim() : null,
    tempoDoVideo: video ? video.currentTime : null,
    duracaoDoVideo: video ? video.duration : null,
  };
}

// Quem recebe o clique no ponto (x, y) da janela, e se é a linha do tempo da barra à mostra.
function pgQuemEstaNoPonto(x, y) {
  const barra = Array.from(document.querySelectorAll('[data-arthena-insta="player"]')).find((b) => !b.hidden) ?? null;
  const linha = barra ? barra.querySelector('input[aria-label="Posição no vídeo"]') : null;
  const topo = document.elementFromPoint(x, y);
  if (topo === null) return { ehALinha: false, descricao: 'nada (ponto fora da tela)' };
  const marca = topo.getAttribute('data-testid') || topo.getAttribute('data-arthena-insta') || '';
  return { ehALinha: linha !== null && topo === linha, descricao: `<${topo.tagName.toLowerCase()}${marca ? ` ${marca}` : ''}>` };
}

// Clique de verdade pelo CDP (o mouse passa, aperta e solta no ponto): quem recebe é o que está ali na tela.
async function clicarNaPagina(conexao, x, y) {
  await enviar(conexao, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, 4000);
  await enviar(conexao, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 }, 4000);
  await enviar(conexao, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 }, 4000);
}

// ---------- Atalhos para o painel, a faixa e as páginas ----------

const naPainel = async (funcao, ...argumentos) => executarNaPagina(await painel(), funcao, ...argumentos);
const naFaixa = async (funcao, ...argumentos) => executarNaPagina(await faixa(), funcao, ...argumentos);
const naBarra = async (funcao, ...argumentos) => executarNaPagina(await barra(), funcao, ...argumentos);
const estadoNaBarra = (seletor) => naBarra(pgEstadoDeBotao, seletor);
const contarAbasNaBarra = () => naBarra(pgContarAbas);
const esperarNaBarra = (descricao, fn, ms = TEMPO.curto) => esperarAte(descricao, fn, ms);

async function agirNaBarra(seletor) {
  const r = await naBarra(pgAcao, seletor, 'clicar', null, null);
  assert.ok(r && r.ok, `${seletor} na barra de abas: ${r ? r.motivo : 'sem resposta'}`);
}

function naConta(id, funcao, ...argumentos) {
  const conexao = estado.paginaConta.get(id);
  assert.ok(conexao && !conexao.fechada, `página da conta ${id} não está conectada`);
  return executarNaPagina(conexao, funcao, ...argumentos);
}

// Como naConta, com gesto do usuário (ver executarNaPaginaComGesto). Tem teto próprio de 5 s.
function naContaComGesto(id, funcao, ...argumentos) {
  const conexao = estado.paginaConta.get(id);
  assert.ok(conexao && !conexao.fechada, `página da conta ${id} não está conectada`);
  return comLimite(executarNaPaginaComGesto(conexao, funcao, ...argumentos), 5000, `${funcao.name} com gesto`);
}

// Clica, digita ou escolhe no painel. Falha com o motivo se o elemento não existir.
async function agir(seletor, modo = 'clicar', valor = null, idDaConta = null) {
  const r = await naPainel(pgAcao, seletor, modo, valor, idDaConta);
  assert.ok(r && r.ok, `${seletor}: ${r ? r.motivo : 'sem resposta'}`);
  return r;
}

async function agirNaFaixa(seletor) {
  const r = await naFaixa(pgAcao, seletor, 'clicar', null, null);
  assert.ok(r && r.ok, `${seletor} na faixa: ${r ? r.motivo : 'sem resposta'}`);
}

// Quando uma espera do painel falha, a mensagem traz o que a tela mostra no momento (e o cartão da conta, se houver).
async function comDiagnosticoDoPainel(promessa, idDaConta = null) {
  try {
    return await promessa;
  } catch (erro) {
    const tela = await comLimite(naPainel(pgDiagnosticoPainel, idDaConta), 4000, 'diagnóstico do painel').catch((e) => ({
      erroAoLer: e.message,
    }));
    throw new Error(`${erro.message} Tela: ${JSON.stringify(tela)}`);
  }
}

// Pede um quadro novo à página e espera 500 ms. Chamar antes de ler largura, estado da barra ou de apertar tecla.
async function esperarQuadro(conexao) {
  assert.ok(conexao && !conexao.fechada, 'página sem conexão para pedir quadro novo');
  await comLimite(executarNaPagina(conexao, pgPedirQuadro), 4000, 'pedido de quadro novo');
  await dormir(500);
}

// Estado da barra à mostra e da largura e do recolhido do painel, para a mensagem de falha do I3.
async function diagnosticoDoPlayer(idDaConta) {
  const barra = await comLimite(Promise.resolve().then(() => naConta(idDaConta, pgEstadoDoPlayer)), 4000, 'estado da barra').catch(
    (e) => ({ erroAoLer: e.message }),
  );
  const painelAgora = await comLimite(naPainel(pgTamanhoDoPainel), 4000, 'tamanho do painel').catch((e) => ({ erroAoLer: e.message }));
  const erroDoPainel = painelAgora.erroAoLer ? ` (${painelAgora.erroAoLer})` : '';
  return `Painel: largura ${painelAgora.largura ?? '?'}, recolhido ${painelAgora.recolhido ?? '?'}${erroDoPainel}. Barra: ${JSON.stringify(barra)}.`;
}

async function comDiagnosticoDoPlayer(promessa, idDaConta) {
  try {
    return await promessa;
  } catch (erro) {
    throw new Error(`${erro.message} ${await diagnosticoDoPlayer(idDaConta)}`);
  }
}

const lerNoPainel = (seletor, campo = 'texto', atributo = null, idDaConta = null) =>
  naPainel(pgLer, seletor, campo, atributo, idDaConta);
const lerNaFaixa = (seletor, campo = 'texto') => naFaixa(pgLer, seletor, campo, null, null);
const esperarNoPainel = (seletor, campo = 'visivel', ms = TEMPO.medio, idDaConta = null) =>
  esperarAte(`${seletor} (${campo})`, () => lerNoPainel(seletor, campo, null, idDaConta), ms);
const contasDaFaixa = () => naFaixa(pgContasDaFaixa);
const seletorAba = (id) => `[data-testid="botao-conta-trilho"][data-conta-id="${id}"]`;
const lerErrosDoPainel = () => lerNoPainel(SELETOR_TOAST.erro, 'textos');

async function esperarAvisoNovo(tipo, antes, trecho, ms = TEMPO.medio) {
  return esperarAte(`aviso de ${tipo} com "${trecho}"`, () => naPainel(pgAvisoNovo, SELETOR_TOAST[tipo], antes, trecho), ms);
}

// Espera a conta ficar ativa: aba marcada na faixa, nome no cabeçalho e só a página dela visível.
async function esperarContaAtiva(id, nome) {
  await esperarAte(`a conta ${nome} ficar ativa`, async () => {
    const faixaAtual = await contasDaFaixa();
    if (!faixaAtual.some((c) => c.id === id && c.ativa)) return false;
    if ((await lerNoPainel('[data-testid="conta-atual"]')) !== nome) return false;
    const visiveis = await paginasVisiveis();
    return visiveis.length === 1 && visiveis[0] === estado.paginaConta.get(id);
  }, TEMPO.medio);
}

// Espera a vista de uma conta nova aparecer como alvo CDP (uma página que não estava na lista "antes").
async function esperarPaginaNova(antes) {
  return esperarAte('a vista da conta nova aparecer como alvo CDP', async () => {
    await sincronizar();
    const novas = paginasConta().filter((c) => !antes.has(c));
    return novas.length === 1 ? novas[0] : false;
  }, TEMPO.medio);
}

// ---------- Captura de tela (só CDP) ----------

// Foto de uma página (Page.captureScreenshot). Cada vista do Electron é uma página separada.
async function capturarPagina(conexao) {
  const resposta = await enviar(conexao, 'Page.captureScreenshot', { format: 'png' }, 10000);
  return Buffer.from(resposta.data, 'base64');
}

const TABELA_CRC = (() => {
  const tabela = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabela[n] = c >>> 0;
  }
  return tabela;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = TABELA_CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Lê um PNG de 8 bits (RGB ou RGBA, sem entrelaçamento) e devolve os pixels em RGBA.
function lerPng(png) {
  assert.ok(png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'a captura não é PNG');
  let largura = 0;
  let altura = 0;
  let tipoCor = 0;
  const idats = [];
  let posicao = 8;
  while (posicao < png.length) {
    const tamanho = png.readUInt32BE(posicao);
    const tipo = png.toString('ascii', posicao + 4, posicao + 8);
    const dados = png.subarray(posicao + 8, posicao + 8 + tamanho);
    if (tipo === 'IHDR') {
      largura = dados.readUInt32BE(0);
      altura = dados.readUInt32BE(4);
      assert.ok(dados[8] === 8 && (dados[9] === 6 || dados[9] === 2) && dados[12] === 0, `PNG com formato sem suporte (${dados[9]}/${dados[8]} bits)`);
      tipoCor = dados[9];
    } else if (tipo === 'IDAT') {
      idats.push(dados);
    } else if (tipo === 'IEND') {
      break;
    }
    posicao += 12 + tamanho;
  }
  const bpp = tipoCor === 6 ? 4 : 3;
  const bruto = zlib.inflateSync(Buffer.concat(idats));
  const linha = largura * bpp;
  const pixels = Buffer.alloc(linha * altura);
  let anterior = Buffer.alloc(linha);
  for (let y = 0; y < altura; y++) {
    const filtro = bruto[y * (linha + 1)];
    const atual = pixels.subarray(y * linha, (y + 1) * linha);
    for (let x = 0; x < linha; x++) {
      const dado = bruto[y * (linha + 1) + 1 + x];
      const a = x >= bpp ? atual[x - bpp] : 0;
      const b = anterior[x];
      const c = x >= bpp ? anterior[x - bpp] : 0;
      let previsto = 0;
      if (filtro === 1) previsto = a;
      else if (filtro === 2) previsto = b;
      else if (filtro === 3) previsto = (a + b) >> 1;
      else if (filtro === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        previsto = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else assert.ok(filtro === 0, `filtro PNG desconhecido ${filtro}`);
      atual[x] = (dado + previsto) & 0xff;
    }
    anterior = atual;
  }
  const rgba = Buffer.alloc(largura * altura * 4);
  for (let i = 0; i < largura * altura; i++) {
    rgba[i * 4] = pixels[i * bpp];
    rgba[i * 4 + 1] = pixels[i * bpp + 1];
    rgba[i * 4 + 2] = pixels[i * bpp + 2];
    rgba[i * 4 + 3] = bpp === 4 ? pixels[i * bpp + 3] : 255;
  }
  return { largura, altura, rgba };
}

// Escreve um PNG RGBA de 8 bits, sem filtro (filtro 0 em todas as linhas).
function escreverPng(largura, altura, rgba) {
  const linhas = Buffer.alloc((largura * 4 + 1) * altura);
  for (let y = 0; y < altura; y++) {
    rgba.copy(linhas, y * (largura * 4 + 1) + 1, y * largura * 4, (y + 1) * largura * 4);
  }
  const cabecalho = Buffer.alloc(13);
  cabecalho.writeUInt32BE(largura, 0);
  cabecalho.writeUInt32BE(altura, 4);
  cabecalho[8] = 8;
  cabecalho[9] = 6;
  const bloco = (tipo, dados) => {
    const tamanho = Buffer.alloc(4);
    tamanho.writeUInt32BE(dados.length, 0);
    const corpo = Buffer.concat([Buffer.from(tipo, 'ascii'), dados]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(corpo), 0);
    return Buffer.concat([tamanho, corpo, crc]);
  };
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloco('IHDR', cabecalho),
    bloco('IDAT', zlib.deflateSync(linhas)),
    bloco('IEND', Buffer.alloc(0)),
  ]);
}

// Junta a faixa, o painel e a conta lado a lado (a ordem da janela) numa imagem só. Devolve o tamanho.
async function salvarJanelaComVistas(caminho) {
  const conta = (await paginasVisiveis())[0];
  assert.ok(conta, 'nenhuma página de conta visível para a captura');
  const capturas = [await capturarPagina(await faixa()), await capturarPagina(await painel()), await capturarPagina(conta)];
  const vistas = [];
  let x = 0;
  for (const png of capturas) {
    const imagem = lerPng(png);
    vistas.push({ ...imagem, x });
    x += imagem.largura;
  }
  const largura = x;
  const altura = Math.max(...vistas.map((v) => v.altura));
  const rgba = Buffer.alloc(largura * altura * 4);
  for (const v of vistas) {
    for (let y = 0; y < v.altura; y++) {
      v.rgba.copy(rgba, (y * largura + v.x) * 4, y * v.largura * 4, (y + 1) * v.largura * 4);
    }
  }
  await fsp.writeFile(caminho, escreverPng(largura, altura, rgba));
  return `${largura}x${altura}`;
}

// Foto do painel sozinho (CDP), para a tela de painel.
async function salvarCapturaDaPagina(conexao, caminho) {
  await fsp.writeFile(caminho, await capturarPagina(conexao));
}

// ---------- Encerramento ----------

function matarArvore(pid) {
  return new Promise((resolver) => {
    if (os.platform() !== 'win32') {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // já encerrado
      }
      resolver();
      return;
    }
    const taskkill = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    taskkill.on('error', () => resolver());
    taskkill.on('exit', () => resolver());
  });
}

/** Pede ao Electron para fechar pelo protocolo do DevTools (Browser.close). Se não responder em 2 s, o processo é morto. */
async function pedirFechamentoGracioso(porta) {
  const versao = await comLimite(fetch(`http://127.0.0.1:${porta}/json/version`).then((r) => r.json()), 2000, 'versão do DevTools');
  const ws = new WebSocket(versao.webSocketDebuggerUrl);
  await comLimite(
    new Promise((resolver, rejeitar) => {
      ws.addEventListener('open', () => {
        ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
        resolver();
      });
      ws.addEventListener('error', () => rejeitar(new Error('sem conexão com o navegador do teste')));
    }),
    2000,
    'Browser.close',
  );
  ws.close();
  await dormir(1500);
}

async function esperarSaida(filho, ms) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    if (filho.exitCode !== null || filho.signalCode !== null) return true;
    await dormir(200);
  }
  return filho.exitCode !== null || filho.signalCode !== null;
}

// Fecha o Electron (sem apagar a pasta de teste). Usado no fim do teste e antes do I15 reiniciar o app.
async function pararElectron() {
  for (const registro of conexoes.values()) registro.conexao.fechar();
  conexoes.clear();
  barraPedida = false;
  estado.paginaConta.clear();
  if (electron && electron.pid && electron.exitCode === null && electron.signalCode === null) {
    await comLimite(pedirFechamentoGracioso(estado.portaCdp), 4000, 'fechamento do Electron').catch(() => {});
    const saiu = await esperarSaida(electron, 5000);
    if (!saiu) await matarArvore(electron.pid);
  }
}

async function encerrar() {
  await pararElectron();
  if (estado.logFd !== null) {
    fs.closeSync(estado.logFd);
    estado.logFd = null;
  }
}

// ---------- Passos do roteiro ----------

async function passoI1() {
  await esperarNoPainel('[data-testid="cabecalho-app"]', 'visivel', TEMPO.longo);
  await esperarAte('o botão de conta nova aparecer na faixa', () => lerNaFaixa('[data-testid="botao-nova-conta-trilho"]', 'visivel'), TEMPO.longo);
  await dormir(500);
  const erros = eventos.filter((e) => ['painel', 'trilho'].includes(e.origem) && (e.tipo === 'excecao' || e.tipo === 'log'));
  assert.ok(erros.length === 0, `erro no painel ou na faixa: ${erros.slice(0, 3).map((e) => e.texto).join(' | ')}`);
  return 'painel e faixa abriram sem erro de console';
}

async function passoI2() {
  const contas = await lerContas();
  assert.equal(contas.length, 1, `contas.json tem ${contas.length} conta(s), esperado 1`);
  assert.equal(contas[0].nome, NOME_CONTA_1, `a conta inicial se chama "${contas[0].nome}"`);
  estado.ids.conta1 = contas[0].id;

  const pagina = await esperarAte('a página da conta aparecer como alvo CDP', async () => {
    await sincronizar();
    const paginas = paginasConta();
    return paginas.length === 1 ? paginas[0] : false;
  }, TEMPO.medio);
  estado.paginaConta.set(estado.ids.conta1, pagina);
  await esperarContaAtiva(estado.ids.conta1, NOME_CONTA_1);

  const faixaAtual = await contasDaFaixa();
  assert.equal(faixaAtual.length, 1, `a faixa mostra ${faixaAtual.length} conta(s), esperado 1`);
  assert.equal(faixaAtual[0].nome, NOME_CONTA_1, `a conta da faixa se chama "${faixaAtual[0].nome}"`);

  const abas = [
    ['aba-seguidores', 'Seguidores'],
    ['aba-baixar', 'Baixar'],
  ];
  for (const [testid, rotulo] of abas) {
    const texto = await lerNoPainel(`[data-testid="${testid}"]`);
    assert.ok(texto !== null && texto.includes(rotulo), `aba ${testid} com texto "${texto}"`);
  }
  try {
    await salvarCapturaDaPagina(await painel(), path.join(PASTA_BASE, 'painel.png'));
    registrar('I2 captura do painel', 'INFO', 'painel.png salvo em tests/e2e/.tmp-insta');
  } catch (erro) {
    registrar('I2 captura do painel', 'INFO', `não consegui salvar: ${erro.message}`);
  }
  return `faixa com "${NOME_CONTA_1}"; abas Seguidores, Baixar e Estatísticas`;
}

async function passoI3() {
  const id = estado.ids.conta1;
  const inicial = await esperarAte('a barra do player aparecer sobre um vídeo', async () => {
    const e = await naConta(id, pgEstadoDoPlayer);
    return e.barras >= 1 && e.visivel && e.sobreOVideo ? e : false;
  }, TEMPO.longo);
  assert.ok(inicial.temLinhaDoTempo, 'a barra não tem a linha do tempo');
  assert.equal(inicial.opcoesDeVelocidade, 0, `a lista de velocidades ainda tem ${inicial.opcoesDeVelocidade} opção(ões)`);
  assert.equal(inicial.rotuloVelocidade, '1x', `rótulo de velocidade "${inicial.rotuloVelocidade}", esperado 1x`);

  // Dois vídeos na página: uma barra para cada um, e no máximo uma à mostra.
  const barras = await naConta(id, pgContarBarras);
  assert.equal(barras.total, 2, `${barras.total} barra(s) para 2 vídeos`);
  assert.ok(barras.visiveis <= 1, `${barras.visiveis} barras à mostra ao mesmo tempo (no máximo 1)`);

  // Clicar no rótulo alterna 1x → 1,5x → 2x → 1x.
  for (const [velocidade, rotulo] of [[1.5, '1,5x'], [2, '2x'], [1, '1x']]) {
    assert.ok(await naConta(id, pgClicarVelocidade), 'não achei o rótulo de velocidade da barra à mostra');
    await esperarAte(`o vídeo ir para ${rotulo} pelo clique`, async () => (await naConta(id, pgVelocidadeDoVideo)) === velocidade, TEMPO.curto);
    await esperarAte(`o rótulo da barra mostrar ${rotulo}`, async () => (await naConta(id, pgEstadoDoPlayer)).rotuloVelocidade === rotulo, TEMPO.curto);
  }

  // A página pode ainda não ter o vídeo dentro da janela: espera, e a tecla tenta de novo algumas vezes.
  await esperarAte('o vídeo ficar visível na janela', async () => (await naConta(id, pgJanelaPronta)).area > 0, TEMPO.medio);
  // O atalho age no vídeo sob o mouse. Sem isso, com os dois vídeos com a mesma área visível, a escolha é arbitrária.
  assert.ok(await naConta(id, pgPassarMouseNaBarra), 'não achei a barra do primeiro vídeo para pôr o mouse');
  await esperarQuadro(estado.paginaConta.get(id));
  // ] sobe de 1x para 1,5x e para 2x; no teto, não passa de 2x.
  for (const [velocidade, rotulo] of [[1.5, '1,5x'], [2, '2x'], [2, '2x']]) {
    let consumiu = false;
    for (let tentativa = 0; tentativa < 3 && !consumiu; tentativa++) {
      consumiu = await naConta(id, pgApertarTecla, ']');
      if (!consumiu) await dormir(500);
    }
    if (!consumiu) throw new Error(`o player não consumiu a tecla ] (3 tentativas). ${await diagnosticoDoPlayer(id)}`);
    await comDiagnosticoDoPlayer(
      esperarAte(`o vídeo ir para ${rotulo} com ]`, async () => (await naConta(id, pgVelocidadeDoVideo)) === velocidade, TEMPO.curto),
      id,
    );
    await esperarAte(`o rótulo da barra mostrar ${rotulo}`, async () => (await naConta(id, pgEstadoDoPlayer)).rotuloVelocidade === rotulo, TEMPO.curto);
  }
  assert.equal(await naConta(id, pgVelocidadeDoVideo), 2, 'a tecla ] passou de 2x');

  // Vídeo tocando com o mouse fora: a barra completa some e fica só a linha fina. Com o mouse sobre o vídeo, volta a barra completa.
  // O Baixar só existe em rota de mídia: o teste vai a um post e volta à rota de antes no fim.
  const rotaDaConta = await naConta(id, pgCaminhoAtual);
  await naConta(id, pgIrParaRota, '/p/ABC123/');
  await esperarAte('o Baixar aparecer na barra com o mouse sobre o vídeo', async () => {
    await naConta(id, pgPassarMouseNaBarra);
    return (await naConta(id, pgBaixarNaBarra)).visivel;
  }, TEMPO.medio);
  await naConta(id, pgTocarVideo);
  await esperarAte('o vídeo começar a tocar', async () => (await naConta(id, pgVideoPausado)) === false, TEMPO.curto);
  await naConta(id, pgTirarMouseDoVideo);
  await esperarQuadro(estado.paginaConta.get(id));
  await comDiagnosticoDoPlayer(
    esperarAte('a barra completa sumir com o vídeo tocando e o mouse fora', async () => (await naConta(id, pgEstadoDoPlayer)).controlesNaTela === false, TEMPO.curto),
    id,
  );
  // (a) Só a linha fina: 2 a 3 px, colada na base da barra, e nenhum botão da barra à mostra.
  const linhaFina = (await naConta(id, pgEstadoDoPlayer)).linhaFina;
  assert.ok(linhaFina && linhaFina.visivel, 'a linha fina não apareceu com o vídeo tocando e o mouse fora');
  assert.ok(linhaFina.altura >= 2 && linhaFina.altura <= 3, `linha fina com ${linhaFina.altura} px (esperado de 2 a 3)`);
  assert.ok(linhaFina.naBase, 'a linha fina não está colada na base da barra');
  const tocando = await naConta(id, pgEstadoDoPlayer);
  assert.equal(tocando.botoesRemovidos, 0, 'a barra ainda tem botão de volume, voltar, avançar ou repetir');
  assert.equal(tocando.botoesPlay, 1, `a barra tem ${tocando.botoesPlay} botão(ões) de tocar/pausar (esperado 1)`);
  assert.equal(tocando.rotuloPlay, 'Pausar', `com o vídeo tocando, o botão tocar/pausar diz "${tocando.rotuloPlay}"`);
  await naConta(id, pgPassarMouseNaBarra);
  await esperarQuadro(estado.paginaConta.get(id));
  await comDiagnosticoDoPlayer(
    esperarAte('a barra completa voltar com o mouse sobre o vídeo', async () => (await naConta(id, pgEstadoDoPlayer)).controlesNaTela === true, TEMPO.curto),
    id,
  );
  // (b) Com o mouse sobre o vídeo: Baixar e tela pequena (picture-in-picture) aparecem na barra.
  assert.ok((await naConta(id, pgBaixarNaBarra)).visivel, 'o botão Baixar não apareceu com o mouse sobre o vídeo');
  assert.ok((await naConta(id, pgPipNaBarra)).visivel, 'o botão de tela pequena não apareceu com o mouse sobre o vídeo');
  // (c) Vídeo ampliado por transform (scale 1.5): a barra acompanha a base visível do vídeo em até 1 s.
  await naConta(id, pgAmpliarVideo, 1.5);
  await dormir(1000);
  const distancia = await naConta(id, pgDistanciaDaBarraAoVideo);
  await naConta(id, pgAmpliarVideo, 1);
  assert.ok(distancia !== null && distancia < 4, `a barra ficou ${distancia} px longe da base do vídeo ampliado (limite 4 px)`);
  await naConta(id, pgPausarVideo);
  await naConta(id, pgIrParaRota, rotaDaConta);
  // A barra atualiza o Baixar no quadro seguinte à troca de rota: espera ele voltar a ficar oculto antes do I4.
  await esperarAte('o botão Baixar voltar a ficar oculto fora de rota de mídia', async () => (await naConta(id, pgBotaoBaixar)).oculto, TEMPO.medio);

  try {
    const tamanho = await salvarJanelaComVistas(path.join(PASTA_BASE, 'faixa-e-conta.png'));
    registrar('I3 captura da janela', 'INFO', `faixa-e-conta.png salvo (${tamanho}) em tests/e2e/.tmp-insta`);
  } catch (erro) {
    registrar('I3 captura da janela', 'INFO', `não consegui capturar: ${erro.message}`);
  }
  return 'uma barra à mostra; 1x → 1,5x → 2x → 1x pelo clique; ] para em 2x; vídeo tocando com o mouse fora deixa só a linha fina; com o mouse sobre o vídeo, Baixar e tela pequena aparecem; a barra acompanha o vídeo ampliado';
}

async function passoI4() {
  const id = estado.ids.conta1;
  const antes = await naConta(id, pgBotaoBaixar);
  assert.ok(antes.existe, 'o botão Baixar não foi criado na página');
  assert.ok(antes.oculto, 'o botão Baixar aparece fora de post, reel ou story');

  // Em arquivo local o caminho ganha a letra do drive (/D:/p/ABC123/). A regra do botão aceita as duas formas.
  const rota = await naConta(id, pgIrParaRota, '/p/ABC123/');
  assert.ok(rota.endsWith('/p/ABC123/'), `pushState foi para "${rota}"`);
  await esperarAte('o botão Baixar aparecer em /p/ABC123/', async () => (await naConta(id, pgBotaoBaixar)).visivel, TEMPO.medio);
  const texto = (await naConta(id, pgBotaoBaixar)).texto;
  assert.ok(texto.includes('Baixar'), `texto do botão "${texto}"`);

  await naConta(id, pgIrParaRota, '/');
  await esperarAte('o botão Baixar sumir em /', async () => (await naConta(id, pgBotaoBaixar)).oculto, TEMPO.medio);
  return 'botão Baixar aparece em /p/ABC123/ e some ao voltar para /';
}

async function passoI5() {
  await agirNaFaixa('[data-testid="botao-nova-conta-trilho"]');
  await esperarNoPainel('[data-testid="campo-nome-nova-conta"]', 'visivel');
  await agir('[data-testid="campo-nome-nova-conta"]', 'digitar', NOME_CONTA_2);
  const antes = new Set(paginasConta());
  await agir('[data-testid="confirmar-nova-conta"]');

  const lista = await esperarArquivo('contas.json com 2 contas', caminhoDados('contas.json'), (l) => Array.isArray(l) && l.length === 2, TEMPO.medio);
  const nova = lista.find((c) => c.nome === NOME_CONTA_2);
  assert.ok(nova, `nenhuma conta chamada "${NOME_CONTA_2}" em contas.json`);
  estado.ids.conta2 = nova.id;
  await esperarAte('a faixa mostrar 2 contas', async () => (await contasDaFaixa()).length === 2, TEMPO.medio);

  const pagina = await esperarPaginaNova(antes);
  estado.paginaConta.set(nova.id, pagina);
  await esperarContaAtiva(nova.id, NOME_CONTA_2);
  return `conta "${NOME_CONTA_2}" criada; faixa com 2; vista nova apareceu como alvo CDP`;
}

async function passoI6() {
  const { conta1: id1, conta2: id2 } = estado.ids;
  await agirNaFaixa(seletorAba(id2));
  await esperarContaAtiva(id2, NOME_CONTA_2);
  await agirNaFaixa(seletorAba(id1));
  await esperarContaAtiva(id1, NOME_CONTA_1);
  return 'troca nos dois sentidos; só a página da conta ativa fica visível';
}

async function passoI7() {
  // Sem login a aba Baixar não monta a tela de download: mostra a orientação e não grava nada.
  await agir('[data-testid="aba-baixar"]');
  await esperarNoPainel('[data-testid="sem-login-aba"]', 'visivel');
  const texto = (await lerNoPainel('[data-testid="sem-login-aba"]')) ?? '';
  assert.ok(texto.includes('Entre na sua conta'), `orientação sem login ausente: "${texto}"`);
  const arquivos = await listarArquivos(path.join(estado.pasta, 'Downloads'));
  assert.equal(arquivos.length, 0, `arquivos criados sem login: ${arquivos.join(', ')}`);
  return 'sem login: Baixar mostra "Entre na sua conta" e não grava arquivo';
}

async function passoI8() {
  await agir('[data-testid="aba-seguidores"]');
  await esperarAte('o estado vazio de Seguidores aparecer', async () => {
    const texto = (await lerNoPainel('[data-testid="painel-seguidores"]')) ?? '';
    return texto.includes('Ainda não li os seguidores desta conta') && texto.includes('Ler seguidores agora');
  }, TEMPO.medio);

  const antes = await lerErrosDoPainel();
  await agir('[data-testid="seguidores-sincronizar"]');
  await esperarAvisoNovo('erro', antes, 'não está logada', TEMPO.longo);
  await esperarAte('o botão Ler seguidores agora voltar (a tela não trava)', async () => {
    const texto = (await lerNoPainel('[data-testid="painel-seguidores"]')) ?? '';
    return texto.includes('Ler seguidores agora');
  }, TEMPO.medio);
  return 'estado vazio com "Ler seguidores agora"; erro de conta não logada, sem travar';
}

async function passoI10() {
  await agir('[data-testid="botao-configuracoes"]');
  await esperarNoPainel('[data-testid="tela-configuracoes"]', 'visivel');
  await esperarNoPainel('[data-testid="pref-velocidade"]', 'visivel');

  // Select do Radix: abre no pointerdown; a opção é escolhida pelo teclado (Enter), que é o outro caminho de seleção.
  await agir('[data-testid="pref-velocidade"]', 'pressionar');
  await comDiagnosticoDoPainel(esperarAte('a lista de velocidades abrir', () => lerNoPainel('[role="option"]', 'existe'), TEMPO.curto));
  await agir('[role="option"]', 'enterTexto', '2x');
  await comDiagnosticoDoPainel(
    esperarArquivo('preferencias.json com velocidade padrão 2', caminhoDados('preferencias.json'), (p) => p.velocidadePadrao === 2, TEMPO.medio),
  );

  // Enquanto a velocidade grava, os ajustes ficam desabilitados: o arquivo já mudou, mas a tela ainda não liberou.
  await esperarNoPainel('[data-testid="pref-video-som"]:not([disabled])', 'existe', TEMPO.curto);
  await agir('[data-testid="pref-video-som"]');
  await comDiagnosticoDoPainel(
    esperarArquivo('preferencias.json com som ligado', caminhoDados('preferencias.json'), (p) => p.somLigadoPadrao === true, TEMPO.medio),
  );

  await agir('[data-testid="botao-voltar-config"]');
  await esperarNoPainel('[data-testid="cabecalho-app"]', 'visivel');
  return 'velocidade padrão 2x e vídeos com som gravados em preferencias.json';
}

async function passoI11() {
  const id2 = estado.ids.conta2;
  await agir('[data-testid="botao-configuracoes"]');
  await esperarNoPainel('[data-testid="secao-contas"]', 'visivel');

  await agir('[data-testid="conta-renomear"]', 'clicar', null, id2);
  await esperarNoPainel('[data-testid="campo-renomear-conta"]', 'visivel', TEMPO.curto, id2);
  await agir('[data-testid="campo-renomear-conta"]', 'digitar', NOME_CONTA_2_NOVO, id2);
  await agir('[data-testid="salvar-renomear-conta"]', 'clicar', null, id2);
  await esperarArquivo('contas.json com o nome novo', caminhoDados('contas.json'), (l) => l.some((c) => c.id === id2 && c.nome === NOME_CONTA_2_NOVO), TEMPO.medio);

  await esperarAte('a faixa mostrar o nome novo', async () => (await contasDaFaixa()).some((c) => c.id === id2 && c.nome === NOME_CONTA_2_NOVO), TEMPO.curto);
  return `nome "${NOME_CONTA_2_NOVO}" gravado em contas.json`;
}

async function passoI12() {
  const { conta1: id1, conta2: id2 } = estado.ids;
  // A conta ganha uma pasta com dados, para a remoção ser provada no disco.
  await fsp.mkdir(caminhoConta(id2), { recursive: true });
  await fsp.writeFile(caminhoConta(id2, 'teste-marca.txt'), 'dados de teste', 'utf8');

  await agir('[data-testid="conta-remover"]', 'clicar', null, id2);
  await esperarNoPainel('[data-testid="confirmar-acao-confirmar"]', 'visivel');
  await agir('[data-testid="confirmar-acao-confirmar"]');

  await esperarArquivo('contas.json com 1 conta', caminhoDados('contas.json'), (l) => Array.isArray(l) && l.length === 1 && l[0].id === id1, TEMPO.medio);
  await esperarAte('a pasta da conta removida sumir do disco', () => !fs.existsSync(caminhoConta(id2)), TEMPO.medio);
  await esperarAte('a faixa voltar a 1 conta', async () => (await contasDaFaixa()).length === 1, TEMPO.medio);
  estado.paginaConta.delete(id2);

  await agir('[data-testid="botao-voltar-config"]');
  await esperarNoPainel('[data-testid="aba-seguidores"]', 'visivel');
  return `"${NOME_CONTA_2_NOVO}" removida depois de confirmar; pasta apagada; faixa com 1 conta`;
}

async function passoI13() {
  await agir('[data-testid="botao-recolher"]');
  await esperarQuadro(await painel());
  await comDiagnosticoDoPainel(
    esperarAte('o painel recolher para 52 px', async () => {
      const t = await naPainel(pgTamanhoDoPainel);
      return t.recolhido && t.largura === 52;
    }, TEMPO.medio),
  );

  await agir('[data-testid="botao-recolher"]');
  await esperarQuadro(await painel());
  try {
    await esperarAte('o painel voltar ao tamanho normal', async () => {
      const t = await naPainel(pgTamanhoDoPainel);
      return !t.recolhido && t.largura > 300;
    }, TEMPO.medio);
  } catch (erro) {
    // Diagnóstico: o que o processo principal informa (recolhido?), a largura do painel e da conta, antes e depois de
    // uma captura. A captura pede um quadro novo ao Chromium: se o painel só ganha a largura certa depois dela,
    // a janela estava sem repintar (o layout já estava pronto no processo principal).
    const principal = await comLimite(naPainel(pgPedirEstadoAoProcessoPrincipal), 4000, 'estado do processo principal').catch(
      (e) => e.message,
    );
    const painelAntes = await naPainel(pgMedidas).catch(() => null);
    const contaAntes = await Promise.resolve().then(() => naConta(estado.ids.conta1, pgLargura)).catch(() => null);
    let painelDepois = null;
    let contaDepois = null;
    try {
      const tamanho = await salvarJanelaComVistas(path.join(PASTA_BASE, 'erro-i13.png'));
      registrar('I13 captura do erro', 'INFO', `erro-i13.png salvo (${tamanho}) em tests/e2e/.tmp-insta`);
      painelDepois = await naPainel(pgMedidas).catch(() => null);
      contaDepois = await Promise.resolve().then(() => naConta(estado.ids.conta1, pgLargura)).catch(() => null);
    } catch (erroCaptura) {
      registrar('I13 captura do erro', 'INFO', `não consegui capturar: ${erroCaptura.message}`);
    }
    throw new Error(
      `${erro.message} Processo principal: ${JSON.stringify(principal)}. Painel antes da captura: ${JSON.stringify(painelAntes)}. Conta antes: ${contaAntes}. Depois da captura: painel ${JSON.stringify(painelDepois)}, conta ${contaDepois}.`,
    );
  }
  await esperarNoPainel('[data-testid="cabecalho-app"]', 'visivel');
  return 'recolhido (52 px) e expandido de novo';
}

async function passoI14() {
  const doApp = eventos.filter((e) => ['painel', 'trilho', 'barra', 'conta'].includes(e.origem) && (e.tipo === 'excecao' || e.tipo === 'log'));
  const logPrincipal = path.join(estado.pasta, 'electron.log');
  const linhasLog = fs.existsSync(logPrincipal) ? (await fsp.readFile(logPrincipal, 'utf8')).split(/\r?\n/) : [];
  const doProcesso = linhasLog.filter((linha) => linha.includes('Não consegui'));
  registrar('I14 detalhe', 'INFO', `${eventos.length} evento(s) de erro vistos; ${doApp.length} nas telas; ${doProcesso.length} no processo principal`);
  assert.ok(doApp.length === 0, `erros nas telas: ${doApp.slice(0, 4).map((e) => `[${e.origem}] ${e.texto}`).join(' | ')}`);
  assert.ok(doProcesso.length === 0, `erros do processo principal: ${doProcesso.slice(0, 3).join(' | ')}`);
  return 'nenhum erro de console ou exceção nas telas nem no processo principal';
}

async function passoI15() {
  const antesFaixa = await contasDaFaixa();
  const antesArquivo = await lerContas();
  await pararElectron();
  await iniciarApp();

  // A faixa carrega as contas depois da conexão: espera a lista aparecer antes de comparar.
  await esperarAte('a faixa mostrar as contas depois de reiniciar', async () => (await contasDaFaixa()).length === antesFaixa.length, TEMPO.medio);
  const depoisFaixa = await contasDaFaixa();
  assert.deepEqual(
    depoisFaixa.map((c) => [c.id, c.nome]),
    antesFaixa.map((c) => [c.id, c.nome]),
    `a faixa mudou depois de reiniciar: antes ${JSON.stringify(antesFaixa)}, depois ${JSON.stringify(depoisFaixa)}`,
  );
  const depoisArquivo = await lerContas();
  assert.deepEqual(
    depoisArquivo.map((c) => [c.id, c.nome]),
    antesArquivo.map((c) => [c.id, c.nome]),
    'contas.json mudou depois de reiniciar',
  );

  const pagina = await esperarAte('a página da conta aparecer depois de reiniciar', async () => {
    await sincronizar();
    const paginas = paginasConta();
    return paginas.length === 1 ? paginas[0] : false;
  }, TEMPO.medio);
  estado.paginaConta.set(estado.ids.conta1, pagina);
  await esperarContaAtiva(estado.ids.conta1, NOME_CONTA_1);
  return `${depoisFaixa.length} conta(s) continuam depois de reiniciar: ${depoisFaixa.map((c) => c.nome).join(', ')}`;
}

async function passoI16() {
  await agir('[data-testid="botao-configuracoes"]');
  await esperarNoPainel('[data-testid="tela-configuracoes"]', 'visivel');
  await esperarNoPainel('[data-testid="botao-diagnostico-conexao"]', 'visivel');

  // A fixture não responde à API do Instagram: o teste espera as linhas do resultado, não um sucesso.
  await agir('[data-testid="botao-diagnostico-conexao"]');
  const linhas = await comDiagnosticoDoPainel(
    esperarAte(
      'as linhas do diagnóstico aparecerem',
      async () => {
        const textos = await lerNoPainel('[data-testid="resultado-diagnostico"] li', 'textos');
        return Array.isArray(textos) && textos.length > 0 ? textos : false;
      },
      TEMPO.longo,
    ),
  );
  // Uma linha de data e hora e uma por teste (4).
  assert.equal(linhas.length, 5, `linhas do diagnóstico: ${JSON.stringify(linhas)}`);

  // O mesmo resultado tem que estar gravado em disco, com a mesma quantidade de linhas.
  const arquivo = caminhoDados('diagnostico', 'conexao-instagram.txt');
  await esperarAte('o arquivo do diagnóstico ser gravado', () => fs.existsSync(arquivo), TEMPO.curto);
  const gravadas = (await fsp.readFile(arquivo, 'utf8')).split(/\r?\n/).filter((linha) => linha !== '');
  assert.equal(gravadas.length, linhas.length, 'o arquivo do diagnóstico tem outra quantidade de linhas que a tela');

  await agir('[data-testid="botao-voltar-config"]');
  await esperarNoPainel('[data-testid="cabecalho-app"]', 'visivel');
  return `${linhas.length} linhas de resultado na tela e no arquivo diagnostico/conexao-instagram.txt`;
}

// ---------- Abas, áudio e barra ----------

// Roda uma checagem sem parar o passo: a falha entra na lista e o passo mostra todas no fim. Devolve se passou.
async function checar(falhas, descricao, fn) {
  try {
    await fn();
    return true;
  } catch (erro) {
    falhas.push(`${descricao}: ${erro.message}`);
    return false;
  }
}

// Esperas curtas da barra de abas: o estado chega por evento do processo principal, em poucos milissegundos.
const ESPERA_BARRA_MS = 3000;
// Abas por conta, a principal incluída (LIMITE_ABAS_POR_CONTA em src/insta/nucleo/abas.ts).
const LIMITE_ABAS = 8;

const botaoHabilitado = async (seletor) => !(await estadoNaBarra(seletor)).desabilitado;

// Deixa a aba 2 aberta e ativa (abre uma se ainda não existe) e devolve a conexão da página dela.
async function garantirAba2Ativa() {
  const existe = (await estadoNaBarra('[data-testid="aba-item-2"]')).existe;
  await agirNaBarra(existe ? '[data-testid="aba-item-2"]' : '[data-testid="aba-nova"]');
  await esperarNaBarra('a aba 2 ficar ativa', async () => (await estadoNaBarra('[data-testid="aba-item-2"]')).ativo, ESPERA_BARRA_MS);
  return esperarAte(
    'a página da aba 2 ser a única visível',
    async () => {
      const visiveis = await paginasVisiveis();
      return visiveis.length === 1 && visiveis[0] !== estado.paginaConta.get(estado.ids.conta1) ? visiveis[0] : false;
    },
    ESPERA_BARRA_MS,
  );
}

async function passoIAbas1() {
  assert.equal((await estadoNaBarra('[data-testid="aba-item-2"]')).existe, false, 'já havia uma aba 2 antes do +');
  await agirNaBarra('[data-testid="aba-nova"]');
  await esperarNaBarra('a aba 2 aparecer e ficar ativa', async () => {
    const aba = await estadoNaBarra('[data-testid="aba-item-2"]');
    return aba.existe && aba.ativo;
  });
  const falhas = [];
  // Aba nova não tem histórico: ← e → andam no histórico da aba, não entre abas. Por isso ← começa desabilitado.
  await checar(falhas, 'aba-voltar ficou habilitado numa aba nova (sem histórico)', () =>
    esperarNaBarra('aba-voltar desabilitado', async () => !(await botaoHabilitado('[data-testid="aba-voltar"]')), ESPERA_BARRA_MS),
  );
  await agirNaBarra('[data-testid="aba-item-1"]');
  await checar(falhas, 'a aba principal não voltou a ser a ativa', () =>
    esperarNaBarra('aba-item-1 ativa', async () => (await estadoNaBarra('[data-testid="aba-item-1"]')).ativo, ESPERA_BARRA_MS),
  );
  // A principal não tem histórico à frente: → fica desabilitado.
  await checar(falhas, 'aba-avancar ficou habilitado com a principal ativa (sem histórico à frente)', () =>
    esperarNaBarra('aba-avancar desabilitado', async () => !(await botaoHabilitado('[data-testid="aba-avancar"]')), ESPERA_BARRA_MS),
  );
  // Histórico da própria aba 2: muda o endereço, ← volta e → avança de novo.
  const aba2 = await garantirAba2Ativa();
  await esperarAte('a página da aba 2 terminar de carregar', async () => (await avaliar(aba2, 'document.readyState')) === 'complete', ESPERA_BARRA_MS);
  await avaliar(aba2, "location.hash = 'outra'");
  await checar(falhas, 'aba-voltar não ficou habilitado na aba 2 depois de mudar o hash', () =>
    esperarNaBarra('aba-voltar habilitado', () => botaoHabilitado('[data-testid="aba-voltar"]'), ESPERA_BARRA_MS),
  );
  await agirNaBarra('[data-testid="aba-voltar"]');
  await checar(falhas, 'aba-avancar não ficou habilitado depois de voltar na aba 2', () =>
    esperarNaBarra('aba-avancar habilitado', () => botaoHabilitado('[data-testid="aba-avancar"]'), ESPERA_BARRA_MS),
  );
  await agirNaBarra('[data-testid="aba-avancar"]');
  await checar(falhas, 'aba-avancar não levou de volta ao hash da aba 2', () =>
    esperarAte('o hash voltar na aba 2', async () => (await avaliar(aba2, 'location.hash')) === '#outra', ESPERA_BARRA_MS),
  );
  // Volta ao começo do histórico da aba 2, para o passo seguinte (I-ABAS-2) começar do mesmo jeito.
  await agirNaBarra('[data-testid="aba-voltar"]');
  await checar(falhas, 'o hash não saiu da aba 2 ao fim do passo', () =>
    esperarAte('o hash sair da aba 2', async () => (await avaliar(aba2, 'location.hash')) === '', ESPERA_BARRA_MS),
  );
  if (falhas.length > 0) throw new Error(falhas.join(' | '));
  return 'aba nova sem histórico (voltar desabilitado); a principal volta a ser a ativa; na aba 2, voltar e avançar seguem o histórico';
}

// Diagnóstico do histórico da página: quantas entradas tem, o hash e o que a API de navegação diz sobre voltar.
const LER_HISTORICO = "JSON.stringify({ entradas: history.length, hash: location.hash, navegacao: typeof navigation !== 'undefined' ? navigation.canGoBack : 'sem API' })";

async function passoIAbas2() {
  const aba2 = await garantirAba2Ativa();
  const antesDoHash = await avaliar(aba2, LER_HISTORICO);
  const hash = await avaliar(aba2, "location.hash = 'outra'; location.hash");
  assert.equal(hash, '#outra', `o endereço da aba 2 ficou "${hash}" depois de mudar o hash`);
  const depoisDoHash = await avaliar(aba2, LER_HISTORICO);
  const falhas = [];
  const voltarHabilitado = await checar(
    falhas,
    `aba-voltar não ficou habilitado depois de mudar o endereço (histórico da aba 2: antes ${antesDoHash}; depois ${depoisDoHash})`,
    () => esperarNaBarra('aba-voltar habilitado', () => botaoHabilitado('[data-testid="aba-voltar"]'), ESPERA_BARRA_MS),
  );
  if (!voltarHabilitado) {
    // Diagnóstico, não é falha: ativar a aba 2 de novo refaz a barra. Se o voltar habilita agora, a barra só não se
    // atualiza depois de uma navegação dentro da página.
    await agirNaBarra('[data-testid="aba-item-2"]');
    const habilitouDeNovo = await botaoHabilitado('[data-testid="aba-voltar"]');
    registrar('I-ABAS-2 diagnóstico', 'INFO', `ao clicar de novo na aba 2, aba-voltar ${habilitouDeNovo ? 'fica habilitado' : 'continua desabilitado'}`);
  }
  await agirNaBarra('[data-testid="aba-voltar"]');
  const hashSumiu = await checar(falhas, 'o hash não sumiu ao clicar em voltar', () =>
    esperarAte('o hash sumir da aba 2', async () => (await avaliar(aba2, 'location.hash')) === '', ESPERA_BARRA_MS),
  );
  // Só confere o avançar se o voltar de fato tirou o hash: senão o "hash volta" passaria sem ter sido testado.
  if (hashSumiu) {
    await checar(falhas, 'aba-avancar não ficou habilitado depois de voltar', () =>
      esperarNaBarra('aba-avancar habilitado', () => botaoHabilitado('[data-testid="aba-avancar"]'), ESPERA_BARRA_MS),
    );
    await agirNaBarra('[data-testid="aba-avancar"]');
    await checar(falhas, 'o hash não voltou ao clicar em avançar', () =>
      esperarAte('o hash voltar na aba 2', async () => (await avaliar(aba2, 'location.hash')) === '#outra', ESPERA_BARRA_MS),
    );
  }
  if (falhas.length > 0) throw new Error(falhas.join(' | '));
  return 'na aba 2: o hash some ao voltar e volta ao avançar';
}

async function passoIAbas3() {
  await garantirAba2Ativa();
  await agirNaBarra('[data-testid="aba-fechar-2"]');
  const falhas = [];
  await checar(falhas, 'a aba 2 não sumiu da barra', () =>
    esperarNaBarra('a aba 2 sumir', async () => !(await estadoNaBarra('[data-testid="aba-item-2"]')).existe, ESPERA_BARRA_MS),
  );
  await checar(falhas, 'a aba principal não ficou ativa depois de fechar', () =>
    esperarNaBarra('aba-item-1 ativa', async () => (await estadoNaBarra('[data-testid="aba-item-1"]')).ativo, ESPERA_BARRA_MS),
  );
  await checar(falhas, 'a aba principal tem botão de fechar', async () => {
    const fechar = await estadoNaBarra('[data-testid="aba-fechar-1"]');
    assert.equal(fechar.existe, false, 'o botão aba-fechar-1 existe');
  });
  await checar(falhas, 'a página principal não ficou como a única visível', () =>
    esperarAte(
      'a página principal ser a única visível',
      async () => {
        const visiveis = await paginasVisiveis();
        return visiveis.length === 1 && visiveis[0] === estado.paginaConta.get(estado.ids.conta1);
      },
      TEMPO.curto,
    ),
  );
  if (falhas.length > 0) throw new Error(falhas.join(' | '));
  return 'aba 2 fechada; a principal fica ativa; a principal não tem botão de fechar';
}

async function passoIAbas4() {
  let total = await contarAbasNaBarra();
  for (let tentativa = 0; total < LIMITE_ABAS && tentativa < LIMITE_ABAS; tentativa++) {
    const proxima = total + 1;
    const antes = new Set(paginasConta());
    await agirNaBarra('[data-testid="aba-nova"]');
    await esperarNaBarra(`a aba ${proxima} aparecer`, async () => (await estadoNaBarra(`[data-testid="aba-item-${proxima}"]`)).existe);
    // A página nova termina de carregar antes da próxima aba: fechar uma aba no meio do carregamento gera erro no processo principal.
    const nova = await esperarAte(
      `a página da aba ${proxima} aparecer como alvo CDP`,
      async () => {
        await sincronizar();
        const novas = paginasConta().filter((c) => !antes.has(c));
        return novas.length === 1 ? novas[0] : false;
      },
      TEMPO.curto,
    );
    await esperarAte(`a aba ${proxima} terminar de carregar`, async () => (await avaliar(nova, 'document.readyState')) === 'complete', TEMPO.curto);
    total = await contarAbasNaBarra();
  }
  assert.equal(total, LIMITE_ABAS, `a barra tem ${total} aba(s), esperado ${LIMITE_ABAS}`);
  const falhas = [];
  await checar(falhas, `existe a aba ${LIMITE_ABAS + 1} depois do limite`, async () => {
    const extra = await estadoNaBarra(`[data-testid="aba-item-${LIMITE_ABAS + 1}"]`);
    assert.equal(extra.existe, false, 'o botão existe');
  });
  await checar(falhas, 'o botão + continuou habilitado com 8 abas', async () => {
    const nova = await estadoNaBarra('[data-testid="aba-nova"]');
    assert.equal(nova.desabilitado, true, 'o botão não está desabilitado');
  });
  if (falhas.length > 0) throw new Error(falhas.join(' | '));
  return `${LIMITE_ABAS} abas (a principal e ${LIMITE_ABAS - 1} extras); o botão + fica desabilitado`;
}

async function passoIAbas5() {
  // Fecha sempre a aba 2 (a primeira extra) até sobrar só a principal.
  for (let tentativa = 0; tentativa < LIMITE_ABAS; tentativa++) {
    const antes = await contarAbasNaBarra();
    if (antes <= 1) break;
    await agirNaBarra('[data-testid="aba-fechar-2"]');
    await esperarNaBarra('a aba extra sair da barra', async () => (await contarAbasNaBarra()) < antes);
  }
  const sobram = await contarAbasNaBarra();
  assert.equal(sobram, 1, `sobraram ${sobram} aba(s) depois de fechar as extras`);
  if (!(await estadoNaBarra('[data-testid="aba-item-1"]')).ativo) await agirNaBarra('[data-testid="aba-item-1"]');
  await esperarAte(
    'a página principal ser a única visível',
    async () => {
      const visiveis = await paginasVisiveis();
      return visiveis.length === 1 && visiveis[0] === estado.paginaConta.get(estado.ids.conta1);
    },
    TEMPO.curto,
  );
  return 'abas extras fechadas; sobra só a principal, ativa';
}

async function passoIAudio1() {
  const id = estado.ids.conta1;
  const seletor = '[data-testid="velocidade-audio"]';
  // Toca com gesto do usuário: o áudio tem som, e o Chromium só o deixa tocar assim.
  const tocou = await naContaComGesto(id, pgTocarAudio);
  assert.ok(tocou && tocou.tocou, `o áudio não começou a tocar: ${tocou ? tocou.motivo : 'sem resposta'}`);
  await esperarAte('o botão de velocidade do áudio aparecer', () => naConta(id, pgLer, seletor, 'visivel', null, null), ESPERA_BARRA_MS);
  // O rótulo traz o ícone de raio na frente ("⚡ 1x", desde c249c23): compara só a velocidade.
  const semIcone = (texto) => (typeof texto === 'string' ? texto.replace(/^⚡\s*/u, '') : texto);
  assert.equal(semIcone(await naConta(id, pgLer, seletor, 'texto', null, null)), '1x', 'o botão do áudio não começou em 1x');
  for (const rotulo of ['1,5x', '2x']) {
    const r = await naConta(id, pgAcao, seletor, 'clicar', null, null);
    assert.ok(r && r.ok, `${seletor}: ${r ? r.motivo : 'sem resposta'}`);
    await esperarAte(
      `o botão do áudio mostrar ${rotulo}`,
      async () => semIcone(await naConta(id, pgLer, seletor, 'texto', null, null)) === rotulo,
      ESPERA_BARRA_MS,
    );
  }
  await esperarAte('o áudio ir para 2x', async () => (await naConta(id, pgEstadoDoAudio)).velocidade === 2, ESPERA_BARRA_MS);
  await naConta(id, pgPausarAudio);
  return 'botão aparece ao tocar; 1x → 1,5x → 2x; o elemento de áudio ficou com playbackRate 2';
}

// Confere a barra sobre o vídeo: dentro dele e colada no rodapé (topo da barra ≥ fundo do vídeo − altura da barra − 16 px).
function problemasDaPosicao(d) {
  if (!d.existe) return ['a barra não está à mostra'];
  if (d.videoBase === null) return ['a barra não está sobre nenhum vídeo'];
  const arredondar = (n) => Math.round(n * 10) / 10;
  const problemas = [];
  const folga = 0.5;
  const dentro =
    d.barraTopo >= d.videoTopo - folga &&
    d.barraBase <= d.videoBase + folga &&
    d.barraEsquerda >= d.videoEsquerda - folga &&
    d.barraDireita <= d.videoDireita + folga;
  if (!dentro) {
    problemas.push(
      `a barra não fica dentro do vídeo: barra de ${arredondar(d.barraTopo)} a ${arredondar(d.barraBase)} px, vídeo de ${arredondar(d.videoTopo)} a ${arredondar(d.videoBase)} px`,
    );
  }
  const minimo = d.videoBase - d.barraAltura - 16;
  if (!(d.barraTopo >= minimo)) {
    problemas.push(
      `a barra não está colada no rodapé: topo ${arredondar(d.barraTopo)} px, precisa ser ≥ ${arredondar(minimo)} px (fundo do vídeo ${arredondar(d.videoBase)} − altura ${arredondar(d.barraAltura)} − 16)`,
    );
  }
  return problemas;
}

async function passoIBarra1() {
  const id = estado.ids.conta1;
  const pagina = estado.paginaConta.get(id);
  const falhas = [];
  await naConta(id, pgCamadaDeTeste, true);
  try {
    // Mouse sobre o primeiro vídeo: a barra dele aparece com os controles.
    await naConta(id, pgPassarMouseNaBarra);
    await esperarQuadro(pagina);
    const antes = await comDiagnosticoDoPlayer(
      esperarAte(
        'a barra do primeiro vídeo aparecer com os controles',
        async () => {
          const d = await naConta(id, pgDadosDaBarra);
          return d.existe && d.controlesNaTela ? d : false;
        },
        TEMPO.curto,
      ),
      id,
    );
    assert.equal(antes.indiceDoVideo, 0, `a barra à mostra é do vídeo de índice ${antes.indiceDoVideo}, esperado o primeiro (0)`);
    assert.ok(antes.linhaX !== null && antes.linhaY !== null, 'a barra à mostra não tem linha do tempo');

    // Clique na linha do tempo do primeiro vídeo. Antes, confere quem recebe o clique naquele ponto.
    const ponto = await naConta(id, pgQuemEstaNoPonto, antes.linhaX, antes.linhaY);
    assert.ok(
      ponto.ehALinha,
      `a linha do tempo não recebe o clique: no ponto ${Math.round(antes.linhaX)},${Math.round(antes.linhaY)} está ${ponto.descricao}`,
    );
    await clicarNaPagina(pagina, antes.linhaX, antes.linhaY);
    await checar(falhas, 'o clique na linha do tempo não levou o vídeo para o meio', () =>
      esperarAte(
        'o vídeo ir para o meio pela linha do tempo',
        async () => {
          const d = await naConta(id, pgDadosDaBarra);
          return d.duracaoDoVideo > 0 && Math.abs(d.tempoDoVideo - d.duracaoDoVideo / 2) < 0.2;
        },
        ESPERA_BARRA_MS,
      ),
    );
    await esperarQuadro(pagina);

    // Depois do clique: a barra fica dentro do vídeo, colada no rodapé.
    const depois = await naConta(id, pgDadosDaBarra);
    falhas.push(...problemasDaPosicao(depois));
    if (depois.textoBaixar === 'Falhou') {
      registrar('I-BARRA-1 Baixar em Falhou', 'INFO', 'a checagem de posição também rodou com o Baixar em Falhou');
    } else {
      registrar('I-BARRA-1 Baixar em Falhou', 'INFO', `o Baixar está em "${depois.textoBaixar}"; a fixture não entrou em Falhou, então não há checagem extra`);
    }
  } finally {
    await naConta(id, pgTirarMouseDoVideo).catch(() => undefined);
    await naConta(id, pgCamadaDeTeste, false);
  }
  if (falhas.length > 0) throw new Error(falhas.join(' | '));
  return 'com a camada ligada: a linha do tempo recebe o clique; a barra fica dentro do vídeo e colada no rodapé';
}

// Cenário de perfil: o vídeo da janela tem uma camada transparente por cima (fora dos 6 níveis dele) e um fundo opaco atrás.
// A camada transparente não cobre o vídeo: a barra fica colada no rodapé dele. O fundo opaco esconde o feed (o vídeo do
// feed tem mais área e, se não estivesse escondido, levaria a barra).
async function passoIPerfil1() {
  const id = estado.ids.conta1;
  const pagina = estado.paginaConta.get(id);
  assert.ok(await naConta(id, pgCenarioDePerfil, true), 'a página simulada não tem o cenário de perfil');
  try {
    assert.ok(await naConta(id, pgTocarVideo, '[role="dialog"] video'), 'o vídeo da janela não está na página');
    await esperarQuadro(pagina);
    await comDiagnosticoDoPlayer(
      esperarAte(
        'a barra colada no rodapé do vídeo da janela',
        async () => {
          const d = await naConta(id, pgBarraContraVideoDaJanela);
          return problemasDaPosicao(d).length === 0 ? d : false;
        },
        TEMPO.curto,
      ).catch(async (erro) => {
        const d = await naConta(id, pgBarraContraVideoDaJanela);
        const cobertura = await naConta(id, pgCoberturaDoVideoDaJanela);
        throw new Error(
          `${erro.message} Problemas: ${problemasDaPosicao(d).join(' | ')}. Por cima do vídeo da janela: ${JSON.stringify(cobertura)}`,
        );
      }),
      id,
    );
  } finally {
    await naConta(id, pgCenarioDePerfil, false).catch(() => undefined);
  }
  return 'com a camada transparente por cima do vídeo da janela, a barra fica colada no rodapé dele; o fundo opaco esconde o feed';
}

const SELETOR_VIDEO_DO_FEED = '[data-testid="feed-tela-cheia"] video';
// Feed em tela inteira: a barra e os controles são esperados por polling até 10 s (nunca lidos antes de existirem).
const ESPERA_BARRA_FEED_MS = 10000;

// Registra o estado da janela da página (visível, com foco, altura e quadros por segundo). Só mede; não muda a janela.
async function registrarEstadoDaJanela(id, rotulo) {
  const janela = await naConta(id, pgEstadoDaJanela);
  registrar(`${rotulo} janela`, 'INFO', JSON.stringify(janela));
}

// Espera o rótulo e a velocidade do vídeo do feed baterem (1x → 1,5x → 2x). Confirma pelo texto que o botão mostra.
function esperarVelocidadeDoFeed(id, rotulo, velocidade) {
  return esperarAte(
    `o botão mostrar ${rotulo} e o vídeo do feed ir a ${velocidade}x`,
    async () => {
      const botao = await naConta(id, pgBotaoDeVelocidadeDaBarra);
      const video = await naConta(id, pgEstadoDoVideoEm, SELETOR_VIDEO_DO_FEED);
      return botao.existe && botao.rotulo === rotulo && video !== null && video.velocidade === velocidade;
    },
    ESPERA_BARRA_FEED_MS
  );
}

// Espera os controles da barra do feed aparecerem (a transição de visibilidade leva 0,2 s, então uma leitura logo depois
// da barra aparecer pode ver os controles escondidos). Devolve o botão de velocidade. Sem controles, falha com o diagnóstico.
function esperarBotaoDeVelocidadeNoFeed(id) {
  return esperarAte(
    'os controles da barra aparecerem sobre o vídeo do feed',
    async () => {
      const botao = await naConta(id, pgBotaoDeVelocidadeDaBarra);
      return botao.existe && botao.controlesNaTela ? botao : false;
    },
    ESPERA_BARRA_FEED_MS
  ).catch(async (erro) => {
    const diagnostico = await naConta(id, pgDiagnosticoDoFeed);
    throw new Error(`${erro.message} Barra e vídeo do feed: ${JSON.stringify(diagnostico)}`);
  });
}

// Feed em tela inteira: o vídeo tem um degradê decorativo de 8 níveis com a mesma caixa, e a barra aparece por cima dele.
// O botão de velocidade da barra (clique de verdade, pelo CDP) recebe o clique e muda a velocidade do vídeo; um segundo
// clique muda de novo. A sonda do canto inferior esquerdo (A2) só informa a medida.
async function passoIFeed1() {
  const id = estado.ids.conta1;
  const pagina = estado.paginaConta.get(id);
  assert.ok(await naConta(id, pgCenarioDeFeed, true), 'a página simulada não tem o cenário de feed em tela inteira');
  const falhas = [];
  try {
    // O vídeo começa parado: com ele parado, os controles ficam à mostra com o mouse sobre ele ou não.
    await naConta(id, pgPausarVideoEm, SELETOR_VIDEO_DO_FEED);
    await registrarEstadoDaJanela(id, 'I-FEED-1');
    await naConta(id, pgPassarMouseNoFeed);
    await esperarQuadro(pagina);
    // Espera por polling (até 10 s) a barra aparecer; só depois lê os controles.
    await esperarAte(
      'a barra aparecer por cima do vídeo em tela inteira',
      async () => {
        const d = await naConta(id, pgBarraContraVideoEm, SELETOR_VIDEO_DO_FEED);
        return d.existe ? d : false;
      },
      ESPERA_BARRA_FEED_MS
    ).catch(async (erro) => {
      const cobertura = await naConta(id, pgCoberturaDoVideoEm, SELETOR_VIDEO_DO_FEED);
      const janela = await naConta(id, pgEstadoDaJanela);
      throw new Error(`${erro.message} Por cima do vídeo: ${JSON.stringify(cobertura)}. Janela: ${JSON.stringify(janela)}`);
    });
    const d = await naConta(id, pgBarraContraVideoEm, SELETOR_VIDEO_DO_FEED);
    falhas.push(...problemasDaPosicao(d));

    const botao = await esperarBotaoDeVelocidadeNoFeed(id);
    assert.ok(
      botao.recebeOClique,
      `o botão de velocidade não recebe o clique: no ponto ${Math.round(botao.x)},${Math.round(botao.y)} está ${botao.descricao}`,
    );
    // A velocidade padrão gravada pelo I10 é 2x: leva a barra a 1x (um clique, 2x → 1x) antes de medir 1x → 1,5x → 2x.
    if (botao.rotulo !== '1x') {
      await clicarNaPagina(pagina, botao.x, botao.y);
      await esperarAte(
        'o rótulo da barra sair de 2x e chegar a 1x',
        async () => (await naConta(id, pgBotaoDeVelocidadeDaBarra)).rotulo === '1x',
        ESPERA_BARRA_FEED_MS
      );
    }
    const noUm = await esperarBotaoDeVelocidadeNoFeed(id);
    assert.equal(noUm.rotulo, '1x', 'o rótulo da barra não ficou em 1x');
    await clicarNaPagina(pagina, noUm.x, noUm.y);
    await checar(falhas, 'o clique no botão não levou o feed a 1,5x (texto do botão e vídeo)', () =>
      esperarVelocidadeDoFeed(id, '1,5x', 1.5)
    );

    const depoisDoPrimeiro = await esperarBotaoDeVelocidadeNoFeed(id);
    await clicarNaPagina(pagina, depoisDoPrimeiro.x, depoisDoPrimeiro.y);
    await checar(falhas, 'o segundo clique no botão não levou o feed a 2x (texto do botão e vídeo)', () =>
      esperarVelocidadeDoFeed(id, '2x', 2)
    );

    const sonda = await naConta(id, pgSondaDoAvatar, true);
    registrar(
      'A2 canto inferior esquerdo (avatar simulado no fixture)',
      'INFO',
      sonda
        ? `barra cobre o centro do avatar: ${sonda.barraNoCentroDoAvatar ? 'sim' : 'não'}; botão de velocidade sobre o avatar: ${sonda.botaoDeVelocidadeSobreOAvatar ? 'sim' : 'não'}; botão a ${sonda.deslocamentoDoBotaoDaBorda} px da borda esquerda do vídeo`
        : 'sonda não criada',
    );
  } finally {
    await naConta(id, pgSondaDoAvatar, false).catch(() => undefined);
    await naConta(id, pgCenarioDeFeed, false).catch(() => undefined);
  }
  if (falhas.length > 0) throw new Error(falhas.join(' | '));
  return 'com o degradê decorativo de 8 níveis por cima, a barra fica colada no rodapé do vídeo; o botão de velocidade recebe o clique e muda a velocidade do vídeo';
}

// Menu com texto, menor que o vídeo, por cima da barra: a barra não aparece sobre ele. Depois o menu some só pela opacidade
// (a árvore do DOM não muda) e um movimento do mouse basta para a barra voltar: a checagem de cobertura não fica presa na antiga.
async function passoIFeed2() {
  const id = estado.ids.conta1;
  const pagina = estado.paginaConta.get(id);
  assert.ok(await naConta(id, pgCenarioDeFeed, true), 'a página simulada não tem o cenário de feed em tela inteira');
  const falhas = [];
  try {
    assert.ok(await naConta(id, pgMenuDoFeed, true), 'não consegui pôr o menu por cima do vídeo do feed');
    await registrarEstadoDaJanela(id, 'I-FEED-2');
    await naConta(id, pgPassarMouseNoFeed);
    await esperarQuadro(pagina);
    await checar(falhas, 'com o menu com texto por cima, a barra apareceu sobre ele', async () => {
      await esperarAte(
        'a barra sumir (ou deixar de encostar no menu)',
        async () => {
          const d = await naConta(id, pgBarraContraVideoEm, SELETOR_VIDEO_DO_FEED);
          return !d.existe || !d.sobrepoeOMenu;
        },
        ESPERA_BARRA_MS
      );
      await dormir(400);
      const d = await naConta(id, pgBarraContraVideoEm, SELETOR_VIDEO_DO_FEED);
      assert.ok(!d.existe || !d.sobrepoeOMenu, 'a barra voltou por cima do menu');
    });

    assert.ok(await naConta(id, pgOpacidadeDoMenuDoFeed, '0'), 'o menu não está na página');
    await dormir(400);
    await naConta(id, pgPassarMouseNoFeed);
    await checar(falhas, 'com o menu invisível pela opacidade, a barra não voltou com o mouse sobre o vídeo', () =>
      esperarAte(
        'a barra voltar a aparecer',
        async () => {
          const d = await naConta(id, pgBarraContraVideoEm, SELETOR_VIDEO_DO_FEED);
          return d.existe && problemasDaPosicao(d).length === 0 ? d : false;
        },
        ESPERA_BARRA_MS
      ).catch(async (erro) => {
        const janela = await naConta(id, pgEstadoDaJanela);
        const barra = await naConta(id, pgBarraContraVideoEm, SELETOR_VIDEO_DO_FEED);
        const feed = await naConta(id, pgDiagnosticoDoFeed);
        throw new Error(
          `${erro.message}. Janela: ${JSON.stringify(janela)}. Barra: ${JSON.stringify(barra)}. Feed: ${JSON.stringify(feed)}`,
        );
      })
    );
  } finally {
    await naConta(id, pgMenuDoFeed, false).catch(() => undefined);
    await naConta(id, pgCenarioDeFeed, false).catch(() => undefined);
  }
  if (falhas.length > 0) throw new Error(falhas.join(' | '));
  return 'com o menu com texto por cima, a barra não aparece sobre ele; com o menu invisível pela opacidade, um movimento do mouse faz a barra voltar';
}

// Menu transparente, com o texto dois níveis abaixo dele, no topo: a área vazia (onde caem os pontos de amostra da barra) não
// tem texto. Só o texto em profundidade faz a camada cobrir: a barra não aparece sobre o menu.
async function passoIFeed3() {
  const id = estado.ids.conta1;
  const pagina = estado.paginaConta.get(id);
  assert.ok(await naConta(id, pgCenarioDeFeed, true), 'a página simulada não tem o cenário de feed em tela inteira');
  const falhas = [];
  try {
    // Antes do menu, a barra tem de aparecer sobre o vídeo: assim o cenário não passa por vácuo.
    await naConta(id, pgPassarMouseNoFeed);
    await esperarAte(
      'a barra aparecer sobre o vídeo do feed, antes do menu',
      async () => {
        const d = await naConta(id, pgBarraContraVideoEm, SELETOR_VIDEO_DO_FEED);
        return d.existe && problemasDaPosicao(d).length === 0;
      },
      ESPERA_BARRA_FEED_MS
    );
    assert.ok(await naConta(id, pgMenuDoFeed, true, true), 'não consegui pôr o menu aninhado por cima do vídeo do feed');
    await registrarEstadoDaJanela(id, 'I-FEED-3');
    await naConta(id, pgPassarMouseNoFeed);
    await esperarQuadro(pagina);
    await checar(falhas, 'com o menu de texto aninhado por cima, a barra apareceu sobre ele', async () => {
      await esperarAte(
        'a barra sumir (ou deixar de encostar no menu)',
        async () => {
          const d = await naConta(id, pgBarraContraVideoEm, SELETOR_VIDEO_DO_FEED);
          return !d.existe || !d.sobrepoeOMenu;
        },
        ESPERA_BARRA_MS
      ).catch(async (erro) => {
        const barra = await naConta(id, pgBarraContraVideoEm, SELETOR_VIDEO_DO_FEED);
        const cobertura = await naConta(id, pgCoberturaDoVideoEm, SELETOR_VIDEO_DO_FEED);
        throw new Error(`${erro.message}. Barra: ${JSON.stringify(barra)}. Por cima do vídeo: ${JSON.stringify(cobertura)}`);
      });
      await dormir(400);
      const d = await naConta(id, pgBarraContraVideoEm, SELETOR_VIDEO_DO_FEED);
      assert.ok(!d.existe || !d.sobrepoeOMenu, 'a barra voltou por cima do menu');
    });
  } finally {
    await naConta(id, pgMenuDoFeed, false).catch(() => undefined);
    await naConta(id, pgCenarioDeFeed, false).catch(() => undefined);
  }
  if (falhas.length > 0) throw new Error(falhas.join(' | '));
  return 'com o menu de texto aninhado dois níveis abaixo, a barra não aparece sobre ele';
}

// Degradê decorativo (role=button, sem texto visível, mesma caixa do vídeo) com um rótulo sr-only "Reproduzir" dentro. O
// rótulo não aparece na tela, então o degradê segue decorativo: a barra aparece por cima e a troca de velocidade funciona.
// Sem o filtro de texto visível, o innerText traria "Reproduzir" e a barra sumiria.
async function passoIFeed4() {
  const id = estado.ids.conta1;
  const pagina = estado.paginaConta.get(id);
  assert.ok(await naConta(id, pgCenarioDeFeed, true), 'a página simulada não tem o cenário de feed em tela inteira');
  const falhas = [];
  try {
    assert.ok(await naConta(id, pgRotuloSrOnlyDoFeed, true), 'não consegui pôr o rótulo sr-only no degradê do feed');
    const srOnly = await naConta(id, pgSrOnlyDoFeed);
    assert.ok(
      srOnly && srOnly.innerText.includes('Reproduzir') && srOnly.largura <= 1,
      `o rótulo sr-only não está como esperado (innerText e caixa): ${JSON.stringify(srOnly)}`,
    );
    registrar('I-FEED-4 rótulo sr-only', 'INFO', JSON.stringify(srOnly));
    await naConta(id, pgPausarVideoEm, SELETOR_VIDEO_DO_FEED);
    await naConta(id, pgPassarMouseNoFeed);
    await esperarQuadro(pagina);
    await esperarAte(
      'a barra aparecer por cima do vídeo, com o rótulo sr-only no degradê',
      async () => {
        const d = await naConta(id, pgBarraContraVideoEm, SELETOR_VIDEO_DO_FEED);
        return d.existe && problemasDaPosicao(d).length === 0 ? d : false;
      },
      ESPERA_BARRA_FEED_MS
    ).catch(async (erro) => {
      const cobertura = await naConta(id, pgCoberturaDoVideoEm, SELETOR_VIDEO_DO_FEED);
      throw new Error(`${erro.message} Por cima do vídeo: ${JSON.stringify(cobertura)}`);
    });

    const botao = await esperarBotaoDeVelocidadeNoFeed(id);
    assert.ok(
      botao.recebeOClique,
      `o botão de velocidade não recebe o clique: no ponto ${Math.round(botao.x)},${Math.round(botao.y)} está ${botao.descricao}`,
    );
    // A velocidade padrão gravada pelo I10 é 2x: leva a barra a 1x antes de medir 1x → 1,5x → 2x.
    if (botao.rotulo !== '1x') {
      await clicarNaPagina(pagina, botao.x, botao.y);
      await esperarAte(
        'o rótulo da barra sair de 2x e chegar a 1x',
        async () => (await naConta(id, pgBotaoDeVelocidadeDaBarra)).rotulo === '1x',
        ESPERA_BARRA_FEED_MS
      );
    }
    const noUm = await esperarBotaoDeVelocidadeNoFeed(id);
    assert.equal(noUm.rotulo, '1x', 'o rótulo da barra não ficou em 1x');
    await clicarNaPagina(pagina, noUm.x, noUm.y);
    await checar(falhas, 'o clique no botão não levou o feed a 1,5x (texto do botão e vídeo)', () =>
      esperarVelocidadeDoFeed(id, '1,5x', 1.5)
    );
    const depoisDoPrimeiro = await esperarBotaoDeVelocidadeNoFeed(id);
    await clicarNaPagina(pagina, depoisDoPrimeiro.x, depoisDoPrimeiro.y);
    await checar(falhas, 'o segundo clique no botão não levou o feed a 2x (texto do botão e vídeo)', () =>
      esperarVelocidadeDoFeed(id, '2x', 2)
    );
  } finally {
    await naConta(id, pgRotuloSrOnlyDoFeed, false).catch(() => undefined);
    await naConta(id, pgCenarioDeFeed, false).catch(() => undefined);
  }
  if (falhas.length > 0) throw new Error(falhas.join(' | '));
  return 'com um rótulo sr-only "Reproduzir" no degradê decorativo, a barra aparece e o botão de velocidade muda o feed (1x, 1,5x, 2x)';
}

async function roteiro() {
  await passo('I1 Painel e faixa abrem sem erro de console', passoI1);
  await passo('I2 Faixa com 1 conta e abas do painel', passoI2);
  await passo('I3 Player na página da conta (clique na velocidade, tecla ] e visibilidade)', passoI3);
  await passo('I4 Botão Baixar na rota de post', passoI4);
  await passo('I5 Conta nova pelo +', passoI5);
  await passo('I6 Trocar de conta pela faixa', passoI6);
  await passo('I7 Aba Baixar (página aberta e link)', passoI7);
  await passo('I8 Seguidores sem login', passoI8);
  await passo('I10 Configurações: velocidade e som', passoI10);
  await passo('I11 Renomear conta', passoI11);
  await passo('I12 Remover conta com confirmação', passoI12);
  await passo('I13 Recolher e expandir o painel', passoI13);
  await passo('I-ABAS-1 Aba extra pelo +', passoIAbas1);
  await passo('I-ABAS-2 Voltar e avançar no histórico da aba', passoIAbas2);
  await passo('I-ABAS-3 Fechar aba extra', passoIAbas3);
  await passo('I-ABAS-4 Limite de 8 abas', passoIAbas4);
  await passo('I-ABAS-5 Limpeza: fechar as abas extras', passoIAbas5);
  await passo('I-AUDIO-1 Velocidade do áudio: 1x, 1,5x e 2x', passoIAudio1);
  await passo('I-BARRA-1 Barra no rodapé com camada por cima', passoIBarra1);
  await passo('I-PERFIL-1 Barra no vídeo de uma janela (perfil) com camada transparente por cima', passoIPerfil1);
  await passo('I-FEED-1 Feed em tela inteira: barra com degradê decorativo de 8 níveis por cima', passoIFeed1);
  await passo('I-FEED-2 Feed em tela inteira: menu com texto esconde a barra; sem o menu, ela volta', passoIFeed2);
  await passo('I-FEED-3 Feed em tela inteira: menu transparente com texto dois níveis abaixo esconde a barra', passoIFeed3);
  await passo('I-FEED-4 Feed em tela inteira: degradê decorativo com rótulo sr-only não esconde a barra', passoIFeed4);
  await passo('I14 Erros de tela durante o teste', passoI14);
  await passo('I15 Reiniciar com a mesma pasta', passoI15);
  await passo('I16 Diagnóstico de conexão (linhas na tela e no arquivo)', passoI16);
}

// Sobe o app. Se o arranque travar (CDP sem resposta ou painel sem conectar), encerra e tenta uma vez mais.
async function iniciarApp() {
  let ultimo = null;
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    try {
      await subirApp();
      return;
    } catch (erro) {
      ultimo = erro;
      registrar(`arranque do app, tentativa ${tentativa}`, 'INFO', erro.message);
      await pararElectron();
    }
  }
  throw ultimo;
}

async function subirApp() {
  estado.portaCdp = await portaLivre();
  if (estado.logFd === null) estado.logFd = fs.openSync(path.join(estado.pasta, 'electron.log'), 'a');
  electron = iniciarElectron(estado.logFd);
  await esperarCdp();
  // No arranque a sincronização pode levar mais que 4 s (cada conexão tem 5 s de teto): o teto aqui é maior.
  await esperarAte('a janela do painel conectar', async () => {
    await sincronizar();
    return conexaoDo('painel');
  }, TEMPO.longo, 8000);
  await esperarAte('a faixa de contas conectar', async () => {
    await sincronizar();
    return conexaoDo('trilho');
  }, TEMPO.longo, 8000);
}

async function main() {
  estado.executavel = verificarPreRequisitos();
  estado.pasta = await criarPastaTeste();
  console.log(`Pasta de teste: ${estado.pasta}`);
  estado.urlFixture = pathToFileURL(PASTA_FIXTURE).href;
  try {
    await iniciarApp();
    await roteiro();
  } finally {
    await encerrar();
  }
}

process.on('SIGINT', () => {
  encerrar().finally(() => process.exit(130));
});

try {
  await comLimite(main(), LIMITE_TOTAL_MS, 'o teste inteiro');
} catch (erro) {
  registrar('Execução', 'FAIL', erro?.message ?? String(erro));
  // Garante o encerramento mesmo quando o roteiro travou (o finally de main pode nunca ter rodado).
  await comLimite(encerrar(), 8000, 'encerramento do teste').catch(() => {});
}
imprimirResumo();
const codigoSaida = resultados.some((r) => r.resultado === 'FAIL') ? 1 : 0;
// Saída explícita: sockets e temporizadores abertos não podem manter o processo vivo.
process.stdout.write('', () => process.exit(codigoSaida));
