//! Abrir, gravar, exportar e pôr dentro. Só aqui se toca no disco: o motor recebe e devolve bytes.

use std::path::{Path, PathBuf};

use base64::Engine as _;
use serde_json::{Map, Value, json};
use vectorcraft_engine::cmd::fileio;
use vectorcraft_engine::file_access::{self, AutomationRoots};

use crate::avisos::{Erro, avisos, de_texto};
use crate::motor::{Motor, numero, texto};
use crate::protocolo::{Feito, Resposta, so};

/// A extensão dos nossos trabalhos de Vetor.
pub const EXTENSAO: &str = "hnvetor";
/// O que se exporta, e o nome que o motor lhe dá.
const FORMATOS: &[(&str, &str)] = &[("svg", "svg"), ("pdf", "pdf"), ("ai", "ai"), ("eps", "eps"), ("png", "png"), ("jpg", "jpg"), ("webp", "webp")];
/// O que se abre como documento.
const ABRIR: &[&str] = &["ai", "eps", "pdf", "svg", "svgz"];
/// As imagens que se abrem: ficam numa folha da medida delas.
const IMAGENS: &[&str] = &["png", "jpg", "jpeg", "webp"];
/// O que se põe dentro de um documento.
const POR: &[&str] = &["ai", "eps", "pdf", "svg", "svgz", "png", "jpg", "jpeg", "webp", "tif", "tiff", "bmp", "gif", "psd"];
/// O lado maior de uma miniatura.
const MINIATURA_MAX: f64 = 1024.0;

/// Onde está guardado o trabalho aberto, e a revisão que lá está.
pub struct Guardado {
    caminho: PathBuf,
    revisao: u64,
}

fn extensao(caminho: &Path) -> String {
    caminho.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}

fn mesmo_ficheiro(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    }
}

fn de_base64(v: &Value) -> Result<Vec<u8>, Erro> {
    let t = v.as_str().ok_or_else(|| Erro::novo("outro", "resposta sem ficheiro"))?;
    base64::engine::general_purpose::STANDARD.decode(t).map_err(de_texto)
}

fn os_avisos(r: &Value) -> Vec<String> {
    r["warnings"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(str::to_owned)).collect()
}

fn ler(caminho: &Path) -> Result<(String, Vec<u8>), Erro> {
    let nome = caminho.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if !caminho.is_file() {
        return Err(Erro::novo("ficheiro_nao_encontrado", nome));
    }
    Ok((nome, std::fs::read(caminho).map_err(de_texto)?))
}

impl Motor {
    /// Abre um trabalho nosso ou um AI, EPS, PDF ou SVG. O que estava aberto só se larga depois de o novo estar lido.
    pub fn abrir(&mut self, p: &Value) -> Feito {
        let caminho = PathBuf::from(texto(p, "caminho")?);
        let ext = extensao(&caminho);
        let nosso = ext == EXTENSAO;
        let imagem = IMAGENS.contains(&ext.as_str());
        if !nosso && !imagem && !ABRIR.contains(&ext.as_str()) {
            return Err(Erro::novo("formato_desconhecido", ext));
        }
        let (nome, bytes) = ler(&caminho)?;
        // O motor conhece o formato dele por outra extensão.
        let nome = if nosso { format!("{}.vectorcraft", nome.trim_end_matches(&format!(".{EXTENSAO}"))) } else { nome };
        let mut opcoes = json!({});
        for (nossa, deles) in [("paginas", "pages"), ("senha", "password")] {
            if p[nossa].is_string() {
                opcoes[deles] = p[nossa].clone();
            }
        }
        // As imagens ligadas procuram-se só ao lado do ficheiro.
        let pasta = caminho.canonicalize().ok().and_then(|c| c.parent().map(AutomationRoots::reading)).unwrap_or_else(AutomationRoots::none);
        let antes: Vec<u64> = self.sessao.documents().iter().map(|d| d.uid).collect();
        let r = if imagem {
            self.folha_da_imagem(&nome, &bytes)?
        } else {
            file_access::confine(Some(&pasta), || fileio::open_bytes_with(&mut self.sessao, &nome, &bytes, None, &opcoes))?
        };
        while let Some(i) = self.sessao.documents().iter().position(|d| antes.contains(&d.uid)) {
            self.sessao.close_document(i);
        }
        self.esquecer();
        self.em_milimetros();
        // Um trabalho nosso lembra-se do ficheiro de onde veio: também não se grava por cima dele sem perguntar.
        self.origem = if nosso { p["origem"].as_str().map(PathBuf::from) } else { Some(caminho.clone()) };
        // `soLer`: quem pediu só grava quando manda gravar, e nunca neste ficheiro sem o dizer (é assim com os modelos).
        self.guardado = (nosso && p["soLer"] != true).then(|| Guardado { caminho, revisao: self.sessao.active().map_or(0, |d| d.revision) });
        self.quadro(Vec::new(), json!({"avisos": avisos(&os_avisos(&r))}))
    }

