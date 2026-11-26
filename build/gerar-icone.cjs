// Gera build/icon.png (1024) e build/icon.ico a partir de build/icon.svg usando Electron
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const pasta = __dirname;
const TAMANHOS_ICO = [256, 128, 64, 48, 32, 16];

function montarIco(imagens) {
  const cabecalho = Buffer.alloc(6);
  cabecalho.writeUInt16LE(0, 0);
  cabecalho.writeUInt16LE(1, 2);
  cabecalho.writeUInt16LE(imagens.length, 4);
  const entradas = [];
  let deslocamento = 6 + imagens.length * 16;
  for (const { tamanho, png } of imagens) {
    const entrada = Buffer.alloc(16);
    entrada.writeUInt8(tamanho >= 256 ? 0 : tamanho, 0);
    entrada.writeUInt8(tamanho >= 256 ? 0 : tamanho, 1);
    entrada.writeUInt16LE(1, 4);
    entrada.writeUInt16LE(32, 6);
    entrada.writeUInt32LE(png.length, 8);
    entrada.writeUInt32LE(deslocamento, 12);
    deslocamento += png.length;
    entradas.push(entrada);
  }
  return Buffer.concat([cabecalho, ...entradas, ...imagens.map((imagem) => imagem.png)]);
}

app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(pasta, 'icon.svg'), 'utf8');
  const janela = new BrowserWindow({ width: 1024, height: 1024, show: false, frame: false, transparent: true, useContentSize: true });
  await janela.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`)}`);
  await new Promise((resolver) => setTimeout(resolver, 500));
  const imagem = await janela.webContents.capturePage({ x: 0, y: 0, width: 1024, height: 1024 });
  fs.writeFileSync(path.join(pasta, 'icon.png'), imagem.toPNG());
  const imagens = TAMANHOS_ICO.map((tamanho) => ({
    tamanho,
    png: imagem.resize({ width: tamanho, height: tamanho, quality: 'best' }).toPNG()
  }));
  fs.writeFileSync(path.join(pasta, 'icon.ico'), montarIco(imagens));
  console.log('Ícones icon.png e icon.ico gerados com sucesso!');
  app.quit();
});
