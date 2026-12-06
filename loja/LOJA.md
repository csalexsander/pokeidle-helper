# Chrome Web Store: textos e imagens

Tudo que o painel da loja pede, pronto para copiar. As imagens desta pasta usam dados fictícios.

## Pacote

O mesmo zip da release (`pokeidle-helper.zip`), com o `manifest.json` na raiz.

## Página do item

**Nome:** Oak's Lab: ajudante para pokeidle.io (vem do manifest)

**Resumo (até 132 caracteres):**
Tipagem da zona, onde caçar, replays e perfil de PvP para o pokeidle.io. Tudo no seu navegador, sem jogar por você.

**Categoria:** Entretenimento (ou Jogos, se aparecer)
**Idioma:** Português (Brasil)

**Descrição:**

Ferramentas para quem joga pokeidle.io. A extensão só lê o que o próprio jogo já mostra para você: não clica, não joga e não envia nada para o servidor do jogo.

• Zona: tipagem do Pokémon enfrentado, fraquezas e qual Pokémon da sua party usar.
• Onde caçar: estima o XP/h e o ouro/h de cada hunt para o seu Pokémon e mede o que você está rendendo agora.
• Replays de PvP: grava as suas partidas para rever no player, com quem bateu em quem e quem caiu primeiro.
• Perfil de PvP: elo, histórico por semana, formações, fregueses e counters.
• Simulador (beta): testa o seu time e o posicionamento contra quem você já enfrentou.

Os dados ficam só no seu navegador. Código aberto: github.com/csalexsander/pokeidle-helper

Projeto de fã, não oficial. Sem vínculo, patrocínio ou aprovação do pokeidle.io, da Nintendo, da Game Freak, da Creatures ou da The Pokémon Company. Pokémon e nomes relacionados são marcas dos seus donos.

**Imagens:**
- Ícone: `icone-128.png`
- Capturas 1280×800: `tela-1-zona.png` a `tela-5-formacoes.png`
- Bloco promocional pequeno 440×280: `promo-440x280.png`

**Site:** https://csalexsander.github.io/pokeidle-helper/

## Privacidade

**Finalidade única:**
Ajudar o jogador do pokeidle.io com informações do próprio jogo (tipagem, recomendações e estimativas de caça) e com a análise dos próprios replays de PvP.

**Justificativa das permissões:**

| Permissão | Por quê |
|---|---|
| `storage` | Guardar as configurações, os replays de PvP e as medições de caça no próprio navegador. |
| `downloads` | Exportar os replays e baixar um replay em .json ou .md, com a janela de "Salvar como" para o jogador escolher onde salvar. |
| `unlimitedStorage` | Quem joga muito PvP acumula milhares de replays, que passam do limite padrão de 10 MB. Nada sai do navegador. |
| Acesso a `https://pokeidle.io/app*` (content scripts) | Mostrar o painel dentro do jogo e ler as mensagens que o próprio jogo já recebe. A extensão não envia nada ao jogo. |

**Código remoto:** Não, não uso código remoto. Todo o código está no pacote. Imagens de Pokémon vêm do repositório público de sprites da PokeAPI (só imagens).

**Uso de dados:** não coleta nenhum dado. Não marcar nenhuma categoria. Marcar as três declarações:
- não vendo nem transfiro dados a terceiros fora dos casos permitidos;
- não uso nem transfiro dados para fins não relacionados à finalidade única;
- não uso nem transfiro dados para avaliar crédito ou conceder empréstimos.

**Política de privacidade:** https://csalexsander.github.io/pokeidle-helper/privacidade.html

## Mensagem para a equipe do jogo

Olá, equipe do PokeIdle! Sou o Leguminoso, jogador, e fiz uma extensão gratuita e de código aberto para o jogo, a Oak's Lab (github.com/csalexsander/pokeidle-helper). Antes de publicar na Chrome Web Store, queria a aprovação de vocês, para ninguém que usar correr risco de ban.

O que ela faz:
• mostra a tipagem do Pokémon enfrentado e qual Pokémon da party usar;
• estima o XP/h de cada hunt para o Pokémon do jogador;
• grava os replays de PvP do próprio jogador para ele rever, com perfil, formações e um simulador.

O que ela não faz:
• não clica, não joga, não automatiza nada;
• não envia nenhuma mensagem ao servidor: só lê o que o jogo já mostra para o jogador;
• não guarda nem envia dados para fora: tudo fica no navegador de quem usa.

O nome é uma brincadeira com o laboratório do professor, mas ela não usa nenhum logo, arte ou identidade visual do jogo nem da série, e deixa claro em todo lugar que é um projeto de fã, não oficial.

Se tiver algo que vocês preferem que ela não faça ou mostre, eu ajusto. Se aprovarem, posso citar na página da extensão que ela é autorizada pela equipe.

Obrigado!
