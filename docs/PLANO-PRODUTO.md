> Histórico: IA, Transcrição, Agentes e servidor MCP foram removidos do app em 26/11/2026.

# Arthena Hub: plano de produto e arquitetura

Versão do plano: 13/10/2026. Base lida em `src/` nesta data (v1 em construção por outro agente).

## 1. Visão e público

**O que é:** ferramenta auxiliar de vendas e atendimento no WhatsApp. Abre o WhatsApp Web oficial dentro de um app de computador e coloca ao lado um painel com biblioteca de mensagens e áudios, notas, etiquetas, funil, lembretes e IA de apoio.

**Princípio inegociável:** toda mensagem sai por clique humano, dentro do próprio WhatsApp Web. O app prepara, sugere e organiza; quem envia é a pessoa.

**Proibido no produto (e no código):**
- disparo em massa ou envio em lote;
- resposta automática (o app nunca envia sozinho, nem por regra, nem por agente);
- envio sem clique humano no botão de enviar do WhatsApp;
- raspagem de lista de contatos ou de grupos para exportação.

**Público:**
1. Uso próprio do Jorge e da equipe da JM Ads (atendimento de lançamentos, closer humano, suporte).
2. Distribuição gratuita para infoprodutores, especialistas e pequenos negócios que vendem pelo WhatsApp. Crédito obrigatório: "JM Ads (@jorgemaster.ads)".

**Sucesso mede-se por:** tempo de resposta menor, nenhum lead esquecido (lembrete cumprido), e zero número bloqueado por causa do app.

## 2. Decisão de plataforma

**Escolha: Electron (Windows e Mac) embutindo o WhatsApp Web oficial, com painel lateral em React + Vite + TypeScript.**

| Opção | Várias contas | Painel rico | Distribuição | Risco de bloqueio | Veredito |
|---|---|---|---|---|---|
| Electron com WhatsApp Web | sim, uma sessão isolada por aba | sim | instalador próprio | baixo, se só lê a tela e insere texto | **escolhida** |
| Extensão de navegador | não (uma conta por janela/perfil) | limitado ao espaço da página | loja de extensões, revisão | baixo | complemento (v4) |
| API oficial (Cloud API) | sim | sim | exige conta Meta, aprovação e custo por conversa | nenhum | só para o modo visualizador de agente |
| Biblioteca não oficial que imita o celular | sim | sim | fácil | **alto** (bloqueio e violação de termos) | descartada |

Justificativa: o Electron é o único caminho que entrega várias contas lado a lado sem login fora do WhatsApp oficial, sem custo por conversa e com o painel do tamanho que precisamos. A v1 já está nessa base (`electron-vite`, `electron-builder`, sessões por conta em `src/main`).

## 3. Arquitetura

### 3.1 Módulos

```
src/
  main/        processo principal: janelas, abas de conta, armazenamento, serviços locais
  preload/     ponte segura: painel <-> main e página do WhatsApp <-> main
  painel/      React: biblioteca, notas, etiquetas, funil, lembretes, IA, agentes
  shared/      tipos e nomes de canais (já existe: canais.ts, tipos.ts)
  core/        (a criar na v2) regras puras sem Electron: modelos, funil, filtros, lembretes,
               formatação, cliente de IA, contrato de agente. Reaproveitado pela extensão.
```

| Módulo | Onde | Responsabilidade |
|---|---|---|
| Contas | main | cria uma aba por número com `partition` própria (`persist:wa-<id>`); renomear, cor, limpar sessão |
| Ponte WhatsApp | preload da página | lê contato aberto e últimas mensagens visíveis; insere texto ou anexa arquivo na caixa **sem enviar**; captura áudio carregado |
| Biblioteca | main + painel | mensagens prontas com variáveis (`{nome}`), áudios, arquivos; inserir no chat com 1 clique, enviar é do humano |
| Notas e CRM | core + main | nota por contato, etiquetas, etapa do funil, filtros e abas de lead |
| Lembretes e agenda | core + main | lembrete local com notificação do sistema; exportar para Google Agenda |
| Transcrição | main | Whisper local (binário ou modelo baixado sob demanda), nunca envia áudio para fora sem a pessoa ligar |
| IA | core + main | resumir conversa e sugerir resposta; endpoint configurável compatível com OpenAI (ARTHENA local é uma opção) |
| Agentes | main | servidor local de plugins (ver 3.3) e tela "agente ao vivo" |
| Atualização | main | checagem de nova versão por arquivo publicado (sem coleta de dados) |

