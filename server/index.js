'use strict';

const { createApp } = require('./app');

const port = Number(process.env.PORT) || 3000;
const { server } = createApp();

server.listen(port, '0.0.0.0', () => {
  const pub = process.env.PUBLIC_URL || `（未設定 PUBLIC_URL，QR 會用這次請求的網址）`;
  console.log(`糰子快答 MochiQuiz 聽在 0.0.0.0:${port}`);
  console.log(`PUBLIC_URL ${pub}`);
});
