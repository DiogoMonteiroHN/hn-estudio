// Imagem · O motor no visor (WebGL2): aplica ao fotograma as tabelas de cor feitas no Rust (`imagem/tabelas.rs`) e o
// acabamento (nitidez, cantos, grão) com as mesmas contas da exportação (`imagem/motor.rs`). **Mudar um obriga a mudar
// o outro**; `scripts/comparar-imagem` compara os dois ponto a ponto. Aqui não se inventa cor nenhuma: só se aplica.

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
}

/** Lê o que o comando `imagem_tabelas` devolve (o formato está em `tabelas.rs`, `para_o_visor`). */
export function lerTabelas(bytes: ArrayBuffer): Tabelas {
  const v = new Float32Array(bytes);
  if (v[0] !== 1) throw new Error("tabelas de cor de outra versão");
  const [, pontos, lado, comAcerto, nitidez, cantos, grao] = v;
  let k = 16;
  const tirar = (n: number) => v.subarray(k, (k += 3 * n));
  const curva = tirar(pontos);
  const acerto = comAcerto ? tirar(pontos) : null;
  const cubo = lado ? tirar(lado ** 3) : null;
  if (k !== v.length) throw new Error("tabelas de cor incompletas");
  return { pontos, lado, matriz: v.slice(7, 16), curva, acerto, cubo, nitidez, cantos, grao };
}

const VERTICES = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1), 0, 1); }`;

// Primeira volta: põe o fotograma no quadro do destino (enche e corta ao centro) e faz a cor. A linha 0 é a de cima.
const COR = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D;
uniform sampler2D fonte, tabelas; uniform sampler3D cubo;
uniform vec2 tamanho, parte; uniform mat3 matriz; uniform int pontos, lado; uniform bool acerto; uniform float corte;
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
  vec3 c = texture(fonte, .5 + (uv - .5) * parte).rgb;
  if (uv.x >= corte) {
    c = clamp(tabela(c, 0) * matriz, 0., 1.);
    if (acerto) c = tabela(c, 1);
    if (lado > 0) c = tetraedros(c);
  }
  sai = vec4(c, 1);
}`;

