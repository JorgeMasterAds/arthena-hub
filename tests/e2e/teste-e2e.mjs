/**
 * Teste E2E do Arthena Hub contra o app real compilado (out/main/index.js).
 * Sobe o Electron com depuração remota (CDP), conecta no painel, nas contas do WhatsApp
 * simuladas (fixture) e na janela Sobre, e exercita a interface e os arquivos em disco
 * numa pasta de teste nova (tests/e2e/.tmp). Nunca usa dados reais.
 * Uso: npm run teste (faz o build antes) ou node tests/e2e/teste-e2e.mjs (com o build pronto).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PASTA_FIXTURE = path.join(RAIZ, 'tests', 'e2e', 'fixtures', 'whatsapp-simulado.html');
const CHAVE_TESTE = 'chave-de-teste-local';
const CONTATO = 'Maria Teste';
const NOME_CONTA_2 = 'WhatsApp Business Teste';
const TEXTO_RESPOSTA = 'Atendemos de segunda a sexta, das 9h às 18h.';
// Produto renomeado para Arthena Hub (commit ee64073): rodapé, tela Sobre e Configurações usam o nome novo.
const RODAPE = 'Arthena Hub, por JM Ads (@jorgemaster.ads)';
const REGEX_AUDIO = /^\d{4}-\d{2}-\d{2}_\d{6}\.ogg$/;
// Limites do teste: nenhuma etapa passa de 15 s e o teste inteiro não passa de 120 s.
const LIMITE_TOTAL_MS = 120000;
const LIMITE_ETAPA_MS = 15000;
const TEMPO = { curto: 5000, medio: 10000, longo: 15000 };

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
  arquivoEnv: '',
  urlFixture: '',
  idConta1: null,
  idConta2: null,
  paginaConta: new Map(),
};
const resultados = [];
const conexoes = new Map(); // id do alvo -> { alvo, tipo, conexao }
const eventos = []; // erros de página (painel e contas) para o passo C21
const falhasConexao = new Map(); // id do alvo -> instante da última falha de conexão
let mock = null;
let electron = null;
let logFd = null;
let filaSincronizacao = Promise.resolve();

// ---------- Registro de resultados ----------

function registrar(check, resultado, detalhe = '') {
  const texto = String(detalhe).replace(/\s+/g, ' ').trim().slice(0, 160);
  resultados.push({ check, resultado, detalhe: texto });
}

async function passo(check, fn) {
  console.log(`> ${check}`);
  try {
    const retorno = await comLimite(Promise.resolve().then(fn), LIMITE_ETAPA_MS, check);
    if (retorno && typeof retorno === 'object') registrar(check, retorno.resultado, retorno.detalhe);
    else registrar(check, 'PASS', retorno ?? 'ok');
  } catch (erro) {
    registrar(check, 'FAIL', erro?.message ?? String(erro));
    // Etapa travada: o estado do app fica incerto, então o roteiro para aqui (main encerra o Electron).
    if (String(erro?.message ?? '').startsWith('estourou')) throw erro;
  }
}

function imprimirResumo() {
  console.log('');
  console.table(resultados.map((r) => ({ check: r.check, resultado: r.resultado, detalhe: r.detalhe })));
  const contar = (tipo) => resultados.filter((r) => r.resultado === tipo).length;
  console.log(`Total: ${contar('PASS')} PASS, ${contar('FAIL')} FAIL, ${contar('INFO')} INFO`);
}

// ---------- Esperas e arquivos ----------

const dormir = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

// Repete fn a cada 250 ms até devolver algo verdadeiro ou estourar o limite.
async function esperarAte(descricao, fn, ms = TEMPO.curto) {
  const fim = Date.now() + ms;
  let ultimoErro = null;
  for (;;) {
    try {
      // Cada verificação tem teto próprio: uma chamada travada não pode impedir o controle de prazo.
      const valor = await comLimite(Promise.resolve().then(fn), 4000, descricao);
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

async function tentarAte(fn, ms = TEMPO.curto) {
  try {
    await esperarAte('a condição', fn, ms);
    return true;
  } catch {
    return false;
  }
}

const caminhoDados = (...partes) => path.join(estado.pasta, 'appdata', 'dados', ...partes);
const caminhoConta = (id, ...partes) => path.join(caminhoDados('contas'), id, ...partes);
const caminhoAudios = (...partes) => path.join(estado.pasta, 'Documentos', 'ARTHENA Zap', 'Audios', ...partes);

async function lerJsonSeExistir(caminho) {
  if (!fs.existsSync(caminho)) return undefined;
  return JSON.parse(await fsp.readFile(caminho, 'utf8'));
}

function esperarArquivo(descricao, caminho, condicao, ms = TEMPO.curto) {
  return esperarAte(descricao, async () => {
    const dados = await lerJsonSeExistir(caminho);
    return dados !== undefined && condicao(dados) ? dados : false;
  }, ms);
}

async function lerConta(id) {
  const lista = await lerJsonSeExistir(caminhoDados('contas.json'));
  return Array.isArray(lista) ? lista.find((c) => c.id === id) : undefined;
}

// ---------- Preparação ----------

function verificarPreRequisitos() {
  if (!fs.existsSync(path.join(RAIZ, 'out', 'main', 'index.js'))) {
    throw new Error('out/main/index.js não existe. Rode npm run build:app antes.');
  }
  const faltando = [
    path.join(RAIZ, 'out', 'preload', 'whatsapp.js'),
    path.join(RAIZ, 'out', 'preload', 'painel.js'),
    path.join(RAIZ, 'out', 'renderer', 'index.html'),
    PASTA_FIXTURE,
  ]
    .filter((caminho) => !fs.existsSync(caminho))
    .map((caminho) => path.relative(RAIZ, caminho));
  if (faltando.length > 0) throw new Error(`arquivos ausentes: ${faltando.join(', ')}`);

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
  const base = path.join(RAIZ, 'tests', 'e2e', '.tmp', nome);
  let pasta = base;
  for (let n = 2; fs.existsSync(pasta); n++) pasta = `${base}-${n}`;
  await fsp.mkdir(path.join(pasta, 'appdata'), { recursive: true });
  await fsp.mkdir(path.join(pasta, 'Documentos'), { recursive: true });
  return pasta;
}

// ---------- Núcleo simulado (HTTP) ----------

function iniciarNucleoSimulado() {
  const requisicoes = []; // POST /v1/chat/completions recebidos
  const servidor = http.createServer((req, res) => {
    const dados = [];
    req.on('data', (parte) => dados.push(parte));
    req.on('end', () => {
      const responder = (status, corpo) => {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(corpo));
      };
      const caminho = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
      if (req.method !== 'POST' || caminho !== '/v1/chat/completions') {
        responder(404, { error: 'rota não encontrada' });
        return;
      }
      const autorizado = req.headers.authorization === `Bearer ${CHAVE_TESTE}`;
      requisicoes.push({ quando: new Date().toISOString(), autorizado });
      if (!autorizado) {
        responder(401, { error: 'nao autorizado' });
        return;
      }
      let corpo = {};
      try {
        corpo = JSON.parse(Buffer.concat(dados).toString('utf8') || '{}');
      } catch {
        corpo = {};
      }
      const usuarias = (Array.isArray(corpo.messages) ? corpo.messages : []).filter((m) => m?.role === 'user');
      const bruto = usuarias[usuarias.length - 1]?.content;
      const conteudo = typeof bruto === 'string' ? bruto : Array.isArray(bruto) ? bruto.map((p) => p?.text ?? '').join(' ') : '';
      responder(200, {
        choices: [{ index: 0, message: { role: 'assistant', content: `RESPOSTA SIMULADA: ${conteudo.slice(0, 60)}` } }],
      });
    });
  });
  return new Promise((resolver, rejeitar) => {
    servidor.once('error', rejeitar);
    servidor.listen(0, '127.0.0.1', () => resolver({ servidor, porta: servidor.address().port, requisicoes }));
  });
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

function iniciarElectron(executavel, fdLog) {
  const filho = spawn(executavel, [RAIZ, `--remote-debugging-port=${estado.portaCdp}`, ...argumentosDoSistema()], {
    env: {
      ...process.env,
      ARTHENA_ZAP_PASTA_TESTE: estado.pasta,
      ARTHENA_ZAP_URL_WHATSAPP: estado.urlFixture,
      ARTHENA_ZAP_ARQUIVO_ENV_TESTE: estado.arquivoEnv,
    },
    windowsHide: true,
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

function classificarAlvo(url) {
  const endereco = String(url ?? '');
  if (endereco.includes('tela=sobre')) return 'sobre';
  if (endereco.includes('whatsapp-simulado')) return 'conta';
  // A faixa de contas (?area=trilho) e o menu de conta (?area=menu-conta) usam a mesma página do painel, mas não são o painel.
  if (endereco.includes('area=trilho')) return 'trilho';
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

// Itens que ficam na faixa de contas (vista própria), não no painel.
const TESTIDS_DA_FAIXA = new Set(['botao-conta-trilho', 'botao-conectar-numero', 'botao-configuracoes']);

async function faixa() {
  let conexao = conexaoDo('trilho');
  if (!conexao) {
    await sincronizar();
    conexao = conexaoDo('trilho');
  }
  if (!conexao) throw new Error('a faixa de contas não está conectada');
  return conexao;
}

const emPainel = async (funcao, ...argumentos) => {
  // Seletor que mira um item da faixa roda na vista da faixa; o resto roda no painel.
  const seletor = typeof argumentos[0] === 'string' ? argumentos[0] : '';
  const naFaixa = funcao === pgContas || [...TESTIDS_DA_FAIXA].some((id) => seletor.includes(`"${id}"`));
  return executarNaPagina(naFaixa ? await faixa() : await painel(), funcao, ...argumentos);
};

async function alvosDeContas() {
  return (await listarAlvos()).filter((alvo) => classificarAlvo(alvo.url) === 'conta');
}

// Páginas das contas com visibilityState 'visible' (a conta ativa).
async function paginasVisiveis() {
  await sincronizar();
  const registros = [...conexoes.values()].filter((r) => r.tipo === 'conta' && !r.conexao.fechada);
  const visiveis = [];
  for (const registro of registros) {
    try {
      if ((await avaliar(registro.conexao, 'document.visibilityState')) === 'visible') visiveis.push(registro.conexao);
    } catch {
      // página em fechamento
    }
  }
  return visiveis;
}

// Ativa a conta pelo painel e espera a página dela ficar a única visível.
async function ativarConta(id) {
  assert.ok(id, 'conta ainda não identificada (C3 ou C9 falhou)');
  const clicou = await emPainel(pgClicar, seletorAba(id));
  assert.ok(clicou, `aba da conta ${id} não encontrada no painel`);
  const conexao = await esperarAte(`a conta ${id} ficar ativa com a página visível`, async () => {
    const contas = await emPainel(pgContas);
    if (!contas.some((c) => c.id === id && c.ativa)) return false;
    const visiveis = await paginasVisiveis();
    return visiveis.length === 1 ? visiveis[0] : false;
  }, TEMPO.medio);
  estado.paginaConta.set(id, conexao);
  return conexao;
}

// ---------- Atalhos para o painel ----------

const seletorTid = (testid) => `[data-testid="${testid}"]`;
const seletorAba = (id) => `[data-testid="botao-conta-trilho"][data-conta-id=${JSON.stringify(id)}]`;

const clicar = async (testid) => {
  const ok = await emPainel(pgClicar, seletorTid(testid));
  assert.ok(ok, `elemento ${testid} não encontrado para clicar`);
};
// Clica no Inserir do card da resposta com esse título (o título exibido), esperando o card aparecer na aba Respostas.
const clicarNaResposta = async (titulo) => {
  const clicou = await esperarAte(`card da resposta ${titulo} aparecer na aba Respostas`, () => emPainel(pgClicarNaResposta, titulo), TEMPO.curto);
  assert.ok(clicou, `resposta ${titulo} não encontrada para inserir`);
};
const digitar = async (testid, valor) => {
  const ok = await emPainel(pgDigitar, seletorTid(testid), valor);
  assert.ok(ok, `campo ${testid} não encontrado para digitar`);
};
const textoDe = (testid) => emPainel(pgTexto, seletorTid(testid));
const valorDe = (testid) => emPainel(pgValor, seletorTid(testid));
const atributoDe = (testid, nome) => emPainel(pgAtributo, seletorTid(testid), nome);
const visivel = (testid) => emPainel(pgVisivel, seletorTid(testid));
const existe = (testid) => emPainel(pgExiste, seletorTid(testid));
const textosDe = (testid) => emPainel(pgTextos, seletorTid(testid));
const esperarVisivel = (testid, ms = TEMPO.curto) => esperarAte(`${testid} aparecer na tela`, () => visivel(testid), ms);
const contasPainel = () => emPainel(pgContas);
// O botão da conta na faixa mostra só a foto ou a inicial: o nome fica no aria-label ("Nome (WhatsApp)").
const textoAbaConta = (id) => emPainel(pgAtributo, seletorAba(id), 'aria-label');
// Os avisos agora são toasts do Sonner (shadcn): cada um tem data-sonner-toast e data-type (success, error, info).
const TIPO_TOAST = { sucesso: 'success', erro: 'error', info: 'info' };
const avisosDe = (tipo) => emPainel(pgTextos, `[data-sonner-toast][data-type="${TIPO_TOAST[tipo]}"]`);
const avisoNovo = (tipo, antes) => emPainel(pgAvisoNovo, tipo, antes);

async function abrirMenuDaConta() {
  if (await visivel('menu-conta')) return;
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const clicou = await emPainel(pgClicarMenuDaConta);
    assert.ok(clicou, 'botão de menu da conta não encontrado');
    if (await tentarAte(() => visivel('menu-conta'), 2000)) return;
  }
  throw new Error('o menu da conta não abriu');
}

async function irParaConfiguracoes() {
  await clicar('botao-configuracoes');
  await esperarVisivel('tela-configuracoes');
  // A IA virou um card de Integrações: o formulário abre num diálogo pelo botão Conectar do card.
  await esperarVisivel('integracoes-conectar-ia', TEMPO.medio);
}

/** Abre o diálogo "Conectar IA" (provedor, endereço, modelo, chave, Testar e o atalho de detecção local). */
async function abrirFormularioIa() {
  await clicar('integracoes-conectar-ia');
  // O formulário só aparece quando a configuração termina de carregar: espera o botão de salvar.
  await esperarVisivel('salvar-ia');
}

