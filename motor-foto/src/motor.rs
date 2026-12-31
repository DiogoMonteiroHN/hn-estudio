//! Um documento de cada vez, e o que se lhe pode pedir.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use photocraft_doc::{Document, LayerId};
use photocraft_engine::color_cmds::ColorExt;
use photocraft_engine::{EngineError, Session};
use photocraft_format::{PcraftWriter, SaveOptions};
use photocraft_geom::Rect;
use photocraft_io::{ExportOptions, ImportOptions};
use photocraft_raster::Interrupt;
use serde_json::{Value, json};

use crate::avisos::{Erro, avisos};
use crate::estado;
use crate::permitidos::{CONSULTAS, PERMITIDOS, fala_de_ficheiros};
use crate::protocolo::{Atende, Feito, Resposta, so};

/// A extensão dos nossos trabalhos de Foto.
pub const EXTENSAO: &str = "hnfoto";
/// O lado máximo de um pedaço da tela, em píxeis de saída (é também o limite do motor).
const PEDACO_MAX: u32 = 1024;


/// Um gesto de quem usa: pode ter sido mais do que um passo do motor, e desfaz-se de uma vez.
struct Gesto {
    passos: usize,
    previa: Option<String>,
    /// O nome dele na lista do histórico: uma chave dos textos do ecrã, que a diz na língua de quem está a usar.
    nome: String,
}

pub struct Motor {
    sessao: Session,
    /// De onde veio o ficheiro aberto (um PSD, uma fotografia): nunca se grava por cima sem confirmação.
    origem: Option<PathBuf>,
    escritor: PcraftWriter,
    feitos: Vec<Gesto>,
    refazer: Vec<Gesto>,
    revisao_dita: u64,
    /// Que canais estavam à vista da última vez: ligar ou desligar um muda a imagem toda sem mudar o documento.
    canais_ditos: (Vec<bool>, Vec<bool>, bool),
    /// Que documento está aberto. A revisão recomeça em cada um, por isso sozinha não diz que imagem é.
    abertura: String,
    aberturas: u64,
    /// Onde está guardado o trabalho aberto, e a revisão que lá está.
    guardado: Option<(PathBuf, u64)>,
}

/// O painel dos canais: um só canal de cor vê-se em cinzentos, dois ficam sem o terceiro. Um canal guardado sozinho vê-se em
/// cinzentos; com a imagem à vista, fica por cima dela, na cor que ele tem. A máscara rápida também: o vermelho do que fica
/// de fora da selecção é o que se está a pintar, e sem ele pintava-se às cegas.
fn so_os_canais_a_vista(doc: &Document, vista: &photocraft_engine::channel_cmds::ChannelView, canto: (i32, i32), f: i32, largura: usize, pixeis: &mut [u8]) {
    let cores: [bool; 3] = std::array::from_fn(|i| !vista.color_hidden.get(i).copied().unwrap_or(false));
    let quantas = cores.iter().filter(|c| **c).count();
    let mut alfas: Vec<_> = doc.channels.iter().enumerate().filter(|(i, _)| vista.alpha_visible.get(*i).copied().unwrap_or(false)).map(|(_, c)| c).collect();
    alfas.extend(doc.quick_mask.as_ref().filter(|_| !vista.quick_mask_hidden));
    if (quantas == 3 && alfas.is_empty()) || (quantas == 0 && alfas.is_empty()) || largura == 0 {
        return;
    }
    for (n, p) in pixeis.chunks_exact_mut(4).enumerate() {
        let (x, y) = (canto.0 + (n % largura) as i32 * f + f / 2, canto.1 + (n / largura) as i32 * f + f / 2);
        if quantas == 1 {
            let v = (0..3).find(|i| cores[*i]).map_or(0, |i| p[i]);
            p[..3].fill(v);
        } else {
            for i in (0..3).filter(|i| !cores[*i]) {
                p[i] = 0;
            }
        }
        for c in &alfas {
            let v = c.surface.sample_channel(x, y, 0).clamp(0.0, 1.0);
            if quantas == 0 && alfas.len() == 1 {
                p.copy_from_slice(&[(v * 255.0) as u8, (v * 255.0) as u8, (v * 255.0) as u8, 255]);
                continue;
            }
            let tapa = c.opacity * if c.indicates == photocraft_doc::ColorIndicates::MaskedAreas { 1.0 - v } else { v };
            let cor = c.color.in_mode(photocraft_color::ColorMode::Rgb).c;
            for i in 0..3 {
                p[i] = (f32::from(p[i]) * (1.0 - tapa) + cor[i].clamp(0.0, 1.0) * 255.0 * tapa + 0.5) as u8;
            }
            p[3] = p[3].max((tapa * 255.0) as u8);
        }
    }
}

