'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { criarGoogle } = require('./simulador-google.cjs');

const FOTO = 'data:image/jpeg;base64,' + Buffer.from('foto').toString('base64');
function preparar() {
  const g = criarGoogle();
  const tk = g.ctx.criarSenha('senha123').token;
  const c = g.ctx;
  c.salvarLinha(tk, 'Estoque', null, { 'Código': 'CABO-DROP', 'Produto': 'Cabo drop 1fo', 'Categoria': 'Cabo / Fibra', 'Unidade': 'm', 'Estoque mínimo': 100, 'Custo unitário (R$)': 0.5 });
  c.salvarTecnico(tk, null, { 'Nome': 'Carlos', 'WhatsApp': '11977776666', 'Limite em mãos (R$)': 2000 }, '1234');
  c.salvarTecnico(tk, null, { 'Nome': 'Pedro' }, '5678');
  c.salvarLinha(tk, 'Clientes', null, { 'Nome': 'Ana Lima', 'Status': 'Ativo', 'Plano': 'Fibra 300 Mega' });
  c.salvarLinha(tk, 'Ordens de serviço', null, { 'Cliente': 'Ana Lima', 'Tipo': 'Instalação', 'Status': 'Aberta', 'Técnico': 'Carlos' });
  c.movimentarEstoque(tk, { acao: 'entrada', codigo: 'ONU-WIFI6', quantidade: 3, seriais: 'ZTEG001, ZTEG002\nZTEG003', fornecedor: 'Distribuidora, NF 99' });
  c.movimentarEstoque(tk, { acao: 'entrada', codigo: 'CABO-DROP', quantidade: 1000, fornecedor: 'NF 100' });
  return { g, c, tk };
}
const saldo = (c, tk, cod) => c.carregarTudo(tk).estoque.find(e => e['Código'] === cod)['Saldo atual'];

test('entrada exige nota e serial por unidade; serial não se repete', () => {
  const { c, tk } = preparar();
  assert.equal(saldo(c, tk, 'ONU-WIFI6'), 3);
  assert.throws(() => c.movimentarEstoque(tk, { acao: 'entrada', codigo: 'ONU-WIFI6', quantidade: 2, seriais: 'A1', fornecedor: 'NF' }), /informe 2 serial/);
  assert.throws(() => c.movimentarEstoque(tk, { acao: 'entrada', codigo: 'ONU-WIFI6', quantidade: 1, seriais: 'ZTEG001', fornecedor: 'NF' }), /já existe/);
  assert.throws(() => c.movimentarEstoque(tk, { acao: 'entrada', codigo: 'CABO-DROP', quantidade: 10 }), /nota fiscal/);
  // não dá para editar/apagar movimento pela tela
  assert.throws(() => c.salvarLinha(tk, 'Movimentações', 2, { 'Quantidade': 99 }), /não permitida/);
  assert.throws(() => c.apagarLinha(tk, 'Movimentações', 2), /não permitida/);
});

