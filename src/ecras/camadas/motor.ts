// Camadas · No visor (WebGL2): desfoca o fundo, ilumina cada camada e volta a pôr a pessoa por cima. **As mesmas contas de
// `src-tauri/src/camadas/juntar.rs`**: mudar um obriga a mudar o outro; `scripts/comparar-imagem` compara os dois.
import type { Plana } from "../imagem/motor.ts";

export interface LuzPosta {
  /** 0 fundo, 1 pessoa. */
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
}
/** As máscaras de um fotograma (`camadas/ficheiro.rs`). */
export interface Mascaras {
  largura: number;
  altura: number;
  assunto: Uint8Array;
  distLargura: number;
  distAltura: number;
  distancia: Float32Array;
}

const LUZES = 8;
const VERTICES = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1), 0, 1); }`;

const COMUM = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D imagem, mascara, distancia; uniform vec2 destino, pequena; uniform vec3 paraU, paraV;
vec2 naMascara(vec2 p) { return vec2(dot(paraU, vec3(p, 1)), dot(paraV, vec3(p, 1))); }
float alfa(vec2 p) { return texture(mascara, naMascara(p)).r; }
float curva(float de, float ate, float x) { return smoothstep(de, ate, x); }
`;

// Um quarto do lado, só com o fundo: a cor ao quadrado vezes o que não é pessoa.
const ENCOLHER = `${COMUM}
out vec4 sai;
void main() {
  vec2 o = floor(gl_FragCoord.xy) * 4.; vec4 s = vec4(0);
  for (int k = 0; k < 4; k++) {
    vec2 p = o + vec2(k & 1, k >> 1) * 2. + 1.;
    float w = 1. - alfa(p); vec3 c = texture(imagem, min(p, destino - .5) / destino).rgb;
    s += vec4(c * c * w, w) * .25;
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

const JUNTAR = `${COMUM}
uniform sampler2D perto, largo; uniform vec2 tamanho; uniform float quanto, desfocar, ondeEsta, corte;
uniform int luzes; uniform ivec2 quais[${LUZES}]; uniform vec4 luzCor[${LUZES}], luzDir[${LUZES}]; uniform vec3 luzU[${LUZES}], luzV[${LUZES}];
out vec4 sai;
const vec3 LUMA = vec3(.2126, .7152, .0722);
float longe(vec2 p) { return texture(distancia, naMascara(p)).r; }
vec4 noFundo(sampler2D s, vec2 p) { return texture(s, p / (4. * pequena)); }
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
  vec3 atras = iluminar(sqrt(fundo), 0, p, vec2(0));
  float h = destino.x * .018;
  vec2 relevo = vec2(longe(p - vec2(h, 0)) - longe(p + vec2(h, 0)), longe(p - vec2(0, h)) - longe(p + vec2(0, h))) * 5.;
  vec3 frente = iluminar(sqrt(pessoa), 1, p, relevo);
  sai = vec4(mix(v, sqrt(max(a * frente * frente + (1. - a) * atras * atras, 0.)), quanto), 1);
}`;

interface Programa {
  p: WebGLProgram;
  u: (nome: string) => WebGLUniformLocation | null;
}

/** Usa as unidades de textura 9 a 14 (as outras são do motor da imagem e das transições) e o seu próprio quadro: não mexe no que o motor da imagem deixou posto. */
export class MotorDasCamadas {
  private readonly encolher: Programa;
  private readonly desfocar: Programa;
  private readonly junta: Programa;
  private readonly quadro: WebGLFramebuffer;
  private readonly tex: Record<"mascara" | "distancia" | "pequena" | "meio" | "perto" | "largo" | "sai", WebGLTexture>;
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
    [this.encolher, this.desfocar, this.junta] = [ENCOLHER, DESFOCAR, JUNTAR].map(programa) as [Programa, Programa, Programa];
    this.quadro = gl.createFramebuffer()!;
    const textura = () => {
      const x = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE9);
      gl.bindTexture(gl.TEXTURE_2D, x);
      for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.LINEAR);
      for (const e of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, e, gl.CLAMP_TO_EDGE);
      return x;
    };
    this.tex = { mascara: textura(), distancia: textura(), pequena: textura(), meio: textura(), perto: textura(), largo: textura(), sai: textura() };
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
  }

  /** Lê `feita`, junta as camadas e escreve o resultado em `feita` (que é o que `quadroDela` desenha). */
  juntar(feita: WebGLTexture, quadroDela: WebGLFramebuffer, z: CamadasNoQuadro, m: Mascaras, destino: [number, number], corte: number) {
    const { gl, tex } = this;
    const [w, h] = [gl.canvas.width, gl.canvas.height];
    const [sl, sa] = [Math.ceil(destino[0] / 4), Math.ceil(destino[1] / 4)];
    if (this.medida !== `${w}x${h}|${sl}x${sa}`) {
      this.medida = `${w}x${h}|${sl}x${sa}`;
      const [dentro, tipo] = this.fina ? [gl.RGBA16F, gl.HALF_FLOAT] : [gl.RGBA8, gl.UNSIGNED_BYTE];
      gl.activeTexture(gl.TEXTURE9);
      for (const x of [tex.pequena, tex.meio, tex.perto, tex.largo]) {
        gl.bindTexture(gl.TEXTURE_2D, x);
        gl.texImage2D(gl.TEXTURE_2D, 0, dentro, sl, sa, 0, gl.RGBA, tipo, null);
      }
      gl.bindTexture(gl.TEXTURE_2D, tex.sai);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    this.porMascaras(m);
    const ler = (unidade: number, x: WebGLTexture) => {
      gl.activeTexture(gl.TEXTURE0 + unidade);
      gl.bindTexture(gl.TEXTURE_2D, x);
      return unidade;
    };
    const para = (x: WebGLTexture, l: number, a: number) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.quadro);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, x, 0);
      gl.viewport(0, 0, l, a);
    };
    const comuns = ({ p, u }: Programa) => {
      gl.useProgram(p);
      gl.uniform1i(u("imagem"), ler(9, feita));
      gl.uniform1i(u("mascara"), ler(10, tex.mascara));
      gl.uniform1i(u("distancia"), ler(11, tex.distancia));
      gl.uniform2f(u("destino"), destino[0], destino[1]);
      gl.uniform2f(u("pequena"), sl, sa);
      gl.uniform3f(u("paraU"), z.m[0], z.m[1], z.m[2]);
      gl.uniform3f(u("paraV"), z.m[3], z.m[4], z.m[5]);
    };
    comuns(this.encolher);
    para(tex.pequena, sl, sa);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const { p, u } = this.desfocar;
    gl.useProgram(p);
    for (const [k, fim] of [tex.perto, tex.largo].entries()) {
      if (k === 1 && z.desfocar <= 0) break;
      gl.uniform1f(u("desvio"), z.desvios[k]);
      for (const [de, ate, x, y] of [[tex.pequena, tex.meio, 1, 0], [tex.meio, fim, 0, 1]] as const) {
        gl.uniform1i(u("de"), ler(12, de));
        gl.uniform2i(u("passo"), x, y);
        para(ate, sl, sa);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }

    const j = this.junta;
    comuns(j);
    gl.uniform1i(j.u("perto"), ler(13, tex.perto));
    gl.uniform1i(j.u("largo"), ler(14, z.desfocar > 0 ? tex.largo : tex.perto));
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
    para(tex.sai, w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // De volta para onde o motor da imagem espera encontrá-la.
    gl.activeTexture(gl.TEXTURE9);
    gl.bindTexture(gl.TEXTURE_2D, feita);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, quadroDela);
  }
}
