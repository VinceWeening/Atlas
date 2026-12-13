"""Maakt alle app-iconen van Atlas uit web/icoon/atlas.svg.

Draai vanuit de map van de repo:  python web/icoon/maak-iconen.py
Nodig: Google Chrome of Microsoft Edge (rendert de SVG, zonder iets te downloaden) en Pillow.

- web/public: icon-512, icon-192 en apple-touch-icon, vlak tot de rand (iOS en Android ronden zelf af).
- desktop: app-icon.png en alle bestanden in desktop/src-tauri/icons, met afgeronde hoeken en een smalle rand
  eromheen, zoals Windows-iconen. Elke PNG daar houdt de maat die hij al had.
"""
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[2]
BRON = REPO / "web" / "icoon" / "atlas.svg"
# Chrome eerst: Edge schrijft op sommige pc's in headless-stand stilletjes geen schermafbeelding.
EDGE = [
    Path(r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
    Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
    Path(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"),
]
MAAT = 1024


def render() -> Image.Image:
    edge = next((p for p in EDGE if p.exists()), None)
    if not edge:
        raise SystemExit("Chrome of Edge niet gevonden")
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        shutil.copy(BRON, tmp / "atlas.svg")
        (tmp / "icoon.html").write_text(
            f'<!doctype html><html><body style="margin:0;background:transparent">'
            f'<img src="atlas.svg" width="{MAAT}" height="{MAAT}" style="display:block"></body></html>',
            encoding="utf-8",
        )
        uit = tmp / "icoon.png"
        subprocess.run(
            [str(edge), "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
             "--default-background-color=00000000", f"--window-size={MAAT},{MAAT}",
             f"--user-data-dir={tmp / 'profiel'}", f"--screenshot={uit}", (tmp / "icoon.html").as_uri()],
            check=True, capture_output=True, timeout=60,
        )
        beeld = Image.open(uit).convert("RGBA")
    if beeld.size != (MAAT, MAAT):
        raise SystemExit(f"Onverwachte maat van de render: {beeld.size}")
    return beeld


def afgerond(vlak: Image.Image) -> Image.Image:
    """Windows-icoon: 92% groot, hoeken afgerond zoals op de telefoon, transparant eromheen."""
    binnen = round(MAAT * 0.92)
    schaal = 4  # gladde hoeken: masker op vier keer de maat tekenen en verkleinen
    masker = Image.new("L", (binnen * schaal, binnen * schaal), 0)
    ImageDraw.Draw(masker).rounded_rectangle((0, 0, binnen * schaal - 1, binnen * schaal - 1), radius=round(binnen * 0.225 * schaal), fill=255)
    masker = masker.resize((binnen, binnen), Image.LANCZOS)
    kern = vlak.resize((binnen, binnen), Image.LANCZOS)
    kern.putalpha(masker)
    doek = Image.new("RGBA", (MAAT, MAAT), (0, 0, 0, 0))
    rand = (MAAT - binnen) // 2
    doek.paste(kern, (rand, rand), kern)
    return doek


def main():
    vlak = render()
    web = REPO / "web" / "public"
    for naam, maat in (("icon-512.png", 512), ("icon-192.png", 192), ("apple-touch-icon.png", 180)):
        vlak.convert("RGB").resize((maat, maat), Image.LANCZOS).save(web / naam, optimize=True)

    shutil.copyfile(web / "apple-touch-icon.png", web / "atlas-grafiet-180.png")
    rond = afgerond(vlak)
    rond.save(REPO / "desktop" / "app-icon.png", optimize=True)
    iconen = REPO / "desktop" / "src-tauri" / "icons"
    for png in sorted(iconen.glob("*.png")):
        maat = Image.open(png).size
        rond.resize(maat, Image.LANCZOS).save(png, optimize=True)
    rond.save(iconen / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (256, 256)])
    rond.save(iconen / "icon.icns")
    print("Klaar: web/public, desktop/app-icon.png en desktop/src-tauri/icons")


if __name__ == "__main__":
    main()