**Ajuste necessário na v1:** `ContaId` hoje é fixo (`'wa-1' | 'wa-2'`). Na v2 vira texto livre gerado (`wa-<uuid curto>`) para permitir quantas contas a pessoa quiser.

### 3.2 Onde ficam os dados

Tudo local, na máquina da pessoa. Nada vai para servidor da JM Ads.

| Dado | Local | Formato |
|---|---|---|
| Sessão do WhatsApp | `%APPDATA%/arthena-zap/Partitions/wa-*` (Mac: `~/Library/Application Support`) | gerido pelo Electron |
| Contas, notas, etiquetas, funil, lembretes, biblioteca de texto | `.../arthena-zap/dados/` | JSON na v1; SQLite (`better-sqlite3`) a partir da v2 com migração automática |
| Áudios e arquivos da biblioteca | `Documentos/ARTHENA Zap/` | arquivos comuns |
| Chaves (endpoint de IA, token de agente) | cofre do sistema via `safeStorage` do Electron | criptografado |
| Transcrições | junto da nota do contato | texto |

Chave do contato: telefone normalizado (E.164) mais o id da conta. Exportar e importar backup (zip) na v2. Botão "apagar tudo deste contato" (LGPD).

### 3.3 Contrato de plugin de agente

O app **não cria** agentes. Ele pluga um agente existente e mostra o trabalho dele. Exemplo real: o agente closer em `agente-closer-whatsapp` recebe mensagens pelo webhook da Evolution API (evento `MESSAGES_UPSERT`) no fluxo n8n "1 Agente", chama o motor e envia em balões pela própria instância; há também a versão pela API oficial (fluxo 5, via Nexus). Ou seja: ele já tem canal próprio e não depende de tela.

**Três modos:**

| Modo | Como funciona | Quem envia | Risco |
|---|---|---|---|
| (a) Copiloto | app manda ao agente o contexto da conversa aberta; agente devolve rascunho; app insere na caixa do WhatsApp Web | humano, com clique | **baixo**. Único risco: rascunho errado enviado sem leitura. Mitigação: rascunho chega marcado e nunca com Enter automático |
| (b) Visualizador | agente roda no canal dele (API oficial ou servidor com Evolution); app só assina o fluxo de eventos e mostra conversas ao vivo; botão "assumir conversa" manda ao agente o pedido de pausa para aquele contato | o agente, pelo canal dele | **médio**. Fica fora do WhatsApp Web, então não afeta o número da aba. Riscos: o canal do agente (Evolution não é oficial, tem risco de bloqueio próprio) e dado de cliente trafegando para o app. Mitigação: só leitura por padrão, token por agente, conexão local ou HTTPS |
| (c) Contrato de plugin | padrão técnico que viabiliza (a) e (b): API local por eventos | depende do modo | baixo para o app; o risco é de quem escreve o agente |

**Contrato (versão 1):**
- Servidor local em `127.0.0.1:47800` (porta configurável), só aceita conexões da própria máquina, com token por agente gerado no app.
- Agente remoto (servidor/VPS): o app conecta por websocket de saída (`wss://...`) com o token; nada de porta aberta no computador.
- Mensagens em JSON, todas com `versao`, `agente_id`, `conta_id`, `contato` (telefone E.164), `ts`.

| Evento | Direção | Uso |
|---|---|---|
| `conversa.contexto` | app -> agente | copiloto: últimas mensagens visíveis + nota + etiquetas |
| `rascunho.sugerido` | agente -> app | copiloto: texto, motivo, confiança |
| `conversa.mensagem` | agente -> app | visualizador: mensagem recebida ou enviada pelo agente |
| `conversa.estado` | agente -> app | visualizador: etapa, objeção, status (ativo, pausado, humano) |
| `conversa.assumir` | app -> agente | humano assume; agente deve parar naquele contato e confirmar com `conversa.estado=humano` |
| `conversa.devolver` | app -> agente | humano devolve ao agente |
| `agente.saude` | agente -> app | batimento a cada 30 s; sem batimento = selo "agente offline" |

Webhook como alternativa ao websocket: o agente pode fazer `POST /eventos` no servidor local; o app responde `200` e só exibe. **O contrato não tem nenhum evento que faça o app enviar mensagem pelo WhatsApp Web.** Isso é proposital e garante a regra do clique humano.

Para o closer atual: adicionar no n8n um nó que publica `conversa.mensagem` e `conversa.estado` num websocket ou webhook, e um webhook de entrada para `conversa.assumir` que grava "Jorge assumiu" (a regra "Jorge respondeu à mão, agente sai" já existe no README dele).

