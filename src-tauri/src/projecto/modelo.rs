//! O formato do projecto do HN Estúdio (versões 1 e 2). Documentado em `docs/projecto.md`.
//!
//! Regras do formato:
//! - Tempos em **milissegundos inteiros** (`_ms`): sem erros de vírgula flutuante a somar cortes.
//! - Tudo o que não se conhece fica `null` (nunca um valor inventado).
//! - Campos novos acrescentam-se com `#[serde(default)]` e sem subir a versão; só se sobe a versão quando um
//!   campo muda de significado, e então escreve-se a migração em `migracao.rs`, ou quando um valor novo não se lê num editor antigo.

use serde::{Deserialize, Serialize};

/// Identifica o ficheiro (para não abrir um JSON qualquer como projecto).
pub const FORMATO: &str = "hn-estudio-projecto";
/// Versão actual do formato: a mais nova que se sabe abrir. Só se grava a 2 quando o projecto tem o que um editor da 1 não lê (`versao_precisa`),
/// para ele dizer que é preciso actualizá-lo, em vez de dizer que o ficheiro está estragado.
pub const VERSAO: u32 = 2;
/// Extensão do ficheiro do projecto.
pub const EXTENSAO: &str = "hnestudio";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Projecto {
    pub formato: String,
    pub versao: u32,
    /// Identificador do projecto (UUID v4), estável para sempre.
    pub id: String,
    /// Data e hora (RFC 3339, UTC) de criação.
    pub criado_em: String,
    /// Data e hora (RFC 3339, UTC) da última gravação. Escrito por `gravar`.
    pub gravado_em: String,
    /// Sobe 1 a cada gravação: serve para saber qual de duas cópias é a mais recente.
    #[serde(default)]
    pub revisao: u64,
    pub peca: Peca,
    pub destino: Destino,
    /// Quem escolheu `destino.fps`: `auto` (segue os brutos, `ecras/corte/cadencia.ts`), `davi`, ou vazio num projecto de antes
    /// disto, onde não se mexe.
    #[serde(default)]
    pub cadencia_por: String,
    /// Para que serve o vídeo (`ia/objectivo.rs`). Vazio = por definir.
    #[serde(default)]
    pub objectivo: Objectivo,
    #[serde(default)]
    pub brutos: Vec<Bruto>,
    #[serde(default)]
    pub linha_do_tempo: LinhaDoTempo,
    #[serde(default)]
    pub corte: Corte,
    #[serde(default)]
    pub legendas: Legendas,
    /// Tratamento do som (ecrã Áudio). Por omissão, nenhum.
    #[serde(default)]
    pub som: Som,
    #[serde(default)]
    pub capa: Option<Capa>,
    /// Título de abertura, nome em baixo e fecho com logo (F4, `motion/mod.rs`). Tudo desligado por omissão.
    #[serde(default)]
    pub motion: Motion,
    /// O que a IA viu e decidiu (`ia.rs`, frente «olhos»).
    #[serde(default)]
    pub ia: super::ia::Ia,
    /// Batidas e quem manda nos cortes (`ritmo.rs`, frente «ritmo»).
    #[serde(default)]
    pub ritmo: super::ritmo::Ritmo,
    /// Cor avançada, luz e efeitos por clip (`imagem.rs`, frente «imagem»).
    #[serde(default)]
    pub imagem: super::imagem::Imagem,
    /// Efeitos sonoros e vozes feitas por IA, presos a um plano (`corte::sons`).
    #[serde(default)]
    pub sons: Vec<SomSolto>,
    /// Aulas gravadas por várias câmaras ao mesmo tempo (`camaras.rs`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub gravacoes: Vec<super::camaras::Gravacao>,
    /// Num vídeo curto tirado de uma gravação comprida: de onde saiu (`corte/excerto.rs`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origem: Option<Origem>,
}

/// A gravação de que se tirou um vídeo curto. O ficheiro do curto é um bocado dela que começa um pouco antes do que se escolheu e acaba um pouco
/// depois, porque a imagem não se pode cortar em qualquer sítio sem a estragar. Aí o som está calado, e esses bocados saem do vídeo como pausas.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Origem {
    /// O projecto da gravação, neste computador.
    pub caminho: String,
    pub titulo: String,
    /// Onde fica no bruto de lá, em ms.
    pub inicio_ms: i64,
    pub fim_ms: i64,
    /// O ficheiro do som cortado, neste projecto, e o que é do trecho nele, em ms. Outros vídeos que se juntem depois não têm pontas a mais.
    pub bruto_id: String,
    pub ouve_se_ms: [i64; 2],
}

