/**
 * Teste E2E do Arthena Hub contra o app real compilado (out/main/index.js).
 * Sobe o Electron com depuração remota (CDP), conecta no painel, nas contas do WhatsApp
 * simuladas (fixture) e na janela Sobre, e exercita a interface e os arquivos em disco
 * numa pasta de teste nova (tests/e2e/.tmp). O CRM fala com um Nexus simulado (servidor MCP local com leads de
 * exemplo) e a pasta pessoal aponta para a pasta de teste: nunca usa dados reais nem o .claude.json deste computador.
 * E2E_DEPURAR_NEXUS=1 imprime no fim as chamadas que o Nexus simulado recebeu.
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
const TOKEN_TESTE = 'token-de-teste-local';
const CONTATO = 'Maria Teste';
const NOME_CONTA_2 = 'WhatsApp Business Teste';
const TEXTO_RESPOSTA = 'Atendemos de segunda a sexta, das 9h às 18h.';
// Produto renomeado para Arthena Hub (commit ee64073): rodapé, tela Sobre e Configurações usam o nome novo.
const RODAPE = 'Arthena Hub, por JM Ads (@jorgemaster.ads)';
const REGEX_AUDIO = /^\d{4}-\d{2}-\d{2}_\d{6}\.ogg$/;
// Limites do teste: cada etapa tem 15 s (o C14 tem 80 s, por causa do limite do Nexus) e o teste inteiro tem 210 s.
const LIMITE_TOTAL_MS = 210000;
const LIMITE_ETAPA_MS = 15000;
const TEMPO = { curto: 5000, medio: 10000, longo: 15000 };
// Abrir o Electron pode passar de 15 s com o computador ocupado: a abertura tem prazo próprio.
const TEMPO_ABERTURA = 30000;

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

/** Roda uma etapa com limite de tempo (padrão: LIMITE_ETAPA_MS). */
async function passo(check, fn, limiteMs = LIMITE_ETAPA_MS) {
  console.log(`> ${check}`);
  try {
    const retorno = await comLimite(Promise.resolve().then(fn), limiteMs, check);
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
  await fsp.mkdir(path.join(pasta, 'casa'), { recursive: true });
  return pasta;
}

// ---------- Nexus simulado (servidor MCP local, só dados de exemplo) ----------

/** Ferramentas que escrevem no Nexus. Arrastar dentro da etapa não pode chamar nenhuma delas. */
const ESCRITAS_NEXUS = ['update_lead', 'create_lead', 'tag_lead', 'untag_lead', 'add_note', 'delete_note', 'create_tag'];

function iniciarNexusSimulado() {
  const pedidos = []; // { metodo, ferramenta, argumentos, autorizado }
  const etapas = [
    { id: 'S1', name: 'Novo', position: 1 },
    { id: 'S2', name: 'Proposta', position: 2 },
  ];
  const leads = [
    { id: 'L1', name: 'Lead Exemplo Um', phone: '5500900000001', stage_id: 'S1', stage_name: 'Novo', tags: [] },
    { id: 'L2', name: 'Lead Exemplo Dois', phone: '5500900000002', stage_id: 'S1', stage_name: 'Novo', tags: [] },
    { id: 'L3', name: 'Lead Exemplo Três', phone: '5500900000003', stage_id: 'S1', stage_name: 'Novo', tags: [] },
  ];
  const ferramentas = {
    list_projects: () => ({ projects: [{ id: 'P1', name: 'Projeto Exemplo' }] }),
    get_lead_pipeline: () => ({ stages: etapas }),
    search_leads: (args) => {
      // Com texto, filtra como o Nexus: pelo nome ou pelos dígitos do telefone.
      const texto = String(args.text ?? '').trim();
      const digitos = texto.replace(/D/g, '');
      const achados = texto === ''
        ? leads
        : leads.filter((lead) => lead.name.toLowerCase().includes(texto.toLowerCase()) || (digitos.length >= 4 && lead.phone.includes(digitos)));
      return { leads: achados, total: achados.length };
    },
    create_lead: (args) => {
      const etapa = etapas.find((item) => item.id === args.stage_id) ?? etapas[0];
      const lead = { id: `N${leads.length + 1}`, name: String(args.name ?? ''), phone: String(args.phone ?? ''), stage_id: etapa.id, stage_name: etapa.name, tags: [] };
      leads.push(lead);
      return { lead: { ...lead, project_id: 'P1' } };
    },
    get_lead: (args) => {
      const lead = leads.find((item) => item.id === args.lead_id) ?? leads[0];
      return { lead: { ...lead, project_id: 'P1' }, tags: [] };
    },
    update_lead: (args) => {
      const lead = leads.find((item) => item.id === args.lead_id);
      const etapa = etapas.find((item) => item.id === args.stage_id);
      if (lead && etapa) Object.assign(lead, { stage_id: etapa.id, stage_name: etapa.name });
      return { lead: lead ?? null };
    },
    list_tags: () => ({ tags: [] }),
    list_notes: () => ({ notes: [] }),
  };
  const nomes = [...new Set([...Object.keys(ferramentas), ...ESCRITAS_NEXUS, 'get_lead', 'list_notes', 'list_tags'])];
  const servidor = http.createServer((req, res) => {
    const partes = [];
    req.on('data', (parte) => partes.push(parte));
    req.on('end', () => {
      const responder = (status, corpo) => {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(corpo));
      };
      if (req.method !== 'POST') {
        responder(405, { error: 'só POST' });
        return;
      }
      let corpo = {};
      try {
        corpo = JSON.parse(Buffer.concat(partes).toString('utf8') || '{}');
      } catch {
        responder(400, { error: 'JSON inválido' });
        return;
      }
      const autorizado = req.headers.authorization === `Bearer ${TOKEN_TESTE}`;
      pedidos.push({ quando: Date.now(), metodo: corpo.method, ferramenta: corpo.params?.name ?? null, argumentos: corpo.params?.arguments ?? null, autorizado });
      if (!autorizado) {
        responder(401, { error: 'Invalid or revoked API key' });
        return;
      }
      if (corpo.method === 'initialize') {
        responder(200, { jsonrpc: '2.0', id: corpo.id, result: { protocolVersion: '2024-11-05', serverInfo: { name: 'Nexus simulado' }, capabilities: {} } });
        return;
      }
      if (corpo.id === undefined) {
        res.writeHead(202);
        res.end();
        return;
      }
      if (corpo.method === 'tools/list') {
        responder(200, { jsonrpc: '2.0', id: corpo.id, result: { tools: nomes.map((name) => ({ name, description: '' })) } });
        return;
      }
      const ferramenta = ferramentas[corpo.params?.name ?? ''];
      const valor = corpo.method === 'tools/call' ? (ferramenta ? ferramenta(corpo.params?.arguments ?? {}) : {}) : null;
      if (valor === null) {
        responder(200, { jsonrpc: '2.0', id: corpo.id, error: { code: -32601, message: 'Method not found' } });
        return;
      }
      responder(200, { jsonrpc: '2.0', id: corpo.id, result: { content: [{ type: 'text', text: JSON.stringify(valor) }] } });
    });
  });
  return new Promise((resolver, rejeitar) => {
    servidor.once('error', rejeitar);
    servidor.listen(0, '127.0.0.1', () => resolver({ servidor, porta: servidor.address().port, pedidos }));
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
      // Conta do Instagram abre a página de teste, nunca o instagram.com.
      ARTHENA_INSTA_URL: pathToFileURL(path.join(RAIZ, 'tests', 'e2e', 'fixtures', 'instagram-simulado.html')).href,
      // Pasta pessoal falsa: a conexão automática do CRM não acha o .claude.json real deste computador.
      USERPROFILE: path.join(estado.pasta, 'casa'),
      HOME: path.join(estado.pasta, 'casa'),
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
  }, TEMPO_ABERTURA);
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
  // O CRM é um card de Integrações: o formulário abre num diálogo pelo botão Conectar do card.
  await esperarVisivel('integracoes-conectar-crm', TEMPO.medio);
}

