//! Motion simples (F4): título de abertura, nome em baixo e fecho com logo, por cima do vídeo.
//!
//! O ecrã desenha cada elemento num PNG transparente do tamanho do destino; o visor mostra esse PNG e a exportação
//! sobrepõe-no. Por isso saem iguais, e o ffmpeg não precisa das letras nem do logo.
//! - A abertura e o nome ficam por cima do vídeo e por baixo das legendas; não mudam a duração.
//! - O fecho ACRESCENTA tempo no fim (a última imagem parada, com o cartão por cima): nunca tapa nem corta fala.
//! - A marca pequena está por baixo de tudo isso, do princípio ao fim; sai enquanto se lê o nome, e o cartão do fecho tapa-a.
//! - Tudo desligado por omissão. Os tempos e a subida têm de ser iguais aos de `src/ecras/motion/tempos.ts`.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::io::Read;
use std::path::{Path, PathBuf};

use tauri::ipc::{InvokeBody, Request};

use crate::projecto::{ElementoMotion, PecaDoMotion, Projecto};

/// Quanto demora a entrada e a saída.
pub const TRANSICAO_MS: i64 = 400;
/// O cartão escuro da publicidade: quanto demora a tapar a última imagem, e a apagar-se tudo no fim.
const ENTRADA_ESCURA_MS: i64 = 700;
const APAGAR_MS: i64 = 350;
/// Quanto sobe ao entrar, num quadro de 1920 de altura.
const SUBIDA_PX: f64 = 40.0;
/// Menos do que isto no ecrã não se lê.
const MINIMO_MS: i64 = 2 * TRANSICAO_MS;
/// Até quanto o corte pode ter tirado ao princípio de uma parte sem a peça dela se perder.
const CORTADO_MS: i64 = 1500;

/// Um PNG por cima do vídeo, em ms da linha do tempo.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Camada {
    pub imagem: PathBuf,
    pub inicio_ms: i64,
    pub fim_ms: i64,
    pub fecho: bool,
    /// Só no fecho: o cartão da publicidade, que entra devagar e acaba em preto.
    pub escuro: bool,
    /// A marca pequena: do princípio ao fim, parada e sem entrada nem saída.
    pub fixa: bool,
    /// Quando é que a marca pequena não se vê.
    pub salta: Vec<(i64, i64)>,
}

impl Camada {
    /// O que abre o vídeo já lá está inteiro na primeira imagem, que é a que fica de capa.
    fn abre(&self) -> bool {
        self.inicio_ms == 0 && !self.fecho
    }
    fn entrada_ms(&self) -> i64 {
        if self.escuro { ENTRADA_ESCURA_MS.min((self.fim_ms - self.inicio_ms) * 2 / 5) } else { TRANSICAO_MS }
    }
    /// Quanto leva o cartão escuro a ir para preto. Num cartão curto, as duas coisas encolhem, para o logótipo se chegar a ver inteiro.
    fn apagar_ms(&self) -> i64 {
        APAGAR_MS.min((self.fim_ms - self.inicio_ms) / 4)
    }
}

/// Quanto o fecho acrescenta ao fim do vídeo.
pub fn fecho_ms(p: &Projecto) -> i64 {
    if p.motion.fecho.ligado { p.motion.fecho.duracao_ms.max(0) } else { 0 }
}

/// O plano a que uma frase, um passo ou um capítulo está preso: o que mostra esse instante do bruto ou, se um corte lho tirou, o que começa logo a
/// seguir. O recorte que abre o vídeo (`abre`) repete um bocado de um dos planos: é do plano. As mesmas contas de `planoPreso`, em `edicao.ts`.
pub(crate) fn plano_preso(clips: &[crate::projecto::Clip], abre: Option<&str>, bruto_id: &str, ms: i64) -> Option<usize> {
    let dele = |i: &usize| clips[*i].bruto_id == bruto_id && ms < clips[*i].saida_ms && ms >= clips[*i].entrada_ms - CORTADO_MS;
    let v: Vec<usize> = (0..clips.len()).filter(dele).collect();
    let planos: Vec<usize> = v.iter().copied().filter(|&i| Some(clips[i].id.as_str()) != abre).collect();
    let v = if planos.is_empty() { v } else { planos };
    v.iter().copied().find(|&i| ms >= clips[i].entrada_ms).or(v.first().copied())
}

