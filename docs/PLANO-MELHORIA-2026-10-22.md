> Histórico: IA, Transcrição, Agentes e servidor MCP foram removidos do app em 26/11/2026.

# Arthena Hub: plano de melhoria (22/10/2026)

> **Para agentes:** use superpowers:subagent-driven-development (ou superpowers:executing-plans) para executar tarefa por tarefa. Passos com `- [ ]`.

**Objetivo:** deixar o Arthena Hub funcional de ponta a ponta: foto de cada número, "+" com confirmação, foto própria da conta, Az com respostas prontas para o cliente, CRM do Nexus funcionando dentro da conversa, IA que funciona e Assumir pelo Nexus.

**Arquitetura:** Electron com processo principal em `src/desktop`, regras puras em `src/core`, scripts injetados no WhatsApp Web em `src/whatsapp` e painel React em `src/painel`. O Nexus é chamado pelo cliente MCP (`src/core/cliente-mcp.ts`) com o mapa de operações do preset `nexus-metrics` (`src/core/crm.ts`). A IA é um endpoint compatível com OpenAI (`src/core/ia.ts`).

**Stack:** Electron + electron-vite, TypeScript, React 18, Tailwind 4, Radix, lucide-react, sonner. Testes unitários em `tests/unitarios/*.teste.ts` (esbuild + `node --test`), e2e em `tests/e2e/teste-e2e.mjs` com `tests/e2e/fixtures/whatsapp-simulado.html`.

**Spec:** pedido do Jorge de 22/10/2026 (seção Diagnóstico) e `docs/PLANO-PRODUTO.md`.

## Diagnóstico (22/10/2026)

| O Jorge viu | Causa | Onde |
|---|---|---|
| A foto do número não aparece | O app só aceita foto de `https://pps.whatsapp.net/`. No WhatsApp novo, a foto do próprio número fica no rodapé da barra esquerda e vem de `media-gru2-1.cdn.whatsapp.net`. O diagnóstico de 22/10 16:04 achou essa imagem (24x24 em x=20, y=967) e ela foi recusada. | `src/whatsapp/diagnostico-foto.ts` (`ORIGENS_ACEITAS`, `origemDaFoto`) |
| Não dá para pôr uma foto | Não existe foto personalizada da conta. | painel e `contas-servico.ts` |
| O "+" cria número sem perguntar | `BarraContas.tsx` chama `contas.criar()` direto. Em 22/10 16:02 surgiu a sessão `conta-c447ce1a6e7fe`. | `src/painel/componentes/BarraContas.tsx` |
| (achado) Lista de números no disco parada | `dados/contas.json` está em 13/10 com os ids `c7ee2f0f2651b` e `c7156eaf7b90b`. O app usa `c3e3e997cdbe8` e `c0f02edc69955`, que não aparecem em nenhum arquivo de lista. Há 6 sessões em `Partitions`. | `src/desktop/contas-servico.ts`, `src/desktop/armazenamento.ts` |
| O Az manda uma "tabela" | Não existe nenhuma resposta pronta (`respostas.json` não existe). O menu do Az junta respostas e "Modelos de nota"; sobram só os 5 modelos de nota interna, e o primeiro ("Primeiro contato", 83 caracteres) foi para a caixa. Também não há troca de `{nome}`. | `src/desktop/index.ts` (`itensDoBotaoAz`), `src/desktop/menu-contexto.ts` |
| Mover no Kanban e Categoria dão erro de integração | `crm.json` tem `projetoPorConta` nulo nas duas contas e nunca foi testado (`ultimoTeste: null`). A chave do Nexus guardada no app é de 15/10; a chave foi trocada em 19/10 e o app não detecta de novo quando recebe 401. | `dados/integracoes/crm.json`, `src/core/cliente-mcp.ts`, `src/desktop/crm-servico.ts` |
| A IA não funciona | O endereço padrão é `127.0.0.1:8642` (Hermes local), que não roda no PC desde 19/09. Não há provedor pronto nem aviso antes do clique. | `src/core/configuracao.ts`, `src/core/ia.ts`, `src/painel/telas/IA.tsx` |
| Assumir não funciona | Só existe pelo n8n (`closer_leads`), com os fluxos do closer inativos. O Nexus já tem `pause_ai` e `resume_ai` por conversa. | `src/core/agentes.ts`, `src/desktop/agentes-servico.ts` |