fn nomes_das_camadas(s: &Session) -> Vec<(LayerId, String)> {
    fn juntar(l: &[photocraft_doc::Layer], v: &mut Vec<(LayerId, String)>) {
        for c in l {
            // Uma camada de texto chama-se como o que lá está escrito.
            if !matches!(c.content, photocraft_doc::LayerContent::Text(_)) {
                v.push((c.id, c.name.clone()));
            }
            if let photocraft_doc::LayerContent::Group(g) = &c.content {
                juntar(&g.children, v);
            }
        }
    }
    let mut v = Vec::new();
    if let Some(d) = s.active() {
        juntar(&d.doc().layers, &mut v);
    }
    v
}

/// O motor chama «Layer 3» ou «Fotografia copy 2» ao que cria sem nome: passa para o nome que o ecrã der.
fn na_lingua_do_ecra(nome: &str, nomes: &serde_json::Map<String, Value>) -> Option<String> {
    let base = nome.trim_end_matches(|c: char| c.is_ascii_digit());
    let numero = &nome[base.len()..];
    let base = base.strip_suffix(' ').unwrap_or(base);
    if let Some(de) = base.strip_suffix(" copy") {
        let feito = nomes.get("copy")?.as_str()?.replace("{nome}", &na_lingua_do_ecra(de, nomes).unwrap_or_else(|| de.to_owned()));
        return Some(if numero.is_empty() { feito } else { format!("{feito} {numero}") });
    }
    let novo = nomes.get(base).filter(|_| base != "copy")?.as_str()?;
    Some(if numero.is_empty() { novo.to_owned() } else { format!("{novo} {numero}") })
}

fn texto<'a>(p: &'a Value, chave: &str) -> Result<&'a str, Erro> {
    p[chave].as_str().ok_or_else(|| Erro::novo("pedido_invalido", format!("falta «{chave}»")))
}

fn inteiro(p: &Value, chave: &str) -> Result<i32, Erro> {
    p[chave].as_i64().and_then(|n| i32::try_from(n).ok()).ok_or_else(|| Erro::novo("pedido_invalido", format!("falta «{chave}»")))
}

fn de_ficheiro(e: impl std::fmt::Display) -> Erro {
    let detalhe = e.to_string();
    Erro::novo(crate::avisos::codigo_do_erro(&detalhe), detalhe)
}

fn mesmo_ficheiro(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    }
}

impl Atende for Motor {
    fn responder(&mut self, p: &Value) -> Feito {
        match texto(p, "pedido")? {
            "novo" => self.novo_documento(p),
            "abrir" => self.abrir(p),
            "fechar" => {
                self.largar();
                so(Value::Null)
            }
            "estado" => {
                self.revisao_dita = 0;
                self.dizer(Value::Null)
            }
            "fazer" => self.fazer(p),
            "colocar" => self.colocar(p),
            "desfazer" => self.andar(true),
            "refazer" => self.andar(false),
            "largar" => self.largar_previa(p),
            "aceitar" => self.aceitar_previa(p),
            "ir_para" => self.ir_para(p),
            "consultar" => self.consultar(p),
            "apagados" => self.apagados(p),
            "histograma" => self.histograma(),
            "tela" => self.tela(p),
            "miniatura" => self.miniatura(p),
            "seleccao" => self.mapa_da_seleccao(p),
            "guardar" => self.guardar(p),
            "exportar" => self.exportar(p),
            "fontes" => self.fontes(p),
            outro => Err(Erro::novo("pedido_invalido", outro)),
        }
    }

    /// O editor fechou sem se despedir: o que se fez desde a última gravação ainda está aqui, e grava-se.
    fn ultima_vontade(&mut self) {
        // Uma janela que ficou aberta mostrava o que faria: ninguém o aceitou.
        if self.feitos.last().is_some_and(|g| g.previa.as_deref().is_some_and(|c| c.starts_with("janela#") || c.starts_with("filtro#"))) {
            self.um_passo(true);
        }
        if let Some((caminho, revisao)) = self.guardado.clone()
            && self.doc().is_ok_and(|d| d.revision != revisao)
        {
            let _ = self.gravar_em(&caminho);
        }
    }
}

impl Motor {
    pub fn novo(fontes: Option<&Path>) -> Self {
        if let Some(pasta) = fontes {
            registar_fontes(pasta);
        }
        Self { sessao: Session::new(), origem: None, escritor: PcraftWriter::new(), feitos: Vec::new(), refazer: Vec::new(), revisao_dita: 0, canais_ditos: Default::default(), abertura: String::new(), aberturas: 0, guardado: None }
    }

