// Lê um replay do pokeidle.io e transforma em estatísticas e num resumo em
// Markdown, pronto para colar numa IA (ChatGPT, Claude, Gemini…).
//
// Formato do replay (o mesmo que o jogo usa no player de replays):
//   atores:  [{ s: slot, g: lado (0|1), n: nome, nv, mhp, hp, dono, tr: 1 se for o treinador }]
//   golpes:  [{ n: nome, t: tipo, pw: força }]   (tabela; os ataques apontam para o índice)
//   quadros: [{ t: ms,
//               a: [de, para, golpe, dano, ef×100, stab] × N   (ataques)
//               h: [slot, hp] × N                              (HP depois do quadro)
//               m: [slots que desmaiaram]
//               e: [{ k: 'abate', a: nick, ap: pokémon, as: slot, p: vítima, v: nick da vítima }] }]
/* exported pkhGolpesDoReplay, pkhUrlSprite, pkhDefinirCatalogo, PKH_PROMPT_IA, pkhAnalisar, pkhMetaDoReplay, pkhResumoMarkdown, pkhTextoParaIA, pkhFmtTempo, pkhObservacoes, PKH_PASSIVAS */

// Sprite público (repositório PokeAPI/sprites). O número da Pokédex sai do
// "looktype" do replay: 6xxxx = normal, 7xxxx = shiny; formas regionais caem
// no sprite da forma base.
const PKH_URL_SPRITES = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';
// Megas e primais têm sprite próprio no PokeAPI (ids 10xxx), achado pelo nome:
// "Mega Charizard Y" -> charizard-mega-y, "Primal Kyogre" -> kyogre-primal.
const PKH_MEGAS = {"venusaur-mega":10033,"charizard-mega-x":10034,"charizard-mega-y":10035,"blastoise-mega":10036,"alakazam-mega":10037,"gengar-mega":10038,"kangaskhan-mega":10039,"pinsir-mega":10040,"gyarados-mega":10041,"aerodactyl-mega":10042,"mewtwo-mega-x":10043,"mewtwo-mega-y":10044,"ampharos-mega":10045,"scizor-mega":10046,"heracross-mega":10047,"houndoom-mega":10048,"tyranitar-mega":10049,"blaziken-mega":10050,"gardevoir-mega":10051,"mawile-mega":10052,"aggron-mega":10053,"medicham-mega":10054,"manectric-mega":10055,"banette-mega":10056,"absol-mega":10057,"garchomp-mega":10058,"lucario-mega":10059,"abomasnow-mega":10060,"latias-mega":10062,"latios-mega":10063,"swampert-mega":10064,"sceptile-mega":10065,"sableye-mega":10066,"altaria-mega":10067,"gallade-mega":10068,"audino-mega":10069,"sharpedo-mega":10070,"slowbro-mega":10071,"steelix-mega":10072,"pidgeot-mega":10073,"glalie-mega":10074,"diancie-mega":10075,"metagross-mega":10076,"kyogre-primal":10077,"groudon-primal":10078,"rayquaza-mega":10079,"camerupt-mega":10087,"lopunny-mega":10088,"salamence-mega":10089,"beedrill-mega":10090,"clefable-mega":10278,"victreebel-mega":10279,"starmie-mega":10280,"dragonite-mega":10281,"meganium-mega":10282,"feraligatr-mega":10283,"skarmory-mega":10284,"froslass-mega":10285,"emboar-mega":10286,"excadrill-mega":10287,"scolipede-mega":10288,"scrafty-mega":10289,"eelektross-mega":10290,"chandelure-mega":10291,"chesnaught-mega":10292,"delphox-mega":10293,"greninja-mega":10294,"pyroar-mega":10295,"floette-mega":10296,"malamar-mega":10297,"barbaracle-mega":10298,"dragalge-mega":10299,"hawlucha-mega":10300,"zygarde-mega":10301,"drampa-mega":10302,"falinks-mega":10303,"raichu-mega-x":10304,"raichu-mega-y":10305,"chimecho-mega":10306,"absol-mega-z":10307,"staraptor-mega":10308,"garchomp-mega-z":10309,"lucario-mega-z":10310,"heatran-mega":10311,"darkrai-mega":10312,"golurk-mega":10313,"meowstic-male-mega":10314,"crabominable-mega":10315,"golisopod-mega":10316,"magearna-mega":10317,"zeraora-mega":10319,"scovillain-mega":10320,"glimmora-mega":10321,"baxcalibur-mega":10325};
function pkhIdDaForma(nome) {
  const p = String(nome ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  const i = p.findIndex((w) => w === 'mega' || w === 'primal');
  if (i < 0) return null;
  const forma = p[i];
  const depois = p.slice(i + 1);
  const letra = forma === 'mega' && /^[xyz]$/.test(depois.at(-1) ?? '') ? depois.pop() : null;
  // a espécie é a última palavra antes da letra (descarta apelidos como "Brave", "Shiny")
  for (let k = depois.length; k >= 1; k--) {
    const especie = depois.slice(k - 1).join('-');
    const id = PKH_MEGAS[`${especie}-${forma}${letra ? `-${letra}` : ''}`];
    if (id) return id;
  }
  return null;
}

// formas com sprite próprio na PokeAPI
const PKH_FORMAS = { 'wormadam sandy': 10004, 'wormadam trash': 10005, 'rotom heat': 10008, 'rotom wash': 10009, 'rotom frost': 10010, 'rotom fan': 10011, 'rotom mow': 10012 };
// nome → número da Pokédex, a partir do catálogo do jogo (espécies 1–1025)
let pkhDexPorNome = null;
function pkhDefinirCatalogo(porId) {
  const m = new Map();
  for (const [id, c] of Object.entries(porId ?? {})) {
    const n = Number(id) >= 13000 && Number(id) < 14000 ? Number(id) - 13000 : Number(id);
    const nome = String(c?.n ?? c?.nome ?? '').toLowerCase();
    if (nome && n >= 1 && n <= 1025 && !m.has(nome)) m.set(nome, n);
  }
  if (m.size) pkhDexPorNome = m;
}
try { chrome?.storage?.local?.get('pkhCatalogo').then((r) => { if (!pkhDexPorNome) pkhDefinirCatalogo(r?.pkhCatalogo?.porId); }).catch(() => {}); } catch { /* fora da extensão */ }
// "Enraged Typhlosion", "Hisuian Typhlosion", "Wormadam Trash": acha a espécie pelo nome
function pkhDexDoNome(nome) {
  const limpo = String(nome ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!limpo) return null;
  if (PKH_FORMAS[limpo]) return { forma: PKH_FORMAS[limpo] };
  if (!pkhDexPorNome) return null;
  if (pkhDexPorNome.has(limpo)) return { dex: pkhDexPorNome.get(limpo) };
  const p = limpo.split(' ');
  // sem o prefixo (Enraged, Hisuian…) e depois sem o sufixo (Trash, Sandy…)
  for (let i = 1; i < p.length; i++) { const k = p.slice(i).join(' '); if (pkhDexPorNome.has(k)) return { dex: pkhDexPorNome.get(k) }; }
  for (let i = p.length - 1; i >= 1; i--) { const k = p.slice(0, i).join(' '); if (pkhDexPorNome.has(k)) return { dex: pkhDexPorNome.get(k) }; }
  return null;
}

function pkhUrlSprite(a) {
  const lt = Number(a?.lt);
  let dex = null;
  let shiny = !!a?.sh;
  if (lt >= 60000 && lt < 80000) {
    shiny = shiny || lt >= 70000;
    const resto = lt % 10000;
    dex = resto >= 1 && resto <= 1025 ? resto : resto % 1000;
  } else if (Number(a?.e) >= 1 && Number(a?.e) <= 1025) {
    dex = Number(a.e);
  }
  else if (Number(a?.e) >= 13001 && Number(a?.e) < 14000) {
    dex = Number(a.e) - 13000; // número antigo de Hoenn
  }
  const forma = pkhIdDaForma(a?.n);
  if (forma) return `${PKH_URL_SPRITES}/${shiny ? 'shiny/' : ''}${forma}.png`;
  // custom do jogo (formas, Enraged…): pelo nome
  const doNome = pkhDexDoNome(a?.n);
  if (doNome?.forma) return `${PKH_URL_SPRITES}/${shiny ? 'shiny/' : ''}${doNome.forma}.png`;
  if ((!dex || dex > 1025 || (Number(a?.e) > 1025 && doNome?.dex)) && doNome?.dex) dex = doNome.dex;
  if (!dex || dex > 1025) return null;
  return `${PKH_URL_SPRITES}/${shiny ? 'shiny/' : ''}${dex}.png`;
}

const PKH_NOME_TIPO = {
  NORMAL: 'Normal', FIRE: 'Fogo', WATER: 'Água', GRASS: 'Planta', ELECTRIC: 'Elétrico',
  ICE: 'Gelo', FIGHTING: 'Lutador', POISON: 'Veneno', GROUND: 'Terra', FLYING: 'Voador',
  PSYCHIC: 'Psíquico', BUG: 'Inseto', ROCK: 'Pedra', GHOST: 'Fantasma', DRAGON: 'Dragão',
  DARK: 'Sombrio', STEEL: 'Aço', FAIRY: 'Fada',
};

// Habilidades (passivas) do PvP, iguais às de shared/pvp-passivas.mjs do jogo.
// A descrição é um resumo dos parâmetros que o jogo usa.
const PKH_PASSIVAS = {
  rocky_helmet: { nome: 'Rocky Helmet', tipo: 'ROCK', icone: '⛰️', desc: 'devolve 20% do dano recebido a quem atacou' },
  rain_dance: { nome: 'Rain Dance', tipo: 'WATER', icone: '🌧️', desc: 'no início: +20% de dano e recarga 10% menor' },
  swarm: { nome: 'Swarm', tipo: 'BUG', icone: '🐝', desc: 'no início: +35% de dano (+5% por inseto no time, até 50%)' },
  intimidate: { nome: 'Intimidate', tipo: 'DRAGON', icone: '🐉', desc: 'no início: inimigos causam 20% menos dano' },
  iron_defense: { nome: 'Iron Defense', tipo: 'STEEL', icone: '🔩', desc: 'no início: +35% de defesa' },
  burn: { nome: 'Burn', tipo: 'FIRE', icone: '🔥', desc: 'queima: 4% do HP por segundo durante 5s' },
  poison: { nome: 'Poison', tipo: 'POISON', icone: '☠️', desc: 'envenena: 1,5% do HP por segundo durante 12s' },
  freeze: { nome: 'Freeze', tipo: 'ICE', icone: '❄️', desc: 'congela por 2,5s; o alvo recebe +20% de dano' },
  paralyze: { nome: 'Paralyze', tipo: 'ELECTRIC', icone: '🌩️', desc: 'paralisa por 12s: recarga 30% maior e 25% de chance de falhar o golpe' },
  leech_seed: { nome: 'Leech Seed', tipo: 'GRASS', icone: '🌱', desc: 'drena 1,5% do HP por segundo durante 10s e cura quem plantou' },
  dig: { nome: 'Dig', tipo: 'GROUND', icone: '🕳️', desc: 'esquiva de golpes' },
  confusion: { nome: 'Confusion', tipo: 'PSYCHIC', icone: '💫', desc: 'confunde: o alvo pode acertar os próprios aliados' },
  fear: { nome: 'Fear', tipo: 'GHOST', icone: '👻', desc: 'medo por 4s: o alvo recua' },
  rock_smash: { nome: 'Rock Smash', tipo: 'FIGHTING', icone: '👊', desc: 'o alvo perde 20% de defesa por 15s' },
  whirlwind: { nome: 'Whirlwind', tipo: 'FLYING', icone: '🌪️', desc: 'empurra o alvo (+15% de dano)' },
  assurance: { nome: 'Assurance', tipo: 'DARK', icone: '🌑', desc: 'golpe extra de 25% em alvos feridos' },
  charm: { nome: 'Charm', tipo: 'FAIRY', icone: '💗', desc: 'empurra o alvo (+10% de dano)' },
  recover: { nome: 'Recover', tipo: 'NORMAL', icone: '💚', desc: 'cura 20% do HP quando cai abaixo de 50%' },
};

const PKH_PROMPT_IA = `Você é um analista experiente de PvP do jogo pokeidle.io (um jogo idle de Pokémon em que as batalhas são automáticas: cada jogador monta o time e a formação, e os Pokémon lutam sozinhos).

Abaixo está o resumo de uma partida minha, gerado a partir do replay oficial do jogo. Analise e me responda em português:
1. Por que a partida terminou com esse resultado? Quais foram os momentos decisivos?
2. Quais Pokémon do meu time renderam bem e quais foram peso morto (pouco dano, morreram cedo, nível baixo demais)?
3. Como foram os matchups de tipo e as habilidades (passivas)? Onde eu levei desvantagem?
4. O que eu deveria mudar no time ou na formação para a próxima partida contra um time parecido? Seja concreto (trocar X por algo do tipo Y, subir o nível de Z, etc.).

Se algum dado não for suficiente para concluir algo, diga isso em vez de inventar.`;

function pkhFmtTempo(ms) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const pkhNum = (n) => Number(n || 0).toLocaleString('pt-BR');
const pkhPct = (v) => `${Math.round(v * 100)}%`;

function pkhAnalisar(reg) {
  const rep = reg?.replay ?? {};
  const meta = reg?.meta ?? {};
  const meuNick = reg?.meuNick ?? null;
  const golpes = Array.isArray(rep.golpes) ? rep.golpes : [];
  const atores = Array.isArray(rep.atores) ? rep.atores : [];

  const pokemons = new Map(); // slot -> stats
  const treinadores = [];
  for (const a of atores) {
    if (a.tr) { treinadores.push({ nick: a.n, g: a.g }); continue; }
    pokemons.set(a.s, {
      slot: a.s,
      g: a.g,
      nome: a.n,
      nivel: a.nv,
      sprite: pkhUrlSprite(a),
      casa: Number.isInteger(a.cs) ? a.cs : null,
      pid: a.pid ?? a.id ?? null, // identifica o Pokémon (troca de um Charizard por outro)
      alcance: a.alc ?? null, // 1 = corpo a corpo; 2+ = à distância
      shiny: !!a.sh || (Number(a.lt) >= 70000 && Number(a.lt) < 80000),
      hpMax: a.mhp ?? a.hp ?? 0,
      hp: a.hp ?? a.mhp ?? 0,
      dono: a.dono ?? null,
      passiva: a.pas ?? null,
      danoCausado: 0,
      danoRecebido: 0,
      ataques: 0,
      superEfetivos: 0,
      resistidos: 0,
      imunes: 0,
      abates: 0,
      morreuEm: null,
      golpes: new Map(), // nome -> { usos, dano, tipo, efSoma }
      maiorGolpe: null,
      habilidade: a.pas ?? null, // id da passiva (ex.: rocky_helmet)
      danoGolpes: 0,
      danoHabilidade: 0, // dano causado pela passiva (queimadura, veneno, Rocky Helmet…)
      danoHabilidadeRecebido: 0,
      curaRecebida: 0,
      curaFeita: 0,
      golpesRecebidos: 0, // quantas vezes foi alvo (foco do inimigo)
      ativacoes: 0, // vezes que a passiva dele disparou
      desvios: 0, // golpes que ele esquivou
      falhas: 0, // golpes que ele falhou (paralisia)
      golpesConfusos: 0, // golpes que deu confuso
      danoEmAliados: 0,
      status: new Map(), // passiva sofrida -> vezes (queimado, envenenado…)
    });
  }

  const eventos = [];
  const golpesGrandes = [];
  const tabelaPas = Array.isArray(rep.pas) ? rep.pas : [];
  const pasDe = (i) => tabelaPas[i]?.id ?? null;
  const usoPassiva = new Map(); // id -> { ativacoes, dano, cura, desvios, falhas, confusos, status }
  const uso = (id) => {
    if (!usoPassiva.has(id)) usoPassiva.set(id, { ativacoes: 0, dano: 0, cura: 0, desvios: 0, falhas: 0, confusos: 0, status: 0 });
    return usoPassiva.get(id);
  };
  const lado = (slot) => pokemons.get(slot)?.g;
  const quadros = (Array.isArray(rep.quadros) ? rep.quadros : []).slice().sort((x, y) => (x.t ?? 0) - (y.t ?? 0));
  for (const q of quadros) {
    const t = q.t ?? 0;
    for (let i = 0; Array.isArray(q.a) && i + 5 < q.a.length; i += 6) {
      const [de, para, gi, dano, ef100, stab] = q.a.slice(i, i + 6);
      const g = golpes[gi] ?? { n: `golpe #${gi}`, t: null, pw: null };
      const ef = (Number(ef100) || 0) / 100;
      const atk = pokemons.get(de);
      const alvo = pokemons.get(para);
      // dano que "conta": não passa do HP que o alvo ainda tinha (sem overkill)
      const util = alvo ? Math.min(dano || 0, Math.max(0, alvo.hp)) : (dano || 0);
      if (alvo) alvo.hp = Math.max(0, alvo.hp - util);
      if (atk) {
        atk.danoCausado += util;
        atk.danoGolpes += util;
        atk.ataques++;
        if (ef > 1) atk.superEfetivos++;
        else if (ef === 0) atk.imunes++;
        else if (ef < 1) atk.resistidos++;
        const reg2 = atk.golpes.get(g.n) ?? { usos: 0, dano: 0, tipo: g.t, efSoma: 0, pw: g.pw };
        reg2.usos++;
        reg2.dano += util;
        reg2.efSoma += ef;
        atk.golpes.set(g.n, reg2);
        if (!atk.maiorGolpe || dano > atk.maiorGolpe.dano) atk.maiorGolpe = { golpe: g.n, dano, ef, t };
      }
      if (alvo) { alvo.danoRecebido += util; alvo.golpesRecebidos++; }
      if (atk && alvo && dano > 0) golpesGrandes.push({ t, de: atk, para: alvo, golpe: g.n, tipo: g.t, dano, util, ef, stab: stab === 1 });
    }
    // golpes dados confuso: [confuso, vítima, golpe, dano, ef×100, stab, …]
    for (let i = 0; Array.isArray(q.cf) && i + 6 < q.cf.length; i += 7) {
      const [de, para, gi, dano] = q.cf.slice(i, i + 4);
      const atk = pokemons.get(de);
      const alvo = pokemons.get(para);
      const util = alvo ? Math.min(dano || 0, Math.max(0, alvo.hp)) : (dano || 0);
      if (alvo) { alvo.hp = Math.max(0, alvo.hp - util); alvo.danoRecebido += util; }
      if (atk) {
        atk.golpesConfusos++;
        if (alvo && alvo.g === atk.g) atk.danoEmAliados += util;
        else atk.danoCausado += util;
      }
      uso('confusion').confusos++;
      eventos.push({ t, tipo: 'confuso', de: atk?.nome, para: alvo?.nome, dano: util, golpe: golpes[gi]?.n });
    }
    // dano de passiva: [fonte, alvo, passiva, dano]
    for (let i = 0; Array.isArray(q.pd) && i + 3 < q.pd.length; i += 4) {
      const [de, para, pi, dano] = q.pd.slice(i, i + 4);
      const fonte = pokemons.get(de);
      const alvo = pokemons.get(para);
      const util = alvo ? Math.min(dano || 0, Math.max(0, alvo.hp)) : (dano || 0);
      if (alvo) { alvo.hp = Math.max(0, alvo.hp - util); alvo.danoRecebido += util; alvo.danoHabilidadeRecebido += util; }
      if (fonte && fonte !== alvo) { fonte.danoCausado += util; fonte.danoHabilidade += util; }
      const id = pasDe(pi);
      if (id) uso(id).dano += util;
    }
    // cura de passiva: [fonte, alvo, passiva, cura]
    for (let i = 0; Array.isArray(q.cu) && i + 3 < q.cu.length; i += 4) {
      const [de, para, pi, cura] = q.cu.slice(i, i + 4);
      const fonte = pokemons.get(de);
      const alvo = pokemons.get(para);
      if (alvo) alvo.curaRecebida += cura || 0;
      if (fonte) fonte.curaFeita += cura || 0;
      const id = pasDe(pi);
      if (id) uso(id).cura += cura || 0;
    }
    // esquivas: [atacante, quem esquivou, …]
    for (let i = 0; Array.isArray(q.ds) && i + 2 < q.ds.length; i += 3) {
      const alvo = pokemons.get(q.ds[i + 1]);
      if (alvo) alvo.desvios++;
      uso('dig').desvios++;
    }
    // golpes que falharam (paralisia): [atacante, …]
    for (let i = 0; Array.isArray(q.fl) && i + 2 < q.fl.length; i += 3) {
      const atk = pokemons.get(q.fl[i]);
      if (atk) atk.falhas++;
      uso('paralyze').falhas++;
    }
    // ativações: [dono, passiva, alvo]
    for (let i = 0; Array.isArray(q.pv) && i + 2 < q.pv.length; i += 3) {
      const dono = pokemons.get(q.pv[i]);
      if (dono) dono.ativacoes++;
      const id = pasDe(q.pv[i + 1]);
      if (id) uso(id).ativacoes++;
    }
    // estados aplicados: [slot, passiva, duração] (0 = acabou)
    for (let i = 0; Array.isArray(q.st) && i + 2 < q.st.length; i += 3) {
      const alvo = pokemons.get(q.st[i]);
      const id = pasDe(q.st[i + 1]);
      const dur = Number(q.st[i + 2]) || 0;
      if (!alvo || !id || dur <= 0) continue; // -1 = passiva fixa do próprio Pokémon
      alvo.status.set(id, (alvo.status.get(id) ?? 0) + 1);
      uso(id).status++;
    }

    for (let i = 0; Array.isArray(q.h) && i + 1 < q.h.length; i += 2) {
      const p = pokemons.get(q.h[i]);
      if (p) p.hp = q.h[i + 1];
    }
    for (const s of Array.isArray(q.m) ? q.m : []) {
      const p = pokemons.get(s);
      if (p && p.morreuEm == null) { p.morreuEm = t; p.hp = 0; }
    }
    for (const e of Array.isArray(q.e) ? q.e : []) {
      if (e?.k === 'abate') {
        const p = pokemons.get(e.as);
        if (p) p.abates++;
        eventos.push({ t, tipo: 'abate', atacante: e.ap, nickAtacante: e.a, vitima: e.p, nickVitima: e.v, g: e.g });
      } else if (e?.k) {
        eventos.push({ t, tipo: e.k, dados: e });
      }
    }
  }

  // lados
  const lados = [0, 1].map((g) => {
    const lista = [...pokemons.values()].filter((p) => p.g === g);
    const nicks = new Set(treinadores.filter((x) => x.g === g).map((x) => x.nick));
    for (const p of lista) if (p.dono) nicks.add(p.dono);
    const vivos = lista.filter((p) => p.morreuEm == null && p.hp > 0);
    const hpMax = lista.reduce((s, p) => s + (p.hpMax || 0), 0) || 1;
    const hpFinal = vivos.reduce((s, p) => s + Math.max(0, p.hp), 0);
    return {
      g,
      nicks: [...nicks],
      pokemons: lista,
      vivos: vivos.length,
      hpRestante: hpFinal / hpMax,
      danoTotal: lista.reduce((s, p) => s + p.danoCausado, 0),
    };
  });

  let meuG = null;
  if (meuNick) {
    const daqui = [...pokemons.values()].find((p) => p.dono === meuNick) ?? treinadores.find((x) => x.nick === meuNick);
    if (daqui) meuG = daqui.g;
  }

  let vencedorG = null;
  if (typeof meta.venci === 'boolean' && meuG != null) vencedorG = meta.venci ? meuG : 1 - meuG;
  else if (typeof meta.venceuA === 'boolean') vencedorG = meta.venceuA ? 0 : 1;
  else if (lados[0].vivos > 0 && lados[1].vivos === 0) vencedorG = 0;
  else if (lados[1].vivos > 0 && lados[0].vivos === 0) vencedorG = 1;
  else if (lados[0].hpRestante !== lados[1].hpRestante) vencedorG = lados[0].hpRestante > lados[1].hpRestante ? 0 : 1;

  const resultado = meuG == null || vencedorG == null ? 'indefinido' : vencedorG === meuG ? 'vitoria' : 'derrota';
  golpesGrandes.sort((x, y) => y.dano - x.dano);

  const duracaoMs = rep.dur ?? meta.duracaoMs ?? (quadros.at(-1)?.t ?? 0);
  for (const p of pokemons.values()) {
    p.tempoVivo = p.morreuEm ?? duracaoMs;
    p.participacao = duracaoMs ? Math.min(1, p.tempoVivo / duracaoMs) : 1;
  }
  for (const l of lados) l.danoRecebidoTotal = l.pokemons.reduce((s2, p) => s2 + p.danoRecebido, 0);
  return {
    lados,
    meuG,
    vencedorG,
    resultado,
    habilidades: [...usoPassiva.entries()].map(([id, u]) => ({ id, ...u, info: PKH_PASSIVAS[id] ?? { nome: id, icone: '✦', desc: '' } })),
    duracaoMs,
    eventos,
    maioresGolpes: golpesGrandes.slice(0, 8),
    passivas: Array.isArray(rep.pas) ? rep.pas : [],
  };
}

// Dados de combate de um replay para o simulador: quem lutou (com HP, nível,
// alcance, casa) e cada golpe acertado [atacante, alvo, golpe, efetividade×100,
// stab, dano, tempo], com a tabela de golpes [nome, tipo, poder]. O simulador calibra o "ataque" e a "defesa" de cada Pokémon com isso.
function pkhGolpesDoReplay(reg) {
  const rep = reg?.replay ?? {};
  const a = pkhAnalisar(reg);
  const atores = new Map((rep.atores ?? []).map((x) => [x.s, x]));
  const golpes = Array.isArray(rep.golpes) ? rep.golpes : [];
  const units = [];
  for (const l of a.lados) {
    for (const p of l.pokemons) {
      const at = atores.get(p.slot) ?? {};
      units.push({
        s: p.slot, g: p.g, n: p.nome, nv: p.nivel, mhp: p.hpMax, alc: p.alcance, pid: p.pid, cs: p.casa,
        pas: p.habilidade ?? null, ms: at.ms ?? null, vivoMs: p.tempoVivo, ataques: p.ataques,
        lt: at.lt ?? null, sh: p.shiny ? 1 : 0,
      });
    }
  }
  const hits = [];
  for (const q of rep.quadros ?? []) {
    for (let i = 0; Array.isArray(q.a) && i + 5 < q.a.length; i += 6) {
      const [de, para, gi, dano, ef100, stab] = q.a.slice(i, i + 6);
      const g = golpes[gi];
      if (!g || !(dano > 0) || !(ef100 > 0)) continue;
      hits.push(de, para, gi, ef100, stab ? 1 : 0, dano, q.t ?? 0);
    }
  }
  return {
    v: 3, id: reg.id, categoria: reg.categoria, meuG: a.meuG, resultado: a.resultado, dur: a.duracaoMs,
    quando: reg.meta?.criadoEm ?? reg.salvoEm, units, hits,
    golpes: golpes.map((g) => [g.n ?? '', String(g.t ?? '').toUpperCase(), Number(g.pw) || 0]),
  };
}

// Dados curtos para a lista de replays salvos.
function pkhMetaDoReplay(reg) {
  const a = pkhAnalisar(reg);
  const outro = a.meuG == null ? null : a.lados[1 - a.meuG];
  return {
    id: reg.id,
    categoria: reg.categoria,
    salvoEm: reg.salvoEm,
    criadoEm: reg.meta?.criadoEm ?? null,
    resultado: a.resultado,
    duracaoMs: a.duracaoMs,
    delta: typeof reg.meta?.delta === 'number' ? reg.meta.delta : null,
    pontos: reg.meta?.pontos ?? null,
    posicao: reg.meta?.posicao ?? null,
    meuNick: reg.meuNick ?? null,
    ...(reg.importado ? { importado: true } : {}),
    oponente: reg.meta?.oponente?.nick ?? outro?.nicks.join(', ') ?? null,
    pontosOp: typeof reg.meta?.oponente?.pontos === 'number' ? reg.meta.oponente.pontos : null,
    lados: a.lados.map((l) => ({
      nicks: l.nicks,
      pokemons: l.pokemons.map((p) => `${p.nome} Nv ${p.nivel}`),
      // versão visual para a lista: sprite, nível e se caiu na partida
      pks: l.pokemons.map((p) => ({
        n: p.nome, nv: p.nivel, sp: p.sprite, cs: p.casa, caiu: p.morreuEm != null, dano: Math.round(p.danoCausado),
        pid: p.pid ?? undefined, pas: p.habilidade ?? undefined, hp: p.hpMax || undefined,
        alc: p.alcance ?? undefined, sh: p.shiny || undefined,
      })),
    })),
    versao: 6,
    meuG: a.meuG,
    torneio: reg.torneio ?? null,
  };
}

function pkhResumoMarkdown(reg, nomeCategoria) {
  const a = pkhAnalisar(reg);
  const meta = reg.meta ?? {};
  const quando = new Date(meta.criadoEm ?? reg.salvoEm ?? Date.now());
  const rotuloLado = (g) => {
    const l = a.lados[g];
    const quem = l.nicks.join(', ') || `Lado ${g === 0 ? 'A' : 'B'}`;
    return `${quem}${a.meuG === g ? ' (você)' : ''}`;
  };
  const nomeDe = (p) => `${p.nome} (${rotuloLado(p.g).replace(' (você)', '')})`;
  const linhas = [];

  linhas.push(`# Replay de PvP: ${nomeCategoria ?? reg.categoria}`);
  linhas.push('');
  linhas.push(`- **Data:** ${quando.toLocaleString('pt-BR')}`);
  if (a.meuG != null) {
    const res = a.resultado === 'vitoria' ? 'Vitória' : a.resultado === 'derrota' ? 'Derrota' : 'Indefinido';
    let pts = '';
    if (typeof meta.delta === 'number') {
      pts = ` (${meta.delta >= 0 ? '+' : ''}${meta.delta} pontos`;
      if (meta.antes != null && meta.pontos != null) pts += `, ${pkhNum(meta.antes)} → ${pkhNum(meta.pontos)}`;
      pts += ')';
    }
    linhas.push(`- **Resultado:** ${res}${pts}`);
  } else if (a.vencedorG != null) {
    linhas.push(`- **Vencedor:** ${rotuloLado(a.vencedorG)}`);
  }
  linhas.push(`- **Duração:** ${pkhFmtTempo(a.duracaoMs)}`);
  if (meta.motivo) linhas.push(`- **Fim da partida:** ${meta.motivo === 'wipe' ? 'um time foi todo derrotado' : meta.motivo}`);
  linhas.push(`- **Confronto:** ${rotuloLado(0)} contra ${rotuloLado(1)}`);
  if (a.passivas.length) linhas.push(`- **Passivas em jogo:** ${a.passivas.map((p) => `${p.n} (${PKH_NOME_TIPO[p.t] ?? p.t})`).join(', ')}`);
  linhas.push('');

  linhas.push('## Times');
  for (const l of a.lados) {
    linhas.push('');
    const total = l.danoTotal || 1;
    linhas.push(`### ${l.g === 0 ? 'Lado A' : 'Lado B'}: ${rotuloLado(l.g)}${a.vencedorG === l.g ? ' 🏆' : ''}`);
    linhas.push('');
    linhas.push('| Pokémon | Nv | HP inicial | Dano causado* | % do time | Dano recebido* | Abates | Situação |');
    linhas.push('|---|---|---|---|---|---|---|---|');
    for (const p of l.pokemons) {
      const situacao = p.morreuEm != null ? `derrotado em ${pkhFmtTempo(p.morreuEm)}` : `vivo (${pkhPct(p.hpMax ? p.hp / p.hpMax : 0)} de HP)`;
      linhas.push(`| ${p.nome}${p.passiva ? ` (passiva: ${p.passiva})` : ''} | ${pkhNum(p.nivel)} | ${pkhNum(p.hpMax)} | ${pkhNum(p.danoCausado)} | ${pkhPct(p.danoCausado / total)} | ${pkhNum(p.danoRecebido)} | ${p.abates} | ${situacao} |`);
    }
  }
  linhas.push('');
  linhas.push('\\* Dano efetivo: não conta o que passou do HP que o alvo ainda tinha.');
  linhas.push('');

  linhas.push('## Quem aguentou o dano');
  linhas.push('');
  linhas.push('| Pokémon | Time | Dano recebido* | % do recebido pelo time | Golpes recebidos | Aguentou (× o próprio HP) | Cura recebida | Esquivas | Tempo em campo |');
  linhas.push('|---|---|---|---|---|---|---|---|---|');
  for (const l of a.lados) {
    const totalRec = l.danoRecebidoTotal || 1;
    for (const p of [...l.pokemons].sort((x, y) => y.danoRecebido - x.danoRecebido)) {
      linhas.push(`| ${p.nome} | ${rotuloLado(l.g).replace(' (você)', '')} | ${pkhNum(p.danoRecebido)} | ${pkhPct(p.danoRecebido / totalRec)} | ${p.golpesRecebidos} | ${(p.hpMax ? p.danoRecebido / p.hpMax : 0).toFixed(1)}× | ${pkhNum(p.curaRecebida)} | ${p.desvios} | ${pkhFmtTempo(p.tempoVivo)} (${pkhPct(p.participacao)}) |`);
    }
  }
  linhas.push('');

  const comHab = [...a.lados[0].pokemons, ...a.lados[1].pokemons].filter((p) => p.habilidade || p.status.size || p.falhas || p.golpesConfusos);
  if (comHab.length || a.habilidades.length) {
    linhas.push('## Habilidades (passivas)');
    linhas.push('');
    for (const p of comHab) {
      const partes = [];
      if (p.habilidade) {
        const info = PKH_PASSIVAS[p.habilidade] ?? { nome: p.habilidade, icone: '', desc: '' };
        let txt = `${info.icone} ${info.nome}${info.desc ? ` (${info.desc})` : ''}: disparou ${p.ativacoes}×`;
        if (p.danoHabilidade) txt += `, causou ${pkhNum(p.danoHabilidade)} de dano`;
        if (p.curaFeita) txt += `, curou ${pkhNum(p.curaFeita)}`;
        partes.push(txt);
      }
      if (p.status.size) partes.push(`sofreu: ${[...p.status.entries()].map(([id, n]) => `${PKH_PASSIVAS[id]?.nome ?? id} ×${n}`).join(', ')}`);
      if (p.danoHabilidadeRecebido) partes.push(`levou ${pkhNum(p.danoHabilidadeRecebido)} de dano de habilidades`);
      if (p.falhas) partes.push(`falhou ${p.falhas} golpe(s) por paralisia`);
      if (p.golpesConfusos) partes.push(`atacou confuso ${p.golpesConfusos}×${p.danoEmAliados ? ` (${pkhNum(p.danoEmAliados)} de dano nos próprios aliados)` : ''}`);
      if (p.desvios) partes.push(`esquivou ${p.desvios} golpe(s)`);
      linhas.push(`- **${nomeDe(p)}:** ${partes.join('; ')}`);
    }
    linhas.push('');
  }

  const abates = a.eventos.filter((e) => e.tipo === 'abate');
  if (abates.length) {
    linhas.push('## Linha do tempo dos abates');
    linhas.push('');
    for (const e of abates) linhas.push(`- **${pkhFmtTempo(e.t)}**: ${e.atacante} (${e.nickAtacante}) derrotou ${e.vitima} (${e.nickVitima})`);
    linhas.push('');
  }

  linhas.push('## Golpes por Pokémon');
  linhas.push('');
  for (const p of [...a.lados[0].pokemons, ...a.lados[1].pokemons]) {
    if (!p.ataques) {
      linhas.push(`- **${nomeDe(p)}:** não atacou`);
      continue;
    }
    const top = [...p.golpes.entries()].sort((x, y) => y[1].dano - x[1].dano).slice(0, 4)
      .map(([n, g]) => `${n}${g.tipo ? ` [${PKH_NOME_TIPO[g.tipo] ?? g.tipo}]` : ''} ×${g.usos} (${pkhNum(g.dano)} de dano, efetividade média ${(g.efSoma / g.usos).toFixed(2)}×)`);
    linhas.push(`- **${nomeDe(p)}:** ${p.ataques} ataques; ${p.superEfetivos} super efetivos, ${p.resistidos} pouco efetivos, ${p.imunes} sem efeito. ${top.join('; ')}`);
  }
  linhas.push('');

  if (a.maioresGolpes.length) {
    linhas.push('## Maiores golpes da partida');
    linhas.push('');
    a.maioresGolpes.forEach((x, i) => {
      const sobra = x.dano > x.util ? ` (o alvo só tinha ${pkhNum(x.util)} de HP)` : '';
      linhas.push(`${i + 1}. ${pkhFmtTempo(x.t)}: ${nomeDe(x.de)} usou ${x.golpe}${x.tipo ? ` [${PKH_NOME_TIPO[x.tipo] ?? x.tipo}]` : ''} em ${nomeDe(x.para)}: ${pkhNum(x.dano)} de dano${sobra} (efetividade ${x.ef}×${x.stab ? ', STAB' : ''})`);
    });
    linhas.push('');
  }

  const obs = pkhObservacoes(a);
  if (obs.length) {
    linhas.push('## Observações automáticas');
    linhas.push('');
    for (const o of obs) linhas.push(`- ${o.txt}`);
    linhas.push('');
  }

  linhas.push('---');
  linhas.push('*Gerado pelo PokeIdle Helper a partir do replay do jogo. O replay completo (quadro a quadro) está no arquivo .json.*');
  return linhas.join('\n');
}

// Observações automáticas: só fatos tirados dos números do replay.
// Recebe o resultado de pkhAnalisar. Devolve [{ t?, txt }].
function pkhObservacoes(a) {
  const rotuloLado = (g) => {
    const l = a.lados[g];
    return `${l.nicks.join(', ') || (g === 0 ? 'Lado A' : 'Lado B')}${a.meuG === g ? ' (você)' : ''}`;
  };
  const dono = (p) => a.lados[p.g].nicks.join(', ') || (p.g === 0 ? 'Lado A' : 'Lado B');
  const nomeDe = (p) => `${p.nome} (${dono(p)})`;
  const obs = [];
  const abates = a.eventos.filter((e) => e.tipo === 'abate');

  // começo da luta
  const inicio = abates.filter((e) => e.t <= 5000);
  if (inicio.length) {
    const porLado = [0, 1].map((g) => inicio.filter((e) => e.g === g).length);
    if (porLado[0] !== porLado[1]) {
      const g = porLado[0] > porLado[1] ? 0 : 1;
      obs.push({ t: inicio[0].t, txt: `${rotuloLado(g)} ganhou a abertura: ${porLado[g]} abate(s) contra ${porLado[1 - g]} nos primeiros 5 segundos.` });
    }
  }
  if (abates[0]) obs.push({ t: abates[0].t, txt: `Primeiro abate em ${pkhFmtTempo(abates[0].t)}: ${abates[0].atacante} (${abates[0].nickAtacante}) derrotou ${abates[0].vitima}.` });

  // quem carregou / quem não rendeu
  const todos = [...a.lados[0].pokemons, ...a.lados[1].pokemons];
  const mvp = todos.reduce((x, p) => (!x || p.danoCausado > x.danoCausado ? p : x), null);
  if (mvp?.danoCausado) obs.push({ txt: `Quem mais causou dano na partida: ${nomeDe(mvp)}, com ${pkhNum(mvp.danoCausado)} e ${mvp.abates} abate(s).` });
  for (const l of a.lados) {
    const total = l.danoTotal || 1;
    for (const p of l.pokemons.filter((x) => x.danoCausado / total >= 0.6)) {
      obs.push({ txt: `${nomeDe(p)} causou ${pkhPct(p.danoCausado / total)} de todo o dano do time: o time dependeu dele.` });
    }
    const nivelMax = Math.max(0, ...l.pokemons.map((p) => p.nivel || 0));
    for (const p of l.pokemons) {
      if (nivelMax >= 50 && (p.nivel || 0) <= nivelMax * 0.15 && p.danoCausado / total < 0.05) {
        obs.push({ t: p.morreuEm ?? undefined, txt: `${nomeDe(p)} entrou com Nv ${p.nivel} (o mais forte do time é Nv ${nivelMax}) e quase não causou dano.` });
      }
    }
    const ataques = l.pokemons.reduce((s, p) => s + p.ataques, 0);
    const ruins = l.pokemons.reduce((s, p) => s + p.resistidos + p.imunes, 0);
    if (ataques >= 10 && ruins / ataques >= 0.5) obs.push({ txt: `${pkhPct(ruins / ataques)} dos ataques de ${rotuloLado(l.g)} foram pouco efetivos ou sem efeito.` });
  }

  // quem segurou o dano
  for (const l of a.lados) {
    const tanque = l.pokemons.reduce((x, p) => (!x || p.danoRecebido > x.danoRecebido ? p : x), null);
    if (tanque?.hpMax && tanque.danoRecebido >= tanque.hpMax * 1.3) {
      obs.push({ txt: `${nomeDe(tanque)} segurou ${pkhNum(tanque.danoRecebido)} de dano, ${(tanque.danoRecebido / tanque.hpMax).toFixed(1)}× o próprio HP${tanque.curaRecebida ? ` (curou ${pkhNum(tanque.curaRecebida)})` : ''}.` });
    }
  }
  // habilidades que fizeram diferença
  for (const p of [...a.lados[0].pokemons, ...a.lados[1].pokemons]) {
    const total = a.lados[p.g].danoTotal || 1;
    if (p.danoHabilidade && p.danoHabilidade / total >= 0.1) {
      obs.push({ txt: `A habilidade ${PKH_PASSIVAS[p.habilidade]?.nome ?? p.habilidade ?? ''} de ${nomeDe(p)} causou ${pkhNum(p.danoHabilidade)} de dano (${pkhPct(p.danoHabilidade / total)} do time).` });
    }
    if (p.falhas >= 2) obs.push({ txt: `${nomeDe(p)} falhou ${p.falhas} golpes por paralisia.` });
    if (p.danoEmAliados) obs.push({ txt: `${nomeDe(p)} ficou confuso e causou ${pkhNum(p.danoEmAliados)} de dano nos próprios aliados.` });
    if (p.desvios >= 2) obs.push({ txt: `${nomeDe(p)} esquivou ${p.desvios} golpes.` });
  }

  // fim
  if (a.vencedorG != null) {
    const vivos = a.lados[a.vencedorG].pokemons.filter((p) => p.morreuEm == null && p.hp > 0);
    if (vivos.length) {
      obs.push({ txt: `Terminaram de pé (${rotuloLado(a.vencedorG)}): ${vivos.map((p) => `${p.nome} com ${pkhPct(p.hpMax ? p.hp / p.hpMax : 0)} de HP`).join(', ')}.` });
    }
  }
  return obs;
}

function pkhTextoParaIA(reg, nomeCategoria) {
  return `${PKH_PROMPT_IA}\n\n---\n\n${pkhResumoMarkdown(reg, nomeCategoria)}`;
}

// Lê shared/pvp-passivas.mjs do jogo: { def: { id: { tipo, gatilho, ...números } },
// porEspecie: { pokeId: id }, bstMax }. Só números e textos simples; o resto é ignorado.
function pkhLerPassivas(txt) {
  const def = {};
  const ini = txt.indexOf('export const PASSIVAS');
  if (ini < 0) return null;
  const fim = txt.indexOf('\n});', ini);
  const bloco = txt.slice(ini, fim);
  const consts = {};
  for (const m of txt.matchAll(/export const (GATILHO_[A-Z]+)\s*=\s*'([a-z]+)'/g)) consts[m[1]] = m[2];
  for (const m of bloco.matchAll(/^\s*([a-z_]+):\s*Object\.freeze\(\{([^}]*)\}\)/gm)) {
    const p = {};
    for (const c of m[2].matchAll(/([A-Za-z]+):\s*('([^']*)'|[A-Z_]+|-?[\d_.]+)/g)) {
      const v = c[3] ?? (/^[A-Z_]+$/.test(c[2]) ? consts[c[2]] : Number(c[2].replace(/_/g, '')));
      if (v != null && v !== '' && !(typeof v === 'number' && Number.isNaN(v))) p[c[1]] = v;
    }
    if (p.id) def[p.id] = p;
  }
  const porEspecie = {};
  const ie = txt.indexOf('const ESPECIES_DA_PASSIVA');
  if (ie >= 0) {
    const be = txt.slice(ie, txt.indexOf('\n};', ie));
    for (const m of be.matchAll(/([a-z_]+):\s*\[([\d\s,]*)\]/g)) {
      for (const n of m[2].split(',').map((x) => Number(x.trim())).filter((x) => x > 0)) porEspecie[n] = m[1];
    }
  }
  const bst = Number(txt.match(/BST_MAX_PASSIVA\s*=\s*(\d+)/)?.[1]) || 500;
  const piso = Number(txt.match(/PISO_MULT\s*=\s*([\d.]+)/)?.[1]) || 0.5;
  return Object.keys(def).length ? { def, porEspecie, bstMax: bst, piso } : null;
}
if (typeof module !== 'undefined') module.exports = { ...(module.exports || {}), pkhLerPassivas };