**Decisão aplicada:** o Az do cabeçalho continua com as ações da conversa. O Az da caixa de texto mostra só respostas para o cliente. Modelos de nota ficam só em "Nota no CRM".

## Restrições globais

- Nada é enviado sozinho. Inserir texto na caixa é permitido; apertar Enviar é sempre do usuário. Sem disparo em massa, sem resposta automática.
- Nada fixo do PC do Jorge. Nexus e IA são configuráveis; a detecção pelo `~/.claude.json` é só um atalho.
- Segredos só no cofre (`src/desktop/segredos.ts`, safeStorage). Nunca em log, diagnóstico, teste, commit ou tela.
- Interface em português do Brasil, simples e sem jargão. Valores como R$ 1.234,56, datas como DD/MM/YYYY HH:mm, horário de Brasília (`America/Sao_Paulo`).
- Ação destrutiva pede confirmação. Botão que depende de configuração mostra o motivo e o botão que resolve; nunca fica só desabilitado.
- Limite do Nexus por chave: 20 chamadas por minuto, 200 por hora, 1.000 por dia. O app nunca passa de 15 por minuto.
- Sem nome de concorrente ou de terceiro em código, commit ou documento.
- Antes de mexer na interface: consultar a skill `ui-libraries` e reutilizar `src/painel/componentes/ui`.
- Cada tarefa termina com `npm run typecheck` sem erro e `npm run teste:unitarios` passando (um de cada vez: a pasta `tests/.tmp` é compartilhada). Commit local na branch da tarefa. Sem push.

## Foco de revisão

1. Contato com id `@lid` (sem número visível) não é achado pelo telefone. Esperado: oferecer "Vincular a um lead" (busca por nome) e lembrar o vínculo. Teste na Tarefa 5.
2. Chave do Nexus trocada (401). Esperado: detectar de novo sozinho e repetir a chamada uma vez; se falhar, dizer onde resolver. Teste na Tarefa 4.
3. Abrir 20 conversas seguidas. Esperado: não estourar o limite (cache por contato e fila); 429 mostra "tente de novo em N s". Teste na Tarefa 4.
4. Número sem foto ou com foto expirada. Esperado: foto salva ou iniciais na cor da conta, nunca ícone quebrado. Teste na Tarefa 1.
5. Duas contas abertas. Esperado: a ação do cabeçalho age na conta da conversa, não na conta ativa. Teste na Tarefa 5 (manter a checagem de `src/painel/App.tsx`).

## Ondas de execução

| Onda | Tarefas | Quem | Isolamento |
|---|---|---|---|
| 1 | Textos das respostas padrão | subagente de copy | só escreve um rascunho |
| 1 | T1 e T2 (contas) | subagente Haiku | worktree própria |
| 1 | T4 e T5 (Nexus) | subagente Haiku | worktree própria |
| 1 | T6 (IA) | subagente Haiku | worktree própria |
| 1b | T3 (Az e respostas), depois dos textos | subagente Haiku | worktree própria |
| 2 | T7 (Assumir), depois do merge de T4 e T5 | subagente Haiku | worktree própria |
| 3 | T8 (e2e, instalador) | sessão principal e subagente Haiku | `dev` |

A sessão principal revisa o diff e faz o merge na `dev` na ordem T1-T2, T4-T5, T6, T3, T7.

Na worktree, antes dos testes, ligar o `node_modules` da pasta principal:

```bash
powershell -NoProfile -Command "New-Item -ItemType Junction -Path node_modules -Target 'D:\Claude\jmads-workspace\arthena-zap\node_modules'"
```

---

### Tarefa 1: Foto do número no WhatsApp novo, foto própria e lista de contas gravada

**Arquivos:**
- Modificar: `src/whatsapp/diagnostico-foto.ts` (`ORIGENS_ACEITAS`, `PREFIXO_FOTO_WHATSAPP`, `origemDaFoto`, `aceitaCandidatoFoto`, `escolherFotoPropria`, `CandidatoFoto`)
- Modificar: `src/whatsapp/foto-perfil.ts` (estratégia `barra-esquerda`)
- Modificar: `src/desktop/foto-perfil-baixar.ts` (hosts aceitos)
- Modificar: `src/core/tipos.ts` (`Conta`), `src/core/contas.ts`, `src/desktop/contas-servico.ts`, `src/desktop/ipc.ts`, `src/desktop/painel-preload.ts`
- Modificar: `src/painel/componentes/FaixaContas.tsx` e o menu do botão direito do número
- Testes: `tests/unitarios/diagnostico-foto.teste.ts`, `tests/unitarios/contas-foto.teste.ts`