/** Volta das Configurações ao painel principal, fechando antes qualquer diálogo aberto. */
async function fecharConfiguracoes() {
  if (await visivel('salvar-crm')) {
    await emPainel(pgTeclaEsc);
    await esperarAte('o diálogo do CRM fechar', async () => !(await visivel('salvar-crm')), TEMPO.curto);
  }
  await clicar('botao-voltar-config');
  await esperarVisivel('cabecalho-app');
}

// ---------- Funções que rodam dentro das páginas (serializadas com toString) ----------

// Clica no botão visível com este texto dentro do escopo (ex.: um diálogo). Devolve false se não achou.
function pgClicarBotaoComTexto(escopo, texto) {
  const botoes = Array.from(document.querySelectorAll(escopo)).flatMap((caixa) => Array.from(caixa.querySelectorAll('button')));
  const botao = botoes.find((b) => (b.textContent || '').replace(/\s+/g, ' ').trim() === texto && b.offsetWidth > 0);
  if (!botao) return false;
  botao.click();
  return true;
}

// Ids dos cards visíveis do Kanban, na ordem da tela.
function pgIdsDosCards() {
  return Array.from(document.querySelectorAll('[data-testid="crm-card-lead"]')).map((cartao) => cartao.getAttribute('data-lead-id'));
}