    fn doc(&self) -> Result<&photocraft_engine::DocState, Erro> {
        self.sessao.active().ok_or_else(|| EngineError::NoDocument.into())
    }

    fn largar(&mut self) {
        while !self.sessao.documents().is_empty() {
            self.sessao.close(0);
        }
        self.origem = None;
        self.escritor = PcraftWriter::new();
        self.feitos.clear();
        self.refazer.clear();
        self.revisao_dita = 0;
        self.aberturas += 1;
        let agora = std::time::UNIX_EPOCH.elapsed().map(|d| d.as_nanos()).unwrap_or_default();
        self.abertura = format!("{agora:x}-{}", self.aberturas);
        self.guardado = None;
    }

    /// O estado do documento, mais o rectângulo que mudou desde a última vez que se disse (`null` = tudo).
    fn dizer(&mut self, resultado: Value) -> Feito {
        let d = self.doc()?;
        let revisao = d.revision;
        let limites = d.doc().bounds();
        let canais = (d.channel_view.color_hidden.clone(), d.channel_view.alpha_visible.clone(), d.doc().quick_mask.is_some() && !d.channel_view.quick_mask_hidden);
        let dano = if canais == self.canais_ditos { d.damage_since(self.revisao_dita).map(|r| r.intersect(&limites)) } else { None };
        let mut v = estado::documento(d);
        v["revisao"] = json!(revisao);
        v["abertura"] = json!(self.abertura);
        v["podeDesfazer"] = json!(!self.feitos.is_empty());
        v["podeRefazer"] = json!(!self.refazer.is_empty());
        // Do mais antigo ao mais recente, os feitos e depois os que se podem refazer.
        v["historico"] = json!({
            "nomes": self.feitos.iter().chain(self.refazer.iter().rev()).map(|g| g.nome.as_str()).collect::<Vec<_>>(),
            "agora": self.feitos.len(),
        });
        self.revisao_dita = revisao;
        self.canais_ditos = canais;
        so(json!({
            "estado": v,
            "dano": dano.map(|r| if r.is_empty() { json!([0, 0, 0, 0]) } else { json!([r.x0, r.y0, r.x1, r.y1]) }),
            "resultado": resultado,
        }))
    }

    fn novo_documento(&mut self, p: &Value) -> Feito {
        let (largura, altura) = (inteiro(p, "largura")?, inteiro(p, "altura")?);
        if !(1..=30_000).contains(&largura) || !(1..=30_000).contains(&altura) {
            return Err(Erro::novo("medida_invalida", format!("{largura}×{altura}")));
        }
        self.largar();
        let feito = (|| {
            self.sessao.execute("file.new", json!({"width": largura, "height": altura, "background": "transparent", "resolution": 72, "profile": "srgb", "name": p["nome"].as_str().unwrap_or("Foto")}))?;
            let vazia = self.sessao.active().and_then(|d| d.active_layer());
            // O fundo é uma camada de cor, para se poder mudar a cor dele depois.
            if let Some(cor) = p["cor"].as_str() {
                self.sessao.execute("layer.newFillLayer.solidColor", json!({"color": cor}))?;
                self.sessao.execute("layer.setProps", json!({"name": p["nomeDoFundo"].as_str().unwrap_or("Fundo")}))?;
                if let Some(id) = vazia {
                    self.sessao.execute("layer.delete", json!({"layer": id.0}))?;
                }
            }
            Ok::<_, EngineError>(())
        })();
        if let Err(e) = feito {
            self.largar();
            return Err(e.into());
        }
        self.dizer(Value::Null)
    }