**Interfaces:**
- Produz: `Conta.fotoPersonalizada?: string` (data URL JPEG 96x96).
- Produz: `ServicoContas.definirFotoPersonalizada(id: ContaId, dataUrl: string | null): Promise<Conta>`. `null` volta à foto do WhatsApp.
- Produz: IPC `contas:escolher-arquivo-foto` → `string | null`. Abre o seletor de arquivo (png, jpg, jpeg, webp), reduz para 96x96 com `nativeImage` e devolve o data URL; `null` se o usuário cancelar. Preload: `contas.escolherArquivoFoto()` e `contas.definirFotoPersonalizada(id, dataUrl)`.
- Produz: `fotoDaConta(conta: Conta): string | null` em `src/core/contas.ts`, igual a `fotoPersonalizada ?? fotoPerfil ?? null`.
- Produz: `hostDeFotoAceito(endereco: string): boolean` em `src/whatsapp/diagnostico-foto.ts`, usada também por `foto-perfil-baixar.ts`.

- [ ] **Passo 1: testes que falham** em `diagnostico-foto.teste.ts`:
  - `hostDeFotoAceito('https://media-gru2-1.cdn.whatsapp.net/v/t61.24694-24/x.jpg?oh=1')` é `true`.
  - `hostDeFotoAceito('https://pps.whatsapp.net/v/t61/x.jpg')` é `true`.
  - `false` para `https://static.whatsapp.net/rsrc.php/x.png`, para `http://media-gru2-1.cdn.whatsapp.net/x.jpg` (sem https) e para `https://media-gru2-1.cdn.whatsapp.net.exemplo.com/x.jpg`.
  - `escolherFotoPropria` com dois candidatos `barra-esquerda` carregados (static em y=264 e CDN em y=967) devolve o do CDN.
  - Com dois candidatos do CDN na barra esquerda, devolve o de maior `y` (o botão do perfil fica no rodapé).
- [ ] **Passo 2:** `npm run teste:unitarios` e conferir que esses testes falham.
- [ ] **Passo 3: implementar.** Host aceito: `https` e host `pps.whatsapp.net` ou que case `/^media(-[a-z0-9]+)*\.cdn\.whatsapp\.net$/`. O diagnóstico continua gravando só o host. `CandidatoFoto` ganha `y: number`; dentro da mesma estratégia, desempate pelo maior `y`. Na captura `barra-esquerda`, considerar toda `img` cuja caixa fica à esquerda de `#pane-side`, sem exigir `nav`.
- [ ] **Passo 4:** `foto-perfil-baixar.ts` usa `hostDeFotoAceito` (sem duplicar a regra).
- [ ] **Passo 5: lista de contas gravada.** Descobrir por que `%APPDATA%\arthena-zap\dados\contas.json` não tem as contas em uso (ver Diagnóstico). Ler o início de `src/desktop/index.ts`, `janelas.ts`, `estado.ts` e `armazenamento.ts`. Corrigir para que `contas.json` seja a única fonte e que nome, cor e foto sobrevivam a reiniciar o app. Teste em `contas-foto.teste.ts`: criar conta, salvar foto, criar um serviço novo sobre a mesma pasta e ler a foto de volta. Não apagar dados reais e não mexer em `Partitions`. Se a causa não aparecer no código, parar e relatar o que foi visto.
- [ ] **Passo 6: foto própria.** Testes: `definirFotoPersonalizada` grava e `fotoDaConta` prefere a personalizada; com `null` volta para `fotoPerfil`; data URL que não começa com `data:image/jpeg;base64,` ou passa de 60 KB lança `ErroApp` com código `FOTO_INVALIDA`. Implementar serviço, IPC e preload.
- [ ] **Passo 7: tela.** O menu do botão direito do número ganha "Trocar foto…" e, quando houver foto própria, "Usar a foto do WhatsApp". `FaixaContas.tsx` usa `fotoDaConta`. Sem foto, iniciais na cor da conta; `onError` da `<img>` também cai para as iniciais.
- [ ] **Passo 8:** `npm run typecheck` e `npm run teste:unitarios` passando. Commit: "Foto do número no WhatsApp novo e foto própria da conta".

