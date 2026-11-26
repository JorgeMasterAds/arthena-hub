/**
 * Nome do produto e assinatura mostrados ao usuário (rodapé, janela Sobre e informações do app).
 * Fonte única para o nome não divergir de novo depois de um renome. Deve ser igual ao productName do package.json.
 */
export const NOME_APP = 'Arthena Hub';
export const AUTOR_APP = 'JM Ads';
export const INSTAGRAM_AUTOR = '@jorgemaster.ads';
/** "Arthena Hub, por JM Ads": o @ do Instagram vem logo depois, como link. */
export const ASSINATURA_APP = `${NOME_APP}, por ${AUTOR_APP}`;
