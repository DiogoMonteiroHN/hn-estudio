// F1 · projecto e primeiro corte
pub mod corte;
pub mod projecto;
// F2 · lista de planos e claquete QR
pub mod claquete;
// F4 · capa e janela principal
pub mod camaras;
pub mod capa;
pub mod entregar;
pub mod foto;
pub mod ensaio;
pub mod janela;
pub mod modelos;
pub mod motion;
mod motores;
mod hub;
pub mod ia; // olhos · a IA vê os brutos
// Fase 2 · ritmo: batidas, receitas, pasta vigiada, som
pub mod ritmo;
// Fase 2 · imagem: cor avançada, acabamento e efeitos
pub mod imagem;
// Camadas: pessoa, fundo e distância de um plano
pub mod camadas;
pub mod pagina;
pub mod vetor;

/// Devolve a versão do editor, para o ecrã confirmar que a parte Rust responde.
#[tauri::command]
fn versao_do_editor() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(claquete::EstadoClaquete::default())
        .manage(foto::MotorDaFoto::default())
        .manage(vetor::MotorDoVetor::default())
        .manage(modelos::MotoresDosModelos::default())
        .manage(pagina::MotorDaPagina::default())
        .setup(|app| {
            ensaio::arrancar(app); // antes de tudo: decide as pastas e o cofre
            modelos::arrancar(app.handle()); // antes da janela: ninguém lê os trabalhos enquanto se repõem
            janela::criar_janela_principal(app)?; // F4: janela principal (ver janela/mod.rs)
            camadas::arrancar(app.handle());
            corte::sitios::arrancar(app.handle());
            claquete::arrancar(app.handle()); // F2: volta a ligar o telemóvel se estava ligado
            std::thread::spawn(corte::chaves::esquecer_as_antigas);
            Ok(())
        })
        .plugin(tauri_plugin_dialog::init()) // F1 · escolher brutos
        .manage(hub::ClienteDoHub::default())
        .plugin(tauri_plugin_opener::init()) // F3 · links <a target="_blank"> abrem no navegador
        .invoke_handler(tauri::generate_handler![
            versao_do_editor,
            // F1 · projecto
            projecto::comandos::projecto_novo,
            projecto::comandos::projecto_abrir,
            ensaio::projecto_a_abrir,
            projecto::comandos::projecto_gravar,
            projecto::comandos::projecto_caminho_por_omissao,
            // F2 · claquete
            claquete::claquete_dados,
            claquete::claquete_falta_filmar,
            claquete::claquete_marcar_take,
            claquete::claquete_desfazer_take,
            claquete::claquete_qr_svg,
            claquete::claquete_telemovel_info,
            claquete::claquete_telemovel_ligar,
            claquete::claquete_telemovel_desligar,
            claquete::claquete_telemovel_esquecer,
            claquete::claquete_ler_brutos,
            claquete::claquete_arrumar_a_mao,
            claquete::claquete_juntar_pecas,
            claquete::claquete_adicionar_cena,
            claquete::claquete_adicionar_plano,
            claquete::claquete_mudar_texto,
            claquete::claquete_remover,
            // F1 · primeiro corte
            corte::comandos::brutos_importar,
            corte::comandos::ferramentas_estado,
            corte::comandos::ficheiros_existem,
            corte::comandos::modelos_estado,
            corte::comandos::modelo_descarregar,
            corte::comandos::corte_analisar,
            corte::comandos::corte_recuperar,
            corte::comandos::corte_sugerir,
            corte::comandos::corte_montar,
            corte::comandos::corte_acertar,
            corte::comandos::corte_exportar,
            corte::comandos::corte_exportar_cancelar,
            corte::comandos::corte_verificar,
            corte::comandos::corte_exportar_espaco,
            corte::musica::musica_ler, // F2
            corte::musica::musica_no_visor, // F2
            corte::som::som_no_visor, // F2
            corte::sons::sons_no_visor, // Envato
            corte::som::som_sala_ruidosa, // F2
            // F2 · cópias comprimidas dos brutos
            corte::arquivo::arquivo_fazer,
            corte::arquivo::arquivo_cancelar,
            corte::arquivo::arquivo_pasta,
            corte::sitios::brutos_procurar,
            corte::comandos::teste_ganchos,
            corte::comandos::corte_legendas_verificar,
            // F4 · visor do Corte (cópias leves)
            corte::copias::corte_copia_leve,
            corte::copias::corte_copias_estado,
            corte::copias::corte_copias_limpar,
            corte::copias::corte_copias_arrumar,
            // F4 · capa
            capa::capa_guardar,
            capa::capa_abrir_pasta,
            imagem::imagem_tabelas, // imagem
            imagem::imagem_quadros, // imagem
            imagem::imagem_folha, // imagem
            imagem::imagem_janelas, // imagem
            imagem::imagem_direcao, // imagem
            imagem::imagem_reflexo, // imagem
            imagem::imagem_produto, // imagem
            imagem::imagem_abertura, // imagem
            imagem::imagem_limite, // imagem
            imagem::imagem_limite_do_tempo, // imagem
            imagem::imagem_tempos, // imagem
            imagem::imagem_seguir, // imagem
            imagem::estabilizar::imagem_estabilizar, // imagem
            imagem::igualar::imagem_igualar,
            imagem::igualar::imagem_igualar_sozinho, // imagem
            camadas::camadas_modelos,
            camadas::camadas_analisar,
            camadas::camadas_cancelar,
            camadas::camadas_fotogramas,
            camadas::camadas_tempos,
            camadas::camadas_distancia,
            entregar::entregar_ver, // F4
            motion::motion_guardar, // F4
            foto::foto_pedir,
            foto::foto_pixeis,
            foto::foto_partilhar,
            foto::foto_parar,
            foto::foto_trabalhos,
            foto::foto_criar,
            foto::foto_guardar,
            foto::foto_anotar,
            foto::foto_colocar_bytes,
            foto::foto_para_entregar,
            vetor::vetor_pedir,
            vetor::vetor_partilhar,
            vetor::vetor_parar,
            vetor::vetor_trabalhos,
            vetor::vetor_criar,
            vetor::vetor_guardar,
            vetor::vetor_anotar,
            vetor::vetor_bytes,
            // Modelos
            modelos::modelos_pedir,
            modelos::modelos_pixeis,
            modelos::modelos_largar,
            modelos::modelos_ja_existem,
            modelos::modelos_gravar,
            modelos::modelos_preparar,
            modelos::modelos_trocar,
            modelos::modelos_lista,
            modelos::modelos_guardar,
            modelos::modelos_nova_versao,
            modelos::modelos_duplicar,
            modelos::modelos_mudar_nome,
            modelos::modelos_apagar,
            hub::modelos::hub_modelos_lista,
            hub::modelos::hub_modelos_guardados,
            hub::modelos::hub_modelos_trazer,
            hub::modelos::hub_modelos_pode,
            hub::modelos::hub_modelos_partilhar,
            hub::modelos::hub_modelos_mudar_nome,
            hub::modelos::hub_modelos_retirar,
            pagina::pagina_pedir,
            pagina::pagina_partilhar,
            pagina::pagina_parar,
            pagina::pagina_trabalhos,
            pagina::pagina_criar,
            pagina::pagina_guardar,
            pagina::pagina_anotar,
            pagina::pagina_bytes,
            ritmo::ritmo_contar, // ritmo
            ritmo::encaixe::ritmo_encaixar, // ritmo
            ritmo::encaixe::ritmo_acabar, // ritmo
            ritmo::entrada::ritmo_entrada, // ritmo
            ritmo::momentos::ritmo_momentos, // ritmo
            ritmo::biblioteca::biblioteca_ler, // ritmo
            ritmo::biblioteca::biblioteca_juntar, // ritmo
            ritmo::biblioteca::biblioteca_responder, // ritmo
            ritmo::biblioteca::biblioteca_tirar, // ritmo
            ritmo::biblioteca::biblioteca_ouvir, // ritmo
            camaras::camaras_trocar,
            camaras::comandos::camaras_procurar,
            camaras::comandos::camaras_confirmar,
            camaras::comandos::camaras_juntar,
            camaras::comandos::camaras_separar,
            ritmo::desenho::desenho_no_visor,
            ritmo::versoes::versoes_planear, // ritmo
            ritmo::versoes::versoes_projecto, // ritmo
            ritmo::versoes::versoes_traduzir, // ritmo
            ritmo::vigia::vigia_ler, // ritmo
            ritmo::vigia::vigia_mudar, // ritmo
            ritmo::vigia::vigia_ver, // ritmo
            ritmo::receitas::receitas_ler, // ritmo
            ritmo::receitas::receita_guardar, // ritmo
            ritmo::receitas::receita_apagar, // ritmo
            ritmo::receitas::receita_aplicar, // ritmo
            // olhos · ver os brutos
            ia::ligacao::ia_disponivel,
            ia::comandos::ia_estado,
            ia::procurar::ia_procurar,
            ia::trocar::ia_alternativas,
            ia::aprender::ia_aprendido,
            ia::aprender::ia_aprender,
            ia::aprender::ia_esquecer,
            ia::comandos::ia_preparar,
            ia::comandos::ia_conferir,
            ia::comandos::ia_ver,
            ia::comandos::ia_cancelar,
            ia::comandos::ia_perceber,
            ia::comandos::ia_montar_custo,
            ia::comandos::ia_reler_custo,
            ia::comandos::ia_custo_total,
            ia::comandos::ia_propostas_custo,
            ia::comandos::ia_propostas,
            ia::comandos::ia_curtos_custo,
            ia::comandos::ia_curtos,
            ia::comandos::ia_curtos_conta,
            corte::excerto::curto_criar,
            ia::comandos::ia_passagens_custo,
            ia::comandos::ia_passagens,
            ia::comandos::ia_enquadrar,
            ia::comandos::ia_recortar,
            ia::comandos::ia_saltos,
            ia::comandos::ia_camaras_custo,
            ia::comandos::ia_camaras,
            ia::comandos::ia_camaras_desfazer,
            ia::por_cima::ia_por_cima,
            ia::por_cima::ia_por_cima_desfazer,
            ia::por_cima::ia_por_cima_tirar,
            ia::por_cima::ia_por_cima_por,
            ia::comandos::ia_espectador_custo,
            ia::comandos::ia_espectador,
            ia::comandos::ia_espectador_corrigir,
            ia::comandos::ia_ver_acabado_custo,
            ia::comandos::ia_ver_acabado,
            ia::comandos::ia_corrigir_acabado,
            ia::comandos::ia_montar,
            ia::comandos::ia_pedir_custo,
            ia::comandos::ia_pedir,
            ia::comandos::ia_tirar_plano,
            ia::comandos::ia_imagem,
            // F3 · ligação ao Hub
            hub::hub_entrar,
            hub::hub_retomar_sessao,
            hub::hub_sair,
            hub::hub_quem_entrou,
            hub::hub_fila,
            hub::hub_estado_da_peca,
            hub::hub_comecar_edicao,
            hub::hub_parar_edicao,
            hub::hub_entregar,
            hub::hub_pasta_da_peca,
            hub::hub_subir_para_a_peca,
            hub::hub_limite_da_subida,
            corte::computador::computador_ensaiar,
            corte::pesado::computador_a_fazer,
            hub::hub_subida_cancelar,
            hub::hub_gravar_video,
            hub::hub_testar_subida,
            hub::hub_marca,
            hub::hub_marcas,
            hub::hub_placas,
            hub::hub_marca_ficheiro,
            // Marcas
            hub::marcas::hub_marcas_lista,
            hub::marcas::hub_marcas_ficha,
            hub::marcas::hub_marcas_amostra,
            hub::marcas::hub_marcas_descarregar,
            hub::marcas::hub_marcas_parar,
            // Biblioteca
            hub::biblioteca::hub_biblioteca_pasta,
            hub::biblioteca::hub_biblioteca_percorrer,
            hub::biblioteca::hub_biblioteca_amostra,
            hub::biblioteca::hub_biblioteca_descarregar,
            hub::biblioteca::hub_biblioteca_copiar,
            hub::biblioteca::hub_biblioteca_parar,
            hub::hub_projecto_situacao,
            hub::hub_projecto_enviar,
            hub::hub_projecto_trazer,
            hub::hub_versoes,
            hub::hub_guardar_exportacao,
            hub::hub_subir_versao,
            hub::hub_abrir_versao,
            hub::hub_bruto_subir,
            hub::hub_bruto_descarregar,
            hub::envato::hub_envato_estado,
            hub::envato::hub_envato_ligar,
            hub::envato::hub_envato_desligar,
            hub::envato::hub_envato_procurar,
            hub::envato::hub_envato_ver,
            hub::envato::hub_envato_amostra,
            hub::envato::hub_envato_custo,
            hub::envato::hub_envato_acompanhar,
            hub::envato::hub_envato_licenciar,
            hub::envato::hub_envato_gerar,
            hub::envato::hub_envato_guardar,
        ])
        .run(tauri::generate_context!())
        .expect("erro ao arrancar o HN Estúdio");
}
