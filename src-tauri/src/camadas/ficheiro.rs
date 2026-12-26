//! O ficheiro das camadas de um plano: por fotograma, a máscara do assunto (8 bits), que parte dele está à frente (8 bits, com
//! as medidas da distância; só quando há dois grupos) e a distância (12 bits, mais = mais perto). Cada bloco comprime-se à parte, sem perdas: o visor e a exportação leem **os mesmos
//! números** e podem saltar para qualquer fotograma. Uma máscara em vídeo perdia isso (docs/camadas-ensaio.md, ponto 4).
//!
//! `HNCAM1\n\0`, os blocos, o cabeçalho em JSON e, nos últimos 8 bytes, onde o cabeçalho começa.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use flate2::{read::DeflateDecoder, write::DeflateEncoder, Compression};
use serde::{Deserialize, Serialize};

use super::contas::Img;

const MARCA: &[u8; 8] = b"HNCAM1\n\0";
/// A distância guarda-se de −0,25 a 1,25 em 4096 passos: 0 e 1 são o mais longe e o mais perto do princípio do plano.
const PASSOS: f32 = 4095.0;

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
pub struct Bloco {
    pub onde: u64,
    pub tamanho: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Fotograma {
    pub assunto: Bloco,
    pub frente: Bloco,
    pub distancia: Bloco,
    /// A distância do assunto neste fotograma (0 a 1).
    pub onde_esta: f32,
    /// Quanto vale a separação aqui: 0 = não se confia.
    pub confianca: f32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Cabecalho {
    /// Instante do primeiro fotograma no bruto e quantos há por segundo.
    pub inicio_ms: f64,
    pub fps: f64,
    /// Medidas da máscara e da distância.
    pub mascara: [usize; 2],
    pub distancia: [usize; 2],
    pub fotogramas: Vec<Fotograma>,
    pub qualidade: super::Qualidade,
    /// Como se fez (processador ou placa, com que modelos). Para o ecrã e para os ensaios.
    pub nota: String,
}

fn comprimir(b: &[u8]) -> Result<Vec<u8>, String> {
    let mut c = DeflateEncoder::new(Vec::new(), Compression::new(4));
    c.write_all(b).and_then(|_| c.finish()).map_err(|e| e.to_string())
}
fn abrir(b: &[u8], tamanho: usize) -> Result<Vec<u8>, String> {
    let mut v = Vec::with_capacity(tamanho);
    DeflateDecoder::new(b).take(tamanho as u64 + 1).read_to_end(&mut v).map_err(|e| e.to_string())?;
    if v.len() == tamanho { Ok(v) } else { Err("bloco de outro tamanho".into()) }
}

/// Os 12 bits da distância, como `Escritor::distancia` os escreveu.
fn ler_distancia(d: &[u8], l: usize, a: usize) -> Img {
    let (baixo, alto) = d.split_at(l * a);
    let mut v = Vec::with_capacity(l * a);
    for (b, a) in baixo.chunks_exact(l).zip(alto.chunks_exact(l)) {
        let mut s = 0u16;
        v.extend(b.iter().zip(a).map(|(b, a)| {
            s = s.wrapping_add(*b as u16 | (*a as u16) << 8);
            s as f32 / PASSOS * 1.5 - 0.25
        }));
    }
    Img { l, a, v }
}
fn ler_mascara(b: &[u8], l: usize, a: usize) -> Img {
    Img { l, a, v: b.iter().map(|x| *x as f32 / 255.0).collect() }
}

/// Escreve para um `.parcial`; só no fim troca de nome.
pub struct Escritor {
    f: std::io::BufWriter<File>,
    parcial: PathBuf,
    destino: PathBuf,
    onde: u64,
}

impl Escritor {
    pub fn novo(destino: &Path) -> Result<Self, String> {
        if let Some(p) = destino.parent() {
            std::fs::create_dir_all(p).map_err(|e| e.to_string())?;
        }
        let parcial = destino.with_extension("parcial");
        let mut f = std::io::BufWriter::new(File::create(&parcial).map_err(|e| format!("não consegui guardar as camadas: {e}"))?);
        f.write_all(MARCA).map_err(|e| e.to_string())?;
        Ok(Escritor { f, parcial, destino: destino.into(), onde: 8 })
    }

    fn bloco(&mut self, b: &[u8]) -> Result<Bloco, String> {
        let c = comprimir(b)?;
        self.f.write_all(&c).map_err(|e| format!("não consegui guardar as camadas: {e}"))?;
        let b = Bloco { onde: self.onde, tamanho: c.len() as u32 };
        self.onde += c.len() as u64;
        Ok(b)
    }

    pub fn mascara(&mut self, m: &Img) -> Result<Bloco, String> {
        self.bloco(&m.v.iter().map(|x| (x.clamp(0.0, 1.0) * 255.0 + 0.5) as u8).collect::<Vec<_>>())
    }

    pub fn distancia(&mut self, d: &Img) -> Result<Bloco, String> {
        let v: Vec<u16> = d.v.iter().map(|x| ((x + 0.25) / 1.5 * PASSOS + 0.5).clamp(0.0, PASSOS) as u16).collect();
        // A diferença para o ponto ao lado comprime muito melhor; primeiro todos os bytes baixos, depois os altos.
        let dif: Vec<u16> = v.chunks_exact(d.l).flat_map(|l| std::iter::once(l[0]).chain(l.windows(2).map(|p| p[1].wrapping_sub(p[0])))).collect();
        self.bloco(&dif.iter().map(|x| *x as u8).chain(dif.iter().map(|x| (x >> 8) as u8)).collect::<Vec<_>>())
    }

    /// Volta a ler um bloco já escrito: a segunda passagem da análise não guarda o plano inteiro na memória.
    fn reler(&mut self, b: Bloco, tamanho: usize) -> Result<Vec<u8>, String> {
        let e = |e: std::io::Error| format!("não consegui reler as camadas: {e}");
        self.f.flush().map_err(e)?;
        let mut v = vec![0u8; b.tamanho as usize];
        let mut f = File::open(&self.parcial).map_err(e)?;
        f.seek(SeekFrom::Start(b.onde)).and_then(|_| f.read_exact(&mut v)).map_err(e)?;
        abrir(&v, tamanho)
    }
    pub fn reler_distancia(&mut self, b: Bloco, l: usize, a: usize) -> Result<Img, String> {
        Ok(ler_distancia(&self.reler(b, l * a * 2)?, l, a))
    }
    pub fn reler_mascara(&mut self, b: Bloco, l: usize, a: usize) -> Result<Img, String> {
        Ok(ler_mascara(&self.reler(b, l * a)?, l, a))
    }

    /// O que a segunda passagem substituiu ficou para trás: copia-se só o que se usa.
    fn sem_sobras(mut self, c: &mut Cabecalho) -> Result<Self, String> {
        let e = |e: std::io::Error| format!("não consegui guardar as camadas: {e}");
        self.f.flush().map_err(e)?;
        let velho = self.destino.with_extension("velho");
        std::fs::rename(&self.parcial, &velho).map_err(e)?;
        let mut de = File::open(&velho).map_err(e)?;
        let mut para = Escritor::novo(&self.destino)?;
        for b in c.fotogramas.iter_mut().flat_map(|f| [&mut f.assunto, &mut f.frente, &mut f.distancia]).filter(|b| b.tamanho > 0) {
            let mut v = vec![0u8; b.tamanho as usize];
            de.seek(SeekFrom::Start(b.onde)).and_then(|_| de.read_exact(&mut v)).map_err(e)?;
            para.f.write_all(&v).map_err(e)?;
            b.onde = para.onde;
            para.onde += b.tamanho as u64;
        }
        drop(de);
        let _ = std::fs::remove_file(velho);
        Ok(para)
    }

    pub fn acabar(self, mut c: Cabecalho) -> Result<(), String> {
        let usados: u64 = c.fotogramas.iter().map(|f| [f.assunto, f.frente, f.distancia].iter().map(|b| b.tamanho as u64).sum::<u64>()).sum();
        let mut novo = if usados + 8 < self.onde { self.sem_sobras(&mut c)? } else { self };
        let j = serde_json::to_vec(&c).map_err(|e| e.to_string())?;
        novo.f.write_all(&j).and_then(|_| novo.f.write_all(&novo.onde.to_le_bytes())).and_then(|_| novo.f.flush()).map_err(|e| format!("não consegui guardar as camadas: {e}"))?;
        drop(novo.f);
        std::fs::rename(&novo.parcial, &novo.destino).map_err(|e| e.to_string())
    }
}

pub struct Ficheiro {
    pub caminho: PathBuf,
    pub c: Cabecalho,
    tamanho: u64,
    f: Mutex<File>,
}
/// Entra na receita das partes exportadas (`corte/receita.rs`), uma vez por fotograma. O nome já diz de que bruto e de que tempos é; a
/// data não vai, porque muda de cada vez que se usa.
impl std::fmt::Debug for Ficheiro {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{:?} {}", self.caminho.file_name(), self.tamanho)
    }
}
impl PartialEq for Ficheiro {
    fn eq(&self, o: &Self) -> bool {
        self.caminho == o.caminho && self.c == o.c
    }
}

/// As três imagens de um fotograma, prontas a usar.
#[derive(Debug, Clone, Default)]
pub struct Mascaras {
    pub assunto: Img,
    /// De 0 a 1: que parte do assunto, aqui, é de quem está mais perto da câmara.
    pub frente: Option<Img>,
    pub distancia: Img,
}

impl Ficheiro {
    pub fn abrir(caminho: &Path) -> Result<Self, String> {
        let falha = |e: &dyn std::fmt::Display| format!("não consegui ler as camadas deste plano: {e}");
        let mut f = File::open(caminho).map_err(|e| falha(&e))?;
        let total = f.metadata().map_err(|e| falha(&e))?.len();
        let mut marca = [0u8; 8];
        f.read_exact(&mut marca).map_err(|e| falha(&e))?;
        if &marca != MARCA || total < 16 {
            return Err(falha(&"não é um ficheiro de camadas"));
        }
        let mut fim = [0u8; 8];
        f.seek(SeekFrom::End(-8)).and_then(|_| f.read_exact(&mut fim)).map_err(|e| falha(&e))?;
        let onde = u64::from_le_bytes(fim);
        if onde < 8 || onde > total - 8 {
            return Err(falha(&"está incompleto"));
        }
        let mut j = vec![0u8; (total - 8 - onde) as usize];
        f.seek(SeekFrom::Start(onde)).and_then(|_| f.read_exact(&mut j)).map_err(|e| falha(&e))?;
        let c: Cabecalho = serde_json::from_slice(&j).map_err(|e| falha(&e))?;
        let inteiro = |b: &Bloco| b.onde.checked_add(b.tamanho as u64).is_some_and(|x| x <= onde);
        let medida = |m: [usize; 2]| m.iter().all(|x| (1..=8192).contains(x));
        if c.fotogramas.is_empty() || c.fps <= 0.0 || !medida(c.mascara) || !medida(c.distancia) || !c.fotogramas.iter().all(|x| inteiro(&x.assunto) && inteiro(&x.frente) && inteiro(&x.distancia)) {
            return Err(falha(&"está estragado"));
        }
        Ok(Ficheiro { caminho: caminho.into(), c, tamanho: total, f: Mutex::new(f) })
    }

