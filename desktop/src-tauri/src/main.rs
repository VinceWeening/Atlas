// Atlas voor Windows: een venster rond de Atlas-pagina van de server, met systeemvak en autostart.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod update;

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, PhysicalPosition, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_notification::NotificationExt;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, OnceLock,
};
use std::time::Duration;

// De microfoon werkt in WebView2 alleen op een "veilige" pagina (https of localhost). De Atlas-server staat thuis vaak
// op gewoon http (bijvoorbeeld http://zimaos:8790 via Tailscale); dat adres geven we daarom zelf door als veilig. Het
// adres komt uit veilig-adres.txt, dat de app schrijft zodra hij met een http-server verbonden is. Alle vensters
// moeten dezelfde instellingen krijgen, anders weigert WebView2 ze.
const VEILIG_BESTAND: &str = "veilig-adres.txt";
static BROWSER: OnceLock<(String, Option<String>)> = OnceLock::new();

fn veilig_pad(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join(VEILIG_BESTAND))
}

fn browser_args(app: &AppHandle) -> &'static str {
    &BROWSER
        .get_or_init(|| {
            let adres = veilig_pad(app)
                .and_then(|p| std::fs::read_to_string(p).ok())
                .map(|t| t.trim().to_string())
                .filter(|t| t.starts_with("http://") && !t.contains([' ', ',', '"']));
            let mut args = String::from("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection");
            if let Some(a) = &adres {
                args.push_str(&format!(" --unsafely-treat-insecure-origin-as-secure={}", a));
            }
            (args, adres)
        })
        .0
}

// Verbonden met een http-server die nog niet als veilig geldt: onthouden en Atlas één keer opnieuw starten.
fn onthoud_veilig(app: &AppHandle, oorsprong: &str) {
    let huidig = BROWSER.get().and_then(|b| b.1.as_deref());
    if !oorsprong.starts_with("http://") || huidig == Some(oorsprong) {
        return;
    }
    let Some(pad) = veilig_pad(app) else { return };
    if let Some(map) = pad.parent() {
        let _ = std::fs::create_dir_all(map);
    }
    if std::fs::write(&pad, oorsprong).is_ok() {
        app.restart();
    }
}

// Bij autostart opent Atlas stil in het systeemvak.
const VERBORGEN: &str = "--verborgen";

#[cfg(windows)]
const INSTELLINGEN: &str = "http://tauri.localhost/index.html#instellen";
#[cfg(not(windows))]
const INSTELLINGEN: &str = "tauri://localhost/index.html#instellen";

// Of de laatste ronde meldingen ophalen lukte; het systeemvak-menu laat dat zien.
static VERBONDEN: AtomicBool = AtomicBool::new(false);

fn toon(app: &AppHandle) {
    if let Some(venster) = app.get_webview_window("main") {
        let _ = venster.unminimize();
        let _ = venster.show();
        let _ = venster.set_focus();
    }
}

// Het zwevende meldingsvenster: een doorzichtig venster zonder rand dat altijd bovenop ligt, rechtsonder boven de
// taakbalk, en nooit de focus pakt. De kaart (start/melding.html) zit in de app zelf; de beelden komen van de server.
const ZWEVEND: &str = "zwevend";
const BREEDTE: f64 = 400.0;
const HOOGTE: f64 = 330.0;