// Segunda volta: nitidez, cantos e grão, em píxeis do vídeo final (`destino`), e a imagem direita no ecrã.
const ACABAMENTO = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D imagem; uniform vec2 tamanho, destino; uniform float nitidez, cantos, grao, corte; uniform uint n;
out vec4 sai;
const vec3 LUMA = vec3(.2126, .7152, .0722);
float ruido(uint x, uint y) {
  uint v = x * 0x8da6b343u ^ y * 0xd8163841u ^ n * 0xcb1ab31fu;
  v = (v ^ (v >> 15)) * 0x2c1b3c6du; v = (v ^ (v >> 12)) * 0x297a2d39u;
  return float((v ^ (v >> 15)) >> 16) / 65535.;
}
float luz(vec2 uv) { return dot(texture(imagem, uv).rgb, LUMA); }
void main() {
  vec2 uv = vec2(gl_FragCoord.x, tamanho.y - gl_FragCoord.y) / tamanho;
  vec3 c = texture(imagem, uv).rgb;
  if (uv.x >= corte) {
    if (nitidez > 0.) {
      // Binomial 5×5 em nove leituras: entre dois píxeis a placa dá a média pesada dos dois.
      vec2 d = 1.2 / destino; float borrado = 0.;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++)
        borrado += luz(uv + vec2(x, y) * d) * (x == 0 ? .375 : .3125) * (y == 0 ? .375 : .3125);
      c = clamp(c + (dot(c, LUMA) - borrado) * nitidez * 1.5, 0., 1.);
    }
    vec2 q = (uv - .5) * 2.;
    c *= 1. - cantos * .75 * smoothstep(.35, 1., sqrt(dot(q, q) * .5));
    if (grao > 0.) {
      uvec2 p = uvec2(uv * destino); float l = dot(c, LUMA);
      float s = (ruido(p.x, p.y) + ruido(p.x + 1u, p.y) + ruido(p.x, p.y + 1u) + ruido(p.x + 1u, p.y + 1u) - 2.) * sqrt(3.);
      c += s * grao * .06 * (.35 + .65 * 4. * l * (1. - l));
    }
  }
  sai = vec4(c, 1);
}`;

type Uniformes = Record<string, WebGLUniformLocation | null>;

interface Programa {
  p: WebGLProgram;
  u: Uniformes;
}
interface Partes {
  gl: WebGL2RenderingContext;
  cor: Programa;
  fim: Programa;
  tex: Record<"fonte" | "tabelas" | "cubo" | "imagem", WebGLTexture>;
  quadro: WebGLFramebuffer;
}

export class MotorDoVisor {
  private readonly partes: Partes;
  private constructor(partes: Partes) {
    this.partes = partes;
  }

  private t: Tabelas | null = null;
  private medida = "";

  /** `null` se este computador não tiver WebGL2. */
  static criar(tela: HTMLCanvasElement): MotorDoVisor | null {
    // `preserveDrawingBuffer`: os gráficos (onda, vetorscópio) e os testes leem a tela depois de desenhada.
    const gl = tela.getContext("webgl2", { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true });
    if (!gl) return null;
    const programa = (fragmento: string) => {
      const p = gl.createProgram()!;
      for (const [tipo, texto] of [[gl.VERTEX_SHADER, VERTICES], [gl.FRAGMENT_SHADER, fragmento]] as const) {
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
    };
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    return new MotorDoVisor({ gl, cor: programa(COR), fim: programa(ACABAMENTO), tex, quadro: gl.createFramebuffer()! });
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

  /**
   * Desenha o fotograma. `destino` são as medidas do vídeo final (a tela pode ter menos); `n` é o número do fotograma
   * no vídeo; à esquerda de `corte` (0 a 1) fica como estava.
   */
  desenhar(fonte: TexImageSource, medidas: [number, number], destino: [number, number], n: number, corte = 0) {
    const { gl, cor, fim, tex, quadro } = this.partes;
    const t = this.t;
    if (!t || medidas[0] === 0) return;
    const [w, h] = [gl.canvas.width, gl.canvas.height];
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, tex.imagem);
    if (this.medida !== `${w}x${h}`) {
      this.medida = `${w}x${h}`;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, quadro);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex.imagem, 0);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex.fonte);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fonte);

    const escala = Math.max(destino[0] / medidas[0], destino[1] / medidas[1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, quadro);
    gl.useProgram(cor.p);
    gl.uniform1i(cor.u.fonte, 0);
    gl.uniform1i(cor.u.tabelas, 1);
    gl.uniform1i(cor.u.cubo, 2);
    gl.uniform2f(cor.u.tamanho, w, h);
    gl.uniform2f(cor.u.parte, destino[0] / (medidas[0] * escala), destino[1] / (medidas[1] * escala));
    // As linhas da matriz são os canais de saída: no programa multiplica-se à esquerda.
    gl.uniformMatrix3fv(cor.u.matriz, false, t.matriz);
    gl.uniform1i(cor.u.pontos, t.pontos);
    gl.uniform1i(cor.u.lado, t.lado);
    gl.uniform1i(cor.u.acerto, t.acerto ? 1 : 0);
    gl.uniform1f(cor.u.corte, corte);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(fim.p);
    gl.uniform1i(fim.u.imagem, 3);
    gl.uniform2f(fim.u.tamanho, w, h);
    gl.uniform2f(fim.u.destino, destino[0], destino[1]);
    gl.uniform1f(fim.u.nitidez, t.nitidez / 100);
    gl.uniform1f(fim.u.cantos, t.cantos / 100);
    gl.uniform1f(fim.u.grao, t.grao / 100);
    gl.uniform1f(fim.u.corte, corte);
    gl.uniform1ui(fim.u.n, n);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  largar() {
    this.partes.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