test('retirada: PIN do técnico, serial no almoxarifado, saldo e limite', () => {
  const { c, tk, g } = preparar();
  assert.throws(() => c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'ONU-WIFI6', quantidade: 1, seriais: 'ZTEG001', tecnico: 'Carlos', pin: '0000' }), /PIN do técnico incorreto/);
  assert.throws(() => c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'ONU-WIFI6', quantidade: 1, seriais: 'NAOEXISTE', tecnico: 'Carlos', pin: '1234' }), /não está cadastrado/);
  assert.match(c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'ONU-WIFI6', quantidade: 2, seriais: 'ZTEG001,ZTEG002', tecnico: 'carlos', pin: '1234' }), /assinada por Carlos/);
  assert.equal(saldo(c, tk, 'ONU-WIFI6'), 1);
  assert.throws(() => c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'ONU-WIFI6', quantidade: 1, seriais: 'ZTEG001', tecnico: 'Pedro', pin: '5678' }), /não está no almoxarifado .*Carlos/);
  assert.throws(() => c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'CABO-DROP', quantidade: 5000, tecnico: 'Pedro', pin: '5678' }), /só tem 1000/);
  const d = c.carregarTudo(tk);
  assert.equal(d.materialTecnicos.Carlos.itens['ONU-WIFI6'].qtd, 2);
  assert.deepEqual(d.materialTecnicos.Carlos.seriais.sort(), ['ZTEG001', 'ZTEG002']);
  // limite em R$: Carlos 2000; ONU 189 cada -> 378 + cabo 900*0.5=450 ok; tenta passar
  c.salvarTecnico(tk, d.tecnicos[0]._linha, { 'Nome': 'Carlos', 'Limite em mãos (R$)': 500 });
  assert.throws(() => c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'ONU-WIFI6', quantidade: 1, seriais: 'ZTEG003', tecnico: 'Carlos', pin: '1234' }), /limite/);
  // PIN bloqueia após 5 erros
  for (let i = 0; i < 5; i++) { try { c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'CABO-DROP', quantidade: 1, tecnico: 'Pedro', pin: '9' }); } catch (e) {} }
  assert.throws(() => c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'CABO-DROP', quantidade: 1, tecnico: 'Pedro', pin: '5678' }), /bloqueado por 15 minutos/);
});

test('app do técnico: login com PIN, baixa na OS com foto, serial só dele, pedido de material', () => {
  const { c, tk } = preparar();
  c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'ONU-WIFI6', quantidade: 2, seriais: 'ZTEG001,ZTEG002', tecnico: 'Carlos', pin: '1234' });
  c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'CABO-DROP', quantidade: 200, tecnico: 'Carlos', pin: '1234' });
  assert.throws(() => c.entrarTecnico('Carlos', '1111'), /incorreto/);
  const tt = c.entrarTecnico('carlos', '1234').token;
  let m = c.meuMaterial(tt);
  assert.equal(m.nome, 'Carlos'); assert.equal(m.seriais.length, 2); assert.equal(m.os.length, 1); assert.equal(m.itens['CABO-DROP'].qtd, 200);
  assert.throws(() => c.registrarUsoTecnico(tt, { codigo: 'ONU-WIFI6', quantidade: 1, seriais: 'ZTEG001', cliente: 'Ana Lima', os: '1' }), /foto/);
  assert.throws(() => c.registrarUsoTecnico(tt, { codigo: 'ONU-WIFI6', quantidade: 1, seriais: 'ZTEG001', cliente: 'Ana Lima', os: '99', foto: FOTO }), /não existe/);
  assert.throws(() => c.registrarUsoTecnico(tt, { codigo: 'ONU-WIFI6', quantidade: 1, seriais: 'ZTEG003', cliente: 'Ana Lima', os: '1', foto: FOTO }), /não está com Carlos/);
  assert.match(c.registrarUsoTecnico(tt, { codigo: 'ONU-WIFI6', quantidade: 1, seriais: 'ZTEG001', cliente: 'Ana Lima', os: '1', foto: FOTO, local: '-23.5,-46.6' }), /Baixa registrada/);
  c.registrarUsoTecnico(tt, { codigo: 'CABO-DROP', quantidade: 80, cliente: 'Ana Lima', os: '1' });
  m = c.meuMaterial(tt);
  assert.equal(m.itens['CABO-DROP'].qtd, 120);
  assert.equal(m.seriais.length, 1);
  const hist = c.historicoSerial(tk, 'zteg001');
  assert.equal(hist.info['Situação'], 'Instalado'); assert.equal(hist.info['Cliente'], 'Ana Lima'); assert.equal(hist.movimentos.length, 3);
  assert.match(hist.movimentos[2]['Foto'], /drive.google.com/);
  assert.throws(() => c.registrarUsoTecnico(tt, { codigo: 'CABO-DROP', quantidade: 500, cliente: 'Ana Lima', os: '1' }), /só tem 120/);
  // técnico não consegue usar funções do escritório com o token dele
  assert.throws(() => c.carregarTudo(tt), /SESSAO_EXPIRADA/);
  assert.match(c.pedirMaterial(tt, 'ONU-WIFI6', 2, 'OS 5'), /Pedido enviado/);
  assert.equal(c.carregarTudo(tk).pedidos[0]['Situação'], 'Pendente');
  // entrega do pedido fecha o pedido
  c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'ONU-WIFI6', quantidade: 1, seriais: 'ZTEG003', tecnico: 'Carlos', pin: '1234', pedido: 2 });
  assert.equal(c.carregarTudo(tk).pedidos[0]['Situação'], 'Entregue');
});