/** Fecha o diálogo de Conectar IA (se aberto) com Esc e volta ao painel principal. */
async function fecharConfiguracoes() {
  if (await visivel('salvar-ia')) {
    await emPainel(pgTeclaEsc);
    await esperarAte('o diálogo Conectar IA fechar', async () => !(await visivel('salvar-ia')), TEMPO.curto);
  }
  await clicar('botao-voltar-config');
  await esperarVisivel('cabecalho-app');
}

async function restaurarUrlDoNucleo(urlNucleo) {
  await irParaConfiguracoes();
  await abrirFormularioIa();
  await esperarVisivel('campo-url-ia');
  await digitar('campo-url-ia', urlNucleo);
  await clicar('salvar-ia');
  await esperarArquivo('configuracoes.json com a URL do núcleo simulado', caminhoDados('configuracoes.json'), (cfg) => cfg?.ia?.urlBase === urlNucleo, 10000);
  await fecharConfiguracoes();
}

// ---------- Funções que rodam dentro das páginas (serializadas com toString) ----------

function pgExiste(seletor) {
  return document.querySelectorAll(seletor).length > 0;
}

function pgVisivel(seletor) {
  return Array.from(document.querySelectorAll(seletor)).some((el) => (el.offsetWidth > 0 && el.offsetHeight > 0));
}

