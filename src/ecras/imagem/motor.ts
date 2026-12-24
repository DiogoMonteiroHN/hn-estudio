// Imagem · O motor no visor (WebGL2): aplica ao fotograma as tabelas de cor feitas no Rust (`imagem/tabelas.rs`), o zoom e
// os desenhos dos efeitos (`imagem/efeitos.rs`), a luz da unha (`imagem/luz.rs`) e o acabamento (nitidez, cantos, grão) com as mesmas contas da exportação
// (`imagem/motor.rs`). **Mudar um obriga a mudar
// o outro**; `scripts/comparar-imagem` compara os dois ponto a ponto. Aqui não se inventa cor nenhuma: só se aplica.

import { MotorDasCamadas, porTras, type CamadasNoQuadro, type MascaraPosta, type Mascaras } from "../camadas/motor.ts";
import { parteDe } from "./medidas.ts";

export interface Tabelas {
  pontos: number;
  /** Lado do cubo; 0 = não há. */
  lado: number;
  /** Linhas = canal de saída. */
  matriz: Float32Array;
  /** Três números por ponto. */
  curva: Float32Array;
  acerto: Float32Array | null;
  cubo: Float32Array | null;
  /** 0 a 100. */
  nitidez: number;
  cantos: number;
  grao: number;
  halo: number;
  profundidade: number;
}

/** Lê o que o comando `imagem_tabelas` devolve (o formato está em `tabelas.rs`, `para_o_visor`). */
export function lerTabelas(bytes: ArrayBuffer): Tabelas {
  const v = new Float32Array(bytes);
  if (v[0] !== 2) throw new Error("tabelas de cor de outra versão");
  const [, pontos, lado, comAcerto, nitidez, cantos, grao] = v;
  let k = 18;
  const tirar = (n: number) => v.subarray(k, (k += 3 * n));
  const curva = tirar(pontos);
  const acerto = comAcerto ? tirar(pontos) : null;
  const cubo = lado ? tirar(lado ** 3) : null;
  if (k !== v.length) throw new Error("tabelas de cor incompletas");
  return { pontos, lado, matriz: v.slice(7, 16), curva, acerto, cubo, nitidez, cantos, grao, halo: v[16], profundidade: v[17] };
}

const VERTICES = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1), 0, 1); }`;

// Primeira volta: põe o fotograma no quadro do destino (enche e corta o que sobra) e faz a cor. A linha 0 é a de cima.
const COR = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D;
uniform sampler2D fonte, tabelas; uniform sampler3D cubo;
uniform vec2 tamanho, parte, meio; uniform mat3 matriz; uniform int pontos, lado; uniform bool acerto; uniform float corte;
out vec4 sai;
vec3 tabela(vec3 c, int linha) {
  vec3 p = clamp(c, 0., 1.) * float(pontos - 1), f = fract(p); ivec3 i = ivec3(p); vec3 r;
  for (int k = 0; k < 3; k++)
    r[k] = mix(texelFetch(tabelas, ivec2(i[k], linha), 0)[k], texelFetch(tabelas, ivec2(min(i[k] + 1, pontos - 1), linha), 0)[k], f[k]);
  return r;
}
vec3 noCubo(ivec3 i) { return texelFetch(cubo, min(i, ivec3(lado - 1)), 0).rgb; }
// Por tetraedros, como o lut3d do ffmpeg: anda-se do canal com mais resto para o que tem menos.
vec3 tetraedros(vec3 c) {
  vec3 p = clamp(c, 0., 1.) * float(lado - 1), f = fract(p); ivec3 i = ivec3(p);
  ivec3 a, b; vec3 o;
  if (f.r > f.g) {
    if (f.g > f.b) { a = ivec3(1,0,0); b = ivec3(1,1,0); o = f.rgb; }
    else if (f.r > f.b) { a = ivec3(1,0,0); b = ivec3(1,0,1); o = f.rbg; }
    else { a = ivec3(0,0,1); b = ivec3(1,0,1); o = f.brg; }
  } else {
    if (f.b > f.g) { a = ivec3(0,0,1); b = ivec3(0,1,1); o = f.bgr; }
    else if (f.b > f.r) { a = ivec3(0,1,0); b = ivec3(0,1,1); o = f.gbr; }
    else { a = ivec3(0,1,0); b = ivec3(1,1,0); o = f.grb; }
  }
  return (1. - o.x) * noCubo(i) + (o.x - o.y) * noCubo(i + a) + (o.y - o.z) * noCubo(i + b) + o.z * noCubo(i + 1);
}
void main() {
  vec2 uv = gl_FragCoord.xy / tamanho;
  vec3 c = texture(fonte, meio + (uv - .5) * parte).rgb;
  if (uv.x >= corte) {
    c = clamp(tabela(c, 0) * matriz, 0., 1.);
    if (acerto) c = tabela(c, 1);
    if (lado > 0) c = tetraedros(c);
  }
  sai = vec4(c, 1);
}`;

