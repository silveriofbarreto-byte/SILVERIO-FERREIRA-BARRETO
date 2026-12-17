'use strict';
// Versão para clientes: sem planilha fixa, cria a planilha na primeira instalação.
const test = require('node:test'); const assert = require('node:assert'); const path = require('path');
process.env.GS = path.join(__dirname, '..', 'SILVERIOTECH-v2.5-para-clientes.gs');
const { criarGoogle } = require('./sim.cjs');
test('versão para clientes cria a própria planilha e usa nome genérico', () => {
  const g = criarGoogle(); const c = g.ctx;
  let criou = 0; const ss = g.ss;
  ss.getSheets = ss.getSheets || (() => Object.keys(ss.abas).map(n => Object.assign(ss.getSheetByName(n), { getName: () => n })));
  g.ctx.SpreadsheetApp.openById = id => { if (id !== 'NOVA') throw new Error('planilha de outro dono'); return ss; };
  g.ctx.SpreadsheetApp.getActiveSpreadsheet = () => null;
  g.ctx.SpreadsheetApp.create = nome => { criou++; ss.getId = () => 'NOVA'; return ss; };
  assert.equal(c.PLANILHA_ID, '');
  c.instalar_();
  assert.equal(criou, 1);
  assert.equal(g.props['planilha_id'], 'NOVA');
  assert.equal(c.nomeProvedor_(), 'Meu Provedor');
  assert.equal(c.situacaoAcesso().temGestor, false);
  const r = c.criarPrimeiroGestor('Dono Cliente', 'dono@cliente.com', 'Senha#2026forte', 'x');
  const tk = (r && r.token) || c.entrar('dono@cliente.com', 'Senha#2026forte').token;
  assert.ok(c.carregarTudo(tk).estoque);
  assert.doesNotMatch(c.paginaHtml_(), /Internet a Jato/);
});