### Tarefa 2: Botão "+" com confirmação, nome, cor e foto

**Arquivos:**
- Criar: `src/painel/componentes/DialogoNovaConta.tsx`
- Modificar: `src/painel/componentes/BarraContas.tsx` (clique do "+"), `src/desktop/contas-servico.ts` (`criar`), `src/desktop/ipc.ts` (`contas:criar`), `src/desktop/painel-preload.ts`, `src/core/tipos.ts`
- Teste: `tests/unitarios/contas-foto.teste.ts`

**Interfaces:**
- Consome: `contas.escolherArquivoFoto()` (Tarefa 1).
- Produz: `ServicoContas.criar(dados?: { nome?: string; cor?: CorConta; fotoPersonalizada?: string }): Promise<Conta>`. Sem dados, o comportamento atual ("WhatsApp N", cor livre) continua.

- [ ] **Passo 1: testes que falham:** `criar({ nome: 'Vendas', cor: 'indigo' })` grava nome e cor; `criar({ nome: '   ' })` lança `ErroApp` `NOME_INVALIDO` e nada é gravado; `criar()` sem dados continua dando "WhatsApp N".
- [ ] **Passo 2:** ver falhar, implementar com `validarNomeConta` e `corValida`, ver passar.
- [ ] **Passo 3: `DialogoNovaConta`.** Título "Conectar outro número?". Texto: "Vai abrir um WhatsApp novo. Depois é só ler o QR code com o celular do outro número." Campo "Nome do número" (obrigatório, já preenchido com o próximo "WhatsApp N", erro embaixo do campo). Escolha de cor (cores de `src/core/contas.ts`). "Escolher foto (opcional)" com prévia e "Tirar foto". Botões "Cancelar" e "Conectar número" (desabilitado enquanto grava, com "Conectando…"). Enter confirma, Esc cancela.
- [ ] **Passo 4:** `BarraContas.tsx` abre o diálogo em vez de criar direto. No app de desenvolvimento, Cancelar não cria conta nem sessão.
- [ ] **Passo 5:** typecheck e unitários passando. Commit: "Confirmação ao conectar outro número, com nome, cor e foto".

### Tarefa 3: Az da caixa de texto com respostas prontas para o cliente

**Arquivos:**
- Criar: `src/core/respostas-padrao.ts` (textos do rascunho da Onda 1)
- Modificar: `src/core/respostas.ts` (`aplicarVariaveis`, ordem por uso), `src/desktop/respostas-servico.ts` (semear na primeira execução, como `src/desktop/modelos-nota-servico.ts`), `src/desktop/index.ts` (`itensDoBotaoAz` e o clique), `src/desktop/menu-respostas.ts`, `src/desktop/menu-contexto.ts` (submenu "Respostas rápidas"), `src/painel/telas/Respostas.tsx` (ajuda das variáveis), `src/desktop/configuracoes.ts` e a tela de Configurações (campo "Seu nome")
- Testes: `tests/unitarios/menu-respostas.teste.ts`, novo `tests/unitarios/respostas-variaveis.teste.ts`

**Interfaces:**
- Produz: `aplicarVariaveis(texto: string, contexto: ContextoVariaveis): string`, com `ContextoVariaveis = { nomeContato: string | null; meuNome: string | null; agora: Date }`.
- Produz: `RESPOSTAS_PADRAO: readonly { titulo: string; atalho: string; texto: string }[]`.
- Produz: campo `usos: number` em cada resposta (sobe 1 ao inserir).

Variáveis: `{saudacao}` é "Bom dia" de 05:00 a 11:59, "Boa tarde" de 12:00 a 17:59 e "Boa noite" de 18:00 a 04:59, no horário de Brasília. `{primeiro_nome}` é a primeira palavra do nome do contato com inicial maiúscula; se o nome for só telefone ou vazio, fica vazio. `{nome}` é o nome do contato como aparece. `{meu_nome}` é o "Seu nome" das Configurações. Depois da troca, limpar vírgula solta, espaço antes de pontuação e espaço duplo.