/// Onde fica cada peça no vídeo montado: início e fim, por ordem. A que está num trecho que saiu não vem, e cada uma acaba antes
/// de começar a seguinte: estão as duas no mesmo sítio do ecrã (o nome de quem fala é em baixo, e só acaba por causa de outro nome).
/// As mesmas contas de `ondeFicamAsPecas`, em `tempos.ts`.
pub(crate) fn pecas(p: &Projecto, clips_ms: i64) -> Vec<(&PecaDoMotion, i64, i64)> {
    let clips = crate::corte::exportar::clips_de_video(p);
    let mut v: Vec<_> = p
        .motion
        .pecas
        .iter()
        .filter(|x| x.elemento.ligado && matches!(x.tipo.as_str(), "capitulo" | "passo" | "frase" | "nome"))
        .filter_map(|x| {
            let k = plano_preso(&clips, p.ia.abre().map(|a| a.clip_id.as_str()), &x.bruto_id, x.no_bruto_ms)?;
            let (c, pos) = (&clips[k], clips[..k].iter().map(|c| c.duracao_ms()).sum::<i64>());
            let vel = if c.velocidade > 0.0 { c.velocidade } else { 1.0 };
            let inicio = pos + ((x.no_bruto_ms - c.entrada_ms).max(0) as f64 / vel).round() as i64;
            let ate = match x.tipo.as_str() {
                // Uma frase fala do plano em que está: sai com ele. Um plano por cima só lhe tapa a imagem.
                "frase" => clips_ms.min(clips[k..].windows(2).take_while(|v| v[0].so_tapa(&v[1])).fold(pos + c.duracao_ms(), |t, v| t + v[1].duracao_ms())),
                // O nome é de quem se vê: sai quando o vídeo passa a outro ficheiro, ou lhe põe outra imagem por cima.
                // Um passo é o que se está a fazer: por cima do gesto seguinte, ensinava mal.
                "passo" => clips_ms.min(clips[k + 1..].iter().take_while(|y| y.bruto_id == c.bruto_id).fold(pos + c.duracao_ms(), |t, y| t + y.duracao_ms())),
                "nome" => clips_ms.min(clips[k + 1..].iter().take_while(|y| y.bruto_id == c.bruto_id && y.por_cima.is_none()).fold(pos + c.duracao_ms(), |t, y| t + y.duracao_ms())),
                _ => clips_ms,
            };
            Some((x, inicio, (inicio + x.elemento.duracao_ms).min(ate)))
        })
        .collect();
    v.sort_by_key(|x| x.1);
    for i in 0..v.len() {
        let em_baixo = v[i].0.tipo == "nome";
        if let Some(k) = (i + 1..v.len()).find(|&k| (v[k].0.tipo == "nome") == em_baixo) {
            v[i].2 = v[i].2.min(v[k].1);
        }
    }
    v
}

/// Se só lhe faltava isto para sair, o título sai com o plano: a desaparecer por cima do seguinte parecia esquecido (24/12/2026).
const RESTO_DO_TITULO_MS: i64 = 600;
const TITULO_LE_SE_MS: i64 = 1500;

/// Onde acaba o título de abertura. As mesmas contas de `fimDoTitulo`, em `tempos.ts`.
fn fim_do_titulo(p: &Projecto, inicio: i64, fim: i64) -> i64 {
    let mut t = 0;
    for c in crate::corte::exportar::clips_de_video(p) {
        t += c.duracao_ms();
        if t >= fim {
            break;
        }
        if t >= fim - RESTO_DO_TITULO_MS && t - inicio >= TITULO_LE_SE_MS {
            return t;
        }
    }
    fim
}

/// As camadas ligadas, por ordem. `clips_ms` é a duração da linha do tempo sem o fecho.
pub fn camadas(p: &Projecto, clips_ms: i64) -> Vec<Camada> {
    let do_video = |e: &ElementoMotion| {
        let (inicio, mut fim) = (e.inicio_ms.max(0), (e.inicio_ms.max(0) + e.duracao_ms).min(clips_ms));
        if std::ptr::eq(e, &p.motion.abertura) {
            fim = fim_do_titulo(p, inicio, fim);
        }
        let imagem = e.imagem.as_ref().filter(|_| e.ligado && fim - inicio >= MINIMO_MS)?;
        Some(Camada { imagem: imagem.into(), inicio_ms: inicio, fim_ms: fim, ..Default::default() })
    };
    let nome = do_video(&p.motion.nome);
    let marca = p.motion.marca.as_ref().map(|m| &m.elemento).filter(|e| e.ligado && clips_ms > 0).and_then(|e| e.imagem.as_ref());
    let pecas: Vec<_> = pecas(p, clips_ms).into_iter().filter(|(_, inicio, fim)| fim - inicio >= MINIMO_MS).collect();
    // O nome de quem fala fica no mesmo canto. O fim não é o do vídeo: mudar a duração refazia todos os blocos da exportação.
    let postos = pecas.iter().filter(|(x, _, _)| x.tipo == "nome" && x.elemento.imagem.is_some()).map(|(_, inicio, fim)| (*inicio, *fim));
    let salta = nome.iter().map(|n| (n.inicio_ms, n.fim_ms)).chain(postos).collect();
    let marca = marca.map(|i| Camada { imagem: i.into(), fim_ms: i64::MAX, fixa: true, salta, ..Default::default() });
    let mut v: Vec<Camada> = [marca, do_video(&p.motion.abertura), nome].into_iter().flatten().collect();
    for (x, inicio, fim) in pecas {
        if let Some(i) = &x.elemento.imagem {
            v.push(Camada { imagem: i.into(), inicio_ms: inicio, fim_ms: fim, ..Default::default() });
        }
    }
    if let (true, Some(i)) = (fecho_ms(p) > 0, &p.motion.fecho.imagem) {
        v.push(Camada { imagem: i.into(), inicio_ms: clips_ms, fim_ms: clips_ms + fecho_ms(p), fecho: true, escuro: p.imagem.acabamento.as_ref().is_some_and(|a| a.cena > 0.0), ..Default::default() });
    }
    v
}

