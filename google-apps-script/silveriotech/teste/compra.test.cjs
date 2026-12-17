'use strict';
const test = require('node:test'); const assert = require('node:assert');
const { criarGoogle } = require('./sim.cjs');
const FOTO = 'data:image/jpeg;base64,' + Buffer.from('foto').toString('base64');
function preparar() {
  const g = criarGoogle(); const c = g.ctx;
  const r = c.criarPrimeiroGestor('Silvério Gestor', 'gestor@exemplo.com', 'Senha#2026forte', 'x');
  const tk = (r && r.token) || c.entrar('gestor@exemplo.com', 'Senha#2026forte').token;
  c.salvarLinha(tk, 'Estoque', null, { 'Código': 'CABO-T', 'Produto': 'Cabo teste', 'Categoria': 'Cabo / Fibra', 'Unidade': 'm', 'Custo unitário (R$)': 0.5, 'Controle por serial': 'Não' });
  c.salvarTecnico(tk, null, { 'Nome': 'Carlos', 'Limite em mãos (R$)': 1 }, '1234');
  c.salvarLinha(tk, 'Clientes', null, { 'Nome': 'Ana Lima', 'Status': 'Ativo' });
  return { g, c, tk };
}
const base = { foto: FOTO, loja: 'Loja X', nota: '123', valor: '50,00', destino: 'Almoxarifado (estoque)', justificativa: 'faltou cabo na rua para instalação', itens: [{ codigo: 'CABO-T', quantidade: 20 }] };
test('compra na loja no SILVERIOTECH', () => {
  const { g, c, tk } = preparar();
  assert.throws(() => c.registrarCompra(tk, Object.assign({}, base, { foto: '' })), /foto da nota/);
  assert.throws(() => c.registrarCompra(tk, Object.assign({}, base, { justificativa: 'x' })), /Explique/);
  assert.match(c.registrarCompra(tk, base), /CMP-0001 registrada.*MOV-.*despesas/);
  let d = c.carregarTudo(tk);
  assert.equal(d.compras[0]['Situação'], 'Lançada');
  assert.match(d.compras[0]['Quem comprou'], /Silvério Gestor/);
  assert.equal(d.estoque.find(e => e['Código'] === 'CABO-T')['Saldo atual'], 20);
  // técnico (PIN) compra; nada entra antes da conferência; limite e PIN não travam a compra conferida
  const tt = 'TT-CARLOS'; g.cache['tt_' + tt] = 'Carlos';
  assert.match(c.registrarCompraTecnico(tt, Object.assign({}, base, { itens: [{ codigo: 'CABO-T', quantidade: 30 }] })), /CMP-0002 enviada/);
  d = c.carregarTudo(tk);
  assert.equal(d.compras[1]['Situação'], 'A conferir');
  assert.equal(d.estoque.find(e => e['Código'] === 'CABO-T')['Saldo atual'], 20);
  assert.equal(c.meuMaterial(tt).compras[0].situacao, 'A conferir');
  assert.throws(() => c.conferirCompra(tt, 'CMP-0002', true), /SESSAO_EXPIRADA/);
  assert.match(c.conferirCompra(tk, 'CMP-0002', true, '', false), /conferida.*Carlos/);
  assert.throws(() => c.conferirCompra(tk, 'CMP-0002', true), /já foi conferida/);
  const m = c.meuMaterial(tt);
  assert.equal(m.compras[0].situacao, 'Conferida');
  assert.equal(m.itens['CABO-T'].qtd, 30);
  // doPost aceita as novas funções
  const r = JSON.parse(c.doPost({ postData: { contents: JSON.stringify({ fn: 'registrarCompra', args: ['x', base] }) } }).t);
  assert.match(r.erro, /SESSAO_EXPIRADA/);
});