- [ ] **Passo 1: testes que falham** em `respostas-variaveis.teste.ts`:
  - `aplicarVariaveis('{saudacao}, {primeiro_nome}!', { nomeContato: 'maria souza', meuNome: null, agora: new Date('2026-10-22T13:00:00Z') })` → `'Bom dia, Maria!'`.
  - `'Oi {primeiro_nome}, tudo bem?'` com `nomeContato: '+55 11 99999-0000'` → `'Oi, tudo bem?'`.
  - Horários de Brasília: 04:59 → "Boa noite", 05:00 → "Bom dia", 12:00 → "Boa tarde", 21:30 → "Boa noite".
  - `{xyz}` (variável desconhecida) fica como está.
- [ ] **Passo 2: testes que falham** em `menu-respostas.teste.ts`: com 2 respostas e 5 modelos de nota, os itens do Az são só as 2 respostas e "Gerenciar respostas…", sem nenhum modelo de nota; com 0 respostas, um item desabilitado "Nenhuma resposta pronta" e "Criar respostas…"; ordem pelas mais usadas (`usos`), empate pelo título.
- [ ] **Passo 3:** implementar `aplicarVariaveis` (horário com `Intl.DateTimeFormat` e `timeZone: 'America/Sao_Paulo'`) e a montagem do menu. O nome do contato vem da mesma leitura da conversa que o CRM usa para achar o telefone. Ver os testes passarem.
- [ ] **Passo 4:** semear `RESPOSTAS_PADRAO` quando `respostas.json` não existe. Não semear de novo se o usuário apagou tudo (gravar a lista vazia conta como escolha).
- [ ] **Passo 5:** o mesmo vale para o submenu "Respostas rápidas" do botão direito. Inserir continua sem enviar (`src/whatsapp/insercao.ts`).
- [ ] **Passo 6:** `Respostas.tsx` mostra as variáveis disponíveis como atalhos clicáveis e uma prévia com o nome "Maria". Configurações ganha "Seu nome".
- [ ] **Passo 7:** typecheck e unitários passando. Commit: "Az com respostas prontas para o cliente e variáveis".

### Tarefa 4: Conexão com o Nexus que se mantém sozinha

**Arquivos:**
- Modificar: `src/core/cliente-mcp.ts` (códigos para 401 e 429), `src/desktop/crm-servico.ts`, `src/desktop/integracoes-servico.ts`, `src/core/crm.ts` (preset e mensagens), `src/core/tipos.ts` (`OperacaoCrm`), `src/painel/componentes/integracoes/crm-preset.ts`
- Criar: `src/core/limite-chamadas.ts`, `src/core/cache-crm.ts`
- Criar: `src/painel/componentes/crm/DialogoProjetoDaConta.tsx` e o chip de status do Nexus no topo do painel
- Testes: `tests/unitarios/crm-servico.teste.ts`, `tests/unitarios/crm-cliente-mcp.teste.ts`, novos `tests/unitarios/limite-chamadas.teste.ts` e `tests/unitarios/cache-crm.teste.ts`

**Interfaces:**
- Produz: códigos de `ErroApp`: `TOKEN_RECUSADO` (depois de tentar detectar de novo), `SEM_PROJETO` (com `contaId`), `LIMITE_NEXUS` (com `segundos`).
- Produz: `criarLimitador(maxPorMinuto: number, agora?: () => number)` com `executar<T>(tarefa: () => Promise<T>): Promise<T>`. O serviço do CRM usa 15.
- Produz: `criarCacheCrm({ ttlLeadMs: 300_000, ttlListasMs: 600_000 })` com `obterLead`, `guardarLead`, `invalidarLead(contaId, chaveContato)` e `obterLista`, `guardarLista`.
- Produz: operações novas em `OperacaoCrm` e no preset `nexus-metrics`: `criarLead` (`create_lead`: `project_id`, `name`, `phone`, `stage_id`), `criarEtiqueta` (`create_tag`: `project_id`, `name`), `listarConversas` (`list_conversations`: `project_id`, `lead_id`, `managed_by_ai`, `status`), `pausarIa` (`pause_ai`: `conversation_id`), `retomarIa` (`resume_ai`: `conversation_id`). Conferir os nomes dos argumentos com `get_schema` do Nexus antes de gravar.
- Produz: ao carregar um `crm.json` antigo com preset `nexus-metrics`, o mapa é completado com as operações que faltam, sem apagar as do usuário.
- Produz: IPC/evento para o painel abrir `DialogoProjetoDaConta` quando uma ação recebe `SEM_PROJETO`, e repetir a ação depois de salvar.

