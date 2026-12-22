// Camadas · No visor (WebGL2): desfoca o fundo, ilumina cada camada e volta a pôr a pessoa por cima. **As mesmas contas de
// `src-tauri/src/camadas/juntar.rs`**: mudar um obriga a mudar o outro; `scripts/comparar-imagem` compara os dois.
import type { Plana } from "../imagem/motor.ts";

export interface LuzPosta {
  /** 0 fundo, 1 pessoa, 2 quem está à frente. */
  camada: number;
  /** 0 principal, 1 contraluz, 2 cor. */
  tipo: number;
  forca: number;
  cor: [number, number, number];
  /** Tudo zeros = a camada toda. */
  m: Plana;
  suavidade: number;
  para: [number, number];
  relevo: number;
}
export interface CamadasNoQuadro {
  /** O instante do bruto que este fotograma mostra. */
  ms: number;
  /** Do píxel do vídeo para a máscara, de 0 a 1. */
  m: Plana;
  quanto: number;
  desfocar: number;
  onde_esta: number;
  /** Do desfoque, em pontos da imagem pequena. */
  desvios: [number, number];
  luzes: LuzPosta[];
  foco: FocoPosto | null;
}
/** O foco num fotograma: a distância nítida, quanto desfoca o resto e os três desvios. */
export interface FocoPosto {
  onde: number;
  abertura: number;
  /** 0 a 1: está na pessoa, e ela fica toda nítida. */
  na_pessoa: number;
  desvios: [number, number, number];
}
/** Onde um efeito se vê: só numa camada ou, ao contrário, em tudo menos nela. */
export interface MascaraPosta {
  /** 0 fundo, 1 pessoa, 2 quem está à frente. */
  camada: number;
  inverter: boolean;
  suavizar: number;
}
/** Vê-se no fundo e não na pessoa: desenha-se por trás dela. */
export const porTras = (m: MascaraPosta | null) => m !== null && (m.inverter ? m.camada === 1 : m.camada === 0);

/** As máscaras de um fotograma (`camadas/ficheiro.rs`). */
export interface Mascaras {
  largura: number;
  altura: number;
  assunto: Uint8Array;
  distLargura: number;
  distAltura: number;
  distancia: Float32Array;
  /** Com as medidas da distância: que parte do assunto é de quem está à frente. `null` = ninguém. */
  frente: Uint8Array | null;
}

const LUZES = 8;
/** O mesmo que `MACIO` em `juntar.rs`. */
const MACIO = 18;
const VERTICES = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1), 0, 1); }`;

const COMUM = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D imagem, mascara, distancia, frente; uniform vec2 destino, pequena; uniform float lado; uniform vec3 paraU, paraV;
vec2 naMascara(vec2 p) { return vec2(dot(paraU, vec3(p, 1)), dot(paraV, vec3(p, 1))); }
float alfa(vec2 p) { return texture(mascara, naMascara(p)).r; }
float curva(float de, float ate, float x) { return smoothstep(de, ate, x); }
`;

// Um quarto do lado. 0: só o fundo, a cor ao quadrado vezes o que não é pessoa; 1: só a pessoa; 2: a distância de cada um.
const ENCOLHER = `${COMUM}
uniform int oque; out vec4 sai;
void main() {
  vec2 o = floor(gl_FragCoord.xy) * lado; vec4 s = vec4(0);
  for (int k = 0; k < 4; k++) {
    vec2 p = o + (vec2(k & 1, k >> 1) * .5 + .25) * lado;
    float w = 1. - alfa(p); vec3 c = texture(imagem, min(p, destino - .5) / destino).rgb;
    if (oque == 1) w = 1. - w;
    if (oque == 2) { float g = texture(distancia, naMascara(p)).r; s += vec4(g * w, w, g * (1. - w), 1. - w) * .25; }
    else s += vec4(c * c * w, w) * .25;
  }
  sai = s;
}`;

