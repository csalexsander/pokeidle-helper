/* exported pkhQuando, pkhPksDoLado, pkhFormacoes, pkhTabuleiroHtml, PKH_CASAS */
// Pedaços usados por mais de uma página (perfil, formações).

const pkhQuando = (m) => Date.parse(m.criadoEm ?? m.salvoEm) || 0;

// Pokémon de um lado do índice (formato novo com sprite/casa, ou o texto antigo)
const pkhPksDoLado = (l) => l?.pks ?? (l?.pokemons ?? []).map((t) => ({ n: String(t).replace(/\s+Nv\s+[\d.,]+$/i, '').trim() }));

// Casas do tabuleiro de PvP de um lado: 5 fileiras (6, 8, 8, 4, 4 casas),
// a 0 é a da frente. "col" é a coluna numa grade de 8 (cx 11..18 no jogo).
const PKH_CASAS = [];
[[12, 17], [11, 18], [11, 18], [13, 16], [13, 16]].forEach(([de, ate], fileira) => {
  for (let cx = de; cx <= ate; cx++) PKH_CASAS.push({ fileira, col: cx - 11 });
});

// Formação = mesmo time nas mesmas casas. Soma partidas, V/D e pontos.
function pkhFormacoes(lista) {
  const mapa = new Map();
  for (const m of lista) {
    if (m.meuG == null) continue;
    const time = pkhPksDoLado(m.lados?.[m.meuG]).filter((p) => p.cs != null);
    if (!time.length) continue;
    const chave = time.map((p) => `${p.cs}:${p.n}`).sort().join('|');
    const f = mapa.get(chave) ?? { chave, time, n: 0, v: 0, d: 0, pts: 0, temPts: false, ultimo: 0, primeiro: Infinity, modos: new Set() };
    f.n++;
    if (m.resultado === 'vitoria') f.v++;
    if (m.resultado === 'derrota') f.d++;
    if (typeof m.delta === 'number') { f.pts += m.delta; f.temPts = true; }
    f.modos.add(m.categoria);
    const q = pkhQuando(m);
    if (q >= f.ultimo) { f.ultimo = q; f.time = time; }
    f.primeiro = Math.min(f.primeiro, q);
    mapa.set(chave, f);
  }
  for (const f of mapa.values()) f.wr = f.v + f.d ? Math.round((f.v / (f.v + f.d)) * 100) : null;
  return [...mapa.values()];
}

// Tabuleiro de um lado com o time nas casas. tamanho: 'mini' | 'medio' | 'grande'
function pkhTabuleiroHtml(time, tamanho, img, esc) {
  const porCasa = new Map(time.map((p) => [p.cs, p]));
  const linhas = [0, 1, 2, 3, 4].map((fileira) => {
    const casas = PKH_CASAS.map((k, i) => ({ ...k, i })).filter((k) => k.fileira === fileira);
    return `<div class="fil">${Array.from({ length: 8 }, (_, col) => {
      const k = casas.find((c) => c.col === col);
      if (!k) return '<span class="cs fora"></span>';
      const p = porCasa.get(k.i);
      return `<span class="cs${p ? ' tem' : ''}"${p ? ` title="${esc(p.n)}${p.nv ? ` · Nv ${Number(p.nv).toLocaleString('pt-BR')}` : ''}"` : ''}>${p ? img(p.n, p.sp) : ''}</span>`;
    }).join('')}</div>`;
  }).join('');
  return `<div class="tab ${tamanho}"><div class="frente">frente</div>${linhas}</div>`;
}

const PKH_COR_TIPO = {
  NORMAL: '#9fa19f', FIRE: '#e62829', WATER: '#2980ef', GRASS: '#3fa129', ELECTRIC: '#d9a600',
  ICE: '#2fb8dc', FIGHTING: '#ff8000', POISON: '#9141cb', GROUND: '#915121', FLYING: '#6f9fd8',
  PSYCHIC: '#ef4179', BUG: '#91a119', ROCK: '#9a9370', GHOST: '#704170', DRAGON: '#5060e1',
  DARK: '#624d4e', STEEL: '#60a1b8', FAIRY: '#e060e0',
};