// Segunda volta: zoom, nitidez, cantos a luz que segue a unha (as contas de `imagem/luz.rs`) e a luz de cena (as de
// `imagem/cena.rs`), em píxeis do vídeo final (`destino`).
const FORMA = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D imagem; uniform vec2 tamanho, destino; uniform vec3 baseU, baseV, antesU, antesV; uniform int posicoes; uniform float nitidez, cantos, corte;
uniform bool comLuz; uniform vec3 luzU, luzV, luz, luzCor;
uniform bool comCena; uniform vec3 cenaU, cenaV, cena; uniform vec2 cenaCaixa;
out vec4 sai;
const vec3 LUMA = vec3(.2126, .7152, .0722);
vec3 ler(vec2 p) {
  // Quase sempre não há rasto: uma leitura e mais nada.
  if (posicoes == 1) return texture(imagem, vec2(dot(baseU, vec3(p, 1)), dot(baseV, vec3(p, 1))) / destino).rgb;
  vec3 s = vec3(0);
  for (int i = 0; i < posicoes; i++) {
    float q = float(i) / float(posicoes - 1);
    s += texture(imagem, vec2(dot(mix(antesU, baseU, q), vec3(p, 1)), dot(mix(antesV, baseV, q), vec3(p, 1))) / destino).rgb;
  }
  return s / float(posicoes);
}
// Na borda repete-se o último píxel do vídeo, como na exportação.
float brilho(vec2 p) { return dot(ler(clamp(p, vec2(.5), destino - .5)), LUMA); }
void main() {
  vec2 uv = gl_FragCoord.xy / tamanho, p = uv * destino;
  if (uv.x < corte) { sai = vec4(texture(imagem, uv).rgb, 1); return; }
  vec3 c = ler(p);
  if (nitidez > 0.) {
    // Binomial 5×5 em nove leituras: entre dois píxeis a placa dá a média pesada dos dois.
    float borrado = 0.;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++)
      borrado += brilho(p + vec2(x, y) * 1.2) * (x == 0 ? .375 : .3125) * (y == 0 ? .375 : .3125);
    c = clamp(c + (dot(c, LUMA) - borrado) * nitidez * 1.5, 0., 1.);
  }
  vec2 q = (uv - .5) * 2.;
  c *= 1. - cantos * .75 * smoothstep(.35, 1., sqrt(dot(q, q) * .5));
  if (comLuz) {
    // «luz» leva força, escurecer e suavidade. Os três canais multiplicam-se pelo mesmo: o tom do verniz fica.
    float raio = length(vec2(dot(luzU, vec3(p, 1)), dot(luzV, vec3(p, 1)))), dentro = 1. - smoothstep(1. - luz.z, 1. + luz.z, raio);
    c *= 1. + (luzCor - 1.) * dentro;
    float m = max(c.r, max(c.g, c.b)), g = luz.x * dentro;
    c *= min((1. + g) / (1. + g * min(m, 1.)), 1. / max(m, 1e-4)) * (1. - luz.y * (1. - dentro));
  }
  if (comCena) {
    // «cena» leva força, por onde vai a faixa e quanto já acendeu.
    vec2 o = vec2(dot(cenaU, vec3(p, 1)), dot(cenaV, vec3(p, 1))), d = abs(o) / cenaCaixa;
    float fora = smoothstep(.85, 1.85, length(o)) * cena.x * .4, nele = 1. - smoothstep(1., 1.3, max(d.x, d.y));
    c = min(c, 1.);
    float m = max(c.r, max(c.g, c.b)), k = 1. - .68 * fora, longe = ((p.x + .35 * p.y) / destino.x - cena.y) / .28;
    if (m > 0.) {
      // Na caixa do produto, o que é quase branco só escurece.
      float s = 1. - min(c.r, min(c.g, c.b)) / m, noProduto = smoothstep(.10, .22, s), viva = mix(s, max(s, .70), mix(smoothstep(.03, .12, s), noProduto, nele));
      c = m - (m - c) * (1. + (viva / max(s, 1e-3) - 1.) * fora);
      c.b += (m - c.b) * .28 * fora * mix(1., noProduto, nele);
      c *= k; m *= k;
      float g = (.3 * exp(-longe * longe) - .06) * cena.x;
      c *= (g > 0. ? min((1. + g) / (1. + g * m), 1. / max(m, 1e-4)) : 1. + g) * cena.z;
    }
  }
  sai = vec4(c, 1);
}`;

// Os efeitos: uma folha posta no vídeo. Desenha-se só a caixa que ela ocupa (dois triângulos).
const CAIXA = `#version 300 es
uniform vec4 caixa; uniform vec2 destino;
void main() {
  vec2 p = mix(caixa.xy, caixa.zw, vec2(gl_VertexID & 1, gl_VertexID >> 1));
  gl_Position = vec4(p / destino * 2. - 1., 0, 1);
}`;
const FOLHA = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D folha, fundo; uniform vec2 tamanho, destino; uniform float opacidade; uniform int nivel, amostras, mistura;
uniform vec3 deU, deV, ateU, ateV;
out vec4 sai;
void main() {
  vec2 uv = gl_FragCoord.xy / tamanho; vec3 p = vec3(uv * destino, 1); vec4 s = vec4(0);
  for (int k = 0; k < amostras; k++) {
    float q = amostras == 1 ? 1. : float(k) / float(amostras - 1);
    vec2 w = vec2(dot(mix(deU, ateU, q), p), dot(mix(deV, ateV, q), p));
    if (all(greaterThanEqual(w, vec2(0))) && all(lessThan(w, vec2(1)))) s += textureLod(folha, w, float(nivel));
  }
  s *= opacidade / float(amostras);
  if (s.a <= 0.) discard;
  if (mistura == 3) { sai = vec4(1. - s.a + s.rgb, 1); return; }
  if (mistura == 4) {
    vec3 f = texture(fundo, uv).rgb, c = s.rgb / s.a;
    vec3 o = mix(1. - 2. * (1. - f) * (1. - c), 2. * f * c, lessThan(f, vec3(.5)));
    sai = vec4(f * (1. - s.a) + s.a * o, 1); return;
  }
  sai = s;
}`;

