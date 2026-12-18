import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import net from 'node:net';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'provedor-assist-'));
process.env.DB_PATH = path.join(dir, 'teste.db');
process.env.ADMIN_SENHA = 'senha-de-teste';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
delete process.env.WHATSAPP_WEBHOOK_URL;
delete process.env.TELEGRAM_BOT_TOKEN;

const { get, run } = await import('../server/db.js');
const { popular } = await import('../server/seed.js');
const mk = await import('../server/mikrotik.js');
const noc = await import('../server/noc.js');
const at = await import('../server/atendente.js');
popular({ demo: false });

// ---------- RB falsa que fala o protocolo da API do RouterOS ----------
const responder = (sock, ...sentencas) => { for (const s of sentencas) sock.write(mk.codificarSentenca(s)); };
const rbFalsa = net.createServer((sock) => {
  let buf = Buffer.alloc(0), palavras = [];
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    let pos = 0, r;
    while ((r = mk.lerPalavra(buf, pos))) {
      pos = r[1];
      if (r[0] !== '') { palavras.push(r[0]); continue; }
      const [cmd, ...args] = palavras; palavras = [];
      const tem = (a) => args.includes(a);
      if (cmd === '/login') responder(sock, tem('=password=certa') ? ['!done'] : ['!trap', '=message=invalid user name or password (6)'], ...(tem('=password=certa') ? [] : [['!done']]));
      else if (cmd === '/system/resource/print') responder(sock, ['!re', '=cpu-load=12', '=total-memory=1000', '=free-memory=400', '=uptime=1w2d3h4m5s', '=version=7.16', '=board-name=CCR2004'], ['!done']);
      else if (cmd === '/system/health/print') responder(sock, ['!re', '=name=temperature', '=value=48'], ['!done']);
      else if (cmd === '/interface/print') responder(sock, ['!re', '=name=sfp1', '=type=ether', '=running=true', '=disabled=false', '=rx-byte=10', '=tx-byte=20', '=link-downs=1', '=comment=Link operadora'], ['!re', '=name=<pppoe-joao>', '=type=pppoe-in', '=running=true', '=disabled=false'], ['!done']);
      else if (cmd === '/ppp/active/print' && tem('=count-only=')) responder(sock, ['!done', '=ret=3']);
      else if (cmd === '/ppp/active/print' && tem('?name=joao')) responder(sock, ['!re', '=.id=*A', '=name=joao', '=address=100.64.0.9', '=uptime=2h3m', '=caller-id=AA:BB'], ['!done']);
      else if (cmd === '/ppp/active/print') responder(sock, ['!done']);
      else if (cmd === '/quit') { responder(sock, ['!fatal', 'session terminated on request']); sock.end(); }
      else responder(sock, ['!trap', '=message=no such command'], ['!done']);
    }
    buf = buf.subarray(pos);
  });
});
await new Promise((ok) => rbFalsa.listen(0, '127.0.0.1', ok));
const porta = rbFalsa.address().port;
after(() => rbFalsa.close());
const eqReal = { id: 0, nome: 'RB teste', modo_monitor: 'mikrotik', ip: '127.0.0.1', api_porta: porta, api_usuario: 'noc', api_senha: 'certa' };

test('codificação de tamanho do protocolo ida e volta', () => {
  for (const n of [0, 0x7f, 0x80, 0x3fff, 0x4000, 0x1fffff, 0x200000]) {
    const pal = 'x'.repeat(n);
    const buf = mk.codificarSentenca([pal]);
    const [lida, pos] = mk.lerPalavra(buf, 0);
    assert.equal(lida.length, n);
    assert.equal(buf[pos], 0);
  }
});

test('lê CPU, memória, temperatura, interfaces e PPPoE da RB pela API', async () => {
  const c = await mk.coletarRB(eqReal);
  assert.equal(c.cpu, 12);
  assert.equal(c.mem_pct, 60);
  assert.equal(c.temperatura, 48);
  assert.equal(c.pppoe_ativos, 3);
  assert.equal(c.uptime_seg, 7 * 86400 + 2 * 86400 + 3 * 3600 + 4 * 60 + 5);
  assert.deepEqual(c.interfaces.map((i) => i.nome), ['sfp1']); // interface dinâmica do PPPoE é ignorada
  const s = await mk.sessaoPPPoE(eqReal, 'joao');
  assert.equal(s.online, true);
  assert.equal(s.ip, '100.64.0.9');
});

test('senha errada da API gera erro claro', async () => {
  await assert.rejects(mk.coletarRB({ ...eqReal, api_senha: 'errada' }), /Usuário ou senha da API/);
});