// Arrasta o card (eventos de arrastar do navegador) e solta abaixo do último card da etapa.
function pgArrastarParaOFim(leadId) {
  const cartao = document.querySelector(`[data-testid="crm-card-lead"][data-lead-id="${leadId}"]`);
  const lista = document.querySelector('[data-testid="crm-lista-etapa"]');
  if (!cartao || !lista) return false;
  const dados = new DataTransfer();
  const caixa = lista.getBoundingClientRect();
  const x = caixa.left + caixa.width / 2;
  const y = caixa.bottom - 2;
  cartao.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dados }));
  lista.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dados, clientX: x, clientY: y }));
  lista.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dados, clientX: x, clientY: y }));
  cartao.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dados }));
  return true;
}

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
  await irParaConfiguracoes();
  await clicar('integracoes-conectar-crm');
  await esperarVisivel('salvar-crm', TEMPO.medio);
  // A conexão automática procura o .claude.json na pasta pessoal; o teste aponta a pasta pessoal para a pasta de teste.
  await esperarAte('a conexão automática terminar', async () => !((await textoDe('crm-estado-conexao')) ?? '').startsWith('Conectando'), TEMPO.medio);
  if (!(await visivel('campo-url-crm'))) await clicar('crm-ajustes-avancados');
  await esperarVisivel('campo-url-crm');
  await clicar('crm-abrir-mapeamento');
  await esperarVisivel('crm-restaurar-nexus');
  await clicar('crm-restaurar-nexus');
  await clicar('crm-mapeamento-voltar');
  await esperarVisivel('campo-url-crm');
  await digitar('campo-url-crm', `http://127.0.0.1:${mock.porta}/api/mcp`);
  await digitar('campo-bearer-crm', TOKEN_TESTE);
  // A tela guarda o texto digitado no próximo desenho: clicar no mesmo instante salvaria o formulário antigo.
  await new Promise((resolver) => setTimeout(resolver, 300));
  const antes = await avisosDe('sucesso');
  await clicar('salvar-crm');
  const errosAntes = await avisosDe('erro');
  const aviso = await esperarAte('o aviso depois de salvar o CRM', async () => (await avisoNovo('sucesso', antes)) || (await avisoNovo('erro', errosAntes)), TEMPO.medio).catch(async (erro) => {
    const toasts = await emPainel(pgTextos, '[data-sonner-toast]');
    const motivo = await textoDe('crm-motivo-salvar');
    const url = await valorDe('campo-url-crm');
    throw new Error(`${erro.message} Toasts: ${JSON.stringify(toasts)}; motivo: ${motivo}; url: ${url}; form aberto: ${await visivel('salvar-crm')}`);
  });
  assert.ok(!(await avisoNovo('erro', errosAntes)), `salvar o CRM mostrou erro: ${aviso?.texto ?? ''}`);
  await esperarArquivo(
    'crm.json com o endereço do Nexus simulado',
    caminhoDados(path.join('integracoes', 'crm.json')),
    (cfg) => typeof cfg?.urlMcp === 'string' && cfg.urlMcp.includes(`127.0.0.1:${mock.porta}`),
    TEMPO.curto,
  );
  const segredos = await fsp.readFile(caminhoDados('segredos.json'), 'utf8').catch(() => '');
  assert.ok(!segredos.includes(TOKEN_TESTE), 'segredos.json tem o token em texto puro');
  assert.ok(mock.pedidos.some((p) => p.metodo === 'tools/list'), 'o app não listou as ferramentas do Nexus simulado');
  await fecharConfiguracoes();
  return 'CRM ligado ao Nexus simulado; token fora do arquivo em texto puro';
}

