//! Imagem profissional (frente «imagem»): cor avançada, luz e efeitos por clip. Vive à parte do `AjusteDeCor` do clip,
//! que continua a ser o ajuste simples e se aplica antes. A frente «imagem» acrescenta aqui os campos de que precisar.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Imagem {
    pub clips: Vec<ImagemDoClip>,
    /// Passagens entre planos (`imagem/transicoes.rs`). Sem nenhuma, os cortes são secos.
    pub transicoes: Vec<Transicao>,
    /// O mesmo em todos os planos, por cima do que cada um tem; `null` = nenhum.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub acabamento: Option<Acabamento>,
}

/// O acabamento do vídeo todo, 0 a 100 cada (`imagem/pelicula.rs`; o grão é o de sempre).
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Acabamento {
    pub grao: f64,
    pub halo: f64,
    pub profundidade: f64,
    /// A luz de cena (`imagem/cena.rs`).
    #[serde(skip_serializing_if = "e_zero")]
    pub cena: f64,
    /// Escolhido por alguém: montar outra vez não o troca.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub escolhido: bool,
}

fn e_zero(x: &f64) -> bool {
    *x == 0.0
}

/// A passagem para um clip, a partir do que está antes dele. O que sai de facto (com a imagem que sobra) é o que
/// `imagem::transicoes::janelas` diz.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Transicao {
    /// O clip que ENTRA.
    pub clip_id: String,
    /// `movimento`, `foco`, `aproximacao` ou `luz`. Um código que esta versão não conhece é um corte seco.
    pub codigo: String,
    pub duracao_ms: i64,
    /// Que parte da duração fica antes do corte (0,2 a 0,8).
    pub corte: f64,
    /// Para onde a imagem anda, em graus: 0 direita, 90 baixo, 180 esquerda, 270 cima. Só em `movimento` e `luz`.
    pub direcao: f64,
    /// Para onde se aproxima, de 0 a 1 no quadro. Só em `aproximacao`.
    pub centro: [f64; 2],
    /// A velocidade no corte, em vezes a média (2 macia a 6 brusca). Só em `movimento` e `aproximacao`.
    pub aceleracao: f64,
    /// `ia` ou `davi`.
    pub por: String,
    pub som: SomDaTransicao,
}

impl Default for Transicao {
    fn default() -> Self {
        Transicao {
            clip_id: String::new(), codigo: String::new(), duracao_ms: 600, corte: 0.5, direcao: 180.0, centro: [0.5, 0.5], aceleracao: 4.0, por: String::new(),
            som: SomDaTransicao::default(),
        }
    }
}

/// O som da passagem (frente «ritmo»: `ritmo/transicoes_som.rs`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct SomDaTransicao {
    pub ligado: bool,
    pub volume_db: f64,
}

impl Default for SomDaTransicao {
    fn default() -> Self {
        SomDaTransicao { ligado: true, volume_db: 0.0 }
    }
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
    /// Vêm do acabamento do vídeo todo (`Imagem::acabamento`): não se guardam por plano.
    #[serde(skip_serializing_if = "e_zero")]
    pub halo: f64,
    #[serde(skip_serializing_if = "e_zero")]
    pub profundidade: f64,
    #[serde(skip_serializing_if = "e_zero")]
    pub cena: f64,
    /// Onde está o produto no fotograma do bruto (x, y, largura e altura, de 0 a 1), para a luz de cena; `null` = não se mediu.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub produto: Option<[f64; 4]>,
    pub camadas: Vec<Camada>,
    /// O caminho do que se segue (a unha), para as camadas com `segue` e para a luz; `null` = nada se segue.
    pub seguir: Option<Seguimento>,
    /// Uma luz por zona. Hoje só há a da `unha`; uma zona que esta versão não conhece guarda-se e não se desenha.
    pub luz: Vec<Luz>,
    /// Movimento de câmara dentro do plano; `null` = câmara parada.
    pub movimento: Option<Movimento>,
    /// O Davi quis a câmara parada neste plano: nenhuma montagem a volta a pôr a andar.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub parada: bool,
    /// Um trecho do plano mais devagar ou mais depressa; `null` = sempre igual.
    pub velocidade: Option<Velocidade>,
    /// Pessoa e fundo tratados à parte (`crate::camadas`); `null` = o plano é uma imagem só.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub separacao: Option<Separacao>,
    /// Tirar o tremor da câmara; `null` = nunca se mediu.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub estabilizar: Option<Estabilizacao>,
    /// Que parte do bruto se vê, se ele não tem a forma do vídeo; `null` = a do meio.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recorte: Option<Recorte>,
}

