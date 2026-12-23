fn main() {
    // Met deze lijst krijgt elke opdracht een eigen recht, zodat de serverpagina alleen bij de updateknop kan.
    let opdrachten = tauri_build::AppManifest::new().commands(&["menu_keuze", "update_zoek", "update_installeer", "luisterbol"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(opdrachten)).expect("tauri-build is mislukt");
}
