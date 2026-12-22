//! As chaves das APIs pagas (ElevenLabs, Anthropic) vivem só no cofre do Hub: o editor não as pede, não as guarda e não
//! as lê. Até 22/12/2026 podiam guardar-se no Gestor de Credenciais do Windows; o que lá tiver ficado apaga-se ao abrir.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Servico {
    Elevenlabs,
    Anthropic,
}

const SERVICO_ANTIGO: &str = "HN Estúdio · Corte";

/// Apaga as chaves de versões antigas. Se falhar, tenta-se outra vez na próxima abertura.
pub fn esquecer_as_antigas() {
    for conta in ["elevenlabs", "anthropic"] {
        let _ = keyring::Entry::new(SERVICO_ANTIGO, conta).and_then(|e| e.delete_credential());
    }
}