async function passoC6() {
  // O C4 já volta ao painel ao terminar; aqui só confere (ou volta, se o C4 parou nas Configurações).
  if (await visivel('tela-configuracoes')) await fecharConfiguracoes();
  await esperarVisivel('cabecalho-app');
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
  // Sem projeto no número, a aba pede para escolher. O diálogo lista os projetos do Nexus simulado.
  await esperarVisivel('crm-escolher-projeto', TEMPO.medio);
  await clicar('crm-escolher-projeto');
  await esperarVisivel('crm-projetos', TEMPO.medio);
  assert.ok(await emPainel(pgClicar, '#projeto-P1'), 'o projeto P1 não apareceu na lista');
  await clicar('crm-projeto-salvar');
  await esperarAte('os 3 cards da etapa Novo', async () => (await emPainel(pgIdsDosCards)).length === 3, TEMPO.medio);
  const ordemInicial = await emPainel(pgIdsDosCards);
  assert.deepStrictEqual(ordemInicial, ['L1', 'L2', 'L3'], `ordem inicial inesperada: ${ordemInicial.join(', ')}`);

  // Clicar no card abre o detalhe do lead, com o nome dele; Fechar volta ao quadro.
  assert.ok(await emPainel(pgClicar, '[data-testid="crm-card-lead"][data-lead-id="L2"]'), 'card L2 não encontrado');
  await esperarVisivel('crm-detalhe-lead', TEMPO.medio);
  const detalhe = (await textoDe('crm-detalhe-lead')) ?? '';
  assert.ok(detalhe.includes('Lead Exemplo Dois'), `o detalhe não mostra o lead clicado: "${detalhe.slice(0, 80)}"`);
  await clicar('crm-detalhe-fechar');
  await esperarAte('o detalhe fechar', async () => !(await visivel('crm-detalhe-lead')), TEMPO.curto);

  // Arrastar o primeiro card para o fim da etapa muda a ordem na tela e no arquivo de ordem, sem chamar o Nexus.
  const chamadasAntes = mock.pedidos.filter((p) => p.metodo === 'tools/call').length;
  assert.ok(await emPainel(pgArrastarParaOFim, 'L1'), 'não consegui arrastar o card L1');
  await esperarAte('L1 ir para o fim da etapa', async () => (await emPainel(pgIdsDosCards)).join(',') === 'L2,L3,L1', TEMPO.curto);
  await esperarArquivo(
    'crm-ordem.json com a ordem nova',
    caminhoDados(path.join('integracoes', 'crm-ordem.json')),
    (ordem) => JSON.stringify(ordem ?? {}).includes('"L2","L3","L1"'),
    TEMPO.curto,
  );
  const escritas = mock.pedidos.filter((p) => p.metodo === 'tools/call').slice(chamadasAntes).filter((p) => ESCRITAS_NEXUS.includes(p.ferramenta));
  assert.strictEqual(escritas.length, 0, `arrastar dentro da etapa escreveu no Nexus: ${escritas.map((p) => p.ferramenta).join(', ')}`);

  // A seta de avançar tira o L3 da etapa na hora (a tela não espera o Nexus) e pede a mudança ao Nexus.
  // O app faz no máximo 15 chamadas por minuto ao Nexus: depois de abrir o CRM e um card, a mudança pode esperar vaga.
  // Por isso a chegada do update_lead é conferida no passo C8b, mais adiante.
  assert.ok(await emPainel(pgClicar, '[data-lead-id="L3"] button[aria-label="Avançar para Proposta"]'), 'seta de avançar do L3 não encontrada');
  await esperarAte('o L3 sair da etapa Novo', async () => (await emPainel(pgIdsDosCards)).join(',') === 'L2,L1', TEMPO.curto);
  return 'projeto escolhido; 3 cards; clique abre o detalhe; arrastar reordena sem escrever no Nexus; seta tira o L3 da etapa';
}