test('uptime em formatos do RouterOS v6 e v7', () => {
  assert.equal(mk.uptimeSegundos('2d03:04:05'), 2 * 86400 + 3 * 3600 + 4 * 60 + 5);
  assert.equal(mk.uptimeSegundos('45s'), 45);
});

test('NOC abre incidente de queda em massa e resolve quando volta', async () => {
  const id = Number(run(`INSERT INTO equipamentos (nome, tipo, ip, modo_monitor) VALUES ('BNG teste','concentrador','10.9.9.9','tcp')`).lastInsertRowid);
  const eq = get('SELECT * FROM equipamentos WHERE id=?', id);
  const ifs = (ativa) => [{ nome: 'sfp-uplink', tipo: 'ether', ativa, desabilitada: false, comentario: 'Link operadora' }];
  const base = { cpu: 10, mem_pct: 50, temperatura: 45, uptime_seg: 100000 };
  for (let i = 0; i < 3; i++) await noc.analisarColeta(eq, { ...base, uptime_seg: 100000 + i * 60, pppoe_ativos: 100, interfaces: ifs(true) });
  await noc.analisarColeta(eq, { ...base, uptime_seg: 100300, pppoe_ativos: 40, interfaces: ifs(false) });
  await noc.aguardarTratamentos();
  const queda = get(`SELECT * FROM incidentes WHERE referencia=?`, `ppp:${id}`);
  assert.equal(queda.status, 'aberto');
  assert.equal(queda.severidade, 'critico');
  assert.match(queda.analise, /100 para 40/);
  assert.equal(get(`SELECT status FROM incidentes WHERE referencia=?`, `if:${id}:sfp-uplink`).status, 'aberto');
  await noc.analisarColeta(eq, { ...base, uptime_seg: 100360, pppoe_ativos: 97, interfaces: ifs(true) });
  await noc.aguardarTratamentos();
  assert.equal(get(`SELECT status FROM incidentes WHERE referencia=?`, `ppp:${id}`).status, 'resolvido');
  assert.equal(get(`SELECT status FROM incidentes WHERE referencia=?`, `if:${id}:sfp-uplink`).status, 'resolvido');
  // reinício detectado pela queda do uptime
  await noc.analisarColeta(eq, { ...base, uptime_seg: 30, pppoe_ativos: 97, interfaces: ifs(true) });
  await noc.aguardarTratamentos();
  assert.ok(get(`SELECT id FROM incidentes WHERE equipamento_id=? AND tipo='reinicio'`, id));
});

test('atendente identifica o cliente, informa fatura e passa para humano', async () => {
  const plano = Number(run(`INSERT INTO planos (nome, download_mbps, upload_mbps, valor) VALUES ('Fibra 300',300,150,99.9)`).lastInsertRowid);
  const cid = Number(run(`INSERT INTO clientes (nome, cpf_cnpj, whatsapp, plano_id, status, login_pppoe) VALUES ('Maria Souza','123.456.789-09','(11) 98765-4321',?, 'ativo','maria')`, plano).lastInsertRowid);
  run(`INSERT INTO faturas (cliente_id, competencia, valor, vencimento) VALUES (?, '2026-11', 99.9, '2026-11-10')`, cid);
  const r1 = await at.receberMensagem({ telefone: '5511987654321', texto: 'quero a segunda via do boleto', enviar: false });
  assert.match(r1.resposta, /Maria/);
  assert.match(r1.resposta, /99,90/);
  const r2 = await at.receberMensagem({ telefone: '5511987654321', texto: 'quero falar com um atendente', enviar: false });
  assert.equal(r2.status, 'humano');
  const r3 = await at.receberMensagem({ telefone: '5511987654321', texto: 'oi?', enviar: false });
  assert.equal(r3.resposta, null); // conversa está com uma pessoa
});

test('número desconhecido é identificado pelo CPF', async () => {
  const r1 = await at.receberMensagem({ telefone: '5521999990000', texto: 'oi', enviar: false });
  assert.match(r1.resposta, /CPF/);
  const r2 = await at.receberMensagem({ telefone: '5521999990000', texto: '123.456.789-09', enviar: false });
  assert.match(r2.resposta, /Maria/);
});

test('lê webhooks da Evolution API e Z-API', () => {
  assert.deepEqual(at.lerWebhook({ data: { key: { remoteJid: '5511999999999@s.whatsapp.net', fromMe: false }, message: { conversation: 'oi' } } }), { telefone: '5511999999999', texto: 'oi' });
  assert.deepEqual(at.lerWebhook({ phone: '5511888888888', text: { message: 'boleto' } }), { telefone: '5511888888888', texto: 'boleto' });
  assert.equal(at.lerWebhook({ data: { key: { remoteJid: 'x@s', fromMe: true }, message: {} } }), null);
});