- [ ] **Passo 1: testes que falham** (cliente MCP falso):
  - 401 → o serviço chama a detecção de novo; se vier um token diferente, grava no cofre e repete a chamada uma vez, com sucesso.
  - 401 de novo → `TOKEN_RECUSADO` com a mensagem "O Nexus recusou a chave. Em Configurações > Integrações > Nexus, clique em Conectar de novo ou cole uma chave nova (no Nexus: Configurações > Chaves de API)."
  - Detecção que devolve o mesmo token → não repete a chamada.
  - 429 com `Retry-After: 30` → `LIMITE_NEXUS` com `segundos: 30` e a mensagem "O Nexus pediu uma pausa. Tente de novo em 30 s."
- [ ] **Passo 2: testes que falham:** o limitador com relógio falso deixa passar 15 chamadas no minuto e segura a 16ª até o minuto virar; o cache devolve o lead do mesmo contato sem nova chamada por 5 minutos e chama de novo depois de `invalidarLead`.
- [ ] **Passo 3: teste que falha:** `crm.json` antigo (sem `criarLead`) carregado → mapa com `criarLead` igual ao preset e com as operações do usuário intactas.
- [ ] **Passo 4:** implementar e ver passar. Toda chamada ao Nexus passa pelo limitador. `leadDaConversa`, `colunas` e `etiquetas` usam o cache; mover, etiquetar, nota e editar invalidam o lead.
- [ ] **Passo 5: `DialogoProjetoDaConta`.** "Qual projeto do Nexus este número usa?", com o nome e a cor do número, a lista de `crm.projetos()` e a opção "Não usar o CRM neste número". Salvar grava `projetoPorConta` e repete a ação que pediu.
- [ ] **Passo 6: chip no topo do painel:** "Nexus · {projeto}" (verde), "Nexus · escolher projeto" (amarelo, abre o diálogo), "Nexus · chave recusada" (vermelho, abre Integrações) e "Nexus desligado" (cinza, abre Integrações).
- [ ] **Passo 7:** ao abrir o app com o CRM configurado, testar a conexão em segundo plano com uma chamada (`list_projects`), com a mesma regra do 401, e gravar `ultimoTeste`.
- [ ] **Passo 8:** typecheck e unitários passando. Commit: "Conexão com o Nexus que se refaz sozinha, projeto por número na hora e limite de chamadas".

### Tarefa 5: Ações do CRM dentro da conversa, de ponta a ponta

**Arquivos:**
- Modificar: `src/desktop/acoes-pagina.ts`, `src/desktop/crm-servico.ts` (`leadDaConversa`, criar e vincular lead), `src/core/crm.ts` (mensagens), `src/painel/App.tsx` (despacho das ações), componentes em `src/painel/componentes/crm/` (diálogos de Mover, Categoria, Nota e Editar lead)
- Criar: `src/desktop/vinculos-servico.ts` (arquivo `dados/integracoes/vinculos.json`)
- Testes: `tests/unitarios/acoes-pagina.teste.ts`, `tests/unitarios/crm-telefone-conversa.teste.ts`, novo `tests/unitarios/vinculos-servico.teste.ts`

**Interfaces:**
- Consome: Tarefa 4 (códigos de erro, cache, `criarLead`, `criarEtiqueta`).
- Produz: `chaveDoContato(dados: { telefone: string | null; lid: string | null; nome: string | null }): string`, que devolve `tel:<só dígitos>`, `lid:<id>` ou `nome:<minúsculo e sem acento>`, nessa preferência.
- Produz: `ServicoVinculos` com `obter(contaId, chave): Promise<string | null>`, `gravar(contaId, chave, leadId)` e `remover(contaId, chave)`.

