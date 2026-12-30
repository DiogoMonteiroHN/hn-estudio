//! Um documento de cada vez, e o que se lhe pode pedir.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use designcraft_doc::Document;
use designcraft_engine::file_access::{self, AutomationRoots};
use designcraft_engine::{Session, UiRequest};
use designcraft_geom::Point;
use designcraft_render::{Placed, RenderOptions, Renderer, images};
use designcraft_tools::{CanvasLayout, Mods, PointerEvent, PointerKind, ToolKey};
use serde_json::{Value, json};

use crate::avisos::Erro;
use crate::ficheiros::{Espera, Guardado, registar_fontes};
use crate::guias;
use crate::protocolo::{Atende, Feito, Resposta, so};
use crate::vista::{Modo, Vista};

/// Quanto anda um objecto com uma seta, em pontos: um quarto de milímetro. Com Shift, dez vezes mais.
const PASSO: f64 = 72.0 / 25.4 / 4.0;

/// Tira das definições de tinta a cor `nome`, que se troca por `por`. Quem estava ligado a ela continua a sair onde saía; só
/// se saía na chapa dela é que passa para a da cor que fica.
fn tintas_sem(d: &mut Document, nome: &str, por: &str) {
    use designcraft_color::{ColorType, SwatchValue};
    let destino = d.inks.aliases.iter().find(|(a, _)| a == nome).map(|(_, b)| b.clone());
    // Como no PDF: a ligação segue-se primeiro, e a conversão para quadricromia só conta em quem está na ponta.
    let convertida = destino.is_none() && d.inks.to_process.iter().any(|n| n == nome);
    let dependentes: Vec<String> = d.inks.aliases.iter().filter(|(a, b)| b == nome && a != nome).map(|(a, _)| a.clone()).collect();
    d.inks.to_process.retain(|n| n != nome);
    d.inks.aliases.retain(|(a, b)| a != nome && b != nome);
    let chapa = |d: &Document| {
        let directa = d.swatch(por).is_some_and(|s| matches!(s.value, SwatchValue::Color { color_type: ColorType::Spot, .. }));
        (directa && !d.inks.to_process.iter().any(|n| n == por)).then(|| por.to_string())
    };
    let alvo = if convertida { None } else { destino.or_else(|| chapa(d)) };
    for dep in dependentes {
        let Some(alvo) = &alvo else {
            if convertida && !d.inks.to_process.contains(&dep) {
                d.inks.to_process.push(dep);
            }
            continue;
        };
        // Seguir a cadeia a partir do alvo: se lá se volta à própria cor, ligá-la fechava um ciclo.
        let (mut ponta, mut passos) = (Some(alvo.clone()), 0);
        while let Some(p) = ponta.take().filter(|p| *p != dep && passos <= d.inks.aliases.len()) {
            passos += 1;
            match d.inks.aliases.iter().find(|(a, _)| *a == p) {
                Some((_, b)) => ponta = Some(b.clone()),
                None => {
                    d.inks.aliases.push((dep.clone(), alvo.clone()));
                    break;
                }
            }
        }
    }
}

/// Uma cor lisa, das que podem ficar no lugar de outra.
pub fn cor_lisa(s: &designcraft_color::Swatch) -> bool {
    matches!(s.value, designcraft_color::SwatchValue::Color { .. } | designcraft_color::SwatchValue::Paper { .. })
}

/// O que está na última tela mandada: enquanto for igual, não se desenha outra vez.
struct Desenhado {
    doc: Arc<Document>,
    mesa: Arc<CanvasLayout>,
    vista: Vista,
    /// A conta das imagens já descodificadas, se alguma ainda estava por ler.
    imagens: Option<u64>,
}