    fn abrir(&mut self, p: &Value) -> Feito {
        let caminho = PathBuf::from(texto(p, "caminho")?);
        let nome = caminho.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        if !caminho.is_file() {
            return Err(Erro::novo("ficheiro_nao_encontrado", nome));
        }
        let nosso = caminho.extension().is_some_and(|e| e.eq_ignore_ascii_case(EXTENSAO));
        let (doc, mut textos) = if nosso {
            let doc = photocraft_format::load_path(&caminho).map_err(de_ficheiro)?;
            let textos = photocraft_io::open_warnings(&doc);
            (doc, textos)
        } else {
            let r = photocraft_io::import_file(&nome, &caminho, &ImportOptions::default(), &Interrupt::NONE).map_err(de_ficheiro)?;
            (r.document, r.warnings)
        };
        textos.extend(photocraft_engine::type_extra_cmds::missing_font_warnings(&doc));
        // Só depois de o novo estar lido é que se larga o que estava aberto.
        self.largar();
        self.sessao.add_document(doc, None);
        self.origem = (!nosso).then(|| caminho.clone());
        // Preto e branco puro e cores indexadas não têm camadas: passam a cores normais, que nestes não perde nada.
        // O resto (cinzentos, CMYK, perfis mais largos) passa a sRGB: é nele que se escolhem as cores da marca e que se publica.
        use photocraft_doc::ColorMode as M;
        let modo = self.doc()?.doc().mode;
        if modo == M::Bitmap {
            self.sessao.execute("image.mode.grayscale", json!({}))?;
        }
        if matches!(modo, M::Bitmap | M::Indexed) {
            self.sessao.execute("image.mode.rgb", json!({}))?;
        }
        if !self.em_srgb()? {
            match self.sessao.execute("edit.convertToProfile", json!({"profile": "srgb"})) {
                Ok(_) if modo == M::Grayscale => {}
                Ok(_) => textos.push("the colours were converted to sRGB".into()),
                Err(e) => textos.push(format!("the colours could not be converted to sRGB: {e}")),
            }
        }
        // Uma fotografia abre como fundo trancado; aqui é uma camada como as outras.
        if let Some(nome) = p["nomeDaCamada"].as_str() {
            let so_fundo = self.doc()?.doc().layers.len() == 1;
            if so_fundo {
                self.sessao.execute("layer.new.layerFromBackground", json!({"ifPresent": true, "name": nome}))?;
            }
        }
        // Um trabalho nosso já tem sítio: se o editor fechar de repente, é lá que se grava o que se mudou.
        // `soLer`: quem pediu só grava quando manda gravar, e nunca neste ficheiro sem o dizer (é assim com os modelos).
        self.guardado = if nosso && p["soLer"] != true { Some((caminho, self.doc()?.revision)) } else { None };
        self.dizer(json!({"avisos": avisos(&textos)}))
    }

    fn em_srgb(&self) -> Result<bool, Erro> {
        let doc = self.doc()?.doc();
        Ok(doc.mode == photocraft_doc::ColorMode::Rgb && self.sessao.color().canvas_display(doc)?.is_identity())
    }

    /// O que se vê, numa camada só e em sRGB. O transparente continua transparente.
    fn juntar(&self) -> Result<Session, Erro> {
        let opcoes = ExportOptions::default();
        let png = photocraft_io::export_with_renderer(self.doc()?.doc(), "png", &opcoes, &Interrupt::NONE, None).map_err(de_ficheiro)?;
        let junta = photocraft_io::import("junta.png", &png.bytes).map_err(de_ficheiro)?.document;
        let mut outra = Session::new();
        outra.add_document(junta, None);
        outra.execute("layer.new.layerFromBackground", json!({"ifPresent": true}))?;
        if !self.em_srgb()? {
            outra.execute("edit.convertToProfile", json!({"profile": "srgb"}))?;
        }
        Ok(outra)
    }

    /// Onde se está na história do motor: o identificador da linha actual e quantas há para trás.
    fn linha(&self) -> Option<u64> {
        let h = &self.sessao.active()?.history;
        h.row_ids().nth(h.past_len())
    }

    /// Quantos passos do motor se deram desde `antes`.
    fn passos_desde(&self, antes: Option<u64>) -> usize {
        let Some(d) = self.sessao.active() else { return 0 };
        let agora = d.history.past_len();
        match antes.and_then(|id| d.history.row_ids().position(|r| r == id)) {
            Some(i) => agora.saturating_sub(i),
            None => agora, // a linha de partida já saiu da história: desfaz-se até onde ela chega
        }
    }

    fn recuar(&mut self, passos: usize) {
        for _ in 0..passos {
            if !self.sessao.undo() {
                break;
            }
        }
    }

    /// Um gesto: um ou mais comandos do motor, que se fazem todos ou nenhum e se desfazem de uma vez.
    ///
    /// `previa`: enquanto se arrasta um botão mandam-se valores seguidos com a mesma chave, e cada um substitui o
    /// anterior. Na história fica um só gesto, o último.
    fn fazer(&mut self, p: &Value) -> Feito {
        self.doc()?;
        let passos = p["passos"].as_array().filter(|a| !a.is_empty()).ok_or_else(|| Erro::novo("pedido_invalido", "falta «passos»"))?;
        for passo in passos {
            let id = texto(passo, "id")?;
            if !PERMITIDOS.contains(&id) || fala_de_ficheiros(&passo["params"]) {
                return Err(Erro::novo("pedido_invalido", id));
            }
        }
        let passos = passos.clone();
        let nome = p["nome"].as_str().or_else(|| passos.last().and_then(|x| x["id"].as_str())).unwrap_or_default().to_owned();
        let nomes = p["nomes"].as_object().cloned().unwrap_or_default();
        self.gesto(p["previa"].as_str(), nome, move |s| {
            let havia: Vec<(LayerId, String)> = if nomes.is_empty() { Vec::new() } else { nomes_das_camadas(s) };
            let mut resultado = Value::Null;
            for passo in &passos {
                let params = if passo["params"].is_null() { json!({}) } else { passo["params"].clone() };
                resultado = s.execute(passo["id"].as_str().unwrap_or_default(), params)?;
            }
            if !nomes.is_empty() {
                let dados: Vec<&str> = passos.iter().filter_map(|x| x["params"]["name"].as_str()).collect();
                for (id, nome) in nomes_das_camadas(s) {
                    if dados.contains(&nome.as_str()) || havia.iter().any(|(i, n)| *i == id && *n == nome) {
                        continue;
                    }
                    if let Some(novo) = na_lingua_do_ecra(&nome, &nomes) {
                        s.execute("layer.setProps", json!({"layer": id.0, "name": novo}))?;
                    }
                }
            }
            Ok(resultado)
        })
    }