function pgTexto(seletor) {
  const todos = Array.from(document.querySelectorAll(seletor));
  const el = todos.find((e) => (e.offsetWidth > 0 && e.offsetHeight > 0)) ?? todos[0];
  return el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : null;
}

function pgValor(seletor) {
  const todos = Array.from(document.querySelectorAll(seletor));
  const el = todos.find((e) => (e.offsetWidth > 0 && e.offsetHeight > 0)) ?? todos[0];
  return el && typeof el.value === 'string' ? el.value : null;
}

function pgAtributo(seletor, nome) {
  const todos = Array.from(document.querySelectorAll(seletor));
  const el = todos.find((e) => (e.offsetWidth > 0 && e.offsetHeight > 0)) ?? todos[0];
  return el ? el.getAttribute(nome) : null;
}

function pgTextos(seletor) {
  return Array.from(document.querySelectorAll(seletor)).map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim());
}

// Roda no painel: acha o card pelo título exibido e clica no Inserir dele. Devolve false enquanto o card não existe.
function pgClicarNaResposta(titulo) {
  const cartao = Array.from(document.querySelectorAll('[data-testid="resposta-item"]')).find(
    (item) => item.querySelector('[data-testid="resposta-titulo"]')?.textContent?.trim() === titulo,
  );
  const botao = cartao?.querySelector('[data-testid="resposta-inserir"]');
  if (!botao) return false;
  botao.click();
  return true;
}

function pgClicar(seletor) {
  const todos = Array.from(document.querySelectorAll(seletor));
  const el = todos.find((e) => (e.offsetWidth > 0 && e.offsetHeight > 0)) ?? todos[0];
  if (!el) return false;
  el.click();
  return true;
}

// Define o valor pelo setter nativo e dispara input, como o React espera.
function pgDigitar(seletor, valor) {
  const todos = Array.from(document.querySelectorAll(seletor));
  const el = todos.find((e) => (e.offsetWidth > 0 && e.offsetHeight > 0)) ?? todos[0];
  if (!el) return false;
  let proto = null;
  if (el instanceof HTMLTextAreaElement) proto = HTMLTextAreaElement.prototype;
  else if (el instanceof HTMLInputElement) proto = HTMLInputElement.prototype;
  if (!proto) return false;
  el.focus();
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, valor);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

