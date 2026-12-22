//! Onde fica o Hub.
//!
//! O endereço e a chave PÚBLICA (papel `anon`) do Supabase do Hub. A chave pública é
//! pública por natureza: é a mesma que o Hub entrega a qualquer browser que o abra, e
//! sozinha não lê nada — tudo o que o editor vê passa pelas regras do servidor (RLS) com
//! a sessão de quem entrou. **Nenhuma chave de serviço nem credencial do Drive entra no
//! editor.**
//!
//! Para apontar a outro Supabase (ex.: a base de testes) sem mexer no código, compilar com
//! `HN_HUB_URL` e `HN_HUB_CHAVE_PUBLICA` definidos.

pub const URL_DO_HUB: &str = match option_env!("HN_HUB_URL") {
    Some(v) => v,
    None => "https://bldpdzpwmzqbazgbdfev.supabase.co",
};

pub const CHAVE_PUBLICA: &str = match option_env!("HN_HUB_CHAVE_PUBLICA") {
    Some(v) => v,
    None => "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJsZHBkenB3bXpxYmF6Z2JkZmV2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjM1MDMyODcsImV4cCI6MjA3OTA3OTI4N30.rvEvlsYvVqc3L-jaVf9PZVfkL0T9xzetsOhBLnCWYFw",
};

/// O Drive departamental onde vivem as pastas das peças (o mesmo que o Hub usa).
pub const DRIVE_DO_MARKETING: &str = "marketing";

/// Pasta-mãe das peças sem pasta, tal como o Hub a cria (`CreativeDetailDialog`,
/// `handleCreateManualFolder`): `<raiz do Drive do marketing>/Criativos/<título> — <id[..6]>`.
pub const PASTA_DOS_CRIATIVOS: &str = "Criativos";

/// Subpasta, dentro da pasta da peça, onde ficam os brutos comprimidos.
pub const PASTA_DOS_BRUTOS: &str = "Brutos";

/// Subpasta, dentro da pasta da peça, com o projecto do editor (guarda-se sozinho).
pub const PASTA_DO_PROJECTO: &str = "Projecto";

/// Subpasta, dentro da pasta da peça, com o projecto que fez cada vídeo entregue (v1, v2…).
pub const PASTA_DAS_VERSOES: &str = "Versões";
