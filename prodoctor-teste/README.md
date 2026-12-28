# Teste de compatibilidade com o ProDoctor

Verifica se um programa externo consegue ler o nome do paciente na tela do ProDoctor
(instalado no Windows) e escrever no campo da evolução. É o primeiro passo do assistente
que vai inserir a refração prescrita. Não instala nada, não usa a internet e não salva
a evolução.

1. No ProDoctor, abra a evolução de um **paciente fictício**.
2. Extraia esta pasta e dê dois cliques em `testar.bat`.
3. Siga as instruções. O teste fotografa a janela para tentar ler o nome
   (a imagem é apagada em seguida) e escreve um texto no campo, colado e digitado.
4. Feche a evolução **sem salvar**.
5. Envie o conteúdo de `resultado.txt`. Ele traz tipos de controle e respostas sim/não,
   sem o nome do paciente e sem os textos do prontuário.

## O que já sabemos

- Teste 1 (ProDoctor Cloud 3.9.1, Windows 10): colar e digitar funcionam. O nome do paciente
  não apareceu na leitura simples e os acentos ficaram em dúvida; o teste 2 investiga os dois.