test('devolução, defeito, perda e bloqueio por material parado', () => {
  const { c, tk, g } = preparar();
  c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'ONU-WIFI6', quantidade: 2, seriais: 'ZTEG001,ZTEG002', tecnico: 'Carlos', pin: '1234' });
  assert.throws(() => c.movimentarEstoque(tk, { acao: 'devolucao', codigo: 'ONU-WIFI6', quantidade: 1, seriais: 'ZTEG001', tecnico: 'Pedro', pin: '5678' }), /só tem 0/);
  c.movimentarEstoque(tk, { acao: 'devolucao', codigo: 'ONU-WIFI6', quantidade: 1, seriais: 'ZTEG001', tecnico: 'Carlos', pin: '1234' });
  assert.equal(saldo(c, tk, 'ONU-WIFI6'), 2);
  assert.throws(() => c.movimentarEstoque(tk, { acao: 'devolucao', codigo: 'ONU-WIFI6', quantidade: 1, seriais: 'ZTEG002', tecnico: 'Carlos', pin: '1234', condicao: 'defeito' }), /Descreva o defeito/);
  c.movimentarEstoque(tk, { acao: 'devolucao', codigo: 'ONU-WIFI6', quantidade: 1, seriais: 'ZTEG002', tecnico: 'Carlos', pin: '1234', condicao: 'defeito', obs: 'Não liga, fonte queimada' });
  assert.equal(saldo(c, tk, 'ONU-WIFI6'), 2, 'defeito não volta para o saldo bom');
  assert.equal(c.historicoSerial(tk, 'ZTEG002').info['Situação'], 'Defeito');
  assert.ok(g.emails.some(e => /defeito/.test(e.t)));
  // perda
  c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'CABO-DROP', quantidade: 100, tecnico: 'Pedro', pin: '5678' });
  assert.throws(() => c.movimentarEstoque(tk, { acao: 'perda', codigo: 'CABO-DROP', quantidade: 10, tecnico: 'Pedro', obs: 'x' }), /10 letras/);
  c.movimentarEstoque(tk, { acao: 'perda', codigo: 'CABO-DROP', quantidade: 10, tecnico: 'Pedro', obs: 'Rolo caiu do carro na estrada' });
  assert.ok(g.emails.some(e => /Perda de material/.test(e.t)));
  // material parado: força data antiga na retirada do Pedro
  const mov = g.ss.abas['Movimentações'];
  const lin = mov.d.find(l => l[1] === 'Saída' && l[2] === 'CABO-DROP');
  lin[0] = new Date(Date.now() - 20 * 864e5);
  const d = c.carregarTudo(tk);
  assert.ok(d.alertasEstoque.some(a => /Pedro.*20 dias.*bloqueado/.test(a.texto)));
  assert.throws(() => c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'CABO-DROP', quantidade: 1, tecnico: 'Pedro', pin: '5678' }), /BLOQUEADO/);
});