Comportamento:
- Achar o lead: vínculo gravado, depois telefone. Sem lead, em vez de erro, o painel abre "Este contato ainda não está no Nexus" com "Criar lead" (nome e telefone preenchidos, primeira etapa do funil, `create_lead`) e "Vincular a um lead" (busca por nome, `search_leads`). Os dois gravam o vínculo e repetem a ação pedida.
- Mover no Kanban: etapas na ordem, a atual marcada. Ao mover: aviso "Movido para {etapa}" e o chip da etapa no cabeçalho atualiza.
- Categoria do contato: etiquetas do Nexus (marcar e desmarcar) e "Nova categoria" (`create_tag`, depois `tag_lead`).
- Nota no CRM: diálogo com os modelos de nota como atalhos para preencher o texto. Salvar chama `add_note` e mostra "Nota salva no Nexus".
- Editar lead: abre a ficha que já existe (`ficha`, `salvarContato`, `salvarCampos`) já no lead da conversa.
- Erros: sempre a mensagem da Tarefa 4 com o botão que resolve. Nunca "não integrado".

- [ ] **Passo 1: testes que falham:**
  - `chaveDoContato({ telefone: '+55 (11) 99999-0000', lid: null, nome: 'Zé' })` → `'tel:5511999990000'`; `{ telefone: null, lid: '1234@lid', nome: 'Zé' }` → `'lid:1234@lid'`; `{ telefone: null, lid: null, nome: 'José Ávila' }` → `'nome:jose avila'`.
  - Com vínculo gravado, `leadDaConversa` não chama `search_leads`.
  - Lead não encontrado → resultado com código `LEAD_NAO_ENCONTRADO` e os dados para o diálogo (nome e telefone).
  - Mover para etapa que não existe → erro claro, sem chamar `update_lead`.
  - Ação vinda de outra conta → recusada.
- [ ] **Passo 2:** implementar e ver passar.
- [ ] **Passo 3:** diálogos no painel, com validação, estado de "salvando" e aviso de sucesso ou de erro.
- [ ] **Passo 4:** conferência real só de leitura: `node tests/real/crm-real.mjs` no projeto JM Ads. Gravação no Nexus real só com OK do Jorge.
- [ ] **Passo 5:** typecheck e unitários passando. Commit: "Ações do CRM na conversa: criar ou vincular lead, mover, categoria e nota".

### Tarefa 6: IA pronta para usar, com provedores e sugestão de resposta

**Arquivos:**
- Criar: `src/core/ia-provedores.ts`
- Modificar: `src/core/ia.ts`, `src/core/configuracao.ts`, `src/desktop/configuracoes.ts`, `src/desktop/ipc.ts` (parte da IA), `src/painel/telas/IA.tsx`, `src/painel/telas/Arthena.tsx`, `src/painel/telas/Configuracoes.tsx`
- Testes: novo `tests/unitarios/ia-provedores.teste.ts`

**Interfaces:**
- Produz: `PROVEDORES_IA: readonly ProvedorIa[]`, com `ProvedorIa = { id: 'arthena-ponte' | 'anthropic' | 'openai' | 'gemini' | 'openrouter' | 'outro'; nome: string; urlBase: string; modeloPadrao: string; pedeChave: boolean; ajuda: string }`. Endereços e modelos conferidos na documentação oficial na hora (para Claude, consultar a skill `claude-api`; modelo padrão barato `claude-haiku-5-5`). `arthena-ponte` começa com `urlBase` vazio para o usuário preencher.
- Produz: `testarIa(config): Promise<{ ok: boolean; ms: number; mensagem: string }>` (pedido curto, tempo limite de 20 s).
- Produz: `montarPedidoSugestao(contexto)` e `interpretarSugestoes(texto: string): string[]` (funções puras), e `sugerirRespostas(contexto: { mensagens: MensagemLida[]; lead: { nome: string | null; etapa: string | null } | null; meuNome: string | null }): Promise<string[]>` com 3 opções: curta, explicativa e com próximo passo.

Comportamento:
- Configurações > IA: escolher o provedor, campo de chave quando `pedeChave` (guardada no cofre), modelo já preenchido e "Testar", que mostra "IA respondendo em 1,8 s" ou o erro traduzido (401: "Chave recusada pelo provedor"; tempo esgotado: "O provedor não respondeu em 20 s").
- Aba IA: sem IA configurada, antes de qualquer clique, um cartão "A IA ainda não está configurada" com o botão "Configurar IA". O padrão deixa de ser `127.0.0.1:8642`; o Hermes local vira um exemplo em "Outro".
- Resumir: até 5 linhas e "Salvar como nota no Nexus" (só com o CRM ligado).
- Sugerir resposta: as 3 opções, cada uma com "Colocar na caixa". Nunca envia.
- Item "Sugerir resposta com IA" no topo do menu do Az da caixa, se a Tarefa 3 já estiver na `dev`; senão fica para a Onda 3.