/// A parte do bruto que fica no quadro (`imagem/realizar.rs`, `ParteVista`).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Recorte {
    /// O ponto do bruto (0 a 1, já com a rotação dele) que fica ao meio do que se vê, até às bordas.
    pub centro: [f64; 2],
    /// De que bruto é: se o plano passar a mostrar outro, não vale.
    pub bruto_id: String,
    /// `ia` ou `davi`.
    pub por: String,
}

/// O caminho da câmara num trecho do bruto, medido em `imagem/estabilizar.rs`, e quanto se lhe tira de tremor.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Estabilizacao {
    pub ligada: bool,
    /// 0 a 100: quanto se tira, e até quanto se amplia para o poder tirar.
    pub forca: f64,
    /// De que bruto é o caminho: noutro não vale.
    pub bruto_id: String,
    /// Um por fotograma do bruto, por ordem: `[ms, x, y, graus]`. `x` e `y` em larguras do bruto, somados desde o primeiro.
    pub pontos: Vec<[f64; 4]>,
    /// Quanto treme, em % da largura.
    pub tremor: f64,
    /// `boa`, ou `fraca` se em muitos fotogramas não se percebeu a câmara (fundo liso, ou tapado).
    pub qualidade: String,
    /// `ia` ou `davi`.
    pub por: String,
}

impl Estabilizacao {
    pub fn faz_alguma_coisa(&self) -> bool {
        self.ligada && self.forca >= 1.0 && self.pontos.len() > 4
    }

    /// Dentro dos limites e por ordem: o ficheiro pode vir de fora.
    pub fn limitada(mut self) -> Self {
        self.forca = dentro(self.forca, 0.0, 100.0);
        self.pontos.retain(|p| p.iter().all(|x| x.is_finite()));
        self.pontos.sort_by(|a, b| a[0].total_cmp(&b[0]));
        self
    }
}

/// O plano separado em camadas: o que se faz a cada uma. As máscaras não vão no projecto: refazem-se a partir do bruto.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Separacao {
    pub ligada: bool,
    /// O trecho do bruto que se analisou. Fora dele não há camadas.
    pub bruto_id: String,
    pub de_ms: i64,
    pub ate_ms: i64,
    /// `boa`, `fraca` ou `ma` (não se usa: fica a luz oval), e porquê, numa frase.
    pub qualidade: String,
    pub porque: String,
    /// `mesa` se o que se separou foram as mãos da mesa; senão, a pessoa do fundo.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub tipo: String,
    /// Há quem esteja à frente da pessoa (o público de uma aula).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub frente: bool,
    /// O ambiente escolhido (`suave`, `estudio`, `marca`) ou vazio, se foi mudado à mão.
    pub ambiente: String,
    /// Força de todas as luzes, 0 a 100.
    pub forca: f64,
    /// Quanto desfoca o fundo, 0 a 100.
    pub desfocar: f64,
    pub luzes: Vec<LuzDaCamada>,
    /// O foco por distância; ligado, manda ele e não `desfocar`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub foco: Option<Foco>,
    /// `ia` ou `davi`.
    pub por: String,
}

