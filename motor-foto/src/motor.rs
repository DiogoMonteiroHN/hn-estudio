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

/// A extensão dos nossos trabalhos de Foto.
pub const EXTENSAO: &str = "hnfoto";
/// O lado máximo de um pedaço da tela, em píxeis de saída (é também o limite do motor).
const PEDACO_MAX: u32 = 1024;

pub struct Resposta {
    pub valor: Value,
    pub dados: Vec<u8>,
}

type Feito = Result<Resposta, Erro>;

fn so(valor: Value) -> Feito {
    Ok(Resposta { valor, dados: Vec::new() })
}

/// Os comandos do motor que o ecrã pode mandar. Nenhum lê nem escreve ficheiros: abrir, colocar, gravar e exportar têm
/// pedidos próprios, com as nossas regras.
const PERMITIDOS: &[&str] = &[
    "channel.target",
    "edit.clear",
    "edit.fill",
    "edit.transform",
    "edit.transform.flipHorizontal",
    "edit.transform.flipVertical",
    "edit.transform.rotate180",
    "edit.transform.rotate90Ccw",
    "edit.transform.rotate90Cw",
    "image.canvasSize",
    "image.crop",
    "image.imageSize",
    "image.imageRotation.90ccw",
    "image.imageRotation.90cw",
    "image.imageRotation.flipCanvasHorizontal",
    "layer.createClippingMask",
    "layer.delete",
    "layer.duplicate",
    "layer.fill.solidColor.set",
    "layer.groupLayers",
    "layer.layerMask.apply",
    "layer.layerMask.delete",
    "layer.layerMask.enabled",
    "layer.layerMask.hideAll",
    "layer.layerMask.revealAll",
    "layer.layerMask.revealSelection",
    "layer.mergeDown",
    "layer.moveTo",
    "layer.new.group",
    "layer.new.layer",
    "layer.new.layerFromBackground",
    "layer.new.layerViaCopy",
    "layer.newAdjustmentLayer.blackWhite",
    "layer.newAdjustmentLayer.brightnessContrast",
    "layer.newAdjustmentLayer.curves",
    "layer.newAdjustmentLayer.hueSaturation",
    "layer.newAdjustmentLayer.light",
    "layer.newAdjustmentLayer.vibrance",
    "layer.newFillLayer.solidColor",
    "layer.newFilterLayer.blur.gaussianBlur",
    "layer.newFilterLayer.sharpen.unsharpMask",
    "layer.pickAt",
    "layer.rasterize.layer",
    "layer.releaseClippingMask",
    "layer.select",
    "layer.setAdjustment",
    "layer.setFilterLayer",
    "layer.setProps",
    "layer.translate",
    "layer.ungroupLayers",
    "document.sampleColor",
    "paint.cloneStamp",
    "paint.spotHealing",
    "paint.stroke",
    "select.all",
    "select.deselect",
    "select.inverse",
    "select.lasso",
    "select.magicWand",
    "select.modify.feather",
    "select.rect",
    "select.subject",
    "shape.create",
    "shape.edit",
    "shape.info",
    "type.create",
    "type.edit",
    "type.info",
    "type.setStyle",
];

/// Um gesto de quem usa: pode ter sido mais do que um passo do motor, e desfaz-se de uma vez.
struct Gesto {
    passos: usize,
    previa: Option<String>,
}

pub struct Motor {
    sessao: Session,
    /// De onde veio o ficheiro aberto (um PSD, uma fotografia): nunca se grava por cima sem confirmação.
    origem: Option<PathBuf>,
    escritor: PcraftWriter,
    feitos: Vec<Gesto>,
    refazer: Vec<Gesto>,
    revisao_dita: u64,
    /// Que documento está aberto. A revisão recomeça em cada um, por isso sozinha não diz que imagem é.
    abertura: String,
    aberturas: u64,
    /// Onde está guardado o trabalho aberto, e a revisão que lá está.
    guardado: Option<(PathBuf, u64)>,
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

impl Motor {
    pub fn novo(fontes: Option<&Path>) -> Self {
        if let Some(pasta) = fontes {
            registar_fontes(pasta);
        }
        Self { sessao: Session::new(), origem: None, escritor: PcraftWriter::new(), feitos: Vec::new(), refazer: Vec::new(), revisao_dita: 0, abertura: String::new(), aberturas: 0, guardado: None }
    }

