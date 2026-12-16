'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { criarGoogle } = require('./simulador-google.cjs');

function entrar(g) { return g.ctx.criarSenha('senha123').token; }

test('senha: cria, entra, recusa errada e bloqueia sem token', () => {
  const g = criarGoogle();
  assert.equal(g.ctx.situacaoAcesso().temSenha, false);
  const tk = entrar(g);
  assert.ok(tk);
  assert.throws(() => g.ctx.criarSenha('outra123'), /já foi criada/);
  assert.throws(() => g.ctx.entrar('errada'), /incorreta/);
  assert.ok(g.ctx.entrar('senha123').token);
  assert.throws(() => g.ctx.carregarTudo('token-falso'), /SESSAO_EXPIRADA/);
  // abas novas e RB demo criadas na instalação
  assert.ok(g.ss.abas['RBs'] && g.ss.abas['Incidentes'] && g.ss.abas['Leituras RB']);
  assert.equal(g.ctx.carregarTudo(tk).rbs[0]['Nome'], 'RB Demonstração');
});

test('doPost: só funções permitidas e com token', () => {
  const g = criarGoogle();
  const tk = entrar(g);
  const r = JSON.parse(g.ctx.doPost({ postData: { contents: JSON.stringify({ fn: 'carregarTudo', args: [tk] }) } }).t);
  assert.equal(r.ok, true);
  const r2 = JSON.parse(g.ctx.doPost({ postData: { contents: JSON.stringify({ fn: 'monitorar', args: [] }) } }).t);
  assert.equal(r2.ok, false);
  const r3 = JSON.parse(g.ctx.doPost({ postData: { contents: JSON.stringify({ fn: 'carregarTudo', args: ['x'] }) } }).t);
  assert.match(r3.erro, /SESSAO_EXPIRADA/);
});

test('cadastro não escreve nas colunas com fórmula e gera faturas do mês', () => {
  const g = criarGoogle();
  const tk = entrar(g);
  g.ctx.salvarLinha(tk, 'Clientes', null, { 'Nome': 'Ana Lima', 'WhatsApp': '(11) 98888-7777', 'Plano': 'Fibra 300 Mega', 'Dia de vencimento': 10, 'Status': 'Ativo', 'Login PPPoE': 'ana', 'Valor do plano (R$)': 'HACK', 'Bairro': 'Centro', 'Equipamento': 'OLT Centro' });
  g.ctx.salvarLinha(tk, 'Clientes', null, { 'Nome': 'Bruno Reis', 'Plano': 'Fibra 500 Mega', 'Dia de vencimento': 5, 'Status': 'Ativo' });
  const d = g.ctx.carregarTudo(tk);
  assert.equal(d.clientes.length, 2);
  assert.equal(d.clientes[0]['Valor do plano (R$)'], 99.9); // a fórmula manda, não o "HACK"
  assert.equal(g.ctx.gerarFaturasDoMes(tk, '01/2020'), 2);
  assert.equal(g.ctx.gerarFaturasDoMes(tk, '01/2020'), 0); // não duplica
  const f = g.ctx.carregarTudo(tk).faturas;
  assert.equal(f.length, 2);
  assert.equal(f[0]['Situação'], 'Vencida');
  assert.equal(f[1]['Valor (R$)'], 119.9);
});

test('bloqueio e baixa: pagar desbloqueia o cliente', () => {
  const g = criarGoogle();
  const tk = entrar(g);
  g.ctx.salvarLinha(tk, 'Clientes', null, { 'Nome': 'Ana Lima', 'Plano': 'Fibra 300 Mega', 'Status': 'Ativo', 'Dia de vencimento': 10 });
  g.ctx.gerarFaturasDoMes(tk, '01/2020');
  g.ctx.bloquearCliente(tk, 2, true);
  assert.equal(g.ctx.carregarTudo(tk).clientes[0]['Status'], 'Bloqueado');
  const msg = g.ctx.darBaixaFatura(tk, 2, '99,90', 'PIX', '15/01/2020');
  assert.match(msg, /desbloqueado/);
  const d = g.ctx.carregarTudo(tk);
  assert.equal(d.clientes[0]['Status'], 'Ativo');
  assert.equal(d.faturas[0]['Situação'], 'Paga');
});

test('estoque: entrada e saída mudam o saldo', () => {
  const g = criarGoogle();
  const tk = entrar(g);
  g.ctx.movimentarEstoque(tk, { 'Código do produto': 'ONU-WIFI6', 'Tipo': 'Entrada', 'Quantidade': '20' });
  g.ctx.movimentarEstoque(tk, { 'Código do produto': 'ONU-WIFI6', 'Tipo': 'Saída', 'Quantidade': '3', 'Cliente': 'Ana' });
  assert.equal(g.ctx.carregarTudo(tk).estoque[0]['Saldo atual'], 17);
  assert.throws(() => g.ctx.movimentarEstoque(tk, { 'Código do produto': 'X', 'Quantidade': '0' }), /quantidade/);
});

