import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'provedor-teste-'));
process.env.DB_PATH = path.join(dir, 'teste.db');
process.env.ADMIN_SENHA = 'senha-de-teste';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;

const { get, run } = await import('../server/db.js');
const { popular } = await import('../server/seed.js');
const svc = await import('../server/services.js');
const ins = await import('../server/insights.js');
const ia = await import('../server/ai.js');
const auth = await import('../server/auth.js');
popular({ demo: true });

test('login aceita senha correta e recusa errada', () => {
  assert.ok(auth.login('admin@provedor.local', 'senha-de-teste')?.token);
  assert.equal(auth.login('admin@provedor.local', 'errada'), null);
});

test('entrada recalcula custo médio e saída baixa estoque', () => {
  const id = Number(run(`INSERT INTO produtos (nome, estoque_atual, estoque_minimo, custo_medio) VALUES ('Teste', 10, 2, 10)`).lastInsertRowid);
  svc.registrarMovimentacao({ produto_id: id, tipo: 'entrada', quantidade: 10, custo_unitario: 20 });
  let p = get('SELECT * FROM produtos WHERE id=?', id);
  assert.equal(p.estoque_atual, 20);
  assert.equal(p.custo_medio, 15);
  svc.registrarMovimentacao({ produto_id: id, tipo: 'saida', quantidade: 19 });
  p = get('SELECT * FROM produtos WHERE id=?', id);
  assert.equal(p.estoque_atual, 1);
  assert.ok(get(`SELECT id FROM alertas WHERE referencia=? AND resolvido=0`, `estoque:${id}`), 'gera alerta de estoque baixo');
  assert.throws(() => svc.registrarMovimentacao({ produto_id: id, tipo: 'saida', quantidade: 5 }), /insuficiente/);
});

test('gerar faturas é idempotente por competência', () => {
  const a = svc.gerarFaturas('2030-01');
  const b = svc.gerarFaturas('2030-01');
  assert.ok(a.criadas > 0);
  assert.equal(b.criadas, 0);
});

test('baixa de fatura desbloqueia cliente sem outras pendências', () => {
  const c = Number(run(`INSERT INTO clientes (nome, plano_id, status) VALUES ('Bloqueado Teste', 1, 'bloqueado')`).lastInsertRowid);
  const f = Number(run(`INSERT INTO faturas (cliente_id, competencia, valor, vencimento) VALUES (?, '2020-01', 99.9, '2020-01-10')`, c).lastInsertRowid);
  const r = svc.baixarFatura(f, { forma_pagamento: 'pix' });
  assert.equal(r.desbloqueado, true);
  assert.equal(get('SELECT status FROM clientes WHERE id=?', c).status, 'ativo');
});

test('concluir OS dá baixa nos materiais de forma atômica', () => {
  const prod = get(`SELECT * FROM produtos WHERE sku='SC-APC'`);
  const os = Number(run(`INSERT INTO ordens_servico (cliente_id, tipo, descricao) VALUES (1, 'reparo', 'teste')`).lastInsertRowid);
  assert.throws(() => svc.concluirOS(os, { solucao: 'x', materiais: [{ produto_id: prod.id, quantidade: 2 }, { produto_id: prod.id, quantidade: 999999 }] }));
  assert.equal(get('SELECT estoque_atual FROM produtos WHERE id=?', prod.id).estoque_atual, prod.estoque_atual, 'rollback total');
  svc.concluirOS(os, { solucao: 'troca de conector', materiais: [{ produto_id: prod.id, quantidade: 2 }] });
  assert.equal(get('SELECT estoque_atual FROM produtos WHERE id=?', prod.id).estoque_atual, prod.estoque_atual - 2);
  assert.equal(get('SELECT status FROM ordens_servico WHERE id=?', os).status, 'concluida');
});

test('motor preditivo produz scores explicados', () => {
  const r = ins.riscoClientes({ limite: 5 });
  assert.equal(r.length, 5);
  for (const c of r) {
    assert.ok(c.risco_cancelamento >= 0 && c.risco_cancelamento <= 100);
    assert.ok(Array.isArray(c.fatores));
  }
  assert.ok(ins.previsaoEstoque().some((p) => p.situacao !== 'ok'));
  assert.ok(ins.saudeRede().find((e) => e.nome === 'OLT Vila Nova').anomalias.length > 0, 'detecta degradação simulada');
  assert.equal(ins.projecaoReceita().projecao.length, 3);
});

test('personalização de mensagem', () => {
  const m = svc.personalizar('Olá {nome}, plano {plano}: {valor_plano}', { nome: 'Maria Silva', plano: 'Fibra 300', valor_plano: 99.9 });
  assert.equal(m, 'Olá Maria, plano Fibra 300: R$ 99,90');
});

test('IA sem credencial responde no modo local', async () => {
  const r = await ia.chat({ mensagem: 'como está o estoque?' }, { id: 1, nome: 'Teste' });
  assert.equal(r.modo, 'local');
  assert.match(r.resposta, /Estoque/);
  const m = await ia.gerarMensagem({ objetivo: 'cobrança de atraso' });
  assert.match(m.mensagem, /\{nome\}/);
});