fn medidas(imagem: &Path) -> Option<(u32, u32)> {
    let mut b = Vec::new();
    std::fs::File::open(imagem).ok()?.take(32).read_to_end(&mut b).ok()?;
    crate::capa::medidas_png(&b).ok()
}

/// O que impede exportar, em frases para o Davi.
pub fn problemas(p: &Projecto, clips_ms: i64) -> Vec<String> {
    let mut v = Vec::new();
    let pronto = |e: &ElementoMotion| {
        let medida = e.imagem.as_deref().filter(|_| e.desenho.is_some()).and_then(|i| medidas(Path::new(i)));
        medida == Some((p.destino.largura, p.destino.altura))
    };
    if p.motion.marca.as_ref().is_some_and(|m| m.elemento.ligado && !pronto(&m.elemento)) {
        v.push("A marca pequena não está pronta: abre a peça no Montar com a ligação ao Hub feita, ou desliga-a no separador Texto.".into());
    }
    let mut ver = |nome: &str, e: &ElementoMotion, no_fim: bool| {
        if !e.ligado {
            return;
        }
        if !pronto(e) {
            v.push(format!("{nome} não está pronto: abre o ecrã Motion para o fazer de novo, ou desliga-o."));
        }
        let curto = if no_fim { e.duracao_ms } else { (e.inicio_ms.max(0) + e.duracao_ms).min(clips_ms) - e.inicio_ms.max(0) };
        if clips_ms > 0 && curto < MINIMO_MS {
            v.push(format!("{nome} não chega a ver-se: dá-lhe mais tempo ou muda onde começa, no Motion."));
        }
    };
    ver("O título de abertura", &p.motion.abertura, false);
    ver("O nome em baixo", &p.motion.nome, false);
    ver("O fecho", &p.motion.fecho, true);
    for (x, inicio, fim) in pecas(p, clips_ms) {
        let que = match x.tipo.as_str() {
            "capitulo" => "A abertura do capítulo",
            "frase" => "A frase",
            "nome" => "O nome de quem fala",
            _ => "O nome do passo",
        };
        let nome = format!("{que} «{}»", x.elemento.texto.trim());
        ver(&nome, &ElementoMotion { inicio_ms: inicio, duracao_ms: fim - inicio, ..x.elemento.clone() }, false);
    }
    v
}

fn seg(ms: i64) -> String {
    format!("{:.3}", ms as f64 / 1000.0)
}

/// Junta as entradas dos PNG ao ffmpeg, pela ordem de `camadas`.
pub fn entradas(c: &mut std::process::Command, camadas: &[Camada], fps: f64) {
    for x in camadas {
        if x.fixa {
            // Uma imagem só, que o `overlay` repete: lê-la outra vez a cada imagem do vídeo inteiro pesava.
            c.arg("-i").arg(&x.imagem);
            continue;
        }
        // Uma imagem a menos no fim (já transparente): se passasse do vídeo, o `overlay` acrescentava-lhe uma imagem.
        // O fecho só precisa da entrada, depois repete-se a última.
        let dura = if x.fecho { x.entrada_ms() + 200 } else { x.fim_ms - x.inicio_ms - 40 };
        c.args(["-loop", "1", "-framerate", &format!("{fps}"), "-t", &seg(dura), "-i"]).arg(&x.imagem);
    }
}

