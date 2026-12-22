// Atlas voor Windows: een venster rond de Atlas-pagina van de server, met systeemvak en autostart.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, PhysicalPosition, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_notification::NotificationExt;
use std::time::Duration;

// Bij autostart opent Atlas stil in het systeemvak.
const VERBORGEN: &str = "--verborgen";

#[cfg(windows)]
const INSTELLINGEN: &str = "http://tauri.localhost/index.html#instellen";
#[cfg(not(windows))]
const INSTELLINGEN: &str = "tauri://localhost/index.html#instellen";

fn toon(app: &AppHandle) {
    if let Some(venster) = app.get_webview_window("main") {
        let _ = venster.unminimize();
        let _ = venster.show();
        let _ = venster.set_focus();
    }
}

// Het zwevende meldingsvenster: een doorzichtig venster zonder rand dat altijd bovenop ligt, rechtsonder boven de
// taakbalk, en nooit de focus pakt. Het laadt /melding.html van de server, zodat het er net zo uitziet als Atlas.
const ZWEVEND: &str = "zwevend";
const BREEDTE: f64 = 400.0;
const HOOGTE: f64 = 330.0;

fn maak_zwevend(app: &AppHandle) -> Option<WebviewWindow> {
    let leeg = Url::parse("about:blank").ok()?;
    WebviewWindowBuilder::new(app, ZWEVEND, WebviewUrl::External(leeg))
        .title("Atlas-melding")
        .inner_size(BREEDTE, HOOGTE)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .visible(false)
        .build()
        .ok()
}

fn zet_rechtsonder(venster: &WebviewWindow) {
    let scherm = venster.primary_monitor().ok().flatten().or_else(|| venster.current_monitor().ok().flatten());
    let Some(scherm) = scherm else { return };
    let vlak = scherm.work_area();
    let schaal = scherm.scale_factor();
    let b = (BREEDTE * schaal) as i32;
    let h = (HOOGTE * schaal) as i32;
    let x = vlak.position.x + vlak.size.width as i32 - b;
    let y = vlak.position.y + vlak.size.height as i32 - h;
    let _ = venster.set_position(PhysicalPosition::new(x, y));
}

// Tonen zonder het actieve venster (een game, film of document) de focus af te pakken.
fn toon_zwevend(venster: &WebviewWindow) {
    zet_rechtsonder(venster);
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            SetWindowPos, ShowWindow, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_SHOWNOACTIVATE,
        };
        if let Ok(hwnd) = venster.hwnd() {
            let hwnd = hwnd.0 as windows_sys::Win32::Foundation::HWND;
            unsafe {
                ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE);
            }
            return;
        }
    }
    let _ = venster.show();
}

// De cookies van het hoofdvenster, zodat de app ook langs de Cloudflare-inlog van atlas.poulekings.nl komt.
fn cookies(venster: &WebviewWindow, url: &Url) -> Option<String> {
    let lijst = venster.cookies_for_url(url.clone()).ok()?;
    if lijst.is_empty() {
        return None;
    }
    Some(lijst.iter().map(|c| format!("{}={}", c.name(), c.value())).collect::<Vec<_>>().join("; "))
}

fn haal(adres: &str, koek: &Option<String>) -> Option<serde_json::Value> {
    let mut verzoek = ureq::get(adres).timeout(Duration::from_secs(5));
    if let Some(k) = koek {
        verzoek = verzoek.set("Cookie", k);
    }
    verzoek.call().ok()?.into_json::<serde_json::Value>().ok()
}

fn windows_melding(app: &AppHandle, m: &serde_json::Value) {
    let _ = app
        .notification()
        .builder()
        .title(m["titel"].as_str().unwrap_or("Atlas"))
        .body(m["tekst"].as_str().unwrap_or(""))
        .show();
}