### 3.4 Extensão de navegador

**Vale como complemento, não como substituta.** Serve a quem não pode instalar programa (computador da empresa) e para atrair usuário para o app.

- Escopo: uma conta por perfil do navegador (não faz várias contas na mesma janela).
- Compartilha `src/core` (regras puras, sem Electron, sem Node): funil, filtros, variáveis de mensagem, cliente de IA, contrato de agente.
- Muda só o adaptador: armazenamento (`chrome.storage` + IndexedDB no lugar de SQLite), ponte da página (content script no lugar do preload) e painel (o mesmo React montado em painel lateral do navegador).
- Fora da extensão: Whisper local (pesado; usa endpoint configurado) e servidor local de agente (só websocket de saída).
- Pré-condição: `src/core` sem importar `electron`, `node:fs` ou `node:path`. Regra checada no lint a partir da v2.

## 4. Fases

### v1: base de uso próprio (em construção)
Escopo: 2 contas em abas; painel recolhível; notas por contato; respostas prontas com inserir sem enviar; salvar áudio capturado; transcrição local; ARTHENA local para resumir e sugerir; instalador Windows.
Critério de pronto (testável):
- Abrir o app, ler o QR nas 2 abas, fechar e reabrir: as 2 sessões continuam conectadas.
- Abrir um contato: a nota dele aparece em até 1 s; editar, fechar o app, reabrir: nota salva.
- Clicar numa resposta pronta: o texto aparece na caixa do WhatsApp e **não** é enviado (teste e2e confere que o número de mensagens enviadas não mudou).
- Salvar um áudio recebido: arquivo aparece em `Documentos/ARTHENA Zap/Audios`; transcrever gera texto na nota.
- Com ARTHENA desligada: botão de IA mostra erro claro e tenta de novo, sem travar.

### v2: vendas organizadas
Escopo: contas ilimitadas (nome, cor, ícone); `src/core` extraído; SQLite com migração do JSON; biblioteca completa (texto com variáveis, áudio como arquivo ou como nota de voz, documentos e imagens, pastas e busca); etiquetas; abas e filtros de lead; funil em colunas com arrastar; endpoint de IA configurável (compatível com OpenAI); backup e restauração; instalador Mac.
Critério de pronto:
- Criar 4 contas, reiniciar: as 4 voltam conectadas e isoladas (login de uma não aparece na outra).
- Migração: base JSON da v1 abre na v2 com 100% das notas (teste com arquivo de exemplo).
- Áudio da biblioteca como nota de voz: app anexa no gravador/anexo do WhatsApp Web e para; humano clica em enviar. Teste e2e confere que nada sai sem o clique.
- Arrastar lead entre colunas do funil e filtrar por etiqueta: resultado bate com a contagem esperada.
- Trocar o endpoint de IA para outro compatível: resumir funciona sem reiniciar o app.

### v3: retorno e agenda
Escopo: lembrete de retorno por contato (data, hora, motivo) com notificação do sistema e lista "retornos de hoje"; botão "adicionar ao Google Agenda" (link com dados preenchidos) e exportação `.ics`; resumo diário de pendências ao abrir o app. Integração por OAuth com o Google só se o Jorge aprovar (ver decisão 3).
Critério de pronto:
- Criar lembrete para daqui 2 min: notificação aparece, clicar nela abre a conta e o contato certos.
- Link do Google Agenda abre o evento já preenchido (título com nome do lead, horário, nota).
- Arquivo `.ics` importa sem erro no Google Agenda e no calendário do Mac.
- App fechado no horário do lembrete: ao abrir, o lembrete aparece como atrasado.

### v4: agentes e extensão
Escopo: servidor local de agentes com o contrato da seção 3.3; modo copiloto; modo visualizador com tela ao vivo e botão "assumir conversa"; adaptador de exemplo para o closer (nós n8n); extensão de navegador (Chrome e Edge) usando `src/core`.
Critério de pronto:
- Agente de teste conectado: selo "online"; derrubar o agente: selo "offline" em até 60 s.
- Copiloto: rascunho chega na caixa do WhatsApp Web marcado, sem envio.
- Visualizador: mensagem do agente aparece no app em até 2 s; "assumir conversa" faz o agente parar naquele contato (confirmado por `conversa.estado=humano`) e o app registra quem assumiu e quando.
- Teste de segurança: conexão de outra máquina na porta local é recusada; token inválido é recusado.
- Extensão: instala, lê o contato aberto, insere resposta pronta sem enviar; mesma suíte de testes do `core` passa nos dois.