/// Um som por cima do vídeo. Fica preso a um instante de um plano: se os cortes antes dele mudarem, anda com ele.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct SomSolto {
    pub id: String,
    /// `efeito` ou `voz`: debaixo de uma voz, o resto do som baixa.
    pub tipo: String,
    pub caminho: String,
    pub nome: String,
    pub duracao_ms: i64,
    pub clip_id: String,
    /// O instante do bruto desse plano em que o som começa.
    pub no_bruto_ms: i64,
    /// Acerto à mão, dB (0 = o volume certo ao lado do resto).
    pub volume_db: f64,
    pub origem: Option<String>,
    pub licenca: Option<String>,
    pub certificado: Option<String>,
    pub feito_com_ia: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Motion {
    /// Por cima do vídeo, desde o início.
    pub abertura: ElementoMotion,
    /// Nome e função, por cima das legendas.
    pub nome: ElementoMotion,
    /// Cartão com o logo: acrescenta tempo no fim, não tapa o vídeo.
    pub fecho: ElementoMotion,
    /// Aberturas de capítulo e nomes de passo, por cima do princípio de uma parte (`motion::pecas`).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub pecas: Vec<PecaDoMotion>,
    /// O logótipo pequeno, do princípio ao fim do vídeo. `None`: ainda ninguém o pôs nem tirou.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub marca: Option<MarcaPequena>,
}

/// Do elemento só se usam `ligado`, `logo_id`, `imagem` e `desenho`: está sempre no mesmo sítio e não tem tempos.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct MarcaPequena {
    /// `davi` quando ele a ligou, desligou ou lhe escolheu o logótipo. Até lá, segue o objectivo (`ecras/motion/marcaPequena.ts`).
    pub por: String,
    #[serde(flatten)]
    pub elemento: ElementoMotion,
}

/// Uma peça entre partes. Fica presa ao que se filmou e não à linha do tempo: remontar ou trocar planos leva-a atrás.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct PecaDoMotion {
    pub id: String,
    /// `capitulo`, `passo`, `frase` ou `nome`. Um tipo que esta versão não conhece guarda-se e não se vê.
    pub tipo: String,
    pub bruto_id: String,
    /// O instante do bruto onde a parte começa.
    pub no_bruto_ms: i64,
    /// `ia` (aceite como se propôs) ou `davi`.
    pub por: String,
    /// `texto` é o título ou o nome do passo ou da pessoa; `texto_2`, o número ou o que a pessoa faz. `inicio_ms` não se usa.
    #[serde(flatten)]
    pub elemento: ElementoMotion,
}

