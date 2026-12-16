mod access;
mod clip;
mod fonts;
mod forms_server;
mod mail;
mod notify;
mod pdf;

use tauri::{webview::PageLoadEvent, Manager, WebviewUrl, WebviewWindowBuilder};

/// Qué módulo abre cada tipo de archivo (para «Abrir con» y el doble clic en los tipos propios).
fn module_for(path: &str) -> Option<&'static str> {
    let ext = std::path::Path::new(path).extension()?.to_str()?.to_ascii_lowercase();
    Some(match ext.as_str() {
        "docx" | "txt" | "html" | "htm" => "writer",
        "xlsx" | "csv" | "tsv" => "calc",
        "pptx" | "ppsx" | "potx" | "odp" | "ppt" | "pps" => "slides",
        "sqlite" | "sqlite3" | "db" => "base",
        "novanotes" => "notes",
        "novamail" | "eml" | "mbox" | "ics" | "vcf" | "msg" | "pst" | "ost" => "mail",
        "novaplan" => "plan",
        "novadiagram" | "vsdx" => "diagram",
        "novaforms" => "forms",
        _ => return None,
    })
}

fn percent_encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Si la aplicación se inició con un archivo (doble clic, «Abrir con» o la línea de órdenes), abre su módulo directamente.
fn open_file_from_args(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let Some(path) = std::env::args().skip(1).find(|a| std::path::Path::new(a).is_file() && module_for(a).is_some()) else {
        return Ok(());
    };
    let module = module_for(&path).unwrap();
    let title = std::path::Path::new(&path).file_name().and_then(|n| n.to_str()).unwrap_or("SuiteNova").to_string();
    let url = format!("index.html?app={module}&open={}", percent_encode(&path));
    WebviewWindowBuilder::new(app, format!("{module}-inicio"), WebviewUrl::App(url.into()))
        .title(title)
        .inner_size(1280.0, 800.0)
        .min_inner_size(720.0, 480.0)
        // como las demás ventanas: sin barra de título de Windows y oculta hasta que la página esté dibujada
        .decorations(false)
        .visible(false)
        // arrastrar y soltar queda para la página (como en tauri.conf.json)
        .disable_drag_drop_handler()
        .build()?;
    // el Hub no hace falta si se llegó con un archivo
    if let Some(main) = app.get_webview_window("main") {
        main.close()?;
    }
    Ok(())
}

/// El complemento de diálogos cambia `window.confirm` por una función asíncrona, con la que un `if (!window.confirm(…))`
/// da la pregunta por aceptada (cerrar descartando cambios, borrar). Este guion corre antes y conserva la de WebView2.
const NATIVE_CONFIRM: &str = "(function () {
  const native = window.confirm.bind(window);
  Object.defineProperty(window, 'confirm', { configurable: false, enumerable: true, get: () => native, set: () => {} });
})();";

/// Las ventanas se crean ocultas y las muestra la página al dibujarse. Si la página fallara, se muestran solas.
const SHOW_ANYWAY: std::time::Duration = std::time::Duration::from_secs(3);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(clip::ClipState::default())
        .manage(notify::Notices::default())
        .manage(forms_server::Servers::default())
        // al cerrarse una ventana deja de escuchar lo que ella hubiera encendido
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                window.state::<forms_server::Servers>().close(window.label());
            }
        })
        // antes que el de diálogos: el orden de los complementos es el de sus guiones
        .plugin(tauri::plugin::Builder::<tauri::Wry>::new("nova-confirm").js_init_script(NATIVE_CONFIRM).build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| open_file_from_args(app))
        .on_page_load(|webview, payload| {
            // las ventanas de selección del recorte las muestra el propio recorte
            if payload.event() != PageLoadEvent::Finished || webview.label().starts_with("clip-overlay") {
                return;
            }
            let window = webview.window();
            std::thread::spawn(move || {
                std::thread::sleep(SHOW_ANYWAY);
                if let Ok(false) = window.is_visible() {
                    let _ = window.show();
                }
            });
        })
        .invoke_handler(tauri::generate_handler![
            access::access_installed,
            access::access_extract,
            access::access_export,
            clip::clip_monitors,
            clip::clip_capture,
            clip::clip_pick,
            clip::clip_shot,
            clip::clip_release,
            clip::clip_overlay_ready,
            clip::clip_pick_done,
            pdf::print_to_pdf,
            fonts::system_fonts,
            fonts::system_font_bytes,
            mail::commands::mail_accounts,
            mail::commands::mail_account_save,
            mail::commands::mail_account_remove,
            mail::commands::mail_test,
            mail::commands::mail_list_folders,
            mail::commands::mail_oauth_login,
            mail::commands::mail_oauth_forget,
            mail::commands::mail_folder_state,
            mail::commands::mail_fetch,
            mail::commands::mail_move,
            mail::commands::mail_remove,
            mail::commands::mail_append,
            mail::commands::mail_create_folder,
            mail::commands::mail_delete_folder,
            mail::commands::mail_rename_folder,
            mail::commands::mail_set_flag,
            mail::commands::mail_send,
            mail::commands::mail_wait,
            notify::notify_show,
            forms_server::forms_server_addresses,
            forms_server::forms_server_start,
            forms_server::forms_server_update,
            forms_server::forms_server_take,
            forms_server::forms_server_reply,
            forms_server::forms_server_stop,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar SuiteNova");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_extensions_to_modules() {
        assert_eq!(module_for("C:\\x\\Informe.DOCX"), Some("writer"));
        assert_eq!(module_for("/a/b.xlsx"), Some("calc"));
        assert_eq!(module_for("a.novaforms"), Some("forms"));
        assert_eq!(module_for("a.vsdx"), Some("diagram"));
        assert_eq!(module_for("C:\\Correo\\archivo.PST"), Some("mail"));
        assert_eq!(module_for("mensaje.msg"), Some("mail"));
        assert_eq!(module_for("sin_extension"), None);
        assert_eq!(module_for("virus.exe"), None);
    }

    #[test]
    fn encodes_paths_for_a_url() {
        assert_eq!(percent_encode("C:\\Mis datos\\año.docx"), "C%3A%5CMis%20datos%5Ca%C3%B1o.docx");
    }
}
// rebuild 1792605475
// Nova Mail 0.0.7 build
