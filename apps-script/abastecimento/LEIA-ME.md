# Abastecimento de veículos — GER·CONTROL

O motorista abre o app no celular, escolhe o veículo e fotografa a nota ou o cupom.
O Google Drive lê a foto (OCR) e preenche data, posto, combustível, litros, preço e
número da nota. O motorista confere, digita o km do painel e salva. A linha entra na
aba **Abastecimentos**, com o link da foto, que fica guardada na pasta
`GER-CONTROL - Notas de Abastecimento` do Drive.

## Na planilha (já está feito)

- **Abastecimentos**: um lançamento por linha. Valor total, Km rodados e Consumo (km/l)
  são calculados por fórmula. Não escreva nas colunas J, L e M.
- **Veiculos**: cadastro da frota (Placa, Veículo, Unidade, Combustível padrão, Ativo).
  **Cadastre os veículos aqui antes de usar.** Para tirar um veículo da lista do app,
  marque Ativo = NÃO.

## Como instalar no Apps Script

1. Abra o projeto do app (Extensões > Apps Script, ou o projeto do web app).
2. Crie um arquivo de script chamado `Abastecimento` e cole o conteúdo de `Abastecimento.gs`.
3. Crie um arquivo HTML chamado `Abastecimento` (sem `.html`) e cole o conteúdo de `Abastecimento.html`.
4. Em **Serviços** (o "+" na barra lateral), adicione a **Drive API**, versão **v3**, com o identificador `Drive`.
5. Ligue a página ao app. No `doGet` que já existe, acrescente no início:

   ```js
   if (e && e.parameter && e.parameter.page === 'abastecimento') return abastecimentoPage();
   ```

   A tela fica em `URL_DO_APP?page=abastecimento`. Se o projeto não tiver `doGet`,
   crie um que só faça `return abastecimentoPage();`.
6. Rode `abTestarLeitor` uma vez no editor para autorizar as permissões e ver no log
   o leitor funcionando com uma nota de exemplo.
7. **Implantar > Gerenciar implantações > Editar > Nova versão.**
8. No celular do motorista, abra o link e use "Adicionar à tela inicial" para ficar como um app.

## Bom saber

- A leitura funciona bem em NFC-e impressa e nítida. Com cupom amassado, apagado ou
  fotografado torto, alguns campos podem vir vazios. O motorista completa à mão e a foto
  fica salva do mesmo jeito.
- O app confere se litros × preço bate com o total da nota e avisa quando não bate.
- Se o km digitado for menor que o último daquela placa, o app pede confirmação.
- **Km rodados** compara com o abastecimento anterior da mesma placa, na ordem das
  linhas. Lançamentos feitos pelo app já entram em ordem. Se for lançar algo antigo à
  mão, insira a linha na posição certa.
- Se o web app roda "como você", as fotos e o OCR ficam no seu Drive.
