mod ai;
mod ai_commands;
mod commands;
mod confirm;
mod dto;
mod state;

use state::AppState;

pub fn run() {
    kerf_core::paths::migrate_legacy_dirs();

    tauri::Builder::default()
        .manage(AppState::new())
        .invoke_handler(tauri::generate_handler![
            commands::list_drives,
            commands::get_settings,
            commands::get_rules_info,
            commands::open_rules_folder,
            commands::add_protected_path,
            commands::remove_protected_path,
            commands::open_actions_log,
            commands::save_settings,
            commands::pick_folder,
            commands::start_scan,
            commands::get_scan_status,
            commands::cancel_scan,
            commands::get_overview,
            commands::get_changes,
            commands::get_changes_at,
            commands::get_disk_health,
            commands::get_largest_files,
            commands::get_groups,
            commands::get_cleanup,
            commands::get_apps,
            commands::uninstall_app,
            commands::get_node,
            commands::get_treemap,
            commands::request_permanent_delete,
            commands::delete_items,
            commands::reveal_item,
            commands::open_item,
            commands::add_custom_group,
            commands::remove_custom_group,
            commands::export_svg,
            ai_commands::get_ai_config,
            ai_commands::save_ai_config,
            ai_commands::save_ai_provider,
            ai_commands::delete_ai_provider,
            ai_commands::clear_ai_key,
            ai_commands::list_ai_models,
            ai_commands::test_ai_connection,
            ai_commands::ask_ai,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Kerf");
}
