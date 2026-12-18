import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { get } from './db.js';
import { api } from './routes.js';
import { iniciarMonitor } from './monitor.js';
import { varreduraIA } from './insights.js';
import { iaConfigurada } from './ai.js';
import { popular } from './seed.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORTA = Number(process.env.PORT || 3000);

// Banco vazio na primeira execução: cria usuário admin e dados de demonstração.
if (!get('SELECT id FROM usuarios LIMIT 1')) popular({ demo: process.env.SEM_DEMO !== '1' });

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});
app.use('/api', api);
app.use(express.static(path.join(here, '..', 'public')));
app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(here, '..', 'public', 'index.html')));

let ciclos = 0;
iniciarMonitor(undefined, () => { if (++ciclos % 5 === 0) varreduraIA(); });

app.listen(PORTA, () => {
  console.log(`Provedor IA rodando em http://localhost:${PORTA}`);
  console.log(`IA generativa (Claude): ${iaConfigurada() ? 'ATIVA' : 'desativada — defina ANTHROPIC_API_KEY (o motor preditivo local continua funcionando)'}`);
});