// O halo e a profundidade (`imagem/pelicula.rs`): a luz de cada quadrado da imagem e quanto há nele de quase branco…
const GRELHA = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D imagem; uniform vec2 destino; uniform int lado;
out vec4 sai;
void main() {
  vec2 canto = floor(gl_FragCoord.xy) * float(lado); vec2 s = vec2(0); int n = lado / 2;
  for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) {
    float l = dot(texture(imagem, (canto + vec2(x, y) * 2. + 1.) / destino).rgb, vec3(.2126, .7152, .0722));
    s += vec2(l, clamp((l - .78) / .22, 0., 1.));
  }
  sai = vec4(s / float(n * n), 0, 1);
}`;
// … misturados com os vizinhos, primeiro ao longo das linhas e depois das colunas.
const BORRA = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D grelha; uniform ivec2 anda;
out vec4 sai;
void main() {
  ivec2 fim = textureSize(grelha, 0) - 1; vec2 s = vec2(0), total = vec2(0);
  for (int k = -14; k <= 14; k++) {
    vec2 p = exp(-float(k * k) / vec2(72., 13.52));
    s += texelFetch(grelha, clamp(ivec2(gl_FragCoord.xy) + anda * k, ivec2(0), fim), 0).rg * p; total += p;
  }
  sai = vec4(s / total, 0, 1);
}`;

// No fim: o halo, a profundidade e o grão, por cima de tudo, e a imagem direita no ecrã.
const FIM = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D imagem; uniform vec2 tamanho, destino; uniform float grao, corte; uniform uint n; uniform bool virar;
uniform sampler2D grelha; uniform vec2 pelicula, naGrelha;
out vec4 sai;
float ruido(uint x, uint y) {
  uint v = x * 0x8da6b343u ^ y * 0xd8163841u ^ n * 0xcb1ab31fu;
  v = (v ^ (v >> 15)) * 0x2c1b3c6du; v = (v ^ (v >> 12)) * 0x297a2d39u;
  return float((v ^ (v >> 15)) >> 16) / 65535.;
}
void main() {
  vec2 uv = vec2(gl_FragCoord.x, virar ? tamanho.y - gl_FragCoord.y : gl_FragCoord.y) / tamanho;
  vec3 c = texture(imagem, uv).rgb;
  if (pelicula.x + pelicula.y > 0. && uv.x >= corte) {
    // Só onde quase não há cor: o verniz e a pele ficam como estão.
    float max3 = max(c.r, max(c.g, c.b)), min3 = min(c.r, min(c.g, c.b)), livre = 1. - smoothstep(.06, .115, (max3 - min3) / (max3 + .4));
    vec2 q = texture(grelha, uv * naGrelha).rg; float l = dot(c, vec3(.2126, .7152, .0722));
    c = c * (1. - pelicula.y * .6 * clamp(q.r - l, 0., .25) * livre) + vec3(.48, .36, .29) * pelicula.x * q.g * (1. - l) * livre;
  }
  if (grao > 0. && uv.x >= corte) {
    uvec2 p = uvec2(uv * destino); float l = dot(c, vec3(.2126, .7152, .0722));
    float s = (ruido(p.x, p.y) + ruido(p.x + 1u, p.y) + ruido(p.x, p.y + 1u) + ruido(p.x + 1u, p.y + 1u) - 2.) * sqrt(3.);
    c += s * grao * .06 * (.35 + .65 * 4. * l * (1. - l));
  }
  sai = vec4(c, 1);
}`;

// A passagem entre dois planos já acabados: as contas de `juntar`, em `imagem/transicoes.rs`. **Mudar um obriga a mudar o
// outro.** `sai` e `entra` têm versões reduzidas (mipmaps), para o desfocado se ler com poucas amostras.
const PASSAGEM = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D planoA, planoB; uniform vec2 tamanho, destino, centro; uniform int codigo; uniform float q, c, total, direcao, reduzida, aceleracao;
out vec4 sai;
float passo(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }
float caminho(float x, float f) { x = clamp(x, 0., 1.); return x < c ? c * pow(x / c, f) : 1. - (1. - c) * pow((1. - x) / (1. - c), f); }
float mergulho(float x, bool entra) { return entra ? pow(1.04, pow((1. - clamp(x, c, 1.)) / (1. - c), 2.2)) : pow(1.9, -pow(clamp(x, 0., c) / c, aceleracao)); }
vec2 espelho(vec2 p) { vec2 r = mod(p, 2. * destino); return mix(r, 2. * destino - r, greaterThan(r, destino)); }
vec3 ler(sampler2D t, vec2 p, float nivel) { vec3 v = textureLod(t, p / destino, max(0., nivel - reduzida)).rgb; return v * v; }
void main() {
  vec2 p = vec2(gl_FragCoord.x, tamanho.y - gl_FragCoord.y) / tamanho * destino;
  vec3 s = vec3(0);
  if (codigo < 2) {
    bool entra = q > c;
    float meia = (codigo == 1 && entra ? 8. : 1.5) / total / 2., s0 = q - meia, s1 = q + meia, rasto;
    vec2 eixo = vec2(0);
    if (codigo == 0) {
      s0 = caminho(s0, aceleracao); s1 = caminho(s1, aceleracao);
      int k = int(mod(floor(direcao / 90. + .5), 4.));
      eixo = k == 0 ? vec2(1, 0) : k == 1 ? vec2(0, 1) : k == 2 ? vec2(-1, 0) : vec2(0, -1);
      eixo *= 2. * (eixo.x != 0. ? destino.x : destino.y);
      rasto = (s1 - s0) * length(eixo);
    } else rasto = length(max(centro, destino - centro)) * log(mergulho(s0, entra) / mergulho(s1, entra));
    float k = clamp(ceil(rasto / 3.), 1., 64.), nivel = rasto < 6. ? 0. : rasto / k < 3.5 ? 1. : rasto / k < 8. ? 2. : 3.;
    float m = codigo == 1 ? float(entra) : passo(c - .05, c + .05, q);
    for (float i = 0.; i < k; i++) {
      float anda = s0 + (s1 - s0) * (i + .5) / k;
      vec2 a = codigo == 0 ? p - eixo * anda : centro + (p - centro) * mergulho(anda, entra), b = codigo == 0 ? a + eixo : a;
      if (m < 1.) s += ler(planoA, espelho(a), nivel) * (1. - m);
      if (m > 0.) s += ler(planoB, espelho(b), nivel) * m;
    }
    s /= k;
  } else if (codigo == 2) {
    float quanto = q < c ? passo(0., 1., q / c) : passo(0., 1., (1. - q) / (1. - c)), raio = .09 * destino.x * quanto;
    float nivel = raio < 3. ? 0. : raio < 8. ? 1. : raio < 24. ? 2. : raio < 110. ? 3. : 4., m = passo(c - .07, c + .07, q), n = floor(clamp(2. * raio, 64., 192.));
    vec2 r = destino / 2. + (p - destino / 2.) / (1. + .05 * quanto);
    for (float i = 0.; i < n; i++) {
      float d = raio * sqrt((i + .5) / n), t = i * 2.3999632;
      vec2 o = r + d * vec2(cos(t), sin(t));
      if (m < 1.) { vec3 z = ler(planoA, o, nivel); s += z * z * (1. - m); }
      if (m > 0.) { vec3 z = ler(planoB, o, nivel); s += z * z * m; }
    }
    s = sqrt(s / n);
  } else {
    vec2 d = vec2(cos(radians(direcao)), sin(radians(direcao))), u = p - destino / 2.;
    float comprido = dot(abs(d), destino), meio = q < c ? passo(0., 1., .5 * q / c) : 1. - passo(0., 1., .5 * (1. - q) / (1. - c));
    float forca = 1.6 * passo(0., .2, q) * passo(0., .2, 1. - q), lado = (u.y * d.x - u.x * d.y) / max(destino.x, destino.y);
    float x = dot(u, d) / comprido + .5 + .35 * lado * lado - (-.7 + 2.4 * meio), m = 1. - passo(-.34, .34, x);
    vec3 f = mix(ler(planoA, p, 0.), ler(planoB, p, 0.), m);
    float luz = forca * exp(-(x / .42) * (x / .42));
    vec3 h = f * (1. + luz * vec3(1, .86, .7));
    s = h / max(max(h.r, max(h.g, h.b)), 1e-6) * (1. - pow(max(1. - max(f.r, max(f.g, f.b)), 0.), 1. + luz));
  }
  sai = vec4(sqrt(clamp(s, 0., 1.)), 1);
}`;