/// Filtros de `[vc]` a `[vout]`: abertura e nome, legendas (`legendas`, se houver) e fecho. `primeira` é o índice da
/// primeira entrada dos PNG; `desde`, quantas imagens já ficaram para trás (só num bloco). Sem camadas dá exactamente o que se fazia antes de haver Motion.
pub fn filtros(camadas: &[Camada], primeira: usize, altura: u32, fps: f64, imagens_do_fecho: i64, desde: usize, legendas: Option<&str>) -> Vec<String> {
    let mut g = Vec::new();
    let mut actual = "vc".to_string();
    if imagens_do_fecho > 0 {
        // O `tpad` começa a contar no fim do último pedaço, que pode cair uma imagem à frente: renumera-se a seguir.
        g.push(format!("[{actual}]tpad=stop_mode=clone:stop={imagens_do_fecho},setpts={}/{fps}/TB[vf]", if desde > 0 { format!("(N+{desde})") } else { "N".into() }));
        actual = "vf".into();
    }
    let subida = SUBIDA_PX * altura as f64 / 1920.0;
    let t = seg(TRANSICAO_MS);
    let sobrepor = |g: &mut Vec<String>, actual: &mut String, i: usize, x: &Camada| {
        if x.fixa {
            let quando: Vec<String> = x.salta.iter().map(|(a, b)| format!("between(t,{},{})", seg(*a), seg(*b))).collect();
            let quando = if quando.is_empty() { String::new() } else { format!(":enable='not({})'", quando.join("+")) };
            g.push(format!("[{}:v]format=rgba,scale=iw:ih:out_color_matrix=bt709:out_range=tv,format=yuva420p[m{i}]", primeira + i));
            g.push(format!("[{actual}][m{i}]overlay=x=0:y=0{quando}:eof_action=repeat[s{i}]"));
            *actual = format!("s{i}");
            return;
        }
        let ini = seg(x.inicio_ms);
        let entrar = if x.abre() { String::new() } else { format!(",fade=t=in:st=0:d={}:alpha=1", seg(x.entrada_ms())) };
        // O fecho fica até ao fim do ficheiro; os outros também saem.
        let sair = if x.fecho { String::new() } else { format!(",fade=t=out:st={}:d={t}:alpha=1", seg(x.fim_ms - x.inicio_ms - TRANSICAO_MS)) };
        // Matriz 709 explícita: sem ela o ffmpeg passava o PNG para YUV em BT.601 e as cores da marca saíam desviadas.
        g.push(format!(
            "[{}:v]format=rgba{entrar}{sair},scale=iw:ih:out_color_matrix=bt709:out_range=tv,format=yuva420p,setpts=PTS-STARTPTS+{ini}/TB[m{i}]",
            primeira + i
        ));
        let y = if x.fecho || x.abre() { "0".into() } else { format!("{subida:.2}*pow(1-clip((t-{ini})/{t},0,1),3)") };
        // O fecho não tem fim no filtro: a última imagem do ficheiro não pode ficar sem ele por um arredondamento.
        let quando = if x.fecho { format!("gte(t,{ini})") } else { format!("between(t,{ini},{})", seg(x.fim_ms)) };
        let fim = if x.fecho { "repeat" } else { "pass" };
        g.push(format!("[{actual}][m{i}]overlay=x=0:y='{y}':enable='{quando}':eof_action={fim}[s{i}]"));
        *actual = format!("s{i}");
    };
    for (i, x) in camadas.iter().enumerate().filter(|(_, x)| !x.fecho) {
        sobrepor(&mut g, &mut actual, i, x);
    }
    let fecho = camadas.iter().enumerate().find(|(_, x)| x.fecho);
    let depois = if fecho.is_some() { "vl" } else { "vout" };
    g.push(format!("[{actual}]{}[{depois}]", legendas.unwrap_or("null")));
    if let Some((i, x)) = fecho {
        let mut actual = depois.to_string();
        sobrepor(&mut g, &mut actual, i, x);
        let apagar = if x.escuro { format!("fade=t=out:st={}:d={}", seg(x.fim_ms - x.apagar_ms()), seg(x.apagar_ms())) } else { "null".into() };
        g.push(format!("[{actual}]{apagar}[vout]"));
    }
    g
}

/// Grava o PNG em `<pasta do projecto>/<nome do projecto>-motion/<elemento>-<resumo>.png`. O nome vem do conteúdo: uma
/// versão antiga do projecto continua a ter a imagem dela.
fn gravar(projecto: &Path, elemento: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    if !matches!(elemento, "abertura" | "nome" | "fecho" | "capitulo" | "passo" | "frase" | "marca") {
        return Err("elemento do Motion desconhecido".into());
    }
    crate::capa::medidas_png(bytes)?;
    if projecto.extension().and_then(|e| e.to_str()) != Some(crate::projecto::EXTENSAO) {
        return Err("falta o ficheiro do projecto".into());
    }
    let nome = projecto.file_stem().unwrap_or_default().to_string_lossy();
    let pasta = projecto.parent().unwrap_or_else(|| Path::new(".")).join(format!("{nome}-motion"));
    std::fs::create_dir_all(&pasta).map_err(|e| format!("não consegui criar {}: {e}", pasta.display()))?;
    let mut h = DefaultHasher::new();
    bytes.hash(&mut h);
    let destino = pasta.join(format!("{elemento}-{:016x}.png", h.finish()));
    if !destino.is_file() {
        let parcial = destino.with_extension("parte");
        std::fs::write(&parcial, bytes).and_then(|_| std::fs::rename(&parcial, &destino)).map_err(|e| format!("não consegui gravar {}: {e}", destino.display()))?;
    }
    Ok(destino)
}