// Haalt elke vijf seconden nieuwe meldingen op bij de server waar het venster naartoe wijst. Staat het hoofdvenster
// open en vooraan, dan toont de pagina ze zelf; anders komt de nieuwste als zwevende kaart over het scherm, ook als
// Atlas in het systeemvak staat. Lukt het zwevende venster niet, dan wordt het een gewone Windows-melding.
fn meldingen(app: AppHandle) {
    std::thread::spawn(move || {
        let mut laatste: Option<u64> = None;
        let mut wacht: Option<(serde_json::Value, usize)> = None;
        let mut gezien_hash = String::new();
        let mut tel: u32 = 0;
        loop {
            std::thread::sleep(Duration::from_millis(250));
            tel = tel.wrapping_add(1);
            let Some(venster) = app.get_webview_window("main") else { continue };
            let Ok(url) = venster.url() else { continue };
            let server = matches!(url.scheme(), "http" | "https") && url.host_str() != Some("tauri.localhost");
            if !server {
                continue;
            }
            let oorsprong = url.origin().ascii_serialization();
            let zwevend = app.get_webview_window(ZWEVEND);

            // Het zwevende venster naar de meldingspagina van deze server laten wijzen.
            let mut klaar = false;
            if let Some(z) = &zwevend {
                let doel = format!("{}/melding.html", oorsprong);
                match z.url() {
                    Ok(nu) if nu.as_str().split('#').next() == Some(doel.as_str()) => {
                        let hash = nu.fragment().unwrap_or("").to_string();
                        klaar = !hash.is_empty();
                        if hash != gezien_hash {
                            gezien_hash = hash.clone();
                            if hash.starts_with("klaar") || hash.starts_with("bekijk") {
                                let _ = z.hide();
                            }
                            if hash.starts_with("bekijk") {
                                toon(&app);
                                let _ = venster.eval("location.hash = ''; location.hash = 'cameras';");
                            }
                        }
                    }
                    _ => {
                        if tel % 20 == 0 {
                            if let Ok(doel) = doel.parse::<Url>() {
                                gezien_hash.clear();
                                let _ = z.navigate(doel);
                            }
                        }
                    }
                }
            }

            // Een melding die binnenkwam terwijl de pagina nog laadde.
            if klaar {
                if let (Some(z), Some((m, aantal))) = (&zwevend, wacht.take()) {
                    let koek = cookies(&venster, &url);
                    let duur = haal(&format!("{}/api/instellingen", oorsprong), &koek)
                        .and_then(|i| i["meldingen"]["duur"].as_u64())
                        .unwrap_or(10);
                    let _ = z.eval(format!("window.atlasMelding({}, {{ duur: {}, aantal: {} }})", m, duur, aantal));
                    toon_zwevend(z);
                }
            }

            if tel % 20 != 0 {
                continue;
            }
            let koek = cookies(&venster, &url);
            let adres = match laatste {
                Some(na) => format!("{}/api/meldingen?na={}", oorsprong, na),
                None => format!("{}/api/meldingen", oorsprong),
            };
            let Some(data) = haal(&adres, &koek) else { continue };
            let Some(nieuw) = data["laatste"].as_u64() else { continue };
            let vooraan = venster.is_visible().unwrap_or(false) && venster.is_focused().unwrap_or(false);
            // De eerste keer en na een herstart van de server alleen onthouden waar we zijn.
            if laatste.is_some_and(|l| nieuw >= l) && !vooraan {
                let lijst: Vec<serde_json::Value> = data["meldingen"]
                    .as_array()
                    .cloned()
                    .unwrap_or_default()
                    .into_iter()
                    .filter(|m| m["pc"].as_bool() == Some(true))
                    .collect();
                if let Some(m) = lijst.last() {
                    if zwevend.is_some() {
                        wacht = Some((m.clone(), lijst.len()));
                    } else {
                        windows_melding(&app, m);
                    }
                }
            }
            laatste = Some(nieuw);
        }
    });
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| toon(app)))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![VERBORGEN]),
        ))
        .setup(|app| {
            let autostart = app.autolaunch();
            if !autostart.is_enabled().unwrap_or(false) {
                let _ = autostart.enable();
            }

            if std::env::args().any(|arg| arg == VERBORGEN) {
                if let Some(venster) = app.get_webview_window("main") {
                    let _ = venster.hide();
                }
            }

            let openen = MenuItem::with_id(app, "openen", "Atlas openen", true, None::<&str>)?;
            let adres = MenuItem::with_id(app, "adres", "Server-adres wijzigen", true, None::<&str>)?;
            let afsluiten = MenuItem::with_id(app, "afsluiten", "Afsluiten", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&openen, &adres, &afsluiten])?;

            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Atlas")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "openen" => toon(app),
                    "adres" => {
                        if let (Some(venster), Ok(url)) =
                            (app.get_webview_window("main"), INSTELLINGEN.parse::<Url>())
                        {
                            let _ = venster.navigate(url);
                        }
                        toon(app);
                    }
                    "afsluiten" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        toon(tray.app_handle());
                    }
                })
                .build(app)?;

            maak_zwevend(app.handle());
            meldingen(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            // Sluiten verstopt het venster in het systeemvak; afsluiten gaat via het menu.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("Atlas kon niet starten");
}