impl Default for Motion {
    fn default() -> Self {
        Motion {
            abertura: ElementoMotion::default(),
            nome: ElementoMotion { inicio_ms: 3000, duracao_ms: 3500, ..Default::default() },
            fecho: ElementoMotion { duracao_ms: 2000, ..Default::default() },
            pecas: vec![],
            marca: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct ElementoMotion {
    pub ligado: bool,
    /// Texto principal. No título, a palavra entre `*asteriscos*` leva a cor da marca.
    pub texto: String,
    /// Segunda linha (função da pessoa; chamada do fecho).
    pub texto_2: String,
    /// Na linha do tempo. Sem uso no fecho, que começa quando o corte acaba.
    pub inicio_ms: i64,
    pub duracao_ms: i64,
    /// Cor da marca escolhida (`#RRGGBB`); `null` = a primeira da marca.
    pub cor: Option<String>,
    /// Logo da marca no Hub (no fecho e na marca pequena); `null` = o primeiro que sirva.
    pub logo_id: Option<String>,
    /// PNG transparente do tamanho do destino, desenhado pelo ecrã Motion.
    pub imagem: Option<String>,
    /// Com que textos, cor, logo e medidas se desenhou `imagem`; `null` = por desenhar.
    pub desenho: Option<String>,
}

impl Default for ElementoMotion {
    fn default() -> Self {
        ElementoMotion {
            ligado: false,
            texto: String::new(),
            texto_2: String::new(),
            inicio_ms: 0,
            duracao_ms: 2500,
            cor: None,
            logo_id: None,
            imagem: None,
            desenho: None,
        }
    }
}

/// Tratamento do som da peça (ver `corte::som`). Os originais não se tocam.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Som {
    /// Limpar o ruído de fundo.
    #[serde(default)]
    pub limpar: Limpeza,
    /// Realçar a voz: mais presença e frases com volumes mais próximos.
    #[serde(default)]
    pub realcar: bool,
    /// Volume da voz em relação à música, dB (soma-se ao `volume_db` da música; sem música não se nota, porque o volume
    /// final é sempre o do destino).
    #[serde(default)]
    pub voz_db: f64,
    /// Som profissional da voz (o som dos brutos) e da música. Neutro por omissão.
    #[serde(default)]
    pub voz: Pista,
    #[serde(default)]
    pub musica: Pista,
    /// O som da sala continua de um plano para o outro (`ritmo::desenho`). Ligado nos projectos novos.
    #[serde(default)]
    pub ambiente: bool,
    /// Os sons próprios de um vídeo de publicidade. `null` = ainda ninguém os pôs, e não há nenhum.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub momentos: Option<Momentos>,
}

/// O que soa num vídeo de publicidade além da música (`ritmo::momentos`). O sítio de cada um não se guarda: vem da linha do tempo.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Momentos {
    /// A luz a acender, no princípio.
    pub luz: super::imagem::SomDaTransicao,
    /// O último plano a entrar: a gama toda.
    pub gama: super::imagem::SomDaTransicao,
    /// O logótipo, no cartão do fim.
    pub logotipo: super::imagem::SomDaTransicao,
    /// A música acaba numa batida, no logótipo, em vez de descer devagar.
    pub fecho_da_musica: bool,
}

impl Default for Momentos {
    fn default() -> Self {
        let som = super::imagem::SomDaTransicao::default;
        Momentos { luz: som(), gama: som(), logotipo: som(), fecho_da_musica: true }
    }
}

/// Equalizador, compressor, «s» e eco de uma pista (separador Som, Profissional). Tudo a 0 = não muda.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Pista {
    /// Graves (90 Hz), corpo (350 Hz), presença (2,5 kHz) e brilho (9 kHz), de −12 a 12 dB.
    pub eq: [f64; 4],
    /// 0 a 100: aproxima o baixo do alto.
    pub comp: f64,
    /// 0 a 100: suaviza os «s». Só na voz.
    pub ess: f64,
    /// 0 a 100: o som de uma sala pequena.
    pub eco: f64,
}

