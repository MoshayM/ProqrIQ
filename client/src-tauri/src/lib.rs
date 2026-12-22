use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            WebviewWindowBuilder::new(
                app,
                "main",
                // Always loads the live Vercel deployment — no local assets bundled.
                // Shell updates (Rust/Tauri version bumps) require a new installer;
                // feature releases deploy to Vercel and are live immediately.
                WebviewUrl::External("https://proqriq.vercel.app".parse().unwrap()),
            )
            .title("ProqrIQ — Cost Engineering")
            .inner_size(1280.0, 800.0)
            .min_inner_size(960.0, 640.0)
            .resizable(true)
            .center(true)
            .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running ProqrIQ desktop app");
}