test('RB demo: leitura grava status e histórico', () => {
  const g = criarGoogle();
  const tk = entrar(g);
  const r = g.ctx.lerRBAgora(tk, 'RB Demonstração');
  assert.equal(r.ok, true);
  assert.ok(r.coleta.pppoe > 90);
  const rb = g.ctx.carregarTudo(tk).rbs[0];
  assert.equal(rb['Status'], 'Online');
  assert.equal(rb['Placa'], 'CCR2004-1G-12S+2XS');
  assert.equal(rb._ifs.length, 3);
  assert.equal(g.ctx.leiturasDaRB(tk, 'RB Demonstração').length, 1);
  const p = g.ctx.pingPelaRB(tk, 'RB Demonstração', '8.8.8.8');
  assert.equal(p.recebidos, 3);
  assert.throws(() => g.ctx.pingPelaRB(tk, 'RB Demonstração', '8.8.8.8; /system reboot'), /inválido/);
});

test('RB real (API REST): queda de clientes, interface caída, reinício, fora do ar e volta', () => {
  let estado = { ppp: 100, uptime: '5d', sfp: 'true', falha: false };
  const resp = (code, obj) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(obj) });
  const g = criarGoogle({
    fetch: (u, o) => {
      if (u.indexOf('api.telegram') >= 0) return resp(200, {});
      if (estado.falha) throw new Error('timeout');
      assert.match(o.headers.Authorization, /^Basic /);
      if (u.endsWith('/rest/system/resource')) return resp(200, { 'cpu-load': '15', 'free-memory': '500', 'total-memory': '1000', uptime: estado.uptime, version: '7.15', 'board-name': 'CCR1036' });
      if (u.endsWith('/rest/system/health')) return resp(200, [{ name: 'temperature', value: '41' }]);
      if (u.indexOf('/rest/ppp/active') >= 0) return resp(200, Array.from({ length: estado.ppp }, (_, i) => ({ name: 'c' + i })));
      if (u.indexOf('/rest/interface') >= 0) return resp(200, [{ name: 'sfp1', type: 'ether', running: estado.sfp, disabled: 'false', comment: 'OLT Norte' }, { name: '<pppoe-c1>', type: 'pppoe-in', running: 'true' }]);
      return resp(404, { detail: 'no such command' });
    }
  });
  const tk = entrar(g);
  g.ctx.apagarLinha(tk, 'RBs', 2); // tira a demo
  g.ctx.salvarRB(tk, null, { 'Nome': 'BNG', 'Endereço (IP ou DNS)': '200.1.2.3', 'Usuário': 'leitura' }, 'segredo');
  // clientes dos logins que vão cair, todos no bairro Norte
  for (let i = 60; i < 100; i++) g.ctx.salvarLinha(tk, 'Clientes', null, { 'Nome': 'Cli ' + i, 'Login PPPoE': 'c' + i, 'Bairro': 'Norte', 'Equipamento': 'OLT Norte', 'Status': 'Ativo', 'Plano': 'Fibra 300 Mega' });
  assert.ok(g.fetches[0] === undefined || true);
  for (let i = 0; i < 3; i++) g.ctx.monitorar();
  assert.equal(g.ctx.carregarTudo(tk).incidentes.length, 0);
  // senha da RB nunca vai para a planilha
  assert.ok(!JSON.stringify(g.ss.abas['RBs'].d).includes('segredo'));

  estado.ppp = 50; estado.sfp = 'false';
  g.ctx.monitorar();
  let inc = g.ctx.carregarTudo(tk).incidentes;
  const queda = inc.find(i => i['Tipo'] === 'Queda de clientes');
  assert.ok(queda, 'abriu queda de clientes');
  assert.match(queda['Descrição'], /OLT Norte \/ Norte/);
  assert.ok(inc.find(i => i['Tipo'] === 'Interface caiu'));
  assert.ok(g.emails.some(e => /Queda de clientes/.test(e.t)), 'avisou o dono por e-mail');
  g.ctx.monitorar(); // não duplica
  assert.equal(g.ctx.carregarTudo(tk).incidentes.filter(i => i['Status'] === 'Aberto').length, 2);

  estado.ppp = 100; estado.sfp = 'true';
  g.ctx.monitorar();
  inc = g.ctx.carregarTudo(tk).incidentes;
  assert.equal(inc.filter(i => i['Status'] === 'Aberto').length, 0, 'resolveu sozinho');

  estado.uptime = '2m';
  g.ctx.monitorar();
  assert.ok(g.ctx.carregarTudo(tk).incidentes.find(i => i['Tipo'] === 'Reinício'));

  estado.falha = true;
  g.ctx.monitorar(); g.ctx.monitorar();
  const d = g.ctx.carregarTudo(tk);
  assert.equal(d.rbs[0]['Status'], 'Fora do ar');
  assert.ok(d.incidentes.find(i => i['Tipo'] === 'Fora do ar' && i['Status'] === 'Aberto'));
  estado.falha = false;
  g.ctx.monitorar();
  assert.ok(!g.ctx.carregarTudo(tk).incidentes.find(i => i['Tipo'] === 'Fora do ar' && i['Status'] === 'Aberto'));
});

