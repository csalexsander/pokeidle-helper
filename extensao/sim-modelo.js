/* exported PkhSim */
// Simulador de confronto PvP (previsão, não o motor do jogo).
//
// Como funciona:
// 1. Calibra com os seus replays. Para cada golpe acertado, o jogo mostra o
//    dano, o poder do golpe, a efetividade e o STAB. Tirando poder, tipo e
//    STAB, o que sobra é "ataque do atacante ÷ defesa do alvo". Com milhares
//    de golpes dá para separar um número de ATAQUE e um de DEFESA para cada
//    Pokémon (espécie + nível). O HP vem direto do replay.
// 2. Ritmo e golpes de cada espécie também vêm dos replays (quantos ataques
//    por segundo, quais tipos e poderes ela usa). Espécie que nunca apareceu
//    usa os golpes do catálogo do jogo, com o cooldown e o desconto do Speed.
// 3. Pokémon com stats conhecidos (da sua coleção ou de uma ficha colada) e
//    que não aparecem nos replays: ataque e defesa saem dos stats, na mesma
//    escala dos calibrados.
// 4. A partida é simulada várias vezes no tabuleiro: cada Pokémon anda até o
//    inimigo mais perto, ataca quando está no alcance, o dano varia 85–100%.
const PkhSim = (() => {
  'use strict';

  // ---------- tipos (mesma tabela do jogo, com a regra da diagonal)
  const TABELA = {
    NORMAL: { ROCK: 0.5, GHOST: 0, STEEL: 0.5 },
    FIRE: { WATER: 0.5, GRASS: 2, ICE: 2, BUG: 2, ROCK: 0.5, DRAGON: 0.5, STEEL: 2 },
    WATER: { FIRE: 2, GRASS: 0.5, GROUND: 2, ROCK: 2, DRAGON: 0.5 },
    ELECTRIC: { WATER: 2, GRASS: 0.5, GROUND: 0, FLYING: 2, DRAGON: 0.5 },
    GRASS: { FIRE: 0.5, WATER: 2, POISON: 0.5, GROUND: 2, FLYING: 0.5, BUG: 0.5, ROCK: 2, DRAGON: 0.5, STEEL: 0.5 },
    ICE: { FIRE: 0.5, WATER: 0.5, GRASS: 2, GROUND: 2, FLYING: 2, DRAGON: 2, STEEL: 0.5 },
    FIGHTING: { NORMAL: 2, ICE: 2, POISON: 0.5, FLYING: 0.5, PSYCHIC: 0.5, BUG: 0.5, ROCK: 2, GHOST: 0, DARK: 2, STEEL: 2, FAIRY: 0.5 },
    POISON: { GRASS: 2, GROUND: 0.5, ROCK: 0.5, GHOST: 0.5, STEEL: 0, FAIRY: 2 },
    GROUND: { FIRE: 2, ELECTRIC: 2, GRASS: 0.5, POISON: 2, FLYING: 0, BUG: 0.5, ROCK: 2, STEEL: 2 },
    FLYING: { ELECTRIC: 0.5, GRASS: 2, FIGHTING: 2, BUG: 2, ROCK: 0.5, STEEL: 0.5 },
    PSYCHIC: { FIGHTING: 2, POISON: 2, DARK: 0, STEEL: 0.5 },
    BUG: { FIRE: 0.5, GRASS: 2, FIGHTING: 0.5, POISON: 0.5, FLYING: 0.5, PSYCHIC: 2, GHOST: 0.5, DARK: 2, STEEL: 0.5, FAIRY: 0.5 },
    ROCK: { FIRE: 2, ICE: 2, FIGHTING: 0.5, GROUND: 0.5, FLYING: 2, BUG: 2, STEEL: 0.5 },
    GHOST: { NORMAL: 0, PSYCHIC: 2, DARK: 0.5 },
    DRAGON: { STEEL: 0.5, FAIRY: 0 },
    DARK: { FIGHTING: 0.5, PSYCHIC: 2, GHOST: 2, FAIRY: 0.5 },
    STEEL: { FIRE: 0.5, WATER: 0.5, ELECTRIC: 0.5, ICE: 2, ROCK: 2, FAIRY: 2 },
    FAIRY: { FIRE: 0.5, FIGHTING: 2, POISON: 0.5, DRAGON: 2, DARK: 2, STEEL: 0.5 },
  };
  const DIAGONAL = { FIRE: 0.5, WATER: 0.5, ELECTRIC: 0.5, GRASS: 0.5, ICE: 0.5, POISON: 0.5, PSYCHIC: 0.5, DARK: 0.5, STEEL: 0.5, GHOST: 2, DRAGON: 2 };
  // no PvP a efetividade é "amplificada" (regra do jogo): vantagem 1 + (v − 1) × 1,5
  // (×2 → ×2,5; ×4 → ×5,5) e desvantagem v ÷ 1,5 (×0,5 → ×0,33); ×0 e ×1 não mudam
  const AMPLIA = 1.5;
  function efetividade(atq, tipos) {
    let v = 1;
    for (const d of [...new Set(tipos ?? [])]) v *= atq === d ? (DIAGONAL[atq] ?? 1) : (TABELA[atq]?.[d] ?? 1);
    return v === 0 || v === 1 ? v : v > 1 ? 1 + (v - 1) * AMPLIA : v / AMPLIA;
  }
  const STAB = 1.5;

  // ---------- passivas do PvP (shared/pvp-passivas.mjs do jogo)
  // A extensão lê o arquivo do jogo junto com o catálogo; estes números são
  // só o padrão para quando ele ainda não foi lido.
  const PASSIVAS_PADRAO = {
    rocky_helmet: { tipo: 'ROCK', gatilho: 'inicio', nome: 'Rocky Helmet', icone: '⛰️', devolve: 0.2 },
    rain_dance: { tipo: 'WATER', gatilho: 'inicio', nome: 'Rain Dance', icone: '🌧️', dano: 0.2, recarga: -0.1 },
    swarm: { tipo: 'BUG', gatilho: 'inicio', nome: 'Swarm', icone: '🐝', dano: 0.35, porInseto: 0.05, teto: 0.5 },
    intimidate: { tipo: 'DRAGON', gatilho: 'inicio', nome: 'Intimidate', icone: '🐉', dano: -0.1 },
    iron_defense: { tipo: 'STEEL', gatilho: 'inicio', nome: 'Iron Defense', icone: '🔩', defesa: 0.35 },
    burn: { tipo: 'FIRE', gatilho: 'ciclo', nome: 'Burn', icone: '🔥', porSeg: 0.04, durMs: 5000 },
    poison: { tipo: 'POISON', gatilho: 'ciclo', nome: 'Poison', icone: '☠️', porSeg: 0.015, durMs: 12000 },
    freeze: { tipo: 'ICE', gatilho: 'ciclo', nome: 'Freeze', icone: '❄️', durMs: 2500, danoRecebido: 0.2 },
    paralyze: { tipo: 'ELECTRIC', gatilho: 'ciclo', nome: 'Paralyze', icone: '🌩️', atrasoMs: 3000, durMs: 12000, recarga: 0.3, falha: 0.25 },
    leech_seed: { tipo: 'GRASS', gatilho: 'ciclo', nome: 'Leech Seed', icone: '🌱', porSeg: 0.015, durMs: 10000, curaMax: 0.15 },
    dig: { tipo: 'GROUND', gatilho: 'ciclo', nome: 'Dig', icone: '🕳️' },
    confusion: { tipo: 'PSYCHIC', gatilho: 'ciclo', nome: 'Confusion', icone: '💫' },
    fear: { tipo: 'GHOST', gatilho: 'ciclo', nome: 'Fear', icone: '👻', durMs: 4000 },
    rock_smash: { tipo: 'FIGHTING', gatilho: 'ciclo', nome: 'Rock Smash', icone: '👊', defesa: -0.2, durMs: 15000 },
    whirlwind: { tipo: 'FLYING', gatilho: 'ciclo', nome: 'Whirlwind', icone: '🌪️', dano: 0.15 },
    assurance: { tipo: 'DARK', gatilho: 'ciclo', nome: 'Assurance', icone: '🌑', dano: 0.25, faltando: 0.25 },
    charm: { tipo: 'FAIRY', gatilho: 'ciclo', nome: 'Charm', icone: '💗', dano: 0.1 },
    recover: { tipo: 'NORMAL', gatilho: 'cura', nome: 'Recover', icone: '💚', cura: 0.2, gatilhoHp: 0.5 },
  };
  const PODER_600 = 600;
  // tabela em uso: a do jogo (catálogo) por cima do padrão. O Intimidate caiu
  // para 10% em 02/12/2026; enquanto o arquivo do jogo ainda disser 20%, vale 10%.
  function passivasDe(cat) {
    const lida = cat?.passivas;
    const def = {};
    for (const [id, p] of Object.entries(PASSIVAS_PADRAO)) def[id] = { id, ...p, ...(lida?.def?.[id] ?? {}) };
    if (def.intimidate.dano === -0.2) def.intimidate.dano = -0.1;
    return { def, porEspecie: lida?.porEspecie ?? {}, bstMax: lida?.bstMax ?? 500, piso: lida?.piso ?? 0.5 };
  }
  // passiva de um Pokémon: a do replay, senão a lista do jogo pela espécie
  function passivaId(fonte, cal, cat) {
    if (fonte.pas !== undefined) return fonte.pas || null;
    const PAS = passivasDe(cat);
    const idCat = fonte.speciesId ?? cat?.porNome?.[String(fonte.n).toLowerCase()];
    return cal?.pasPorEspecie?.get(fonte.n) ?? (idCat != null ? PAS.porEspecie[idCat] : null) ?? null;
  }
  function passivaDe(fonte, cal, cat) {
    const id = passivaId(fonte, cal, cat);
    return id ? { id, ...passivasDe(cat).def[id] } : null;
  }
  // força pela fórmula do dano: ((2 × nível/5 + 2) × atk) para os golpes (lado
  // mais forte), ATK para a Investida (física), e a defesa média
  // força bruta pelo HP visto (o HP dá o multiplicador do Pokémon)
  function brutoDoHp(ap, cat) {
    const ce = catalogoDe(cat, ap);
    if (!ce?.b || !(ap.mhp > 0)) return null;
    const b = ce.b;
    const esc = ap.mhp / 12 / ((b[0] + 32) * (ap.nv / 100));
    const st = (x) => (x + 32) * (ap.nv / 100) * esc;
    return forcaDosStats(ap.nv, { atk: st(b[1]), spAtk: st(b[3]), def: st(b[2]), spDef: st(b[4]) });
  }
  function semNivel(br, nv) {
    return { a: br.a - offA(nv), amin: br.amin - offA(nv), ab: br.ab - offA(nv), d: br.d - offD(nv), df: br.df - offD(nv), ds: br.ds - offD(nv) };
  }
  const valorReta = (r, x, ex) => r.i + r.s * x + (r.sh ?? 0) * (ex?.sh ?? 0) + (r.nv ?? 0) * (ex?.lnv ?? 0) + (r.cf ?? 0) * (ex?.cf ?? 0);
  // mínimos quadrados (equações normais, eliminação de Gauss)
  function minimosQuadrados(X, y) {
    const m = X[0].length;
    const M = Array.from({ length: m }, () => new Array(m + 1).fill(0));
    for (let r = 0; r < X.length; r++) for (let a = 0; a < m; a++) { for (let b = 0; b < m; b++) M[a][b] += X[r][a] * X[r][b]; M[a][m] += X[r][a] * y[r]; }
    for (let a = 0; a < m; a++) M[a][a] += 1e-6;
    for (let c = 0; c < m; c++) {
      let piv = c;
      for (let r = c + 1; r < m; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      if (Math.abs(M[piv][c]) < 1e-9) return null;
      [M[c], M[piv]] = [M[piv], M[c]];
      for (let r = 0; r < m; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= m; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map((row, i) => row[m] / row[i]);
  }
  function forcaDosStats(nv, st) {
    const k = (2 * nv) / 5 + 2;
    return { a: Math.log(k * Math.max(st.atk, st.spAtk)), amin: Math.log(k * Math.min(st.atk, st.spAtk)), ab: Math.log(k * st.atk), d: Math.log((st.def + st.spDef) / 2), df: Math.log(st.def), ds: Math.log(st.spDef) };
  }
  // categoria dos golpes: segue o lado de ataque mais forte da espécie
  function categoriaDe(ce) { return ce?.b ? (ce.b[1] >= ce.b[3] ? 'f' : 's') : 'f'; }
  function temMega(cat, nome) {
    const k = String(nome ?? '').toLowerCase();
    if (/^mega\b/.test(k)) return true;
    const pn = cat?.porNome ?? {};
    return !!(pn[`mega ${k}`] || pn[`mega ${k} x`] || pn[`mega ${k} y`]);
  }
  function bstDe(ce) { return ce?.bst ?? (ce?.b?.length === 6 ? ce.b.reduce((a, b) => a + b, 0) : null); }
  // alcance pela regra do jogo: folga = SP.ATK − max(ATK, HP) da espécie
  function alcanceDaEspecie(ce) {
    if (!ce?.b) return null;
    const f = ce.b[3] - Math.max(ce.b[1], ce.b[0]);
    return f <= 0 ? 1 : f < 25 ? 2 : f < 50 ? 3 : 4;
  }

  // ---------- tabuleiro (mesmas casas do jogo; o lado 1 é o lado 0 girado)
  const FILEIRAS = [[13, 12, 17], [14, 11, 18], [15, 11, 18], [16, 13, 16], [17, 13, 16]];
  const CASAS = [];
  for (const [cy, de, ate] of FILEIRAS) for (let cx = de; cx <= ate; cx++) CASAS.push({ x: cx, y: cy });
  // casas do tabuleiro inteiro (as 30 de cada lado); ninguém sai delas
  const NO_TABULEIRO = new Set(CASAS.flatMap((c) => [`${c.x},${c.y}`, `${29 - c.x},${25 - c.y}`]));
  // atrás da formação ainda tem chão (fora a casa do treinador): quem fica
  // sem caminho recua para lá (83 de 84 casos nos replays)
  const FUNDO = [];
  for (let cx = 12; cx <= 17; cx++) if (cx !== 15) FUNDO.push(`${cx},18`, `${29 - cx},7`);
  const NO_TABULEIRO_F = new Set([...NO_TABULEIRO, ...FUNDO]);
  const posDaCasa = (cs, lado) => {
    const c = CASAS[cs] ?? CASAS[0];
    return lado === 0 ? { x: c.x, y: c.y } : { x: 29 - c.x, y: 25 - c.y };
  };

  const chaveUnidade = (n, nv) => `${n}|${nv}`;
  // força guardada "sem o nível": o mesmo Pokémon (mesmo id) em níveis
  // diferentes soma informação. Pela fórmula do dano, o nível entra como
  // (2 × nível/5 + 2) × stat no ataque, e o stat cresce com o nível.
  const offA = (nv) => Math.log((((2 * nv) / 5 + 2) * nv) / 100);
  const offD = (nv) => Math.log(nv / 100);
  const chaveForca = (u) => (AJUSTE.porPid && u.pid != null ? `#${u.pid}` : chaveUnidade(u.n, u.nv));
  const media = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

  // ======================================================================
  // Calibração com os replays (lista de pkhHits). "excluir" deixa uma
  // partida de fora (para medir o acerto sem colar a resposta).
  // ======================================================================
  function calibrar(partidas, { excluir = null, cat = null } = {}) {
    const obs = [];
    const PAS = passivasDe(cat);
    const pasPorEspecie = new Map();
    const unidades = new Map(); // chave -> { n, nv, mhp, alc, ms, atq, vivo, golpes Map(tipo|pw -> n), lados }
    const aparicoes = new Map(); // chave de força -> [{ n, nv, mhp }]
    const meusFk = new Set(); // os seus Pokémon (a reta do HP é para estimar os adversários)
    // Speed: o golpe de 600 (e o Z) volta em 60 s menos o desconto do Speed.
    // O menor intervalo visto entre dois usos do mesmo golpe dá o desconto
    const velo = new Map(); // chave de força -> menor intervalo (ms)
    // Z-Move é do Pokémon (TM): guarda pelo id, vale em qualquer nível
    const zForca = new Map();
    const vistos = new Set(); // quem já lutou (sem Z visto = sem Z)
    for (const p of partidas) {
      if (!p?.units || p.id === excluir) continue;
      const porSlot = new Map(p.units.map((u) => [u.s, u]));
      const reforco = reforcosDaPartida(p.units, PAS, cat);
      const ultimaInvestida = new Map();
      for (const u0 of p.units) if (u0.pas) pasPorEspecie.set(u0.n, u0.pas);
      const primeiro = new Map();
      const ultimoT = new Map();
      const usoGrande = new Map();
      for (let i = 0; i + 6 < p.hits.length; i += 7) {
        const hs = p.hits;
        const de = hs[i]; const para = hs[i + 1]; const gi = hs[i + 2]; const ef100 = hs[i + 3]; const stab = hs[i + 4]; const dano = hs[i + 5]; const t = hs[i + 6];
        const a = porSlot.get(de);
        const d = porSlot.get(para);
        const g = p.golpes?.[gi];
        if (!a || !d || !g || !(g[2] > 0)) continue;
        const ku = chaveUnidade(a.n, a.nv);
        const ka = chaveForca(a);
        // golpe físico bate na DEF, especial na SP.DEF: defesa separada por categoria
        const kd = `${chaveForca(d)}|f`;
        const mult = Math.max(PAS.piso, (reforco.ataque.get(de) ?? 1) * (reforco.recebe.get(para) ?? 1));
        // a Investida (poder 30) é sempre física: tem um ataque próprio
        // [ataque, defesa, valor, golpe (espécie|nome), força do atacante, força do alvo, categoria padrão]
        const basicoHit = g[2] === 30 && g[0] === 'Investida';
        obs.push([basicoHit ? `${ka}|b` : ka, kd, Math.log(dano / (g[2] * (ef100 / 100) * (stab ? STAB : 1) * mult)) - offA(a.nv) + offD(d.nv),
          basicoHit ? null : `${a.n}|${g[0]}`, ka, chaveForca(d), categoriaDe(catalogoDe(cat, a))]);
        if (!primeiro.has(de)) primeiro.set(de, t);
        if (g[2] >= 600) {
          const kg = `${de}|${g[0]}`;
          const t0 = usoGrande.get(kg);
          // golpe em área bate em vários no mesmo instante: só conta usos separados
          if (t0 != null && t - t0 >= 40000) { const kf = chaveForca(a); velo.set(kf, Math.min(velo.get(kf) ?? Infinity, t - t0)); }
          if (t0 == null || t - t0 >= 40000) usoGrande.set(kg, t);
        }
        vistos.add(chaveForca(a));
        const u = unidades.get(ku) ?? novaUnidade(a);
        // intervalo entre ataques (cadência): 750 ms, 1000 ms…
        const ult = ultimoT.get(de);
        if (ult != null && t > ult) { const dif = t - ult; if (dif <= 1500) u.intervalos.set(dif, (u.intervalos.get(dif) ?? 0) + 1); }
        if (ult !== t) ultimoT.set(de, t);
        const kg = `${g[1]}|${g[2]}`;
        u.golpes.set(kg, (u.golpes.get(kg) ?? 0) + 1);
        // moveset pelo nome (dois golpes de 600 do mesmo tipo são dois golpes)
        if (g[0] === 'Investida') {
          const ub = ultimaInvestida.get(de);
          if (ub != null && t > ub && t - ub <= 2000) u.intervalosB.set(t - ub, (u.intervalosB.get(t - ub) ?? 0) + 1);
          ultimaInvestida.set(de, t);
        } else if (/^Z-Move/.test(g[0]) || g[2] >= 1800) { u.z = g[1]; zForca.set(chaveForca(a), g[1]); }
        else u.nomes.set(`${g[0]}|${g[1]}|${g[2]}`, (u.nomes.get(`${g[0]}|${g[1]}|${g[2]}`) ?? 0) + 1);
        unidades.set(ku, u);
      }
      for (const u0 of p.units) {
        const k = chaveUnidade(u0.n, u0.nv);
        const u = unidades.get(k) ?? novaUnidade(u0);
        u.mhp.push(u0.mhp);
        u.fk = chaveForca(u0);
        if (u0.g === p.meuG) meusFk.add(u.fk);
        const fi = aparicoes.get(u.fk) ?? [];
        fi.push({ n: u0.n, nv: u0.nv, mhp: u0.mhp, sh: u0.sh ? 1 : 0 });
        aparicoes.set(u.fk, fi);
        // ritmo: ataques por segundo depois do primeiro ataque (tira o tempo de chegar)
        const ini = primeiro.get(u0.s);
        if (ini != null && u0.ataques > 1 && u0.vivoMs - ini > 2000) {
          u.atq += u0.ataques - 1;
          u.vivo += (u0.vivoMs - ini) / 1000;
        }
        if (ini != null) u.chegada.push(ini);
        unidades.set(k, u);
      }
    }
    function novaUnidade(u) {
      return { n: u.n, nv: u.nv, mhp: [], alc: u.alc ?? 1, ms: u.ms ?? 260, atq: 0, vivo: 0, golpes: new Map(), chegada: [], intervalos: new Map(), intervalosB: new Map(), nomes: new Map(), z: null };
    }

    // ataque (A) e defesa (D) por alternância, com um puxão para a média
    // (quem aparece pouco não fica com número exagerado)
    const A = new Map();
    const D = new Map();
    const ehB = (k) => k.endsWith('|b');
    const media0 = media(obs.filter((o) => !ehB(o[0])).map((o) => o[2])) ?? media(obs.map((o) => o[2])) ?? 0;
    const difG = (media(obs.filter((o) => ehB(o[0])).map((o) => o[2])) ?? media0) - media0;
    // a Investida puxa para o ataque dos golpes da própria unidade (mais a diferença geral)
    const prior = (k) => (ehB(k) ? (A.get(k.slice(0, -2)) ?? media0) + difG : media0);
    for (const [ka, kd] of obs) { A.set(ka, ehB(ka) ? media0 + difG : media0); D.set(kd, 0); }
    // força "bruta" pela regra do dano, a partir do HP visto no replay: o HP
    // dá o multiplicador do Pokémon (qualidade, potência, shiny…), que vale
    // para os outros stats da espécie (IV médio)
    const brutoDe = new Map();
    for (const [k, lista] of aparicoes) {
      const bs = [];
      for (const ap of lista) {
        const br = brutoDoHp(ap, cat);
        if (br) bs.push(semNivel(br, ap.nv));
      }
      if (bs.length) {
        const br = Object.fromEntries(Object.keys(bs[0]).map((c) => [c, media(bs.map((b) => b[c]))]));
        // além do HP: shiny e nível também ajudam a prever a força (visto nos replays)
        br.ex = { sh: media(lista.map((x) => x.sh ?? 0)), lnv: media(lista.map((x) => Math.log(Math.max(1, x.nv)))), cf: categoriaDe(catalogoDe(cat, lista[0])) === 'f' ? 1 : 0 };
        brutoDe.set(k, br);
      }
    }
    // categoria de cada golpe (físico/especial), por espécie: começa pela regra
    // do jogo (o lado de ataque mais forte) e é corrigida pelo dano visto
    const catGolpe = new Map();
    const ehO = (k) => k.endsWith('|o');
    const baseDe = (k) => (ehB(k) || ehO(k) ? k.slice(0, -2) : k);
    function chavesDaObs(o) {
      const [, , , mk, fa, fd, cpad] = o;
      if (!mk) { o[0] = `${fa}|b`; o[1] = `${fd}|f`; return; }
      const c = (AJUSTE.catGolpe && catGolpe.get(mk)) || cpad;
      o[0] = c === cpad ? fa : `${fa}|o`;
      o[1] = `${fd}|${AJUSTE.catGolpe ? c : 'f'}`;
    }
    let PESO = 3;
    let reta = null;
    const priorPassada = (k) => {
      const br = reta && brutoDe.get(baseDe(k));
      if (!br) return ehO(k) ? (A.get(baseDe(k)) ?? media0) - 0.3 : prior(k);
      if (ehB(k)) return valorReta(reta.ab, br.ab, br.ex);
      if (ehO(k)) return valorReta(reta.a, br.amin, br.ex);
      return valorReta(reta.a, br.a, br.ex);
    };
    for (let rodadaCat = 0; rodadaCat < (AJUSTE.catGolpe ? 3 : 1); rodadaCat++) {
    for (const o of obs) chavesDaObs(o);
    for (const [ka, kd] of obs) { if (!A.has(ka)) A.set(ka, ehB(ka) ? media0 + difG : media0); if (!D.has(kd)) D.set(kd, 0); }
    PESO = 3;
    reta = null;
    const priorD = (k) => {
      const br = reta && brutoDe.get(k.slice(0, -2));
      return br ? valorReta(reta.d, k.endsWith('|s') ? br.ds : br.df, br.ex) : 0;
    };
    for (let passada = 0; passada < 2; passada++) {
    if (passada === 1) {
      // reta (mínimos quadrados) entre a força bruta e a calibrada, nas unidades bem vistas
      const nObsDe = new Map();
      for (const [ka, kd] of obs) { nObsDe.set(ka, (nObsDe.get(ka) ?? 0) + 1); nObsDe.set(`d:${kd}`, (nObsDe.get(`d:${kd}`) ?? 0) + 1); }
      const ajusta = (pares, com = {}) => {
        if (pares.length < 8) return null;
        const mx = media(pares.map((x) => x[0]));
        const my = media(pares.map((x) => x[1]));
        let sxy = 0;
        let sxx = 0;
        for (const [x, y] of pares) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; }
        const sl = sxx > 0 ? sxy / sxx : 1;
        const simples = { s: sl, i: my - sl * mx };
        if (!AJUSTE.extrasPrior || pares.length < 40) return simples;
        // regressão com shiny e nível: y = i + s·x + sh·shiny + nv·ln(nível)
        // e a categoria: atacante físico ou especial (o físico rende mais que a conta pelos stats)
        const comCf = AJUSTE.retaCategoria && com.cf;
        const X = pares.map((p) => [1, p[0], p[2]?.sh ?? 0, p[2]?.lnv ?? 0, ...(comCf ? [p[2]?.cf ?? 0] : [])]);
        const b = minimosQuadrados(X, pares.map((p) => p[1]));
        return b ? { i: b[0], s: b[1], sh: b[2], nv: b[3], cf: comCf ? b[4] : 0 } : simples;
      };
      const pa = [];
      const pb = [];
      const pd = [];
      for (const [k, br] of brutoDe) {
        if (AJUSTE.retaSoAdversarios && meusFk.has(k)) continue;
        if ((nObsDe.get(k) ?? 0) >= 30 && A.has(k)) pa.push([br.a, A.get(k), br.ex]);
        if ((nObsDe.get(`${k}|b`) ?? 0) >= 15 && A.has(`${k}|b`)) pb.push([br.ab, A.get(`${k}|b`), br.ex]);
        if ((nObsDe.get(`d:${k}|f`) ?? 0) >= 30 && D.has(`${k}|f`)) pd.push([br.df, D.get(`${k}|f`), br.ex]);
        if ((nObsDe.get(`d:${k}|s`) ?? 0) >= 30 && D.has(`${k}|s`)) pd.push([br.ds, D.get(`${k}|s`), br.ex]);
      }
      const ra = ajusta(pa, { cf: true });
      const rb = ajusta(pb, { cf: true });
      const rd = ajusta(pd);
      if (!ra || !rd) break;
      reta = { a: ra, ab: rb ?? { s: ra.s, i: ra.i + difG }, d: rd };
      PESO = AJUSTE.pesoPrior;
    }
    // as observações viram índices: a conta por observação não passa por Map
    const ixA = new Map();
    const ixD = new Map();
    const nObs = obs.length;
    const oa = new Int32Array(nObs);
    const od = new Int32Array(nObs);
    const oy = new Float64Array(nObs);
    for (let i = 0; i < nObs; i++) {
      const [ka, kd, y] = obs[i];
      let j = ixA.get(ka);
      if (j === undefined) ixA.set(ka, (j = ixA.size));
      let q = ixD.get(kd);
      if (q === undefined) ixD.set(kd, (q = ixD.size));
      oa[i] = j;
      od[i] = q;
      oy[i] = y;
    }
    const kA = [...ixA.keys()];
    const kD = [...ixD.keys()];
    const bA = kA.map(ehB);
    const sA = new Float64Array(kA.length);
    const cA = new Float64Array(kA.length);
    const sD = new Float64Array(kD.length);
    const cD = new Float64Array(kD.length);
    const vA = new Float64Array(kA.length);
    const vD = new Float64Array(kD.length);
    for (let it = 0; it < 25; it++) {
      for (let q = 0; q < kD.length; q++) vD[q] = D.get(kD[q]) ?? 0;
      sA.fill(0);
      cA.fill(0);
      for (let i = 0; i < nObs; i++) { const j = oa[i]; sA[j] += oy[i] + vD[od[i]]; cA[j]++; }
      for (let j = 0; j < kA.length; j++) if (!bA[j]) A.set(kA[j], (sA[j] + PESO * priorPassada(kA[j])) / (cA[j] + PESO));
      for (let j = 0; j < kA.length; j++) if (bA[j]) A.set(kA[j], (sA[j] + PESO * priorPassada(kA[j])) / (cA[j] + PESO));
      for (let j = 0; j < kA.length; j++) vA[j] = A.get(kA[j]) ?? media0;
      sD.fill(0);
      cD.fill(0);
      for (let i = 0; i < nObs; i++) { const q = od[i]; sD[q] += vA[oa[i]] - oy[i]; cD[q]++; }
      for (let q = 0; q < kD.length; q++) D.set(kD[q], (sD[q] + PESO * priorD(kD[q])) / (cD[q] + PESO));
      if (!reta) {
        const mD = media([...D.values()]) ?? 0;
        for (const k of D.keys()) D.set(k, D.get(k) - mD);
        for (const k of A.keys()) A.set(k, A.get(k) - mD);
      }
    }
    }
    if (!AJUSTE.catGolpe) break;
    // para cada golpe com dados suficientes: físico ou especial, o que explica melhor o dano
    const erro = new Map(); // golpe -> { f, s, n }
    for (const o of obs) {
      const [, , y, mk, fa, fd, cpad] = o;
      if (!mk) continue;
      const e = erro.get(mk) ?? { f: 0, s: 0, n: 0 };
      for (const c of ['f', 's']) {
        const ka = c === cpad ? fa : `${fa}|o`;
        const at = A.get(ka) ?? priorPassada(ka);
        const df = D.get(`${fd}|${c}`) ?? priorD(`${fd}|${c}`);
        e[c] += (y - (at - df)) ** 2;
      }
      e.n++;
      erro.set(mk, e);
    }
    let mudou = 0;
    for (const [mk, e] of erro) {
      if (e.n < AJUSTE.minObsCat) continue;
      const c = e.f <= e.s ? 'f' : 's';
      if (catGolpe.get(mk) !== c) { catGolpe.set(mk, c); mudou++; }
    }
    if (!mudou) break;
    }

    // por espécie (para níveis que não apareceram): média ajustada pelo nível
    const porEspecie = new Map();
    for (const [k, u] of unidades) {
      const e = porEspecie.get(u.n) ?? { n: u.n, itens: [], golpes: new Map(), atq: 0, vivo: 0, alc: u.alc, ms: u.ms, mhpPorNv: [], intervalos: new Map() };
      const fk = u.fk;
      const comNivel = (x, off) => (x != null ? x + off : null);
      const Df0 = comNivel(D.get(`${fk}|f`), offD(u.nv));
      const Ds0 = comNivel(D.get(`${fk}|s`), offD(u.nv));
      const dfs = [Df0, Ds0].filter((x) => x != null);
      e.itens.push({ nv: u.nv, A: comNivel(A.get(fk), offA(u.nv)), D: media(dfs), Df: Df0, Ds: Ds0 });
      for (const [i, c] of u.intervalos) e.intervalos.set(i, (e.intervalos.get(i) ?? 0) + c);
      for (const [g, c] of u.golpes) e.golpes.set(g, (e.golpes.get(g) ?? 0) + c);
      e.nomes ??= new Map();
      for (const [g, c] of u.nomes) e.nomes.set(g, (e.nomes.get(g) ?? 0) + c);
      e.intervalosB ??= new Map();
      for (const [i, c] of u.intervalosB) e.intervalosB.set(i, (e.intervalosB.get(i) ?? 0) + c);
      e.atq += u.atq;
      e.vivo += u.vivo;
      for (const h of u.mhp) e.mhpPorNv.push(h / Math.max(1, u.nv));
      porEspecie.set(u.n, e);
    }
    const ritmoGeral = (() => {
      let a = 0;
      let v = 0;
      for (const u of unidades.values()) { a += u.atq; v += u.vivo; }
      return v ? a / v : 0.6;
    })();
    const chegadaGeral = media([...unidades.values()].flatMap((u) => u.chegada)) ?? 1500;
    // ritmo (intervalo entre ataques) e Investida: o mais comum, por unidade e por espécie
    const moda = (m, min) => { const top = [...m].sort((a, b) => b[1] - a[1])[0]; return top && top[1] >= min ? top[0] : null; };
    for (const e of porEspecie.values()) { e.cadencia = moda(e.intervalos, 5); e.basicoCd = moda(e.intervalosB, 5); }
    for (const u of unidades.values()) { u.cadencia = moda(u.intervalos, 4); u.basicoCd = moda(u.intervalosB, 4); }
    for (const [n, pas] of pasPorEspecie) if (porEspecie.has(n)) porEspecie.get(n).pas = pas;
    // diferença entre o ataque da Investida e o dos golpes: por unidade, por espécie e geral
    const difs = [];
    for (const u of unidades.values()) {
      const k = u.fk;
      if (!A.has(k) || !A.has(`${k}|b`)) continue;
      const d = A.get(`${k}|b`) - A.get(k);
      difs.push(d);
      const e = porEspecie.get(u.n);
      if (e) (e.difBasico ??= []).push(d);
    }
    const difBasico = media(difs) ?? -0.3;
    const difOutraLista = [];
    for (const k of A.keys()) if (k.endsWith('|o') && A.has(k.slice(0, -2))) difOutraLista.push(A.get(k) - A.get(k.slice(0, -2)));
    const difOutra = media(difOutraLista) ?? -0.3;
    for (const e of porEspecie.values()) e.difBasico = e.difBasico ? media(e.difBasico) : difBasico;
    // médias (sem o nível) para quem não tem nada: nem replay, nem stats da espécie
    const mediaA = media([...A].filter(([k]) => !ehB(k) && !ehO(k)).map(([, v]) => v));
    const mediaD = media([...D.values()]);
    return { mediaA, mediaD, A, D, velo, zForca, vistos, unidades, porEspecie, media0, ritmoGeral, chegadaGeral, nObs: obs.length, pasPorEspecie, difBasico, reta, catGolpe, difOutra, _bruto: brutoDe, _meus: meusFk };
  }

  // reforços fixos de uma partida (valem a luta toda): por slot, o
  // multiplicador do dano que ele causa e do dano que ele recebe
  function reforcosDaPartida(units, PAS, cat) {
    const ataque = new Map();
    const recebe = new Map();
    for (const lado of [0, 1]) {
      const time = units.filter((u) => u.g === lado);
      const bstOk = (u) => {
        const b = bstDe(catalogoDe(cat, u));
        return b != null ? b <= PAS.bstMax : !!u.pas && !/\bmega\b/i.test(u.n);
      };
      const tiposDe = (u) => u.tipos ?? catalogoDe(cat, u)?.t ?? [];
      const chuva = time.some((u) => u.pas === 'rain_dance') ? PAS.def.rain_dance : null;
      const dragoes = time.filter((u) => tiposDe(u).includes('DRAGON'));
      const intim = dragoes.length === 1 && dragoes[0].pas === 'intimidate' ? 1 + PAS.def.intimidate.dano : 1;
      const insetos = time.filter((u) => tiposDe(u).includes('BUG')).length;
      for (const u of time) {
        let a = 1;
        if (chuva && bstOk(u)) a *= 1 + chuva.dano;
        if (u.pas === 'swarm') { const sw = PAS.def.swarm; a *= 1 + Math.min(sw.teto, sw.dano + sw.porInseto * Math.max(0, insetos - 1)); }
        ataque.set(u.s, a);
        let r = intim;
        if (u.pas === 'iron_defense') r /= 1 + PAS.def.iron_defense.defesa;
        recebe.set(u.s, r);
      }
    }
    return { ataque, recebe };
  }

  // Cooldown do golpe pela regra do jogo (shared/cooldown-golpes.mjs):
  // poder 15→100 vai de 10 s a 30 s; 100→600 vai de 30 s a 60 s. Golpe mega
  // (600, um por mega) é 30 s; Z-move (1800 no PvP) é 60 s. O golpe básico
  // (poder 30) não espera, só o ritmo do Pokémon.
  function cooldownDoPoder(pw) {
    const p = Math.max(15, pw);
    const s = p <= 100 ? 10 + ((p - 15) * 20) / 85 : 30 + ((p - 100) * 30) / 500;
    return Math.round(s * 10) * 100;
  }

  // ======================================================================
  // Monta um Pokémon para a simulação.
  // fonte: { n, nv, cs, mhp?, alc?, tipos?, stats?, ivs?, tmElemental?, tmFisico?, speciesId? }
  // ======================================================================
  function montar(fonte, lado, cal, cat) {
    const k = chaveUnidade(fonte.n, fonte.nv);
    const u = cal.unidades.get(k);
    const esp = cal.porEspecie.get(fonte.n);
    const ce = catalogoDe(cat, fonte);
    const tipos = fonte.tipos?.length ? fonte.tipos : ce?.t ?? [];
    // força calibrada (guardada sem o nível): pelo id do Pokémon, senão nome + nível
    const fk = fonte.pid != null && cal.A.has(`#${fonte.pid}`) ? `#${fonte.pid}` : k;
    const oA = offA(fonte.nv);
    const oD = offD(fonte.nv);
    const mais = (x, o) => (x != null ? x + o : null);
    const exF = { sh: fonte.sh || fonte.shiny ? 1 : 0, lnv: Math.log(Math.max(1, fonte.nv)), cf: categoriaDe(ce) === 'f' ? 1 : 0 };
    let A = mais(cal.A.get(fk), oA);
    let Df = mais(cal.D.get(`${fk}|f`), oD);
    let Ds = mais(cal.D.get(`${fk}|s`), oD);
    let D = Df != null || Ds != null ? media([Df, Ds].filter((x) => x != null)) : null;
    let origem = 'replays';
    const nuncaLutou = cal.A.get(fk) == null && !fonte.stats;
    // Pokémon com stats reais (coleção/ficha) que não lutou nesse nível:
    // usa os stats, na escala medida com os seus Pokémon que aparecem nos replays
    // força pela reta HP/stats → força calibrada (stats da coleção/ficha, ou o HP do replay)
    let Ab0 = null;
    if ((A == null || D == null || fonte.forcarStats) && cal.reta) {
      let br = null;
      if (fonte.stats?.atk) br = forcaDosStats(fonte.nv, fonte.stats);
      else if (fonte.mhp && ce?.b) {
        const b = ce.b;
        const esc = fonte.mhp / 12 / ((b[0] + 32) * (fonte.nv / 100));
        const st = (x) => (x + 32) * (fonte.nv / 100) * esc;
        br = forcaDosStats(fonte.nv, { atk: st(b[1]), spAtk: st(b[3]), def: st(b[2]), spDef: st(b[4]) });
      }
      if (br) {
        const s0 = semNivel(br, fonte.nv);
        A = valorReta(cal.reta.a, s0.a, exF) + oA;
        Ab0 = valorReta(cal.reta.ab, s0.ab, exF) + oA;
        D = valorReta(cal.reta.d, s0.d, exF) + oD;
        Df = valorReta(cal.reta.d, s0.df, exF) + oD;
        Ds = valorReta(cal.reta.d, s0.ds, exF) + oD;
        origem = 'stats';
      }
    } else if (cal.reta && (Df == null || Ds == null) && ce?.b && fonte.mhp) {
      // viu só um lado da defesa: o outro pela reta
      const b = ce.b;
      const esc = fonte.mhp / 12 / ((b[0] + 32) * (fonte.nv / 100));
      const st = (x) => (x + 32) * (fonte.nv / 100) * esc;
      const s0 = semNivel(forcaDosStats(fonte.nv, { atk: st(b[1]), spAtk: st(b[3]), def: st(b[2]), spDef: st(b[4]) }), fonte.nv);
      if (Df == null) Df = valorReta(cal.reta.d, s0.df, exF) + oD;
      if (Ds == null) Ds = valorReta(cal.reta.d, s0.ds, exF) + oD;
    }
    if ((A == null || D == null || fonte.forcarStats) && origem !== 'stats' && fonte.stats && cal._escalaReal) {
      const est = porStats(fonte, fonte.stats, cal._escalaReal);
      A = est.A;
      D = est.D;
      origem = 'stats';
    }
    if ((A == null || D == null) && esp?.itens.length) {
      // mesma espécie em outro nível: ajusta pelo nível (stats crescem ~ com o nível)
      const ref = esp.itens.reduce((a, b) => (Math.abs(b.nv - fonte.nv) < Math.abs(a.nv - fonte.nv) ? b : a));
      const f = Math.log(Math.max(1, fonte.nv) / Math.max(1, ref.nv));
      if (A == null && ref.A != null) A = ref.A + 2 * f; // nível entra no golpe e no stat
      if (D == null && ref.D != null) { D = ref.D + f; Df = ref.Df != null ? ref.Df + f : Df; Ds = ref.Ds != null ? ref.Ds + f : Ds; }
      origem = 'espécie';
    }
    if ((A == null || D == null) && (fonte.stats || ce?.b)) {
      const est = estimarPorStats(fonte, ce, cal, cat);
      if (A == null) A = est.A;
      if (D == null) D = est.D;
      origem = fonte.stats ? 'stats' : 'catálogo';
    }
    // sem nada: a média dos Pokémon dos replays, no nível dele
    if (A == null) A = (cal.mediaA ?? cal.media0) + (cal.mediaA != null ? oA : 0);
    if (D == null) D = cal.mediaD != null ? cal.mediaD + oD : 0;
    const Ab = (origem === 'stats' ? Ab0 : null) ?? mais(cal.A.get(`${fk}|b`), oA) ?? A + (esp?.difBasico ?? cal.difBasico ?? -0.3);
    // ataque na outra categoria (golpes que fogem do lado mais forte da espécie)
    const cpad = categoriaDe(ce);
    let Ao = origem === 'stats' ? null : mais(cal.A.get(`${fk}|o`), oA);
    if (Ao == null && cal.reta) {
      let br = null;
      if (fonte.stats?.atk) br = forcaDosStats(fonte.nv, fonte.stats);
      else if (fonte.mhp && ce?.b) br = brutoDoHp({ n: fonte.n, nv: fonte.nv, mhp: fonte.mhp, speciesId: fonte.speciesId }, cat);
      if (br) Ao = valorReta(cal.reta.a, semNivel(br, fonte.nv).amin, exF) + oA;
    }
    if (Ao == null) Ao = A + (cal.difOutra ?? -0.3);
    // HP
    // HP de combate = HP do stat × 12 (regra do jogo)
    let hp = fonte.mhp ?? (fonte.stats?.hp ? fonte.stats.hp * 12 : null) ?? (u ? media(u.mhp) : null);
    if (hp == null && esp?.mhpPorNv.length) hp = (media(esp.mhpPorNv) ?? 30) * fonte.nv;
    if (hp == null && ce?.b) hp = estimarStats(ce, fonte.nv).hp * 12;
    hp = Math.max(1, hp ?? 1000);
    // golpes: o moveset da espécie visto nos replays (pelo nome), completado
    // pelo padrão do jogo quando faltam golpes; Z-Move é do Pokémon (TM)
    const ritmo = cal.ritmoGeral;
    const sb = ce?.b?.[5] ?? 80;
    const potSpeed = Math.min(7, sb <= 120 ? sb / 20 : 6 + (sb - 120) / 40);
    const ivSpd = Number(fonte.ivs?.speed ?? fonte.ivs?.spd ?? fonte.ivs?.spe ?? (Array.isArray(fonte.ivs) ? fonte.ivs[5] : null)) || 16;
    let descSpeed = (potSpeed * (ivSpd / 32)) / 100;
    // visto nos replays: o intervalo real entre dois usos do golpe de 600 / Z
    const fkV = fonte.pid != null && cal.velo?.has(`#${fonte.pid}`) ? `#${fonte.pid}` : chaveUnidade(fonte.n, fonte.nv);
    const visto = AJUSTE.velocidade && !fonte.ivs ? cal.velo?.get(fkV) : null;
    // o desconto do jogo vai até 7%; fora disso o intervalo foi atrapalhado (golpe em área, paralisia)
    const dv = visto != null && Number.isFinite(visto) ? 1 - visto / 60000 : null;
    if (dv != null && dv >= -0.005 && dv <= 0.075) descSpeed = Math.min(0.07, Math.max(0, dv));
    const cdDe = (pw) => Math.round(cooldownDoPoder(pw) * (1 - descSpeed));
    let golpes = [];
    const nomes = esp?.nomes;
    if (nomes?.size) {
      for (const k of nomes.keys()) {
        const [, t, pw] = k.split('|');
        golpes.push({ t, pw: Number(pw), cd: Number(pw) >= 600 ? 60000 * (1 - descSpeed) : cdDe(Number(pw)), nome: k.split('|')[0] });
      }
    } else {
      golpes = golpesDoCatalogo(ce, fonte).golpes.filter((g) => g.pw < 1800).map((g) => ({ ...g, cd: g.pw >= 600 ? 60000 * (1 - descSpeed) : g.cd }));
    }
    // toda última evolução tem dois golpes de 600 (um de cada tipo nas de tipo duplo)
    const tiposDe600 = tipos.length > 1 ? [tipos[0], tipos[1]] : [tipos[0] ?? 'NORMAL', tipos[0] ?? 'NORMAL'];
    const de600 = golpes.filter((g) => g.pw === 600);
    for (const t of tiposDe600) {
      const i = de600.findIndex((g) => g.t === t);
      if (i >= 0) de600.splice(i, 1);
      else if (golpes.filter((g) => g.pw === 600).length < 2) golpes.push({ t, pw: 600, cd: 60000 * (1 - descSpeed), nome: `600 ${t}` });
    }
    // moveset incompleto (morreu cedo nos replays): completa com o perfil padrão
    const PADRAO = [150, 120, 120, 100, 80, 75, 60, 55, 45, 25];
    const comuns = golpes.filter((g) => g.pw < 600).map((g) => g.pw).sort((a, b) => b - a);
    if (comuns.length < 6) {
      const faltam = [...PADRAO];
      for (const pw of comuns) { const i = faltam.findIndex((x) => x <= pw); if (i >= 0) faltam.splice(i, 1); }
      for (const pw of faltam.slice(0, PADRAO.length - comuns.length)) golpes.push({ t: tipos[0] ?? 'NORMAL', pw, cd: cdDe(pw), nome: `${pw} ${tipos[0]}` });
    }
    const fkZ = fonte.pid != null ? `#${fonte.pid}` : k;
    const z = 'tmElemental' in fonte ? (fonte.tmElemental ?? null) : (u?.z ?? cal.zForca?.get(fkZ) ?? null);
    if (z) golpes.push({ t: z, pw: 1800, cd: 60000 * (1 - descSpeed), z: true, nome: 'Z' }); // o Speed também encurta o Z
    // nunca lutou contra você: pode ter Z (do tipo dele, quase sempre). Chance pelo
    // nível, como nos replays: 2% até o 499, 21% no 500, 44% do 600 em diante
    let zIncerto = null;
    if (!z && AJUSTE.zProvavel && !('tmElemental' in fonte) && !u && !cal.vistos?.has(fkZ) && tipos.length) {
      const pz = fonte.nv >= 600 ? 0.44 : fonte.nv >= 500 ? 0.21 : fonte.nv >= 300 ? 0.02 : 0;
      if (pz > 0) zIncerto = { p: pz, tipos: [...tipos], cd: 60000 * (1 - descSpeed), cat: fonte.tmFisico === true ? 'f' : fonte.tmFisico === false ? 's' : categoriaDe(ce) };
    }
    // Investida: poder 30, física, no primeiro tipo, a cada 2 s (menos 10 ms por IV de SPD)
    const basicoCd = u?.basicoCd ?? esp?.basicoCd ?? (fonte.ivs ? Math.max(400, 2000 - 10 * ivSpd) : 2000);
    golpes.push({ t: tipos[0] ?? 'NORMAL', pw: 30, cd: basicoCd, basico: true, nome: 'Investida' });
    for (const g of golpes) {
      g.z = !!g.z;
      g.basico = !!g.basico;
      // categoria: a aprendida nos replays; Z-Move segue o TM; senão, o lado mais forte
      g.cat = g.basico ? 'f' : g.z ? (fonte.tmFisico === true ? 'f' : fonte.tmFisico === false ? 's' : categoriaDe(ce))
        : (AJUSTE.catGolpe && cal.catGolpe?.get(`${fonte.n}|${g.nome}`)) || categoriaDe(ce);
    }
    // passiva: a do replay, senão a lista do jogo pela espécie
    // edição feita no simulador (refino, mega): multiplica os stats
    const aj = fonte.aj;
    if (aj) {
      const lg = (x) => Math.log(x > 0 ? x : 1);
      const atqPad = cpad === 's' ? aj.spAtk : aj.atk;
      const atqOutra = cpad === 's' ? aj.atk : aj.spAtk;
      A += lg(atqPad);
      Ao += lg(atqOutra);
      Df = (Df ?? D) + lg(aj.def);
      Ds = (Ds ?? D) + lg(aj.spDef);
      D += (lg(aj.def) + lg(aj.spDef)) / 2;
      hp *= aj.hp > 0 ? aj.hp : 1;
    }
    // quem nunca lutou contra você bate mais e aguenta um pouco mais do que a
    // estimativa pelo HP e pela espécie (nos replays: +24% de dano, +6% de defesa)
    if (nuncaLutou && AJUSTE.novoA) { A += AJUSTE.novoA; Ao += AJUSTE.novoA; }
    if (nuncaLutou && AJUSTE.novoD) { D += AJUSTE.novoD; if (Df != null) Df += AJUSTE.novoD; if (Ds != null) Ds += AJUSTE.novoD; }
    const AbFinal = (aj ? Ab + Math.log(aj.atk > 0 ? aj.atk : 1) : Ab) + (nuncaLutou ? AJUSTE.novoA ?? 0 : 0);
    const PAS = passivasDe(cat);
    const pas = passivaId(fonte, cal, cat);
    const bst = bstDe(ce);
    // desde 03/12/2026 a Mega e quem tem Mega (Mawile, Beedrill, Alakazam…) não
    // recebem a chuva nem o Recover, mesmo com BST até 500; quem está no meio
    // da evolução (Kadabra, Charmeleon) continua recebendo. A calibração lê as
    // partidas antigas com a regra de antes (reforcosDaPartida).
    const bstOk = !temMega(cat, fonte.n) && (bst != null ? bst <= PAS.bstMax : !!pas && !/\bmega\b/i.test(fonte.n));
    return {
      lado, zIncerto, n: fonte.n, nv: fonte.nv, cs: fonte.cs ?? 0, tipos, A, Ab: AbFinal, Ao, sh: fonte.sh || fonte.shiny ? 1 : 0, speciesId: fonte.speciesId ?? cat?.porNome?.[String(fonte.n).toLowerCase()] ?? null, cpad, D: AJUSTE.catGolpe ? D : (Df ?? D), Df: Df ?? D, Ds: AJUSTE.catGolpe ? (Ds ?? D) : (Df ?? D), cat: categoriaDe(ce), hpMax: hp, alc: fonte.alc ?? u?.alc ?? esp?.alc ?? alcanceDaEspecie(ce) ?? 1,
      pas: pas || null, bstOk,
      ms: u?.ms ?? esp?.ms ?? 260, ritmo: Math.max(0.05, ritmo), golpes, origem,
      // intervalo entre ataques: o da unidade nos replays, senão o da espécie;
      // com IV de SPD conhecido, a regra do jogo (0,9 s − 10 ms por ponto, no passo de 250 ms)
      cadencia: fonte.ivs && ivSpd ? Math.max(500, Math.ceil(Math.max(400, 900 - 10 * ivSpd) / 250) * 250) : (u?.cadencia ?? esp?.cadencia ?? 1000),
    };
  }

  function catalogoDe(cat, fonte) {
    if (!cat) return null;
    if (fonte.speciesId != null && cat.porId?.[fonte.speciesId]) return cat.porId[fonte.speciesId];
    const id = cat.porNome?.[String(fonte.n).toLowerCase()];
    return id != null ? cat.porId[id] : null;
  }
  // stats estimados pela regra do jogo (IV médio, qualidade 1, sem potência)
  function estimarStats(ce, nv) {
    const s = (b) => (b + 2 * 16) * (nv / 100);
    return { hp: s(ce.b[0]), atk: s(ce.b[1]), def: s(ce.b[2]), spAtk: s(ce.b[3]), spDef: s(ce.b[4]), speed: s(ce.b[5]) };
  }
  // ataque/defesa a partir dos stats, na escala da calibração: ajusta uma
  // constante comparando com Pokémon calibrados de que temos o catálogo
  function estimarPorStats(fonte, ce, cal, cat) {
    const st = fonte.stats ?? (ce?.b ? estimarStats(ce, fonte.nv) : { atk: 100, spAtk: 100, def: 100, spDef: 100 });
    const aBruto = Math.log(((2 * fonte.nv) / 5 + 2) * Math.max(st.atk, st.spAtk) / 50);
    const dBruto = Math.log((st.def + st.spDef) / 2);
    if (!cal._escala) {
      const da = [];
      const dd = [];
      for (const [k, u] of cal.unidades) {
        const c = catalogoDe(cat, u);
        if (!c?.b || !cal.A.has(k) || !(cal.D.has(`${k}|f`) || cal.D.has(`${k}|s`))) continue;
        const e = estimarStats(c, u.nv);
        da.push(cal.A.get(k) - Math.log(((2 * u.nv) / 5 + 2) * Math.max(e.atk, e.spAtk) / 50));
        dd.push((cal.D.get(`${k}|f`) ?? cal.D.get(`${k}|s`)) - Math.log((e.def + e.spDef) / 2));
      }
      cal._escala = { a: media(da) ?? cal.media0, d: media(dd) ?? 0 };
    }
    return { A: aBruto + cal._escala.a, D: dBruto + cal._escala.d };
  }
  function porStats(fonte, st, esc) {
    return {
      A: Math.log(((2 * fonte.nv) / 5 + 2) * Math.max(st.atk, st.spAtk) / 50) + esc.a,
      D: Math.log((st.def + st.spDef) / 2) + esc.d,
    };
  }
  // escala real: compara o ataque/defesa calibrados dos seus Pokémon com os
  // stats deles na coleção (mesmo Pokémon, mesmo nível)
  function definirEscalaReal(cal, pares) {
    const da = [];
    const dd = [];
    for (const { n, nv, stats } of pares) {
      const k = chaveUnidade(n, nv);
      if (!stats || !cal.A.has(k) || !(cal.D.has(`${k}|f`) || cal.D.has(`${k}|s`))) continue;
      const e = porStats({ nv }, stats, { a: 0, d: 0 });
      da.push(cal.A.get(k) - e.A);
      dd.push((cal.D.get(`${k}|f`) ?? cal.D.get(`${k}|s`)) - e.D);
    }
    cal._escalaReal = da.length >= 2 ? { a: media(da), d: media(dd), n: da.length } : null;
    return cal._escalaReal;
  }

  function golpesDoCatalogo(ce, fonte) {
    if (!ce?.a?.length) return { golpes: [], ritmo: null };
    const nv = fonte.nv ?? 1;
    let lista = ce.a.filter((g) => g[5] <= nv && g[1] > 0);
    if (!lista.length) lista = ce.a.filter((g) => g[1] > 0);
    // speed: desconto no cooldown (regra do jogo)
    const sb = ce.b[5] ?? 0;
    const pot = Math.min(7, sb <= 120 ? sb / 20 : 6 + (sb - 120) / 40);
    const desc = pot * ((fonte.ivs?.speed ?? 16) / 32) / 100;
    let porSeg = 0;
    const golpes = lista.map((g) => {
      const cd = Math.max(400, g[4] * (1 - desc)) / 1000;
      porSeg += 1 / cd;
      return { t: g[2], pw: g[1], w: 1 / cd, cd: Math.round(cd * 1000) };
    });
    if (fonte.tmElemental) {
      porSeg += 1 / 60;
      golpes.push({ t: fonte.tmElemental, pw: 1800, w: 1 / 60 });
    }
    return { golpes, ritmo: porSeg };
  }

  // ======================================================================
  // Uma partida simulada
  // ======================================================================
  // ruído do modelo: a estimativa de ataque/defesa e o ritmo têm erro; sortear
  // um pouco a cada partida deixa a chance honesta (sem 0% e 100% falsos)
  const RUIDO = 0.14; // padrão; o usado fica em AJUSTE.ruido
  // ritmo do motor do jogo: passo de 250 ms, uma casa a cada 500 ms
  const AJUSTE = { retaCategoria: true, novoA: 0.1, novoD: 0, zProvavel: true, expEf: 1.5, ritmoFixo: true, andarSempre: true, caminho: 'campo', alvoAndar: 'manh', alvoFica: false, andar0: -250, velocidade: true, ladoReal: true, dt: 250, passo: 500, inicio: 'cadencia', pesoPrior: 20, ruido: 0.25, catGolpe: true, minObsCat: 8, extrasPrior: true, atrasoInicio: 'janela', porPid: true, retaSoAdversarios: false, pasSorteio: true, fundo: true };
  function gauss(rnd) { return Math.sqrt(-2 * Math.log(Math.max(1e-9, rnd()))) * Math.cos(2 * Math.PI * rnd()); }
  function rodada(meu, deles, rnd, { ladoImpar = null, t0 = 0, limite = 180000, registrar = false, gravar = false, ruido = AJUSTE.ruido, PAS = passivasDe(null), dt = AJUSTE.dt, passo = AJUSTE.passo, inicio = AJUSTE.inicio } = {}) {
    const todos = [...meu, ...deles].map((u, idx) => ({
      idx, pos0: idx < meu.length ? idx : idx - meu.length, alvoAtual: null,
      ...u, hp: u.hpMax,
      ...(() => { const r = ruido ? gauss(rnd) * ruido : 0; return { A: u.A + r, Ab: (u.Ab ?? u.A) + r, Ao: (u.Ao ?? u.A) + r }; })(),
      ...(() => { const r = ruido ? gauss(rnd) * ruido : 0; return { D: u.D + r, Df: (u.Df ?? u.D) + r, Ds: (u.Ds ?? u.D) + r }; })(),
      lento: ruido ? Math.exp(gauss(rnd) * ruido * 0.5) : 1, pos: posDaCasa(u.cs, u.lado), prox: inicio === 'cadencia'
        // 1º ataque: pronto entre 750 e 1500 ms (sorteado de 250 em 250), nunca antes da cadência
        ? (AJUSTE.atrasoInicio === 'janela' ? Math.max(u.cadencia, 750 + 250 * Math.floor(rnd() * 4))
          : u.cadencia + (AJUSTE.atrasoInicio === 'sorteio' ? 250 * Math.floor(rnd() * (u.cadencia / 250 + 1)) : AJUSTE.atrasoInicio))
        : inicio, dano: 0, danoPas: 0, cura: 0, recebido: 0, morreu: null, andar: AJUSTE.andar0 ?? 0,
      pronto: u.golpes.map((g) => u.prontoNome?.[g.nome] ?? 0),
      usados: new Set(), elegiveis: u.golpes.filter((g) => !g.z && !g.basico).length,
      // estados
      multDano: 1, multRecarga: 1, defesa: 1, intim: 1,
      congeladoAte: -1, medoAte: -1, paraAte: -1, rsAte: -1, dig: false, confuso: null, dots: [], recoverPronto: true,
    }));
    // começar de um estado já em andamento (validação: a partir do replay real)
    for (const u of todos) {
      if (u.hpIni != null) u.hp = u.hpIni;
      if (u.posIni) u.pos = { ...u.posIni };
      if (u.proxIni != null) u.prox = u.proxIni;
    }
    const ref = (u) => u.hpRef ?? u.hpMax;
    // gravação: monta um replay no formato do jogo para o player da extensão
    const gv = gravar ? { quadros: new Map(), golpes: [], idxGolpe: new Map(), pas: [], idxPas: new Map() } : null;
    const Q = (k) => {
      let q = gv.quadros.get(t);
      if (!q) { q = { t }; gv.quadros.set(t, q); }
      return (q[k] ??= []);
    };
    const sl = (u) => u.idx + 1;
    const gIdx = (g, tipo) => {
      const nome = g.basico ? 'Investida' : g.z ? `Z-Move ${tipo}` : /^\d+ [A-Z]+$/.test(g.nome) ? `Golpe ${g.pw}` : g.nome;
      const k = `${nome}|${tipo}|${g.pw}`;
      if (!gv.idxGolpe.has(k)) { gv.idxGolpe.set(k, gv.golpes.length); gv.golpes.push({ n: nome, t: tipo, pw: g.pw }); }
      return gv.idxGolpe.get(k);
    };
    const pIdx = (id) => {
      if (!gv.idxPas.has(id)) { gv.idxPas.set(id, gv.pas.length); gv.pas.push({ id, n: PAS.def[id]?.nome ?? id, t: PAS.def[id]?.tipo }); }
      return gv.idxPas.get(id);
    };
    const estado = (u, id, dur) => { if (gv) Q('st').push(sl(u), pIdx(id), dur); };
    // Z provável de quem nunca lutou: sorteado a cada partida simulada
    for (const u of todos) {
      if (!u.zIncerto || rnd() >= u.zIncerto.p) continue;
      const tz = u.zIncerto.tipos[Math.floor(rnd() * u.zIncerto.tipos.length)];
      u.golpes = [...u.golpes, { t: tz, pw: 1800, cd: u.zIncerto.cd, z: true, basico: false, nome: 'Z', cat: u.zIncerto.cat }];
      u.pronto = [...u.pronto, 0];
    }
    const ataqueDe = (u, g) => (g.basico ? u.Ab : g.cat && u.cpad && g.cat !== u.cpad ? u.Ao : u.A);
    const defesaDe = (u, g) => (g.basico || g.cat !== 's' ? (u.Df ?? u.D) : (u.Ds ?? u.D)); // HP para as porcentagens (o boneco do confronto tem HP infinito)
    // reforços do começo da luta
    for (const lado of [0, 1]) {
      const time = todos.filter((u) => u.lado === lado);
      const chuva = time.some((u) => u.pas === 'rain_dance') ? PAS.def.rain_dance : null;
      const dragoes = time.filter((u) => u.tipos.includes('DRAGON'));
      const intim = dragoes.length === 1 && dragoes[0].pas === 'intimidate' ? 1 + PAS.def.intimidate.dano : 1;
      const insetos = time.filter((u) => u.tipos.includes('BUG')).length;
      for (const u of time) {
        if (chuva && u.bstOk) { u.multDano *= 1 + chuva.dano; u.multRecarga *= 1 + chuva.recarga; }
        if (u.pas === 'swarm') { const sw = PAS.def.swarm; u.multDano *= 1 + Math.min(sw.teto, sw.dano + sw.porInseto * Math.max(0, insetos - 1)); }
        if (u.pas === 'iron_defense') u.defesa *= 1 + PAS.def.iron_defense.defesa;
        u.intim = intim;
      }
    }
    let t = t0;
    const vivos = (l) => todos.filter((u) => u.lado === l && u.hp > 0);
    // qual lado age primeiro nos passos ímpares (no jogo, o "lado 1" da partida);
    // sem saber, sorteia a cada partida simulada
    if (ladoImpar == null) ladoImpar = rnd() < 0.5 ? 0 : 1;
    const ordem = [...todos];
    const linha = [];
    const evs = [];
    let danoAte10 = 0;
    const dist = (a, b) => Math.max(Math.abs(a.pos.x - b.pos.x), Math.abs(a.pos.y - b.pos.y));
    // alvo: o mais perto (casas, contando diagonal); no empate fica no alvo
    // atual e, senão, vai no primeiro da equipe (regra vista nos replays)
    const maisPerto = (u, lista) => {
      let alvo = null;
      let d0 = Infinity;
      for (const e of lista) {
        if (e === u || e.hp <= 0) continue;
        const d = dist(u, e);
        if (d < d0 || (d === d0 && (AJUSTE.alvoFica ? (e === u.alvoAtual || (alvo !== u.alvoAtual && e.idx < alvo.idx)) : e.idx < alvo.idx))) { d0 = d; alvo = e; }
      }
      return alvo;
    };
    // passiva de ciclo: no empate o jogo sorteia (73 empates nos replays, nenhuma
    // regra fixa passou de 59%)
    const maisPertoSorteio = (u, lista) => {
      let d0 = Infinity;
      let emp = [];
      for (const e of lista) {
        if (e === u || e.hp <= 0) continue;
        const d = dist(u, e);
        if (d < d0) { d0 = d; emp = [e]; } else if (d === d0) emp.push(e);
      }
      return emp.length ? emp[Math.floor(rnd() * emp.length)] : null;
    };
    // para andar, no empate da distância o jogo vai em quem está mais perto em
    // linha reta (casas sem diagonal): 90% dos passos dos replays, contra 88%
    const maisPertoAndar = (u, lista) => {
      let alvo = null;
      let d0 = Infinity;
      let m0 = Infinity;
      for (const e of lista) {
        if (e === u || e.hp <= 0) continue;
        const d = dist(u, e);
        const m = Math.abs(u.pos.x - e.pos.x) + Math.abs(u.pos.y - e.pos.y);
        if (d < d0 || (d === d0 && (m < m0 || (m === m0 && e.idx < alvo.idx)))) { d0 = d; m0 = m; alvo = e; }
      }
      return alvo;
    };
    // casas ocupadas (um Pokémon por casa)
    const ocupada = (x, y) => todos.some((o) => o.hp > 0 && o.pos.x === x && o.pos.y === y);
    // anda uma casa por vez, sem diagonal, só nas casas do tabuleiro, contornando
    // quem está no caminho: menor caminho até uma casa livre de onde alcança o alvo
    // (vizinhos na ordem: primeiro o eixo com mais distância; empate, na vertical)
    // caminho do jogo (95% dos passos dos replays): distância de cada casa até
    // uma casa livre de onde alcança o alvo; anda para o vizinho mais perto,
    // olhando os vizinhos sempre na mesma ordem: cima, direita, baixo, esquerda
    const ORDEM_VIZ = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    function passoCampo(u, alvo) {
      const ocup = new Set(todos.filter((o) => o.hp > 0 && o !== u).map((o) => `${o.pos.x},${o.pos.y}`));
      const dist = new Map();
      const fila = [];
      const chao = NO_TABULEIRO;
      for (const k of chao) {
        if (ocup.has(k)) continue;
        const [x, y] = k.split(',').map(Number);
        if (Math.max(Math.abs(alvo.pos.x - x), Math.abs(alvo.pos.y - y)) <= u.alc) { dist.set(k, 0); fila.push([x, y]); }
      }
      for (let i = 0; i < fila.length; i++) {
        const [x, y] = fila[i];
        const d = dist.get(`${x},${y}`);
        for (const [mx, my] of ORDEM_VIZ) {
          const k = `${x + mx},${y + my}`;
          if (dist.has(k) || !chao.has(k) || ocup.has(k)) continue;
          dist.set(k, d + 1);
          fila.push([x + mx, y + my]);
        }
      }
      let melhor = null;
      let dm = Infinity;
      for (const [mx, my] of ORDEM_VIZ) {
        const k = `${u.pos.x + mx},${u.pos.y + my}`;
        const d = dist.get(k);
        if (d != null && d < dm) { dm = d; melhor = { x: u.pos.x + mx, y: u.pos.y + my }; }
      }
      if (!melhor && AJUSTE.fundo) {
        // sem caminho: vai para o primeiro vizinho livre, mesmo que para trás
        for (const [mx, my] of ORDEM_VIZ) {
          const k = `${u.pos.x + mx},${u.pos.y + my}`;
          if (NO_TABULEIRO_F.has(k) && !ocup.has(k)) { melhor = { x: u.pos.x + mx, y: u.pos.y + my }; break; }
        }
      }
      if (melhor) u.pos = melhor;
      else passoDireto(u, alvo);
    }
    function passoPara(u, alvo) {
      if (AJUSTE.caminho === 'campo') { passoCampo(u, alvo); return; }
      const dx = alvo.pos.x - u.pos.x;
      const dy = alvo.pos.y - u.pos.y;
      const dirs = Math.abs(dx) > Math.abs(dy)
        ? [[Math.sign(dx) || 1, 0], [0, Math.sign(dy) || 1], [0, -(Math.sign(dy) || 1)], [-(Math.sign(dx) || 1), 0]]
        : [[0, Math.sign(dy) || 1], [Math.sign(dx) || 1, 0], [-(Math.sign(dx) || 1), 0], [0, -(Math.sign(dy) || 1)]];
      const ocup = new Set(todos.filter((o) => o.hp > 0 && o !== u).map((o) => `${o.pos.x},${o.pos.y}`));
      const chave = (x, y) => `${x},${y}`;
      const visto = new Map([[chave(u.pos.x, u.pos.y), null]]);
      const fila = [[u.pos.x, u.pos.y]];
      while (fila.length) {
        const [x, y] = fila.shift();
        if ((x !== u.pos.x || y !== u.pos.y) && Math.max(Math.abs(alvo.pos.x - x), Math.abs(alvo.pos.y - y)) <= u.alc) {
          // volta até o primeiro passo
          let c = chave(x, y);
          while (visto.get(c) && visto.get(c) !== chave(u.pos.x, u.pos.y)) c = visto.get(c);
          const [px, py] = c.split(',').map(Number);
          u.pos = { x: px, y: py };
          return;
        }
        for (const [mx, my] of dirs) {
          const nx = x + mx;
          const ny = y + my;
          const k = chave(nx, ny);
          if (visto.has(k) || !NO_TABULEIRO.has(k) || ocup.has(k)) continue;
          visto.set(k, chave(x, y));
          fila.push([nx, ny]);
        }
      }
      passoDireto(u, alvo);
    }
    function passoDireto(u, alvo) {
      const dx = alvo.pos.x - u.pos.x;
      const dy = alvo.pos.y - u.pos.y;
      const opcoes = Math.abs(dx) > Math.abs(dy) ? [[Math.sign(dx), 0], [0, Math.sign(dy)]] : [[0, Math.sign(dy)], [Math.sign(dx), 0]];
      for (const [mx, my] of opcoes) {
        if (!mx && !my) continue;
        const x = u.pos.x + mx;
        const y = u.pos.y + my;
        if (NO_TABULEIRO.has(`${x},${y}`) && !ocupada(x, y)) { u.pos = { x, y }; return; }
      }
    }
    // dano direto de passiva: não passa por tipo, defesa nem reforço
    const danoPassiva = (dono, alvo, v, id = dono.pas) => {
      if (alvo.hp <= 0 || !(v > 0)) return;
      const util = Math.min(alvo.hp, v);
      if (gv) Q('pd').push(sl(dono), sl(alvo), pIdx(id), Math.round(util));
      alvo.hp -= util;
      alvo.recebido += util;
      dono.dano += util;
      dono.danoPas += util;
      if (alvo.hp <= 0) alvo.morreu = t;
    };
    const curar = (quem, u, v, id = quem.pas) => {
      if (u.hp <= 0) return 0;
      const c = Math.min(u.hpMax - u.hp, v);
      if (gv && c >= 1) Q('cu').push(sl(quem), sl(u), pIdx(id), Math.round(c));
      u.hp += c;
      quem.cura += c;
      return c;
    };
    // passiva de ciclo (no começo e a cada vez que usou todos os golpes)
    function soltarCiclo(u) {
      const p = PAS.def[u.pas];
      if (!p || u.hp <= 0) return;
      if (u.pas === 'recover') { u.recoverPronto = true; return; }
      if (p.gatilho !== 'ciclo') return;
      const inimigos = todos.filter((e) => e.lado !== u.lado && e.hp > 0);
      if (!inimigos.length) return;
      const alvo = AJUSTE.pasSorteio ? maisPertoSorteio(u, inimigos) : maisPerto(u, inimigos);
      if (gv) Q('pv').push(sl(u), pIdx(u.pas), sl(u.pas === 'dig' ? u : alvo));
      switch (u.pas) {
        case 'burn': case 'poison':
          alvo.dots = alvo.dots.filter((d) => !(d.dono === u && d.tipo === u.pas));
          alvo.dots.push({ tipo: u.pas, dono: u, porSeg: p.porSeg, ate: t + p.durMs });
          estado(alvo, u.pas, p.durMs);
          break;
        case 'leech_seed':
          alvo.dots = alvo.dots.filter((d) => !(d.dono === u && d.tipo === u.pas));
          alvo.dots.push({ tipo: u.pas, dono: u, porSeg: p.porSeg, ate: t + p.durMs, cura: 0, curaMax: p.curaMax * u.hpMax });
          estado(alvo, u.pas, p.durMs);
          break;
        case 'freeze': alvo.congeladoAte = Math.max(alvo.congeladoAte, t + p.durMs); estado(alvo, 'freeze', p.durMs); break;
        case 'paralyze':
          alvo.pronto = alvo.pronto.map((x) => Math.max(x, t) + p.atrasoMs);
          alvo.paraAte = t + p.durMs;
          estado(alvo, 'paralyze', p.durMs);
          break;
        case 'dig': u.dig = true; estado(u, 'dig', -1); break;
        case 'confusion': alvo.confuso = u; estado(alvo, 'confusion', -1); break;
        case 'fear': alvo.medoAte = Math.max(alvo.medoAte, t + p.durMs); estado(alvo, 'fear', p.durMs); break;
        case 'rock_smash': alvo.rsAte = t + p.durMs; estado(alvo, 'rock_smash', p.durMs); break;
        case 'whirlwind': {
          // para o fundo do lado dele, na mesma coluna
          alvo.pos = { x: Math.min(16, Math.max(13, alvo.pos.x)), y: alvo.lado === 0 ? 17 : 8 };
          danoPassiva(u, alvo, p.dano * ref(alvo));
          break;
        }
        case 'assurance': danoPassiva(u, alvo, p.dano * ref(alvo) + p.faltando * Math.max(0, ref(alvo) - alvo.hp)); break;
        case 'charm': {
          let longe = null;
          for (const e of inimigos) if (!longe || dist(u, e) > dist(u, longe)) longe = e;
          longe.pos = { x: Math.min(17, Math.max(12, longe.pos.x)), y: longe.lado === 0 ? 13 : 12 };
          danoPassiva(u, longe, p.dano * ref(longe));
          break;
        }
        default: break;
      }
    }
    if (gv) for (const u of todos) { u.gp = { ...u.pos }; u.gh = Math.round(u.hp); }
    // começo da luta: as de ciclo saem no segundo 0
    if (!t0) for (const u of todos) soltarCiclo(u);

    while (t < limite) {
      const v0 = vivos(0);
      const v1 = vivos(1);
      if (!v0.length || !v1.length) break;
      // dano por segundo (Burn, Poison, Leech Seed)
      for (const u of todos) {
        if (u.hp <= 0 || !u.dots.length) continue;
        u.dots = u.dots.filter((d) => d.ate > t);
        for (const d of u.dots) {
          const v = d.porSeg * ref(u) * (dt / 1000);
          const antes = u.hp;
          danoPassiva(d.dono, u, v, d.tipo);
          if (d.tipo === 'leech_seed' && d.dono.hp > 0 && d.cura < d.curaMax) d.cura += curar(d.dono, d.dono, Math.min(antes - u.hp, d.curaMax - d.cura), 'leech_seed');
        }
      }
      // ordem no passo (regra vista nos replays): os dois times intercalados pela
      // posição na equipe (1º de cada, 2º de cada…); na mesma posição, um lado
      // vai primeiro nos passos ímpares e o outro nos pares
      const impar = Math.round(t / dt) % 2 === 1;
      const primeiro = impar ? ladoImpar : 1 - ladoImpar;
      ordem.sort((a, b) => (a.pos0 - b.pos0) || ((a.lado === primeiro ? 0 : 1) - (b.lado === primeiro ? 0 : 1)));
      for (let i = 0; i < ordem.length; i++) {
        const u = ordem[i];
        if (u.hp <= 0) continue;
        // congelado ou com medo: as recargas param
        const parado = t < u.congeladoAte || t < u.medoAte;
        if (parado) {
          u.pronto = u.pronto.map((x) => (x > t ? x + dt : x));
          if (u.prox > t) u.prox += dt;
          if (t < u.medoAte) {
            // recua uma casa por vez, sem atacar
            u.andar += dt;
            if (u.andar >= passo) { u.andar = 0; u.pos = { x: u.pos.x, y: Math.max(8, Math.min(17, u.pos.y + (u.lado === 0 ? 1 : -1))) }; }
          }
          continue;
        }
        // quem é imune a todos os tipos dele não vira alvo
        const inimigos = (u.lado === 0 ? vivos(1) : vivos(0)).filter((e) => !u.tipos.length || u.tipos.some((tp) => efetividade(tp, e.tipos) > 0));
        const alvo = maisPerto(u, inimigos);
        if (!alvo) continue;
        u.alvoAtual = alvo;
        // o relógio do passo corre sempre (também enquanto ataca): quem volta a
        // andar depois de parar já sai no próximo passo (99,5% nos replays)
        if (AJUSTE.andarSempre) u.andar += dt;
        if (dist(u, alvo) > u.alc) {
          if (!AJUSTE.andarSempre) u.andar += dt;
          if (u.andar >= passo) {
            u.andar = 0;
            passoPara(u, AJUSTE.alvoAndar === 'manh' ? maisPertoAndar(u, inimigos) ?? alvo : alvo);
          }
          continue;
        }
        if (t < u.prox) continue;
        // usa o golpe pronto de maior dano esperado nesse alvo (poder × STAB ×
        // efetividade); a Investida só quando nenhum outro está pronto
        let g = null;
        let gi = -1;
        let melhor = -1;
        for (let j = 0; j < u.golpes.length; j++) {
          const x = u.golpes[j];
          if (u.pronto[j] > t) continue;
          if (x.basico) { if (!g) { g = x; gi = j; } continue; }
          // dano esperado (o jogo pesa poder, STAB, tipo e o ataque contra a defesa do alvo)
          // a efetividade pesa mais na escolha que no dano (ef^1,5: 95% das escolhas dos replays, contra 86%)
          const v = x.pw * efetividade(x.t, alvo.tipos) ** (AJUSTE.expEf ?? 1) * (u.tipos.includes(x.t) ? STAB : 1) * Math.exp(ataqueDe(u, x) - defesaDe(alvo, x));
          if (v > melhor && v > 0) { melhor = v; g = x; gi = j; }
        }
        // Investida: no primeiro tipo; se o alvo for imune a ele, no segundo
        if (g?.basico && efetividade(g.t, alvo.tipos) === 0 && u.tipos[1]) g = { ...g, t: u.tipos[1] };
        if (!g) { u.prox = t + 250; continue; }
        const paralisado = t < u.paraAte;
        u.pronto[gi] = t + g.cd * u.multRecarga * (paralisado ? 1 + PAS.def.paralyze.recarga : 1);
        u.prox = t + u.cadencia * (AJUSTE.ritmoFixo ? 1 : u.lento);
        if (!g.z && !g.basico) {
          u.usados.add(gi);
          if (u.usados.size >= u.elegiveis) { u.usados.clear(); soltarCiclo(u); }
        }
        if (u.primeiro == null) u.primeiro = t;
        if (paralisado && rnd() < PAS.def.paralyze.falha) { if (gv) Q('fl').push(sl(u), 0, 0); continue; } // falhou
        // confuso: o golpe (até 600, sem Z e sem Investida) vai no aliado mais perto
        let quem = alvo;
        let credito = u;
        if (u.confuso && !g.z && !g.basico && g.pw <= PODER_600) {
          const aliado = maisPerto(u, todos.filter((x) => x.lado === u.lado && x !== u && x.hp > 0)) ?? u;
          quem = aliado;
          credito = u.confuso;
          u.confuso = null;
          estado(u, 'confusion', 0);
        }
        // Dig desvia o próximo golpe de 600 (o Z-Move não)
        if (quem.dig && g.pw === PODER_600 && !g.z) { quem.dig = false; if (gv) { Q('ds').push(sl(u), sl(quem), 0); estado(quem, 'dig', 0); } continue; }
        const stab = u.tipos.includes(g.t) ? STAB : 1;
        let mult = u.multDano * quem.intim / (quem.defesa * (t < quem.rsAte ? 1 + PAS.def.rock_smash.defesa : 1));
        if (t < quem.congeladoAte && !g.z) mult *= 1 + PAS.def.freeze.danoRecebido;
        mult = Math.max(PAS.piso, mult);
        const dano = Math.exp(ataqueDe(u, g) - defesaDe(quem, g)) * g.pw * efetividade(g.t, quem.tipos) * stab * (0.85 + 0.15 * rnd()) * mult;
        const util = Math.min(quem.hp, dano);
        if (gv) {
          const ef = efetividade(g.t, quem.tipos);
          Q(quem === alvo ? 'a' : 'cf').push(sl(u), sl(quem), gIdx(g, g.t), Math.round(dano), Math.round(ef * 100), stab > 1 ? 1 : 0, ...(quem === alvo ? [] : [0]));
        }
        if (registrar) { linha.push([t, util, u.lado]); evs.push([t, g.pw, efetividade(g.t, quem.tipos)]); if (t <= 10000) danoAte10 += dano; }
        quem.hp -= util;
        quem.recebido += util;
        credito.dano += util;
        if (quem.hp <= 0) quem.morreu = t;
        if (gv && quem.hp <= 0) Q('e').push({ k: 'abate', as: sl(credito), ap: credito.n, a: credito.dono ?? '', g: credito.lado, p: quem.n, v: quem.dono ?? '' });
        // Rocky Helmet devolve parte do dano a quem bateu
        if (quem.pas === 'rocky_helmet' && quem !== u) danoPassiva(quem, u, PAS.def.rocky_helmet.devolve * dano);
      }
      // Recover: quando alguém (BST até 500) do time cai a 50%, cura o mais ferido
      for (const u of todos) {
        if (u.pas !== 'recover' || !u.recoverPronto || u.hp <= 0 || !u.bstOk) continue;
        const time = todos.filter((x) => x.lado === u.lado && x.hp > 0 && x.bstOk);
        const p = PAS.def.recover;
        if (!time.some((x) => x.hp / x.hpMax <= p.gatilhoHp)) continue;
        const ferido = time.reduce((a, b) => (b.hp / b.hpMax < a.hp / a.hpMax ? b : a));
        curar(u, ferido, p.cura * ferido.hpMax, 'recover');
        u.recoverPronto = false;
      }
      if (registrar) for (const u of todos) if (u.hpRef != null && u.caiuRef == null && u.recebido >= u.hpRef) u.caiuRef = t;
      if (gv) {
        // posição, HP e quem caiu nesse passo
        for (const u of todos) {
          if (!u.gp || u.gp.x !== u.pos.x || u.gp.y !== u.pos.y) { if (u.gp) Q('p').push(sl(u), u.pos.x, u.pos.y); u.gp = { ...u.pos }; }
          const h = Math.max(0, Math.round(u.hp));
          if (h !== u.gh) { if (u.gh != null) Q('h').push(sl(u), h); u.gh = h; }
          if (u.hp <= 0 && !u.gm) { u.gm = true; Q('m').push(sl(u)); }
        }
      }
      t += dt;
    }
    const hpPct = (l) => todos.filter((u) => u.lado === l).reduce((s, u) => s + Math.max(0, u.hp) / u.hpMax, 0);
    const v0 = vivos(0).length;
    const v1 = vivos(1).length;
    const venci = v1 === 0 && v0 > 0 ? 1 : v0 === 0 && v1 > 0 ? 0 : hpPct(0) >= hpPct(1) ? 1 : 0;
    let gravacao = null;
    if (gv) {
      const quadros = [...gv.quadros.values()].sort((a, b) => a.t - b.t);
      // a morte por passiva também gera o abate
      gravacao = { quadros, golpes: gv.golpes, pas: gv.pas, dur: t };
    }
    return { venci, t, todos, linha, danoAte10, ev: evs, gravacao };
  }

  function rngSemente(seed) {
    let s = seed >>> 0 || 1;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  // ladoImpar: qual lado (0 = meu, 1 = dele) age primeiro nos passos ímpares;
  // numa partida já jogada é o "lado 1" do replay; para uma futura, sorteado
  // meuLado: em que metade do campo o seu time fica (0 = embaixo, 1 = em cima,
  // como no replay). O andar e a ordem de ação não são simétricos, então numa
  // partida futura (lado desconhecido) metade das rodadas sai de cada lado.
  function simular(meusFontes, delesFontes, cal, cat, { vezes = 200, semente = 7, ladoImpar = null, meuLado = AJUSTE.ladoReal ? null : 0 } = {}) {
    const meu = meusFontes.map((f) => montar(f, 0, cal, cat));
    const deles = delesFontes.map((f) => montar(f, 1, cal, cat));
    // o mesmo time na outra metade do campo
    const virado = AJUSTE.ladoReal && meuLado !== 0 ? [deles.map((u) => ({ ...u, lado: 0 })), meu.map((u) => ({ ...u, lado: 1 }))] : null;
    const rnd = rngSemente(semente);
    const PAS = passivasDe(cat);
    let vit = 0;
    const tempo = [];
    const porUnidade = [...meu, ...deles].map(() => ({ dano: 0, vivo: 0, recebido: 0, danoPas: 0, cura: 0 }));
    for (let i = 0; i < vezes; i++) {
      const lado = meuLado ?? (i % 2);
      let r;
      if (lado === 1 && virado) {
        r = rodada(virado[0], virado[1], rnd, { PAS, ladoImpar: AJUSTE.ladoReal ? 1 : ladoImpar });
        r = { ...r, venci: 1 - r.venci, todos: [...r.todos.slice(deles.length), ...r.todos.slice(0, deles.length)] };
      } else {
        r = rodada(meu, deles, rnd, { PAS, ladoImpar: AJUSTE.ladoReal ? 1 : ladoImpar });
      }
      vit += r.venci;
      tempo.push(r.t);
      r.todos.forEach((u, j) => {
        porUnidade[j].dano += u.dano;
        porUnidade[j].recebido += u.recebido;
        porUnidade[j].danoPas += u.danoPas;
        porUnidade[j].cura += u.cura;
        if (u.hp > 0) porUnidade[j].vivo++;
      });
    }
    const unidades = [...meu, ...deles].map((u, j) => ({
      ...u, danoMedio: porUnidade[j].dano / vezes, vivoPct: porUnidade[j].vivo / vezes, recebidoMedio: porUnidade[j].recebido / vezes,
      danoPasMedio: porUnidade[j].danoPas / vezes, curaMedia: porUnidade[j].cura / vezes,
      passiva: u.pas ? { id: u.pas, ...PAS.def[u.pas] } : null,
    }));
    return { chance: vit / vezes, tempoMedio: media(tempo), unidades, meu: unidades.filter((u) => u.lado === 0), deles: unidades.filter((u) => u.lado === 1) };
  }

  // uma partida simulada, gravada no formato do replay do jogo
  function gravarPartida(meusFontes, delesFontes, cal, cat, { semente = Date.now() % 1e9, nomes = ['Você', 'Adversário'] } = {}) {
    const meu = meusFontes.map((f) => ({ ...montar(f, 0, cal, cat), dono: nomes[0] }));
    const deles = delesFontes.map((f) => ({ ...montar(f, 1, cal, cat), dono: nomes[1] }));
    const r = rodada(meu, deles, rngSemente(semente), { gravar: true, PAS: passivasDe(cat) });
    const g = r.gravacao;
    const atores = r.todos.map((u) => ({ s: u.idx + 1, g: u.lado, n: u.n, nv: u.nv, mhp: Math.round(u.hpMax), hp: Math.round(u.hpMax), dono: u.dono, e: u.speciesId ?? undefined, sh: u.sh ? 1 : 0, ms: AJUSTE.passo, alc: u.alc, cs: u.cs, pas: u.pas ?? undefined }));
    const inicio = [];
    for (const u of r.todos) { const p = posDaCasa(u.cs, u.lado); inicio.push(u.idx + 1, p.x, p.y); }
    // treinadores atrás de cada lado
    atores.push({ s: 101, g: 0, n: nomes[0], tr: 1, ms: 290 }, { s: 102, g: 1, n: nomes[1], tr: 1, ms: 290 });
    inicio.push(101, 15, 18, 102, 14, 7);
    return {
      venci: r.venci,
      replay: { v: 1, tabuleiro: 1, passoMs: AJUSTE.dt, dur: g.dur + 1000, atores, inicio, golpes: g.golpes, pas: g.pas, quadros: g.quadros },
    };
  }

  // dano de um golpe "típico" de a em b e quantos acertos para derrubar
  // a contra b sozinhos: dano nos primeiros 10 s (rajada inicial) e em quanto tempo derruba
  // (o outro vira um boneco que não morre e quase não bate; conta passivas)
  function confronto(a, b, cat = null) {
    const r = rodada([{ ...a, cs: 2, lado: 0 }], [{ ...b, cs: 2, lado: 1, hpMax: Infinity, hpRef: b.hpMax, A: -50, Ab: -50, Ao: -50 }], rngSemente(3), { limite: 90000, registrar: true, ruido: 0, PAS: passivasDe(cat) });
    const caiu = r.todos[1].caiuRef;
    return { dano30: r.todos[1].recebido, dano10: r.danoAte10 ?? 0, segundos: caiu != null ? caiu / 1000 : null };
  }

  // time de um lado de uma partida salva, no formato de "fonte"
  // zDaPartida: o Z que cada um usou nessa partida (o seu time você conhece; o
  // Z de hoje pode não ser o daquela partida)
  function timeDaPartida(p, lado, { zDaPartida = false } = {}) {
    const z = new Map();
    if (zDaPartida) for (let i = 0; i + 6 < (p.hits?.length ?? 0); i += 7) { const g = p.golpes?.[p.hits[i + 2]]; if (g && g[2] >= 1800) z.set(p.hits[i], g[1]); }
    return p.units.filter((u) => u.g === lado).map((u) => ({ n: u.n, nv: u.nv, cs: u.cs, mhp: u.mhp, alc: u.alc, pid: u.pid, sh: u.sh ? 1 : 0, pas: u.pas ?? null, ...(zDaPartida ? { tmElemental: z.get(u.s) ?? null } : {}) }));
  }

  // acerto do simulador nas partidas já jogadas (cada uma prevista sem ela na calibração)
  // acerto do simulador nas partidas já jogadas: em 10 grupos, cada grupo é
  // previsto com a calibração feita sem ele (nenhuma partida "cola" a resposta)
  function medirAcerto(partidas, cat, { vezes = 100, grupos = 10, maximo = Infinity } = {}) {
    // com muitas partidas, mede nas mais recentes (a calibração usa todas as outras)
    const lista = partidas.filter((p) => p.meuG != null && (p.resultado === 'vitoria' || p.resultado === 'derrota'))
      .sort((a, b) => (Date.parse(a.quando) || 0) - (Date.parse(b.quando) || 0)).slice(-maximo);
    const K = Math.min(grupos, lista.length);
    let certo = 0;
    let brier = 0;
    const pares = [];
    for (let f = 0; f < K; f++) {
      const teste = lista.filter((_, j) => j % K === f);
      const ids = new Set(teste.map((p) => p.id));
      const cal = calibrar(partidas.filter((p) => !ids.has(p.id)), { cat });
      for (const p of teste) {
        const r = simular(timeDaPartida(p, p.meuG, { zDaPartida: true }), timeDaPartida(p, 1 - p.meuG), cal, cat, { vezes, semente: 11, ladoImpar: p.meuG === 1 ? 0 : 1, meuLado: p.meuG });
        const real = p.resultado === 'vitoria' ? 1 : 0;
        if ((r.chance >= 0.5 ? 1 : 0) === real) certo++;
        brier += (r.chance - real) ** 2;
        pares.push([r.chance, real, p.id]);
      }
    }
    return { partidas: lista.length, certo, acerto: lista.length ? certo / lista.length : null, brier: lista.length ? brier / lista.length : null, pares };
  }

  // ---------- guardar a calibração (pré-cálculo) e abrir de novo
  // Map e Set viram objetos marcados; campos internos (começando com _) ficam
  // de fora, menos a escala dos stats reais.
  function paraGuardar(cal) {
    const conv = (v) => {
      if (v instanceof Map) return { __m: [...v].map(([k, x]) => [k, conv(x)]) };
      if (v instanceof Set) return { __s: [...v] };
      if (Array.isArray(v)) return v.map(conv);
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, conv(x)]));
      return v;
    };
    const base = Object.fromEntries(Object.entries(cal).filter(([k]) => !k.startsWith('_') || k === '_escalaReal'));
    return conv(base);
  }
  function deGuardado(obj) {
    const conv = (v) => {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if (v.__m) return new Map(v.__m.map(([k, x]) => [k, conv(x)]));
        if (v.__s) return new Set(v.__s);
        return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, conv(x)]));
      }
      if (Array.isArray(v)) return v.map(conv);
      return v;
    };
    return conv(obj);
  }
  // correção da chance pelo histórico (encolhimento k e viés a), pelo menor Brier
  function ajustarCorrecao(pares) {
    const lg = (p) => { const q = Math.min(0.98, Math.max(0.02, p)); return Math.log(q / (1 - q)); };
    let melhor = { k: 0.8, a: 0, b: Infinity };
    const comVies = pares.length >= 40; // com poucas partidas, só o encolhimento
    for (let k = 0.1; k <= 1.51; k += 0.05) {
      for (let a = comVies ? -0.6 : 0; a <= (comVies ? 0.61 : 0); a += 0.05) {
        const b = pares.reduce((s, [p, y]) => s + (1 / (1 + Math.exp(-(a + k * lg(p)))) - y) ** 2, 0) / Math.max(1, pares.length);
        if (b < melhor.b) melhor = { k, a, b };
      }
    }
    return melhor;
  }
  // versão do modelo: muda quando a calibração guardada deixa de servir
  const VERSAO = 15;

  return { VERSAO, gravarPartida, paraGuardar, deGuardado, ajustarCorrecao, calibrar, montar, simular, confronto, timeDaPartida, medirAcerto, efetividade, posDaCasa, definirEscalaReal, chaveUnidade, passivasDe, passivaDe, _rodada: rodada, _AJUSTE: AJUSTE, _reforcos: reforcosDaPartida, _rngSemente: rngSemente };
})();
if (typeof module !== 'undefined') module.exports = PkhSim;