    pub fn responder(&mut self, p: &Value) -> Feito {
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
            "tela" => self.tela(p),
            "miniatura" => self.miniatura(p),
            "seleccao" => self.mapa_da_seleccao(p),
            "guardar" => self.guardar(p),
            "exportar" => self.exportar(p),
            "fontes" => self.fontes(p),
            outro => Err(Erro::novo("pedido_invalido", outro)),
        }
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
        let dano = d.damage_since(self.revisao_dita).map(|r| r.intersect(&limites));
        let mut v = estado::documento(d);
        v["revisao"] = json!(revisao);
        v["abertura"] = json!(self.abertura);
        v["podeDesfazer"] = json!(!self.feitos.is_empty());
        v["podeRefazer"] = json!(!self.refazer.is_empty());
        self.revisao_dita = revisao;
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
        self.guardado = if nosso { Some((caminho, self.doc()?.revision)) } else { None };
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
            if !PERMITIDOS.contains(&id) {
                return Err(Erro::novo("pedido_invalido", id));
            }
        }
        let passos = passos.clone();
        self.gesto(p["previa"].as_str(), move |s| {
            let mut resultado = Value::Null;
            for passo in &passos {
                let params = if passo["params"].is_null() { json!({}) } else { passo["params"].clone() };
                resultado = s.execute(passo["id"].as_str().unwrap_or_default(), params)?;
            }
            Ok(resultado)
        })
    }

    fn gesto(&mut self, previa: Option<&str>, f: impl FnOnce(&mut Session) -> Result<Value, EngineError>) -> Feito {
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
                    self.feitos.push(Gesto { passos, previa: previa.map(str::to_owned) });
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

    fn andar(&mut self, para_tras: bool) -> Feito {
        self.doc()?;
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
        self.dizer(Value::Null)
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
        self.gesto(None, move |s| {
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
        let bruto = photocraft_compose::viewport::render_page(&doc, zona, factor, Interrupt::NONE).map_err(de_ficheiro)?;
        let imagem = self.sessao.color().canvas_display(&doc)?.to_rgba8(&bruto);
        Ok(Resposta { valor: json!({"largura": imagem.width, "altura": imagem.height}), dados: imagem.pixels })
    }

    /// A miniatura de uma camada (ou do documento inteiro, sem `camada`), em RGBA.
    fn miniatura(&mut self, p: &Value) -> Feito {
        let lado = u32::try_from(inteiro(p, "lado")?).unwrap_or(0).clamp(8, 512);
        let mut doc = Document::clone(self.doc()?.doc());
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
        self.guardado = Some((caminho, revisao));
        so(json!({"revisao": revisao}))
    }

    fn gravar_em(&mut self, caminho: &Path) -> Result<u64, Erro> {
        let d = self.doc()?;
        let (doc, revisao) = (d.doc().clone(), d.revision);
        // Sem miniatura: a do ecrã já lá está, e fazê-la aqui custava tanto como gravar.
        self.escritor.save_path(&doc, caminho, &SaveOptions::default()).map_err(de_ficheiro)?;
        Ok(revisao)
    }

    /// O editor fechou sem se despedir: o que se fez desde a última gravação ainda está aqui, e grava-se.
    pub fn ultima_vontade(&mut self) {
        if let Some((caminho, revisao)) = self.guardado.clone()
            && self.doc().is_ok_and(|d| d.revision != revisao)
        {
            let _ = self.gravar_em(&caminho);
        }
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
