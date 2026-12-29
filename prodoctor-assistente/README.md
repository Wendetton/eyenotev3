# Assistente do EyeNote para o ProDoctor

Programa que fica ao lado do relógio do Windows e escreve na evolução do ProDoctor a
refração prescrita no EyeNote. Não precisa de Node.js nem de senha de administrador.

## Instalar

1. Extraia o ZIP e dê dois cliques em `instalar.bat`.
2. Informe quem atende no computador.

Ele passa a abrir sozinho com o Windows. Para remover, use `desinstalar.bat`.

## Usar

1. Selecione o paciente e preencha a refração no EyeNote.
2. No ProDoctor, clique no campo da evolução e aperte **Ctrl+Espaço**.
3. Confira o painel: nome no EyeNote, trecho da tela do ProDoctor onde ele foi lido e texto.
4. Aperte **Ctrl+Espaço** de novo para inserir, ou **Esc** para cancelar.
5. Confira a evolução e salve. O assistente nunca salva.

Se o nome não for encontrado na tela, ou se o grau estiver todo zerado, o painel fica
vermelho e só **Ctrl+Shift+Espaço** insere. O painel some em 40 segundos.

## Como funciona

- Lê no Firestore o paciente selecionado (`documents/{médico}`) e a refração dele
  (`documents/{médico}/patients/{paciente}`). Não grava nada no EyeNote.
- O ProDoctor Cloud usa Chromium e não expõe a tela à automação do Windows. Por isso o nome é
  lido por OCR do próprio Windows, no computador. A imagem é temporária e apagada em seguida.
- Antes de colar, confere outra vez o paciente do EyeNote, a janela e o nome na tela.
- O nome pode ser lido em qualquer parte da janela, inclusive numa agenda aberta ao lado: por
  isso o painel mostra o trecho lido.

## Ajustes e problemas

Arquivos em `%LOCALAPPDATA%\EyenoteAssistente`:

- `config.json`: `tecla` (padrão `Ctrl+Space`; aceita também `F1` a `F12`), `siteUrl` e o médico. Feche e abra o assistente depois de mudar.
- `assistente.log`: registro sem nome nem dado de paciente.

Testes das regras: `pwsh -File teste/nucleo.teste.ps1`.
