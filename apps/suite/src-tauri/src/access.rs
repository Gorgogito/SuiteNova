//! Formularios, informes, macros y módulos de una base de Access. Esos objetos no se pueden leer del archivo sin Access, así que, solo
//! en un equipo que lo tenga instalado y solo cuando la persona lo pide, se abre en segundo plano **una copia** del archivo con la
//! automatización de Access (sin ejecutar macros ni código al abrir) y se exporta cada objeto como texto. El original no se toca.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const SCRIPT: &str = include_str!("access_extract.ps1");
const EXPORT_SCRIPT: &str = include_str!("access_export.ps1");
/// Tiempo máximo de la extracción; pasado, se para lo que se inició.
const LIMIT: Duration = Duration::from_secs(240);
/// Tiempo máximo de la exportación (unos 2 500 registros por segundo: 100 000 registros, unos 40 s).
const EXPORT_LIMIT: Duration = Duration::from_secs(900);

#[cfg(windows)]
fn quiet(c: &mut Command) -> &mut Command {
    use std::os::windows::process::CommandExt;
    c.creation_flags(0x0800_0000) // CREATE_NO_WINDOW
}
#[cfg(not(windows))]
fn quiet(c: &mut Command) -> &mut Command {
    c
}

/// ¿Está Access instalado? (la clase COM de la automatización está registrada)
#[tauri::command]
pub async fn access_installed() -> bool {
    if !cfg!(windows) {
        return false;
    }
    tauri::async_runtime::spawn_blocking(|| {
        let mut c = Command::new("reg");
        c.args(["query", r"HKEY_CLASSES_ROOT\Access.Application\CLSID"]).stdout(Stdio::null()).stderr(Stdio::null());
        quiet(&mut c).status().map(|s| s.success()).unwrap_or(false)
    })
    .await
    .unwrap_or(false)
}

struct Scratch(PathBuf);
impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn kill_pid(pid: u32) {
    let mut c = Command::new("taskkill");
    c.args(["/PID", &pid.to_string(), "/F"]).stdout(Stdio::null()).stderr(Stdio::null());
    let _ = quiet(&mut c).status();
}

fn extract(path: &Path, password: &str) -> Result<String, String> {
    if !cfg!(windows) {
        return Err("Solo se puede con Access instalado en Windows.".into());
    }
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if ext != "accdb" && ext != "mdb" {
        return Err("El archivo no es de Access.".into());
    }
    let nonce = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let dir = std::env::temp_dir().join(format!("nova-access-{}-{nonce}", std::process::id()));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let _guard = Scratch(dir.clone());
    let copy = dir.join(format!("copia.{ext}"));
    std::fs::copy(path, &copy).map_err(|e| format!("No se pudo copiar el archivo: {e}"))?;
    let script = dir.join("extraer.ps1");
    // con BOM: Windows PowerShell 5 lee así los acentos del script
    std::fs::write(&script, format!("\u{feff}{SCRIPT}")).map_err(|e| e.to_string())?;
    let out = dir.join("salida.json");
    let pid_file = dir.join("access.pid");
    let mut c = Command::new("powershell.exe");
    c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"])
        .arg(&script)
        .env("NOVA_ACCESS_DB", &copy)
        .env("NOVA_ACCESS_OUT", &out)
        .env("NOVA_ACCESS_PID", &pid_file)
        .env("NOVA_ACCESS_PWD", password)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    let mut child = quiet(&mut c).spawn().map_err(|e| format!("No se pudo iniciar PowerShell: {e}"))?;
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) => {}
            Err(e) => return Err(e.to_string()),
        }
        if started.elapsed() > LIMIT {
            let _ = child.kill();
            let _ = child.wait();
            if let Some(pid) = std::fs::read_to_string(&pid_file).ok().and_then(|s| s.trim().parse::<u32>().ok()) {
                kill_pid(pid);
            }
            return Err("Access tardó demasiado y se detuvo la extracción.".into());
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    match std::fs::read_to_string(&out) {
        Ok(s) => Ok(s.trim_start_matches('\u{feff}').to_string()),
        Err(_) => {
            let mut err = String::new();
            if let Some(mut e) = child.stderr.take() {
                use std::io::Read;
                let _ = e.read_to_string(&mut err);
            }
            Err(format!("Access no devolvió resultado. {}", err.trim()))
        }
    }
}