/// Abrandar um gesto ou acelerar uma espera (`imagem/tempo.rs`). Tempos no clip, a contar do princípio dele. O clip dura o mesmo.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Velocidade {
    pub inicio_ms: i64,
    pub fim_ms: i64,
    /// Vezes a velocidade do plano: 0,5 = metade, 2 = o dobro. O que se usa é limitado ao que o bruto dá.
    pub quanto: f64,
    /// Porque muda, dito ao Davi.
    pub porque: String,
    /// `ia` ou `davi`.
    pub por: String,
}

impl Default for Velocidade {
    fn default() -> Self {
        Velocidade { inicio_ms: 0, fim_ms: 0, quanto: 1.0, porque: String::new(), por: "davi".into() }
    }
}

/// A câmara a mexer dentro de um plano (`imagem/realizar.rs`). Tempos no clip, a contar do princípio dele.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Movimento {
    /// `aproximar`, `golpe` (depressa, numa palavra), `recuar`, `acompanhar` (segue o caminho em `seguir`) ou `fixar` (quieta, com o
    /// `foco` posto em `alvo`: o mesmo enquadramento de passo para passo) ou `abrir` (um recorte apertado que recua devagar, com o `foco` em
    /// `alvo`: só no plano que abre um vídeo de publicidade).
    pub tipo: String,
    pub inicio_ms: i64,
    pub fim_ms: i64,
    /// Tamanho com a câmara mais perto (1,05 a 1,6; em `abrir`, até 3,5). O que se usa é limitado ao que o bruto dá.
    pub quanto: f64,
    /// O que fica no mesmo sítio enquanto se aproxima, de 0 a 1 no fotograma do bruto.
    pub foco: [f64; 2],
    /// Só em `fixar` e `abrir`: onde fica o `foco`, de 0 a 1 no quadro do vídeo.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alvo: Option<[f64; 2]>,
    /// Cubic-bezier; `null` = a do tipo.
    pub curva: Option<[f64; 4]>,
    pub desfoque: bool,
    /// Porque se mexe, dito ao Davi.
    pub porque: String,
    /// `ia` ou `davi`.
    pub por: String,
}

impl Default for Movimento {
    fn default() -> Self {
        Movimento {
            tipo: String::new(), inicio_ms: 0, fim_ms: 0, quanto: 1.12, foco: [0.5, 0.5], alvo: None, curva: None, desfoque: true, porque: String::new(),
            por: String::new(),
        }
    }
}

/// O que está nítido ao longo do plano.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Foco {
    pub ligado: bool,
    /// Quanto desfoca o que não está nítido, 0 a 100.
    pub abertura: f64,
    /// Por ordem de tempo. Sem nenhuma, o foco está na pessoa.
    pub chaves: Vec<ChaveDoFoco>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct ChaveDoFoco {
    /// No clip, a contar do princípio dele.
    pub tempo_ms: i64,
    /// A distância que fica nítida, de 0 (o mais longe) a 1; `null` = na pessoa, esteja ela onde estiver.
    pub onde: Option<f64>,
    /// Curva até à seguinte (cubic-bezier); `null` = linear.
    pub curva: Option<[f64; 4]>,
}

impl Separacao {
    /// Está ligada e a análise serviu.
    pub fn serve(&self) -> bool {
        self.ligada && matches!(self.qualidade.as_str(), "boa" | "fraca") && self.ate_ms > self.de_ms
    }
    /// Serve e muda alguma coisa por si.
    pub fn faz_alguma_coisa(&self) -> bool {
        self.serve() && (self.desfocar > 0.0 || self.foco.as_ref().is_some_and(|f| f.ligado && f.abertura > 0.0) || (self.forca > 0.0 && self.luzes.iter().any(LuzDaCamada::faz_alguma_coisa)))
    }
}