test('estorno e integridade: alteração ou exclusão direto na planilha é detectada', () => {
  const { c, tk, g } = preparar();
  const r = c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'CABO-DROP', quantidade: 50, tecnico: 'Carlos', pin: '1234' });
  const prot = r.match(/MOV-\d+/)[0];
  assert.equal(c.verificarIntegridade(tk).ok, true);
  assert.throws(() => c.estornarMovimento(tk, prot, 'curto'), /motivo/);
  assert.match(c.estornarMovimento(tk, prot, 'Lançado no técnico errado'), /Estorno registrado/);
  assert.throws(() => c.estornarMovimento(tk, prot, 'Lançado no técnico errado'), /já foi estornado/);
  assert.equal(saldo(c, tk, 'CABO-DROP'), 1000);
  assert.ok(!c.carregarTudo(tk).materialTecnicos.Carlos || !c.carregarTudo(tk).materialTecnicos.Carlos.itens['CABO-DROP']);
  assert.equal(c.verificarIntegridade(tk).ok, true);
  // alguém altera a quantidade direto na planilha
  const mov = g.ss.abas['Movimentações'];
  const l = mov.d.find(x => x[1] === 'Entrada' && x[2] === 'CABO-DROP');
  l[4] = 900;
  let v = c.verificarIntegridade(tk);
  assert.equal(v.ok, false); assert.match(v.problema, /ALTERADO/);
  assert.ok(g.emails.some(e => /ALERTA/.test(e.t)));
  l[4] = 1000;
  assert.equal(c.verificarIntegridade(tk).ok, true);
  // alguém apaga uma linha
  mov.d.splice(3, 1);
  v = c.verificarIntegridade(tk);
  assert.equal(v.ok, false); assert.match(v.problema, /APAGADOS/);
  assert.ok(c.carregarTudo(tk).alertasEstoque[0].texto.includes('INTEGRIDADE'));
});

test('conferência do técnico: falta vira perda assinada', () => {
  const { c, tk } = preparar();
  c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'ONU-WIFI6', quantidade: 2, seriais: 'ZTEG001,ZTEG002', tecnico: 'Carlos', pin: '1234' });
  c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'CABO-DROP', quantidade: 100, tecnico: 'Carlos', pin: '1234' });
  const prev = c.conferirTecnico(tk, 'Carlos', { 'CABO-DROP': 90 }, ['ZTEG001'], false);
  const cabo = prev.itens.find(i => i.codigo === 'CABO-DROP'), onu = prev.itens.find(i => i.codigo === 'ONU-WIFI6');
  assert.equal(cabo.diferenca, -10); assert.deepEqual(onu.faltando, ['ZTEG002']);
  const fim = c.conferirTecnico(tk, 'Carlos', { 'CABO-DROP': 90 }, ['ZTEG001'], true);
  assert.equal(fim.protocolos.length, 2);
  const d = c.carregarTudo(tk);
  assert.equal(d.materialTecnicos.Carlos.itens['CABO-DROP'].qtd, 90);
  assert.equal(d.materialTecnicos.Carlos.itens['ONU-WIFI6'].qtd, 1);
  assert.equal(c.historicoSerial(tk, 'ZTEG002').info['Situação'], 'Perdido');
  assert.equal(d.conferencias.length, 2);
  assert.equal(c.verificarIntegridade(tk).ok, true);
});

test('consumo anormal de material é apontado', () => {
  const { c, tk } = preparar();
  for (let i = 2; i <= 7; i++) c.salvarLinha(tk, 'Ordens de serviço', null, { 'Cliente': 'Ana Lima', 'Tipo': 'Instalação', 'Status': 'Aberta' });
  c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'CABO-DROP', quantidade: 600, tecnico: 'Carlos', pin: '1234' });
  c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'CABO-DROP', quantidade: 200, tecnico: 'Pedro', pin: '5678' });
  [1, 2, 3].forEach(os => c.movimentarEstoque(tk, { acao: 'uso', codigo: 'CABO-DROP', quantidade: 180, tecnico: 'Carlos', cliente: 'Ana Lima', os: String(os) }));
  [4, 5, 6].forEach(os => c.movimentarEstoque(tk, { acao: 'uso', codigo: 'CABO-DROP', quantidade: 50, tecnico: 'Pedro', cliente: 'Ana Lima', os: String(os) }));
  assert.ok(c.carregarTudo(tk).alertasEstoque.some(a => /Carlos usa em média 180/.test(a.texto)));
});