## 5. Riscos

| Risco | Impacto | Mitigação |
|---|---|---|
| Bloqueio de número | perda do canal de venda | nada de envio automático, lote ou ritmo artificial; o app só lê o que está na tela e insere texto; avisos no app sobre boas práticas; nenhum recurso de lista de transmissão |
| Mudança na página do WhatsApp Web | ponte quebra (contato, inserir texto) | seletores num único arquivo com alternativas; teste diário automático em conta de teste; falha vira aviso claro "função indisponível", nunca ação errada; atualização rápida do app |
| Privacidade e LGPD | dado pessoal de lead (nota, áudio, transcrição) | tudo local; IA e transcrição só com endpoint que a pessoa escolhe; aviso no primeiro uso; apagar dados por contato; exportar dados; nada de telemetria; política de privacidade curta no instalador. Quem usa o app é o controlador dos dados dos seus clientes |
| Termos de uso do WhatsApp | conta suspensa, notificação da Meta | uso como navegador do WhatsApp Web, sem automação de envio, sem imitar o app do celular, sem coleta em massa; não usar a marca WhatsApp no nome nem no ícone; texto "não é afiliado ao WhatsApp nem à Meta" |
| Verificação OAuth do Google | app distribuído com escopo de agenda exige verificação, tela de aviso e prazo de semanas | v3 começa com link e `.ics` (sem OAuth); OAuth só para uso próprio (app em modo teste com até 100 usuários) ou após verificação |
| Assinatura de código Windows | SmartScreen alerta "editor desconhecido"; antivírus pode barrar | certificado de assinatura (OV ou assinatura em nuvem); até lá, instruções claras no download e hash publicado |
| Assinatura e notarização Mac | sem assinatura o Mac bloqueia o app | conta Apple Developer (anual) e notarização no build; sem isso, Mac fica fora da distribuição pública |
| Agente no modo visualizador usando canal não oficial | bloqueio do número do agente | recomendar API oficial para agentes; o app mostra no selo qual canal o agente usa |

## 6. Decisões que ficam com o Jorge

1. **Agenda na v3: link e `.ics` ou OAuth do Google?** Recomendação: link + `.ics` para todos; OAuth só no uso próprio (modo teste). Verificação do Google só se houver demanda real.
2. **Assinatura de código: comprar certificado Windows e conta Apple antes de distribuir?** Recomendação: Windows sim antes da distribuição pública; Mac só quando houver pedido de usuário de Mac.
3. **Modo visualizador para o closer: ligar pela API oficial ou pela Evolution?** Recomendação: API oficial (fluxo 5 via Nexus), porque a Evolution tem risco próprio de bloqueio.
4. **Código aberto ou fechado?** Recomendação: código aberto com a licença da seção 7; gera confiança (as pessoas veem que não há envio automático) e protege o crédito.
5. **Distribuição: site próprio ou também loja de extensões na v4?** Recomendação: site da JM Ads para o app; loja Chrome só depois de estável, porque a revisão da loja atrasa correções.

## 7. Licença sugerida

**MIT com cláusula de atribuição visível**, em arquivo `LICENSE` e `NOTICE`:

- Uso, cópia, modificação e redistribuição livres, inclusive comercial.
- Condição: manter o aviso "Feito por JM Ads (@jorgemaster.ads)" na tela "Sobre" e no rodapé do painel de qualquer versão distribuída, e manter o arquivo `NOTICE`.
- Sem garantia; uso responsável dos termos do WhatsApp é de quem usa.

Alternativa se o Jorge preferir travar versões fechadas de terceiros: **AGPL-3.0 com seção 7(b)** (exigência de atribuição), que obriga quem distribuir modificações a abrir o código também.

Hoje o `package.json` diz `"license": "UNLICENSED"` e `"private": true`; trocar quando a decisão 4 for tomada.

## Decisões do Jorge (13/10/2026)

1. **Licença:** código aberto, licença MIT com crédito obrigatório "Arthena Hub, por JM Ads (@jorgemaster.ads)" mantido no app e no README.
2. **Agenda:** botão "adicionar ao Google Agenda" e arquivo `.ics` para todos. A conexão direta (OAuth) fica só no uso próprio do Jorge.
3. **Agente closer:** os dois modos. Copiloto no número do Jorge (o agente escreve, o humano envia) e visualizador no número do agente pela API oficial, com botão "assumir conversa".
4. **Assinatura de código:** comprar o certificado do Windows antes de distribuir.