pub struct Motor {
    pub sessao: Session,
    desenhador: Renderer,
    pub vista: Vista,
    /// De onde veio o ficheiro aberto (um INDD, um IDML): nunca se grava por cima sem confirmação.
    pub origem: Option<PathBuf>,
    pub guardado: Option<Guardado>,
    /// Um ficheiro do InDesign já lido, à espera de quem o abriu dizer que aceita o que se perde.
    pub espera: Option<Espera>,
    desenhado: Option<Desenhado>,
    /// Onde está o rato, para o cursor.
    rato: Option<(Point, Mods)>,
    pub revisao_dita: Option<(u64, u64)>,
    /// A imagem que se acabou de pôr, enquanto for a escolhida, e quantas já se puseram de seguida: cada uma fica um pouco ao lado da anterior.
    pub posta: Option<(u64, u32)>,
    /// A letra escolhida com o cursor parado, à espera do texto.
    pub escolhida: crate::cursor::Escolhida,
    /// O que os comandos podem ler e escrever: nada. Abrir, gravar e exportar têm pedidos próprios.
    fechado: Arc<AutomationRoots>,
}

pub fn texto<'a>(p: &'a Value, chave: &str) -> Result<&'a str, Erro> {
    p[chave].as_str().ok_or_else(|| Erro::novo("pedido_invalido", format!("falta «{chave}»")))
}

pub fn numero(p: &Value, chave: &str) -> Result<f64, Erro> {
    p[chave].as_f64().filter(|n| n.is_finite()).ok_or_else(|| Erro::novo("pedido_invalido", format!("falta «{chave}»")))
}

/// As teclas que estão em baixo: `s` Shift, `a` Alt, `c` Ctrl, `e` espaço.
fn mods(p: &Value) -> Mods {
    let t = p["m"].as_str().unwrap_or_default();
    Mods { shift: t.contains('s'), alt: t.contains('a'), cmd: t.contains('c'), space: t.contains('e'), ..Mods::default() }
}

fn tecla(nome: &str) -> Option<ToolKey> {
    Some(match nome {
        "Enter" => ToolKey::Enter,
        "Escape" => ToolKey::Escape,
        "Backspace" => ToolKey::Backspace,
        "Delete" => ToolKey::Delete,
        "ArrowUp" => ToolKey::Up,
        "ArrowDown" => ToolKey::Down,
        "ArrowLeft" => ToolKey::Left,
        "ArrowRight" => ToolKey::Right,
        "Tab" => ToolKey::Tab,
        "Home" => ToolKey::Home,
        "End" => ToolKey::End,
        "PageUp" => ToolKey::PageUp,
        "PageDown" => ToolKey::PageDown,
        _ => return None,
    })
}

/// Os comandos e as ferramentas do motor, para gerar as listas do ecrã.
pub fn catalogo() -> Value {
    json!({
        "comandos": designcraft_engine::command_specs().iter().map(|c| json!({"id": c.id, "nome": c.label, "menu": c.menu, "atalho": c.shortcut, "parametros": c.params, "regista": c.journal})).collect::<Vec<_>>(),
        "ferramentas": designcraft_tools::TOOL_GROUPS,
    })
}

