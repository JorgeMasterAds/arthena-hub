# Arthena Hub: plano para retomar (13/10/2026)

**Onde estamos:** código da versão 1.1 publicado nas branches `dev` e `main` (mesmo commit, 2381229). A versão 1 segue instalada no PC. Nada foi instalado nem distribuído.

## 1. Estado de cada frente

| Status | Frente | O que já existe | O que falta |
|---|---|---|---|
| ✅ | Transcrição de áudio (Whisper local) | Teste real passou (ffmpeg e modelo) | Nada |
| ✅ | CRM com o Nexus | Conexão, preset, menu de botão direito (mover lead, nota, etiqueta). Teste real só de leitura passou (8 projetos, funil de 6 colunas, 5 leads). 320 testes unitários passaram | Cobertura do menu no teste completo. Telefone só é achado se estiver salvo só com números |
| ✅ | Agentes (closer da Saúde em Contexto) | Conector com leitura real do n8n (224 testes unitários) | Validar a ordem das mensagens na Evolution real |
| 🟡 | Aba Agentes (closer e SDR Instagram) | Backend dos dois conectores concluído | Verificação na tela ainda não feita |
| 🟡 | Integrações (tela, cartões, formulários, barra de ações) | Tela e 6 botões da barra prontos, sem erro nos arquivos novos | Ver a tela rodando (ainda sem captura) |
| ⚠️ | Trilho de contas à esquerda e painel à direita | `janelas.ts` reescrito | Fiação no `index.ts`. Limpar o cabeçalho antigo do registro de canais |
| ⚠️ | Contador de não lidas por conta | Serviço e 41 testes passam | Seletor na página do WhatsApp, badge no trilho, ícone da barra, notificação por conta. O sinal que o agente esperava nunca foi escrito |
| ⚠️ | Botões dentro do WhatsApp Web (Az no cabeçalho, ao lado da caixa, botão direito) | Ações da página e 47 testes passam | Orquestrador (reinjeção com debounce), menu do cabeçalho com chip da etapa, botão ao lado da caixa (só insere), menu de botão direito |
| ⚠️ | MCP próprio do ARTHENA | Servidor local, ferramentas e confirmações (arquivos existem) | Token por conexão. Revogar e desconectar apagam as permissões. Reescrever testes das ferramentas. Agente parou no meio |
| ⚠️ | Lembretes e aba Notas | Motor de lembretes e 41 testes passam | Aba Notas (`Notas.tsx`) |
| ⚠️ | Notas de exemplo e troca de selects | Arquivos de modelos de nota existem | Não verificado (agente parou no meio). Conferir se sobrou select nativo |
| ❌ | Testes de ponta a ponta com Nexus, n8n e Evolution simulados | Nada rodado nesta versão | Escrever e rodar |
| ❌ | Capturas de tela e revisão visual | Nada | Gerar em `docs/design/v1-1/` |
| ❌ | Instalador novo | Nada | `npm run build` |

**Atualização 14/10/2026 (madrugada):** a correção da barra duplicada (commit e0e096a) estava só no código; o app instalado no PC era uma compilação anterior. Conferido em tela com o app novo isolado: faixa só com conta, "+" e engrenagem; painel com um cabeçalho. Instalador `dist\ARTHENA Zap Setup 1.1.0.exe` gerado com a correção (00:11). Falta instalar (aguarda o senhor fechar o app aberto). Teste e2e: 14 de 22 passam; os 8 restantes (C4, C5, C10, C15 a C19) usam o roteiro antigo (IA dentro do cartão de Integrações, menu de conta agora em janela própria) e precisam ser reescritos (item 10).

## 2. Erros conhecidos na checagem de tipos

Três erros, todos em `src/desktop/index.ts` (presentes nas duas branches):
- Linha 99 e linha 209: a variável `servicoPreferencias` está declarada duas vezes. Manter uma só.
- Linha 108: a chamada de criar janelas não passa `preferencias`, que o tipo exige. Passar o serviço criado acima.

