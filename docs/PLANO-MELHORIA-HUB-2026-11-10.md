> Histórico: IA, Transcrição, Agentes e servidor MCP foram removidos do app em 26/11/2026.

# Plano de melhoria do Arthena Hub (WhatsApp e Instagram), 10/11/2026

Branch: `melhoria/hub-loop`. Executado em loop a cada 20 min, um item por rodada.
Base: auditoria de 09/11/2026 e estudo das extensões mais usadas da Chrome Web Store para WhatsApp Web e Instagram Web.

Legenda: `[ ]` a fazer · `[x]` feito (com commit) · `[?]` parado, depende de decisão do Jorge (pergunta escrita ao lado).

## Regras de cada rodada
- Um item por rodada, ponta a ponta: tela, motor no processo principal, gravação em disco quando houver, teste unitário das regras.
- Antes de implementar, conferir se já existe (Respostas, CRM, Notas, Áudios, IA e Seguidores já existem). Se já existir, melhorar o que falta ou marcar `[x] já existia`.
- Nada de ação em massa no Instagram ou no WhatsApp (seguir/deixar de seguir em lote, envio em massa): risco de bloqueio ou banimento.
- Todo envio de mensagem pede confirmação do usuário.
- Ao fim: `npm run typecheck` e `npm run teste:unitarios` verdes, commit local. Sem push, sem merge e sem instalar.

## Fase 1: bugs que sobraram da auditoria
- [x] B1 (317f84a). Insta `src/insta/pagina/dock-mensagens.ts`: o observer vigia o body inteiro e reescreve class/style que ele mesmo observa (risco de CPU alta). Agendar com requestAnimationFrame, desligar o observer enquanto escreve e só mexer em class/style quando mudar.
- [x] B2 (72ff46d). Insta `src/insta/pagina/botao-baixar.ts`: o resultado do Baixar some quando a barra sai da tela (troca de Reel). Mostrar o resultado num aviso global fixo na página.
- [x] B3 (806d9e0). `src/insta/principal/sessao-instagram.ts`: download que falha no meio deixa arquivo quebrado com o nome final. Gravar em `.parcial`, renomear ao terminar e apagar no erro.
- [x] B4 (e9634e6). Insta `src/insta/pagina/gestos-mouse.ts`: o gesto de recarregar (botão direito em zigue-zague) recarrega sem perguntar e perde rascunho do Direct. Não recarregar com texto digitado numa caixa.
- [x] B5 (55f78db). Auditoria do WhatsApp (`src/whatsapp/*`, `src/desktop/*`): procurar vazamento de listener, observer sem fim, erro engolido, sessão não gravada. Corrigir os 3 piores.

## Fase 2: WhatsApp
- [x] W1 (29e9a1d). Modo privacidade: desfoca lista de conversas, mensagens e fotos até passar o mouse. Liga e desliga por atalho (Ctrl+Shift+X) e em Configurações; a escolha fica guardada.
- [x] W2 (dfef496). Respostas rápidas por atalho: digitar `/` na caixa de mensagem abre a lista das Respostas já cadastradas; Enter insere o texto (não envia).
- [x] W3 (já existia: número por conta na faixa de contas e na barra de tarefas do Windows; o Hub não tem ícone na bandeja). Contador de não lidas por número na barra lateral e no ícone da bandeja.
- [?] W4 (pergunta: hoje o app nunca envia mensagem sozinho. No horário, o app deve ENVIAR sozinho, ou abrir a conversa, pôr o texto na caixa e avisar para você só apertar Enter?). Mensagem agendada: escolher data e hora (DD/MM/YYYY HH:mm, Brasília) numa conversa; o app envia no horário se estiver aberto, avisa se perdeu o horário. Lista de agendadas com cancelar.
- [x] W5 (af7df6a; pelo botão direito no texto selecionado). Traduzir mensagem: botão na mensagem recebida que traduz para português usando a IA já configurada; sem IA configurada, mostra o motivo.

