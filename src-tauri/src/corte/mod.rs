//! F1 · Primeiro corte automático: importar brutos, ler metadados, transcrever, sugerir cortes, exportar.

pub mod arquivo; // F2 · cópias comprimidas dos brutos para o Drive
pub mod audio;
pub mod bocados;
pub mod blocos; // ecrã · exportar em blocos, e guardar os feitos
pub mod chaves;
pub mod claude;
pub mod comandos;
pub mod compacto;
pub mod copias; // F4 · cópias leves para o visor
pub mod cor;
pub mod edicao;
#[cfg(test)]
mod ensaio_longo; // ecrã · 90 minutos (só a pedido)
pub mod espaco; // ecrã · espaço em disco para exportar
pub mod excerto; // os vídeos curtos: cortar um bocado de um bruto sem lhe perder qualidade
pub mod exportar;
pub mod fala;
pub mod ferramentas;
pub mod legendas;
pub mod modelos;
pub mod computador; // F3 · «Este computador»: o que a placa e o processador fazem, medido
pub mod pesado; // F3 · a fila do trabalho pesado
pub mod placa; // F3 · ler e codificar pela placa gráfica
pub mod musica;
pub mod scribe;
pub mod guardadas;
pub mod importar;
pub mod sitios; // os ficheiros que mudaram de disco
pub mod receita; // o nome das partes guardadas da exportação
pub mod som; // F2 · limpar o ruído e realçar a voz
pub mod sondar;
pub mod sons; // Envato · efeitos e vozes por cima do vídeo
pub mod sugerir;
pub mod whisper;