## 3. Ordem de trabalho

**Fase A: compilar e passar nos testes**
1. [x] Corrigir os 3 erros do `index.ts` (feito em 13/10).
2. [x] (405 de 405 passando em 13/10) Rodar `npm run teste:unitarios` e corrigir o que falhar (rodar uma vez só: em paralelo, os testes colidem na pasta temporária).
3. [ ] Limpar o cabeçalho antigo do registro de canais.
3b. [x] Microfone: o app recusava a permissão e o áudio não gravava. Liberado só áudio e só para o WhatsApp Web (13/10). Vale depois de instalar a versão nova.

**14/10 (tarde):** categorias de contato (Cliente, Potencial cliente, nova categoria), menu do botão direito no número (renomear, cor, reconectar, limpar cache, remover com duas confirmações), tarefas do contato no Nexus (`create_crm_task`) e lembretes na aba Notas. Gravação de negócio e de tarefa conferida só pelo esquema das ferramentas do Nexus; falta um teste real com um contato do senhor.

**Fase B: terminar o que parou**
4. [ ] MCP próprio: token por conexão; revogar e desconectar apagam as permissões; testes das ferramentas.
5. [ ] Trilho de contas e painel à direita: fiação completa no `index.ts`.
6. [x] Contador de não lidas: título da página, selo na faixa (verificado em 14/10), ícone da barra e notificação por conta. Falta só validar com WhatsApp real.
7. [x] Botões dentro do WhatsApp Web (14/10): botão Az no cabeçalho com chip da etapa, botão de respostas ao lado da caixa, botão direito na lista e na mensagem. Validado no WhatsApp simulado; falta conferir no WhatsApp real (seletores da lista de conversas).
8. [x] Aba Notas e lembretes ligados à tela (14/10).
9. [ ] Notas de exemplo e selects: conferir que não sobrou select nativo.

**Fase C: validar**
10. [ ] Teste de ponta a ponta com Nexus, n8n e Evolution simulados (HTTP local). Incluir o menu do CRM e as ações da página.
11. [ ] Capturas em `docs/design/v1-1/` e revisão visual com o senhor.
12. [ ] `npm run build` e instalador gerado.

**Fase D: entregar (só com autorização)**
13. [ ] Avisar o senhor antes de fechar o app aberto. Instalar com `dist\ARTHENA Zap Setup <versão>.exe /S`.
14. [ ] Senhor testa a versão. Correções seguem pela `dev` e depois pela `main`.
15. [ ] Conferir a integração contínua (CI) depois de cada envio.

## 4. Pendências do senhor

- [ ] Confirmar a remoção do WhatsApp Web do Chrome.
- [ ] Fixar o Arthena Hub na barra de tarefas e desafixar os 3 ícones antigos (o Windows 11 não permite por script).
- [ ] Ler o QR com um número real e testar "Detectar ARTHENA local".
- [ ] Autorizar a limpeza de sessões antigas do Claude (memória do PC).
- [ ] Confirmar se o "agente da JM Ads" é o SDR do Instagram.

## 5. Pendências técnicas antes de distribuir

- Certificado de assinatura do Windows.
- "Criar tarefa" gera só rascunho. O servidor do Nexus tem a ferramenta `create_crm_task`, mas o contrato do CRM ainda não usa.
- 8 vulnerabilidades moderadas no npm audit.
- Pacote do painel com 1,22 MB.
- `contaId` é ignorado em agentes (são globais).
- Contato com identificador `@lid` não mostra número, então não é achado no CRM.
- Histórico de commits antigos ainda não foi revisado. Antes de tornar o repositório público, conferir nomes de terceiros nas mensagens.

## 6. Regras que valem nesta frente

- Nada é enviado sozinho. Sem disparo em massa, sem resposta automática, sem envio sem clique humano.
- Push ou merge na `main` só com pedido explícito do senhor.
- Nada é instalado sem aviso prévio ao senhor.
- Nome de concorrente ou de terceiro não entra no repositório.