## Fase 3: Instagram
- [x] I1 (faccabb). Respostas rápidas no Direct: as mesmas Respostas do WhatsApp, com `/` na caixa do Direct.
- [x] I2 (6390208). Modo privacidade no Direct (reaproveita W1).
- [x] I3 (f21ffcc). Reels: avançar sozinho para o próximo Reel quando o atual termina (liga e desliga em Configurações, desligado por padrão).
- [x] I4 (e972afd). Seguidores: mostrar a data em que cada pessoa deixou de seguir e a data em que começou a seguir.
- [x] I5 (4c94b4f; carrossel e story já baixavam tudo, faltava a pasta por @). Baixar carrossel inteiro e story de uma vez (todos os arquivos do post), com pasta por @ e data.

## Fora do plano (risco)
- Deixar de seguir em lote, seguir em lote, envio em massa no WhatsApp: podem bloquear a conta.

## Fase 4: rodada contínua (pedido do Jorge em 10/11/2026)
- [x] F1 (76ed4bb). Foto do perfil atualiza sozinha na barra lateral: quando a foto do Instagram (ex.: usuario.exemplo) ou do WhatsApp muda, a barra lateral troca para a nova, sem precisar remover a conta. Foto personalizada escolhida pelo Jorge nunca é trocada.
- [x] A2 (a422f79). Nova auditoria (Insta e WhatsApp): achar e corrigir os 3 piores bugs que ainda existem.
- [?] A3 (as contas em segundo plano já ficam em modo econômico. Para gastar menos memória de verdade, o app teria de pôr para dormir a conta que ficou X minutos sem uso; dormindo, ela não recebe notificação até você abrir. Quer essa opção, desligada por padrão?). Memória com muitas contas: medir e reduzir o consumo das contas em segundo plano sem desconectar nada.
- [x] W6 (b4c335d). WhatsApp: exportar a conversa aberta para um arquivo de texto (Downloads), pelo botão direito.

- [x] X2 (5837dd0; sem teste unitário: o serviço grava em disco e não tem teste hoje). Áudio não se perde quando o registro falha: em `src/desktop/audios-servico.ts` (`salvarCaptura`), apagar o arquivo temporário só depois de gravar `capturas.json`; se a gravação falhar, a próxima tentativa reaproveita a cópia já feita em Documentos, sem criar outra com _2. Teste unitário com a gravação falhando uma vez.
- [x] X1 (fa8bb28). Abrir conversa por número sem salvar contato: no painel, campo para o número com DDD (8 a 15 dígitos, mesma regra de `telefoneValido`) e botão que leva a conta do WhatsApp para `web.whatsapp.com/send?phone=<número>&text=<texto opcional>`, com o texto na caixa e sem enviar. Número inválido mostra aviso antes de abrir.
- [x] X3 (7cd5dcf). Legenda salva junto do download no Instagram: em `src/insta/nucleo/baixar-servico.ts`, gravar um `.txt` com a legenda (`midia.legenda`), mesmo nome da mídia e mesma pasta do @, só quando houver legenda; falha no `.txt` não cancela a mídia. Testes unitários.

- [x] Y2 (ae55810). Estatísticas do Instagram: melhor dia, melhor hora e melhor post contam curtidas escondidas como zero (`src/insta/nucleo/estatisticas.ts`). Tirar esses posts dessas contas, como já é feito com post sem data; teste novo em `tests/unitarios/insta-estatisticas.teste.ts`.
- [x] Y1 (885d5df). WhatsApp "falta responder": quando a última mensagem da conversa aberta é do contato e está sem resposta há mais de 2 horas, mostrar um chip com o tempo no cabeçalho (`src/whatsapp/leitura.ts` e `src/whatsapp/injecao/orquestrador.ts`, perto de `atualizarChip`). Regra de tempo com teste; o chip some quando você responde.
- [ ] Y3. Traduzir no Instagram: no botão direito sobre texto selecionado (Direct ou post) do Arthena Hub (menu do Insta em `src/desktop/janelas.ts`, `abrirMenuDaPaginaInsta`), item "Traduzir para português (IA)" reaproveitando `traduzirParaPortugues` e `itensDeTraducao` do WhatsApp.

Quando não houver item `[ ]`: rodar uma auditoria nova e acrescentar aqui até 3 itens novos (bugs ou melhorias inspiradas em extensões do Chrome), sem ação em massa nem envio automático.