test('relatório do mês por técnico', () => {
  const { c, tk } = preparar();
  c.movimentarEstoque(tk, { acao: 'retirada', codigo: 'CABO-DROP', quantidade: 100, tecnico: 'Carlos', pin: '1234' });
  c.movimentarEstoque(tk, { acao: 'uso', codigo: 'CABO-DROP', quantidade: 60, tecnico: 'Carlos', cliente: 'Ana Lima', os: '1' });
  c.movimentarEstoque(tk, { acao: 'perda', codigo: 'CABO-DROP', quantidade: 10, tecnico: 'Carlos', obs: 'Cortado errado na instalação' });
  const d = new Date(), mes = String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
  const r = c.relatorioEstoque(tk, mes)[0];
  assert.equal(r.tecnico, 'Carlos'); assert.equal(r.retirado, 50); assert.equal(r.instalado, 30); assert.equal(r.perdas, 5); assert.equal(r.os, 1); assert.equal(r.perdaPct, 10);
});

test('compra na loja: foto da nota obrigatória, destino, técnico fica com o material após conferência', () => {
  const { c, tk } = preparar();
  const base = { foto: FOTO, loja: 'MCM Materiais Elétricos', nota: '4521', valor: '87,50', destino: 'Ordem de serviço / cliente', os: '1', justificativa: 'faltou cabo na instalação da Ana', itens: [{ codigo: 'CABO-DROP', quantidade: 50 }], outros: '2 fitas isolantes' };
  assert.throws(() => c.registrarCompra(tk, Object.assign({}, base, { foto: '' })), /foto da nota/);
  assert.throws(() => c.registrarCompra(tk, Object.assign({}, base, { justificativa: 'cabo' })), /Explique/);
  assert.throws(() => c.registrarCompra(tk, Object.assign({}, base, { os: '77' })), /OS 77 não existe/);
  assert.throws(() => c.registrarCompra(tk, Object.assign({}, base, { itens: [{ codigo: 'ONU-WIFI6', quantidade: 1 }] })), /serial/);
  // escritório: entra direto no almoxarifado e vira despesa
  assert.match(c.registrarCompra(tk, Object.assign({}, base, { quem: 'Silvério' })), /CMP-0001 registrada.*MOV-.*despesas/);
  let d = c.carregarTudo(tk);
  assert.equal(saldo(c, tk, 'CABO-DROP'), 1050);
  assert.equal(d.compras[0]['Situação'], 'Lançada'); assert.equal(d.compras[0]['Cliente'], 'Ana Lima'); assert.match(d.compras[0]['Foto da nota'], /drive.google.com/);
  assert.ok(d.despesas.some(x => /CMP-0001/.test(x['Descrição']) && Number(x['Valor (R$)']) === 87.5));
  // técnico compra na rua: fica a conferir, nada entra antes
  const tt = c.entrarTecnico('Pedro', '5678').token;
  assert.match(c.registrarCompraTecnico(tt, Object.assign({}, base, { os: '', destino: 'Obra ou manutenção da rede', itens: [{ codigo: 'CABO-DROP', quantidade: 30 }] })), /CMP-0002 enviada/);
  d = c.carregarTudo(tk);
  assert.equal(d.compras[1]['Situação'], 'A conferir');
  assert.ok(d.alertasEstoque.some(a => /CMP-0002/.test(a.texto)));
  assert.equal(c.meuMaterial(tt).compras[0].situacao, 'A conferir');
  assert.ok(!d.materialTecnicos.Pedro);
  assert.throws(() => c.conferirCompra(tk, 'CMP-0002', false, ''), /motivo/);
  assert.match(c.conferirCompra(tk, 'CMP-0002', true, '', false), /Material no nome de Pedro/);
  d = c.carregarTudo(tk);
  assert.equal(d.materialTecnicos.Pedro.itens['CABO-DROP'].qtd, 30);
  assert.equal(saldo(c, tk, 'CABO-DROP'), 1050);
  assert.equal(d.compras[1]['Situação'], 'Conferida');
  assert.throws(() => c.conferirCompra(tk, 'CMP-0002', true), /já foi conferida/);
  assert.equal(c.verificarIntegridade(tk).ok, true);
  // técnico não consegue registrar compra como escritório
  assert.throws(() => c.registrarCompra(tt, base), /SESSAO_EXPIRADA/);
});