    fn gesto(&mut self, previa: Option<&str>, nome: String, f: impl FnOnce(&mut Session) -> Result<Value, EngineError>) -> Feito {
        let substitui = previa.is_some() && self.feitos.last().is_some_and(|g| g.previa.as_deref() == previa);
        if substitui && let Some(g) = self.feitos.pop() {
            self.recuar(g.passos);
        }
        let antes = self.linha();
        let resultado = f(&mut self.sessao);
        let passos = self.passos_desde(antes);
        match resultado {
            Ok(v) => {
                if passos > 0 {
                    self.feitos.push(Gesto { passos, previa: previa.map(str::to_owned), nome });
                    self.refazer.clear();
                }
                // O motor só guarda os últimos passos: o que já não consegue desfazer sai também daqui.
                let cabem = self.doc()?.history.past_len();
                while self.feitos.iter().map(|g| g.passos).sum::<usize>() > cabem {
                    self.feitos.remove(0);
                }
                self.dizer(v)
            }
            Err(e) => {
                self.recuar(passos);
                if passos > 0 {
                    // Na história do motor, o que se podia refazer são agora os passos que falharam.
                    self.refazer.clear();
                }
                Err(e.into())
            }
        }
    }

    /// Salta para um ponto do histórico: `n` é quantos gestos ficam feitos.
    fn ir_para(&mut self, p: &Value) -> Feito {
        self.doc()?;
        let n = usize::try_from(inteiro(p, "passo")?).ok().filter(|n| *n <= self.feitos.len() + self.refazer.len()).ok_or_else(|| Erro::novo("pedido_invalido", "passo"))?;
        while self.feitos.len() != n {
            self.um_passo(self.feitos.len() > n);
        }
        self.dizer(Value::Null)
    }

    /// Perguntas ao motor que não mexem no documento: um caminho, os pincéis, onde fica o cursor num texto.
    fn consultar(&mut self, p: &Value) -> Feito {
        let id = texto(p, "id")?;
        if !CONSULTAS.contains(&id) || fala_de_ficheiros(&p["params"]) {
            return Err(Erro::novo("pedido_invalido", id));
        }
        let params = if p["params"].is_null() { json!({}) } else { p["params"].clone() };
        so(self.sessao.execute(id, params)?)
    }

    /// Dos comandos de um menu, os que agora não correm: quem sabe é o motor, e o menu apaga o que ele recusaria.
    fn apagados(&mut self, p: &Value) -> Feito {
        let ids = p["ids"].as_array().ok_or_else(|| Erro::novo("pedido_invalido", "ids"))?;
        so(json!(ids.iter().filter_map(Value::as_str).filter(|id| PERMITIDOS.contains(id) && self.sessao.disabled_reason(id).is_some()).collect::<Vec<_>>()))
    }

    /// Quantos píxeis há de cada tom, do que se vê: 256 números por canal (vermelho, verde, azul, luminosidade).
    fn histograma(&mut self) -> Feito {
        let doc = self.doc()?.doc().clone();
        // Uma imagem reduzida chega: conta-se a forma da curva, não os píxeis um a um.
        let b = photocraft_compose::thumbnail_buffer(&doc, 512);
        let imagem = self.sessao.color().canvas_display(&doc)?.to_rgba8(&b);
        let mut h = vec![[0u32; 256]; 4];
        for p in imagem.pixels.chunks_exact(4).filter(|p| p[3] > 0) {
            for c in 0..3 {
                h[c][usize::from(p[c])] += 1;
            }
            let luz = (u32::from(p[0]) * 299 + u32::from(p[1]) * 587 + u32::from(p[2]) * 114 + 500) / 1000;
            h[3][luz as usize] += 1;
        }
        so(json!(h.iter().map(|c| c.to_vec()).collect::<Vec<_>>()))
    }

