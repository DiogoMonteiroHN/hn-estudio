//! Ritmo da peça (frente «ritmo»): a música escolhe-se primeiro e o corte encaixa nas batidas. A música em si continua
//! na faixa de áudio (`Musica`); aqui ficam as batidas e quem manda nos cortes.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Ritmo {
    /// Ficheiro a que as batidas pertencem: se a música mudar, voltam a contar-se.
    pub ficheiro: Option<String>,
    pub bpm: Option<f64>,
    /// Tempos no FICHEIRO da música (somar `Musica::inicio_no_ficheiro_ms` para passar à linha do tempo).
    pub batidas_ms: Vec<i64>,
    /// As batidas fortes (primeira de cada compasso); estão também em `batidas_ms`.
    pub fortes_ms: Vec<i64>,
    /// O volume de cada compasso, onde a música se cala e onde entra com força (`ritmo::partes`). Também no ficheiro.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub compassos: Vec<Compasso>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub pausas_ms: Vec<[i64; 2]>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub entradas: Vec<Entrada>,
    /// O final a sério da música. `None` = acaba a desaparecer, ou corta a meio.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remate: Option<Remate>,
    /// Quem escolheu onde a música começa: `montagem` ou `davi` (aí não se mexe). Sem isto, um início que não seja o do ficheiro é do Davi.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inicio_por: Option<String>,
    pub manda: QuemManda,
    /// Os cortes seguem as batidas (`ritmo::encaixe`).
    pub encaixar: bool,
    /// O que a música mudou nas pontas dos planos, para se voltar à origem ao trocar de música ou desligar.
    pub acertos: Vec<Acerto>,
    /// Receita usada para montar, se houver.
    pub receita_id: Option<String>,
    /// Cor e efeitos da receita, para os planos que se montarem depois de a escolher.
    pub visual: Visual,
    /// `envato`, `hub`, `outra` (ou `artlist`, só em projectos antigos) ou `null`; e a licença escrita pelo Davi.
    pub origem: Option<String>,
    pub licenca: Option<String>,
    /// O certificado da licença da música, neste computador; e se ela foi feita com IA.
    pub certificado: Option<String>,
    pub feito_com_ia: bool,
    /// Os brutos que não foram filmados: vieram de um banco de vídeos ou foram feitos por IA.
    pub fontes: Vec<Fonte>,
    /// Outros vídeos a tirar deste projecto: inícios e línguas (`ritmo::versoes`).
    pub versoes: Versoes,
}

/// Um compasso da música: onde começa e o volume médio dele (dBFS).
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Compasso {
    pub ms: i64,
    pub db: f32,
}

/// Onde a música entra com força, e quanto ela cresce aí (dB, já sem o que esta música cresce em qualquer compasso).
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Entrada {
    pub ms: i64,
    pub forca: f32,
}

/// O último golpe da música e quanto tempo ainda fica a soar.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct Remate {
    pub ms: i64,
    pub cauda_ms: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Versoes {
    /// Planos (id do clip) que também servem de início. O vídeo como está conta sempre.
    pub aberturas: Vec<String>,
    /// Línguas das legendas além do português (ex.: `es`).
    pub linguas: Vec<String>,
    pub traducoes: Vec<Traducao>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Traducao {
    pub lingua: String,
    pub frases: Vec<FraseTraduzida>,
    /// Quem fala a língua e já a leu. Mudar uma frase obriga a ler outra vez.
    pub lida_por: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct FraseTraduzida {
    /// `legenda|<bruto>|<início no bruto, ms>` ou `motion|<elemento>|<campo>`.
    pub chave: String,
    /// O português que se traduziu: se mudar, a tradução já não serve.
    pub original: String,
    pub texto: String,
}

/// De onde veio um bruto que não foi filmado, dito pelo Davi.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Fonte {
    pub bruto_id: String,
    pub origem: Option<String>,
    pub licenca: Option<String>,
    pub certificado: Option<String>,
    pub feito_com_ia: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Visual {
    pub cor: Option<super::AjusteDeCor>,
    /// Com `clip_id` vazio: serve para qualquer plano.
    pub imagem: Option<super::imagem::ImagemDoClip>,
}

/// Um plano que se acertou com a música: entrada e saída no bruto, antes e depois.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Acerto {
    pub clip_id: String,
    pub antes: [i64; 2],
    pub depois: [i64; 2],
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum QuemManda {
    Voz,
    #[default]
    Misto,
    Musica,
}
