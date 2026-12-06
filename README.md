# Oak’s Lab

Extensão de navegador para o [pokeidle.io](https://pokeidle.io). Ajuda na hunt e guarda o seu PvP.

> Projeto de fã, **não oficial**. Sem vínculo com o pokeidle.io, a Nintendo, a Game Freak ou The Pokémon Company.

**[Página da extensão](https://csalexsander.github.io/pokeidle-helper/)** · **[Baixar .zip](https://github.com/csalexsander/pokeidle-helper/releases/latest/download/pokeidle-helper.zip)** · Chrome Web Store: em breve

<p align="center">
  <img src="docs/1-recomendado.png" width="270" alt="Painel recomendando um Pokémon da party">
  &nbsp;
  <img src="docs/2-troca.png" width="270" alt="Painel sugerindo uma troca">
</p>

## O que faz

| | |
|---|---|
| [Onde caçar](#onde-caçar) | a hunt que mais rende XP ou ouro para o seu Pokémon, e quanto você está tirando agora |
| [Painel de batalha](#painel-de-batalha) | qual Pokémon da party usar na zona, e as fraquezas de cada espécie |
| [Torre](#torre) | a mesma conta sem poção, com o HP de agora |
| [Replays de PvP](#replays-de-pvp) | grava toda partida, com filtros, exportar e importar |
| [Player](#player) | assista os replays sem abrir o jogo |
| [Resumo para IA](#resumo-para-ia) | a partida em texto, pronta para colar no ChatGPT, Claude, Gemini… |
| [Perfil de PvP](#perfil-de-pvp) | elo, gráfico do ranqueado, formações, fregueses e counters |
| [Torneios](#torneios) | a sua campanha e a chave de cada torneio |
| [Simulador (beta)](#simulador-de-pvp-beta) | chance de vitória do seu time contra quem você já enfrentou |

Tudo roda no seu navegador. A extensão só lê o que o jogo já manda, não joga por você e não envia nada para fora ([como funciona e regras](https://csalexsander.github.io/pokeidle-helper/legal.html) · [privacidade](https://csalexsander.github.io/pokeidle-helper/privacidade.html)).

---

## Onde caçar

A aba principal do painel (a aba que você escolher fica salva; na Torre o painel abre na Zona). Para o Pokémon em campo, ou outro da party que você escolher, lista as hunts liberadas para o seu nível de treinador pelo XP/h ou ouro/h base (XP sem bônus).

- A conta usa as regras do jogo: XP do nível da hunt por abate, fórmula de dano, HP dos selvagens, efetividade amplificada da hunt, golpes da espécie com a recarga do Speed, Z-move, Investida e TM AoE.
- O passo do herói é medido no próprio campo, então a bicicleta entra na conta.
- O **Dia Sazonal** entra no dano: o seu Pokémon do tipo do dia bate 2×, e o selvagem do tipo do dia recebe ¼ do dano (a não ser com o Shield do Novato). O **Bestiário** também entra, com o bônus por tipagem dos seus abates.
- As **Prey** ativas do dia entram na conta: spawn (+1 a +5 selvagens da espécie por onda) e dano (+10% a +50% contra ela). A hunt com Prey ganha o selo, ex. `+4 · 50%`, e as Prey ativas aparecem no topo da aba; a conta muda assim que você roleta ou escolhe.
- A conta é feita aos poucos, só quando algo muda (nível, Pokémon, ritmo medido), para não pesar no jogo.
- **Agora:** na hunt atual, mostra o seu XP/h base e os abates/h medidos (sem contar quando você fica parado), compara com o mesmo número da linha do ranking (a sua média ✓ ou a estimativa ≈) e, depois de 3 min, avisa se outra hunt rende mais. A folga exigida acompanha a incerteza (8% se já medida, 30% se nunca medida), para não ficar pulando de mapa em mapa.
- O ritmo de cada mapa é aprendido nas hunts em que você caça: ✓ é medido por você com esse Pokémon, ≈ é um mapa que você ainda não mediu.
- Na engrenagem, **Copiar medições de caça** copia os dados medidos (sem nicks), para ajudar a calibrar.

## Painel de batalha

Fica por cima do jogo, no canto. Arraste pelo título; `–` minimiza, `◧` deixa só a recomendação, `✕` fecha (**Alt+Shift+P** abre de novo).

- **Cartão do topo:** o melhor Pokémon da party para a zona, quantos golpes ele leva para derrubar e quantos aguenta, e se já está em campo ou com quem trocar.
- A conta usa a fórmula de dano do jogo com nível, ataque, defesa e HP dos dois lados. Só recomenda quem aguenta a luta.
- **Espécies da zona:** aparecem assim que você entra na hunt. Mesma tipagem fica junta. Para cada uma: **Fraco** (4× em amarelo), **Forte** e **Resiste** (0× = imune).
- **Resto da party:** `✓ ~N golpes`, `apertado` ou `✗ não aguenta`. Passe o mouse para ver os números.
- Se ninguém aguenta, o cartão fica laranja e sugere outra zona.
- Os números se ajustam sozinhos com o dano real de cada golpe.

### Torre

Na Torre não tem poção e quem cai não volta. O painel usa o **HP de agora** e mostra de quantos adversários seguidos cada um dá conta ("sem poção, dá conta de ~N").

<p align="center">
  <img src="docs/3-torre.png" width="270" alt="Painel na Torre">
  &nbsp;
  <img src="docs/4-alerta.png" width="270" alt="Aviso de que ninguém aguenta">
</p>

---

## Replays de PvP

Toda partida termina salva, com um aviso rápido no jogo. Grava ranqueado, amistoso, guerra de guild, ginásio, campeonato, showdown e torneio (treino e raid ficam desligados; dá para mudar cada um).

<p align="center"><img src="docs/5-replays.png" width="820" alt="Lista de replays"></p>

- Agrupados por dia, com resultado, pontos e os dois times.
- **Filtros:** vitórias ou derrotas, modo, oponente e até 5 Pokémon. Com **Time fechado**, só as partidas em que o mesmo time tem todos. Dá para escolher em qual time procurar.
- `⋯` de cada partida: copiar para IA, ver resumo, baixar `.md` ou `.json`, apagar.
- `⋯` do topo: exportar tudo, importar, apagar.
- **Quantos guardar:** você escolhe no popup quantos replays completos manter (padrão 300). Os mais antigos saem.
- **Cópia de segurança:** os replays também ficam no próprio site do jogo e voltam se você reinstalar a extensão.

<p align="center"><img src="docs/10-filtros.png" width="820" alt="Filtros de Pokémon"></p>

### Player

<p align="center"><img src="docs/8-player.png" width="820" alt="Player de replays"></p>

- O tabuleiro do PvP do jogo (30 casas por lado), quadro a quadro.
- Sprites do [PokeAPI/sprites](https://github.com/PokeAPI/sprites); sem internet, círculos na cor do tipo.
- Golpes com dano subindo do alvo (amarelo com "!" = super efetivo), passivas, curas, esquivas e estados.
- Elo e pontos dos dois jogadores. O elo do oponente acima de 1.500 é estimado pelos pontos (`~` = estimativa).
- Times ao vivo com o ícone de cada Pokémon, ✦ para shiny e o tipo do Z-move usado. Em tela estreita, os times vêm logo abaixo do tabuleiro.
- Registro clicável e, embaixo, o resumo: quem causou e quem aguentou o dano, participação, passivas, abates e maiores golpes.
- 0,5× a 8×. **Espaço** toca/pausa, **← →** pulam 5 s.

### Resumo para IA

<p align="center"><img src="docs/7-resumo-ia.png" width="820" alt="Resumo da partida"></p>

Resultado, times com dano causado e recebido, abates, golpes de cada Pokémon com efetividade, maiores golpes e observações. **Copiar para IA** já leva o pedido de análise junto. Para mais detalhe, anexe o `.json`.

---

## Perfil de PvP

Abra pelo popup, pela engrenagem ⚙ do painel ou pela lista de replays. Abre na hora com o perfil da última vez e se atualiza sozinho a cada partida nova, mesmo com milhares de partidas salvas.

<p align="center"><img src="docs/11-perfil.png" width="820" alt="Perfil de PvP"></p>

- Elo, pontos, posição, % de vitórias, sequência e saldo.
- **Gráfico do ranqueado:** as últimas 60 ranqueadas, sem atravessar o reset do domingo 00:00 de Brasília (até a 2ª ranqueada da semana, mostra a semana passada). Losangos marcam mudanças no time, com a % de vitórias antes e depois.
- **Semanas:** no fim da página, uma linha por semana com pontos no fim, partidas, V–D, % de vitórias e saldo.
- Desempenho por modo e últimas partidas.
- **Time atual e formações:** as mais usadas, com partidas, vitórias e pontos.
- Pokémon mais usados, **maiores fregueses** e **maiores counters** (jogadores ou Pokémon).
- Filtro por período e por modo.

### Formações

<p align="center"><img src="docs/14-formacoes.png" width="820" alt="Formações ordenadas por % de vitórias"></p>

- Cada formação que você usou, com as casas de cada Pokémon, partidas, % de vitórias e pontos.
- Ordene por mais usadas, **maior % de vitórias**, pontos ou mais recentes; filtre por período e modo.
- A página de cada formação mostra o desempenho de cada Pokémon, as partidas e os oponentes, e tem **Simular com essa formação**.

### Torneios

<p align="center"><img src="docs/12-torneio.png" width="820" alt="Página de torneio"></p>

- **Sua campanha:** cada partida na ordem, com placar, quando caiu para os perdedores e a colocação.
- **Chave:** só o seu caminho, top 8, 16, 32… ou inteira. Aguenta torneios com milhares de jogadores.
- **▶ Assistir** nas partidas salvas e **⬇ Buscar replay** nas outras (com o jogo aberto).

O jogo só manda os dados quando você abre a tela do torneio. Abra depois que ele terminar para atualizar.

---

## Simulador de PvP (beta)

> **Beta:** é uma estimativa feita com os seus replays e pode errar, principalmente com Pokémon e times que você ainda não enfrentou.

Testa o seu time contra alguém que você já enfrentou. Abra pela engrenagem ⚙, pelo popup, pelo perfil ou pela página de uma formação.

<p align="center"><img src="docs/13-simulador.png" width="820" alt="Simulador de PvP"></p>

- **Adversário:** qualquer jogador dos seus replays (quem você mais enfrentou aparece primeiro), com cada time que ele usou.
- **Seu time:** a formação atual ou outra salva. **Trocar** abre a sua coleção ou **Colar ficha** (no jogo, *Copiar para ChatGPT* de qualquer Pokémon).
- **Editar:** mude o nível, o Z-move (tipo e físico/especial), a forma mega e o refino de cada stat.
- **Campo:** arraste um Pokémon (ele cai na casa mais perto, não precisa acertar o quadrado) ou toque nele e depois na casa nova.
- **🔍 Melhor formação:** em duas etapas. A **triagem** testa centenas de posições do mesmo time (a sua, 40 sorteadas e as vizinhas das melhores: mover cada Pokémon uma casa, trocar dois de lugar) contra uma amostra de até 60 treinadores com 20 simulações. A **confirmação** joga a sua formação e as 10 melhores da triagem contra todos os treinadores escolhidos, com o número de simulações escolhido. Mostra o resultado real de cada formação que você já jogou e só recomenda trocar quando o ganho passa de 5 pts. Um clique aplica a formação.
- **Só simula quando você clica** em ▶ Simular. Mudar o time não trava a página; o resultado antigo fica marcado até você simular de novo.
- **Simulações:** escolha quantas partidas simular (50 a 5.000) e veja quantas você ganhou. Roda em segundo plano, com barra de progresso, tempo restante e botão de parar.
- **Todos:** simula contra todos os treinadores que você já enfrentou, no último time de cada um com cada Pokémon no nível mais alto já visto. Escolha até quantos (quem você mais enfrentou entra primeiro); a lista mostra os mais difíceis primeiro.
- **Assistir uma simulação:** abre uma das partidas simuladas no player, com os Pokémon andando e batendo. **↻ Outra** sorteia outra.
- **Resultado:** chance de vitória, antes e depois da troca, duração, destaque e maior ameaça, dano e sobrevivência de cada um, e a tabela de confrontos.
- Simula a partida 300 vezes com as regras do jogo (dano, tipos do PvP, escolha de golpe, cooldowns, movimento, alvo, ordem de ação e as 18 passivas) e com a força de cada Pokémon aprendida dos seus replays.
- Mostra quanto acerta nas suas próprias partidas (86% nos testes).
- Um Pokémon da coleção que já lutou nos seus replays entra com a força medida nas partidas, não pelos stats.
- O Pokémon da coleção ou da ficha entra no **nível do PvP**, como o jogo faz (até 150 igual; acima, reduzido: Nv 3.486 luta como ~618), com os stats nesse nível.
- **Seu histórico pesa:** se você já enfrentou aquele time, cada partida real conta como um quarto da simulação.
- O Z-move que aparece na sua coleção já entra, mesmo antes de aparecer num replay.

### Os dados do simulador

- Cada partida vira um resumo comprimido (uns 5 KB) que fica **para sempre**, mesmo quando o replay completo sai pelo limite.
- O cálculo roda em segundo plano a cada partida nova, então o simulador abre na hora.
- **Outras contas:** em Replays, `⋯` → Importar aceita o `.json` de qualquer conta. Escolha **só para o simulador** ou **simulador e histórico**. O perfil continua só com a sua conta.
- "Apagar todos os replays" mantém o simulador. Para zerar, use "Apagar dados do simulador".

---

## Configuração

<p align="center"><img src="docs/6-configuracoes.png" width="300" alt="Popup de configuração"></p>

- **Popup** (ícone da extensão): painel de batalha, gravação de replays, tipos gravados, aviso no jogo, limite de replays completos, atalhos para perfil e replays.
- **Engrenagem ⚙** no painel: gravação, perfil, replays e simulador sem sair do jogo. Em apps como o IdleDeck, use ela: vale para a conta aberta.

---

## Como instalar

Chrome, Edge, Brave, Opera e apps que aceitam extensões do Chrome (IdleDeck, por exemplo).

1. Baixe o [**pokeidle-helper.zip**](https://github.com/csalexsander/pokeidle-helper/releases/latest/download/pokeidle-helper.zip) e descompacte numa pasta que você não vá apagar.
2. Abra `chrome://extensions` (ou `edge://extensions`, `brave://extensions`, `opera://extensions`).
3. Ligue o **Modo do desenvolvedor**.
4. **Carregar sem compactação** e escolha a pasta (a que tem o `manifest.json`).
5. Abra ou recarregue o [pokeidle.io/app](https://pokeidle.io/app).

> "Esperando o jogo conectar…"? Recarregue a página do jogo. A extensão precisa estar ativa antes do jogo conectar.

**Atualizar:** troque os arquivos da pasta, clique em ↻ na página de extensões e recarregue o jogo. Os replays não se perdem.

---

## Perguntas frequentes

**Mexe na minha conta?** Não. Só lê o que o servidor já manda. Não clica, não troca Pokémon e não envia nada.

**Por que os números têm "~"?** O jogo não manda ataque e defesa dos selvagens. A extensão estima pelos stats base e corrige com o dano real.

**Um replay não foi salvo.** Veja se a gravação e aquele tipo de partida estão ligados. O replay só chega quando a partida termina com o jogo aberto.

**Quanto espaço ocupa?** Uns 10 a 30 KB por replay completo e 5 KB por resumo.

**Funciona no celular?** Não.

---

## Para desenvolvedores

| Arquivo | Função |
|---|---|
| `manifest.json` | MV3: content script no `world: "MAIN"` (`helper.js`), outro isolado, service worker e popup |
| `helper.js` | escuta o WebSocket do jogo, desenha o painel (Shadow DOM) e captura replays |
| `ponte.js` | leva a configuração ao `helper.js`, grava replays, resumos e a cópia de segurança |
| `analisador.js` | estatísticas e resumo em Markdown |
| `resumos.js` | resumo comprimido de cada partida (gzip + base64) |
| `sim-modelo.js` | modelo e simulação do PvP |
| `sim-precalculo.js`, `fundo.js`, `sim-worker.js` | calibração em segundo plano |
| `replays.*`, `player.*`, `perfil.*`, `formacao*.*`, `torneio.*`, `simulador.*`, `popup.*` | páginas |

`window.__pkHelper.estado` e `window.__pkHelper.calib` no console ajudam a depurar.

**Release:** suba a versão no `manifest.json` e faça push na `main`. O GitHub Actions monta o `.zip` e publica a release `vX.Y.Z` (se ela ainda não existir).

Projeto de fã, sem ligação com o pokeidle.io, a Nintendo, a Game Freak, a Creatures ou a The Pokémon Company. Pokémon e os sprites são marcas dos seus donos.

## Licença

[MIT](LICENSE)