/// Corpo: bytes do PNG. Cabeçalhos: `x-projecto` (percent-encoded) e `x-elemento`.
#[tauri::command]
pub fn motion_guardar(request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("a imagem tem de chegar como bytes".into());
    };
    let ler = |n: &str| request.headers().get(n).and_then(|v| v.to_str().ok()).ok_or(format!("falta o cabeçalho {n}"));
    let projecto = crate::capa::descodificar_percentagem(ler("x-projecto")?)?;
    gravar(Path::new(&projecto), ler("x-elemento")?, bytes).map(|c| c.display().to_string())
}

#[cfg(test)]
mod testes {
    use super::*;

    fn elemento(inicio: i64, dur: i64) -> ElementoMotion {
        ElementoMotion { ligado: true, inicio_ms: inicio, duracao_ms: dur, imagem: Some("/nao/existe.png".into()), desenho: Some("x".into()), ..Default::default() }
    }

    #[test]
    fn desligado_nao_muda_nada() {
        let p = crate::projecto::novo("x", None);
        assert!(camadas(&p, 5000).is_empty() && problemas(&p, 5000).is_empty() && fecho_ms(&p) == 0);
        assert_eq!(filtros(&[], 3, 1920, 30.0, 0, 0, None), vec!["[vc]null[vout]"]);
        assert_eq!(filtros(&[], 3, 1920, 30.0, 0, 0, Some("ass=filename=l.ass")), vec!["[vc]ass=filename=l.ass[vout]"]);
    }

    #[test]
    fn o_fecho_comeca_depois_da_ultima_imagem_do_corte() {
        let mut p = crate::projecto::novo("x", None);
        p.motion.abertura = elemento(0, 2500);
        p.motion.nome = elemento(4000, 5000);
        p.motion.fecho = elemento(0, 2000);
        let c = camadas(&p, 6000);
        assert_eq!(c.iter().map(|x| (x.inicio_ms, x.fim_ms, x.fecho)).collect::<Vec<_>>(), vec![(0, 2500, false), (4000, 6000, false), (6000, 8000, true)]);
        // As legendas ficam por cima da abertura e por baixo do fecho.
        let g = filtros(&c, 2, 1920, 30.0, 60, 0, Some("ass=x"));
        assert_eq!(g[0], "[vc]tpad=stop_mode=clone:stop=60,setpts=N/30/TB[vf]");
        assert!(g.iter().any(|f| f == "[s1]ass=x[vl]") && g.last().unwrap() == "[s2]null[vout]", "{g:?}");
    }

    /// Os mesmos números do teste «o título sai com o plano», em `testes/doObjectivo.test.ts`.
    #[test]
    fn o_titulo_sai_com_o_plano_se_so_lhe_faltava_um_bocadinho() {
        let clip = |id: &str, dura: i64, pos: i64| serde_json::from_value(serde_json::json!({ "id": id, "bruto_id": "a", "entrada_ms": 0, "saida_ms": dura, "posicao_ms": pos, "velocidade": 1.0 })).unwrap();
        let acaba = |planos: &[i64], inicio: i64| {
            let mut p = crate::projecto::novo("x", None);
            p.linha_do_tempo.faixas[0].clips = planos.iter().enumerate().map(|(k, d)| clip(&k.to_string(), *d, planos[..k].iter().sum())).collect();
            p.motion.abertura = elemento(inicio, 2500);
            camadas(&p, planos.iter().sum())[0].fim_ms
        };
        assert_eq!([acaba(&[2140, 850, 3000], 0), acaba(&[1800, 6000], 0), acaba(&[2600, 3000], 0), acaba(&[1000, 1000, 4000], 0), acaba(&[2300, 4000], 1000)], [2140, 2500, 2500, 2000, 3500]);
    }

    #[test]
    fn o_cartao_da_publicidade_entra_devagar_e_acaba_em_preto() {
        let mut p = crate::projecto::novo("x", None);
        p.motion.fecho = elemento(0, 3000);
        assert!(!camadas(&p, 6000)[0].escuro);
        p.imagem.acabamento = Some(crate::projecto::imagem::Acabamento { cena: 100.0, ..Default::default() });
        let c = camadas(&p, 6000);
        let g = filtros(&c, 2, 1920, 30.0, 90, 0, None);
        assert!(g.iter().any(|f| f.contains("fade=t=in:st=0:d=0.700:alpha=1,scale")), "{g:?}");
        assert_eq!(g.last().unwrap(), "[s0]fade=t=out:st=8.650:d=0.350[vout]");
        let mut e = std::process::Command::new("ffmpeg");
        entradas(&mut e, &c, 30.0);
        assert!(e.get_args().any(|a| a == "0.900"), "a imagem dura até acabar de entrar; depois repete-se a última");
        // Num cartão de um segundo as duas coisas encolhem: o logótipo chega a ver-se inteiro.
        p.motion.fecho = elemento(0, 1000);
        assert_eq!((camadas(&p, 0)[0].entrada_ms(), camadas(&p, 0)[0].apagar_ms()), (400, 250));
    }

