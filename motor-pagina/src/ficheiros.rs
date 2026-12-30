//! Abrir, gravar, exportar e pôr dentro. Só aqui se toca no disco.

use std::path::{Path, PathBuf};
use std::sync::Once;

use base64::Engine as _;
use designcraft_doc::{Document, Story};
use designcraft_engine::Session;
use designcraft_engine::atomic::write_atomic;
use designcraft_engine::file_access::{self, AutomationRoots};
use designcraft_fonts::FontDb;
use designcraft_render::{Placed, RenderOptions, Renderer};
use serde_json::{Map, Value, json};

use crate::avisos::{Erro, avisos, de_texto};
use crate::motor::{Motor, numero, texto};
use crate::protocolo::{Feito, Resposta, so};

/// A extensão dos nossos trabalhos de Página.
pub const EXTENSAO: &str = "hnpagina";
/// O que se abre do InDesign. O INDD só se lê: não se grava.
const ABRIR: &[&str] = &["indd", "indt", "idml"];
const EXPORTAR: &[&str] = &["pdf", "idml", "png", "jpg"];
/// O que se põe dentro de uma página.
const POR: &[&str] = &["ai", "eps", "pdf", "svg", "png", "jpg", "jpeg", "webp", "tif", "tiff", "bmp", "gif", "psd"];
/// O lado maior de uma miniatura.
const MINIATURA_MAX: f64 = 1024.0;

/// Onde está guardado o trabalho aberto, e a revisão que lá está.
pub struct Guardado {
    caminho: PathBuf,
    revisao: u64,
}