impl Atende for Motor {
    fn responder(&mut self, p: &Value) -> Feito {
        if !p["vista"].is_null() {
            self.vista = serde_json::from_value::<Vista>(p["vista"].clone()).map_err(|e| Erro::novo("pedido_invalido", e.to_string()))?.verificar()?;
        }
        match texto(p, "pedido")? {
            "novo" => self.novo_documento(p),
            "fechar" => {
                self.largar();
                so(Value::Null)
            }
            "abrir" => self.abrir(p),
            "aceitar" => self.aceitar(),
            "recusar" => {
                self.espera = None;
                so(Value::Null)
            }
            "guardar" => self.guardar(p),
            "verificar" => so(self.verificar()?),
            "exportar" => self.exportar(p),
            "colocar" => self.colocar(p),
            "miniatura" => self.miniatura(p),
            "estado" => so(self.estado()?),
            "ler" => self.ler(p),
            "letras" => so(json!({"letras": crate::ficheiros::letras()})),
            "quadro" => {
                // Quem volta ao ecrã precisa da tela, mesmo que nada tenha mudado.
                if p["tudo"].as_bool() == Some(true) {
                    self.desenhado = None;
                }
                self.quadro(Value::Null)
            }
            "ponteiro" => self.ponteiro(p),
            "tecla" => self.tecla(p),
            "texto" => {
                let t = texto(p, "texto")?;
                if self.sessao.wants_text() {
                    self.escrever(|m| m.executar("text.insert", &json!({"text": t})).map(drop))?;
                }
                self.quadro(Value::Null)
            }
            "compor" => {
                let t = texto(p, "texto")?;
                let fim = p["fim"].as_bool() == Some(true);
                let vista = self.vista.do_motor();
                if fim {
                    self.escrever(|m| Ok(m.sessao.tool_ime_commit(t, vista).map(drop)?))?;
                } else {
                    self.sessao.tool_preedit(t, None, vista)?;
                }
                self.quadro(Value::Null)
            }
            "ferramenta" => {
                let id = texto(p, "id")?;
                if designcraft_tools::tool_info(id).is_none() {
                    return Err(Erro::novo("pedido_invalido", id));
                }
                self.sessao.set_tool(id);
                self.quadro(Value::Null)
            }
            "fazer" => self.fazer(p),
            outro => Err(Erro::novo("pedido_invalido", outro)),
        }
    }

    fn ultima_vontade(&mut self) {
        self.gravar_o_que_falta();
    }
}

impl Motor {
    pub fn novo(fontes: Option<&Path>) -> Self {
        if let Some(pasta) = fontes {
            registar_fontes(pasta);
            // As das legendas são só as grossas; as de texto corrido vão na pasta ao lado, para as legendas não mudarem.
            registar_fontes(&pasta.join("../letras"));
        }
        Self {
            sessao: Session::new(),
            desenhador: Renderer::new(),
            vista: Vista::default(),
            origem: None,
            guardado: None,
            espera: None,
            desenhado: None,
            rato: None,
            posta: None,
            revisao_dita: None,
            escolhida: Default::default(),
            fechado: AutomationRoots::none(),
        }
    }

    fn largar(&mut self) {
        self.sessao = Session::new();
        self.espera = None;
        self.esquecer();
    }

    /// O que se sabia do documento de antes.
    pub fn esquecer(&mut self) {
        self.origem = None;
        self.guardado = None;
        self.desenhado = None;
        self.revisao_dita = None;
        self.rato = None;
        self.posta = None;
    }

    pub fn executar(&mut self, id: &str, p: &Value) -> Result<Value, Erro> {
        let fechado = self.fechado.clone();
        Ok(file_access::confine(Some(&fechado), || self.sessao.execute(id, p))?)
    }

    /// As medidas vêm em pontos: folha, margens, sangria, colunas. As chaves são as do motor (`file.new`).
    fn novo_documento(&mut self, p: &Value) -> Feito {
        numero(p, "largura")?;
        numero(p, "altura")?;
        let mut params = json!({"width": p["largura"], "height": p["altura"], "units": "millimeters"});
        for (nossa, deles) in [
            ("paginas", "pages"),
            ("frente", "facingPages"),
            ("margens", "margins"),
            ("sangria", "bleed"),
            ("colunas", "columns"),
            ("intervalo", "gutter"),
            ("titulo", "title"),
            ("intencao", "intent"),
        ] {
            if !p[nossa].is_null() {
                params[deles] = p[nossa].clone();
            }
        }
        crate::ficheiros::letras_do_computador();
        // Só se larga o que estava aberto depois de o novo existir.
        let mut nova = Session::new();
        let fechado = self.fechado.clone();
        file_access::confine(Some(&fechado), || nova.execute("file.new", &params))?;
        // A letra da marca fica no estilo de base: vale para tudo o que se escrever, e não conta como uma mudança.
        if p["letra"].is_object() {
            nova.execute("style.paragraph.edit", &json!({"name": designcraft_doc::BASIC_PARAGRAPH, "chars": p["letra"]}))?;
            if let Some(d) = nova.active_mut() {
                d.history.undo.clear();
            }
        }
        self.espera = None;
        self.trocar(nova);
        self.quadro(Value::Null)
    }