impl Pista {
    /// Dentro dos limites (o ficheiro pode vir de fora) e sem lixo.
    pub fn limitada(self) -> Self {
        let l = |x: f64, min: f64, max: f64| if x.is_finite() { x.clamp(min, max) } else { 0.0 };
        Pista { eq: self.eq.map(|g| l(g, -12.0, 12.0)), comp: l(self.comp, 0.0, 100.0), ess: l(self.ess, 0.0, 100.0), eco: l(self.eco, 0.0, 100.0) }
    }
    pub fn neutra(&self) -> bool {
        self.limitada() == Pista::default()
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Limpeza {
    #[default]
    Nao,
    Pouco,
    Muito,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Objectivo {
    /// `tecnica`, `aula`, `humor`… (`ia/objectivos.json`). Lista aberta: um código desconhecido trata-se como `outro`.
    pub codigo: String,
    /// Só no `outro`: o objectivo por palavras do Davi.
    pub texto: String,
    /// `ia` = proposto pelo editor, muda com o que se vir; `davi` = escolhido, não se mexe.
    pub por: String,
}

/// A peça do Hub a que o projecto pertence. Lida do Hub (F3); o editor não a refaz.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Peca {
    /// `id` da peça no Hub. `null` enquanto o projecto não estiver ligado a uma peça.
    #[serde(default)]
    pub id_hub: Option<String>,
    #[serde(default)]
    pub titulo: String,
    /// Marca (do Marketing → Marcas do Hub). Só o nome/id; a marca não se copia.
    #[serde(default)]
    pub marca: Option<String>,
    /// Pasta da peça no Drive (`drive_folder_id` da peça no Hub).
    #[serde(default)]
    pub drive_pasta_id: Option<String>,
}

/// Para onde vai o vídeo. Vem fechado da peça do Hub; a tabela dos destinos vive no Hub.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Destino {
    /// Código do destino no Hub (ex.: `reels`).
    pub codigo: String,
    pub nome: String,
    pub largura: u32,
    pub altura: u32,
    /// Imagens por segundo do ficheiro final.
    pub fps: f64,
    /// `h264` na fase 1.
    pub codec_video: String,
    /// Volume integrado alvo (LUFS). Reels: −14.
    pub volume_lufs: f64,
    /// Pico real máximo (dBTP).
    #[serde(default = "pico_real_por_omissao")]
    pub pico_real_dbtp: f64,
}

fn pico_real_por_omissao() -> f64 {
    -1.0
}

impl Destino {
    /// Destino por omissão até a peça do Hub dizer outro: Reels 1080×1920, H.264, −14 LUFS.
    pub fn reels() -> Self {
        Destino {
            codigo: "reels".into(),
            nome: "Instagram Reels".into(),
            largura: 1080,
            altura: 1920,
            fps: 30.0,
            codec_video: "h264".into(),
            volume_lufs: -14.0,
            pico_real_dbtp: -1.0,
        }
    }
}

/// Um ficheiro filmado, importado do computador.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Bruto {
    pub id: String,
    /// Nome do ficheiro original (ex.: `C0012.MP4`).
    pub nome: String,
    pub original: Original,
    /// Cópia comprimida que sobe para o Drive (só os brutos que estão na linha do tempo).
    #[serde(default)]
    pub comprimido: Option<Comprimido>,
    pub media: Media,
    /// Cena e take lidos da claquete QR (F2). `null` se não houver.
    #[serde(default)]
    pub claquete: Option<Claquete>,
    /// Silêncio da sala no início do bruto (≥ 4,5 s sem fala logo no primeiro segundo), em ms do bruto — amostra de
    /// ruído para limpar o som mais tarde. Detectado pela F2; `null` se não houver.
    #[serde(default)]
    pub ruido_da_sala: Option<Trecho>,
}

/// Um trecho de um bruto, em ms.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Trecho {
    pub inicio_ms: i64,
    pub fim_ms: i64,
}

/// Onde está o original (disco externo do Davi).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Original {
    /// Caminho absoluto no computador onde foi importado.
    pub caminho: String,
    /// Nome do disco (etiqueta do volume), para avisar «liga o disco X» ao reabrir. `null` se não se souber.
    #[serde(default)]
    pub disco: Option<String>,
    pub tamanho_bytes: u64,
    /// Data de modificação do ficheiro (RFC 3339), para reconhecer o mesmo ficheiro noutro caminho.
    #[serde(default)]
    pub modificado_em: Option<String>,
    /// Resumo do conteúdo (`ia::guardado::chave`): é por ele que se sabe, noutro disco, que o ficheiro é o mesmo. `null` nos importados antes de haver.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resumo: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Comprimido {
    /// Caminho local da cópia comprimida, se já existir.
    #[serde(default)]
    pub caminho: Option<String>,
    /// Ficheiro no Drive (id), quando já subiu.
    #[serde(default)]
    pub drive_id: Option<String>,
    /// Nome do ficheiro (`corte::arquivo::nome_da_copia`): o mesmo em qualquer computador e no Drive.
    #[serde(default)]
    pub nome: Option<String>,
    #[serde(default)]
    pub tamanho_bytes: Option<u64>,
    #[serde(default)]
    pub codec: Option<String>,
    /// Bits por componente (10; 8 só num bruto que não é log, em computadores sem codificador de 10 bits).
    #[serde(default)]
    pub bits: Option<u32>,
    #[serde(default)]
    pub largura: Option<u32>,
    #[serde(default)]
    pub altura: Option<u32>,
}