    /// Desiste de um gesto a meio: só o desfaz se for ele o último. Se a prévia foi recusada, ou já se desfez, não há nada a tirar.
    fn largar_previa(&mut self, p: &Value) -> Feito {
        let previa = texto(p, "previa")?;
        self.doc()?;
        if self.feitos.last().is_none_or(|g| g.previa.as_deref() != Some(previa)) {
            return self.dizer(Value::Null);
        }
        // O que se largou não volta com «Refazer»: quem cancelou uma janela não a quer aplicada.
        self.um_passo(true);
        self.refazer.pop();
        self.dizer(Value::Null)
    }

    /// «Aplicar» numa janela: o que ela mostrava fica, e já não há quem o largue.
    fn aceitar_previa(&mut self, p: &Value) -> Feito {
        let previa = texto(p, "previa")?;
        if let Some(g) = self.feitos.last_mut().filter(|g| g.previa.as_deref() == Some(previa)) {
            g.previa = None;
        }
        self.dizer(Value::Null)
    }

    fn andar(&mut self, para_tras: bool) -> Feito {
        self.doc()?;
        self.um_passo(para_tras);
        self.dizer(Value::Null)
    }

    fn um_passo(&mut self, para_tras: bool) {
        let (de, para) = if para_tras { (&mut self.feitos, &mut self.refazer) } else { (&mut self.refazer, &mut self.feitos) };
        if let Some(mut g) = de.pop() {
            g.previa = None;
            let passos = g.passos;
            para.push(g);
            for _ in 0..passos {
                if !(if para_tras { self.sessao.undo() } else { self.sessao.redo() }) {
                    break;
                }
            }
        }
    }

    /// Põe uma imagem do disco como camada nova, dentro do documento e centrada.
    fn colocar(&mut self, p: &Value) -> Feito {
        self.doc()?;
        let caminho = PathBuf::from(texto(p, "caminho")?);
        if !caminho.is_file() {
            return Err(Erro::novo("ficheiro_nao_encontrado", caminho.display().to_string()));
        }
        let caminho = std::path::absolute(&caminho).map_err(de_ficheiro)?;
        let mut params = json!({"path": caminho.to_string_lossy(), "smartObject": true, "frame": false});
        if p["escala"].is_number() {
            params["scale"] = p["escala"].clone();
        }
        if p["centro"].is_array() {
            params["center"] = p["centro"].clone();
        }
        let nome = p["nome"].clone();
        self.gesto(None, "file.placeEmbedded".into(), move |s| {
            let v = s.execute("file.placeEmbedded", params)?;
            if nome.is_string() {
                s.execute("layer.setProps", json!({"name": nome}))?;
            }
            Ok(v)
        })
    }

    /// Um pedaço da tela em RGBA: `x, y, l, a` em píxeis do documento, `f` quantos deles cabem num da saída.
    fn tela(&mut self, p: &Value) -> Feito {
        let d = self.doc()?;
        let factor = u32::try_from(inteiro(p, "f")?).ok().filter(|f| (1..=256).contains(f)).ok_or_else(|| Erro::novo("pedido_invalido", "f"))?;
        let (x, y) = (inteiro(p, "x")?, inteiro(p, "y")?);
        let (l, a) = (inteiro(p, "l")?, inteiro(p, "a")?);
        let zona = Rect::new(x, y, x.saturating_add(l), y.saturating_add(a)).intersect(&d.doc().bounds());
        if zona.is_empty() || zona.width() > PEDACO_MAX * factor || zona.height() > PEDACO_MAX * factor {
            return Err(Erro::novo("pedido_invalido", "zona"));
        }
        let doc = d.doc().clone();
        // Enquanto se arrasta, uma redução rápida: lê um píxel por célula em vez de os compor todos. A certa vem a seguir.
        let desenhar = if p["rapida"].as_bool() == Some(true) { photocraft_compose::viewport::preview_page } else { photocraft_compose::viewport::render_page };
        let bruto = desenhar(&doc, zona, factor, Interrupt::NONE).map_err(de_ficheiro)?;
        let mut imagem = self.sessao.color().canvas_display(&doc)?.to_rgba8(&bruto);
        so_os_canais_a_vista(&doc, &self.doc()?.channel_view, (zona.x0, zona.y0), factor as i32, imagem.width as usize, &mut imagem.pixels);
        Ok(Resposta { valor: json!({"largura": imagem.width, "altura": imagem.height}), dados: imagem.pixels })
    }

