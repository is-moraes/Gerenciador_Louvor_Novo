/* =====================================================================
   som.js — as contas de som (sem tela): escalas da mesa, o som do
   fone em 5 faixas e a curva da proteção de ouvido
   ---------------------------------------------------------------------
   A mesa guarda tudo de 0 a 1. As escalas abaixo são as da tela oficial da
   Ui24R (as mesmas da comunidade "soundcraft-ui") e batem com os valores de
   fábrica: threshold 0.875 = -6 dB, attack 0.34375 = 30 ms, release 0.4887 = 500 ms.
   ===================================================================== */

const limitar = (v, a, b) => Math.min(b, Math.max(a, v));

const Escala = (() => {
  const linear = (min, max) => ({ ler: (v) => min + v * (max - min), pos: (x) => limitar((x - min) / (max - min), 0, 1) });
  const log = (min, max) => ({ ler: (v) => min * Math.pow(max / min, v), pos: (x) => Math.log(limitar(x, min, max) / min) / Math.log(max / min) });
  // Tempos: ms = mínimo × fator ^ (1 − (1 − v)²)
  const tempo = (min, fator) => ({
    ler: (v) => min * Math.pow(fator, 1 - (1 - v) * (1 - v)),
    pos: (ms) => 1 - Math.sqrt(1 - limitar(Math.log(ms / min) / Math.log(fator), 0, 1)),
  });
  return {
    linear, log,
    limiar: linear(-90, 6),          // compressor e gate
    saida: linear(-24, 48),          // ganho de saída do compressor
    razao: { ler: (v) => (v > 0 ? 1 / v : Infinity), pos: (n) => 1 / Math.max(1, n) },
    ataque: tempo(1, 400), soltura: tempo(10, 200),
    banda: linear(-15, 15),          // equalizador de 31 bandas do AUX
  };
})();

/* ---------- Som do meu fone: 5 faders (do grave ao agudo) que mexem nas 31 bandas do AUX ----------
   Cada fader levanta ou abaixa uma região inteira, com passagem suave entre elas.
   Só SOMA ou tira das bandas: os cortes que o técnico fez no EQ do AUX continuam lá.
   A posição dos faders é calculada das próprias bandas, então vale em qualquer celular. */
const Tom = (() => {
  const FREQ = [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
    2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000];
  const MAX = 10;                    // dB para cada lado
  const suave = (f, de, ate) => { const x = limitar(Math.log(f / de) / Math.log(ate / de), 0, 1); return x * x * (3 - 2 * x); };
  // Centro de cada faixa: grave, grave/médio, médio, médio/agudo e agudo. Entre dois centros, um cede e o
  // outro assume, e a soma é sempre 1: os cinco iguais sobem ou descem tudo por igual.
  const CENTROS = [100, 300, 950, 2800, 7000], N = CENTROS.length;
  const PESOS = FREQ.map((f) => CENTROS.map((c, k) => (k ? suave(f, CENTROS[k - 1], c) : 1) - (k < N - 1 ? suave(f, c, CENTROS[k + 1]) : 0)));

  // Quanto de cada faixa existe nas bandas (mínimos quadrados, sistema 5×5)
  function ler(bandas) {
    const M = CENTROS.map(() => Array(N + 1).fill(0));
    PESOS.forEach((p, i) => { for (let r = 0; r < N; r++) { for (let c = 0; c < N; c++) M[r][c] += p[r] * p[c]; M[r][N] += p[r] * bandas[i]; } });
    for (let c = 0; c < N; c++) for (let r = 0; r < N; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let x = c; x <= N; x++) M[r][x] -= k * M[c][x]; }
    return M.map((l, i) => { const v = l[N] / l[i]; return Math.abs(v) < 0.05 ? 0 : v; });
  }
  // Novas bandas quando os faders saem de "de" e vão para "para"
  function mover(bandas, de, para) {
    return bandas.map((b, i) => limitar(b + PESOS[i].reduce((s, p, k) => s + p * (para[k] - de[k]), 0), -15, 15));
  }
  return { FREQ, MAX, N, ler, mover };
})();

/* ---------- Proteção de ouvido: compressor com joelho suave ----------
   Quanto sai (dB) para o que entra (dB). Perto do limite a curva dobra aos poucos. */
const JOELHO = 12;
function curvaProtecao(entra, limite, razao) {
  const d = entra - limite, k = 1 / razao - 1;
  if (d <= -JOELHO / 2) return entra;
  if (d >= JOELHO / 2) return entra + k * d;
  return entra + k * Math.pow(d + JOELHO / 2, 2) / (2 * JOELHO);
}