/// O que o ffprobe leu do ficheiro.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Media {
    pub duracao_ms: i64,
    #[serde(default)]
    pub largura: Option<u32>,
    #[serde(default)]
    pub altura: Option<u32>,
    /// Imagens por segundo como fracção (ex.: 30000/1001).
    #[serde(default)]
    pub fps_num: Option<u32>,
    #[serde(default)]
    pub fps_den: Option<u32>,
    #[serde(default)]
    pub codec_video: Option<String>,
    /// Bits por componente (8, 10…).
    #[serde(default)]
    pub bits: Option<u32>,
    /// Rotação em graus pedida pelo ficheiro (telemóveis).
    #[serde(default)]
    pub rotacao: i32,
    #[serde(default)]
    pub cor: Cor,
    #[serde(default)]
    pub audio: Option<AudioInfo>,
}

impl Media {
    /// Largura e altura como o vídeo se vê: um telemóvel grava deitado e pede ao leitor que o rode.
    pub fn medidas(&self) -> Option<(u32, u32)> {
        let (l, a) = (self.largura.filter(|v| *v > 0)?, self.altura.filter(|v| *v > 0)?);
        Some(if self.rotacao.rem_euclid(180) == 90 { (a, l) } else { (l, a) })
    }
}

/// Curva e espaço de cor do bruto.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Cor {
    /// `s-log3`, `rec709`, `hlg`… ou `null` se não se souber.
    #[serde(default)]
    pub curva: Option<String>,
    /// `s-gamut3.cine`, `s-gamut3`, `rec709`… ou `null`.
    #[serde(default)]
    pub gamut: Option<String>,
    /// De onde veio a informação: `xml-sony` (ficheiro M01.XML ao lado), `xml-sony-embutido` (dentro do MP4),
    /// `ffprobe` (etiquetas do ficheiro), `manual` (escolhido pelo Davi).
    #[serde(default)]
    pub fonte: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct AudioInfo {
    pub canais: u32,
    pub taxa_hz: u32,
    #[serde(default)]
    pub codec: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Claquete {
    #[serde(default)]
    pub cena: Option<String>,
    #[serde(default)]
    pub take: Option<u32>,
    /// Plano (ex.: «B»).
    #[serde(default)]
    pub plano: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LinhaDoTempo {
    pub faixas: Vec<Faixa>,
    /// O Davi editou os clips à mão: as decisões passam a mexer só no trecho delas, sem remontar tudo.
    #[serde(default)]
    pub editada_a_mao: bool,
}

impl Default for LinhaDoTempo {
    fn default() -> Self {
        LinhaDoTempo {
            editada_a_mao: false,
            faixas: vec![
                Faixa { id: "v1".into(), tipo: TipoFaixa::Video, nome: "Vídeo 1".into(), clips: vec![], mudo: false, musica: None },
                Faixa { id: "a1".into(), tipo: TipoFaixa::Audio, nome: "Voz".into(), clips: vec![], mudo: false, musica: None },
            ],
        }
    }
}

/// Música de uma faixa de áudio (ver `corte::musica`). A voz fica sempre por cima.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Musica {
    /// Caminho do ficheiro no computador (mp3, wav, m4a…). O repositório nunca leva músicas.
    pub caminho: String,
    pub nome: String,
    /// Duração do ficheiro (ffprobe).
    pub duracao_ms: i64,
    /// Ponto do ficheiro onde a música começa a tocar.
    #[serde(default)]
    pub inicio_no_ficheiro_ms: i64,
    /// Volume da música em relação à voz (dB; −10 = 10 dB abaixo; acima de 0 conta como 0).
    #[serde(default = "musica_volume_db")]
    pub volume_db: f64,
    /// Entrada suave (fade in), ms.
    #[serde(default = "musica_entrada_ms")]
    pub entrada_ms: i64,
    /// Saída suave (fade out), ms.
    #[serde(default = "musica_saida_ms")]
    pub saida_ms: i64,
    /// Quanto a música baixa enquanto se fala (dB).
    #[serde(default = "musica_baixar_db")]
    pub baixar_db: f64,
    /// Quanto sobe quando ninguém fala durante uns segundos (dB; 0 = não sobe). Nunca passa a voz.
    #[serde(default = "musica_subir_db")]
    pub subir_db: f64,
}

fn musica_volume_db() -> f64 {
    -10.0
}
fn musica_entrada_ms() -> i64 {
    1000
}
fn musica_saida_ms() -> i64 {
    2000
}
fn musica_subir_db() -> f64 {
    8.0
}
fn musica_baixar_db() -> f64 {
    12.0
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TipoFaixa {
    Video,
    Audio,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Faixa {
    pub id: String,
    pub tipo: TipoFaixa,
    pub nome: String,
    #[serde(default)]
    pub clips: Vec<Clip>,
    #[serde(default)]
    pub mudo: bool,
    /// Faixa de áudio com música (ficheiro escolhido pelo Davi). Não tem clips: toca desde o início da
    /// linha do tempo. `null` nas outras faixas.
    #[serde(default)]
    pub musica: Option<Musica>,
}

/// Um pedaço de um bruto colocado na linha do tempo.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Clip {
    pub id: String,
    pub bruto_id: String,
    /// Ponto de entrada no bruto.
    pub entrada_ms: i64,
    /// Ponto de saída no bruto (exclusivo).
    pub saida_ms: i64,
    /// Onde começa na linha do tempo.
    pub posicao_ms: i64,
    #[serde(default = "um")]
    pub velocidade: f64,
    /// Ajuste de cor feito à mão. `null` = só a conversão técnica (a cor da unha é a real).
    #[serde(default)]
    pub cor: Option<AjusteDeCor>,
    /// Que câmara se vê (`camaras.rs`), numa aula com várias. `null` = a que dá o som. Lê-se com `crate::camaras::imagem`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub camara: Option<String>,
    /// Ouve-se este plano e vê-se outro ficheiro por cima dele. Ganha à câmara, e também se lê com `crate::camaras::imagem`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub por_cima: Option<PorCima>,
}

/// O que se vê por cima de quem fala, sempre à velocidade normal.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct PorCima {
    pub bruto_id: String,
    /// Onde começa neste ficheiro. Partir ou aparar o plano pelo princípio anda com isto (`Clip::com_trecho`; no ecrã, `comTrecho`).
    pub inicio_ms: i64,
    /// O `id` do plano de quem fala que está aqui: tirado o de cima, volta a ser ele, com a cor e os efeitos que tinha.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub plano: String,
    /// A cor desse plano, para voltar com ele. A do `Clip` é a do que se vê.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cor: Option<AjusteDeCor>,
    /// Só nos planos como se vêem (`camaras::imagens`), nunca no projecto: a imagem continua a do plano de antes.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub continua: bool,
}

fn um() -> f64 {
    1.0
}

/// Ajuste simples de cor de um clip, por cima do Rec.709. As contas estão em `corte/cor.rs` e `corDoClip.ts`, iguais.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct AjusteDeCor {
    /// Em stops: −2 a +2; 0 não muda.
    #[serde(default)]
    pub exposicao: f64,
    /// 0,5 a 1,5; 1 não muda.
    #[serde(default = "um")]
    pub contraste: f64,
    /// −100 (mais fria) a +100 (mais quente); 0 não muda.
    #[serde(default)]
    pub temperatura: f64,
    /// −100 (mais verde) a +100 (mais magenta); 0 não muda.
    #[serde(default)]
    pub tinta: f64,
    /// 0 (sem cor) a 2; 1 não muda.
    #[serde(default = "um")]
    pub saturacao: f64,
}