    /// O fotograma que se vê no instante `ms` do bruto, e se esse instante foi analisado (com meio segundo de folga).
    pub fn qual(&self, ms: f64) -> (usize, bool) {
        let n = ((ms - self.c.inicio_ms) * self.c.fps / 1000.0 + 0.01).floor();
        let ultimo = self.c.fotogramas.len() - 1;
        let folga = self.c.fps * 0.5;
        (n.clamp(0.0, ultimo as f64) as usize, n >= -folga && n <= ultimo as f64 + folga)
    }

    pub fn cru(&self, b: Bloco) -> Result<Vec<u8>, String> {
        let mut v = vec![0u8; b.tamanho as usize];
        let mut f = self.f.lock().unwrap_or_else(|e| e.into_inner());
        f.seek(SeekFrom::Start(b.onde)).and_then(|_| f.read_exact(&mut v)).map_err(|e| format!("não consegui ler as camadas deste plano: {e}"))?;
        Ok(v)
    }

    pub fn ler(&self, n: usize) -> Result<Mascaras, String> {
        let x = self.c.fotogramas.get(n).ok_or("esse fotograma não tem camadas")?;
        let [l, a] = self.c.mascara;
        let [dl, da] = self.c.distancia;
        Ok(Mascaras {
            assunto: ler_mascara(&abrir(&self.cru(x.assunto)?, l * a)?, l, a),
            frente: if x.frente.tamanho > 0 { Some(ler_mascara(&abrir(&self.cru(x.frente)?, dl * da)?, dl, da)) } else { None },
            distancia: ler_distancia(&abrir(&self.cru(x.distancia)?, dl * da * 2)?, dl, da),
        })
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn o_que_se_guarda_e_o_que_se_le() {
        let pasta = std::env::temp_dir().join(format!("hn-camadas-{}", crate::projecto::novo_id()));
        let f = pasta.join("a.camadas");
        let m = Img { l: 40, a: 30, v: (0..1200).map(|i| (i % 256) as f32 / 255.0).collect() };
        let d = Img { l: 20, a: 15, v: (0..300).map(|i| i as f32 / 300.0).collect() };
        let mut e = Escritor::novo(&f).unwrap();
        let foto = Fotograma { assunto: e.mascara(&m).unwrap(), distancia: e.distancia(&d).unwrap(), onde_esta: 0.5, confianca: 1.0, ..Default::default() };
        assert!(!f.exists(), "só fica com o nome no fim");
        let _ = e.mascara(&m).unwrap(); // Uma sobra, que não fica no ficheiro.
        e.acabar(Cabecalho { inicio_ms: 1000.0, fps: 25.0, mascara: [40, 30], distancia: [20, 15], fotogramas: vec![foto.clone(), foto], ..Default::default() }).unwrap();
        assert!(!f.with_extension("velho").exists() && !f.with_extension("parcial").exists());
        let x = Ficheiro::abrir(&f).unwrap();
        assert_eq!(x.c.fotogramas[0].distancia.onde, 8 + x.c.fotogramas[0].assunto.tamanho as u64);
        let y = x.ler(1).unwrap();
        assert!(y.assunto.v.iter().zip(&m.v).all(|(a, b)| (a - b).abs() < 1e-6) && y.frente.is_none());
        assert!(y.distancia.v.iter().zip(&d.v).all(|(a, b)| (a - b).abs() < 3e-4));
        assert_eq!([x.qual(1000.0), x.qual(1040.0), x.qual(1039.0), x.qual(3000.0), x.qual(0.0)], [(0, true), (1, true), (0, true), (1, false), (0, false)]);
        // Cortado a meio, não se usa.
        let b = std::fs::read(&f).unwrap();
        std::fs::write(&f, &b[..b.len() - 20]).unwrap();
        assert!(Ficheiro::abrir(&f).is_err());
        let _ = std::fs::remove_dir_all(pasta);
    }
}
