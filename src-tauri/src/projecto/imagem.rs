//! Imagem profissional (frente «imagem»): cor avançada, luz e efeitos por clip. Vive à parte do `AjusteDeCor` do clip,
//! que continua a ser o ajuste simples e se aplica antes. A frente «imagem» acrescenta aqui os campos de que precisar.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Imagem {
    pub clips: Vec<ImagemDoClip>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct ImagemDoClip {
    pub clip_id: String,
    pub rodas: Option<Rodas>,
    /// Pontos (entrada, saída) de 0 a 1, por ordem: todos os canais, R, G, B. Vazio = recta.
    pub curvas: [Vec<[f64; 2]>; 4],
    /// «Mudar só uma cor»; `null` = nenhuma.
    pub uma_cor: Option<UmaCor>,
    /// 0 a 100; 0 não muda. O mesmo para `cantos` (escurecer) e `grao`.
    pub nitidez: f64,
    pub cantos: f64,
    pub grao: f64,
    pub camadas: Vec<Camada>,
    /// O caminho do que se segue (a unha), para as camadas com `segue`; `null` = nada se segue.
    pub seguir: Option<Seguimento>,
}

/// Onde está a unha em cada instante. Fica guardado no projecto: o vídeo sai igual em qualquer computador.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Seguimento {
    /// `[ms no bruto, x, y]`, com x e y de 0 a 1 no fotograma do bruto, por ordem.
    pub pontos: Vec<[f64; 3]>,
    /// Instantes do bruto em que se deixou de ver (fica parado no último sítio certo). Para avisar o Davi.
    pub perdida_ms: Vec<i64>,
}

/// Muda uma cor e deixa as outras. `centro`, `largura` e `minimo` dizem qual é; `tom`, `forca` e `luz` o que lhe acontece.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct UmaCor {
    /// Tom no círculo das cores, em graus (0 = vermelho, 120 = verde, 240 = azul).
    pub centro: f64,
    /// Quantos graus para cada lado ainda contam (5 a 90).
    pub largura: f64,
    /// Quão viva a cor tem de ser para contar (0 a 1): afasta a pele e os brancos sujos.
    pub minimo: f64,
    /// Roda o tom, em graus (−60 a 60).
    pub tom: f64,
    /// −100 (sem cor) a 100.
    pub forca: f64,
    /// −100 (mais escura) a 100 (mais clara).
    pub luz: f64,
}

impl Default for UmaCor {
    fn default() -> Self {
        UmaCor { centro: 0.0, largura: 20.0, minimo: 0.2, tom: 0.0, forca: 0.0, luz: 0.0 }
    }
}

impl UmaCor {
    pub fn muda(&self) -> bool {
        self.tom != 0.0 || self.forca != 0.0 || self.luz != 0.0
    }
}

fn dentro(x: f64, min: f64, max: f64) -> f64 {
    if x.is_finite() { x.clamp(min, max) } else { 0f64.clamp(min, max) }
}