/// Um ficheiro lido e ainda não aberto: o que se perde diz-se antes.
pub struct Espera {
    sessao: Session,
    caminho: PathBuf,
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

fn em_base64(b: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(b)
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

/// As letras instaladas, lidas uma vez e antes do primeiro documento: se chegassem depois, o texto quebrava de uma
/// maneira e a seguir de outra.
pub fn letras_do_computador() {
    static UMA: Once = Once::new();
    UMA.call_once(|| {
        FontDb::global().load_system_fonts();
    });
}

/// Quantos parágrafos estão justificados e com licença para abrir o espaço entre letras. É o único texto que, com as
/// letras certas, medimos a mudar de linha em relação ao InDesign (69,6 % das linhas iguais, contra 92 % a 100 % no resto).
fn justificados_e_espacados(d: &Document) -> usize {
    let conta = |h: &Story| {
        h.paras
            .iter()
            .filter(|p| {
                let (a, _) = d.styles.resolve_para(p);
                a.align.is_justified() && (a.letter_space_min != 0.0 || a.letter_space_desired != 0.0 || a.letter_space_max != 0.0)
            })
            .count()
    };
    d.stories.values().map(|h| conta(h)).sum()
}

/// As letras que se podem escolher, com os estilos de cada uma.
pub fn letras() -> Value {
    letras_do_computador();
    let db = FontDb::global();
    let v: Vec<Value> = db.families().into_iter().map(|f| json!({"familia": f, "estilos": db.styles(&f)})).collect();
    json!(v)
}

impl Motor {
    /// Abre um trabalho nosso, ou lê um do InDesign. Este último fica à espera: primeiro diz-se o que se perde, e só
    /// com `aceitar` toma o lugar do que estava aberto.
    pub fn abrir(&mut self, p: &Value) -> Feito {
        let caminho = PathBuf::from(texto(p, "caminho")?);
        let ext = extensao(&caminho);
        let nosso = ext == EXTENSAO;
        if !nosso && !ABRIR.contains(&ext.as_str()) {
            return Err(Erro::novo("formato_desconhecido", ext));
        }
        self.espera = None;
        letras_do_computador();
        let mut nova = Session::new();
        if nosso {
            let (nome, bytes) = ler(&caminho)?;
            // O motor conhece o formato dele por outra extensão.
            let nome = format!("{}.designcraft", nome.trim_end_matches(&format!(".{EXTENSAO}")));
            let r = file_access::confine(Some(&AutomationRoots::none()), || nova.execute("file.openBytes", &json!({"name": nome, "base64": em_base64(&bytes)})))?;
            self.trocar(nova);
            // Um trabalho nosso lembra-se do ficheiro de onde veio: também não se grava por cima dele sem perguntar.
            self.origem = p["origem"].as_str().map(PathBuf::from);
            self.guardado = Some(Guardado { caminho, revisao: self.sessao.active().map_or(0, |d| d.revision) });
            return self.quadro(json!({"avisos": avisos(&os_avisos(&r))}));
        }
        if !caminho.is_file() {
            return Err(Erro::novo("ficheiro_nao_encontrado", caminho.file_name().unwrap_or_default().to_string_lossy()));
        }
        // As imagens ligadas e as letras do trabalho procuram-se só ao lado do ficheiro.
        let inteiro = caminho.canonicalize().map_err(de_texto)?;
        let pasta = inteiro.parent().ok_or_else(|| Erro::novo("ficheiro_nao_encontrado", ""))?;
        let raizes = AutomationRoots::new(&[pasta], &[]).map_err(de_texto)?.unwrap_or_else(AutomationRoots::none);
        let (r, por_guardar) = file_access::confine(Some(&raizes), || -> Result<_, Erro> {
            let r = nova.execute("file.open", &json!({"path": inteiro}))?;
            // O nosso ficheiro leva as imagens dentro: muda de pasta e de computador sem as perder.
            let mut falharam = Vec::new();
            for l in nova.execute("links.list", &json!({}))?.as_array().into_iter().flatten() {
                if l["storage"] == "linked" && nova.execute("links.embed", &json!({"asset": l["asset"]})).is_err() {
                    falharam.push(l["name"].as_str().unwrap_or_default().to_string());
                }
            }
            Ok((r, falharam))
        })?;
        self.espera = Some(Espera { sessao: nova, caminho });
        // Vê-se o que falta no documento novo, sem tocar no que está aberto.
        let problemas = self.na_espera(Motor::problemas)?;
        let justificados = self.na_espera(|m| m.sessao.active().map_or(0, |d| justificados_e_espacados(&d.doc)));
        so(json!({"espera": true, "avisos": avisos(&os_avisos(&r)), "problemas": problemas, "imagens": por_guardar, "justificados": justificados}))
    }

    /// Faz uma pergunta ao documento em espera, com o que está aberto posto de lado.
    fn na_espera<T>(&mut self, f: impl FnOnce(&mut Self) -> T) -> T {
        if let Some(e) = &mut self.espera {
            std::mem::swap(&mut self.sessao, &mut e.sessao);
        }
        let r = f(self);
        if let Some(e) = &mut self.espera {
            std::mem::swap(&mut self.sessao, &mut e.sessao);
        }
        r
    }

    pub fn trocar(&mut self, mut nova: Session) {
        // O que se copiou num trabalho cola-se no seguinte.
        nova.clipboard = self.sessao.clipboard.take();
        nova.text_clipboard = self.sessao.text_clipboard.take();
        self.sessao = nova;
        self.esquecer();
    }

    /// O que está em espera passa a ser o documento aberto.
    pub fn aceitar(&mut self) -> Feito {
        let Some(e) = self.espera.take() else { return Err(Erro::novo("sem_documento", "")) };
        self.trocar(e.sessao);
        self.origem = Some(e.caminho);
        self.quadro(Value::Null)
    }

    /// Grava o trabalho, com tudo o que o motor sabe dele, no nosso formato.
    pub fn guardar(&mut self, p: &Value) -> Feito {
        let caminho = PathBuf::from(texto(p, "caminho")?);
        if extensao(&caminho) != EXTENSAO {
            return Err(Erro::novo("pedido_invalido", "extensão"));
        }
        let revisao = self.gravar_em(&caminho)?;
        self.guardado = Some(Guardado { caminho, revisao });
        so(json!({"revisao": revisao}))
    }

    fn gravar_em(&mut self, caminho: &Path) -> Result<u64, Erro> {
        let revisao = self.sessao.active().ok_or_else(|| Erro::novo("sem_documento", ""))?.revision;
        let r = self.executar("file.serialize", &json!({}))?;
        write_atomic(caminho, &de_base64(&r["base64"])?).map_err(de_texto)?;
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

    /// PDF (de ecrã ou de impressão), IDML ou imagens. `opcoes` são as do motor para esse formato. Nada sai com letras
    /// em falta ou texto cortado sem `aceites` o dizer, problema a problema.
    pub fn exportar(&mut self, p: &Value) -> Feito {
        let caminho = PathBuf::from(texto(p, "caminho")?);
        let ext = extensao(&caminho);
        if !EXPORTAR.contains(&ext.as_str()) {
            return Err(Erro::novo("formato_desconhecido", ext));
        }
        self.so_aceites(&p["aceites"])?;
        // Os ficheiros por cima dos quais já se disse que sim, um a um.
        let sobrepor: Vec<PathBuf> = p["sobrepor"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(PathBuf::from)).collect();
        let mut opcoes: Map<String, Value> = p["opcoes"].as_object().cloned().unwrap_or_default();
        opcoes.remove("path");
        let comando = match ext.as_str() {
            "pdf" => {
                if opcoes.remove("impressao") == Some(json!(true)) {
                    for (k, v) in para_a_grafica() {
                        opcoes.entry(k).or_insert(v);
                    }
                }
                "file.exportPdf"
            }
            "idml" => "file.exportIdml",
            "png" => "file.exportPng",
            _ => "file.exportJpeg",
        };
        let r = self.executar(comando, &Value::Object(opcoes))?;
        let mut saida: Vec<(PathBuf, Vec<u8>)> = Vec::new();
        match r["images"].as_array() {
            Some(varias) => {
                let base = caminho.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
                for f in varias {
                    let destino = if varias.len() == 1 { caminho.clone() } else { caminho.with_file_name(format!("{base}-{}.{ext}", saida.len() + 1)) };
                    saida.push((destino, de_base64(&f["base64"])?));
                }
            }
            None => saida.push((caminho, de_base64(&r["base64"])?)),
        }
        // Todos ou nenhum: não fica metade das páginas exportada por uma já lá estar.
        self.pode_escrever(&saida.iter().map(|(c, _)| c.as_path()).collect::<Vec<_>>(), &sobrepor)?;
        let mut bytes = 0;
        for (c, b) in &saida {
            write_atomic(c, b).map_err(de_texto)?;
            bytes += b.len();
        }
        let caminhos: Vec<String> = saida.iter().map(|(c, _)| c.to_string_lossy().into_owned()).collect();
        so(json!({"caminhos": caminhos, "bytes": bytes, "avisos": avisos(&os_avisos(&r))}))
    }

    /// Põe uma imagem na página: dentro da moldura escolhida, ou ao centro da vista. Fica guardada no documento.
    pub fn colocar(&mut self, p: &Value) -> Feito {
        let caminho = PathBuf::from(texto(p, "caminho")?);
        let ext = extensao(&caminho);
        if !POR.contains(&ext.as_str()) {
            return Err(Erro::novo("formato_desconhecido", ext));
        }
        let (nome, bytes) = ler(&caminho)?;
        let mut params = json!({"name": nome, "base64": em_base64(&bytes), "embed": true});
        // A que se acabou de pôr fica escolhida, mas a seguinte não lhe toma o lugar: várias de uma vez são várias. Basta
        // mexer nela para passar a ser uma imagem como as outras, que se pode trocar.
        let ja_posta = self.posta.map(|(id, _)| id);
        let moldura = self.sessao.active().and_then(|s| {
            let id = *s.selection.items.first().filter(|i| s.selection.items.len() == 1 && Some(i.0) != ja_posta)?;
            let it = s.doc.item(id)?;
            (it.is_empty_graphic_frame() || matches!(it.content, designcraft_doc::Content::Graphic(_))).then_some(id.0)
        });
        match moldura {
            Some(id) => params["frame"] = json!(id),
            None => {
                let c = self.vista.a_mesa(self.vista.largura / 2.0, self.vista.altura / 2.0);
                let mesa = self.sessao.layout();
                if let Some((r, q)) = mesa.spread_at(c) {
                    let desvio = self.posta.map_or(0.0, |(_, n)| f64::from(n % 8) * 14.0);
                    params["x"] = json!(q.x + desvio);
                    params["y"] = json!(q.y + desvio);
                    params["spread"] = match r {
                        designcraft_doc::SpreadRef::Doc(i) => json!(i),
                        designcraft_doc::SpreadRef::Parent(i) => json!({"kind": "parent", "index": i}),
                    };
                }
            }
        }
        if let Some(extra) = p["params"].as_object() {
            for (k, v) in extra.iter().filter(|(k, _)| *k != "path") {
                params[k.as_str()] = v.clone();
            }
        }
        let r = self.executar("file.place", &params)?;
        let quantas = self.posta.map_or(0, |(_, n)| n) + 1;
        self.posta = r["id"].as_u64().map(|id| (id, quantas));
        self.quadro(json!({"avisos": avisos(&os_avisos(&r)), "objecto": r["id"]}))
    }

    /// Uma folha em pequeno, em RGBA. `folha` conta as folhas da mesa (as mestras, quando são elas que se vêem).
    pub fn miniatura(&mut self, p: &Value) -> Feito {
        let lado = numero(p, "lado")?.clamp(16.0, MINIATURA_MAX);
        let i = p["folha"].as_u64().unwrap_or(0) as usize;
        let mesa = self.sessao.layout();
        let doc = self.sessao.active().ok_or_else(|| Erro::novo("sem_documento", ""))?.doc.clone();
        let Some(s) = mesa.slots.get(i) else { return Err(Erro::novo("pedido_invalido", format!("folha {i}"))) };
        let r = s.bounds;
        let escala = lado / r.width().max(r.height()).max(1.0);
        let medida = ((r.width() * escala).round().max(1.0) as u32, (r.height() * escala).round().max(1.0) as u32);
        let vista = designcraft_geom::Affine::scale(escala) * designcraft_geom::Affine::translate(-r.origin().to_vec2());
        let opcoes = RenderOptions { printing_only: true, greek_below_px: 2.0, proxies: true, spread_clips: vec![(s.spread, r)], ..RenderOptions::default() };
        let img = Renderer::new().render(&doc, &self.sessao.cache, &[Placed { spread: s.spread, xf: s.xf }], medida, vista, &opcoes);
        Ok(Resposta { valor: json!({"largura": img.width, "altura": img.height}), dados: img.pixels })
    }
}

/// O PDF para a gráfica: PDF/X-4 com a sangria do documento, marcas de corte e de sangria, e imagens a 300 ppp.
fn para_a_grafica() -> [(String, Value); 4] {
    let desce = json!({"downsample": "bicubic", "ppi": 300, "abovePpi": 450});
    [
        ("standard".into(), json!("x4")),
        ("bleed".into(), json!(true)),
        ("marks".into(), json!({"crop": true, "bleed": true, "pageInfo": true})),
        ("compression".into(), json!({"color": desce, "gray": desce})),
    ]
}

/// As letras da marca vêm com o editor: ficam disponíveis sem estarem instaladas no Windows.
pub fn registar_fontes(pasta: &Path) {
    let Ok(lista) = std::fs::read_dir(pasta) else { return };
    let mut ficheiros: Vec<PathBuf> = lista.filter_map(|f| f.ok().map(|f| f.path())).filter(|c| matches!(extensao(c).as_str(), "ttf" | "otf")).collect();
    ficheiros.sort();
    for f in ficheiros {
        if let Ok(bytes) = std::fs::read(&f) {
            FontDb::global().add_font(bytes);
        }
    }
}