    /// Uma pergunta ao motor (as amostras, as letras, a história), sem mexer em nada e sem desenhar.
    fn ler(&mut self, p: &Value) -> Feito {
        let id = texto(p, "id")?;
        // Os comandos que ficam no registo são os que mudam o documento.
        if designcraft_engine::find_command(id).is_none_or(|c| c.journal) {
            return Err(Erro::novo("pedido_invalido", id));
        }
        let vazio = json!({});
        so(self.executar(id, if p["p"].is_null() { &vazio } else { &p["p"] })?)
    }

    fn fazer(&mut self, p: &Value) -> Feito {
        let vazio = json!({});
        let parametros = if p["p"].is_null() { &vazio } else { &p["p"] };
        let id = texto(p, "id")?;
        if self.para_o_que_vier(id, parametros) {
            return self.quadro(Value::Null);
        }
        let r = match id {
            "swatch.delete" => self.apagar_cor(parametros)?,
            "object.cornerOptions" => self.cantos(parametros)?,
            _ if self.sessao.active().is_some_and(|s| s.selection.cells.is_some()) => self.nas_celulas(id, parametros)?,
            _ => self.executar(id, parametros)?,
        };
        if id == "edit.selectAll" {
            self.so_da_folha(parametros);
        }
        self.quadro(r)
    }

    /// Várias alterações que se desfazem num passo só. Se uma falhar, fica tudo como estava.
    fn num_passo<T>(&mut self, nome: &str, f: impl FnOnce(&mut Self) -> Result<T, Erro>) -> Result<T, Erro> {
        // Um arrasto que não teve fim (o rato largado fora da janela) fecha-se primeiro, como em qualquer comando.
        if self.sessao.active().is_some_and(|s| s.interaction.is_some()) {
            // Quem o fecha tem de ser um comando que mude o documento: assim o motor também ignora o que a ferramenta ainda mandar
            // desse arrasto. Este é recusado (uma cor fixa não se apaga) e não muda nada.
            let _ = self.executar("swatch.delete", &json!({"name": designcraft_color::swatch::NONE}));
        }
        self.sessao.begin_interaction(nome)?;
        let r = f(self);
        match r {
            Ok(_) => self.sessao.commit_interaction()?,
            Err(_) => self.sessao.cancel_interaction(),
        }
        r
    }

    /// Uma cor em uso não se apaga sem dizer por qual se troca (`por`), como no InDesign: o motor tirava-a da lista e o que
    /// a usava deixava de se ver, sem ninguém dar por isso.
    fn apagar_cor(&mut self, p: &Value) -> Result<Value, Erro> {
        const NOVO: &str = "hn-estudio:cor-que-se-quer-apagar";
        let nome = texto(p, "name")?.to_string();
        let so_a_cor = json!({"name": nome});
        if let Some(por) = p["por"].as_str() {
            // Só por uma cor lisa: um tom desta cor ficaria a depender de si próprio, e um degradê não entra noutro.
            if por == nome || !self.sessao.active().and_then(|s| s.doc.swatch(por)).is_some_and(cor_lisa) {
                return Err(Erro::novo("pedido_invalido", por));
            }
            let r = self.num_passo("Delete Swatch", |m| {
                m.sessao.edit(|d, _| {
                    // As definições de tinta e os grupos são de cada cor: a que fica guarda os seus.
                    let (tintas, grupos) = (d.inks.clone(), d.color_groups.clone());
                    d.rename_swatch_refs(&nome, por);
                    (d.inks, d.color_groups) = (tintas, grupos);
                    tintas_sem(d, &nome, por);
                    d.refresh_gradient_stops();
                    Ok(())
                })?;
                m.executar("swatch.delete", &so_a_cor)
            })?;
            self.trocar_na_escolhida(&nome, por);
            return Ok(r);
        }
        if self.escolhida_usa(&nome) {
            return Err(Erro::novo("cor_em_uso", nome));
        }
        if let Some(doc) = self.sessao.active().map(|s| &s.doc) {
            // O motor sabe seguir uma cor por todo o documento quando ela muda de nome: se o novo não aparece, ninguém a usa.
            let mut outro = Document::clone(doc);
            // As paragens dos degradês guardam a cor que mostram quando a amostra se apaga.
            outro.forget_gradient_stop_swatch(&nome);
            outro.rename_swatch_refs(&nome, NOVO);
            // A cor com que nasce o próximo objecto, os grupos e as tintas não são coisas que se vejam.
            outro.settings.new_object = doc.settings.new_object.clone();
            outro.color_groups = doc.color_groups.clone();
            outro.inks = doc.inks.clone();
            if serde_json::to_string(&outro).map_err(|e| Erro::novo("outro", e.to_string()))?.contains(NOVO) {
                return Err(Erro::novo("cor_em_uso", nome));
            }
        }
        self.executar("swatch.delete", &so_a_cor)
    }