- [ ] **Passo 1: testes que falham:** todo provedor tem `modeloPadrao` não vazio e `urlBase` com https (menos `arthena-ponte` e `outro`); `montarPedidoSugestao` inclui a etapa do lead, usa no máximo as 20 últimas mensagens e o texto do sistema pede português do Brasil e proíbe inventar preço, prazo ou condição; `interpretarSugestoes('1. A\n2. B\n3. C')` → `['A', 'B', 'C']` e um texto sem numeração → lista com 1 item; resposta 401 → mensagem "Chave recusada pelo provedor".
- [ ] **Passo 2:** implementar e ver passar.
- [ ] **Passo 3:** telas (Configurações > IA, aba IA, cartão sem configuração).
- [ ] **Passo 4:** typecheck e unitários passando. Commit: "IA com provedores prontos, teste de conexão e três sugestões de resposta".

### Tarefa 7: Assumir pelo Nexus

**Arquivos:**
- Modificar: `src/desktop/acoes-pagina.ts` (ação "Assumir no agente"), `src/desktop/crm-servico.ts`, `src/painel/telas/Agentes.tsx` e `src/painel/componentes/agentes/*`, `src/core/tipos.ts`
- Testes: `tests/unitarios/acoes-pagina.teste.ts`, novo `tests/unitarios/assumir-nexus.teste.ts`

**Interfaces:**
- Consome: `listarConversas`, `pausarIa`, `retomarIa` (Tarefa 4) e o vínculo do lead (Tarefa 5).
- Produz: `crm.conversaComIa(contaId, leadId): Promise<Resultado<{ conversaId: string; agente: string | null } | null>>`, `crm.assumir(contaId, conversaId)` e `crm.devolverParaIa(contaId, conversaId)`.

Comportamento:
- Cabeçalho: se o lead da conversa tem conversa no Nexus com IA atendendo, o chip mostra "IA atendendo" e "Assumir" fica ativo. Confirmação: "A IA do Nexus para de responder este contato. Você continua a conversa por aqui." Depois aparece "Devolver para a IA", com o aviso "A IA responde na próxima mensagem do cliente."
- Sem conversa com IA: a ação mostra o motivo "Nenhuma IA do Nexus atende este contato".
- Aba Agentes: lista "Conversas com IA agora" do projeto do número (`list_conversations` com IA atendendo e status ativo), com "Assumir". O caminho do n8n continua como está.

- [ ] **Passo 1: testes que falham:** assumir chama `pause_ai` com o id certo e invalida o cache do lead; sem conversa → motivo acima; devolver chama `resume_ai`.
- [ ] **Passo 2:** implementar e ver passar.
- [ ] **Passo 3:** typecheck e unitários passando. Commit: "Assumir e devolver para a IA pelo Nexus".

### Tarefa 8: Validação de ponta a ponta e instalador

- [ ] Fixture `whatsapp-simulado.html`: barra esquerda nova com a foto no rodapé (host aceito pela Tarefa 1; o teste serve um JPEG local no lugar da imagem).
- [ ] Reescrever os cenários C4, C5, C10, C15, C16, C18 e C19.
- [ ] Cenários novos, clicando em cada botão e conferindo o efeito: "+" com Cancelar não cria e com Conectar cria; Trocar foto; Az insere resposta com `{primeiro_nome}` trocado e não mostra modelos de nota; Mover sem projeto abre o diálogo de projeto; lead não encontrado oferece Criar lead; Nota com modelo; IA sem configuração mostra "Configurar IA"; Assumir sem IA mostra o motivo.
- [ ] `npm run typecheck`, `npm run teste:unitarios` e `npm run teste` passando.
- [ ] Teste real só de leitura com o Nexus (`node tests/real/crm-real.mjs`).
- [ ] `npm run build`. Instalar só com OK do Jorge (o app aberto precisa fechar).
- [ ] Atualizar `docs/PLANO-RETOMADA.md`, `.claude/PENDING.md` e a ficha da frente.