    #[test]
    fn as_pecas_vao_atras_do_que_se_filmou_e_nao_se_tapam() {
        let mut p = crate::projecto::novo("x", None);
        let peca = |id: &str, tipo: &str, no_bruto_ms| PecaDoMotion { id: id.into(), tipo: tipo.into(), bruto_id: "b".into(), no_bruto_ms, elemento: elemento(0, 2500), ..Default::default() };
        p.motion.pecas = vec![peca("2", "passo", 9000), peca("1", "capitulo", 1000), peca("fora", "passo", 30_000), peca("novo", "de-outra-versao", 9000)];
        let clip = |id: &str, e, s| crate::projecto::Clip { id: id.into(), bruto_id: "b".into(), entrada_ms: e, saida_ms: s, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None };
        let em = |p: &Projecto, ms| camadas(p, ms).iter().map(|c| (c.inicio_ms, c.fim_ms)).collect::<Vec<_>>();
        // O corte comeu 0,8 s ao princípio do segundo: fica no início do plano. O primeiro acaba quando ele entra.
        p.linha_do_tempo.faixas[0].clips = vec![clip("a", 500, 2500), clip("c", 9800, 14_000)];
        p.linha_do_tempo.faixas[0].clips[1].posicao_ms = 2000;
        assert_eq!(em(&p, 6200), vec![(500, 2000), (2000, 4500)]);
        // Trocada a ordem dos planos, cada peça vai com o dela.
        p.linha_do_tempo.faixas[0].clips = vec![clip("c", 9800, 14_000), crate::projecto::Clip { posicao_ms: 4200, ..clip("a", 500, 2500) }];
        assert_eq!(em(&p, 6200), vec![(0, 2500), (4700, 6200)]);
        // Uma frase sai com o plano dela, mesmo que durasse mais.
        p.motion.pecas = vec![peca("f", "frase", 13_000)];
        assert_eq!(em(&p, 6200), vec![(3200, 4200)]);
        // Dois planos do mesmo ficheiro com menos de segundo e meio entre eles: a frase é do que mostra esse instante, e não do que vem primeiro.
        p.motion.pecas = vec![peca("f", "frase", 3600)];
        p.linha_do_tempo.faixas[0].clips = vec![clip("a", 5000, 6200), crate::projecto::Clip { posicao_ms: 1200, ..clip("k", 3600, 4800) }];
        assert_eq!(em(&p, 2400), vec![(1200, 2400)]);
        p.motion.pecas = vec![peca("f", "frase", 13_000)];
        // Com um recorte do mesmo plano a abrir o vídeo, a frase continua no plano, e não no recorte.
        p.linha_do_tempo.faixas[0].clips = vec![clip("r", 12_500, 14_000), crate::projecto::Clip { posicao_ms: 1500, ..clip("a", 500, 2500) }, crate::projecto::Clip { posicao_ms: 3500, ..clip("c", 9800, 14_000) }];
        let abre = crate::projecto::ia::PlanoQueAbre { clip_id: "r".into(), ..Default::default() };
        p.ia.decisoes = vec![crate::projecto::ia::Decisao { estado: "feita".into(), abre: Some(abre), ..Default::default() }];
        assert_eq!(em(&p, 7700), vec![(6700, 7700)]);
        // O nome é em baixo: não encurta a frase nem o passo, e sai quando se deixa de ver quem fala.
        p.ia.decisoes.clear();
        let outro = crate::projecto::Clip { bruto_id: "c".into(), posicao_ms: 3000, ..clip("o", 0, 3000) };
        p.linha_do_tempo.faixas[0].clips = vec![clip("a", 0, 1500), crate::projecto::Clip { posicao_ms: 1500, ..clip("d", 5000, 6500) }, outro];
        p.motion.pecas = vec![peca("f", "frase", 200), peca("n", "nome", 800)];
        assert_eq!(em(&p, 6000), vec![(200, 1500), (800, 3000)]);
        // A marca pequena apaga-se enquanto se lê cada nome.
        p.motion.pecas.push(PecaDoMotion { bruto_id: "c".into(), ..peca("m", "nome", 500) });
        p.motion.marca = Some(crate::projecto::MarcaPequena { por: "ia".into(), elemento: elemento(0, 0) });
        let c = camadas(&p, 6000);
        assert_eq!(c[0].salta, vec![(800, 3000), (3500, 6000)]);
        assert!(filtros(&c, 0, 1920, 30.0, 0, 0, None).iter().any(|f| f.contains("enable='not(between(t,0.800,3.000)+between(t,3.500,6.000))'")));
        // Com um plano por cima no meio, quem fala continua: a frase não se encurta.
        let tapa = |c: crate::projecto::Clip, posicao_ms| crate::projecto::Clip { posicao_ms, por_cima: Some(crate::projecto::PorCima { bruto_id: "x".into(), ..Default::default() }), ..c };
        p.linha_do_tempo.faixas[0].clips = vec![clip("a", 9800, 13_200), tapa(clip("d-p0", 13_200, 14_000), 3400), crate::projecto::Clip { posicao_ms: 4200, ..clip("d-d", 14_000, 16_000) }];
        (p.motion.marca, p.motion.pecas) = (None, vec![peca("f", "frase", 12_000)]);
        assert_eq!(em(&p, 6200), vec![(2200, 4700)]);
        // O nome, sim: é de quem se vê.
        p.motion.pecas = vec![peca("n", "nome", 12_000)];
        assert_eq!(em(&p, 6200), vec![(2200, 3400)]);
        // O nome de um passo dura o plano dele, e os que vêm a seguir do mesmo ficheiro.
        p.linha_do_tempo.faixas[0].clips = vec![clip("a", 0, 1000), crate::projecto::Clip { posicao_ms: 1000, ..clip("d", 5000, 6000) }, crate::projecto::Clip { bruto_id: "c".into(), posicao_ms: 2000, ..clip("o", 0, 3000) }];
        p.motion.pecas = vec![peca("s", "passo", 0)];
        assert_eq!(em(&p, 5000), vec![(0, 2000)]);
        // Num ficheiro de antes disto não há peças, e sem elas nada se escreve.
        p.motion.pecas.clear();
        assert!(!serde_json::to_string(&p.motion).unwrap().contains("pecas"));
    }

