# Agente de impressão do eyenote

Programa que fica rodando no computador (Windows) ligado à impressora. Quando alguém
aperta **Imprimir Receita** no tablet, a receita sai na impressora sozinha, sem clique.

## Como funciona

1. O tablet gera o PDF e grava um pedido na coleção `printJobs` do Firestore.
2. Este agente escuta a coleção em tempo real, reserva o pedido e manda o PDF para a
   impressora (via SumatraPDF, embutido no pacote `pdf-to-printer`).
3. O agente marca o pedido como `done` (ou `error`) e o tablet mostra o resultado.

Pedidos com mais de 2 minutos nunca são impressos: se o computador estava desligado,
nada sai fora de hora quando ele liga.

## Instalação (uma vez só)

1. Instale o Node.js (versão LTS) em https://nodejs.org.
2. Copie esta pasta `print-agent` para o computador, por exemplo em `C:\eyenote-print-agent`.
3. Dê dois cliques em `instalar.bat` e informe o endereço do site do eyenote quando pedir.

O agente passa a abrir sozinho, escondido, toda vez que o Windows liga. As receitas
saem na impressora padrão do Windows.

## Ajustes (`config.json`)

| Campo | Para que serve |
| --- | --- |
| `siteUrl` | Endereço do site do eyenote, de onde o agente busca a configuração. |
| `printer` | Nome exato de uma impressora. Vazio usa a padrão do Windows. |
| `maxAgeSeconds` | Idade máxima de um pedido para ainda ser impresso (padrão 120). |

Depois de mudar o `config.json` ou atualizar os arquivos, reinicie o computador.

## Problemas

- Veja o arquivo `agent.log` nesta pasta.
- Para testar sem gastar papel: `node agent.mjs --dry-run` salva os PDFs na pasta `saida`.
- Para remover da inicialização: `desinstalar.bat`.

## Pacote para download

O site serve este agente pronto em `/eyenote-print-agent.zip` (arquivo `public/eyenote-print-agent.zip`,
já com o `config.json` apontando para o site). Ao alterar o agente, gere o ZIP de novo.
