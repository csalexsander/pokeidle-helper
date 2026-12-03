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
  function efetividade(atq, tipos) {
    let v = 1;
    for (const d of [...new Set(tipos ?? [])]) v *= atq === d ? (DIAGONAL[atq] ?? 1) : (TABELA[atq]?.[d] ?? 1);
    return v;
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
  const posDaCasa = (cs, lado) => {
    const c = CASAS[cs] ?? CASAS[0];
    return lado === 0 ? { x: c.x, y: c.y } : { x: 29 - c.x, y: 25 - c.y };
  };

  const chaveUnidade = (n, nv) => `${n}|${nv}`;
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
    for (const p of partidas) {
      if (!p?.units || p.id === excluir) continue;
      const porSlot = new Map(p.units.map((u) => [u.s, u]));
      const reforco = reforcosDaPartida(p.units, PAS, cat);
      for (const u0 of p.units) if (u0.pas) pasPorEspecie.set(u0.n, u0.pas);
      const primeiro = new Map();
      const ultimoT = new Map();
      for (let i = 0; i + 6 < p.hits.length; i += 7) {
        const [de, para, gi, ef100, stab, dano, t] = p.hits.slice(i, i + 7);
        const a = porSlot.get(de);
        const d = porSlot.get(para);
        const g = p.golpes?.[gi];
        if (!a || !d || !g || !(g[2] > 0)) continue;
        const ka = chaveUnidade(a.n, a.nv);
        const kd = chaveUnidade(d.n, d.nv);
        const mult = Math.max(PAS.piso, (reforco.ataque.get(de) ?? 1) * (reforco.recebe.get(para) ?? 1));
        obs.push([ka, kd, Math.log(dano / (g[2] * (ef100 / 100) * (stab ? STAB : 1) * mult))]);
        if (!primeiro.has(de)) primeiro.set(de, t);
        const u = unidades.get(ka) ?? novaUnidade(a);
        // intervalo entre ataques (cadência): 750 ms, 1000 ms…
        const ult = ultimoT.get(de);
        if (ult != null && t > ult) { const dif = t - ult; if (dif <= 1500) u.intervalos.set(dif, (u.intervalos.get(dif) ?? 0) + 1); }
        if (ult !== t) ultimoT.set(de, t);
        const kg = `${g[1]}|${g[2]}`;
        u.golpes.set(kg, (u.golpes.get(kg) ?? 0) + 1);
        unidades.set(ka, u);
      }
      for (const u0 of p.units) {
        const k = chaveUnidade(u0.n, u0.nv);
        const u = unidades.get(k) ?? novaUnidade(u0);
        u.mhp.push(u0.mhp);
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
      return { n: u.n, nv: u.nv, mhp: [], alc: u.alc ?? 1, ms: u.ms ?? 260, atq: 0, vivo: 0, golpes: new Map(), chegada: [], intervalos: new Map() };
    }

    // ataque (A) e defesa (D) por alternância, com um puxão para a média
    // (quem aparece pouco não fica com número exagerado)
    const A = new Map();
    const D = new Map();
    const media0 = media(obs.map((o) => o[2])) ?? 0;
    for (const [ka, kd] of obs) { A.set(ka, media0); D.set(kd, 0); }
    const PESO = 3;
    for (let it = 0; it < 25; it++) {
      const somaA = new Map();
      for (const [ka, kd, y] of obs) {
        const s = somaA.get(ka) ?? [0, 0];
        s[0] += y + (D.get(kd) ?? 0);
        s[1]++;
        somaA.set(ka, s);
      }
      for (const [k, [s, n]] of somaA) A.set(k, (s + PESO * media0) / (n + PESO));
      const somaD = new Map();
      for (const [ka, kd, y] of obs) {
        const s = somaD.get(kd) ?? [0, 0];
        s[0] += (A.get(ka) ?? media0) - y;
        s[1]++;
        somaD.set(kd, s);
      }
      for (const [k, [s, n]] of somaD) D.set(k, s / (n + PESO));
      const mD = media([...D.values()]) ?? 0;
      for (const k of D.keys()) D.set(k, D.get(k) - mD);
      for (const k of A.keys()) A.set(k, A.get(k) - mD);
    }

    // por espécie (para níveis que não apareceram): média ajustada pelo nível
    const porEspecie = new Map();
    for (const [k, u] of unidades) {
      const e = porEspecie.get(u.n) ?? { n: u.n, itens: [], golpes: new Map(), atq: 0, vivo: 0, alc: u.alc, ms: u.ms, mhpPorNv: [], intervalos: new Map() };
      e.itens.push({ nv: u.nv, A: A.get(k), D: D.get(k) });
      for (const [i, c] of u.intervalos) e.intervalos.set(i, (e.intervalos.get(i) ?? 0) + c);
      for (const [g, c] of u.golpes) e.golpes.set(g, (e.golpes.get(g) ?? 0) + c);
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
    for (const e of porEspecie.values()) {
      const top = [...e.intervalos].sort((a, b) => b[1] - a[1])[0];
      e.cadencia = top && top[1] >= 5 ? top[0] : null;
    }
    for (const [n, pas] of pasPorEspecie) if (porEspecie.has(n)) porEspecie.get(n).pas = pas;
    return { A, D, unidades, porEspecie, media0, ritmoGeral, chegadaGeral, nObs: obs.length, pasPorEspecie };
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
    let A = cal.A.get(k);
    let D = cal.D.get(k);
    let origem = 'replays';
    // Pokémon com stats reais (coleção/ficha) que não lutou nesse nível:
    // usa os stats, na escala medida com os seus Pokémon que aparecem nos replays
    if ((A == null || D == null || fonte.forcarStats) && fonte.stats && cal._escalaReal) {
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
      if (D == null && ref.D != null) D = ref.D + f;
      origem = 'espécie';
    }
    if ((A == null || D == null) && (fonte.stats || ce?.b)) {
      const est = estimarPorStats(fonte, ce, cal, cat);
      if (A == null) A = est.A;
      if (D == null) D = est.D;
      origem = fonte.stats ? 'stats' : 'catálogo';
    }
    if (A == null) A = cal.media0;
    if (D == null) D = 0;
    // HP
    // HP de combate = HP do stat × 12 (regra do jogo)
    let hp = fonte.mhp ?? (fonte.stats?.hp ? fonte.stats.hp * 12 : null) ?? (u ? media(u.mhp) : null);
    if (hp == null && esp?.mhpPorNv.length) hp = (media(esp.mhpPorNv) ?? 30) * fonte.nv;
    if (hp == null && ce?.b) hp = estimarStats(ce, fonte.nv).hp * 12;
    hp = Math.max(1, hp ?? 1000);
    // golpes e ritmo
    let golpes = [];
    let ritmo = null;
    const fonteGolpes = u?.golpes?.size ? u.golpes : esp?.golpes;
    if (fonteGolpes?.size) {
      golpes = [...fonteGolpes].map(([g, c]) => { const [t, pw] = g.split('|'); return { t, pw: Number(pw), w: c }; });
    }
    if (u && u.vivo > 5) ritmo = u.atq / u.vivo;
    else if (esp && esp.vivo > 5) ritmo = esp.atq / esp.vivo;
    if (!golpes.length || ritmo == null) {
      const g = golpesDoCatalogo(ce, fonte);
      if (!golpes.length) golpes = g.golpes;
      if (ritmo == null) ritmo = g.ritmo != null ? Math.min(cal.ritmoGeral * 1.5, Math.max(cal.ritmoGeral * 0.5, g.ritmo)) : cal.ritmoGeral;
    }
    // golpes distintos (tipo + poder), cada um com o seu cooldown; todos
    // começam prontos (por isso as partidas abrem com uma rajada)
    const vistos = new Map();
    for (const g of golpes) {
      const k = `${g.t}|${g.pw}`;
      if (!vistos.has(k)) vistos.set(k, { t: g.t, pw: g.pw, cd: g.pw <= 30 ? 2000 : cooldownDoPoder(g.pw) });
    }
    if (fonte.tmElemental && ![...vistos.values()].some((g) => g.pw >= 1800)) vistos.set('Z', { t: fonte.tmElemental, pw: 1800, cd: 60000 });
    if (![...vistos.values()].some((g) => g.pw <= 30)) vistos.set('basico', { t: tipos[0] ?? 'NORMAL', pw: 30, cd: 2000 });
    // golpe de 600 de mega: cooldown de 30 s
    if (/\b(mega|primal)\b/i.test(fonte.n)) for (const g of vistos.values()) if (g.pw === 600 && g.t === tipos[0]) g.cd = 30000;
    golpes = [...vistos.values()];
    for (const g of golpes) { g.z = g.pw >= 1800; g.basico = g === vistos.get('basico'); }
    // passiva: a do replay, senão a lista do jogo pela espécie
    const PAS = passivasDe(cat);
    const pas = passivaId(fonte, cal, cat);
    const bst = bstDe(ce);
    const bstOk = bst != null ? bst <= PAS.bstMax : !!pas && !/\bmega\b/i.test(fonte.n);
    return {
      lado, n: fonte.n, nv: fonte.nv, cs: fonte.cs ?? 0, tipos, A, D, hpMax: hp, alc: fonte.alc ?? u?.alc ?? esp?.alc ?? alcanceDaEspecie(ce) ?? 1,
      pas: pas || null, bstOk,
      ms: u?.ms ?? esp?.ms ?? 260, ritmo: Math.max(0.05, ritmo), golpes, origem,
      // cadência: espécie vista nos replays usa a dela; senão, pelo Speed base (rápido = 750 ms)
      cadencia: esp?.cadencia ?? ((ce?.b?.[5] ?? 80) >= 90 ? 750 : 1000),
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
        if (!c?.b || !cal.A.has(k) || !cal.D.has(k)) continue;
        const e = estimarStats(c, u.nv);
        da.push(cal.A.get(k) - Math.log(((2 * u.nv) / 5 + 2) * Math.max(e.atk, e.spAtk) / 50));
        dd.push(cal.D.get(k) - Math.log((e.def + e.spDef) / 2));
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
      if (!stats || !cal.A.has(k) || !cal.D.has(k)) continue;
      const e = porStats({ nv }, stats, { a: 0, d: 0 });
      da.push(cal.A.get(k) - e.A);
      dd.push(cal.D.get(k) - e.D);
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
      return { t: g[2], pw: g[1], w: 1 / cd };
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
  const RUIDO = 0.14;
  function gauss(rnd) { return Math.sqrt(-2 * Math.log(Math.max(1e-9, rnd()))) * Math.cos(2 * Math.PI * rnd()); }
  function rodada(meu, deles, rnd, { limite = 180000, registrar = false, ruido = RUIDO, PAS = passivasDe(null) } = {}) {
    const todos = [...meu, ...deles].map((u) => ({
      ...u, hp: u.hpMax,
      A: u.A + (ruido ? gauss(rnd) * ruido : 0),
      D: u.D + (ruido ? gauss(rnd) * ruido : 0),
      lento: ruido ? Math.exp(gauss(rnd) * ruido * 0.5) : 1, pos: posDaCasa(u.cs, u.lado), prox: 0, dano: 0, danoPas: 0, cura: 0, recebido: 0, morreu: null, andar: 0,
      pronto: u.golpes.map(() => 0),
      usados: new Set(), elegiveis: u.golpes.filter((g) => !g.z && !g.basico).length,
      // estados
      multDano: 1, multRecarga: 1, defesa: 1, intim: 1,
      congeladoAte: -1, medoAte: -1, paraAte: -1, rsAte: -1, dig: false, confuso: null, dots: [], recoverPronto: true,
    }));
    const ref = (u) => u.hpRef ?? u.hpMax; // HP para as porcentagens (o boneco do confronto tem HP infinito)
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
    const dt = 100;
    let t = 0;
    const vivos = (l) => todos.filter((u) => u.lado === l && u.hp > 0);
    const linha = [];
    let danoAte10 = 0;
    const dist = (a, b) => Math.max(Math.abs(a.pos.x - b.pos.x), Math.abs(a.pos.y - b.pos.y));
    const maisPerto = (u, lista) => {
      let alvo = null;
      let d0 = Infinity;
      for (const e of lista) {
        if (e === u || e.hp <= 0) continue;
        const d = dist(u, e);
        if (d < d0 || (d === d0 && e.hp < alvo.hp)) { d0 = d; alvo = e; }
      }
      return alvo;
    };
    // dano direto de passiva: não passa por tipo, defesa nem reforço
    const danoPassiva = (dono, alvo, v) => {
      if (alvo.hp <= 0 || !(v > 0)) return;
      const util = Math.min(alvo.hp, v);
      alvo.hp -= util;
      alvo.recebido += util;
      dono.dano += util;
      dono.danoPas += util;
      if (alvo.hp <= 0) alvo.morreu = t;
    };
    const curar = (quem, u, v) => {
      if (u.hp <= 0) return 0;
      const c = Math.min(u.hpMax - u.hp, v);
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
      const alvo = maisPerto(u, inimigos);
      switch (u.pas) {
        case 'burn': case 'poison':
          alvo.dots = alvo.dots.filter((d) => !(d.dono === u && d.tipo === u.pas));
          alvo.dots.push({ tipo: u.pas, dono: u, porSeg: p.porSeg, ate: t + p.durMs });
          break;
        case 'leech_seed':
          alvo.dots = alvo.dots.filter((d) => !(d.dono === u && d.tipo === u.pas));
          alvo.dots.push({ tipo: u.pas, dono: u, porSeg: p.porSeg, ate: t + p.durMs, cura: 0, curaMax: p.curaMax * u.hpMax });
          break;
        case 'freeze': alvo.congeladoAte = Math.max(alvo.congeladoAte, t + p.durMs); break;
        case 'paralyze':
          alvo.pronto = alvo.pronto.map((x) => Math.max(x, t) + p.atrasoMs);
          alvo.paraAte = t + p.durMs;
          break;
        case 'dig': u.dig = true; break;
        case 'confusion': alvo.confuso = u; break;
        case 'fear': alvo.medoAte = Math.max(alvo.medoAte, t + p.durMs); break;
        case 'rock_smash': alvo.rsAte = t + p.durMs; break;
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
    // começo da luta: as de ciclo saem no segundo 0
    for (const u of todos) soltarCiclo(u);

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
          danoPassiva(d.dono, u, v);
          if (d.tipo === 'leech_seed' && d.dono.hp > 0 && d.cura < d.curaMax) d.cura += curar(d.dono, d.dono, Math.min(antes - u.hp, d.curaMax - d.cura));
        }
      }
      for (let i = 0; i < todos.length; i++) {
        const u = todos[i];
        if (u.hp <= 0) continue;
        // congelado ou com medo: as recargas param
        const parado = t < u.congeladoAte || t < u.medoAte;
        if (parado) {
          u.pronto = u.pronto.map((x) => (x > t ? x + dt : x));
          if (u.prox > t) u.prox += dt;
          if (t < u.medoAte) {
            // recua uma casa por vez, sem atacar
            u.andar += dt;
            if (u.andar >= u.ms) { u.andar = 0; u.pos = { x: u.pos.x, y: Math.max(8, Math.min(17, u.pos.y + (u.lado === 0 ? 1 : -1))) }; }
          }
          continue;
        }
        const inimigos = u.lado === 0 ? vivos(1) : vivos(0);
        const alvo = maisPerto(u, inimigos);
        if (!alvo) continue;
        if (dist(u, alvo) > u.alc) {
          u.andar += dt;
          if (u.andar >= u.ms) {
            u.andar = 0;
            u.pos = { x: u.pos.x + Math.sign(alvo.pos.x - u.pos.x), y: u.pos.y + Math.sign(alvo.pos.y - u.pos.y) };
          }
          continue;
        }
        if (t < u.prox) continue;
        // usa o golpe pronto que mais dói nesse alvo
        let g = null;
        let gi = -1;
        let melhor = -1;
        u.golpes.forEach((x, j) => {
          if (u.pronto[j] > t) return;
          const v = x.pw * efetividade(x.t, alvo.tipos) * (u.tipos.includes(x.t) ? STAB : 1);
          if (v > melhor) { melhor = v; g = x; gi = j; }
        });
        if (!g) { u.prox = t + 250; continue; }
        const paralisado = t < u.paraAte;
        u.pronto[gi] = t + g.cd * u.multRecarga * (paralisado ? 1 + PAS.def.paralyze.recarga : 1);
        u.prox = t + u.cadencia * u.lento;
        if (!g.z && !g.basico) {
          u.usados.add(gi);
          if (u.usados.size >= u.elegiveis) { u.usados.clear(); soltarCiclo(u); }
        }
        if (paralisado && rnd() < PAS.def.paralyze.falha) continue; // falhou
        // confuso: o golpe (até 600, sem Z e sem Investida) vai no aliado mais perto
        let quem = alvo;
        let credito = u;
        if (u.confuso && !g.z && !g.basico && g.pw <= PODER_600) {
          const aliado = maisPerto(u, todos.filter((x) => x.lado === u.lado && x !== u && x.hp > 0)) ?? u;
          quem = aliado;
          credito = u.confuso;
          u.confuso = null;
        }
        // Dig desvia o próximo golpe de 600 (o Z-Move não)
        if (quem.dig && g.pw === PODER_600 && !g.z) { quem.dig = false; continue; }
        const stab = u.tipos.includes(g.t) ? STAB : 1;
        let mult = u.multDano * quem.intim / (quem.defesa * (t < quem.rsAte ? 1 + PAS.def.rock_smash.defesa : 1));
        if (t < quem.congeladoAte && !g.z) mult *= 1 + PAS.def.freeze.danoRecebido;
        mult = Math.max(PAS.piso, mult);
        const dano = Math.exp(u.A - quem.D) * g.pw * efetividade(g.t, quem.tipos) * stab * (0.85 + 0.15 * rnd()) * mult;
        const util = Math.min(quem.hp, dano);
        if (registrar) { linha.push([t, dano]); if (t <= 10000) danoAte10 += dano; }
        quem.hp -= util;
        quem.recebido += util;
        credito.dano += util;
        if (quem.hp <= 0) quem.morreu = t;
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
        curar(u, ferido, p.cura * ferido.hpMax);
        u.recoverPronto = false;
      }
      if (registrar) for (const u of todos) if (u.hpRef != null && u.caiuRef == null && u.recebido >= u.hpRef) u.caiuRef = t;
      t += dt;
    }
    const hpPct = (l) => todos.filter((u) => u.lado === l).reduce((s, u) => s + Math.max(0, u.hp) / u.hpMax, 0);
    const v0 = vivos(0).length;
    const v1 = vivos(1).length;
    const venci = v1 === 0 && v0 > 0 ? 1 : v0 === 0 && v1 > 0 ? 0 : hpPct(0) >= hpPct(1) ? 1 : 0;
    return { venci, t, todos, linha, danoAte10 };
  }

  function rngSemente(seed) {
    let s = seed >>> 0 || 1;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  function simular(meusFontes, delesFontes, cal, cat, { vezes = 200, semente = 7 } = {}) {
    const meu = meusFontes.map((f) => montar(f, 0, cal, cat));
    const deles = delesFontes.map((f) => montar(f, 1, cal, cat));
    const rnd = rngSemente(semente);
    const PAS = passivasDe(cat);
    let vit = 0;
    const tempo = [];
    const porUnidade = [...meu, ...deles].map(() => ({ dano: 0, vivo: 0, recebido: 0, danoPas: 0, cura: 0 }));
    for (let i = 0; i < vezes; i++) {
      const r = rodada(meu, deles, rnd, { PAS });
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

  // dano de um golpe "típico" de a em b e quantos acertos para derrubar
  // a contra b sozinhos: dano nos primeiros 10 s (rajada inicial) e em quanto tempo derruba
  // (o outro vira um boneco que não morre e quase não bate; conta passivas)
  function confronto(a, b, cat = null) {
    const r = rodada([{ ...a, cs: 2, lado: 0 }], [{ ...b, cs: 2, lado: 1, hpMax: Infinity, hpRef: b.hpMax, A: -50 }], rngSemente(3), { limite: 90000, registrar: true, ruido: 0, PAS: passivasDe(cat) });
    const caiu = r.todos[1].caiuRef;
    return { dano30: r.todos[1].recebido, dano10: r.danoAte10 ?? 0, segundos: caiu != null ? caiu / 1000 : null };
  }

  // time de um lado de uma partida salva, no formato de "fonte"
  function timeDaPartida(p, lado) {
    return p.units.filter((u) => u.g === lado).map((u) => ({ n: u.n, nv: u.nv, cs: u.cs, mhp: u.mhp, alc: u.alc, pid: u.pid, pas: u.pas ?? null }));
  }

  // acerto do simulador nas partidas já jogadas (cada uma prevista sem ela na calibração)
  function medirAcerto(partidas, cat, { maximo = 60, vezes = 60 } = {}) {
    const lista = partidas.filter((p) => p.meuG != null && (p.resultado === 'vitoria' || p.resultado === 'derrota')).slice(-maximo);
    let certo = 0;
    let brier = 0;
    const pares = [];
    for (const p of lista) {
      const cal = calibrar(partidas, { excluir: p.id, cat });
      const r = simular(timeDaPartida(p, p.meuG), timeDaPartida(p, 1 - p.meuG), cal, cat, { vezes, semente: 11 });
      const real = p.resultado === 'vitoria' ? 1 : 0;
      if ((r.chance >= 0.5 ? 1 : 0) === real) certo++;
      brier += (r.chance - real) ** 2;
      pares.push([r.chance, real, p.id]);
    }
    return { partidas: lista.length, certo, acerto: lista.length ? certo / lista.length : null, brier: lista.length ? brier / lista.length : null, pares };
  }

  return { calibrar, montar, simular, confronto, timeDaPartida, medirAcerto, efetividade, posDaCasa, definirEscalaReal, chaveUnidade, passivasDe, passivaDe };
})();
if (typeof module !== 'undefined') module.exports = PkhSim;