    #[test]
    fn a_marca_pequena_fica_o_video_todo_e_por_baixo() {
        let mut p = crate::projecto::novo("x", None);
        assert!(!serde_json::to_string(&p.motion).unwrap().contains("marca"), "um projecto de antes não muda");
        p.motion.marca = Some(crate::projecto::MarcaPequena { por: "ia".into(), elemento: elemento(0, 0) });
        p.motion.fecho = elemento(0, 2000);
        let c = camadas(&p, 6000);
        assert_eq!((c.len(), c[0].fixa, c[0].salta.len(), c[1].fecho), (2, true, 0, true));
        assert_eq!(camadas(&p, 9000)[0], c[0], "mudar a duração não a muda: os blocos já feitos servem");
        let g = filtros(&c, 2, 1920, 30.0, 60, 0, Some("ass=x"));
        assert!(g.iter().any(|f| f == "[vf][m0]overlay=x=0:y=0:eof_action=repeat[s0]") && g.iter().any(|f| f == "[s0]ass=x[vl]"), "{g:?}");
        // O nome de quem fala fica no mesmo canto.
        p.motion.nome = elemento(1000, 2500);
        let c = camadas(&p, 6000);
        assert_eq!((c[0].salta.clone(), c[1].inicio_ms), (vec![(1000, 3500)], 1000));
        assert!(filtros(&c, 0, 1920, 30.0, 0, 0, None).iter().any(|f| f.contains("enable='not(between(t,1.000,3.500))'")));
        assert!(problemas(&p, 6000).iter().any(|x| x.starts_with("A marca pequena não está pronta")));
        p.motion.marca.as_mut().unwrap().elemento.ligado = false;
        assert!(!camadas(&p, 6000)[0].fixa && !problemas(&p, 6000).iter().any(|x| x.contains("marca pequena")));
    }

    #[test]
    fn explica_o_que_falta() {
        let mut p = crate::projecto::novo("x", None);
        p.motion.nome = elemento(5800, 3000);
        let v = problemas(&p, 6000);
        assert!(v.iter().any(|x| x.contains("não está pronto")) && v.iter().any(|x| x.contains("não chega a ver-se")), "{v:?}");
    }