/** Do píxel do vídeo para outro sítio: `x' = a·x + b·y + c`, `y' = d·x + e·y + f`. */
export type Plana = readonly [number, number, number, number, number, number];

export interface Desenho {
  /** Posição em `ImagemDoClip.camadas`. */
  camada: number;
  folha: string;
  opacidade: number;
  /** 0 normal, 1 somar, 2 clarear, 3 escurecer, 4 sobrepor (`Mistura` em `efeitos.rs`). */
  mistura: number;
  nivel: number;
  amostras: number;
  de: Plana;
  ate: Plana;
  /** Só se vê numa das camadas do plano; `null` = por cima de tudo. */
  mascara: MascaraPosta | null;
}
/** A luz que segue a unha, num fotograma (`LuzNoQuadro` em `luz.rs`). */
export interface LuzNoQuadro {
  /** Do píxel do vídeo para a oval: centro em (0, 0), contorno à distância 1. */
  m: Plana;
  forca: number;
  escurecer: number;
  suavidade: number;
  cor: [number, number, number];
  /** Onde está a unha no vídeo, em píxeis, e quanto se vê (0 = perdida). */
  unha: [number, number];
  visivel: number;
}
/** A luz de cena num fotograma (`CenaNoQuadro` em `cena.rs`). */
export interface CenaNoQuadro {
  /** Do píxel do vídeo para a oval: centro em (0, 0), contorno à distância 1. */
  m: Plana;
  /** Meia largura e meia altura da caixa do produto, em raios da oval. */
  caixa: [number, number];
  forca: number;
  /** Por onde vai a faixa, em larguras do vídeo. */
  onde: number;
  /** Quanto já acendeu, no princípio do vídeo. */
  acesa: number;
}
export interface Quadro {
  base: Plana | null;
  /** Num movimento rápido da câmara: a base no princípio do obturador, e quantas posições se juntam até `base`. */
  rasto: { de: Plana; posicoes: number } | null;
  luz: LuzNoQuadro | null;
  cena: CenaNoQuadro | null;
  /** Pessoa e fundo tratados à parte (`ecras/camadas/motor.ts`). */
  separacao: CamadasNoQuadro | null;
  desenhos: Desenho[];
}
export interface Folha {
  largura: number;
  altura: number;
  niveis: Uint8Array[];
}