    /// Uma folha nova com a imagem dentro, do tamanho dela. Se a imagem não se ler, a folha desfaz-se.
    fn folha_da_imagem(&mut self, nome: &str, bytes: &[u8]) -> Result<Value, Erro> {
        self.executar("file.new", &json!({"width": 100, "height": 100}))?;
        let posta = (|| {
            let r = self.executar("file.place", &json!({"name": nome, "dataBase64": base64::engine::general_purpose::STANDARD.encode(bytes), "link": false, "x": 0, "y": 0}))?;
            let k = self.executar("document.inspect", &json!({}))?["selectionBounds"].clone();
            self.executar("artboard.setProps", &json!({"index": 0, "x": k["x"], "y": k["y"], "width": k["width"], "height": k["height"]}))?;
            Ok(r)
        })();
        if posta.is_err() {
            let i = self.sessao.documents().len().saturating_sub(1);
            self.sessao.close_document(i);
        }
        posta
    }

    /// Grava o trabalho, com tudo o que o motor sabe dele, no nosso formato.
    pub fn guardar(&mut self, p: &Value) -> Feito {
        let caminho = PathBuf::from(texto(p, "caminho")?);
        if extensao(&caminho) != EXTENSAO {
            return Err(Erro::novo("pedido_invalido", "extensão"));
        }
        let revisao = self.gravar_em(&caminho)?;
        self.guardado = (p["soLer"] != true).then_some(Guardado { caminho, revisao });
        so(json!({"revisao": revisao}))
    }

    fn gravar_em(&mut self, caminho: &Path) -> Result<u64, Erro> {
        let revisao = self.sessao.active().ok_or_else(|| Erro::novo("sem_documento", ""))?.revision;
        let r = self.executar("document.serialize", &json!({"format": "vectorcraft"}))?;
        fileio::write_atomic(caminho, &de_base64(&r["dataBase64"])?).map_err(de_texto)?;
        Ok(revisao)
    }

    /// O editor fechou sem se despedir: o que se fez desde a última gravação ainda está aqui, e grava-se.
    pub fn gravar_o_que_falta(&mut self) {
        let agora = self.sessao.active().map(|d| d.revision);
        if let Some(g) = self.guardado.take()
            && agora.is_some_and(|r| r != g.revisao)
        {
            let _ = self.gravar_em(&g.caminho);
        }
    }

    /// Nunca por cima do que se abriu, nem de um ficheiro que já lá esteja, sem alguém ter dito que sim a esse ficheiro.
    fn pode_escrever(&self, destinos: &[&Path], sobrepor: &[PathBuf]) -> Result<(), Erro> {
        let por_dizer = |c: &&&Path| !sobrepor.iter().any(|s| s == **c);
        let lista = |v: Vec<&&Path>| v.iter().map(|c| c.display().to_string()).collect::<Vec<_>>().join("\n");
        let original: Vec<_> = destinos.iter().filter(por_dizer).filter(|c| self.origem.as_deref().is_some_and(|o| mesmo_ficheiro(o, c))).collect();
        if !original.is_empty() {
            return Err(Erro::novo("e_o_original", lista(original)));
        }
        let ja: Vec<_> = destinos.iter().filter(por_dizer).filter(|c| c.exists()).collect();
        if !ja.is_empty() {
            return Err(Erro::novo("ja_existe", lista(ja)));
        }
        Ok(())
    }

