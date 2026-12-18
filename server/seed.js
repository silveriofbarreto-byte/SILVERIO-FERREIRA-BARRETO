// Cria o usuário administrador e (opcionalmente) uma base de demonstração realista.
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { run, get, tx, DB_PATH } from './db.js';
import { hashSenha } from './auth.js';

let semente = 42;
const rnd = () => ((semente = (semente * 16807) % 2147483647) - 1) / 2147483646;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const dataRel = (diasAtras) => new Date(Date.now() - diasAtras * 86400_000).toISOString().slice(0, 10);
const dtRel = (diasAtras) => new Date(Date.now() - diasAtras * 86400_000).toISOString().replace('T', ' ').slice(0, 19);

export function popular({ demo = true } = {}) {
  const email = (process.env.ADMIN_EMAIL || 'admin@provedor.local').toLowerCase();
  const senha = process.env.ADMIN_SENHA || crypto.randomBytes(6).toString('base64url');
  if (!get('SELECT id FROM usuarios WHERE email=?', email)) {
    run('INSERT INTO usuarios (nome, email, senha_hash, perfil) VALUES (?,?,?,?)', 'Administrador', email, hashSenha(senha), 'admin');
    console.log('\n==============================================');
    console.log(' Usuário administrador criado');
    console.log(`   e-mail: ${email}`);
    console.log(`   senha : ${process.env.ADMIN_SENHA ? '(definida em ADMIN_SENHA)' : senha}`);
    console.log(' Troque a senha em Configurações após entrar.');
    if (!process.env.ADMIN_SENHA) {
      // Guarda a senha inicial num arquivo local para quem perder a mensagem do terminal.
      fs.writeFileSync(path.join(path.dirname(DB_PATH), 'SENHA-INICIAL-ADMIN.txt'),
        `E-mail: ${email}\r\nSenha inicial: ${senha}\r\n\r\nTroque a senha em Configuracoes e apague este arquivo.\r\n`);
      console.log(' (também salva em data/SENHA-INICIAL-ADMIN.txt)');
    }
    console.log('==============================================\n');
  }
  if (!demo || get('SELECT id FROM planos LIMIT 1')) return;

  tx(() => {
    const planos = [
      ['Fibra 100 Mega', 100, 50, 79.9], ['Fibra 300 Mega', 300, 150, 99.9], ['Fibra 500 Mega', 500, 250, 119.9],
      ['Fibra 700 Mega', 700, 350, 149.9], ['Fibra 1 Giga', 1000, 500, 199.9], ['Rádio 20 Mega (rural)', 20, 10, 89.9, 'Rádio'],
    ];
    for (const p of planos) run('INSERT INTO planos (nome, download_mbps, upload_mbps, valor, tecnologia) VALUES (?,?,?,?,?)', p[0], p[1], p[2], p[3], p[4] || 'FTTH');

    const eqs = [
      ['BNG Principal', 'concentrador', 'MikroTik', 'CCR2216', '10.0.0.1', 8291, 'Data center'],
      ['OLT Centro', 'olt', 'Huawei', 'MA5800-X7', '10.0.1.2', 22, 'POP Centro'],
      ['OLT Jardim América', 'olt', 'ZTE', 'C620', '10.0.2.2', 22, 'POP Jardim América'],
      ['OLT Vila Nova', 'olt', 'Huawei', 'MA5608T', '10.0.3.2', 22, 'POP Vila Nova'],
      ['Switch Core', 'switch', 'Huawei', 'S6730', '10.0.0.2', 22, 'Data center'],
      ['Rádio Zona Rural', 'radio', 'Ubiquiti', 'Rocket 5AC', '10.0.4.2', 443, 'Torre Serra'],
      ['Servidor DNS/Radius', 'servidor', 'Dell', 'R650', '10.0.0.10', 53, 'Data center'],
      ['Link Operadora A', 'roteador', 'Juniper', 'MX204', '10.0.0.254', 179, 'Data center'],
    ];
    for (const e of eqs) run(`INSERT INTO equipamentos (nome, tipo, fabricante, modelo, ip, porta, local, modo_monitor) VALUES (?,?,?,?,?,?,?, 'simulado')`, ...e);

    // histórico de métricas (24h, a cada 10 min)
    for (let id = 1; id <= eqs.length; id++) {
      const base = 3 + (id % 7) * 2.5;
      for (let i = 144; i > 0; i--) {
        const pico = id === 4 && i < 12; // OLT Vila Nova degradando nas últimas 2h
        const lat = base + rnd() * 3 + (pico ? (12 - i) * 6 : 0);
        run(`INSERT INTO metricas (equipamento_id, latencia_ms, perda_pct, online, coletado_em) VALUES (?,?,?,?, datetime('now', ?, 'localtime'))`,
          id, lat, pico ? 5 + rnd() * 10 : 0, 1, `-${i * 10} minutes`);
      }
    }

    const nomes = ['Ana', 'Bruno', 'Carla', 'Diego', 'Eduarda', 'Felipe', 'Gabriela', 'Henrique', 'Isabela', 'João', 'Karina', 'Lucas', 'Mariana', 'Nicolas', 'Otávio', 'Paula', 'Rafael', 'Sabrina', 'Thiago', 'Vanessa', 'William', 'Yasmin', 'Antônio', 'Beatriz', 'Carlos', 'Daniela', 'Fernanda', 'Gustavo', 'Juliana', 'Marcos'];
    const sobren = ['Silva', 'Santos', 'Oliveira', 'Souza', 'Lima', 'Pereira', 'Costa', 'Ferreira', 'Rodrigues', 'Almeida', 'Barreto', 'Gomes', 'Ribeiro', 'Martins', 'Carvalho'];
    const bairros = [['Centro', 2], ['Jardim América', 3], ['Vila Nova', 4], ['São José', 2], ['Zona Rural', 6]];
    const N = 120;
    for (let i = 1; i <= N; i++) {
      const [bairro, eq] = pick(bairros);
      const plano = bairro === 'Zona Rural' ? 6 : 1 + Math.floor(rnd() * 5);
      const instalado = Math.floor(rnd() * 900) + 10;
      const r = rnd();
      const status = r < 0.82 ? 'ativo' : r < 0.9 ? 'bloqueado' : r < 0.95 ? 'cancelado' : 'prospecto';
      const nome = `${pick(nomes)} ${pick(sobren)} ${pick(sobren)}`;
      const tel = `(11) 9${String(Math.floor(rnd() * 1e8)).padStart(8, '0')}`;
      run(`INSERT INTO clientes (nome, cpf_cnpj, telefone, whatsapp, email, endereco, bairro, cidade, plano_id, dia_vencimento, status, login_pppoe, equipamento_id, data_instalacao)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        nome, String(Math.floor(rnd() * 1e11)).padStart(11, '0'), tel, tel, `${nome.split(' ')[0].toLowerCase()}${i}@email.com`,
        `Rua ${pick(sobren)}, ${Math.floor(rnd() * 900) + 1}`, bairro, 'São Paulo', plano, pick([5, 10, 15, 20, 25]), status,
        `cliente${i}`, eq, status === 'prospecto' ? null : dataRel(instalado));
    }

    // faturas dos últimos 4 meses + mês atual
    const planoValor = [0, 79.9, 99.9, 119.9, 149.9, 199.9, 89.9];
    for (let i = 1; i <= N; i++) {
      const c = get('SELECT * FROM clientes WHERE id=?', i);
      if (['prospecto', 'cancelado'].includes(c.status)) continue;
      const mau = c.status === 'bloqueado' || rnd() < 0.12;
      for (let m = 5; m >= 0; m--) {
        const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - m);
        const comp = d.toISOString().slice(0, 7);
        const venc = `${comp}-${String(c.dia_vencimento).padStart(2, '0')}`;
        if (c.data_instalacao > venc) continue;
        const valor = planoValor[c.plano_id];
        const vencido = venc < dataRel(0);
        let pago = vencido && !(mau && m <= 1) && rnd() > 0.03;
        if (!vencido) pago = rnd() < 0.3;
        const atraso = mau ? Math.floor(rnd() * 20) : Math.floor(rnd() * 3) - 1;
        const pagoEm = new Date(new Date(venc).getTime() + atraso * 86400_000).toISOString().slice(0, 10);
        run(`INSERT INTO faturas (cliente_id, competencia, descricao, valor, vencimento, status, pago_em, valor_pago, forma_pagamento) VALUES (?,?,?,?,?,?,?,?,?)`,
          i, comp, `Mensalidade ${comp}`, valor, venc, pago ? 'paga' : 'aberta', pago ? (pagoEm > dataRel(0) ? dataRel(0) : pagoEm) : null, pago ? valor : null, pago ? pick(['pix', 'pix', 'boleto', 'cartao']) : null);
      }
    }

    for (let m = 5; m >= 0; m--) {
      const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - m);
      const comp = d.toISOString().slice(0, 7);
      for (const [desc, cat, val, dia] of [['Link IP dedicado 2 Gbps', 'link', 2200, '05'], ['Energia elétrica POPs', 'energia', 700 + rnd() * 200, '12'], ['Folha de pagamento', 'folha', 5200, '05'], ['Aluguel sede', 'aluguel', 1500, '10'], ['Simples Nacional', 'impostos', 800 + rnd() * 100, '20']]) {
        run('INSERT INTO despesas (descricao, categoria, valor, vencimento, pago, pago_em) VALUES (?,?,?,?,?,?)', desc, cat, Math.round(val * 100) / 100, `${comp}-${dia}`, m > 0 ? 1 : 0, m > 0 ? `${comp}-${dia}` : null);
      }
    }

    const produtos = [
      ['ONU GPON Wi-Fi 6', 'onu', 'un', 'ONU-AX3000', 9, 15, 189, 1, 0.45],
      ['ONU GPON Bridge', 'onu', 'un', 'ONU-BR1', 40, 10, 79, 1, 0.12],
      ['Roteador Wi-Fi Dual Band', 'roteador', 'un', 'RT-AC1200', 14, 10, 129, 1, 0.2],
      ['Cabo Drop Flat 1FO (bobina 1km)', 'cabo', 'm', 'DROP-1FO', 2600, 1000, 0.38, 0, 38],
      ['Conector SC/APC Fast', 'conector', 'un', 'SC-APC', 140, 60, 2.9, 0, 1.6],
      ['Esticador para drop', 'outros', 'un', 'EST-01', 300, 100, 0.9, 0, 2.4],
      ['Splitter 1x8 PLC', 'outros', 'un', 'SPL-18', 14, 5, 39, 0, 0.05],
      ['Cabo de rede CAT6 (cx 305m)', 'cabo', 'm', 'CAT6', 500, 150, 1.4, 0, 2],
      ['Fonte 12V ONU', 'outros', 'un', 'FNT-12V', 25, 10, 15, 0, 0.1],
    ];
    for (const p of produtos) {
      const id = Number(run('INSERT INTO produtos (nome, categoria, unidade, sku, estoque_atual, estoque_minimo, custo_medio, controla_serial) VALUES (?,?,?,?,?,?,?,?)', p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7]).lastInsertRowid);
      run(`INSERT INTO movimentacoes (produto_id, tipo, quantidade, custo_unitario, fornecedor, nota_fiscal, responsavel, criado_em) VALUES (?,?,?,?,?,?,?,?)`, id, 'entrada', Math.round(p[4] + p[8] * 90), p[6], 'Distribuidora Fibra Brasil', `NF ${1000 + id}`, 'Almoxarifado', dtRel(95));
      for (let d = 90; d > 0; d -= 3) {
        const q = Math.max(1, Math.round(p[8] * 3 * (0.6 + rnd() * 0.8)));
        run(`INSERT INTO movimentacoes (produto_id, tipo, quantidade, responsavel, cliente_id, observacao, criado_em) VALUES (?,?,?,?,?,?,?)`,
          id, p[7] ? 'comodato' : 'saida', q, pick(['Técnico Marcos', 'Técnico João', 'Técnico Paulo']), p[7] ? 1 + Math.floor(rnd() * N) : null, 'Instalação/manutenção', dtRel(d));
      }
    }

    const tecnicos = ['Técnico Marcos', 'Técnico João', 'Técnico Paulo'];
    const descricoes = {
      reparo: ['Cliente sem conexão, LED LOS vermelho', 'Lentidão no Wi-Fi à noite', 'Quedas constantes de conexão', 'Sinal óptico baixo'],
      instalacao: ['Instalação nova - plano fibra', 'Instalação com roteador mesh'],
      retirada: ['Retirada de equipamentos - cancelamento'],
      upgrade: ['Upgrade de plano, trocar ONU para Wi-Fi 6'],
    };
    for (let i = 0; i < 30; i++) {
      const tipo = pick(['reparo', 'reparo', 'reparo', 'instalacao', 'instalacao', 'retirada', 'upgrade']);
      const aberta = i < 9;
      const cli = 1 + Math.floor(rnd() * N);
      run(`INSERT INTO ordens_servico (cliente_id, tipo, prioridade, status, descricao, tecnico, criado_em, concluida_em, solucao) VALUES (?,?,?,?,?,?,?,?,?)`,
        cli, tipo, pick(['normal', 'normal', 'alta', 'baixa', 'urgente']), aberta ? pick(['aberta', 'agendada', 'em_andamento']) : 'concluida',
        pick(descricoes[tipo]), pick(tecnicos), dtRel(aberta ? rnd() * 5 : 10 + rnd() * 80), aberta ? null : dtRel(rnd() * 10),
        aberta ? null : pick(['Troca de conector', 'Reconfiguração PPPoE', 'Troca de ONU', 'Ajuste de canal Wi-Fi']));
    }
    // cliente com histórico de reparos repetidos (exemplo para a IA)
    for (const d of [70, 40, 12]) run(`INSERT INTO ordens_servico (cliente_id, tipo, status, descricao, tecnico, criado_em, concluida_em, solucao) VALUES (5,'reparo','concluida','Quedas constantes de conexão','Técnico João',?,?, 'Troca de conector')`, dtRel(d), dtRel(d - 1));
  });
  console.log('Base de demonstração criada (120 clientes, 8 equipamentos, estoque, financeiro e OS).');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) popular({ demo: true });
