# Arthena Hub

Central para WhatsApp Web e Instagram Web com várias contas. No WhatsApp, cada número fica numa aba, com a sua própria sessão de login, notas por contato, áudios capturados, transcrição local, assistente ARTHENA e respostas prontas.

**Crédito obrigatório:** qualquer uso, cópia ou distribuição deve manter visível o crédito **"Arthena Hub, por JM Ads (@jorgemaster.ads)"** na interface (rodapé e janela Sobre) e na documentação. Veja o arquivo `LICENSE`.

## O que o app faz

- **Contas:** cada número tem aba própria, nome e cor editáveis. "+ Conectar número" adiciona outro. Só a aba ativa roda sem limite de processamento; as outras ficam com a execução reduzida. Remover um número pede confirmação e apaga a sessão e os dados dele.
- **Notas:** uma nota por contato e por conta, com salvamento automático.
- **Áudios:** os áudios de voz tocados ou carregados na conversa são guardados. Você decide salvar e pode transcrever localmente.
- **ARTHENA:** resumir a conversa, sugerir resposta, criar rascunho de tarefa ou fazer um pedido livre. A resposta pode ser copiada ou colocada na caixa de texto do WhatsApp.
- **Respostas prontas:** frases com atalho. Inserir coloca o texto na caixa, sem enviar.
- **Notas rápidas:** na aba Notas, carimbo de data e hora, modelos de nota e a lista de todas as notas com busca. O botão direito na conversa acrescenta trechos à nota do contato. A nota fica ligada ao telefone do contato quando ele é conhecido.
- **CRM (Nexus):** o painel acha o lead da conversa aberta pelo telefone (com ou sem formatação, com ou sem o 9), por @lid ou pelo vínculo gravado, e permite mover etapa, anotar, etiquetar e criar tarefa.

### Instagram (no Arthena Hub)

- **Várias contas**, cada uma com a própria sessão, abas por conta e Modo pausa.
- **Player turbo:** velocidade, barra de tempo e volume. O volume e o mudo escolhidos valem para todos os vídeos (trocar de Reels não volta o volume). Em Reels e stories, as setas trocam de vídeo; Shift + setas mexem no volume e no tempo.
- **Baixar:** post, reel, story e carrossel, pelo botão na página ou pelo link.
- **Modo celular:** o botão de celular na barra de abas abre a conta como se fosse um celular, com as funções que o Instagram só mostra no celular (criar story pela galeria, por exemplo).
- **Postar no story:** na aba Baixar, "Postar este post no meu story" baixa o post aberto, copia o caminho do arquivo e abre a aba celular. Você cria o story, cola o caminho na janela de escolher arquivo e publica.
- **Seguidores:** lê seguidores e seguindo da conta devagar e mostra Não seguem de volta, Eu não sigo de volta, Mútuos, Novos seguidores e Deixaram de seguir. Leitura interrompida não apaga a última leitura completa. Exporta CSV (respeitando a busca).
- **Extrair lista aberta:** abra os seguidores ou quem segue de qualquer perfil na página e salve a lista em CSV.
- **Estatísticas:** seguidores, médias, engajamento, melhor post, melhor dia e faixa de horário, e o crescimento de seguidores (variação de 7 e 30 dias, com gráfico).
- **Proteção da conta:** quando o Instagram pede para esperar, o app para. Avisos repetidos no mesmo dia aumentam a espera (1 h, 2 h, 6 h, 24 h). Pedido de verificação da conta para tudo por pelo menos 6 h.

No Instagram o app **só lê e prepara**: nunca segue, deixa de seguir, curte, comenta, envia direct nem publica sozinho.

O app **nunca envia mensagens sozinho**. Ele só escreve na caixa de texto; o envio é sempre feito por você.

## Como rodar (desenvolvimento)

Requisitos: Node.js 22 ou mais recente e npm.

```bash
npm install
npm run dev
```

O primeiro `npm install` baixa o Electron, que é grande.

## Como gerar o instalador

