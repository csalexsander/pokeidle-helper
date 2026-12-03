# pokeidle-helper

Um facilitador de qualidade de vida para o [pokeidle.io](https://pokeidle.io).

É uma extensão de navegador com duas funcionalidades, e cada uma pode ser ligada ou desligada no painel de configuração:

- **Painel de batalha:** um painel por cima do jogo que mostra **qual Pokémon da sua party usar** na zona em que você está farmando, junto com a tipagem, as fraquezas e as forças dos Pokémon selvagens.
- **Gravação de replays de PvP:** salva automaticamente as suas partidas de PvP (ranqueado, amistoso, guerra de guild, ginásio, campeonato, showdown e torneio) para você rever, baixar e **analisar com IA**.

<p align="center">
  <img src="docs/1-recomendado.png" width="270" alt="Painel recomendando o Blastoise contra Camerupt">
  &nbsp;
  <img src="docs/2-troca.png" width="270" alt="Painel sugerindo trocar o Geodude pelo Abomasnow contra um Charizard">
</p>

---

## Painel de batalha

### 1. Qual Pokémon usar (cartão verde, no topo)

O cartão em destaque mostra o Pokémon da sua party que se sai melhor contra a zona atual:

- **"derruba em ~N golpes"**: quantos golpes ele precisa para derrotar o adversário.
- **"aguenta ~N"**: quantos golpes do adversário ele suporta antes de desmaiar.
- **vantagem de tipo**: o multiplicador de dano do melhor tipo dele contra o adversário.
- **o que fazer**: `✓ Já está em campo` ou `↻ Troque o X por ele`.

A recomendação **não olha só o tipo**. Para cada Pokémon da party ela simula o duelo com a fórmula de dano do próprio jogo, usando **nível, ataque, defesa e HP** dos dois lados. Só é recomendado quem **aguenta a luta**. Entre esses, ganha quem derruba o adversário mais rápido.

> Exemplo: contra um Charizard Nv 100, um Geodude Nv 1 tem vantagem de tipo 4×, mas não aguenta um golpe. Por isso a recomendação é o Abomasnow Nv 1000, mesmo com tipo neutro (segunda imagem acima).

**Na Torre** não tem poção, e quem cai não volta. Por isso, lá a conta usa o **HP de agora** de cada Pokémon e mostra **de quantos adversários seguidos ele dá conta sem curar** ("sem poção, dá conta de ~N"). A recomendação prefere quem aguenta mais adversários em sequência.

As estimativas **se calibram sozinhas**. A cada golpe de verdade, a extensão compara o dano estimado com o real e se corrige. Depois de alguns combates na zona, os números ficam bem próximos do que acontece no jogo.

### 2. Os Pokémon da zona

Assim que você entra numa hunt, o painel já lista as espécies daquela área, antes mesmo do primeiro mob aparecer. Na Torre, as espécies vão entrando conforme surgem no mapa.

- Espécies com a **mesma tipagem ficam juntas**, como Dewpider e Araquanid.
- O Pokémon **em combate** aparece primeiro, com um ponto laranja e a barra de HP. Ele continua na tela até outro Pokémon entrar em combate ou até passar 1 minuto sem luta.
- Para cada grupo:
  - **Fraco**: tipos que causam dano extra nele (o **4×** fica marcado em amarelo).
  - **Forte**: tipos em que os golpes dele são super efetivos.
  - **Resiste**: tipos que causam menos dano nele (`0×` = imune).

<p align="center">
  <img src="docs/3-torre.png" width="270" alt="Painel na Torre mostrando dois grupos de espécies">
  &nbsp;
  <img src="docs/4-alerta.png" width="270" alt="Painel avisando que ninguém da party aguenta o adversário">
</p>

### 3. O resto da party

Uma linha por Pokémon:

| Indicação | Significado |
|---|---|
| `✓ ~N golpes` | vence com folga |
| `apertado ~N golpes` | vence, mas fica com pouco HP. Fique de olho nas poções |
| `✗ não aguenta` | desmaia antes de derrotar o adversário |

Passe o mouse sobre uma linha para ver os números completos. Se nenhum Pokémon da party aguenta, o cartão fica **laranja** e sugere outra zona (quarta imagem acima). Se um Pokémon que está fora da party seria bem melhor, o painel avisa no final.

---

## Replays de PvP

Com a gravação ligada, toda partida de PvP que o jogo te mostra é salva automaticamente quando termina. Um aviso rápido aparece no jogo: *🎞️ Replay salvo · contra Fulano*. Os replays ficam guardados **só no seu navegador**.

Tipos gravados (dá para escolher cada um no painel de configuração):

| Tipo | Padrão |
|---|---|
| PvP ranqueado, PvP amistoso (amigos), guerra de guild, desafio de ginásio, campeonato, showdown, torneio da comunidade | ligado |
| Treino (bancada) e raid, que não são PvP | desligado |

### Ver os replays salvos

Clique no ícone da extensão e depois em **Ver replays salvos**. As partidas aparecem agrupadas por dia, cada uma com o resultado, os pontos ganhos ou perdidos e os sprites dos dois times. Pokémon que caíram na partida ficam apagados, e o nível aparece embaixo de cada um. No topo ficam o número de partidas, a % de vitórias, o saldo de pontos e o seu elo atual.

<p align="center"><img src="docs/5-replays.png" width="820" alt="Página de replays salvos"></p>

Filtros:

- **Todas / Vitórias / Derrotas**, **modo** (ranqueado, amistoso, guerra…) e **oponente** (um por vez: escreva parte do nome e escolha na lista);
- **Pokémon**: escreva parte do nome e escolha na lista (ou aperte Enter) para adicionar até 5. A lista mostra os que já apareceram nos seus replays. Sem **Time fechado**, aparecem as partidas que têm **qualquer um** deles. Com **Time fechado** ligado, aparecem só as partidas em que **o mesmo time tem todos**: com 5 você acha um time exato; com 3, os times que têm os 3; e assim por diante;
- **em qual time**: qualquer um, o seu ou o do oponente (útil para achar as partidas contra um time específico).

Os Pokémon do filtro ficam com borda dourada na lista, e os números do topo passam a contar só as partidas filtradas.

<p align="center"><img src="docs/10-filtros.png" width="820" alt="Filtros de Pokémon e time fechado na lista de replays"></p>

Clique na partida (ou no **▶**) para assistir no player da extensão. O **⋯** de cada partida tem o resto:

| Opção | O que faz |
|---|---|
| **Copiar para IA** | copia um pedido de análise pronto + o resumo da partida. É só colar no ChatGPT, Claude, Gemini etc. |
| **Ver resumo** | mostra o resumo na tela |
| **Baixar .md** | baixa o resumo em Markdown |
| **Baixar .json** | baixa o replay completo, quadro a quadro (o mesmo formato que o jogo usa) |
| **Apagar** | apaga o replay |

O **⋯** do topo tem **Exportar tudo** (todos os replays num único `.json`, bom para backup ou para analisar várias partidas de uma vez), **Importar** (traz de volta um `.json` exportado, sem duplicar) e **Apagar tudo**.

### Assistir um replay

O **▶ Assistir** abre o replay num player próprio da extensão. O jogo nem precisa estar aberto: o player usa só o replay salvo, sem tocar no código nem nos arquivos do pokeidle.io.

<p align="center"><img src="docs/8-player.png" width="820" alt="Player de replays da extensão"></p>

- O campo é o **mesmo tabuleiro do PvP do jogo**: 30 casas por lado, nas mesmas 5 fileiras (6, 8, 8, 4 e 4 casas). As suas casas ficam embaixo, em azul, e as do oponente em cima, em vermelho. Cada casa mostra a coordenada na visão de quem joga aquele lado: a fileira (1 = linha de frente) e a coluna (A, B, C…). Os movimentos, golpes e mortes seguem quadro a quadro o replay do jogo, com o mesmo tempo de passo de cada Pokémon.
- Cada Pokémon aparece com o **sprite** dele sobre uma sombra na **cor do time** (azul ou laranja). Em cima fica a barra de HP e embaixo o nível. Quando um Pokémon é derrotado, ele fica apagado e marcado com um X.
- Os sprites vêm do repositório público [PokeAPI/sprites](https://github.com/PokeAPI/sprites) e são baixados na hora; não vêm do jogo nem ficam dentro da extensão. Sem internet, ou desligando a opção **Sprites** embaixo do player, cada Pokémon vira um círculo na cor do tipo com as iniciais. A opção **Coordenadas das casas** esconde ou mostra as coordenadas.
- As **habilidades (passivas)** das últimas versões do jogo também aparecem: dano de queimadura, veneno, Rocky Helmet e afins (com o ícone da habilidade), curas em verde, "esquivou", "falhou" e "confuso" em cima do Pokémon, e os ícones dos estados ativos (🔥 ☠️ ❄️ 🌩️ 🌱…) acima da barra de HP. No registro, o filtro **Só habilidades** mostra só esses eventos.
- Cada golpe aparece como um disparo na cor do tipo, com o dano subindo do alvo. Os números em **amarelo com "!"** são golpes super efetivos.
- No topo aparece o resultado com os **pontos ganhos ou perdidos** (por exemplo, `Derrota -6 pts (3.607 → 3.601)`), e ao lado do nome de cada jogador ficam o **elo e os pontos**. O replay do ranqueado traz os seus pontos e a sua **colocação no ranking**, então o seu elo é calculado exatamente como o jogo calcula (por exemplo, `Diamante III · #8.882 · 3.601 pts`; com 1.500+ pontos você só vira Mestre, Grão-Mestre ou Challenger quando está no top 500, 250 ou 100). Do oponente o replay só traz os pontos. Abaixo de 1.500 o elo dele é exato. Acima disso, a extensão **estima a colocação dele comparando os pontos dele com os seus** (e com as suas outras partidas ranqueadas dos últimos dias): quem tem mais pontos está na sua frente no ranking e quem tem menos está atrás. Quando todas as posições possíveis caem no mesmo elo ele aparece sem marca; quando é estimativa aparece com **~** (por exemplo, `~Diamante III`); e se os pontos dele estiverem a mais de 100 de distância das suas referências aparece só o mínimo garantido (por exemplo, `Diamante III+`). Passe o mouse para ver a posição estimada.
- Ao lado ficam os dois times **ao vivo** (HP, dano causado até o momento e abates) e o **registro** com os abates e os golpes grandes. Clicar numa linha do registro pula para alguns segundos antes daquele momento.
- Embaixo do player fica o **resumo da partida**: um quadro com abas **Quem fez o dano** (barras por Pokémon, com a % do time e os abates), **Quem aguentou o dano** (dano recebido, cura recebida e esquivas) e **Participação** (tempo em campo e golpes dados); um quadro de **habilidades (passivas)**, com o que cada uma fez (quantas vezes disparou, dano, cura, quem foi queimado/envenenado/paralisado, golpes que falharam, ataques confusos, esquivas); observações automáticas (quem carregou o time, quem entrou com nível baixo demais, quem ganhou a abertura, quem terminou de pé), os abates em ordem, a efetividade dos golpes de cada time (super, neutro, pouco efetivo, sem efeito) e os maiores golpes. Os itens com tempo são clicáveis e levam o replay até aquele momento.
- Controles: tocar/pausar, voltar ao começo, linha do tempo para arrastar e velocidades 0.5× a 8×. Atalhos: **espaço** toca/pausa e **← →** voltam ou avançam 5 segundos.

### Analisar com IA

O resumo gerado traz:

- resultado, pontos, duração e como a partida terminou;
- os dois times, com nível, HP, **dano causado e recebido** de cada Pokémon (sem contar o dano que passou do HP do alvo), abates e em que momento cada um caiu;
- a **linha do tempo dos abates**;
- os **golpes de cada Pokémon**: quantas vezes usou, dano total e efetividade média, e quantos foram super efetivos ou pouco efetivos;
- os **maiores golpes** da partida;
- **observações automáticas**: quem carregou o time, quem entrou com nível baixo demais e quantos dos ataques foram pouco efetivos.

<p align="center"><img src="docs/7-resumo-ia.png" width="820" alt="Resumo da partida pronto para a IA"></p>

Ao clicar em **Copiar para IA**, vai junto um pedido pedindo à IA que explique por que você ganhou ou perdeu, quais Pokémon renderam ou foram peso morto, como foram os matchups de tipo e o que mudar no time. Para uma análise ainda mais detalhada, anexe também o arquivo **.json**.

---

## Perfil de PvP

Uma página com o seu desempenho no PvP, montada a partir dos replays salvos. Abra pelo ícone da extensão (**Perfil de PvP**), pela engrenagem ⚙ do painel no jogo, ou pelo botão **Perfil** na lista de replays.

- **Topo:** seu nick, elo, pontos e posição no ranking, e ao lado o resumo: % de vitórias, vitórias e derrotas, sequência atual (com a melhor e a pior) e saldo de pontos;
- **Pontos no ranqueado:** gráfico com um ponto por partida (verde = vitória, vermelho = derrota). Passe o mouse para ver o adversário e os pontos, clique para assistir. Os losangos no topo marcam mudanças no seu time, lidas dos replays: em laranja, Pokémon que entrou, saiu, foi trocado por outro da mesma espécie, mudou de casa ou de habilidade; em azul, quando o time ficou bem mais forte (nível ou HP subiu 10% ou mais); passe o mouse para ver a mudança e a % de vitórias e os pontos antes e depois dela, para saber se a subida foi a troca ou sorte. Embaixo, o desempenho por modo e as últimas partidas (até a altura do cartão ao lado, com **Ver mais partidas** no fim);
- **Time atual:** a formação da sua última partida no tabuleiro, e as 5 **formações mais usadas** (mesmo time nas mesmas casas) com partidas, % de vitórias e pontos ganhos com cada uma. **Ver todas as formações** abre uma página com todas, que dá para ordenar por uso, % de vitórias, pontos ou mais recente. Clique numa formação para abrir a página dela: o tabuleiro grande e, ao lado, cada Pokémon com tipos, shiny, mega, corpo a corpo ou distância, AoE, Z-move, habilidade, poder e como ele foi nessa formação (dano por partida, % que terminou vivo, vezes MVP); depois partidas, % de vitórias e pontos, a lista de partidas jogadas com exatamente esse time nessas casas (com ▶ para assistir cada uma, e filtro de vitórias/derrotas) e os oponentes que ela mais enfrentou;
- **Seus Pokémon mais usados;**
- **🍖 Maiores fregueses:** os jogadores (ou Pokémon) contra quem você tem a maior % de vitórias;
- **🛡️ Maiores counters:** os jogadores (ou Pokémon) contra quem você tem a menor % de vitórias. Nas duas listas só entra quem você enfrentou pelo menos 2 vezes, e esse mínimo sobe sozinho (até 3% das suas partidas) quando você enfrenta muito os mesmos jogadores ou Pokémon: com muita rotatividade aparecem os de 2–3 partidas, e conforme as partidas repetidas aumentam, os de poucas partidas saem. A ordem leva em conta a % e a quantidade de partidas (5 de 5 fica acima de 2 de 2). Ninguém aparece nas duas listas. Clique num jogador para ver as partidas contra ele;
- **🏆 Últimos torneios:** campeonatos, showdowns e torneios da comunidade em que você se inscreveu, com o seu resultado (campeão, vice, 3º, colocação ou em andamento), quantos jogadores tinha e quem foi o campeão.

Dá para filtrar tudo por período (7 dias, 30 dias ou desde sempre) e por modo.

Clique num torneio para abrir a página dele:

- **Sua campanha:** as suas partidas na ordem em que aconteceram, com o adversário (e a seed dele), o placar, se foi vitória ou derrota, quando você caiu para a chave de perdedores e em que rodada foi eliminado (com a colocação aproximada). Fica claro onde você ganhou e perdeu, mesmo caindo cedo;
- **Chave:** vencedores, perdedores e finais em colunas. Comece por **Meu caminho**: só as suas partidas, vencedores e perdedores juntos na ordem em que aconteceram, sem precisar arrastar nada, e embaixo de cada uma a partida de onde o adversário veio. Ou escolha Top 8, 16, 32… ou a chave toda, em colunas. Em torneios grandes cada coluna mostra 48 partidas por vez (**Mostrar mais** traz o resto), então a página não trava nem com milhares de jogadores;
- **Replays:** partida com replay salvo tem **▶ Assistir**. As que o jogo tem replay mas você ainda não salvou têm **⬇ Buscar replay**: com o jogo aberto, a extensão faz o mesmo pedido que o botão "Assistir" da chave do jogo, e o replay é salvo.

O jogo só manda os dados de um torneio quando você abre a tela dele. Depois disso eles ficam salvos na extensão (com cópia de segurança), então o torneio continua no seu histórico mesmo quando sai da lista do jogo. Cada vez que você abre a tela de novo, os resultados novos se somam aos que já estavam salvos. Por isso, para um torneio aparecer (ou o resultado atualizar), abra no jogo a tela daquele campeonato, showdown ou torneio depois que ele terminar.

## Simulador de PvP

Testa o seu time contra o time de alguém que você já enfrentou, antes de mexer na formação de verdade. Abra pela engrenagem ⚙ no jogo (Simulador de PvP), pelo popup, pelo Perfil ou pela página de uma formação (Simular com essa formação).

- **Adversário:** escreva parte do nome de um jogador dos seus replays. Se ele usou mais de um time contra você, dá para escolher qual.
- **Seu time:** começa com a sua formação atual (ou outra salva). Em cada Pokémon, **Trocar** abre a sua coleção ou a opção **Colar ficha**: no jogo, abra qualquer Pokémon, use *Copiar para ChatGPT* e cole o texto. A extensão lê nível, stats, tipos, Z-move e AoE, e mostra a chance antes e depois da troca.
- **Resultado:** chance de vitória, duração prevista, dano médio e quanto cada Pokémon fica vivo, e uma tabela de confrontos (quanto tempo cada um leva para derrubar o outro sozinho).

A previsão vem dos seus replays e das regras do próprio jogo: a fórmula do dano, a tabela de tipos do PvP (vantagem ×2,5, desvantagem ×0,33), a escolha do golpe de maior dano, a Investida a cada 2 s, o passo de uma casa a cada 0,5 s sem diagonal, o alvo mais perto (pulando quem é imune), a ordem de ação dentro de cada passo a força de cada Pokémon estimada pelo HP, pelo nível e por ser shiny (o mesmo Pokémon em níveis diferentes soma informação), e se cada golpe é físico ou especial (aprendido pelo dano que ele causa). A partida é simulada 300 vezes, e a chance passa por uma correção aprendida nas suas partidas. No topo da página aparece quanto ele acerta nas suas próprias partidas, cada uma prevista sem ela na calibração (com os replays de teste, cerca de 3 em cada 4). As 18 passivas do PvP (Rocky Helmet, Burn, Freeze, Recover…) entram na simulação com os números lidos do próprio jogo, e cada Pokémon mostra a sua (passe o mouse para ler o que faz). É uma estimativa, não o jogo: o detalhe de quem mira quem fica de fora, e quanto mais replays, melhor.


### Os dados do simulador

- **Sem limite.** Cada partida gravada vira um *resumo* (quem bateu em quem, com qual golpe, quanto e quando), comprimido: cerca de 5 KB por partida. Os resumos ficam todos, para sempre. O limite que você escolhe no popup ("Guardar no máximo N replays completos") vale só para os replays completos, os que dá para assistir.
- **Pronto para abrir.** Sempre que chega uma partida nova, a extensão recalcula o simulador em segundo plano, fora da página do jogo, e guarda o resultado. Abrir o simulador fica instantâneo. Se o app não rodar o segundo plano, o simulador calcula ao abrir, também fora da tela.
- **Partidas de outras contas.** Na lista de replays, `⋯` → **Importar** aceita o `.json` exportado de qualquer conta. Você escolhe: **só para o simulador** (ele aprende com elas) ou **simulador e histórico** (aparecem também na lista de replays). O seu perfil continua mostrando só a sua conta.
- **Apagar.** "Apagar todos os replays" apaga os replays completos, e o simulador continua com o que aprendeu. Para zerar o simulador, use "Apagar dados do simulador".
- **Cópia de segurança.** Os resumos também ficam guardados no navegador, junto com a cópia dos replays, e voltam se você reinstalar a extensão.

## Painel de configuração

Clique no **ícone da extensão** na barra do navegador para abrir as configurações. Se o ícone não aparecer, clique no ícone de quebra-cabeça 🧩 e fixe o PokeIdle Helper com o alfinete 📌.

<p align="center"><img src="docs/6-configuracoes.png" width="300" alt="Painel de configuração"></p>

- **Painel de batalha:** liga ou desliga o painel por cima do jogo. Vale na hora, sem recarregar.
- **Gravar replays de PvP:** liga ou desliga a gravação.
  - escolha quais tipos de partida gravar;
  - **Avisar no jogo quando salvar:** mostra ou esconde o aviso de replay salvo;
  - **Guardar no máximo N replays:** quando passar do limite, os mais antigos são apagados (padrão: 300).
- **Perfil de PvP:** abre a página de perfil;
- **Ver replays salvos:** abre a página de replays.

### Direto no jogo (engrenagem ⚙)

No topo do painel de batalha ficam três botões:

- **◧ Compacto:** deixa só o Pokémon recomendado para a área. Clique de novo (▣) para ver tudo;
- **✕ Fechar:** o mesmo que desligar o painel na configuração. **Alt+Shift+P** abre de novo;
- **⚙ Engrenagem:** o essencial, sem sair do jogo:

  - **Gravar replays de PvP:** liga ou desliga a gravação;
  - **Perfil de PvP:** abre o perfil numa janela por cima do jogo;
  - **Ver replays salvos:** abre a lista de replays numa janela por cima do jogo (feche no ✕ ou com Esc). Dá para assistir dali mesmo;

---

## Como instalar

Funciona no **Google Chrome, Microsoft Edge, Brave, Opera** e outros navegadores baseados no Chromium. Por enquanto a extensão não está na Chrome Web Store, então a instalação é manual. Leva uns 2 minutos.

### Passo 1: baixe os arquivos

1. No topo desta página, clique no botão verde **`<> Code`** e depois em **Download ZIP**.
2. Descompacte o arquivo baixado (`pokeidle-helper-main.zip`) numa pasta que você **não vá apagar**, por exemplo `Documentos/pokeidle-helper`.

   > O navegador carrega a extensão direto dessa pasta. Se você apagar ou mover a pasta, a extensão para de funcionar.

### Passo 2: abra a página de extensões

Digite na barra de endereço:

| Navegador | Endereço |
|---|---|
| Chrome | `chrome://extensions` |
| Edge | `edge://extensions` |
| Brave | `brave://extensions` |
| Opera | `opera://extensions` |

### Passo 3: ative o modo do desenvolvedor

Ligue a chave **Modo do desenvolvedor** (*Developer mode*). No Chrome ela fica no canto superior direito. No Edge, fica no menu lateral esquerdo.

### Passo 4: carregue a extensão

1. Clique em **Carregar sem compactação** (*Load unpacked*).
2. Escolha a pasta **`extensao`**, que fica dentro da pasta que você descompactou. É a pasta onde está o arquivo `manifest.json`.
3. O **PokeIdle Helper** aparece na lista de extensões.

### Passo 5: fixe o ícone (opcional, mas recomendado)

Clique no ícone de quebra-cabeça 🧩 ao lado da barra de endereço e no alfinete 📌 do **PokeIdle Helper**. Assim o ícone das configurações fica sempre à mão.

### Passo 6: jogue

Abra (ou recarregue, se já estava aberto) o [pokeidle.io/app](https://pokeidle.io/app). O painel aparece no canto superior direito assim que o jogo conecta, e os replays de PvP começam a ser gravados.

- **Arraste** o painel pelo título para mudar de lugar. A posição fica salva.
- Clique em **`–`** para minimizar.

> Se aparecer "Esperando o jogo conectar…", recarregue a página do jogo. A extensão precisa estar ativa **antes** do jogo conectar.

---

## Como atualizar

1. Baixe o ZIP de novo (Passo 1) e substitua os arquivos da pasta antiga pelos novos.
2. Em `chrome://extensions`, clique no ícone **↻** (recarregar) do PokeIdle Helper.
3. Recarregue a página do jogo.

Prefira atualizar assim, sem remover a extensão. Se precisar remover e instalar de novo (ou se o seu app só deixa fazer assim), os replays não se perdem: a partir da v0.14.0 cada replay também fica guardado numa cópia de segurança no próprio site do jogo, e volta sozinho para a lista na primeira vez que você abrir o jogo depois de reinstalar. A configuração volta junto.

A cópia fica no navegador (ou app) e na conta em que o replay foi gravado. Limpar os dados do site pokeidle.io apaga ela também. Para guardar fora dali, use **Exportar tudo** na lista de replays, e **Importar** para trazer de volta.

---

## Perguntas frequentes

**Uso o jogo pelo IdleDeck (ou outro app, não um navegador). Funciona?**
Sim, desde que o app aceite extensões do Chrome. Esses apps costumam não ter o ícone de configurações da extensão, ou abrir ele separado da conta que está jogando. Por isso use a **engrenagem ⚙** do painel e o atalho **Alt+Shift+P**: eles valem para a conta aberta. Os replays ficam salvos por conta, e a lista aberta pela engrenagem mostra os da conta em que você está.

**A extensão joga por mim ou mexe na minha conta?**
Não. Ela só **lê** as informações que o servidor do jogo já manda para o seu navegador, como a zona, os mobs, a sua party, o dano dos golpes e os replays. Ela não envia nada ao servidor, não clica em nada e não troca Pokémon sozinha. A troca é sempre com você.

**Ela coleta meus dados?**
Não. Tudo roda no seu navegador. Ficam salvos localmente só as configurações, a posição do painel, os tipos já vistos, a calibração de dano e os seus replays. Nada é enviado para fora. A IA só recebe o que você mesmo copiar e colar.

**Quanto espaço os replays ocupam?**
Uns 10 a 30 KB cada. 300 replays ocupam menos de 10 MB.

**Um replay não foi salvo. Por quê?**
Confira se a gravação e o tipo daquela partida estão ligados no painel de configuração. O replay só é salvo quando o jogo envia a partida para o seu navegador, ou seja, quando a partida termina com o jogo aberto. Se a mesma partida chegar de novo (por exemplo, ao abrir o histórico), ela não é duplicada.

**Por que os números são aproximados ("~")?**
O servidor manda o nível e o HP dos selvagens, mas não manda o ataque e a defesa deles. Esses valores são estimados pelos stats base da espécie e depois corrigidos com o dano real dos combates. Golpes de cobertura, itens e poções não entram na conta.

**Funciona no celular?**
Não. Navegadores de celular, em geral, não aceitam extensões instaladas assim.

---

## Para desenvolvedores

| Arquivo | Função |
|---|---|
| `extensao/manifest.json` | Manifest V3: um content script no `world: "MAIN"`, outro isolado, o popup e as permissões `storage`/`unlimitedStorage` |
| `extensao/helper.js` | roda dentro da página: escuta o WebSocket do jogo (`welcome`, `estado`, `campo`, `campo.init`, `batalha`), desenha o painel num Shadow DOM e captura qualquer objeto de replay (`atores` + `quadros`) |
| `extensao/ponte.js` | content script isolado: leva a configuração para o `helper.js` e grava os replays em `chrome.storage.local` (via `window.postMessage`) |
| `extensao/config.js` | configuração padrão e categorias de replay |
| `extensao/analisador.js` | transforma o replay em estatísticas e no resumo em Markdown para IA |
| `extensao/popup.*` | painel de configuração |
| `extensao/replays.*` | página de replays salvos |
| `extensao/player.*` | player de replays próprio (canvas), independente do jogo |

Formato do replay (o mesmo do player do jogo): `atores` (`s` slot, `g` lado, `n` nome, `nv`, `mhp`, `dono`, `tr` = treinador), `golpes` (tabela `n`/`t`/`pw`) e `quadros` (`t` ms, `a` = ataques em grupos de 6: `[de, para, golpe, dano, ef×100, stab]`, `h` = `[slot, hp]…`, `m` = desmaiados, `e` = eventos como `abate`).

No console da página, `window.__pkHelper.estado` e `window.__pkHelper.calib` ajudam a depurar.

Este é um projeto de fã, sem ligação com o pokeidle.io, a Nintendo, a Game Freak, a Creatures ou a The Pokémon Company. Pokémon e os sprites são marcas e propriedade dos seus donos; os sprites são carregados do PokeAPI só para exibição.

## Licença

[MIT](LICENSE)
