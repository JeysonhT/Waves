pub mod library;
pub mod player;
pub mod session;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let audio = player::AudioPlayer::new(app.handle().clone());
            app.manage(audio);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            library::scan_music_folder,
            session::load_player_session,
            session::save_player_session,
            player::play_track,
            player::restore_track,
            player::pause_track,
            player::resume_track,
            player::stop_track,
            player::seek_track,
            player::set_volume,
            player::get_playback_state,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