    /// Um comando com células escolhidas. O negrito, o itálico e o estilo de letra do motor saltam as células vazias: numa
    /// linha de títulos por escrever muda-se a letra delas, para quando se escrever. Cada célula parte da letra que tem.
    fn nas_celulas(&mut self, id: &str, p: &Value) -> Result<Value, Erro> {
        let Some((doc, escolha)) = self.sessao.active().and_then(|s| Some((s.doc.clone(), s.selection.cells?))) else { return self.executar(id, p) };
        let Some(tabela) = doc.story(escolha.story).and_then(|x| x.find_table(escolha.table)) else { return self.executar(id, p) };
        let casas = tabela.selected_owners(escolha.range);
        let vazia = |&(r, c): &(usize, usize)| tabela.cell(r, c).is_some_and(|x| x.text.is_empty());
        let vazias: Vec<(usize, usize)> = casas.iter().copied().filter(vazia).collect();
        if vazias.is_empty() || !matches!(id, "type.bold" | "type.italic" | "style.character.apply") {
            return self.executar(id, p);
        }
        let db = designcraft_fonts::FontDb::global().scoped(doc.font_scope);
        let letra = |&(r, c): &(usize, usize)| {
            let st = &tabela.cell(r, c)?.text;
            let (_, base) = doc.styles.resolve_para(st.paras.first()?);
            Some(doc.styles.resolve_char(&base, &st.chars.first()?.format))
        };
        let negrito = id == "type.bold";
        // Liga ou desliga conforme a primeira célula, e para todas o mesmo.
        let ligar = p["on"].as_bool().or_else(|| {
            let l = letra(casas.first()?)?;
            let (peso, inclinada) = db.traits_of(&l.font_family, &l.font_style);
            Some(if negrito { peso < 650.0 } else { !inclinada })
        }).unwrap_or(true);
        let (b, i) = if negrito { (Some(ligar), None) } else { (None, Some(ligar)) };
        let estilo = |casa: &(usize, usize)| letra(casa).and_then(|l| db.linked_style(&l.font_family, &l.font_style, b, i).filter(|n| *n != l.font_style));
        let nome = p["name"].as_str();
        let novas: Vec<_> = vazias.iter().map(|v| (*v, if nome.is_some() { None } else { estilo(v) })).collect();
        if nome.is_none() && vazias.len() == casas.len() && novas.iter().all(|(_, n)| n.is_none()) {
            return Err(Erro::novo("sem_esse_estilo", ""));
        }
        self.num_passo("Character", |m| {
            if vazias.len() < casas.len() || nome.is_some() {
                let r = m.executar(id, &if nome.is_some() { p.clone() } else { json!({"on": ligar}) });
                // «Nada a mudar» nas cheias não impede as vazias de mudar.
                if r.is_err() && novas.iter().all(|(_, n)| n.is_none()) {
                    return r;
                }
            }
            let limpar = p["clearOverrides"].as_bool().unwrap_or(false);
            m.sessao.edit(|d, _| {
                for ((row, col), novo) in novas {
                    let casa = designcraft_doc::CellAddr { table: escolha.table, row, col };
                    let Some(st) = d.text_story_mut(escolha.story, Some(casa)) else { continue };
                    let (Some(run), Some(paragrafo)) = (st.chars.first_mut(), st.paras.first()) else { continue };
                    if let Some(nome) = nome {
                        // Como nas cheias: o que fica igual ao estilo deixa de ser mudança à parte, para o acompanhar.
                        let (_, mut herdada) = doc.styles.resolve_para(paragrafo);
                        herdada.apply(&doc.styles.char_style_attrs(nome));
                        run.format.style = nome.to_string();
                        if limpar { run.format.over = Default::default() } else { run.format.over.retain_differences(&herdada) }
                    }
                    if let Some(novo) = novo {
                        run.format.over.font_style = Some(novo);
                    }
                    st.rev = st.rev.wrapping_add(1);
                }
                Ok(())
            })?;
            Ok(Value::Null)
        })
    }

