mod ai;
mod ai_commands;
mod commands;
mod confirm;
mod dto;
mod shell_integration;
mod state;
mod update;

use state::AppState;
use tauri::Emitter;

pub fn run() {
    kerf_core::paths::migrate_legacy_dirs();
    let startup_scan = shell_integration::parse_scan_args(std::env::args());

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(path) = shell_integration::parse_scan_args(argv) {
                let _ = app.emit("scan-request", path);
            }
        }))
        .manage(AppState::with_startup(startup_scan))
        .invoke_handler(tauri::generate_handler![
            commands::take_startup_scan,
            commands::get_context_menu_status,
            commands::set_context_menu,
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
            commands::start_duplicate_scan,
            commands::get_duplicate_scan,
            commands::get_duplicate_groups,
            commands::cancel_duplicate_scan,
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
            commands::get_delete_status,
            commands::reveal_item,
            commands::open_item,
            commands::add_custom_group,
            commands::remove_custom_group,
            commands::export_svg,
            update::check_update,
            update::open_release_page,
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
