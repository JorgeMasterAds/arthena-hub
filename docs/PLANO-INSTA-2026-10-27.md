> Histórico: IA, Transcrição, Agentes e servidor MCP foram removidos do app em 26/11/2026.

# Arthena Hub: plano (27/10/2026)

App separado, mesmo repositório. Várias contas do Instagram, cada uma com sessão própria (como um navegador por conta), trocadas pela faixa de fotos à esquerda. Ícone "AINS" com degradê do Instagram. Código novo em `src/insta/`; o Arthena Hub não é alterado.

## Regras do produto (valem para todo módulo)
- Só leitura no Instagram. O app **nunca** segue, deixa de seguir, curte, comenta, envia DM nem posta. Para agir sobre uma pessoa, o app abre o perfil na conta e o usuário clica.
- Leitura de listas é lenta e interrompível: pausa aleatória entre páginas, limite por rodada, para ao primeiro pedido de espera do Instagram e guarda o que já leu.
- Cada conta usa a própria sessão (`persist:conta-<id>`). Nunca misturar dados entre contas.
- Segredos: nada. O app só usa os cookies da sessão da própria conta, dentro do Electron.
- Texto de tela em português do Brasil, simples. Erros com o que fazer. Datas DD/MM/YYYY HH:mm, números com separador de milhar.

## Funções da versão 1
1. **Várias contas**: faixa lateral com foto de perfil (lida da sessão), nome, cor, selo de não lidas, "+" para conta nova, gerenciar (renomear, cor, foto, limpar cache, recarregar, remover com confirmação).
2. **Player turbo** (dentro da página): barra por vídeo com velocidade (0,5x a 3x), volume e mudo, linha do tempo com tempo atual/total, repetir, tela pequena (PiP), avançar/voltar 5 s, atalhos de teclado, velocidade e som padrão lembrados.
3. **Baixar**: botão "Baixar" na página (post, reel, story, carrossel inteiro) e aba com campo de link; salva em `Downloads\ARTHENA Insta\<conta>\`; histórico e abrir pasta.
4. **Seguidores**: sincronizar seguidores e seguindo; listas Não seguem de volta, Eu não sigo de volta, Mútuos, Novos seguidores, Deixaram de seguir (comparando com a sincronização anterior), Todos; busca; exportar CSV; abrir perfil na conta.
5. **Estatísticas**: seguidores, seguindo, posts, média de curtidas e comentários dos últimos 12, engajamento %, melhor post, melhor dia e hora.
6. **Avisos**: selo de não lidas por conta (título da página), aviso do sistema opcional.
7. **Configurações**: painel à direita/esquerda, velocidade e som padrão do player, pasta de downloads, notificações, tema, sobre.

Fora da versão 1: agendar posts, responder DM em massa, seguir/deixar de seguir em lote, qualquer automação de ação.

## Estrutura de arquivos
```
src/insta/
  nucleo/        puro (sem Electron), com testes em tests/unitarios/insta-*.teste.ts
    tipos.ts  canais.ts  api-instagram.ts           contrato (congelado)
    midia.ts  baixar-servico.ts                     download
    seguidores.ts  seguidores-servico.ts            listas, diff, CSV, sincronização
    perfil.ts  estatisticas.ts  estatisticas-servico.ts
    player-regras.ts                                regras puras do player
  pagina/        código que roda dentro da página do Instagram (preload)
    preload.ts  player.ts  botao-baixar.ts  canais-locais.ts
  principal/     processo principal do Electron
  painel/        telas React (faixa de contas, painel, telas/*.tsx)
  preload-painel.ts
```
Build: `electron.vite.insta.config.ts` (saída `out-insta/`), `electron-builder.insta.yml`, scripts `npm run dev:insta`, `build:app:insta`, `build:insta`. Pasta de dados `%APPDATA%\arthena-insta`. Variável de teste `ARTHENA_INSTA_PASTA_TESTE`.

## Pontos de atenção
- A API interna do Instagram Web muda sem aviso. Todo leitor de resposta é tolerante (campo faltando vira "sem dado", nunca quebra) e erro de formato grava diagnóstico em `dados\diagnostico\`.
- Nada foi testado contra uma conta real até o Jorge entrar numa conta no app. Testes automáticos usam respostas falsas no formato conhecido.
- Certificado de assinatura do Windows continua pendente (igual ao Arthena Hub).