    /// Muda a forma ou o tamanho dos cantos sem mexer no resto: cada canto de cada objecto fica com o que já tinha.
    fn cantos(&mut self, p: &Value) -> Result<Value, Erro> {
        const TAMANHO: f64 = 11.34; // 4 mm, para uma forma nova num canto sem tamanho
        let ids = self.sessao.active().map(|s| s.selection.items.clone()).unwrap_or_default();
        if !p["ids"].is_null() || !p["corners"].is_null() || ids.is_empty() {
            return self.executar("object.cornerOptions", p);
        }
        self.num_passo("Corner Options", |m| {
            let mut r = Value::Null;
            for id in ids {
                let Some(it) = m.sessao.active().and_then(|s| s.doc.item(id)) else { continue };
                let cantos: Vec<Value> = json!(it.corners)["corners"].as_array().into_iter().flatten().map(|c| {
                    let forma = if p["shape"].is_null() { &c["shape"] } else { &p["shape"] };
                    let tamanho = p["size"].as_f64().or(c["size"].as_f64().filter(|t| *t > 0.0)).unwrap_or(TAMANHO);
                    // Um canto direito num objecto que tem outros redondos continua direito quando só se muda o tamanho.
                    if forma == "none" { json!({"shape": "none", "size": c["size"]}) } else { json!({"shape": forma, "size": tamanho}) }
                }).collect();
                r = m.executar("object.cornerOptions", &json!({"ids": [id.0], "corners": cantos}))?;
            }
            Ok(r)
        })
    }

    /// «Seleccionar tudo» é tudo o que está na folha que se vê: o motor escolhe o documento inteiro, e apagar a seguir
    /// levaria as páginas que não estão à vista.
    fn so_da_folha(&mut self, p: &Value) {
        let Some(folha) = p["folha"].as_u64() else { return };
        let Some(s) = self.sessao.active_mut().filter(|s| s.selection.text.is_none()) else { return };
        let qual = if s.editing_parents { designcraft_doc::SpreadRef::Parent(folha as usize) } else { designcraft_doc::SpreadRef::Doc(folha as usize) };
        let doc = s.doc.clone();
        s.selection.items.retain(|i| doc.find(*i).is_some_and(|l| l.spread == qual));
    }