fn maak_zwevend(app: &AppHandle) -> Option<WebviewWindow> {
    WebviewWindowBuilder::new(app, ZWEVEND, WebviewUrl::App("melding.html".into()))
        .title("Atlas-melding")
        .additional_browser_args(browser_args(app))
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

// Het menu van het systeemvak-icoon: een eigen venster in Atlas-stijl (start/menu.html) in plaats van het Windows-menu.
const MENU: &str = "menu";
const MENU_BREEDTE: f64 = 284.0;
const MENU_HOOGTE: f64 = 360.0;

fn maak_menu(app: &AppHandle) -> Option<WebviewWindow> {
    WebviewWindowBuilder::new(app, MENU, WebviewUrl::App("menu.html".into()))
        .title("Atlas-menu")
        .additional_browser_args(browser_args(app))
        .inner_size(MENU_BREEDTE, MENU_HOOGTE)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .build()
        .ok()
}

// Zet het menu bij de muis, binnen het werkgebied van dat scherm: boven een taakbalk onderin, onder een taakbalk bovenin.
fn toon_menu(app: &AppHandle, x: f64, y: f64) {
    let Some(menu) = app.get_webview_window(MENU) else { return };
    let scherm = menu.monitor_from_point(x, y).ok().flatten().or_else(|| menu.primary_monitor().ok().flatten());
    if let Some(scherm) = scherm {
        let vlak = scherm.work_area();
        let b = (MENU_BREEDTE * scherm.scale_factor()) as i32;
        let h = (MENU_HOOGTE * scherm.scale_factor()) as i32;
        let (links, boven) = (vlak.position.x, vlak.position.y);
        let (rechts, onder) = (links + vlak.size.width as i32, boven + vlak.size.height as i32);
        let px = (x as i32 - b / 2).min(rechts - b).max(links);
        let py = (y as i32 - h).min(onder - h).max(boven);
        let _ = menu.set_position(PhysicalPosition::new(px, py));
    }
    let _ = menu.eval(format!("window.atlasMenu({{ verbonden: {} }})", VERBONDEN.load(Ordering::Relaxed)));
    let _ = menu.show();
    let _ = menu.set_focus();
}

fn open_cameras(app: &AppHandle) {
    toon(app);
    if let Some(venster) = app.get_webview_window("main") {
        let _ = venster.eval("location.hash = ''; location.hash = 'cameras';");
    }
}

fn voer_uit(app: &AppHandle, keuze: &str) {
    match keuze {
        "openen" => toon(app),
        "cameras" => open_cameras(app),
        "test" => testmelding(app.clone()),
        "adres" => {
            if let (Some(venster), Ok(url)) = (app.get_webview_window("main"), INSTELLINGEN.parse::<Url>()) {
                let _ = venster.navigate(url);
            }
            toon(app);
        }
        "afsluiten" => app.exit(0),
        _ => {}
    }
}

#[tauri::command]
fn menu_keuze(app: AppHandle, venster: WebviewWindow, keuze: String) {
    if venster.label() != MENU {
        return;
    }
    let _ = venster.hide();
    voer_uit(&app, &keuze);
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

// De luisterbol na "Hey Atlas": net als de melding een doorzichtig venster bovenop zonder focus, maar onderin het
// midden, en klikken gaan er dwars doorheen. De pagina van de server vertelt via luisterbol() wat er gebeurt.
const BOL: &str = "luisterbol";
const BOL_BREEDTE: f64 = 560.0;
const BOL_HOOGTE: f64 = 150.0;

fn maak_luisterbol(app: &AppHandle) -> Option<WebviewWindow> {
    let bol = WebviewWindowBuilder::new(app, BOL, WebviewUrl::App("luister.html".into()))
        .title("Atlas luistert")
        .additional_browser_args(browser_args(app))
        .inner_size(BOL_BREEDTE, BOL_HOOGTE)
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
        .ok()?;
    let _ = bol.set_ignore_cursor_events(true);
    Some(bol)
}

fn zet_onder_midden(venster: &WebviewWindow) {
    let scherm = venster.primary_monitor().ok().flatten().or_else(|| venster.current_monitor().ok().flatten());
    let Some(scherm) = scherm else { return };
    let vlak = scherm.work_area();
    let schaal = scherm.scale_factor();
    let b = (BOL_BREEDTE * schaal) as i32;
    let h = (BOL_HOOGTE * schaal) as i32;
    let x = vlak.position.x + (vlak.size.width as i32 - b) / 2;
    let y = vlak.position.y + vlak.size.height as i32 - h - (24.0 * schaal) as i32;
    let _ = venster.set_position(PhysicalPosition::new(x, y));
}

#[tauri::command]
fn luisterbol(app: AppHandle, venster: WebviewWindow, staat: String, tekst: String, vraag: String) {
    if venster.label() != "main" {
        return;
    }
    // Het venster bestaat al vanaf het starten; een venster maken binnen een opdracht loopt op Windows vast.
    let Some(bol) = app.get_webview_window(BOL) else { return };
    let tekens = |t: &str| serde_json::Value::from(t.chars().take(400).collect::<String>());
    let _ = bol.eval(format!("window.atlasBol && window.atlasBol({}, {}, {})", tekens(&staat), tekens(&tekst), tekens(&vraag)));
    if staat == "weg" {
        return;
    }
    zet_onder_midden(&bol);
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            SetWindowPos, ShowWindow, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_SHOWNOACTIVATE,
        };
        if let Ok(hwnd) = bol.hwnd() {
            let hwnd = hwnd.0 as windows_sys::Win32::Foundation::HWND;
            unsafe {
                ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE);
            }
            return;
        }
    }
    let _ = bol.show();
}

