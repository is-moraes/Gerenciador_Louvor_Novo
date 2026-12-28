/* =====================================================================
   som.js — as contas de som (sem tela): escalas da mesa, o "grave, médio
   e agudo" do retorno e a curva da proteção de ouvido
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
    ataque: tempo(1, 400), soltura: tempo(10, 200), solturaGate: tempo(5, 400),
    banda: linear(-15, 15),          // equalizador de 31 bandas do AUX
    eqCanal: linear(-20, 20), freq: log(20, 22050),
    ganho: linear(-6, 57),           // pré-amplificador da Ui24R
  };
})();

/* ---------- Som do meu fone: 3 faders que mexem nas 31 bandas do AUX ----------
   Cada fader levanta ou abaixa uma região inteira, com passagem suave entre elas.
   Só SOMA ou tira das bandas: os cortes que o técnico fez no EQ do AUX continuam lá.
   A posição dos faders é calculada das próprias bandas, então vale em qualquer celular. */
const Tom = (() => {
  const FREQ = [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
    2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000];
  const MAX = 10;                    // dB para cada lado
  const suave = (f, de, ate) => { const x = limitar(Math.log(f / de) / Math.log(ate / de), 0, 1); return x * x * (3 - 2 * x); };
  const PESOS = FREQ.map((f) => { const g = 1 - suave(f, 150, 600), a = suave(f, 1500, 6000); return [g, 1 - g - a, a]; });

  // Quanto de grave/médio/agudo existe nas bandas (mínimos quadrados, sistema 3×3)
  function ler(bandas) {
    const M = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    PESOS.forEach((p, i) => { for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) M[r][c] += p[r] * p[c]; M[r][3] += p[r] * bandas[i]; } });
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let x = c; x < 4; x++) M[r][x] -= k * M[c][x]; }
    return M.map((l, i) => { const v = l[3] / l[i]; return Math.abs(v) < 0.05 ? 0 : v; });
  }
  // Novas bandas quando os faders saem de "de" e vão para "para"
  function mover(bandas, de, para) {
    return bandas.map((b, i) => limitar(b + PESOS[i].reduce((s, p, k) => s + p * (para[k] - de[k]), 0), -15, 15));
  }
  return { FREQ, MAX, ler, mover };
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
