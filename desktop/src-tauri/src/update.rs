// Bijwerken met één knop. GitHub Actions zet na elke samengevoegde wijziging aan de Windows-app een release klaar; hier
// zoeken we de nieuwste, halen de installer op, controleren hem en starten hem. De installer opent Atlas daarna weer.
use crate::web;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{io::Read, sync::Mutex, time::Duration};
use tauri::AppHandle;

const NIEUWSTE: &str = "https://api.github.com/repos/VinceWeening/Atlas/releases/latest";
const DOWNLOADS: &str = "https://github.com/VinceWeening/Atlas/releases/download/";
const MAX_GROOTTE: u64 = 200 * 1024 * 1024;

// Eén installatie tegelijk, ook als je in het tandwiel en in het systeemvak-menu klikt.
static BEZIG: Mutex<()> = Mutex::new(());

#[derive(Debug, PartialEq)]
struct Uitgave {
    versie: String,
    adres: String,
    sha256: String,
}

fn getallen(versie: &str) -> Option<[u64; 3]> {
    let mut delen = versie.split('.').map(|d| d.parse().ok());
    let uit = [delen.next()??, delen.next()??, delen.next()??];
    delen.next().is_none().then_some(uit)
}

fn is_nieuwer(versie: &str, huidig: &str) -> bool {
    matches!((getallen(versie), getallen(huidig)), (Some(a), Some(b)) if a > b)
}

/// Leest de release van GitHub. Zonder installer of controlegetal is hij niet bruikbaar.
fn lees(data: &Value) -> Option<Uitgave> {
    let versie = data["tag_name"].as_str()?.strip_prefix("windows-v")?;
    getallen(versie)?;
    let bestand = data["assets"]
        .as_array()?
        .iter()
        .find(|a| a["name"].as_str().is_some_and(|n| n.ends_with("-setup.exe")))?;
    let adres = bestand["browser_download_url"].as_str().filter(|a| a.starts_with(DOWNLOADS))?;
    let sha256 = bestand["digest"].as_str()?.strip_prefix("sha256:")?;
    Some(Uitgave { versie: versie.into(), adres: adres.into(), sha256: sha256.to_lowercase() })
}

/// De nieuwste uitgave, of niets als deze versie al de nieuwste is.
fn zoek(huidig: &str) -> Result<Option<Uitgave>, String> {
    let antwoord = web().get(NIEUWSTE).set("User-Agent", "Atlas").timeout(Duration::from_secs(15)).call();
    let data = match antwoord {
        Ok(a) => a.into_json::<Value>().map_err(|_| "GitHub gaf een onleesbaar antwoord.")?,
        // Er is nog nooit een versie klaargezet.
        Err(ureq::Error::Status(404, _)) => return Ok(None),
        Err(ureq::Error::Status(403 | 429, _)) => return Err("Te vaak gezocht. Probeer het over een uur opnieuw.".into()),
        Err(_) => return Err("GitHub is niet bereikbaar. Controleer je internet.".into()),
    };
    let uitgave = lees(&data).ok_or("De nieuwste versie heeft geen bruikbare installer.")?;
    Ok(is_nieuwer(&uitgave.versie, huidig).then_some(uitgave))
}

fn haal_op(uitgave: &Uitgave) -> Result<Vec<u8>, String> {
    let mislukt = "Downloaden is niet gelukt. Probeer het opnieuw.";
    let antwoord = web()
        .get(&uitgave.adres)
        .set("User-Agent", "Atlas")
        .timeout(Duration::from_secs(300))
        .call()
        .map_err(|_| mislukt)?;
    let mut inhoud = Vec::new();
    antwoord.into_reader().take(MAX_GROOTTE).read_to_end(&mut inhoud).map_err(|_| mislukt)?;
    if format!("{:x}", Sha256::digest(&inhoud)) != uitgave.sha256 {
        return Err("De download is beschadigd en daarom niet geïnstalleerd.".into());
    }
    Ok(inhoud)
}

#[tauri::command(async)]
pub fn update_zoek(app: AppHandle) -> Result<Value, String> {
    let huidig = app.package_info().version.to_string();
    let nieuw = zoek(&huidig)?.map(|u| u.versie);
    Ok(json!({ "huidig": huidig, "nieuw": nieuw }))
}

#[tauri::command(async)]
pub fn update_installeer(app: AppHandle) -> Result<(), String> {
    let _slot = BEZIG.try_lock().map_err(|_| "Atlas wordt al bijgewerkt.")?;
    let huidig = app.package_info().version.to_string();
    let Some(uitgave) = zoek(&huidig)? else {
        return Err("Je hebt de nieuwste versie al.".into());
    };
    let inhoud = haal_op(&uitgave)?;
    let pad = std::env::temp_dir().join(format!("Atlas-{}-setup.exe", uitgave.versie));
    std::fs::write(&pad, inhoud).map_err(|_| "De installer kon niet worden opgeslagen.")?;
    // /P toont alleen een voortgangsbalk, /R start Atlas na afloop weer.
    std::process::Command::new(&pad)
        .args(["/P", "/R"])
        .spawn()
        .map_err(|_| "De installer kon niet starten.")?;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(tag: &str, adres: &str) -> Value {
        json!({ "tag_name": tag, "assets": [
            { "name": "Atlas_0.3.9_x64_en-US.msi", "browser_download_url": "x", "digest": "sha256:00" },
            { "name": "Atlas_0.3.9_x64-setup.exe", "browser_download_url": adres, "digest": "sha256:AB12" },
        ] })
    }

    #[test]
    fn vergelijkt_versies_als_getallen() {
        assert!(is_nieuwer("0.3.10", "0.3.9"));
        assert!(is_nieuwer("1.0.0", "0.9.9"));
        assert!(!is_nieuwer("0.3.9", "0.3.9"));
        assert!(!is_nieuwer("0.2.99", "0.3.1"));
        assert!(!is_nieuwer("0.3", "0.2.0"));
        assert!(!is_nieuwer("0.4.0-beta", "0.3.0"));
    }

    #[test]
    fn kiest_de_installer_uit_de_release() {
        let goed = format!("{DOWNLOADS}windows-v0.3.9/Atlas_0.3.9_x64-setup.exe");
        assert_eq!(
            lees(&release("windows-v0.3.9", &goed)),
            Some(Uitgave { versie: "0.3.9".into(), adres: goed.clone(), sha256: "ab12".into() })
        );
        assert_eq!(lees(&release("v0.3.9", &goed)), None);
        assert_eq!(lees(&release("windows-v0.3.9", "https://example.com/Atlas-setup.exe")), None);
    }

    // Echte verbinding; draai met: cargo test -- --ignored
    #[test]
    #[ignore]
    fn https_werkt() {
        assert!(zoek("0.0.0").is_ok());
        let u = Uitgave { versie: "0".into(), adres: "https://github.com/VinceWeening/Atlas/raw/main/desktop/app-icon.png".into(), sha256: "00".into() };
        assert_eq!(haal_op(&u), Err("De download is beschadigd en daarom niet geïnstalleerd.".into()));
    }
}