// De cookies van het hoofdvenster, zodat de app ook langs de Cloudflare-inlog van atlas.poulekings.nl komt.
fn cookies(venster: &WebviewWindow, url: &Url) -> Option<String> {
    let lijst = venster.cookies_for_url(url.clone()).ok()?;
    if lijst.is_empty() {
        return None;
    }
    Some(lijst.iter().map(|c| format!("{}={}", c.name(), c.value())).collect::<Vec<_>>().join("; "))
}

// Alle verzoeken van de app lopen hierlangs. Met de TLS van het systeem, want zonder lukt geen enkel https-adres.
pub(crate) fn web() -> &'static ureq::Agent {
    static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
    AGENT.get_or_init(|| {
        let bouwer = ureq::AgentBuilder::new().try_proxy_from_env(true);
        match native_tls::TlsConnector::new() {
            Ok(tls) => bouwer.tls_connector(Arc::new(tls)).build(),
            Err(_) => bouwer.build(),
        }
    })
}

fn haal(adres: &str, koek: &Option<String>) -> Option<serde_json::Value> {
    let mut verzoek = web().get(adres).timeout(Duration::from_secs(5));
    if let Some(k) = koek {
        verzoek = verzoek.set("Cookie", k);
    }
    verzoek.call().ok()?.into_json::<serde_json::Value>().ok()
}