impl Default for AjusteDeCor {
    fn default() -> Self {
        AjusteDeCor { exposicao: 0.0, contraste: 1.0, temperatura: 0.0, tinta: 0.0, saturacao: 1.0 }
    }
}

impl AjusteDeCor {
    /// Dentro dos limites (o ficheiro pode vir de fora) e sem lixo.
    pub fn limitado(self) -> Self {
        let l = |x: f64, min: f64, max: f64, sem: f64| if x.is_finite() { x.clamp(min, max) } else { sem };
        AjusteDeCor {
            exposicao: l(self.exposicao, -2.0, 2.0, 0.0),
            contraste: l(self.contraste, 0.5, 1.5, 1.0),
            temperatura: l(self.temperatura, -100.0, 100.0, 0.0),
            tinta: l(self.tinta, -100.0, 100.0, 0.0),
            saturacao: l(self.saturacao, 0.0, 2.0, 1.0),
        }
    }
}

impl Clip {
    /// Duração na linha do tempo, já com a velocidade.
    pub fn duracao_ms(&self) -> i64 {
        ((self.saida_ms - self.entrada_ms) as f64 / self.velocidade).round() as i64
    }

    /// Só este trecho do plano (ou mais do que ele), com o que se vê por cima a continuar no mesmo sítio. A mesma conta em `comTrecho`
    /// (`src/ecras/corte/edicao.ts`).
    pub fn com_trecho(&self, entrada_ms: i64, saida_ms: i64) -> Clip {
        let passou = ((entrada_ms - self.entrada_ms) as f64 / self.velocidade).round() as i64;
        let por_cima = self.por_cima.clone().map(|x| PorCima { inicio_ms: (x.inicio_ms + passou).max(0), ..x });
        Clip { entrada_ms, saida_ms, por_cima, ..self.clone() }
    }