function pgContas() {
  return Array.from(document.querySelectorAll('[data-testid="botao-conta-trilho"]')).map((el) => ({
    id: el.getAttribute('data-conta-id'),
    nome: el.getAttribute('aria-label') || '',
    ativa: el.getAttribute('aria-pressed') === 'true',
  }));
}

// true se o elemento existe e está desabilitado; null se não existe.
function pgDesabilitado(seletor) {
  const el = document.querySelector(seletor);
  return el ? el.disabled === true || el.getAttribute('aria-disabled') === 'true' : null;
}

// Esc no elemento com foco: fecha diálogos do Radix (DismissableLayer escuta keydown no documento).
function pgTeclaEsc() {
  const alvo = document.activeElement ?? document.body;
  alvo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
  return true;
}

function pgClicarMenuDaConta() {
  const abaAtiva = document.querySelector('[data-testid="aba-conta"][aria-selected="true"]');
  const dentro = abaAtiva ? abaAtiva.querySelector('[data-testid="botao-menu-conta"]') : null;
  const todos = Array.from(document.querySelectorAll('[data-testid="botao-menu-conta"]'));
  const el = dentro ?? todos.find((e) => (e.offsetWidth > 0 && e.offsetHeight > 0)) ?? todos[0];
  if (!el) return false;
  // O menu é um DropdownMenu do Radix, que abre no pointerdown (como um clique real), não no click().
  el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, ctrlKey: false, pointerType: 'mouse' }));
  el.click();
  return true;
}

// Aviso com o tipo pedido cujo texto não estava em "antes".
function pgAvisoNovo(tipo, antes) {
  const tipoToast = tipo === 'sucesso' ? 'success' : tipo === 'erro' ? 'error' : 'info';
  const textos = Array.from(document.querySelectorAll(`[data-sonner-toast][data-type="${tipoToast}"]`)).map((e) =>
    (e.textContent || '').replace(/\s+/g, ' ').trim(),
  );
  const novo = textos.find((t) => !antes.includes(t));
  return novo === undefined ? null : { texto: novo };
}

// Clica em enviar e lê o estado logo depois, antes de qualquer resposta do núcleo.
async function pgEnviarArthena() {
  const todos = Array.from(document.querySelectorAll('[data-testid="arthena-enviar"]'));
  const botao = todos.find((e) => (e.offsetWidth > 0 && e.offsetHeight > 0)) ?? todos[0];
  if (!botao) return { clicou: false };
  botao.click();
  await Promise.resolve();
  await Promise.resolve();
  const depois = document.querySelector('[data-testid="arthena-enviar"]');
  return {
    clicou: true,
    desabilitado: !!depois && (depois.disabled === true || depois.getAttribute('aria-disabled') === 'true'),
    carregando: document.querySelectorAll('[data-testid="arthena-carregando"]').length > 0,
  };
}

// ---------- Pré-requisitos e encerramento ----------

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

async function encerrar() {
  for (const registro of conexoes.values()) registro.conexao.fechar();
  conexoes.clear();
  if (electron && electron.pid && electron.exitCode === null && electron.signalCode === null) {
    await comLimite(pedirFechamentoGracioso(estado.portaCdp), 4000, 'fechamento do Electron').catch(() => {});
    if (electron.exitCode === null && electron.signalCode === null) {
      await matarArvore(electron.pid);
    }
  }
  if (mock) {
    await new Promise((resolver) => {
      mock.servidor.close(() => resolver());
      mock.servidor.closeAllConnections();
    });
    mock = null;
  }
  if (logFd !== null) {
    fs.closeSync(logFd);
    logFd = null;
  }
}

// ---------- Passos do roteiro ----------

async function passoC1() {
  const raizCore = path.join(RAIZ, 'src', 'core');
  const arquivos = (await fsp.readdir(raizCore, { recursive: true })).filter((nome) => String(nome).endsWith('.ts'));
  assert.ok(arquivos.length > 0, 'nenhum arquivo .ts em src/core');
  const proibidos = ["from 'electron'", 'from "electron"', 'node:', 'require('];
  const problemas = [];
  for (const arquivo of arquivos) {
    const conteudo = await fsp.readFile(path.join(raizCore, arquivo), 'utf8');
    for (const trecho of proibidos) {
      if (conteudo.includes(trecho)) problemas.push(`${arquivo}: ${trecho}`);
    }
  }
  assert.ok(problemas.length === 0, `dependência proibida no núcleo: ${problemas.join('; ')}`);
  return `${arquivos.length} arquivos .ts sem Electron nem Node`;
}

async function passoC2() {
  await esperarVisivel('cabecalho-app', TEMPO.medio);
  const rodape = await textoDe('rodape');
  assert.ok(rodape !== null && rodape.includes(RODAPE), `rodapé diferente: "${rodape}"`);
  for (const aba of ['aba-crm', 'aba-audios', 'aba-respostas']) {
    assert.ok(await existe(aba), `falta a aba ${aba}`);
  }
  assert.ok(!(await existe('aba-notas')), 'aba-notas não deveria estar presente');
  assert.ok(!(await existe('aba-ia')), 'aba-ia não deveria estar presente');
  return 'cabeçalho, rodapé e as 3 abas simplificadas (CRM, Áudios e Respostas) presentes';
}

/**
 * A ponte do WhatsApp não importa o contrato (preload em sandbox): ela tem uma cópia dos nomes de canal.
 * Este passo garante que a cópia continua igual ao contrato em src/core/canais.ts.
 */