const DESFOCAR = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D de; uniform ivec2 passo; uniform float desvio;
out vec4 sai;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), ultimo = textureSize(de, 0) - 1; int r = int(ceil(desvio * 2.5));
  vec4 s = vec4(0); float t = 0.;
  for (int i = -r; i <= r; i++) {
    float w = exp(-float(i * i) / (2. * desvio * desvio));
    s += w * texelFetch(de, clamp(p + i * passo, ivec2(0), ultimo), 0); t += w;
  }
  sai = s / t;
}`;

// Quanto se vê de um efeito em cada ponto.
const ONDE = `${COMUM}
uniform float quanto; uniform int camada; uniform bool inverter;
// Quanto a pessoa tapa: o que se passa em \`tapa\` ou, se for negativo, o recorte.
float onde(vec2 p, float tapa) {
  vec2 m = naMascara(p); float a = tapa < 0. ? texture(mascara, m).r * quanto : tapa, f = texture(frente, m).r;
  float w = camada == 0 ? 1. - a : camada == 1 ? a * (1. - f) : a * f;
  return inverter ? 1. - w : w;
}
`;
const ONDE_PEQUENO = `${ONDE}
out vec4 sai;
void main() {
  vec2 o = floor(gl_FragCoord.xy) * lado; float s = 0.;
  for (int k = 0; k < 4; k++) s += onde(o + (vec2(k & 1, k >> 1) * .5 + .25) * lado, -1.) * .25;
  sai = vec4(s);
}`;
// `imagem` é o que lá estava; `antes` e `depois`, onde se desenhou o efeito, sem ele e com ele.
const MASCARAR = `${ONDE}
uniform sampler2D antes, depois, macia; uniform vec2 tamanho; uniform float suavizar; uniform bool atras;
out vec4 sai;
void main() {
  vec2 uv = gl_FragCoord.xy / tamanho, p = uv * destino;
  vec3 v = texture(imagem, uv).rgb, a = texture(antes, uv).rgb, d = texture(depois, uv).rgb;
  float w = onde(p, atras ? texture(antes, uv).a : -1.);
  if (suavizar > 0.) w = mix(w, texture(macia, p / (lado * pequena)).r, min(suavizar * 6., 1.));
  sai = vec4(mix(v, sqrt(clamp(v * v + w * (d * d - a * a), 0., 1.)), notEqual(a, d)), 1);
}`;

const JUNTAR = `${COMUM}
uniform sampler2D perto, largo, finoF, finoP, medioP, muitoP, longes; uniform vec4 foco; uniform vec2 tamanho; uniform float quanto, desfocar, ondeEsta, corte; uniform bool soFundo;
uniform int luzes; uniform ivec2 quais[${LUZES}]; uniform vec4 luzCor[${LUZES}], luzDir[${LUZES}]; uniform vec3 luzU[${LUZES}], luzV[${LUZES}];
out vec4 sai;
const vec3 LUMA = vec3(.2126, .7152, .0722);
float longe(vec2 p) { return texture(distancia, naMascara(p)).r; }
vec4 noFundo(sampler2D s, vec2 p) { return texture(s, p / (lado * pequena)); }
vec4 degraus(float q, vec4 a, vec4 b, vec4 c, vec4 d) { return q < .2 ? mix(a, b, q / .2) : q < .5 ? mix(b, c, (q - .2) / .3) : mix(c, d, (q - .5) / .5); }
float desfoque(float x) { return foco.y * curva(.04, .5, abs(x - foco.x)); }
float aoPe(float soma, float peso, float senao) { return mix(senao, soma / max(peso, 1e-3), curva(0., .02, peso)); }
vec4 limpa(vec3 senao, vec4 g) { return vec4(mix(senao, g.rgb / max(g.a, 1e-3), curva(0., .01, g.a)), 1); }
vec3 iluminar(vec3 c, int camada, vec2 p, vec2 relevo) {
  float g = 0.;
  for (int i = 0; i < luzes; i++) {
    if (quais[i].x != camada) continue;
    float s = 1., forca = luzCor[i].a, suave = luzDir[i].z; vec3 cor = luzCor[i].rgb;
    if (luzU[i] != vec3(0)) s = 1. - curva(1. - suave, 1. + suave, length(vec2(dot(luzU[i], vec3(p, 1)), dot(luzV[i], vec3(p, 1)))));
    if (quais[i].y == 0) {
      s *= 1. + luzDir[i].w * clamp(dot(relevo, luzDir[i].xy), -1., 1.);
      c *= 1. + (cor - 1.) * min(s, 1.); g += forca * s;
    } else if (quais[i].y == 1) {
      float r = s * curva(.08, .9, noFundo(perto, p + luzDir[i].xy * min(destino.x, destino.y) * .02).a);
      c *= 1. + (cor - 1.) * r; g += forca * 1.6 * r;
    } else c = mix(c, min(dot(c, LUMA) * (.25 + cor), 1.), clamp(forca, 0., 1.) * s);
  }
  float m = max(c.r, max(c.g, c.b));
  return c * (g >= 0. ? min((1. + g) / (1. + g * min(m, 1.)), 1. / max(m, 1e-4)) : max(1. + g, 0.));
}
void main() {
  vec2 uv = gl_FragCoord.xy / tamanho, p = uv * destino; vec3 v = texture(imagem, uv).rgb, q = v * v;
  if (uv.x < corte) { sai = vec4(v, 1); return; }
  float a = alfa(p); vec4 b = noFundo(perto, p); vec3 limpo = b.rgb / max(b.a, 1e-3);
  vec3 fundo = mix(q, limpo, curva(0., .35, a) * curva(0., .02, b.a));
  vec3 pessoa = clamp(fundo + (q - fundo) / max(a, .25), 0., 1.);
  if (desfocar > 0.) {
    vec4 g = noFundo(largo, p); float f = .55 + .45 * curva(0., .5, ondeEsta - longe(p));
    fundo = mix(fundo, mix(limpo, g.rgb / max(g.a, 1e-3), f), min(desfocar * 6., 1.) * curva(0., .01, b.a));
  }
  if (foco.z > 0.) {
    vec4 d = noFundo(longes, p);
    float desfoca = desfoque(mix(ondeEsta, d.z / max(d.w, 1e-3), curva(.2, .8, d.w))) * (1. - foco.w * (1. - texture(frente, naMascara(p)).r));
    fundo = mix(fundo, limpo, min(desfoca * 5., 1.) * curva(.01, .2, 1. - b.a) * curva(0., .02, b.a));
    fundo = degraus(desfoque(aoPe(d.x, d.y, longe(p))), vec4(fundo, 1), limpa(fundo, noFundo(finoF, p)), limpa(fundo, b), limpa(fundo, noFundo(largo, p))).rgb;
    vec4 f = degraus(desfoca, vec4(pessoa * a, a), noFundo(finoP, p), noFundo(medioP, p), noFundo(muitoP, p));
    a = f.a; pessoa = min(f.rgb / max(a, 1e-3), 1.);
  }
  vec3 atras = a < 1. || soFundo ? iluminar(sqrt(fundo), 0, p, vec2(0)) : vec3(0);
  if (soFundo) { sai = vec4(mix(v, atras, quanto), a * quanto); return; }
  if (a <= 0.) { sai = vec4(mix(v, atras, quanto), 1); return; }
  float h = destino.x * .018;
  vec2 relevo = vec2(longe(p - vec2(h, 0)) - longe(p + vec2(h, 0)), longe(p - vec2(0, h)) - longe(p + vec2(0, h))) * 5.;
  float deles = texture(frente, naMascara(p)).r;
  vec3 cima = iluminar(sqrt(pessoa), 1, p, relevo);
  if (deles > 0.) cima = mix(cima, iluminar(sqrt(pessoa), 2, p, relevo), deles);
  sai = vec4(mix(v, sqrt(max(a * cima * cima + (1. - a) * atras * atras, 0.)), quanto), 1);
}`;

interface Programa {
  p: WebGLProgram;
  u: (nome: string) => WebGLUniformLocation | null;
}

/** Usa as unidades de textura 9 a 22 (as outras são do motor da imagem e das transições) e o seu próprio quadro: não mexe no que o motor da imagem deixou posto. */
export class MotorDasCamadas {
  private readonly encolher: Programa;
  private readonly desfocar: Programa;
  private readonly junta: Programa;
  private readonly ondePequeno: Programa;
  private readonly mascara: Programa;
  private readonly quadro: WebGLFramebuffer;
  private readonly tex: Record<"mascara" | "distancia" | "frente" | "pequena" | "meio" | "perto" | "largo" | "sai" | "placa" | "antes" | "la" | "finoF" | "finoP" | "medioP" | "muitoP" | "longes", WebGLTexture>;
  private medida = "";
  private posta: Mascaras | null = null;

  private readonly gl: WebGL2RenderingContext;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    // Sem isto os quadros de meia precisão não se podem desenhar: usa-se 8 bits, com menos passos nas sombras.
    this.fina = Boolean(gl.getExtension("EXT_color_buffer_float") ?? gl.getExtension("EXT_color_buffer_half_float"));
    const programa = (fragmento: string): Programa => {
      const p = gl.createProgram()!;
      for (const [tipo, texto] of [[gl.VERTEX_SHADER, VERTICES], [gl.FRAGMENT_SHADER, fragmento]] as const) {
        const s = gl.createShader(tipo)!;
        gl.shaderSource(s, texto);
        gl.compileShader(s);
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
        throw new Error(`o programa das camadas não compilou: ${(gl.getAttachedShaders(p) ?? []).map((s) => gl.getShaderInfoLog(s)).join(" ")}`);
      }
      const sitios = new Map<string, WebGLUniformLocation | null>();
      return { p, u: (n) => sitios.get(n) ?? sitios.set(n, gl.getUniformLocation(p, n)).get(n)! };
    };
    [this.encolher, this.desfocar, this.junta, this.ondePequeno, this.mascara] = [ENCOLHER, DESFOCAR, JUNTAR, ONDE_PEQUENO, MASCARAR].map(programa) as [Programa, Programa, Programa, Programa, Programa];
    this.quadro = gl.createFramebuffer()!;
    const textura = () => {
      const x = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE9);
      gl.bindTexture(gl.TEXTURE_2D, x);
      for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.LINEAR);
      for (const e of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, e, gl.CLAMP_TO_EDGE);
      return x;
    };
    this.tex = { mascara: textura(), distancia: textura(), frente: textura(), pequena: textura(), meio: textura(), perto: textura(), largo: textura(), sai: textura(), placa: textura(), antes: textura(), la: textura(), finoF: textura(), finoP: textura(), medioP: textura(), muitoP: textura(), longes: textura() };
  }
  private readonly fina: boolean;

  private porMascaras(m: Mascaras) {
    if (this.posta === m) return;
    this.posta = m;
    const { gl, tex } = this;
    gl.activeTexture(gl.TEXTURE10);
    gl.bindTexture(gl.TEXTURE_2D, tex.mascara);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, m.largura, m.altura, 0, gl.RED, gl.UNSIGNED_BYTE, m.assunto);
    gl.activeTexture(gl.TEXTURE11);
    gl.bindTexture(gl.TEXTURE_2D, tex.distancia);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, m.distLargura, m.distAltura, 0, gl.RED, gl.FLOAT, m.distancia);
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(gl.TEXTURE_2D, tex.frente);
    if (m.frente) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, m.distLargura, m.distAltura, 0, gl.RED, gl.UNSIGNED_BYTE, m.frente);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(1));
  }

  private ler(unidade: number, x: WebGLTexture) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unidade);
    this.gl.bindTexture(this.gl.TEXTURE_2D, x);
    return unidade;
  }
  private para(x: WebGLTexture, l: number, a: number) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.quadro);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, x, 0);
    gl.viewport(0, 0, l, a);
  }
  /** Copia o que está no quadro posto agora. */
  private copiar(para: WebGLTexture) {
    const { gl } = this;
    this.ler(9, para);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, gl.canvas.width, gl.canvas.height);
  }
  /**
   * A tocar sem placa gráfica, a tela encolhe: a imagem pequena encolhe com ela e o desfoque também, senão era ele que
   * mandava no tempo. Com a tela inteira (parado) são as contas da exportação.
   */
  private menos(destino: [number, number]) {
    return Math.max(1, Math.min(2, Math.round(destino[0] / this.gl.canvas.width)));
  }
  private medidas(destino: [number, number]): [number, number] {
    const lado = 4 * this.menos(destino);
    return [Math.ceil(destino[0] / lado), Math.ceil(destino[1] / lado)];
  }
  private comuns({ p, u }: Programa, imagem: WebGLTexture, z: CamadasNoQuadro, destino: [number, number]) {
    const { gl, tex } = this;
    gl.useProgram(p);
    gl.uniform1i(u("imagem"), this.ler(9, imagem));
    gl.uniform1i(u("mascara"), this.ler(10, tex.mascara));
    gl.uniform1i(u("distancia"), this.ler(11, tex.distancia));
    gl.uniform1i(u("frente"), this.ler(15, tex.frente));
    gl.uniform2f(u("destino"), destino[0], destino[1]);
    gl.uniform2f(u("pequena"), ...this.medidas(destino));
    gl.uniform1f(u("lado"), 4 * this.menos(destino));
    gl.uniform3f(u("paraU"), z.m[0], z.m[1], z.m[2]);
    gl.uniform3f(u("paraV"), z.m[3], z.m[4], z.m[5]);
  }
  /** Desfoca `tex.pequena` para `fim`. */
  private borrar(fim: WebGLTexture, inteiro: number, destino: [number, number]) {
    const [sl, sa] = this.medidas(destino);
    const menos = this.menos(destino);
    const desvio = menos === 1 ? inteiro : Math.max(0.5, inteiro / menos);
    const { gl, tex } = this;
    const { p, u } = this.desfocar;
    gl.useProgram(p);
    gl.uniform1f(u("desvio"), desvio);
    for (const [de, ate, x, y] of [[tex.pequena, tex.meio, 1, 0], [tex.meio, fim, 0, 1]] as const) {
      gl.uniform1i(u("de"), this.ler(12, de));
      gl.uniform2i(u("passo"), x, y);
      this.para(ate, sl, sa);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  /**
   * Lê `feita`, junta as camadas e escreve o resultado em `feita` (que é o que `quadroDela` desenha). Com `querPlaca`, guarda
   * também o fundo sozinho, para o que se desenha por trás da pessoa.
   */
  juntar(feita: WebGLTexture, quadroDela: WebGLFramebuffer, z: CamadasNoQuadro, m: Mascaras, destino: [number, number], corte: number, querPlaca: boolean) {
    const { gl, tex } = this;
    const [w, h] = [gl.canvas.width, gl.canvas.height];
    const pequena = this.medidas(destino);
    const [sl, sa] = pequena;
    if (this.medida !== `${w}x${h}|${sl}x${sa}`) {
      this.medida = `${w}x${h}|${sl}x${sa}`;
      const [dentro, tipo] = this.fina ? [gl.RGBA16F, gl.HALF_FLOAT] : [gl.RGBA8, gl.UNSIGNED_BYTE];
      for (const x of [tex.pequena, tex.meio, tex.perto, tex.largo, tex.finoF, tex.finoP, tex.medioP, tex.muitoP, tex.longes]) {
        this.ler(9, x);
        gl.texImage2D(gl.TEXTURE_2D, 0, dentro, sl, sa, 0, gl.RGBA, tipo, null);
      }
      for (const x of [tex.sai, tex.placa, tex.antes, tex.la]) {
        this.ler(9, x);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
    }
    this.porMascaras(m);
    const foco = z.foco && z.foco.abertura > 0 ? z.foco : null;
    if (z.desfocar <= 0 && z.luzes.length === 0 && !querPlaca && !foco) return;
    const encolher = (oque: number) => {
      this.comuns(this.encolher, feita, z, destino);
      gl.uniform1i(this.encolher.u("oque"), oque);
      this.para(tex.pequena, sl, sa);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    encolher(0);
    this.borrar(tex.perto, z.desvios[0], destino);
    if (z.desfocar > 0) this.borrar(tex.largo, z.desvios[1], destino);
    if (foco) {
      const [fino, medio, muito] = foco.desvios;
      this.borrar(tex.finoF, fino, destino);
      this.borrar(tex.largo, muito, destino);
      encolher(1);
      this.borrar(tex.finoP, fino, destino);
      this.borrar(tex.medioP, medio, destino);
      this.borrar(tex.muitoP, muito, destino);
      encolher(2);
      this.borrar(tex.longes, medio, destino);
    }

    const j = this.junta;
    this.comuns(j, feita, z, destino);
    gl.uniform1i(j.u("perto"), this.ler(13, tex.perto));
    gl.uniform1i(j.u("largo"), this.ler(14, z.desfocar > 0 || foco ? tex.largo : tex.perto));
    ([["finoF", 18], ["finoP", 19], ["medioP", 20], ["muitoP", 21], ["longes", 22]] as const).forEach(([n, k]) => gl.uniform1i(j.u(n), this.ler(k, tex[n])));
    gl.uniform4f(j.u("foco"), foco?.onde ?? 0, foco?.abertura ?? 0, foco ? 1 : 0, foco?.na_pessoa ?? 0);
    gl.uniform2f(j.u("tamanho"), w, h);
    gl.uniform1f(j.u("quanto"), z.quanto);
    gl.uniform1f(j.u("desfocar"), z.desfocar);
    gl.uniform1f(j.u("ondeEsta"), z.onde_esta);
    gl.uniform1f(j.u("corte"), corte);
    const luzes = z.luzes.slice(0, LUZES);
    gl.uniform1i(j.u("luzes"), luzes.length);
    luzes.forEach((l, i) => {
      gl.uniform2i(j.u(`quais[${i}]`), l.camada, l.tipo);
      gl.uniform4f(j.u(`luzCor[${i}]`), ...l.cor, l.forca);
      gl.uniform4f(j.u(`luzDir[${i}]`), ...l.para, l.suavidade, l.relevo);
      gl.uniform3f(j.u(`luzU[${i}]`), l.m[0], l.m[1], l.m[2]);
      gl.uniform3f(j.u(`luzV[${i}]`), l.m[3], l.m[4], l.m[5]);
    });
    for (const [so, alvo] of [[1, tex.placa], [0, tex.sai]] as const) {
      if (so && !querPlaca) continue;
      gl.uniform1i(j.u("soFundo"), so);
      this.para(alvo, w, h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // De volta para onde o motor da imagem espera encontrá-la.
    this.copiar(feita);
    gl.bindFramebuffer(gl.FRAMEBUFFER, quadroDela);
  }

  /** Desenha só onde a máscara deixa: `desenhar` põe os efeitos em `quadroDela`. Chama-se depois de `juntar`. */
  mascarar(feita: WebGLTexture, quadroDela: WebGLFramebuffer, z: CamadasNoQuadro, onde: MascaraPosta, destino: [number, number], desenhar: () => void) {
    const { gl, tex } = this;
    const [w, h] = [gl.canvas.width, gl.canvas.height];
    const atras = porTras(onde);
    gl.bindFramebuffer(gl.FRAMEBUFFER, quadroDela);
    this.copiar(tex.la);
    if (atras) {
      // Desenha-se no fundo sozinho, que passa por `feita` porque é aí que os efeitos escrevem.
      this.para(tex.placa, w, h);
      this.copiar(feita);
      this.copiar(tex.antes);
      gl.bindFramebuffer(gl.FRAMEBUFFER, quadroDela);
    }
    gl.viewport(0, 0, w, h);
    // Ali a transparência diz quanto a pessoa tapa: os efeitos não a mudam.
    gl.colorMask(true, true, true, !atras);
    desenhar();
    gl.colorMask(true, true, true, true);
    const usar = (q: Programa) => {
      this.comuns(q, tex.la, z, destino);
      gl.uniform1f(q.u("quanto"), z.quanto);
      gl.uniform1i(q.u("camada"), onde.camada);
      gl.uniform1i(q.u("inverter"), onde.inverter ? 1 : 0);
    };
    if (onde.suavizar > 0) {
      const pequena = this.medidas(destino);
      usar(this.ondePequeno);
      this.para(tex.pequena, ...pequena);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.borrar(tex.largo, Math.max(0.6, ((MACIO * Math.min(...destino)) / 1080) * onde.suavizar), destino);
    }
    const q = this.mascara;
    usar(q);
    gl.uniform1i(q.u("antes"), this.ler(16, atras ? tex.antes : tex.la));
    gl.uniform1i(q.u("depois"), this.ler(17, feita));
    gl.uniform1i(q.u("macia"), this.ler(14, tex.largo));
    gl.uniform1f(q.u("suavizar"), onde.suavizar);
    gl.uniform1i(q.u("atras"), atras ? 1 : 0);
    gl.uniform2f(q.u("tamanho"), w, h);
    this.para(tex.sai, w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (atras) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, quadroDela);
      this.copiar(tex.placa);
      this.para(tex.sai, w, h);
    }
    this.copiar(feita);
    gl.bindFramebuffer(gl.FRAMEBUFFER, quadroDela);
  }
}