impl ImagemDoClip {
    /// Dentro dos limites (o ficheiro pode vir de fora) e sem o que não faz nada.
    pub fn limitada(mut self) -> Self {
        self.rodas = self.rodas.map(|r| Rodas {
            sombras: r.sombras.map(|x| dentro(x, -1.0, 1.0)),
            meios: r.meios.map(|x| dentro(x, -1.0, 1.0)),
            luzes: r.luzes.map(|x| dentro(x, -1.0, 1.0)),
        });
        self.rodas = self.rodas.filter(|r| *r != Rodas::default());
        for c in &mut self.curvas {
            for p in c.iter_mut() {
                *p = p.map(|x| dentro(x, 0.0, 1.0));
            }
            if c.iter().all(|p| p[0] == p[1]) {
                c.clear();
            }
        }
        self.uma_cor = self.uma_cor.map(|u| UmaCor {
            centro: dentro(u.centro, -360.0, 720.0).rem_euclid(360.0),
            largura: dentro(u.largura, 5.0, 90.0),
            minimo: dentro(u.minimo, 0.0, 1.0),
            tom: dentro(u.tom, -60.0, 60.0),
            forca: dentro(u.forca, -100.0, 100.0),
            luz: dentro(u.luz, -100.0, 100.0),
        });
        for c in &mut self.camadas {
            c.pulsar = dentro(c.pulsar, 0.0, 40.0);
            c.chaves.retain(|k| k.valor.is_finite() && k.curva.is_none_or(|b| b.iter().all(|x| x.is_finite())));
            c.chaves.sort_by_key(|k| k.tempo_ms);
            for k in &mut c.chaves {
                let (min, max) = match k.propriedade.as_str() {
                    "escala" => (0.0, 400.0),
                    "rotacao" => (-720.0, 720.0),
                    "opacidade" => (0.0, 100.0),
                    _ => (-100.0, 100.0),
                };
                k.valor = k.valor.clamp(min, max);
                k.curva = k.curva.map(|[a, b, c, d]| [a.clamp(0.0, 1.0), b.clamp(-2.0, 3.0), c.clamp(0.0, 1.0), d.clamp(-2.0, 3.0)]);
            }
        }
        if let Some(s) = &mut self.seguir {
            s.pontos.retain(|p| p.iter().all(|x| x.is_finite()));
            s.pontos.sort_by(|a, b| a[0].total_cmp(&b[0]));
        }
        for x in [&mut self.nitidez, &mut self.cantos, &mut self.grao] {
            *x = dentro(*x, 0.0, 100.0);
        }
        self
    }

    pub fn muda_a_cor(&self) -> bool {
        self.rodas.is_some_and(|r| r != Rodas::default()) || self.curvas.iter().any(|c| !c.is_empty()) || self.uma_cor.is_some_and(|u| u.muda())
    }

    /// O que uma tabela de cor não faz: passa pelo motor (`imagem::motor`).
    pub fn precisa_do_motor(&self) -> bool {
        self.nitidez > 0.0 || self.cantos > 0.0 || self.grao > 0.0 || self.tem_efeitos()
    }

    pub fn tem_efeitos(&self) -> bool {
        self.camadas.iter().any(|c| c.ligada)
    }

    pub fn muda_alguma_coisa(&self) -> bool {
        self.muda_a_cor() || self.precisa_do_motor()
    }
}

/// Sombras, meios-tons e luzes: R, G, B e brilho, de −1 a 1; 0 não muda.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Rodas {
    pub sombras: [f64; 4],
    pub meios: [f64; 4],
    pub luzes: [f64; 4],
}

/// Efeito por cima do clip.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Camada {
    pub id: String,
    /// `brilho`, `nome`, `zoom`, `po` ou `flash`.
    pub tipo: String,
    pub ligada: bool,
    pub texto: String,
    /// Cor do fundo do nome (`#RRGGBB`); `null` = rosa Hit Nails.
    pub cor: Option<String>,
    /// `normal`, `ecra` (clarear), `somar`, `escurecer` ou `sobrepor`.
    pub mistura: String,
    /// Vai atrás do caminho em `seguir`.
    pub segue: bool,
    /// Quanto cresce em cada batida da música, em % (0 a 40).
    pub pulsar: f64,
    /// Desfoque de movimento.
    pub desfoque: bool,
    pub chaves: Vec<Chave>,
}

/// Keyframe: valor de uma propriedade num instante do clip.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Chave {
    /// `x`, `y` (% do quadro, a contar do centro ou da unha), `escala` (%), `rotacao` (graus) ou `opacidade` (%). Uma
    /// propriedade sem chaves fica no valor normal; com uma só, fica sempre nesse.
    pub propriedade: String,
    pub tempo_ms: i64,
    pub valor: f64,
    /// Curva até à chave seguinte (cubic-bezier); `null` = linear.
    pub curva: Option<[f64; 4]>,
}