    /// A miniatura de uma camada (ou do documento inteiro, sem `camada`), em RGBA.
    fn miniatura(&mut self, p: &Value) -> Feito {
        let lado = u32::try_from(inteiro(p, "lado")?).unwrap_or(0).clamp(8, 512);
        let mut doc = Document::clone(self.doc()?.doc());
        if let Some(id) = p["camada"].as_u64()
            && p["mascara"].as_bool() == Some(true)
        {
            return self.miniatura_da_mascara(&doc, LayerId(id), lado);
        }
        if let Some(id) = p["camada"].as_u64() {
            // Só essa camada, inteira e sem o que a rodeia: um documento com ela sozinha.
            let mut l = doc.layer(LayerId(id)).ok_or(EngineError::NoLayer(LayerId(id)))?.clone();
            l.visible = true;
            l.clipped = false;
            l.opacity = 1.0;
            l.blend = photocraft_color::BlendMode::Normal;
            doc.layers = vec![l].into();
        }
        let b = photocraft_compose::thumbnail_buffer(&doc, lado);
        let imagem = self.sessao.color().canvas_display(&doc)?.to_rgba8(&b);
        Ok(Resposta { valor: json!({"largura": imagem.width, "altura": imagem.height}), dados: imagem.pixels })
    }

    /// A máscara de uma camada, do tamanho do documento, em cinzentos.
    fn miniatura_da_mascara(&self, doc: &Document, id: LayerId, lado: u32) -> Feito {
        let l = doc.layer(id).ok_or(EngineError::NoLayer(id))?;
        let m = l.mask.as_ref().ok_or_else(|| Erro::novo("sem_camada", ""))?;
        let (dl, da) = (doc.size.width.max(1), doc.size.height.max(1));
        let e = f64::from(lado) / f64::from(dl.max(da));
        let (l, a) = (((f64::from(dl) * e) as u32).max(1), ((f64::from(da) * e) as u32).max(1));
        let mut dados = Vec::with_capacity(l as usize * a as usize * 4);
        for y in 0..a {
            for x in 0..l {
                let em = |v: u32, de: u32, para: u32| ((f64::from(v) + 0.5) * f64::from(para) / f64::from(de)) as i32;
                let v = (m.surface.sample_channel(em(x, l, dl), em(y, a, da), 0).clamp(0.0, 1.0) * 255.0) as u8;
                dados.extend_from_slice(&[v, v, v, 255]);
            }
        }
        Ok(Resposta { valor: json!({"largura": l, "altura": a}), dados })
    }

    /// A selecção reduzida `f` vezes, um byte por píxel (0 fora, 255 dentro).
    fn mapa_da_seleccao(&mut self, p: &Value) -> Feito {
        let d = self.doc()?;
        let f = inteiro(p, "f")?.clamp(1, 256);
        let limites = d.doc().bounds();
        let (l, a) = (limites.width().div_ceil(f as u32), limites.height().div_ceil(f as u32));
        let Some(s) = d.doc().selection.as_ref() else { return so(json!({"largura": 0, "altura": 0})) };
        let mut dados = Vec::with_capacity(l as usize * a as usize);
        for y in 0..a as i32 {
            for x in 0..l as i32 {
                dados.push((s.sample_channel(x * f + f / 2, y * f + f / 2, 0).clamp(0.0, 1.0) * 255.0) as u8);
            }
        }
        Ok(Resposta { valor: json!({"largura": l, "altura": a}), dados })
    }

    /// Grava o trabalho, com tudo o que o motor sabe dele, no nosso formato.
    fn guardar(&mut self, p: &Value) -> Feito {
        let caminho = PathBuf::from(texto(p, "caminho")?);
        if !caminho.extension().is_some_and(|e| e.eq_ignore_ascii_case(EXTENSAO)) {
            return Err(Erro::novo("pedido_invalido", "extensão"));
        }
        let revisao = self.gravar_em(&caminho)?;
        self.guardado = (p["soLer"] != true).then_some((caminho, revisao));
        so(json!({"revisao": revisao}))
    }

    fn gravar_em(&mut self, caminho: &Path) -> Result<u64, Erro> {
        let d = self.doc()?;
        let (doc, revisao) = (d.doc().clone(), d.revision);
        // Sem miniatura: a do ecrã já lá está, e fazê-la aqui custava tanto como gravar.
        self.escritor.save_path(&doc, caminho, &SaveOptions::default()).map_err(de_ficheiro)?;
        Ok(revisao)
    }