/** Onde a folha pode tocar no vídeo, em píxeis: x0, y0, x1, y1. */
export function caixaDe(d: Pick<Desenho, "de" | "ate">, [l, a]: [number, number]): [number, number, number, number] {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const m of [d.de, d.ate]) {
    const det = m[0] * m[4] - m[1] * m[3];
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const [p, q] = [u - m[2], v - m[5]];
      xs.push((m[4] * p - m[1] * q) / det);
      ys.push((m[0] * q - m[3] * p) / det);
    }
  }
  const em = (v: number, max: number) => Math.min(max, Math.max(0, v));
  return [em(Math.min(...xs) - 1, l), em(Math.min(...ys) - 1, a), em(Math.max(...xs) + 1, l), em(Math.max(...ys) + 1, a)];
}

/** Uma transição que sai mesmo (`Janela` em `transicoes.rs`). Fotogramas do vídeo; `fim` já não é da passagem. */
export interface Janela {
  clip_id: string;
  sai_id: string;
  codigo: "movimento" | "aproximacao" | "foco" | "luz";
  inicio_ms: number;
  corte_ms: number;
  fim_ms: number;
  inicio: number;
  corte: number;
  fim: number;
  direcao: number;
  centro: [number, number];
  aceleracao: number;
}
const CODIGOS: Janela["codigo"][] = ["movimento", "aproximacao", "foco", "luz"];

/** Um plano a desenhar: o fotograma dele, a cor e o que tem por cima. */
export interface Plano {
  fonte: TexImageSource;
  medidas: [number, number];
  tabelas: Tabelas;
  quadro: Quadro | null;
  /** As máscaras do fotograma, se o plano estiver separado em camadas. */
  mascaras?: Mascaras | null;
  /** O ponto do bruto que fica ao meio (`Recorte`); sem ele, o meio dele. */
  centro?: [number, number] | null;
}

type Uniformes = Record<string, WebGLUniformLocation | null>;

interface Programa {
  p: WebGLProgram;
  u: Uniformes;
}
interface Partes {
  gl: WebGL2RenderingContext;
  cor: Programa;
  forma: Programa;
  folha: Programa;
  fim: Programa;
  grelha: Programa;
  borra: Programa;
  passagem: Programa;
  tex: Record<"fonte" | "tabelas" | "cubo" | "imagem" | "feita" | "fundo" | "planoA" | "planoB" | "grelhaA" | "grelhaB", WebGLTexture>;
  quadros: [WebGLFramebuffer, WebGLFramebuffer];
  planos: [WebGLFramebuffer, WebGLFramebuffer];
  grelhas: [WebGLFramebuffer, WebGLFramebuffer];
}

/** Os desenhos seguidos com a mesma máscara, juntos. */
function porMascara(desenhos: Desenho[]): Desenho[][] {
  const grupos: Desenho[][] = [];
  let antes = "";
  for (const d of desenhos) {
    const m = JSON.stringify(d.mascara);
    if (grupos.length > 0 && m === antes) grupos[grupos.length - 1].push(d);
    else grupos.push([d]);
    antes = m;
  }
  return grupos;
}

export class MotorDoVisor {
  private readonly partes: Partes;
  private constructor(partes: Partes) {
    this.partes = partes;
  }

  private t: Tabelas | null = null;
  private medida = "";
  private medidaDosPlanos = "";
  private medidaDaGrelha = "";
  private readonly folhas = new Map<string, WebGLTexture>();
  /** Nasce com o primeiro plano separado em camadas. */
  private camadas: MotorDasCamadas | null = null;