    /// O que `c` mostra e diz vem logo a seguir ao que este mostra e diz: juntos num só, não se perde nada.
    pub fn segue_se(&self, c: &Clip) -> bool {
        (&self.bruto_id, self.saida_ms, self.velocidade, &self.camara) == (&c.bruto_id, c.entrada_ms, c.velocidade, &c.camara) && self.com_trecho(c.entrada_ms, c.saida_ms).por_cima == c.por_cima
    }

    /// Entre este e `c` não há corte no que se ouve: só entra, ou sai, um plano por cima de quem fala (no ecrã, `soTapa` em `edicao.ts`).
    pub fn so_tapa(&self, c: &Clip) -> bool {
        (self.por_cima.is_some() || c.por_cima.is_some()) && (&self.bruto_id, self.saida_ms) == (&c.bruto_id, c.entrada_ms)
    }

    /// Como se vê (`camaras::imagens`), a imagem continua a do plano de antes: nem o primeiro fotograma se prende à entrada.
    pub fn continua(&self) -> bool {
        self.por_cima.as_ref().is_some_and(|x| x.continua)
    }

    /// O ajuste de cor, se mudar alguma coisa.
    pub fn cor_a_aplicar(&self) -> Option<AjusteDeCor> {
        self.cor.map(AjusteDeCor::limitado).filter(|c| *c != AjusteDeCor::default())
    }
}

/// Resultado da análise automática: transcrição e sugestões de corte. O Davi aceita ou recusa cada uma.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Corte {
    #[serde(default)]
    pub transcricoes: Vec<Transcricao>,
    #[serde(default)]
    pub sugestoes: Vec<Sugestao>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Transcricao {
    pub bruto_id: String,
    /// Motor usado (ex.: `whisper.cpp ggml-small`).
    pub motor: String,
    /// Quando o motor respondeu (RFC 3339, UTC). Corrigir texto à mão não o muda. Vazio nos projectos antigos.
    #[serde(default)]
    pub feita_em: String,
    #[serde(default)]
    pub lingua: Option<String>,
    #[serde(default)]
    pub palavras: Vec<Palavra>,
    /// Silêncios do som do bruto `[início, fim]` em ms (ffmpeg `silencedetect`). As pausas sugeridas saem daqui.
    #[serde(default)]
    pub silencios_ms: Vec<[i64; 2]>,
    /// O que o Claude propôs sobre esta transcrição (takes, legendas). `null` se não correu (sem chave, recusa…):
    /// então os takes vêm das regras locais.
    #[serde(default)]
    pub claude: Option<AnaliseClaude>,
}

