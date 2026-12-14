//! Exportar a PDF sin pasar por el cuadro de impresión: el propio WebView2 imprime la ventana a un PDF (protocolo de
//! DevTools, `Page.printToPDF`). La página decide qué se ve al imprimir con sus reglas `@media print`.

/// El PDF de la ventana que lo pide, con su tamaño de página (`@page`) y sin márgenes propios.
#[cfg(windows)]
#[tauri::command]
pub async fn print_to_pdf(window: tauri::WebviewWindow) -> Result<tauri::ipc::Response, String> {
    use base64::Engine;
    use std::sync::mpsc;
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows::core::HSTRING;

    const PARAMS: &str = r#"{"preferCSSPageSize":true,"printBackground":true,"marginTop":0,"marginBottom":0,"marginLeft":0,"marginRight":0,"generateTaggedPDF":true}"#;
    let (sender, receiver) = mpsc::channel::<Result<String, String>>();
    let failed = sender.clone();
    window
        .with_webview(move |webview| unsafe {
            let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |result, json| {
                let _ = sender.send(result.map(|_| json).map_err(|e| e.to_string()));
                Ok(())
            }));
            let call = webview
                .controller()
                .CoreWebView2()
                .and_then(|core| core.CallDevToolsProtocolMethod(&HSTRING::from("Page.printToPDF"), &HSTRING::from(PARAMS), &done));
            if let Err(e) = call {
                let _ = failed.send(Err(e.to_string()));
            }
        })
        .map_err(|e| e.to_string())?;
    let json = tauri::async_runtime::spawn_blocking(move || receiver.recv_timeout(std::time::Duration::from_secs(180)))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|_| "WebView2 no respondió".to_string())??;
    let value: serde_json::Value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
    let data = value.get("data").and_then(|d| d.as_str()).ok_or("WebView2 no devolvió el PDF")?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// En los demás sistemas se usa el cuadro de impresión.
#[cfg(not(windows))]
#[tauri::command]
pub async fn print_to_pdf() -> Result<tauri::ipc::Response, String> {
    Err("La exportación directa a PDF solo está en Windows".to_string())
}