  /** `null` se este computador não tiver WebGL2. */
  static criar(tela: HTMLCanvasElement): MotorDoVisor | null {
    // `preserveDrawingBuffer`: os gráficos (onda, vetorscópio) e os testes leem a tela depois de desenhada.
    const gl = tela.getContext("webgl2", { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true });
    if (!gl) return null;
    const programa = (fragmento: string, vertices = VERTICES) => {
      const p = gl.createProgram()!;
      for (const [tipo, texto] of [[gl.VERTEX_SHADER, vertices], [gl.FRAGMENT_SHADER, fragmento]] as const) {
        const s = gl.createShader(tipo)!;
        gl.shaderSource(s, texto);
        gl.compileShader(s);
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        const porque = (gl.getAttachedShaders(p) ?? []).map((s) => gl.getShaderInfoLog(s)).join(" ");
        if (!gl.isContextLost()) throw new Error(`o programa da imagem não compilou: ${porque || gl.getProgramInfoLog(p)}`);
      }
      const u: Uniformes = {};
      for (let i = 0; i < (gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number); i++) {
        const nome = gl.getActiveUniform(p, i)!.name;
        u[nome] = gl.getUniformLocation(p, nome);
      }
      return { p, u };
    };
    const textura = (alvo: number, filtro: number) => {
      const x = gl.createTexture()!;
      gl.bindTexture(alvo, x);
      gl.texParameteri(alvo, gl.TEXTURE_MIN_FILTER, filtro);
      gl.texParameteri(alvo, gl.TEXTURE_MAG_FILTER, filtro);
      for (const e of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(alvo, e, gl.CLAMP_TO_EDGE);
      return x;
    };
    const tex = {
      fonte: textura(gl.TEXTURE_2D, gl.LINEAR),
      tabelas: textura(gl.TEXTURE_2D, gl.NEAREST),
      cubo: textura(gl.TEXTURE_3D, gl.NEAREST),
      imagem: textura(gl.TEXTURE_2D, gl.LINEAR),
      feita: textura(gl.TEXTURE_2D, gl.LINEAR),
      fundo: textura(gl.TEXTURE_2D, gl.LINEAR),
      planoA: textura(gl.TEXTURE_2D, gl.LINEAR),
      planoB: textura(gl.TEXTURE_2D, gl.LINEAR),
      grelhaA: textura(gl.TEXTURE_2D, gl.LINEAR),
      grelhaB: textura(gl.TEXTURE_2D, gl.LINEAR),
    };
    for (const x of [tex.planoA, tex.planoB]) {
      gl.bindTexture(gl.TEXTURE_2D, x);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST);
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    return new MotorDoVisor({
      gl, cor: programa(COR), forma: programa(FORMA), folha: programa(FOLHA, CAIXA), fim: programa(FIM), grelha: programa(GRELHA), borra: programa(BORRA), passagem: programa(PASSAGEM), tex,
      quadros: [gl.createFramebuffer()!, gl.createFramebuffer()!],
      planos: [gl.createFramebuffer()!, gl.createFramebuffer()!],
      grelhas: [gl.createFramebuffer()!, gl.createFramebuffer()!],
    });
  }

  porTabelas(t: Tabelas) {
    if (this.t === t) return;
    this.t = t;
    const { gl, tex } = this.partes;
    const linhas = t.acerto ? 2 : 1;
    const dados = new Float32Array(t.pontos * linhas * 3);
    dados.set(t.curva);
    if (t.acerto) dados.set(t.acerto, t.curva.length);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, tex.tabelas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB32F, t.pontos, linhas, 0, gl.RGB, gl.FLOAT, dados);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, tex.cubo);
    const l = t.lado || 1;
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB32F, l, l, l, 0, gl.RGB, gl.FLOAT, t.cubo ?? new Float32Array(3));
  }

  /** Guarda uma folha na placa gráfica (uma vez por chave). */
  porFolha(chave: string, f: Folha) {
    if (this.folhas.has(chave)) return;
    const { gl } = this.partes;
    const x = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, x);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, f.niveis.length - 1);
    f.niveis.forEach((n, k) => gl.texImage2D(gl.TEXTURE_2D, k, gl.RGBA, f.largura >> k, f.altura >> k, 0, gl.RGBA, gl.UNSIGNED_BYTE, n));
    this.folhas.set(chave, x);
  }

  /**
   * Desenha o fotograma. `destino` são as medidas do vídeo final (a tela pode ter menos); `n` é o número do fotograma
   * no vídeo; à esquerda de `corte` (0 a 1) fica como estava; `centro` é o do recorte do plano. Uma folha que ainda não
   * chegou não se desenha.
   */
  desenhar(fonte: TexImageSource, medidas: [number, number], destino: [number, number], n: number, corte = 0, quadro: Quadro | null = null, alvo: WebGLFramebuffer | null = null, mascaras: Mascaras | null = null, centro: [number, number] | null = null) {
    const { gl, cor, fim, tex, quadros } = this.partes;
    const t = this.t;
    if (!t || medidas[0] === 0) return;
    const [w, h] = [gl.canvas.width, gl.canvas.height];
    gl.viewport(0, 0, w, h);
    if (this.medida !== `${w}x${h}`) {
      this.medida = `${w}x${h}`;
      [tex.imagem, tex.feita, tex.fundo].forEach((x, k) => {
        gl.activeTexture(gl.TEXTURE3 + k);
        gl.bindTexture(gl.TEXTURE_2D, x);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        if (k === 2) return;
        gl.bindFramebuffer(gl.FRAMEBUFFER, quadros[k]);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, x, 0);
      });
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex.fonte);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fonte);

    const { parte, meio } = parteDe(medidas, destino, centro);
    gl.bindFramebuffer(gl.FRAMEBUFFER, quadros[0]);
    gl.useProgram(cor.p);
    gl.uniform1i(cor.u.fonte, 0);
    gl.uniform1i(cor.u.tabelas, 1);
    gl.uniform1i(cor.u.cubo, 2);
    gl.uniform2f(cor.u.tamanho, w, h);
    gl.uniform2f(cor.u.parte, ...parte);
    gl.uniform2f(cor.u.meio, ...meio);
    // As linhas da matriz são os canais de saída: no programa multiplica-se à esquerda.
    gl.uniformMatrix3fv(cor.u.matriz, false, t.matriz);
    gl.uniform1i(cor.u.pontos, t.pontos);
    gl.uniform1i(cor.u.lado, t.lado);
    gl.uniform1i(cor.u.acerto, t.acerto ? 1 : 0);
    gl.uniform1f(cor.u.corte, corte);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    this.darForma(t, destino, corte, quadro, quadro?.luz ?? null);
    if (quadro?.separacao && mascaras && quadro.separacao.quanto > 0) {
      const camadas = (this.camadas ??= new MotorDasCamadas(gl));
      const separacao = quadro.separacao;
      camadas.juntar(tex.feita, quadros[1], separacao, mascaras, destino, corte, quadro.desenhos.some((d) => porTras(d.mascara)));
      const de_volta = () => {
        gl.viewport(0, 0, w, h);
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, tex.feita);
      };
      de_volta();
      for (const juntos of porMascara(quadro.desenhos)) {
        const onde = juntos[0].mascara;
        if (onde) camadas.mascarar(tex.feita, quadros[1], separacao, onde, destino, () => this.efeitos(juntos, destino, corte));
        else this.efeitos(juntos, destino, corte);
        de_volta();
      }
    } else if (quadro && quadro.desenhos.length > 0) this.efeitos(quadro.desenhos, destino, corte);

    const pelicula = t.halo > 0 || t.profundidade > 0;
    const naGrelha = pelicula ? this.fazerGrelha(destino) : [1, 1];
    gl.viewport(0, 0, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, alvo);
    gl.useProgram(fim.p);
    gl.uniform1i(fim.u.grelha, 5);
    gl.uniform2f(fim.u.pelicula, t.halo / 100, t.profundidade / 100);
    gl.uniform2f(fim.u.naGrelha, naGrelha[0], naGrelha[1]);
    gl.uniform1i(fim.u.virar, alvo ? 0 : 1);
    gl.uniform1i(fim.u.imagem, 4);
    gl.uniform2f(fim.u.tamanho, w, h);
    gl.uniform2f(fim.u.destino, destino[0], destino[1]);
    gl.uniform1f(fim.u.grao, t.grao / 100);
    gl.uniform1f(fim.u.corte, corte);
    gl.uniform1ui(fim.u.n, n);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * Da imagem feita (unidade 4) para a grelha pequena com a luz à volta e o quase branco, que fica na unidade 5. Devolve
   * que parte da grelha a imagem ocupa.
   */
  private fazerGrelha(destino: [number, number]): [number, number] {
    const { gl, grelha, borra, tex, grelhas } = this.partes;
    const lado = 2 * Math.max(1, Math.round(Math.min(...destino) / 270));
    const [l, a] = destino.map((x) => Math.ceil(x / lado));
    const texturas = [tex.grelhaA, tex.grelhaB];
    gl.activeTexture(gl.TEXTURE5);
    if (this.medidaDaGrelha !== `${l}x${a}`) {
      this.medidaDaGrelha = `${l}x${a}`;
      texturas.forEach((x, k) => {
        gl.bindTexture(gl.TEXTURE_2D, x);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, l, a, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, grelhas[k]);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, x, 0);
      });
    }
    gl.viewport(0, 0, l, a);
    // A textura onde se escreve não pode estar à mão de quem desenha.
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, grelhas[0]);
    gl.useProgram(grelha.p);
    gl.uniform1i(grelha.u.imagem, 4);
    gl.uniform2f(grelha.u.destino, destino[0], destino[1]);
    gl.uniform1i(grelha.u.lado, lado);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.useProgram(borra.p);
    gl.uniform1i(borra.u.grelha, 5);
    for (const k of [0, 1]) {
      gl.bindTexture(gl.TEXTURE_2D, texturas[k]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, grelhas[1 - k]);
      gl.uniform2i(borra.u.anda, 1 - k, k);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindTexture(gl.TEXTURE_2D, texturas[0]);
    return [destino[0] / (lado * l), destino[1] / (lado * a)];
  }

  /** Desenha os dois planos, cada um acabado como sairia sozinho, e junta-os pela transição. `n` é o fotograma do vídeo. */
  desenharPassagem(sai: Plano, entra: Plano, j: Janela, destino: [number, number], n: number, corte = 0) {
    const { gl, passagem: p, tex, planos } = this.partes;
    const [w, h] = [gl.canvas.width, gl.canvas.height];
    const alvos = [tex.planoA, tex.planoB];
    if (this.medidaDosPlanos !== `${w}x${h}`) {
      this.medidaDosPlanos = `${w}x${h}`;
      alvos.forEach((x, k) => {
        gl.activeTexture(gl.TEXTURE7 + k);
        gl.bindTexture(gl.TEXTURE_2D, x);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, planos[k]);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, x, 0);
      });
    }
    [sai, entra].forEach((x, k) => {
      this.porTabelas(x.tabelas);
      this.desenhar(x.fonte, x.medidas, destino, n, corte, x.quadro, planos[k], x.mascaras ?? null, x.centro ?? null);
      gl.activeTexture(gl.TEXTURE7 + k);
      gl.bindTexture(gl.TEXTURE_2D, alvos[k]);
      gl.generateMipmap(gl.TEXTURE_2D);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p.p);
    const total = j.fim - j.inicio;
    gl.uniform1i(p.u.planoA, 7);
    gl.uniform1i(p.u.planoB, 8);
    gl.uniform2f(p.u.tamanho, w, h);
    gl.uniform2f(p.u.destino, destino[0], destino[1]);
    gl.uniform2f(p.u.centro, j.centro[0] * destino[0], j.centro[1] * destino[1]);
    gl.uniform1i(p.u.codigo, CODIGOS.indexOf(j.codigo));
    gl.uniform1f(p.u.q, (n - j.inicio + 0.5) / total);
    gl.uniform1f(p.u.c, (j.corte - j.inicio) / total);
    gl.uniform1f(p.u.total, total);
    gl.uniform1f(p.u.direcao, j.direcao);
    gl.uniform1f(p.u.aceleracao, j.aceleracao);
    gl.uniform1f(p.u.reduzida, Math.log2(destino[0] / w));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Zoom, nitidez, cantos e luz: da imagem com a cor feita para a imagem feita. */
  private darForma(t: Tabelas, destino: [number, number], corte: number, quadro: Quadro | null, luz: LuzNoQuadro | null) {
    const { gl, forma, quadros } = this.partes;
    gl.bindFramebuffer(gl.FRAMEBUFFER, quadros[1]);
    gl.useProgram(forma.p);
    gl.uniform1i(forma.u.imagem, 3);
    gl.uniform2f(forma.u.tamanho, gl.canvas.width, gl.canvas.height);
    gl.uniform2f(forma.u.destino, destino[0], destino[1]);
    const b = quadro?.base ?? [1, 0, 0, 0, 1, 0];
    gl.uniform3f(forma.u.baseU, b[0], b[1], b[2]);
    gl.uniform3f(forma.u.baseV, b[3], b[4], b[5]);
    const antes = quadro?.rasto?.de ?? b;
    gl.uniform3f(forma.u.antesU, antes[0], antes[1], antes[2]);
    gl.uniform3f(forma.u.antesV, antes[3], antes[4], antes[5]);
    gl.uniform1i(forma.u.posicoes, quadro?.rasto?.posicoes ?? 1);
    gl.uniform1f(forma.u.nitidez, t.nitidez / 100);
    gl.uniform1f(forma.u.cantos, t.cantos / 100);
    gl.uniform1f(forma.u.corte, corte);
    gl.uniform1i(forma.u.comLuz, luz ? 1 : 0);
    if (luz) {
      gl.uniform3f(forma.u.luzU, luz.m[0], luz.m[1], luz.m[2]);
      gl.uniform3f(forma.u.luzV, luz.m[3], luz.m[4], luz.m[5]);
      gl.uniform3f(forma.u.luz, luz.forca, luz.escurecer, luz.suavidade);
      gl.uniform3f(forma.u.luzCor, ...luz.cor);
    }
    const cena = quadro?.cena;
    gl.uniform1i(forma.u.comCena, cena ? 1 : 0);
    if (cena) {
      gl.uniform3f(forma.u.cenaU, cena.m[0], cena.m[1], cena.m[2]);
      gl.uniform3f(forma.u.cenaV, cena.m[3], cena.m[4], cena.m[5]);
      gl.uniform2f(forma.u.cenaCaixa, ...cena.caixa);
      gl.uniform3f(forma.u.cena, cena.forca, cena.onde, cena.acesa);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * A cor média da unha (0 a 255) sem a luz e com ela, no fotograma acabado de desenhar. Chama-se logo a seguir a
   * `desenhar`. `null` se a unha não se vê ou está fora do quadro.
   */
  medirNaUnha(destino: [number, number], quadro: Quadro): { antes: number[]; depois: number[] } | null {
    const { gl } = this.partes;
    const luz = quadro.luz;
    if (!this.t || !luz || luz.visivel < 0.99) return null;
    const [w, h] = [gl.canvas.width, gl.canvas.height];
    const lado = Math.max(4, Math.round(w * 0.035));
    const [x, y] = [Math.round((luz.unha[0] / destino[0]) * w - lado / 2), Math.round((luz.unha[1] / destino[1]) * h - lado / 2)];
    if (x < 0 || y < 0 || x + lado > w || y + lado > h) return null;
    const pontos = new Uint8Array(lado * lado * 4);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x, y, lado, lado);
    const [antes, depois] = [null, luz].map((z) => {
      this.darForma(this.t!, destino, 0, quadro, z);
      gl.readPixels(x, y, lado, lado, gl.RGBA, gl.UNSIGNED_BYTE, pontos);
      const soma = [0, 0, 0];
      pontos.forEach((v, i) => i % 4 < 3 && (soma[i % 4] += v));
      return soma.map((v) => v / (lado * lado));
    });
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { antes, depois };
  }

  /** As folhas por cima da imagem já feita. As misturas são as mesmas de `desenhar` em `motor.rs`. */
  private efeitos(desenhos: Desenho[], destino: [number, number], corte: number) {
    const { gl, folha, tex } = this.partes;
    const [w, h] = [gl.canvas.width, gl.canvas.height];
    gl.useProgram(folha.p);
    gl.uniform1i(folha.u.folha, 5);
    gl.uniform1i(folha.u.fundo, 6);
    gl.uniform2f(folha.u.tamanho, w, h);
    gl.uniform2f(folha.u.destino, destino[0], destino[1]);
    gl.enable(gl.BLEND);
    if (corte > 0) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(Math.round(corte * w), 0, w, h);
    }
    for (const d of desenhos) {
      const x = this.folhas.get(d.folha);
      if (!x) continue;
      const c = caixaDe(d, destino);
      if (d.mistura === 4) {
        // «Sobrepor» precisa de ler o que lá está: copia-se antes de escrever por cima.
        gl.activeTexture(gl.TEXTURE6);
        gl.bindTexture(gl.TEXTURE_2D, tex.fundo);
        gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, w, h);
        gl.blendFunc(gl.ONE, gl.ZERO);
      } else if (d.mistura === 3) gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
      else if (d.mistura === 2) gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
      else if (d.mistura === 1) gl.blendFunc(gl.ONE, gl.ONE);
      else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, x);
      gl.uniform4f(folha.u.caixa, ...c);
      gl.uniform1f(folha.u.opacidade, d.opacidade);
      gl.uniform1i(folha.u.nivel, d.nivel);
      gl.uniform1i(folha.u.amostras, d.amostras);
      gl.uniform1i(folha.u.mistura, d.mistura);
      gl.uniform3f(folha.u.deU, d.de[0], d.de[1], d.de[2]);
      gl.uniform3f(folha.u.deV, d.de[3], d.de[4], d.de[5]);
      gl.uniform3f(folha.u.ateU, d.ate[0], d.ate[1], d.ate[2]);
      gl.uniform3f(folha.u.ateV, d.ate[3], d.ate[4], d.ate[5]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
  }

  largar() {
    this.partes.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