test('OS urgente é aberta quando o incidente dura demais', () => {
  const g = criarGoogle();
  const tk = entrar(g);
  g.ctx.salvarConfig(tk, { os_apos_min: '1' });
  const velho = new Date(Date.now() - 10 * 60000);
  g.ctx.gravarObjeto_('Incidentes', null, { 'Data': velho, 'RB': 'BNG', 'Tipo': 'Fora do ar', 'Gravidade': 'Crítica', 'Descrição': 'x', 'O que fazer': 'y', 'Status': 'Aberto', 'Chave': 'BNG|off' });
  g.ctx.verificarPendencias_();
  const d = g.ctx.carregarTudo(tk);
  assert.equal(d.os.length, 1);
  assert.match(d.os[0]['Cliente'], /REDE/);
  assert.equal(d.incidentes[0]['OS aberta'], 'Sim');
  g.ctx.verificarPendencias_();
  assert.equal(g.ctx.carregarTudo(tk).os.length, 1);
});

test('atendente: faturas, sem internet abre OS, CPF identifica, webhook do WhatsApp', () => {
  const g = criarGoogle();
  const tk = entrar(g);
  g.ctx.salvarConfig(tk, { pix_chave: 'pix@provedor.com', whatsapp_url: 'https://gw/send' });
  g.ctx.salvarLinha(tk, 'Clientes', null, { 'Nome': 'Ana Lima', 'CPF/CNPJ': '123.456.789-00', 'WhatsApp': '(11) 98888-7777', 'Plano': 'Fibra 300 Mega', 'Status': 'Ativo', 'Dia de vencimento': 10 });
  g.ctx.gerarFaturasDoMes(tk, '01/2020');
  let r = g.ctx.simularAtendimento(tk, '5511988887777', 'quero o boleto');
  assert.match(r, /Ana/); assert.match(r, /vencida/); assert.match(r, /pix@provedor.com/);
  r = g.ctx.simularAtendimento(tk, '11988887777', 'estou sem internet');
  assert.match(r, /chamado/);
  assert.equal(g.ctx.carregarTudo(tk).os.length, 1);
  r = g.ctx.simularAtendimento(tk, '21900001111', 'oi');
  assert.match(r, /CPF/);
  r = g.ctx.simularAtendimento(tk, '21900001111', '123.456.789-00');
  assert.match(r, /Encontrei seu cadastro/);
  // webhook: token errado não faz nada; certo responde pelo gateway
  const antes = g.fetches.length;
  g.ctx.doPost({ parameter: { wa: 'errado' }, postData: { contents: JSON.stringify({ data: { key: { remoteJid: '5511988887777@s.whatsapp.net' }, message: { conversation: '1' } } }) } });
  assert.equal(g.fetches.length, antes);
  g.ctx.doPost({ parameter: { wa: g.props.webhook_token }, postData: { contents: JSON.stringify({ data: { key: { remoteJid: '5511988887777@s.whatsapp.net', fromMe: false }, message: { conversation: '1' } } }) } });
  const envio = g.fetches[g.fetches.length - 1];
  assert.equal(envio.u, 'https://gw/send');
  assert.match(JSON.parse(envio.o.payload).text, /faturas em aberto/);
  assert.ok(g.ctx.carregarTudo(tk).atendimentos.length >= 5);
});

test('configurações: segredos mascarados e mantidos', () => {
  const g = criarGoogle();
  const tk = entrar(g);
  g.ctx.salvarConfig(tk, { telegram_token: 'abc:123', telegram_chat: '999', nome_provedor: 'Net Rápida' });
  let c = g.ctx.lerConfig(tk);
  assert.equal(c.telegram_token, '••••••');
  assert.equal(c.nome_provedor, 'Net Rápida');
  g.ctx.salvarConfig(tk, { telegram_token: '••••••' });
  assert.equal(g.props.cfg_telegram_token, 'abc:123');
  assert.match(g.ctx.testarAviso(tk), /Telegram/);
  assert.match(g.ctx.ligarAutomacoes(tk), /5 minutos/);
  assert.equal(g.gatilhos.length, 2);
  assert.match(g.ctx.perguntarCopiloto(tk, 'como estamos?'), /Clientes ativos/);
});