    fn ponteiro(&mut self, p: &Value) -> Feito {
        let eventos = p["eventos"].as_array().ok_or_else(|| Erro::novo("pedido_invalido", "falta «eventos»"))?;
        let vista = self.vista.do_motor();
        let mut lidos = Vec::with_capacity(eventos.len());
        for e in eventos {
            let kind = match e["t"].as_str().unwrap_or_default() {
                "baixo" => PointerKind::Down,
                "arrasta" => PointerKind::Drag,
                "cima" => PointerKind::Up,
                "passa" => PointerKind::Move,
                "duplo" | "triplo" => PointerKind::DoubleClick,
                outro => return Err(Erro::novo("pedido_invalido", format!("ponteiro «{outro}»"))),
            };
            let cliques = match e["t"].as_str() {
                Some("duplo") => 2,
                Some("triplo") => 3,
                _ => 1,
            };
            let pos = self.vista.a_mesa(numero(e, "x")?, numero(e, "y")?);
            lidos.push(PointerEvent { kind, pos, mods: mods(e), clicks: cliques });
        }
        // Escolher as células de uma tabela, ou uma imagem que falhou, não pode deixar um arrasto a meio: o primeiro
        // erro guarda-se e os eventos seguintes entregam-se na mesma.
        let mut falhou = None;
        for ev in lidos {
            self.rato = Some((ev.pos, ev.mods));
            let fechado = self.fechado.clone();
            if let Err(e) = file_access::confine(Some(&fechado), || self.sessao.pointer(&ev, vista)) {
                falhou.get_or_insert(e);
            }
        }
        match falhou {
            Some(e) => Err(e.into()),
            None => self.quadro(Value::Null),
        }
    }

    fn tecla(&mut self, p: &Value) -> Feito {
        let m = mods(p);
        let Some(k) = tecla(texto(p, "tecla")?) else { return self.quadro(json!({"apanhada": false})) };
        let fechado = self.fechado.clone();
        let vista = self.vista.do_motor();
        if file_access::confine(Some(&fechado), || self.sessao.tool_key(k, m, vista))? {
            return self.quadro(json!({"apanhada": true}));
        }
        // Com a ferramenta parada, apagar e as setas são para o que está escolhido.
        let ha_escolha = self.sessao.active().is_some_and(|d| !d.selection.items.is_empty() || !d.selection.guides.is_empty() || d.selection.cells.is_some());
        let guias = self.sessao.active().is_some_and(|d| !d.selection.guides.is_empty());
        if ha_escolha && p["so"].as_bool() != Some(true) {
            let passo = if m.shift { PASSO * 10.0 } else { PASSO };
            let mover = |dx: f64, dy: f64| {
                Some(if guias { ("guide.moveBy", json!({"dx": dx, "dy": dy})) } else { ("transform.move", json!({"dx": dx, "dy": dy, "copy": m.alt})) })
            };
            let comando = match k {
                ToolKey::Backspace | ToolKey::Delete => Some(("edit.clear", json!({}))),
                ToolKey::Left => mover(-passo, 0.0),
                ToolKey::Right => mover(passo, 0.0),
                ToolKey::Up => mover(0.0, -passo),
                ToolKey::Down => mover(0.0, passo),
                _ => None,
            };
            if let Some((id, p)) = comando {
                self.executar(id, &p)?;
                return self.quadro(json!({"apanhada": true}));
            }
        }
        self.quadro(json!({"apanhada": false}))
    }

    /// O que as ferramentas pediram ao ecrã: uma janela, ou outra vista.
    fn pedidos(&mut self) -> Vec<Value> {
        std::mem::take(&mut self.sessao.ui_requests)
            .into_iter()
            .map(|r| match r {
                UiRequest::Dialog { id, params } => json!({"dialogo": id, "p": params}),
                UiRequest::View { params } => json!({"vista": params}),
                UiRequest::Pick { purpose, params } => json!({"escolher": purpose, "p": params}),
            })
            .collect()
    }