    /// SVG, PDF, AI, EPS ou imagem. `opcoes` são as do motor para esse formato. Um formato que faça um ficheiro por
    /// prancheta escreve `nome-1.svg`, `nome-2.svg`…
    pub fn exportar(&mut self, p: &Value) -> Feito {
        let caminho = PathBuf::from(texto(p, "caminho")?);
        let ext = extensao(&caminho);
        let Some((_, formato)) = FORMATOS.iter().find(|(e, _)| *e == ext) else { return Err(Erro::novo("formato_desconhecido", ext)) };
        // Os ficheiros por cima dos quais já se disse que sim, um a um.
        let sobrepor: Vec<PathBuf> = p["sobrepor"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(PathBuf::from)).collect();
        let mut opcoes: Map<String, Value> = p["opcoes"].as_object().cloned().unwrap_or_default();
        opcoes.remove("path");
        // As cores de ecrã passam às tintas do papel couché europeu (FOGRA51); as que já são CMYK ficam com os números delas.
        if opcoes.remove("cmyk") == Some(json!(true)) {
            opcoes.insert("output".into(), json!({"conversion": "preserveNumbers", "destination": vectorcraft_color::cms::FOGRA51_CMYK}));
        }
        let comando = if *formato == "pdf" {
            "document.exportPdf"
        } else {
            opcoes.insert("format".into(), json!(formato));
            "document.export"
        };
        let r = self.executar(comando, &Value::Object(opcoes))?;
        let mut saida: Vec<(PathBuf, Vec<u8>)> = Vec::new();
        match r["files"].as_array().filter(|f| !f.is_empty()) {
            Some(varios) => {
                // No EPS vem à frente um ficheiro com as pranchetas todas juntas, que não serve para a gráfica.
                let varios = if *formato == "eps" && varios.len() > 1 { &varios[1..] } else { varios };
                let base = caminho.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
                for (i, f) in varios.iter().enumerate() {
                    let destino = if varios.len() == 1 { caminho.clone() } else { caminho.with_file_name(format!("{base}-{}.{ext}", i + 1)) };
                    saida.push((destino, de_base64(&f["dataBase64"])?));
                }
            }
            None => saida.push((caminho, de_base64(&r["dataBase64"])?)),
        }
        // Todos ou nenhum: não fica metade das pranchetas exportada por uma já lá estar.
        self.pode_escrever(&saida.iter().map(|(c, _)| c.as_path()).collect::<Vec<_>>(), &sobrepor)?;
        let mut bytes = 0;
        for (c, b) in &saida {
            fileio::write_atomic(c, b).map_err(de_texto)?;
            bytes += b.len();
        }
        let caminhos: Vec<String> = saida.iter().map(|(c, _)| c.to_string_lossy().into_owned()).collect();
        so(json!({"caminhos": caminhos, "bytes": bytes, "avisos": avisos(&os_avisos(&r))}))
    }

    /// Põe um ficheiro dentro do documento, ao centro da vista, sem ligação ao original.
    pub fn colocar(&mut self, p: &Value) -> Feito {
        let caminho = PathBuf::from(texto(p, "caminho")?);
        let ext = extensao(&caminho);
        if !POR.contains(&ext.as_str()) {
            return Err(Erro::novo("formato_desconhecido", ext));
        }
        let (nome, bytes) = ler(&caminho)?;
        let centro = self.vista.ao_documento(self.vista.largura / 2.0, self.vista.altura / 2.0);
        let dados = base64::engine::general_purpose::STANDARD.encode(&bytes);
        let mut params = json!({"name": nome, "dataBase64": dados, "link": false, "x": centro.x, "y": centro.y});
        if p["params"].is_object() {
            for (k, v) in p["params"].as_object().into_iter().flatten().filter(|(k, _)| *k != "path") {
                params[k.as_str()] = v.clone();
            }
        }
        let r = self.executar("file.place", &params)?;
        self.quadro(Vec::new(), json!({"avisos": avisos(&os_avisos(&r))}))
    }

    /// O documento inteiro em pequeno, em RGBA: as pranchetas todas, sobre branco.
    pub fn miniatura(&mut self, p: &Value) -> Feito {
        let lado = numero(p, "lado")?.clamp(16.0, MINIATURA_MAX);
        let doc = self.sessao.active().ok_or_else(|| Erro::novo("sem_documento", ""))?.doc.clone();
        let Some(r) = doc.artboards.iter().map(|a| a.rect).reduce(|a, b| a.union(b)) else { return Err(Erro::novo("sem_documento", "")) };
        let escala = lado / r.width().max(r.height()).max(1.0);
        let opcoes = vectorcraft_render::RenderOptions { background: Some([255; 4]), hide_guides: true, ..Default::default() };
        let img = vectorcraft_render::Renderer::new().render_region_with(&doc, r, escala, &opcoes);
        Ok(Resposta { valor: json!({"largura": img.width, "altura": img.height}), dados: img.pixels })
    }
}

/// As letras da marca vêm com o editor: ficam disponíveis sem estarem instaladas no Windows.
pub fn registar_fontes(pasta: &Path) {
    let Ok(lista) = std::fs::read_dir(pasta) else { return };
    let mut ficheiros: Vec<PathBuf> = lista.filter_map(|f| f.ok().map(|f| f.path())).filter(|c| matches!(extensao(c).as_str(), "ttf" | "otf")).collect();
    ficheiros.sort();
    for f in ficheiros {
        if let Ok(bytes) = std::fs::read(&f) {
            let _ = vectorcraft_text::FontDb::global().add_session_font(bytes);
        }
    }
}