- **Windows (instalador NSIS, para o usuário escolher a pasta e ganhar atalho no Menu Iniciar):**
  ```bash
  npm run build
  ```
  O arquivo sai em `dist\`.
- **macOS (imagem .dmg):** a configuração já existe, mas o `.dmg` só é gerado num Mac:
  ```bash
  npm run build:mac
  ```

## Onde ficam os dados

| Item | Windows | macOS |
|---|---|---|
| Configurações, contas, notas, respostas, capturas | `%APPDATA%\arthena-zap\dados` | `~/Library/Application Support/arthena-zap/dados` |
| Sessões do WhatsApp de cada conta | `%APPDATA%\arthena-zap\Partitions` | `~/Library/Application Support/arthena-zap/Partitions` |
| Áudios salvos | `Documentos\ARTHENA Zap\Audios\<conta>\<contato>\` | `~/Documents/ARTHENA Zap/Audios/<conta>/<contato>/` |

A chave da API da ARTHENA **não** fica em arquivo: ela é guardada no cofre do sistema (armazenamento seguro do Windows ou do macOS).

## Configurações

Na tela **Configurações** (ícone de engrenagem no topo do painel):

- **Inteligência artificial (ARTHENA):** endereço da API no formato de chat completions, nome do modelo e chave. O botão **Detectar ARTHENA local** lê o arquivo de configuração do núcleo local, se ele existir. Também é possível escolher o arquivo manualmente.
- **Transcrição de áudio:** caminho do transcritor. Use **Detectar automaticamente** ou escolha o executável. Os transcritores aceitos são o `faster-whisper` (Python) e o Whisper de linha de comando.
- **Pasta dos áudios:** mostra onde os áudios salvos ficam e abre a pasta.

Para transcrever, instale um dos transcritores. Ele usa modelos locais e **não baixa modelo sozinho**: rode uma vez, com conexão, para o modelo ficar no cache. Exemplo com o faster-whisper:

```bash
python -m pip install faster-whisper
python -c "from faster_whisper import WhisperModel; WhisperModel('small')"
```

## Ajustar os seletores do WhatsApp

O WhatsApp Web muda a estrutura da página com frequência. Os seletores ficam num único arquivo: `src/whatsapp/seletores.ts`. Se a leitura do nome do contato, das mensagens ou da caixa de texto parar de funcionar, ajuste esse arquivo. A leitura e a inserção de texto ficam em `src/whatsapp/`.

## Testes

```bash
npm run teste
```

O teste compila o app, abre o Electron e usa uma pasta temporária em `tests\e2e\.tmp` (ignorada pelo git). Ele usa um núcleo simulado e um arquivo de configuração de teste, então **não toca nos seus dados reais**. Ele não faz login no WhatsApp; a conexão real por QR code precisa ser testada à mão.

Outros comandos:

- `npm run teste:unitarios`: testes unitários (rápidos, sem Electron).
- `npm run teste:insta`: ponta a ponta do Instagram com páginas simuladas.

No Linux sem tela (servidor ou container), rode com tela virtual e um chaveiro do sistema (a chave da IA vai para o cofre):

```bash
dbus-run-session -- sh -c "printf x | gnome-keyring-daemon --unlock --components=secrets >/dev/null; xvfb-run -a node tests/e2e/teste-e2e.mjs"
```

## Estrutura do código

- `src/core/`: regras e tipos sem Electron (contas, notas, respostas, IA, configuração). Pode ser reaproveitado, por exemplo, numa extensão de navegador.
- `src/desktop/`: processo principal do Electron (janelas, contas, arquivos, cofre, detecção de transcritor, IPC).
- `src/whatsapp/`: ponte das páginas do WhatsApp (leitura, inserção de texto e captura de áudio).
- `src/painel/`: interface React do painel.
- `tests/e2e/`: teste ponta a ponta.

## Limitações conhecidas

- O ícone ainda é o padrão do Electron. Falta o logotipo oficial.
- O instalador não é assinado. O Windows pode mostrar aviso de editor desconhecido. Para distribuir no macOS, é preciso assinar e notarizar.
- O botão "Criar tarefa" gera o rascunho; nada é criado em outro sistema.

## Licença

MIT com exigência de crédito. Veja `LICENSE`.