    /// O que o ecrã desenha: a tela (só se mudou), as guias por cima e o cursor.
    pub fn quadro(&mut self, resultado: Value) -> Feito {
        let inicio = std::time::Instant::now();
        let vista = self.vista.clone();
        let info = vista.do_motor();
        let mesa = self.sessao.layout();
        let Some(st) = self.sessao.active() else { return Err(Erro::novo("sem_documento", "")) };
        let (doc, uid, revisao) = (st.doc.clone(), st.uid, st.revision);
        let seleccao: Vec<u64> = st.selection.items.iter().map(|i| i.0).collect();
        if self.posta.is_some_and(|(id, _)| seleccao != [id]) {
            self.posta = None;
        }
        let texto = st.selection.text.is_some();
        let mestras = st.editing_parents;
        let mut dados = Vec::new();
        let mut tela = Value::Null;
        let imagens = images::generation();
        let igual = self.desenhado.as_ref().is_some_and(|d| Arc::ptr_eq(&d.doc, &doc) && d.vista == vista && d.mesa == mesa && d.imagens.is_none_or(|g| g == imagens));
        if !igual {
            let img = self.desenhar(&doc, &mesa, &vista);
            tela = json!([img.width, img.height]);
            dados = img.pixels;
            let faltam = self.desenhador.images_pending();
            self.desenhado = Some(Desenhado { doc, mesa, vista: vista.clone(), imagens: faltam.then_some(imagens) });
        }
        let ms_tela = inicio.elapsed().as_secs_f64() * 1000.0;
        let mut marcas = guias::das_folhas(&self.sessao, &vista);
        marcas.extend(guias::da_seleccao(&mut self.sessao, &vista));
        let guias = guias::da_ferramenta(&mut self.sessao, &vista);
        let cursor = self.rato.map(|(p, m)| serde_json::to_value(self.sessao.cursor(p, m, info)).unwrap_or_default());
        let mudou = self.revisao_dita != Some((uid, revisao));
        self.revisao_dita = Some((uid, revisao));
        let pedidos = self.pedidos();
        Ok(Resposta {
            valor: json!({
                "tela": tela,
                "marcas": marcas,
                "guias": guias,
                "cursor": cursor,
                "ferramenta": self.sessao.tool_id(),
                "ocupada": self.sessao.tool_busy(),
                // Ainda há imagens por ler: o ecrã volta a pedir.
                "tiques": self.desenhado.as_ref().is_some_and(|d| d.imagens.is_some()),
                "escreve": self.sessao.wants_text(),
                "texto": texto,
                "mestras": mestras,
                "seleccao": seleccao,
                "revisao": revisao,
                "mudou": mudou,
                "pedidos": pedidos,
                "resultado": resultado,
                "ms": [ms_tela, inicio.elapsed().as_secs_f64() * 1000.0],
            }),
            dados,
        })
    }

    fn desenhar(&mut self, doc: &Document, mesa: &CanvasLayout, vista: &Vista) -> designcraft_render::Rendered {
        let postas: Vec<Placed> = mesa.slots.iter().map(|s| Placed { spread: s.spread, xf: s.xf }).collect();
        let normal = vista.normal();
        // Na previsão corta-se cada folha pelo que se imprime; no modo normal vê-se a mesa toda.
        let cortes = mesa
            .slots
            .iter()
            .map(|s| {
                let corte = match vista.modo {
                    Modo::Normal => s.pasteboard,
                    Modo::Previsao => s.bounds,
                    Modo::Sangria => doc.spread(s.spread).and_then(|sp| sp.bleed_rect(doc.settings.bleed)).map_or(s.bounds, |r| s.xf.transform_rect_bbox(r)),
                };
                (s.spread, corte)
            })
            .collect();
        let grelha = if normal && vista.grelha {
            mesa.slots.iter().map(|s| (s.spread, s.xf.inverse().transform_rect_bbox(s.pasteboard))).collect()
        } else {
            Vec::new()
        };
        let [r, g, b] = vista.fundo;
        let opcoes = RenderOptions {
            background: Some([r, g, b, 255]),
            printing_only: !normal,
            // Texto mais pequeno do que isto não se lê: vai em barras, como no InDesign.
            greek_below_px: 3.0 * vista.densidade,
            highlight_missing_fonts: normal,
            condition_indicators: normal,
            document_grid: grelha,
            spread_clips: cortes,
            defer_images: true,
            ..RenderOptions::default()
        };
        self.desenhador.render(doc, &self.sessao.cache, &postas, vista.pixeis(), vista.para_pixeis(), &opcoes)
    }
}

#[cfg(test)]
#[path = "testes.rs"]
mod testes;