/// Crea un `.accdb` con las tablas, datos, relaciones y consultas de `spec` (JSON de `buildAccessExport`) usando DAO, el motor de Access.
/// Se construye en una carpeta temporal y se devuelve `[4 bytes: largo del informe][informe JSON][bytes del .accdb]`; no se escribe nada fuera.
fn export(spec: &str) -> Result<Vec<u8>, String> {
    if !cfg!(windows) {
        return Err("Solo se puede con Access instalado en Windows.".into());
    }
    let nonce = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let dir = std::env::temp_dir().join(format!("nova-access-x-{}-{nonce}", std::process::id()));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let _guard = Scratch(dir.clone());
    let script = dir.join("exportar.ps1");
    std::fs::write(&script, format!("\u{feff}{EXPORT_SCRIPT}")).map_err(|e| e.to_string())?;
    let spec_file = dir.join("datos.json");
    std::fs::write(&spec_file, spec).map_err(|e| e.to_string())?;
    let out = dir.join("salida.json");
    let db = dir.join("base.accdb");
    let mut c = Command::new("powershell.exe");
    c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"])
        .arg(&script)
        .env("NOVA_ACCESS_SPEC", &spec_file)
        .env("NOVA_ACCESS_DB", &db)
        .env("NOVA_ACCESS_OUT", &out)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    let mut child = quiet(&mut c).spawn().map_err(|e| format!("No se pudo iniciar PowerShell: {e}"))?;
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) => {}
            Err(e) => return Err(e.to_string()),
        }
        if started.elapsed() > EXPORT_LIMIT {
            let _ = child.kill();
            let _ = child.wait();
            return Err("La exportación tardó demasiado y se detuvo.".into());
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    let report = match std::fs::read_to_string(&out) {
        Ok(s) => s.trim_start_matches('\u{feff}').to_string(),
        Err(_) => {
            let mut err = String::new();
            if let Some(mut e) = child.stderr.take() {
                use std::io::Read;
                let _ = e.read_to_string(&mut err);
            }
            return Err(format!("No se obtuvo resultado de la exportación. {}", err.trim()));
        }
    };
    let bytes = std::fs::read(&db).map_err(|_| format!("No se creó el archivo de Access. {report}"))?;
    let mut all = Vec::with_capacity(4 + report.len() + bytes.len());
    all.extend_from_slice(&(report.len() as u32).to_le_bytes());
    all.extend_from_slice(report.as_bytes());
    all.extend_from_slice(&bytes);
    Ok(all)
}

/// Crea un archivo de Access con los datos de la base abierta (ver `export`).
#[tauri::command]
pub async fn access_export(spec: String) -> Result<tauri::ipc::Response, String> {
    let bytes = tauri::async_runtime::spawn_blocking(move || export(&spec)).await.map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Exporta como texto los formularios, informes, macros y módulos de la base `path`. Devuelve un JSON
/// `{forms, reports, macros, modules: {nombre: texto}, errors: [..]}`.
#[tauri::command]
pub async fn access_extract(path: String, password: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || extract(Path::new(&path), &password)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Con `NOVA_ACCESS_TEST_DB=<base de Access>` (y Access instalado) exporta de verdad; sin ella no hace nada.
    /// `NOVA_ACCESS_TEST_PWD` es la contraseña de la base, si la tiene.
    #[test]
    fn extracts_objects_when_a_sample_is_given() {
        let Some(db) = std::env::var_os("NOVA_ACCESS_TEST_DB") else { return };
        let pwd = std::env::var("NOVA_ACCESS_TEST_PWD").unwrap_or_default();
        let json = extract(Path::new(&db), &pwd).expect("extraction");
        assert!(json.contains("\"forms\""), "{json}");
        assert!(json.contains("\"errors\":[]"), "{json}");
    }

    /// Con `NOVA_ACCESS_TEST_SPEC=<json de buildAccessExport>` (y Access instalado) crea de verdad el .accdb.
    #[test]
    fn exports_when_a_spec_is_given() {
        let Some(p) = std::env::var_os("NOVA_ACCESS_TEST_SPEC") else { return };
        let spec = std::fs::read_to_string(p).unwrap();
        let all = export(&spec).expect("export");
        let n = u32::from_le_bytes(all[..4].try_into().unwrap()) as usize;
        let report = std::str::from_utf8(&all[4..4 + n]).unwrap();
        assert!(report.contains("\"tables\":"), "{report}");
        assert!(all.len() > 4 + n + 1000, "el .accdb está vacío");
    }

    #[test]
    fn refuses_other_files() {
        assert!(extract(Path::new("datos.sqlite"), "").is_err());
    }
}