    #[test]
    fn grava_pelo_conteudo_e_so_ao_lado_do_projecto() {
        let pasta = std::env::temp_dir().join(format!("hn-motion-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let mut png = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13];
        png.extend_from_slice(b"IHDR");
        png.extend_from_slice(&1080u32.to_be_bytes());
        png.extend_from_slice(&1920u32.to_be_bytes());
        let proj = pasta.join("peca.hnestudio");
        let a = gravar(&proj, "abertura", &png).unwrap();
        assert_eq!(a, gravar(&proj, "abertura", &png).unwrap());
        assert_eq!(medidas(&a), Some((1080, 1920)));
        png.push(1);
        assert_ne!(a, gravar(&proj, "abertura", &png).unwrap());
        assert!(a.is_file(), "a imagem antiga fica");
        assert!(gravar(&proj, "../fora", &png).is_err() && gravar(&pasta.join("x.txt"), "nome", &png).is_err());
        assert!(gravar(&proj, "nome", b"nada").is_err());
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Exportação a sério: a cor da marca sai certa, cada elemento está só no seu tempo, o fecho acrescenta-se ao fim
    /// e a última imagem ainda o tem.
    #[test]
    fn exporta_com_abertura_nome_e_fecho() {
        use std::process::Command;
        let pasta = std::env::temp_dir().join(format!("hn-motion-exp-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let ff = |a: &[&str]| Command::new("ffmpeg").current_dir(&pasta).args(["-v", "error", "-y"]).args(a).status().map(|s| s.success()).unwrap_or(false);
        if !ff(&["-f", "lavfi", "-i", "color=c=0x808080:s=540x960:r=25:d=4", "-f", "lavfi", "-i", "sine=f=440:d=4", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "bruto.mp4"]) {
            eprintln!("sem ffmpeg/libx264: ignorado");
            return;
        }
        // Rosa opaco numa faixa e transparente no resto; o fecho é verde inteiro.
        for (nome, y) in [("abertura", 300), ("nome", 1200), ("marca", 1700)] {
            assert!(ff(&["-f", "lavfi", "-i", "color=c=0xE60F7D:s=1080x200,format=rgba", "-vf", &format!("pad=1080:1920:0:{y}:color=0x00000000"), "-frames:v", "1", &format!("{nome}.png")]));
        }
        assert!(ff(&["-f", "lavfi", "-i", "color=c=0x00FF00:s=1080x1920,format=rgba", "-frames:v", "1", "fecho.png"]));
        let mut p = crate::projecto::novo("m", None);
        let b = crate::corte::importar::importar_um(&pasta.join("bruto.mp4")).unwrap();
        p.linha_do_tempo.faixas[0].clips = vec![crate::projecto::Clip { id: "c".into(), bruto_id: b.id.clone(), entrada_ms: 0, saida_ms: 3710, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }];
        p.brutos.push(b);
        p.brutos[0].media.cor.curva = Some("rec709".into());
        let com = |n: &str, i: i64, d: i64| ElementoMotion { imagem: Some(pasta.join(format!("{n}.png")).display().to_string()), ..elemento(i, d) };
        p.motion.abertura = com("abertura", 0, 1500);
        p.motion.nome = com("nome", 2000, 5000);
        p.motion.fecho = com("fecho", 0, 1300);
        p.motion.marca = Some(crate::projecto::MarcaPequena { elemento: com("marca", 0, 0), ..Default::default() });
        let saida = pasta.join("final.mp4");
        let r = crate::corte::exportar::exportar(&p, &saida, &pasta.join("tmp"), None, &std::sync::atomic::AtomicBool::new(false), &|_| {}).unwrap();
        assert_eq!(r.duracao_ms, 5010);
        // Todas as imagens, uma amostra RGB em três alturas: na abertura, no nome e num sítio sempre livre.
        let o = Command::new("ffmpeg").args(["-v", "error", "-i"]).arg(&saida)
            .args(["-vf", "scale=in_color_matrix=bt709:out_range=pc,format=rgb24,crop=2:1920:540:0", "-f", "rawvideo", "-"]).output().unwrap().stdout;
        let imagens = o.len() / (2 * 1920 * 3);
        assert_eq!(imagens, 150, "5,01 s a 30 fps");
        let cor = |i: usize, y: usize| { let k = (i * 1920 + y) * 6; [o[k] as i32, o[k + 1] as i32, o[k + 2] as i32] };
        let perto = |a: [i32; 3], b: [i32; 3]| a.iter().zip(b).all(|(x, y)| (x - y).abs() <= 6);
        let (rosa, cinza, verde) = ([0xE6, 0x0F, 0x7D], [0x80; 3], [0, 255, 0]);
        for (i, y, esperada, oque) in [
            (0, 400, rosa, "a abertura já está inteira na primeira imagem, que fica de capa"), (30, 400, rosa, "abertura à vista"), (30, 1300, cinza, "ainda sem nome"),
            (50, 400, cinza, "a abertura saiu"), (90, 1300, rosa, "nome à vista"), (90, 800, cinza, "o resto fica livre"),
            (130, 800, verde, "fecho"), (149, 400, verde, "a última imagem ainda é o fecho"),
            (0, 1800, rosa, "a marca pequena está desde a primeira imagem"), (55, 1800, rosa, "e continua"), (90, 1800, cinza, "menos com o nome"),
            (130, 1800, verde, "e o fecho tapa-a"),
        ] {
            assert!(perto(cor(i, y), esperada), "{oque}: imagem {i}, altura {y}: {:?}", cor(i, y));
        }
        // O nome entra devagar: a meio da entrada está entre o cinzento e o rosa.
        let meio = cor(66, 1320)[1];
        assert!((0x25..0x70).contains(&meio), "a entrada não é suave: {meio}");
        std::fs::remove_dir_all(pasta).unwrap();
    }
}
