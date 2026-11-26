/**
 * Respostas prontas que vêm instaladas na primeira execução. Depois disso a lista é só do usuário.
 * Os textos usam as variáveis de respostas.ts: {saudacao}, {primeiro_nome}, {nome} e {meu_nome}.
 */
export const RESPOSTAS_PADRAO: readonly { titulo: string; atalho: string; texto: string }[] = [
  {
    titulo: 'Primeiro contato (anúncio/formulário)',
    atalho: '/oi',
    texto: '{saudacao} {primeiro_nome}, tudo bem? Aqui é {meu_nome}. Recebi seu cadastro e vim falar com você. Me conta, o que você está buscando resolver hoje?',
  },
  {
    titulo: 'Perguntou o preço logo de cara',
    atalho: '/preco',
    texto: 'Te passo o valor sim. Ele depende do que você precisa e não quero te mandar a opção errada. Pra que você vai usar?',
  },
  {
    titulo: 'Retomar conversa parada há 1 dia',
    atalho: '/retomar',
    texto: 'Oi {primeiro_nome}, passando pra ver se ficou alguma dúvida da nossa conversa de ontem. O que ficou faltando pra você decidir?',
  },
  {
    titulo: 'Retomar conversa parada há 1 semana',
    atalho: '/sumido',
    texto: 'Oi {primeiro_nome}, tudo certo por aí? Faz uma semana que a gente conversou e lembrei de você 🙂 Isso ainda está nos seus planos ou mudou alguma coisa?',
  },
  {
    titulo: 'Envio de proposta ou orçamento',
    atalho: '/proposta',
    texto: '{saudacao} {primeiro_nome}, segue a proposta que montei com base no que você me contou. Olha com calma e me diz se faz sentido pra você.',
  },
  {
    titulo: 'Convite para ligação rápida',
    atalho: '/ligacao',
    texto: 'Oi {primeiro_nome}, por mensagem fica difícil te explicar direito. Topa uma ligação rápida de uns 15 minutos? Me diz o melhor horário pra você hoje ou amanhã.',
  },
  {
    titulo: 'Lembrete no dia da reunião',
    atalho: '/lembrete',
    texto: '{saudacao} {primeiro_nome}, passando pra lembrar da nossa conversa marcada pra hoje. Segue de pé no horário combinado?',
  },
  {
    titulo: 'Cliente disse "vou pensar"',
    atalho: '/pensar',
    texto: 'Tranquilo {primeiro_nome}, pensa com calma. Pra eu te ajudar nisso, tem alguma dúvida que eu possa tirar agora ou é mais uma questão de momento?',
  },
  {
    titulo: 'Boas-vindas depois da compra',
    atalho: '/bemvindo',
    texto: 'Oi {primeiro_nome}, que bom ter você com a gente! 🎉 Valeu pela confiança. Qualquer dúvida no começo, me chama aqui direto. Pra eu te ajudar melhor, o que você quer resolver primeiro?',
  },
  {
    titulo: 'Pedir indicação ou depoimento',
    atalho: '/indicacao',
    texto: 'Oi {primeiro_nome}, que bom saber que está dando certo pra você! Posso te pedir um favor? Me conta em poucas linhas ou num áudio como está sendo. E se lembrar de alguém que também precisa, pode passar meu contato.',
  },
];