    /// PSD, JPG, PNG ou WebP. Nunca por cima do que se abriu, nem de um ficheiro que já lá esteja, sem `sobrepor`.
    fn exportar(&mut self, p: &Value) -> Feito {
        let caminho = PathBuf::from(texto(p, "caminho")?);
        let extensao = caminho.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
        if !matches!(extensao.as_str(), "psd" | "psb" | "jpg" | "jpeg" | "png" | "webp") {
            return Err(Erro::novo("formato_desconhecido", extensao));
        }
        // Quem entrega diz que imagem quer: se entretanto se mexeu nela ou se abriu outra, não sai a errada.
        if p["abertura"].is_string() && (p["abertura"].as_str() != Some(&self.abertura) || p["revisao"].as_u64() != Some(self.doc()?.revision)) {
            return Err(Erro::novo("mudou_entretanto", ""));
        }
        let psd = matches!(extensao.as_str(), "psd" | "psb");
        if p["sobrepor"].as_bool() != Some(true) {
            if self.origem.as_deref().is_some_and(|o| mesmo_ficheiro(o, &caminho)) {
                return Err(Erro::novo("e_o_original", caminho.display().to_string()));
            }
            if caminho.exists() {
                return Err(Erro::novo("ja_existe", caminho.display().to_string()));
            }
        }
        let mut doc = self.doc()?.doc().clone();
        // Nas redes e nos navegadores vale o sRGB: o que não estiver nele converte-se, para sair com as cores do ecrã.
        if !psd && !self.em_srgb()? {
            let outra = self.juntar()?;
            doc = outra.active().ok_or(EngineError::NoDocument)?.doc().clone();
        }
        // Na medida do destino. A forma tem de ser a mesma: o editor não estica a imagem de ninguém.
        if let (Some(l), Some(a)) = (p["largura"].as_u64(), p["altura"].as_u64())
            && (l, a) != (u64::from(doc.size.width), u64::from(doc.size.height))
        {
            let (tem, pede) = (f64::from(doc.size.width) / f64::from(doc.size.height), l as f64 / a.max(1) as f64);
            if psd || (tem / pede - 1.0).abs() > 0.005 {
                return Err(Erro::novo("medida_invalida", format!("{}×{} → {l}×{a}", doc.size.width, doc.size.height)));
            }
            let mut outra = self.juntar()?;
            outra.execute("image.imageSize", json!({"width": l, "height": a}))?;
            doc = outra.active().ok_or(EngineError::NoDocument)?.doc().clone();
        }
        let mut opcoes = ExportOptions { strip_exif: !psd, ..Default::default() };
        let qualidade = p["qualidade"].as_u64().unwrap_or(92).clamp(1, 100) as u8;
        opcoes.encode.jpeg_quality = qualidade;
        opcoes.encode.jpeg_chroma_subsampling = qualidade < 90;
        opcoes.encode.webp_lossless = false;
        opcoes.encode.webp_quality = qualidade;
        let saida = photocraft_io::export_with_renderer(&doc, &extensao, &opcoes, &Interrupt::NONE, None).map_err(de_ficheiro)?;
        photocraft_format::atomic_write(&caminho, &saida.bytes).map_err(de_ficheiro)?;
        so(json!({
            "caminho": caminho.to_string_lossy(),
            "bytes": saida.bytes.len(),
            "largura": doc.size.width,
            "altura": doc.size.height,
            "avisos": avisos(&saida.warnings),
        }))
    }

    /// As famílias de letra que se podem usar neste computador.
    /// Com `familia`, os pesos que ela tem: o motor usa o mais próximo sem dizer, e uma lista fixa prometia o que não há.
    fn fontes(&mut self, p: &Value) -> Feito {
        if let Some(familia) = p["familia"].as_str() {
            let v = self.sessao.execute("type.fonts", json!({"family": familia}))?;
            let faces = v["faces"].as_array().cloned().unwrap_or_default();
            let variavel = faces.iter().any(|f| f["axes"].to_string().contains("wght"));
            let pesos: BTreeSet<u64> = if variavel { [400, 500, 600, 700, 800, 900].into() } else { faces.iter().filter_map(|f| f["weight"].as_f64()).map(|w| w.round() as u64).collect() };
            return so(json!({"pesos": pesos}));
        }
        let v = self.sessao.execute("type.fonts", json!({}))?;
        so(v)
    }
}

/// As letras da marca vêm com o editor: ficam disponíveis sem estarem instaladas no Windows.
fn registar_fontes(pasta: &Path) {
    let Ok(lista) = std::fs::read_dir(pasta) else { return };
    let ficheiros: BTreeSet<PathBuf> = lista.filter_map(|f| f.ok().map(|f| f.path())).collect();
    let Ok(mut motor) = photocraft_text::shared().lock() else { return };
    for f in ficheiros {
        if f.extension().is_some_and(|e| e.eq_ignore_ascii_case("ttf") || e.eq_ignore_ascii_case("otf"))
            && let Ok(bytes) = std::fs::read(&f)
        {
            motor.register_font_data(bytes);
        }
    }
}

#[cfg(test)]
#[path = "testes.rs"]
mod testes;