/// Uma luz numa só camada.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct LuzDaCamada {
    pub id: String,
    /// `pessoa` (ou as mãos), `fundo` (ou a mesa) ou `frente`. Uma que esta versão não conhece guarda-se e não se desenha.
    pub camada: String,
    /// `principal`, `contraluz` ou `cor`.
    pub tipo: String,
    pub ligada: bool,
    /// −100 (escurece) a 100.
    pub forca: f64,
    /// Fria a quente e verde a magenta, −100 a 100.
    pub temperatura: f64,
    pub tinta: f64,
    /// Só no tipo `cor`: `#RRGGBB`.
    pub cor: String,
    /// Largura da mancha de luz, em % da largura do vídeo; 0 = a camada toda.
    pub tamanho: f64,
    pub suavidade: f64,
    /// Centro da mancha, em % do quadro a contar do meio.
    pub x: f64,
    pub y: f64,
    /// De onde vem, em graus: 0 direita, 90 baixo, 180 esquerda, 270 cima.
    pub angulo: f64,
    /// Quanto segue o relevo da pessoa, 0 a 100 (só `principal`).
    pub relevo: f64,
}

impl Default for LuzDaCamada {
    fn default() -> Self {
        LuzDaCamada {
            id: String::new(), camada: "pessoa".into(), tipo: "principal".into(), ligada: true, forca: 0.0, temperatura: 0.0, tinta: 0.0,
            cor: String::new(), tamanho: 0.0, suavidade: 70.0, x: 0.0, y: 0.0, angulo: 215.0, relevo: 0.0,
        }
    }
}

impl LuzDaCamada {
    fn faz_alguma_coisa(&self) -> bool {
        self.ligada && matches!(self.camada.as_str(), "pessoa" | "fundo" | "frente") && (self.forca != 0.0 || self.temperatura != 0.0 || self.tinta != 0.0)
    }
}

/// Uma luz numa zona do plano. A da `unha` é uma oval suave que vai atrás do caminho em `seguir`, seja o que for que se
/// segue (`Seguimento::assunto`): o nome ficou de quando só havia unhas.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Luz {
    pub zona: String,
    pub ligada: bool,
    /// 0 a 100: quanto clareia a zona, e quanto escurece o que está fora dela.
    pub forca: f64,
    pub escurecer: f64,
    /// Cor da luz, de −100 a 100: fria a quente, e verde a magenta. Zero não mexe no tom do verniz.
    pub temperatura: f64,
    pub tinta: f64,
    /// Largura da oval, em % da largura do vídeo; e a altura dela, em % da largura.
    pub tamanho: f64,
    pub forma: f64,
    /// Graus.
    pub angulo: f64,
    /// 0 (contorno marcado) a 100 (a luz espalha-se).
    pub suavidade: f64,
    /// Desvio a contar da unha, em % do quadro.
    pub x: f64,
    pub y: f64,
    /// Só `opacidade`: a força ao longo do tempo, em % da força posta.
    pub chaves: Vec<Chave>,
}

impl Default for Luz {
    fn default() -> Self {
        Luz {
            zona: "unha".into(), ligada: false, forca: 0.0, escurecer: 0.0, temperatura: 0.0, tinta: 0.0, tamanho: 26.0, forma: 120.0,
            angulo: 0.0, suavidade: 60.0, x: 0.0, y: 0.0, chaves: vec![],
        }
    }
}

impl Luz {
    fn faz_alguma_coisa(&self) -> bool {
        self.ligada && self.zona == "unha" && (self.forca > 0.0 || self.escurecer > 0.0 || self.temperatura != 0.0 || self.tinta != 0.0)
    }
}