/** A mudança de etapa pedida no C8 chega ao Nexus com a etapa certa, mesmo quando esperou vaga no limite por minuto. */
async function passoC8b() {
  const mover = await esperarAte('o Nexus simulado receber a mudança de etapa do L3', async () =>
    mock.pedidos.find((p) => p.ferramenta === 'update_lead' && p.argumentos?.lead_id === 'L3') ?? false, TEMPO.longo);
  assert.strictEqual(mover.argumentos.stage_id, 'S2', `etapa enviada: ${mover.argumentos.stage_id}`);
  return 'update_lead do L3 com a etapa Proposta (S2)';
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

/**
 * Extrair leads do grupo, ponta a ponta, num grupo simulado de 12 participantes ("Você", 8 contatos salvos sem número
 * e 3 números fictícios). Lista com rolagem que só desenha as linhas visíveis. No teste o CSV vai direto para
 * <pasta de teste>/Downloads (sem o diálogo do sistema). Depois leva os 3 números ao Kanban do Nexus simulado.
 */
async function passoC14() {
  const conexao = await ativarConta(estado.idConta1);
  const total = await avaliar(conexao, 'window.abrirGrupoComInfo(12, 3)');
  assert.strictEqual(total, 12, `o grupo simulado não abriu: ${total}`);
  await esperarAte('o botão Extrair leads do grupo liberar', async () => (await emPainel(pgDesabilitado, seletorTid('extrair-grupo-botao'))) === false, TEMPO.medio);
  await clicar('extrair-grupo-botao');
  await esperarVisivel('extrair-grupo-so-arquivo', TEMPO.longo);
  const hoje = new Date();
  const data = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
  const arquivo = path.join(estado.pasta, 'Downloads', `leads-Grupo Exemplo-${data}.csv`);
  const csv = await fsp.readFile(arquivo, 'utf8');
  const linhas = csv.replace(/^﻿/, '').split('\r\n').filter((linha) => linha !== '');
  assert.strictEqual(linhas[0], 'nome,telefone,grupo', `cabeçalho: ${linhas[0]}`);
  assert.strictEqual(linhas.length, 12, `esperava 11 participantes (sem "Você") no CSV, veio ${linhas.length - 1}`);
  assert.ok(!csv.includes('Você'), 'o CSV trouxe a linha "Você"');
  assert.ok(linhas.includes(',55 00 91111-0001,Grupo Exemplo'), 'o número +55 00 91111-0001 não veio no CSV');

  const criadosAntes = mock.pedidos.filter((p) => p.ferramenta === 'create_lead').length;
  await esperarAte('o botão Sim, adicionar liberar', async () => (await emPainel(pgDesabilitado, seletorTid('extrair-grupo-adicionar'))) === false, TEMPO.medio);
  await clicar('extrair-grupo-adicionar');
  await esperarVisivel('extrair-grupo-fechar', 75000).catch(async (erro) => {
    throw new Error(`${erro.message} Diálogo: ${((await textoDe('extrair-grupo-dialogo')) ?? '').slice(0, 200)}`);
  });
  const resumo = (await textoDe('extrair-grupo-dialogo')) ?? '';
  const criados = mock.pedidos.filter((p) => p.ferramenta === 'create_lead').slice(criadosAntes);
  assert.strictEqual(criados.length, 3, `create_lead chamado ${criados.length} vez(es). Resumo: ${resumo}`);
  assert.ok(criados.every((p) => p.argumentos?.stage_id === 'S1' && p.argumentos?.project_id === 'P1'), 'lead criado fora da etapa ou do projeto');
  await clicar('extrair-grupo-fechar');
  await esperarAte('o diálogo fechar', async () => !(await visivel('extrair-grupo-dialogo')), TEMPO.curto);
  return '11 participantes no CSV (sem "Você"); 3 números levados ao Kanban na etapa Novo';
}

/**
 * Aba Publicar de uma conta do Instagram (simulado: ARTHENA_INSTA_URL aponta para a página de teste). Sem arquivo,
 * Preparar e Agendar ficam travados; a contagem da legenda acompanha o texto; modelo salva, é usado e é excluído com
 * confirmação. O app nunca publica sozinho e aqui nem chega a abrir a tela de criar.
 */
async function passoC15() {
  const antes = (await contasPainel()).length;
  await clicar('botao-conectar-numero');
  await esperarVisivel('confirmar-nova-conta', TEMPO.curto);
  assert.ok(await emPainel(pgClicarBotaoComTexto, '[role="dialog"]', 'Instagram'), 'botão Instagram não encontrado no diálogo de conta nova');
  await new Promise((resolver) => setTimeout(resolver, 300));
  await clicar('confirmar-nova-conta');
  await esperarAte('a conta do Instagram aparecer', async () => (await contasPainel()).length === antes + 1, TEMPO.medio);
  await esperarVisivel('aba-publicar', TEMPO.medio);
  await clicar('aba-publicar');
  await esperarVisivel('painel-publicar', TEMPO.medio);
  await esperarAte('a aba Publicar terminar de carregar', async () => !(await visivel('publicar-tentar-novo')) && (await existe('publicar-secao-legenda')), TEMPO.curto);
  assert.ok(!(await visivel('publicar-tentar-novo')), `a aba Publicar abriu com erro: ${await textoDe('painel-publicar')}`);
  assert.strictEqual(await emPainel(pgDesabilitado, seletorTid('publicar-executar')), true, 'Preparar ficou liberado sem arquivo');

  const legenda = 'Legenda de teste #exemplo #teste';
  await digitar('publicar-legenda-campo', legenda);
  await esperarAte('a contagem da legenda acompanhar o texto', async () => ((await textoDe('publicar-contagem-legenda')) ?? '').includes(`Legenda: ${legenda.length} de`), TEMPO.curto);
  assert.ok(((await textoDe('publicar-contagem-legenda')) ?? '').includes('2 de'), `hashtags fora da contagem: ${await textoDe('publicar-contagem-legenda')}`);

  await new Promise((resolver) => setTimeout(resolver, 300));
  await clicar('publicar-salvar-modelo-abrir');
  await esperarVisivel('publicar-modelo-nome');
  await digitar('publicar-modelo-nome', 'Modelo de teste');
  await new Promise((resolver) => setTimeout(resolver, 300));
  await clicar('publicar-modelo-salvar');
  await esperarAte('o modelo aparecer na lista', async () => (await textosDe('publicar-modelo-item')).some((t) => t.includes('Modelo de teste')), TEMPO.medio).catch(async (erro) => {
    const toasts = await emPainel(pgTextos, '[data-sonner-toast]');
    throw new Error(`${erro.message} Formulário: ${(await textoDe('publicar-modelo-formulario')) ?? 'fechado'}. Avisos: ${JSON.stringify(toasts)}`);
  });

  await digitar('publicar-legenda-campo', '');
  await new Promise((resolver) => setTimeout(resolver, 300));
  await clicar('publicar-modelo-usar');
  await esperarAte('o modelo voltar para a legenda', async () => (await valorDe('publicar-legenda-campo')) === legenda, TEMPO.curto);

  await clicar('publicar-modelo-excluir');
  await esperarAte('a confirmação de excluir', () => emPainel(pgClicarBotaoComTexto, '[role="alertdialog"], [role="dialog"]', 'Sim, excluir'), TEMPO.curto);
  await esperarAte('o modelo sair da lista', async () => (await textosDe('publicar-modelo-item')).length === 0, TEMPO.curto);
  return 'conta do Instagram criada; sem arquivo, Preparar travado; contagem da legenda certa; modelo salvo, usado e excluído';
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
  await passo('C4 CRM no Nexus simulado', passoC4);
  await passo('C6 Voltar ao painel', passoC6);
  await passo('C7 Contato aberto', passoC7);
  await passo('C8 Aba CRM Kanban', passoC8);
  await passo('C9 Conectar número', passoC9);
  await passo('C10 Renomear e cor', passoC10);
  await passo('C11 Alternar contas', passoC11);
  await passo('C12 Respostas inseridas', passoC12);
  await passo('C13 Template de áudio salvo', passoC13);
  await passo('C8b Etapa chega ao Nexus', passoC8b);
  await passo('C17 Janela Sobre', passoC17);
  await passo('C18 Limpar cache', passoC18);
  await passo('C19 Remover conta', passoC19);
  await passo('C20 Recolher painel', passoC20);
  // Mais tempo: levar ao Kanban pode esperar a vaga do limite de 15 chamadas por minuto ao Nexus (até 30 s).
  await passo('C14 Extrair grupo', passoC14, 80000);
  await passo('C15 Publicar (tela)', passoC15, 30000);
  await passo('C21 Erros de tela', passoC21);
}

async function main() {
  const executavel = verificarPreRequisitos();
  await passo('C1 Core sem Electron', passoC1);
  await passo('C1b Canais da ponte iguais ao contrato', passoC1b);
  estado.pasta = await criarPastaTeste();
  console.log(`Pasta de teste: ${estado.pasta}`);
  try {
    mock = await iniciarNexusSimulado();
    globalThis.__pedidosNexus = mock.pedidos;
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
      TEMPO_ABERTURA,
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
if (process.env.E2E_DEPURAR_NEXUS) console.log('NEXUS', JSON.stringify(globalThis.__pedidosNexus ?? []));
// Tudo passou: apaga a pasta desta execução (perfis do Electron acumulados deixam o disco lento e o teste instável).
// Com falha, a pasta fica para investigar. E2E_MANTER_PASTA=1 mantém sempre.
if (codigoSaida === 0 && estado.pasta !== '' && !process.env.E2E_MANTER_PASTA) {
  await comLimite(fsp.rm(estado.pasta, { recursive: true, force: true, maxRetries: 3 }), 90000, 'apagar a pasta de teste').catch((erro) =>
    console.log(`Não apaguei a pasta de teste (${erro.message}). Pode apagar à mão: ${estado.pasta}`),
  );
}
process.stdout.write('', () => process.exit(codigoSaida));