// Vraagt de server om een testmelding; die komt binnen enkele seconden als zwevende kaart binnen.
fn testmelding(app: AppHandle) {
    std::thread::spawn(move || {
        let Some(venster) = app.get_webview_window("main") else { return };
        let Ok(url) = venster.url() else { return };
        if !matches!(url.scheme(), "http" | "https") || url.host_str() == Some("tauri.localhost") {
            return;
        }
        let mut verzoek = web().post(&format!("{}/api/meldingen/test", url.origin().ascii_serialization()))
            .timeout(Duration::from_secs(10));
        if let Some(k) = cookies(&venster, &url) {
            verzoek = verzoek.set("Cookie", &k);
        }
        let _ = verzoek.call();
    });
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
        let mut bol_hash = String::new();
        let mut tel: u32 = 0;
        loop {
            std::thread::sleep(Duration::from_millis(250));
            tel = tel.wrapping_add(1);
            let Some(venster) = app.get_webview_window("main") else { continue };
            let Ok(url) = venster.url() else { continue };
            let server = matches!(url.scheme(), "http" | "https") && url.host_str() != Some("tauri.localhost");
            if !server {
                VERBONDEN.store(false, Ordering::Relaxed);
                continue;
            }
            let oorsprong = url.origin().ascii_serialization();
            onthoud_veilig(&app, &oorsprong);
            let zwevend = app.get_webview_window(ZWEVEND);

            // De kaart geeft via het #-deel van zijn adres door of hij klaar is of dat je op Bekijk drukte.
            let mut klaar = false;
            if let Some(z) = &zwevend {
                if let Ok(nu) = z.url() {
                    let hash = nu.fragment().unwrap_or("").to_string();
                    klaar = nu.path().ends_with("/melding.html") && !hash.is_empty();
                    if klaar && hash != gezien_hash {
                        gezien_hash = hash.clone();
                        if hash.starts_with("klaar") || hash.starts_with("bekijk") {
                            let _ = z.hide();
                        }
                        if hash.starts_with("bekijk") {
                            open_cameras(&app);
                        }
                    }
                }
            }

            // De luisterbol meldt #weg als hij klaar is; dan het venster verbergen.
            if let Some(bol) = app.get_webview_window(BOL) {
                if let Ok(nu) = bol.url() {
                    let hash = nu.fragment().unwrap_or("").to_string();
                    if hash.starts_with("weg") && hash != bol_hash {
                        bol_hash = hash;
                        let _ = bol.hide();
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
                    let _ = z.eval(format!("window.atlasMelding({}, {{ duur: {}, aantal: {}, server: {} }})", m, duur, aantal, serde_json::Value::from(oorsprong.clone())));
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
            let data = haal(&adres, &koek).unwrap_or_default();
            let nieuw = data["laatste"].as_u64();
            VERBONDEN.store(nieuw.is_some(), Ordering::Relaxed);
            let Some(nieuw) = nieuw else { continue };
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
        .invoke_handler(tauri::generate_handler![menu_keuze, luisterbol, update::update_zoek, update::update_installeer])
        .setup(|app| {
            let autostart = app.autolaunch();
            if !autostart.is_enabled().unwrap_or(false) {
                let _ = autostart.enable();
            }

            // Het hoofdvenster heeft geen Windows-rand; balk.js zet onze eigen knoppen in de pagina.
            let verborgen = std::env::args().any(|arg| arg == VERBORGEN);
            let instelling = app.config().app.windows[0].clone();
            WebviewWindowBuilder::from_config(app.handle(), &instelling)?
                .visible(!verborgen)
                .additional_browser_args(browser_args(app.handle()))
                .initialization_script(include_str!("balk.js"))
                // De microfoon mag, voor de spraakbol en "Hey Atlas". Zonder dit weigert WebView2 hem soms zonder te vragen.
                .on_permission_request(|_, soort| match soort {
                    tauri::webview::PermissionKind::Microphone => tauri::webview::PermissionResponse::Allow,
                    _ => tauri::webview::PermissionResponse::Default,
                })
                .build()?;

            let mut systeemvak = TrayIconBuilder::new()
                .icon(tauri::include_image!("icons/systeemvak.png"))
                .tooltip("Atlas")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| voer_uit(app, event.id.as_ref()))
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button, button_state: MouseButtonState::Up, position, .. } = event {
                        match button {
                            MouseButton::Left => toon(tray.app_handle()),
                            MouseButton::Right => toon_menu(tray.app_handle(), position.x, position.y),
                            _ => {}
                        }
                    }
                });
            // Linux geeft geen klikken op het icoon door, en zonder menuvenster moet je er ook bij kunnen: dan het gewone menu.
            if maak_menu(app.handle()).is_none() || cfg!(target_os = "linux") {
                let regel = |id: &str, tekst: &str| MenuItem::with_id(app, id, tekst, true, None::<&str>);
                systeemvak = systeemvak.menu(&Menu::with_items(
                    app,
                    &[
                        &regel("openen", "Atlas openen")?,
                        &regel("cameras", "Camera’s bekijken")?,
                        &regel("test", "Testmelding")?,
                        &regel("adres", "Server-adres wijzigen")?,
                        &regel("afsluiten", "Atlas afsluiten")?,
                    ],
                )?);
            }
            systeemvak.build(app)?;

            maak_zwevend(app.handle());
            maak_luisterbol(app.handle());
            meldingen(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            // Sluiten verstopt het venster in het systeemvak; afsluiten gaat via het menu.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
            // Klik je naast het menu, dan gaat het dicht.
            if let (WindowEvent::Focused(false), MENU) = (event, window.label()) {
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("Atlas kon niet starten");
}