/// Análise do Claude sobre a transcrição (nunca sobre o áudio). Os tempos são os do Scribe, no bruto.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct AnaliseClaude {
    pub modelo: String,
    /// Com que objectivo se leu; vazio = sem nenhum.
    #[serde(default)]
    pub objectivo: String,
    /// Trechos propostos para cortar (tentativas falhadas/repetidas).
    #[serde(default)]
    pub takes: Vec<TrechoProposto>,
    /// Início (no bruto) de cada legenda proposta.
    #[serde(default)]
    pub inicios_legenda_ms: Vec<i64>,
    /// Quantas palavras foram corrigidas (já aplicadas em `palavras`; tempos intactos).
    #[serde(default)]
    pub correccoes: usize,
    /// Cada correcção, para mostrar ao Davi: onde (ms no bruto), o que o Scribe ouviu e o que ficou.
    #[serde(default)]
    pub alteracoes: Vec<Alteracao>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Alteracao {
    pub inicio_ms: i64,
    pub antes: String,
    pub depois: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct TrechoProposto {
    pub inicio_ms: i64,
    pub fim_ms: i64,
    pub motivo: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Palavra {
    pub texto: String,
    pub inicio_ms: i64,
    pub fim_ms: i64,
    #[serde(default)]
    pub confianca: Option<f32>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TipoSugestao {
    /// Silêncio a tirar.
    Pausa,
    /// Um «hum» de quem procura a palavra, com o silêncio à volta.
    Hesitacao,
    /// Take repetido ou falhado a tirar (fica o melhor).
    TakeRepetido,
    /// Um plano, ou parte dele, que a IA escolheu deixar de fora (`ia::montar`).
    Plano,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EstadoSugestao {
    Pendente,
    Aceite,
    Recusada,
}

/// «Tirar de `inicio_ms` a `fim_ms` deste bruto», com o motivo. Nada é cortado sem o Davi aceitar.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Sugestao {
    pub id: String,
    pub tipo: TipoSugestao,
    pub bruto_id: String,
    pub inicio_ms: i64,
    pub fim_ms: i64,
    /// Explicação para o ecrã (ex.: «pausa de 1,4 s»).
    pub motivo: String,
    pub estado: EstadoSugestao,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Legendas {
    #[serde(default)]
    pub estilo: EstiloLegendas,
    #[serde(default)]
    pub blocos: Vec<BlocoLegenda>,
    /// Palavras que o Davi corrigiu à mão. A transcrição fica como foi ouvida; isto só muda o que se escreve.
    #[serde(default)]
    pub textos: Vec<TextoCorrigido>,
}

/// O texto que o Davi quer para uma palavra dita. A palavra encontra-se pelo bruto e pelo início (tempo no bruto), por
/// isso a correcção acompanha os clips quando se cortam, movem ou aparam.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct TextoCorrigido {
    pub bruto_id: String,
    pub inicio_ms: i64,
    /// O que o motor tinha ouvido (para voltar a encontrar a palavra depois de «Analisar de novo»).
    pub ouvido: String,
    /// Pode ter mais do que uma palavra; vazio = não se escreve.
    pub texto: String,
}

/// Estilo das legendas queimadas. Letra e cores configuráveis; os valores por omissão são os da marca Hit Nails.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct EstiloLegendas {
    /// Escrevem-se no vídeo. Um projecto de antes disto existir tem-nas.
    #[serde(default = "sim")]
    pub ligadas: bool,
    pub letra: String,
    pub tamanho_px: u32,
    /// Cor do texto (#RRGGBB).
    pub cor: String,
    /// Cor da palavra a ser dita (animação palavra a palavra).
    pub cor_destaque: String,
    /// Cor do contorno.
    pub cor_contorno: String,
    /// Distância do fundo do vídeo, em percentagem da altura (fora da zona dos botões das redes).
    pub margem_fundo_pct: f64,
    /// Palavras por linha, no máximo.
    pub max_palavras: u32,
    pub maiusculas: bool,
}

fn sim() -> bool {
    true
}

impl Default for EstiloLegendas {
    fn default() -> Self {
        EstiloLegendas {
            ligadas: true,
            letra: "Montserrat".into(),
            tamanho_px: 64,
            cor: "#FFFFFF".into(),
            cor_destaque: "#E60F7D".into(),
            cor_contorno: "#17171C".into(),
            // Abaixo do rosto e acima da zona dos botões e do texto das redes (~20% de baixo num Reel).
            // ⚠️ Zona dos botões não medida nos guias oficiais; afinável por peça.
            margem_fundo_pct: 25.0,
            max_palavras: 4,
            maiusculas: true,
        }
    }
}

/// Um bloco de legenda, em tempo da LINHA DO TEMPO (não do bruto).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct BlocoLegenda {
    pub inicio_ms: i64,
    pub fim_ms: i64,
    pub texto: String,
    #[serde(default)]
    pub palavras: Vec<Palavra>,
}

/// A capa (F4 escreve aqui).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Capa {
    /// Fotograma escolhido, em tempo da linha do tempo. `null` se a capa for uma imagem carregada.
    #[serde(default)]
    pub tempo_ms: Option<i64>,
    /// Caminho local da imagem final da capa.
    #[serde(default)]
    pub imagem: Option<String>,
    #[serde(default)]
    pub titulo: Option<String>,
}