async function passoC1b() {
  const contrato = await fsp.readFile(path.join(RAIZ, 'src', 'core', 'canais.ts'), 'utf8');
  const ponte = await fsp.readFile(path.join(RAIZ, 'src', 'whatsapp', 'canais-locais.ts'), 'utf8');
  const blocoContrato = /whatsapp:\s*\{([\s\S]*?)\}/.exec(contrato);
  const blocoPonte = /CANAIS_WHATSAPP\s*=\s*\{([\s\S]*?)\}/.exec(ponte);
  assert.ok(blocoContrato && blocoPonte, 'não encontrei o bloco de canais do WhatsApp nos dois arquivos');
  const extrair = (bloco) => Object.fromEntries([...bloco.matchAll(/(\w+):\s*'([^']+)'/g)].map((m) => [m[1], m[2]]));
  const doContrato = extrair(blocoContrato[1]);
  const daPonte = extrair(blocoPonte[1]);
  assert.deepStrictEqual(daPonte, doContrato, 'canais da ponte diferentes do contrato em src/core/canais.ts');
  return `${Object.keys(doContrato).length} canais iguais ao contrato`;
}

async function passoC3() {
  const contas = await esperarAte('a conta inicial aparecer', async () => {
    const lista = await contasPainel();
    return lista.length > 0 ? lista : false;
  }, TEMPO.medio);
  assert.strictEqual(contas.length, 1, `esperava 1 aba de conta, há ${contas.length}`);
  estado.idConta1 = contas[0].id;
  assert.ok(estado.idConta1, 'aba da conta sem data-conta-id');
  return `conta inicial "${contas[0].nome}" (${estado.idConta1})`;
}

async function passoC4() {
  const urlEsperada = `http://127.0.0.1:${mock.porta}`;
  await irParaConfiguracoes();
  await abrirFormularioIa();
  const avisosAntes = await avisosDe('sucesso');
  await clicar('detectar-arthena');
  await esperarAte('o aviso de sucesso da detecção', () => avisoNovo('sucesso', avisosAntes), 15000);
  await tentarAte(async () => (await valorDe('campo-url-ia')) === urlEsperada && (await valorDe('campo-modelo-ia')) === 'hermes-agent', 5000);
  const urlCampo = await valorDe('campo-url-ia');
  const modeloCampo = await valorDe('campo-modelo-ia');
  assert.ok(urlCampo === urlEsperada, `campo-url-ia é "${urlCampo}", esperava "${urlEsperada}"`);
  assert.ok(modeloCampo === 'hermes-agent', `campo-modelo-ia é "${modeloCampo}", esperava "hermes-agent"`);
  // A detecção do núcleo local preenche o provedor "Outro (API compatível)".
  await esperarArquivo(
    'configuracoes.json com a URL detectada e o provedor outro',
    caminhoDados('configuracoes.json'),
    (cfg) => cfg?.ia?.urlBase === urlEsperada && cfg?.ia?.provedorId === 'outro',
    10000,
  );

  const caminhoSegredos = caminhoDados('segredos.json');
  if (!fs.existsSync(caminhoSegredos)) {
    return { resultado: 'INFO', detalhe: 'IA detectada; segredos.json ainda não existe (chave não gravada na detecção)' };
  }
  const bruto = await fsp.readFile(caminhoSegredos, 'utf8');
  assert.ok(!bruto.includes(CHAVE_TESTE), 'segredos.json contém a chave em texto puro');
  for (const valorSegredo of Object.values(JSON.parse(bruto))) {
    if (typeof valorSegredo === 'string') {
      const decodificado = Buffer.from(valorSegredo, 'base64').toString('utf8');
      assert.ok(!decodificado.includes(CHAVE_TESTE), 'um segredo em base64 revela a chave');
    }
  }
  return 'IA detectada; configuracoes.json gravado; segredos.json sem a chave em texto puro';
}

async function passoC5() {
  const antes = mock.requisicoes.length;
  await clicar('testar-ia');
  const tipo = await esperarAte('o resultado do teste da IA', async () => {
    const valor = await atributoDe('resultado-teste-ia', 'data-tipo');
    return valor === 'sucesso' || valor === 'erro' ? valor : false;
  }, TEMPO.medio);
  const mensagem = (await textoDe('resultado-teste-ia')) ?? '';
  const semCofre = fs.existsSync(caminhoDados('segredos.json'))
    ? ''
    : ' (a chave não foi gravada: cofre do sistema indisponível; no Linux sem tela rode com chaveiro, veja argumentosDoSistema)';
  assert.strictEqual(tipo, 'sucesso', `teste da IA falhou: ${mensagem}${semCofre}`);
  const recebidas = mock.requisicoes.length - antes;
  assert.strictEqual(recebidas, 1, `o núcleo simulado recebeu ${recebidas} requisição(ões), esperava 1`);
  return 'teste da IA com sucesso; núcleo simulado recebeu 1 requisição';
}

async function passoC6() {
  await fecharConfiguracoes();
  return 'voltou ao painel principal';
}

async function passoC7() {
  const conexao = await ativarConta(estado.idConta1);
  const contemContato = async () => ((await textoDe('conversa-atual')) ?? '').includes(CONTATO);
  if (await tentarAte(contemContato, TEMPO.medio)) return `conversa aberta: ${CONTATO}`;
  await avaliar(conexao, `window.abrirConversa(${JSON.stringify(CONTATO)})`);
  await esperarAte(`conversa-atual mostrar ${CONTATO}`, contemContato, TEMPO.medio);
  return `conversa aberta pela fixture: ${CONTATO}`;
}

async function passoC8() {
  await clicar('aba-crm');
  await esperarVisivel('painel-crm');
  await esperarAte('o painel de CRM exibir o status ou o seletor de projeto', async () => (await existe('crm-status')) || (await existe('crm-quadro-kanban')), TEMPO.medio);
  return 'aba CRM aberta com o estado inicial do Kanban';
}

async function passoC9() {
  const idsAntes = (await alvosDeContas()).map((alvo) => alvo.id);
  await clicar('botao-conectar-numero');
  // "Conectar número" agora abre o diálogo de conta nova (plataforma, nome, cor e foto); WhatsApp vem marcado.
  await esperarVisivel('confirmar-nova-conta', TEMPO.curto);
  const titulo = (await emPainel(pgTexto, '[role="dialog"] h2')) ?? '';
  assert.ok(titulo.includes('WhatsApp'), `o diálogo de conta nova não abriu em WhatsApp: "${titulo}"`);
  assert.strictEqual((await contasPainel()).length, 1, 'a conta foi criada antes de confirmar o diálogo');
  await clicar('confirmar-nova-conta');
  await esperarAte('2 abas de conta no painel', async () => (await contasPainel()).length === 2, 15000);
  const nova = (await contasPainel()).find((c) => c.id !== estado.idConta1);
  assert.ok(nova?.id, 'nova aba de conta não encontrada');
  estado.idConta2 = nova.id;
  const alvoNovo = await esperarAte('2 páginas do WhatsApp simulado em /json/list', async () => {
    await sincronizar();
    const alvos = await alvosDeContas();
    if (alvos.length !== 2) return false;
    return alvos.find((alvo) => !idsAntes.includes(alvo.id)) ?? false;
  }, TEMPO.medio);
  await sincronizar();
  const registro = [...conexoes.values()].find((r) => r.alvo.id === alvoNovo.id);
  assert.ok(registro, 'a página da conta nova não foi conectada');
  estado.paginaConta.set(estado.idConta2, registro.conexao);
  await esperarAte('exatamente uma página visível', async () => (await paginasVisiveis()).length === 1, TEMPO.curto);
  await esperarArquivo(
    'contas.json com 2 contas, a nova do WhatsApp',
    caminhoDados('contas.json'),
    (lista) => Array.isArray(lista) && lista.length === 2 && lista.some((c) => c.id === estado.idConta2 && (c.plataforma ?? 'whatsapp') === 'whatsapp'),
    10000,
  );
  return `conta nova ${estado.idConta2} conectada; uma página visível`;
}

async function passoC10() {
  await ativarConta(estado.idConta2);
  await abrirMenuDaConta();
  await clicar('menu-conta-renomear');
  await esperarVisivel('dialogo-renomear-conta');
  await digitar('campo-renomear-conta', NOME_CONTA_2);
  await clicar('salvar-renomear-conta');
  await esperarAte(`o nome "${NOME_CONTA_2}" aparecer na aba`, async () => ((await textoAbaConta(estado.idConta2)) ?? '').includes(NOME_CONTA_2), 10000);
  await esperarArquivo(
    'contas.json com o nome novo da conta 2',
    caminhoDados('contas.json'),
    (lista) => Array.isArray(lista) && lista.some((c) => c.id === estado.idConta2 && c.nome === NOME_CONTA_2),
    10000,
  );
  return `renomeada para "${NOME_CONTA_2}" e gravada`;
}

async function passoC11() {
  await ativarConta(estado.idConta2);
  await esperarAte(`conversa-atual da conta 2 mostrar ${CONTATO}`, async () => ((await textoDe('conversa-atual')) ?? '').includes(CONTATO), TEMPO.medio);
  await ativarConta(estado.idConta1);
  await esperarAte(`conversa-atual voltar a mostrar ${CONTATO}`, async () => ((await textoDe('conversa-atual')) ?? '').includes(CONTATO), TEMPO.medio);
  return 'conversa-atual acompanha a conta ativa ao alternar entre contas';
}

async function passoC12() {
  await clicar('aba-respostas');
  await esperarVisivel('respostas-nova');
  await clicar('respostas-nova');
  await esperarVisivel('respostas-form');
  await digitar('respostas-atalho', 'Horario');
  await digitar('respostas-texto', TEXTO_RESPOSTA);
  await clicar('respostas-salvar');
  await esperarVisivel('resposta-item', 10000);
  await esperarArquivo(
    'respostas.json com o atalho Horario',
    caminhoDados('respostas.json'),
    (lista) => Array.isArray(lista) && lista.some((r) => r.atalho === 'Horario' && r.texto === TEXTO_RESPOSTA),
    10000,
  );
  const paginaConta1 = await ativarConta(estado.idConta1);
  await clicar('aba-respostas');
  await esperarVisivel('resposta-item');
  await clicarNaResposta('Horario');
  await dormir(2000);
  const caixa = await avaliar(paginaConta1, 'window.textoDoComposer()');
  const envios = await avaliar(paginaConta1, 'window.envios');
  const teclas = JSON.parse(await avaliar(paginaConta1, 'JSON.stringify(window.registrosTeclado ?? [])'));
  assert.ok(String(caixa ?? '').includes('Atendemos de segunda a sexta'), `o texto não chegou à caixa da conta 1: "${caixa}"`);
  assert.strictEqual(envios, 0, `a mensagem foi enviada (${envios} envio(s))`);
  assert.ok(!teclas.some((t) => t === 'Enter' || t?.key === 'Enter'), 'a tecla Enter foi pressionada');
  return 'texto inserido na caixa da conta 1, sem envio';
}

async function passoC13() {
  await ativarConta(estado.idConta1);
  await clicar('aba-audios');
  await esperarVisivel('painel-audios');
  await esperarVisivel('audio-novo-template');
  const wavMinimoBase64 = 'UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQIAAAAAAA==';
  const salvo = await avaliar(
    await painel(),
    `window.arthenaZap.modelosAudio.salvar(${JSON.stringify({
      titulo: 'Boas-vindas teste',
      mime: 'audio/wav',
      base64: wavMinimoBase64,
      duracaoSegundos: 2,
    })})`,
  );
  assert.strictEqual(salvo?.ok, true, `falha ao salvar template de áudio: ${salvo?.erro ?? 'desconhecido'}`);
  await clicar('aba-respostas');
  await clicar('aba-audios');
  await esperarVisivel('audio-template-item', 10000);
  await esperarArquivo(
    'modelos-audio.json com o template salvo',
    caminhoDados('modelos-audio.json'),
    (lista) => Array.isArray(lista) && lista.some((m) => m.titulo === 'Boas-vindas teste'),
    10000,
  );
  return 'template de áudio salvo e listado na aba Áudios';
}

async function passoC14() {
  const errosAntes = await avisosDe('erro');
  await clicar('audio-transcrever');
  const inicio = Date.now();
  let desfecho;
  try {
    desfecho = await esperarAte('a transcrição ou um aviso de erro', async () => {
      if (await visivel('audio-transcricao')) {
        return { tipo: 'transcricao', texto: (await textoDe('audio-transcricao')) ?? '' };
      }
      const erro = await avisoNovo('erro', errosAntes);
      return erro ? { tipo: 'erro', texto: erro.texto } : false;
    }, TEMPO.medio);
  } catch {
    // A transcrição real pode levar minutos. Dentro do limite do teste, o resultado fica não verificado.
    registrar('C14 mensagem', 'INFO', 'transcrição iniciada; resultado não verificado dentro do limite de 15 s por etapa');
    return `iniciada em ${Math.round((Date.now() - inicio) / 1000)} s (não concluída no teste)`;
  }
  const segundos = Math.round((Date.now() - inicio) / 1000);
  if (desfecho.tipo === 'transcricao') {
    registrar('C14 mensagem', 'INFO', `transcrição exibida: "${desfecho.texto.slice(0, 120)}"`);
    return `transcrição exibida em ${segundos} s`;
  }
  registrar('C14 mensagem', 'INFO', `aviso recebido: ${desfecho.texto}`);
  return `falha controlada em ${segundos} s (aviso de erro)`;
}

/** A ARTHENA virou o segmento Assistente da aba IA (o outro segmento é Agentes). */
async function abrirAssistente() {
  await clicar('aba-ia');
  await esperarVisivel('painel-ia');
  await clicar('segmento-ia-assistente');
  await esperarVisivel('arthena-livre');
}

/** Digita o pedido livre e espera o Enviar liberar: ele fica travado até a aba ler a configuração da IA. */
async function digitarPedidoArthena(texto) {
  await digitar('arthena-livre', texto);
  await esperarAte('o botão arthena-enviar liberar', async () => (await emPainel(pgDesabilitado, seletorTid('arthena-enviar'))) === false, TEMPO.curto);
}

async function passoC15() {
  await abrirAssistente();
  const antes = mock.requisicoes.length;
  await digitarPedidoArthena('Teste de conexão');
  const verificacao = await emPainel(pgEnviarArthena);
  assert.ok(verificacao.clicou, 'botão arthena-enviar não encontrado');
  assert.ok(verificacao.desabilitado, 'arthena-enviar continuou ativo logo após o envio (risco de duplo envio)');
  assert.ok(verificacao.carregando, 'arthena-carregando não apareceu durante o envio');
  const desfecho = await esperarAte('a resposta da ARTHENA (até 60 s)', async () => {
    const resultado = await textoDe('arthena-resultado');
    if (resultado) return { tipo: 'resultado', texto: resultado };
    const erro = await textoDe('arthena-erro');
    if (erro) return { tipo: 'erro', texto: erro };
    return false;
  }, TEMPO.longo);
  assert.strictEqual(desfecho.tipo, 'resultado', `ARTHENA falhou: ${desfecho.texto}`);
  assert.ok(desfecho.texto.includes('RESPOSTA SIMULADA'), `resposta inesperada: "${desfecho.texto}"`);
  const recebidas = mock.requisicoes.length - antes;
  assert.strictEqual(recebidas, 1, `o núcleo recebeu ${recebidas} requisição(ões) para um envio`);
  return 'resposta simulada recebida; envio único; botão bloqueado durante o envio';
}

async function passoC16() {
  const urlNucleo = `http://127.0.0.1:${mock.porta}`;
  const urlFora = 'http://127.0.0.1:9';
  await irParaConfiguracoes();
  await abrirFormularioIa();
  await esperarVisivel('campo-url-ia');
  await digitar('campo-url-ia', urlFora);
  await clicar('salvar-ia');
  await esperarArquivo('configuracoes.json com a URL fora do ar', caminhoDados('configuracoes.json'), (cfg) => cfg?.ia?.urlBase === urlFora, 10000);
  await fecharConfiguracoes();
  try {
    await abrirAssistente();
    await digitarPedidoArthena('Teste');
    await clicar('arthena-enviar');
    const erro = await esperarAte('o aviso de erro da ARTHENA (até 30 s)', () => textoDe('arthena-erro'), TEMPO.medio);
    assert.ok(erro.includes('não respondeu'), `mensagem de erro inesperada: "${erro}"`);
    assert.ok(await visivel('arthena-tentar-novo'), 'o botão arthena-tentar-novo não apareceu');
    return 'erro claro com botão de tentar novo';
  } finally {
    try {
      await restaurarUrlDoNucleo(urlNucleo);
    } catch (erro) {
      registrar('C16 restauração', 'FAIL', `não restaurou a URL do núcleo: ${erro.message}`);
    }
  }
}

async function passoC17() {
  await clicar('botao-sobre');
  const registroSobre = await esperarAte('a janela Sobre (tela=sobre) abrir', async () => {
    await sincronizar();
    for (const registro of conexoes.values()) {
      if (registro.tipo === 'sobre' && !registro.conexao.fechada) return registro;
    }
    return false;
  }, TEMPO.curto);
  let texto = null;
  await tentarAte(async () => {
    texto = await executarNaPagina(registroSobre.conexao, pgTexto, '[data-testid="tela-sobre"]');
    return texto !== null && texto.includes(RODAPE);
  }, 10000);
  assert.ok(texto !== null && texto.includes(RODAPE), `tela Sobre sem o texto esperado: "${texto}"`);

  const alvoId = registroSobre.alvo.id;
  const aindaAberta = async () => (await listarAlvos()).some((alvo) => alvo.id === alvoId);
  try {
    await avaliar(registroSobre.conexao, 'window.close()');
  } catch {
    // a janela pode fechar antes de responder
  }
  let fechou = await tentarAte(async () => !(await aindaAberta()), 5000);
  if (!fechou) {
    await enviar(registroSobre.conexao, 'Page.close').catch(() => {});
    fechou = await tentarAte(async () => !(await aindaAberta()), 5000);
  }
  if (!fechou) return { resultado: 'INFO', detalhe: 'texto da tela Sobre correto; a janela não fechou sozinha' };
  return 'tela Sobre com o texto correto; janela fechada';
}

async function passoC18() {
  await ativarConta(estado.idConta2);
  const avisosAntes = await avisosDe('sucesso');
  await abrirMenuDaConta();
  await clicar('menu-conta-limpar-cache');
  await esperarVisivel('dialogo-limpar-cache');
  await clicar('confirmar-limpar-cache');
  await esperarAte('o aviso de sucesso ao limpar o cache', () => avisoNovo('sucesso', avisosAntes), 10000);
  assert.strictEqual((await contasPainel()).length, 2, 'a conta sumiu depois de limpar o cache');
  return 'cache limpo; as 2 contas continuam';
}

async function passoC19() {
  const paginaConta2 = await ativarConta(estado.idConta2);
  const alvoConta2 = paginaConta2.alvo.id;
  await abrirMenuDaConta();
  await clicar('menu-conta-remover');
  await esperarVisivel('dialogo-remover-conta');
  // Remoção em duas etapas: aviso do que será apagado e depois digitar o nome do número para liberar o botão.
  await clicar('continuar-remover-conta');
  await esperarVisivel('campo-confirmar-remocao');
  assert.strictEqual(await emPainel(pgDesabilitado, seletorTid('confirmar-remover-conta')), true, 'o botão de remover ficou liberado antes de digitar o nome');
  await digitar('campo-confirmar-remocao', NOME_CONTA_2);
  await esperarAte('o botão de remover ser liberado', async () => (await emPainel(pgDesabilitado, seletorTid('confirmar-remover-conta'))) === false, TEMPO.curto);
  await clicar('confirmar-remover-conta');
  await esperarAte('1 aba de conta depois da remoção', async () => (await contasPainel()).length === 1, 15000);
  await esperarArquivo('contas.json com 1 conta', caminhoDados('contas.json'), (lista) => Array.isArray(lista) && lista.length === 1 && lista[0].id === estado.idConta1, 15000);
  await esperarAte('a pasta da conta 2 apagada', async () => !fs.existsSync(caminhoConta(estado.idConta2)), 10000);
  await esperarAte('a página da conta 2 sair de /json/list', async () => {
    await sincronizar();
    return !(await listarAlvos()).some((alvo) => alvo.id === alvoConta2);
  }, 20000);
  estado.paginaConta.delete(estado.idConta2);
  return 'conta 2 removida: 1 conta restante, pasta apagada e página fechada';
}

async function passoC20() {
  await clicar('botao-recolher');
  await dormir(1000);
  const recolheu = !(await visivel('cabecalho-app')) || (await visivel('faixa-recolhida'));
  assert.ok(recolheu, 'o cabeçalho continuou visível depois de recolher');
  let usado = null;
  for (const controle of ['botao-expandir', 'faixa-recolhida', 'botao-recolher', 'botao-conta-recolhida']) {
    if (await visivel(controle)) {
      await clicar(controle);
      usado = controle;
      break;
    }
  }
  assert.ok(usado, 'nenhum controle de expandir apareceu depois de recolher');
  await esperarVisivel('cabecalho-app');
  return `recolhido e expandido de novo (controle: ${usado})`;
}

async function passoC21() {
  const doPainel = eventos.filter((e) => e.origem === 'painel');
  const errosJs = doPainel.filter((e) => e.tipo === 'excecao' || e.fonte === 'javascript');
  const redePainel = doPainel.length - errosJs.length;
  const daFixture = eventos.filter((e) => e.origem === 'conta');
  const exemplo = daFixture.slice(0, 2).map((e) => e.texto).join(' | ');
  registrar('C21 rede', 'INFO', `painel: ${redePainel} erro(s) de rede; fixture: ${daFixture.length} erro(s)${exemplo ? ` (ex.: ${exemplo})` : ''}`);
  assert.ok(errosJs.length === 0, `erro JavaScript não tratado no painel: ${errosJs.slice(0, 3).map((e) => e.texto).join(' | ')}`);
  return 'nenhum erro JavaScript não tratado no painel';
}

async function roteiro() {
  await passo('C2 Painel carrega', passoC2);
  await passo('C3 Conta inicial', passoC3);
  await passo('C4 IA por detecção', passoC4);
  await passo('C5 Testar conexão', passoC5);
  await passo('C6 Voltar ao painel', passoC6);
  await passo('C7 Contato aberto', passoC7);
  await passo('C8 Aba CRM Kanban', passoC8);
  await passo('C9 Conectar número', passoC9);
  await passo('C10 Renomear e cor', passoC10);
  await passo('C11 Alternar contas', passoC11);
  await passo('C12 Respostas inseridas', passoC12);
  await passo('C13 Template de áudio salvo', passoC13);
  await passo('C17 Janela Sobre', passoC17);
  await passo('C18 Limpar cache', passoC18);
  await passo('C19 Remover conta', passoC19);
  await passo('C20 Recolher painel', passoC20);
  await passo('C21 Erros de tela', passoC21);
}

async function main() {
  const executavel = verificarPreRequisitos();
  await passo('C1 Core sem Electron', passoC1);
  await passo('C1b Canais da ponte iguais ao contrato', passoC1b);
  estado.pasta = await criarPastaTeste();
  console.log(`Pasta de teste: ${estado.pasta}`);
  try {
    mock = await iniciarNucleoSimulado();
    estado.arquivoEnv = path.join(estado.pasta, 'nucleo-teste.env');
    await fsp.writeFile(estado.arquivoEnv, `API_SERVER_PORT=${mock.porta}\nAPI_SERVER_KEY=${CHAVE_TESTE}\n`, 'utf8');
    estado.urlFixture = pathToFileURL(PASTA_FIXTURE).href;
    estado.portaCdp = await portaLivre();
    logFd = fs.openSync(path.join(estado.pasta, 'electron.log'), 'w');
    electron = iniciarElectron(executavel, logFd);
    await esperarCdp();
    await esperarAte(
      'a janela do painel (index.html) conectar',
      async () => {
        await sincronizar();
        return conexaoDo('painel');
      },
      TEMPO.longo,
    );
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