/// Onde está o que se segue (uma unha, uma cara, um produto…) em cada instante. Fica guardado no projecto: o vídeo sai igual em qualquer computador.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Seguimento {
    /// `[ms no bruto, x, y]`, com x e y de 0 a 1 no fotograma do bruto, por ordem.
    pub pontos: Vec<[f64; 3]>,
    /// Instantes do bruto em que se deixou de ver (fica parado no último sítio certo). Para avisar o Davi.
    pub perdida_ms: Vec<i64>,
    /// De quando a quando não se viu, em ms do bruto: aí a luz apaga-se. Um por cada `perdida_ms`.
    pub sem_ver_ms: Vec<[i64; 2]>,
    /// De que bruto é o caminho: noutro (uma receita, um plano trocado) não vale. Vazio = não se sabe.
    pub bruto_id: String,
    /// O que se segue: `unha`, `cara`, `maos`, `produto`, `quadro` ou `zona`. Vazio = unha (projectos de antes).
    pub assunto: String,
}

impl Seguimento {
    pub fn serve(&self, bruto_id: &str) -> bool {
        !self.pontos.is_empty() && (self.bruto_id.is_empty() || self.bruto_id == bruto_id)
    }
}

/// Dentro dos limites e por ordem.
fn limitar_chaves(chaves: &mut Vec<Chave>) {
    chaves.retain(|k| k.valor.is_finite() && k.curva.is_none_or(|b| b.iter().all(|x| x.is_finite())));
    chaves.sort_by_key(|k| k.tempo_ms);
    for k in chaves {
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
    /// Com o acabamento do vídeo todo. Do grão vale o mais forte dos dois.
    pub fn com_acabamento(mut self, a: &Acabamento) -> Self {
        self.grao = self.grao.max(a.grao);
        (self.halo, self.profundidade, self.cena) = (a.halo, a.profundidade, a.cena);
        self
    }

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
            if let Some(m) = &mut c.mascara {
                m.suavizar = dentro(m.suavizar, 0.0, 100.0);
            }
            limitar_chaves(&mut c.chaves);
        }
        for l in &mut self.luz {
            for (v, min, max) in [
                (&mut l.forca, 0.0, 100.0), (&mut l.escurecer, 0.0, 100.0), (&mut l.temperatura, -100.0, 100.0), (&mut l.tinta, -100.0, 100.0),
                (&mut l.tamanho, 5.0, 150.0), (&mut l.forma, 40.0, 250.0), (&mut l.angulo, -180.0, 180.0), (&mut l.suavidade, 0.0, 100.0),
                (&mut l.x, -100.0, 100.0), (&mut l.y, -100.0, 100.0),
            ] {
                *v = dentro(*v, min, max);
            }
            limitar_chaves(&mut l.chaves);
        }
        if let Some(m) = &mut self.movimento {
            let maximo = if m.tipo == "abrir" { crate::imagem::realizar::MAXIMO_AO_ABRIR } else { 1.6 };
            m.quanto = dentro(m.quanto, 1.0, maximo).max(1.0);
            let no_quadro = |v: [f64; 2]| v.map(|x| if x.is_finite() { x.clamp(0.0, 1.0) } else { 0.5 });
            m.foco = no_quadro(m.foco);
            m.alvo = m.alvo.map(no_quadro);
            m.curva = m.curva.filter(|c| c.iter().all(|x| x.is_finite())).map(|[a, b, c, d]| [a.clamp(0.0, 1.0), b.clamp(-0.5, 1.5), c.clamp(0.0, 1.0), d.clamp(-0.5, 1.5)]);
        }
        if let Some(s) = &mut self.separacao {
            s.forca = dentro(s.forca, 0.0, 100.0);
            s.desfocar = dentro(s.desfocar, 0.0, 100.0);
            if let Some(f) = &mut s.foco {
                f.abertura = dentro(f.abertura, 0.0, 100.0);
                f.chaves.retain(|k| k.curva.is_none_or(|b| b.iter().all(|x| x.is_finite())));
                f.chaves.sort_by_key(|k| k.tempo_ms);
                f.chaves.iter_mut().for_each(|k| k.onde = k.onde.filter(|x| x.is_finite()).map(|x| x.clamp(-0.25, 1.25)));
            }
            for l in &mut s.luzes {
                for (v, min, max) in [
                    (&mut l.forca, -100.0, 100.0), (&mut l.temperatura, -100.0, 100.0), (&mut l.tinta, -100.0, 100.0), (&mut l.tamanho, 0.0, 300.0),
                    (&mut l.suavidade, 0.0, 100.0), (&mut l.x, -100.0, 100.0), (&mut l.y, -100.0, 100.0), (&mut l.angulo, -360.0, 360.0), (&mut l.relevo, 0.0, 100.0),
                ] {
                    *v = dentro(*v, min, max);
                }
            }
        }
        self.estabilizar = self.estabilizar.map(Estabilizacao::limitada);
        self.recorte = self.recorte.map(|r| Recorte { centro: r.centro.map(|x| if x.is_finite() { x.clamp(0.0, 1.0) } else { 0.5 }), ..r });
        if let Some(s) = &mut self.seguir {
            s.pontos.retain(|p| p.iter().all(|x| x.is_finite()));
            s.pontos.sort_by(|a, b| a[0].total_cmp(&b[0]));
        }
        for x in [&mut self.nitidez, &mut self.cantos, &mut self.grao, &mut self.halo, &mut self.profundidade, &mut self.cena] {
            *x = dentro(*x, 0.0, 100.0);
        }
        self.produto = self.produto.filter(|c| c.iter().all(|x| x.is_finite() && (0.0..=1.0).contains(x)) && c[2] > 0.0 && c[3] > 0.0);
        self
    }

    pub fn muda_a_cor(&self) -> bool {
        self.rodas.is_some_and(|r| r != Rodas::default()) || self.curvas.iter().any(|c| !c.is_empty()) || self.uma_cor.is_some_and(|u| u.muda())
    }

    /// O que uma tabela de cor não faz: passa pelo motor (`imagem::motor`).
    pub fn precisa_do_motor(&self) -> bool {
        self.nitidez > 0.0 || self.cantos > 0.0 || self.grao > 0.0 || self.halo > 0.0 || self.profundidade > 0.0 || self.cena > 0.0 || self.tem_efeitos() || self.luz_da_unha().is_some() || self.movimento.as_ref().is_some_and(|m| m.quanto > 1.0)
            || self.camadas_separadas().is_some() || self.estabilizar.as_ref().is_some_and(Estabilizacao::faz_alguma_coisa)
    }

    /// A luz da unha, se estiver ligada e se souber onde está a unha: sem isso não se ilumina ao acaso.
    pub fn luz_da_unha(&self) -> Option<&Luz> {
        self.seguir.as_ref().filter(|s| !s.pontos.is_empty())?;
        self.luz.iter().find(|l| l.faz_alguma_coisa())
    }

    /// As camadas contam se tiverem luz ou desfoque, ou se um efeito só se vir numa delas.
    pub fn camadas_separadas(&self) -> Option<&Separacao> {
        self.separacao.as_ref().filter(|s| s.faz_alguma_coisa() || (s.serve() && self.camadas.iter().any(|c| c.ligada && c.mascara.is_some())))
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
    /// `brilho`, `nome`, `titulo` ou `zoom`. Um que já não exista não se desenha.
    pub tipo: String,
    pub ligada: bool,
    pub texto: String,
    /// Cor do fundo do nome (`#RRGGBB`), `null` = rosa Hit Nails; ou da letra do título, `null` = branca.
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
    /// Só se vê numa das camadas do plano, se ele estiver separado; `null` = por cima de tudo.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mascara: Option<MascaraDoEfeito>,
}

/// Onde se vê um efeito: `fundo` é por trás da pessoa.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct MascaraDoEfeito {
    /// `fundo`, `pessoa` ou `frente`. Uma que esta versão não conhece guarda-se e não esconde nada.
    pub camada: String,
    /// Em tudo menos nela.
    pub inverter: bool,
    /// 0 a 100.
    pub suavizar: f64,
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
