# pokeidle-helper

Um facilitador de qualidade de vida para o [pokeidle.io](https://pokeidle.io).

É uma extensão de navegador que coloca um painel por cima do jogo. Ele mostra **qual Pokémon da sua party usar** na zona em que você está farmando, junto com a tipagem, as fraquezas e as forças dos Pokémon selvagens.

<p align="center">
  <img src="docs/1-recomendado.png" width="270" alt="Painel recomendando o Blastoise contra Camerupt">
  &nbsp;
  <img src="docs/2-troca.png" width="270" alt="Painel sugerindo trocar o Geodude pelo Abomasnow contra um Charizard">
</p>

---

## O que ele mostra

### 1. Qual Pokémon usar (cartão verde, no topo)

O cartão em destaque mostra o Pokémon da sua party que se sai melhor contra a zona atual:

- **"derruba em ~N golpes"**: quantos golpes ele precisa para derrotar o adversário.
- **"aguenta ~N"**: quantos golpes do adversário ele suporta antes de desmaiar.
- **vantagem de tipo**: o multiplicador de dano do melhor tipo dele contra o adversário.
- **o que fazer**: `✓ Já está em campo` ou `↻ Troque o X por ele`.

A recomendação **não olha só o tipo**. Para cada Pokémon da party ela simula o duelo com a fórmula de dano do próprio jogo, usando **nível, ataque, defesa e HP** dos dois lados. Só é recomendado quem **aguenta a luta**. Entre esses, ganha quem derruba o adversário mais rápido.

> Exemplo: contra um Charizard Nv 100, um Geodude Nv 1 tem vantagem de tipo 4×, mas não aguenta um golpe. Por isso a recomendação é o Abomasnow Nv 1000, mesmo com tipo neutro (segunda imagem acima).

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

### Passo 5: jogue

Abra (ou recarregue, se já estava aberto) o [pokeidle.io/app](https://pokeidle.io/app). O painel aparece no canto superior direito assim que o jogo conecta.

- **Arraste** o painel pelo título para mudar de lugar. A posição fica salva.
- Clique em **`–`** para minimizar.

> Se aparecer "Esperando o jogo conectar…", recarregue a página do jogo. A extensão precisa estar ativa **antes** do jogo conectar.

---

## Como atualizar

1. Baixe o ZIP de novo (Passo 1) e substitua os arquivos da pasta antiga pelos novos.
2. Em `chrome://extensions`, clique no ícone **↻** (recarregar) do PokeIdle Helper.
3. Recarregue a página do jogo.

---

## Perguntas frequentes

**A extensão joga por mim ou mexe na minha conta?**
Não. Ela só **lê** as informações que o servidor do jogo já manda para o seu navegador, como a zona, os mobs, a sua party e o dano dos golpes. Ela não envia nada ao servidor, não clica em nada e não troca Pokémon sozinha. A troca é sempre com você.

**Ela coleta meus dados?**
Não. Tudo roda no seu navegador. Só ficam salvos localmente a posição do painel, os tipos já vistos e a calibração de dano.

**Por que os números são aproximados ("~")?**
O servidor manda o nível e o HP dos selvagens, mas não manda o ataque e a defesa deles. Esses valores são estimados pelos stats base da espécie e depois corrigidos com o dano real dos combates. Golpes de cobertura, itens e poções não entram na conta.

**Funciona no celular?**
Não. Navegadores de celular, em geral, não aceitam extensões instaladas assim.

---

## Para desenvolvedores

- `extensao/manifest.json`: extensão Manifest V3 com um único content script em `world: "MAIN"`, rodando em `https://pokeidle.io/app*`.
- `extensao/helper.js`: escuta o WebSocket do jogo (mensagens `welcome`, `estado`, `campo`, `campo.init` e `batalha`), monta o estado e desenha o painel num Shadow DOM.
- No console da página, `window.__pkHelper.estado` e `window.__pkHelper.calib` ajudam a depurar.

Este é um projeto de fã, sem ligação com o pokeidle.io, a Nintendo, a Game Freak, a Creatures ou a The Pokémon Company.

## Licença

[MIT](LICENSE)
