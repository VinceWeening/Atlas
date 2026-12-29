"""Maakt alle app-iconen van Atlas uit web/icoon/atlas.svg.

Draai vanuit de map van de repo:  python web/icoon/maak-iconen.py
Nodig: Google Chrome of Microsoft Edge (rendert de SVG, zonder iets te downloaden) en Pillow.

- web/public: icon-512, icon-192 en apple-touch-icon, vlak tot de rand (iOS en Android ronden zelf af).
- desktop: app-icon.png en alle bestanden in desktop/src-tauri/icons, met afgeronde hoeken en een smalle rand
  eromheen, zoals Windows-iconen. Elke PNG daar houdt de maat die hij al had. Tot en met 48 pixels komt het beeld uit
  atlas-klein.svg, dat in de taakbalk en het systeemvak leesbaar blijft.

Staat de browser ergens anders (Linux, macOS), geef hem dan mee met de omgevingsvariabele CHROME.
"""
import io
import os
import shutil
import struct
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[2]
BRON = REPO / "web" / "icoon" / "atlas.svg"
KLEIN = REPO / "web" / "icoon" / "atlas-klein.svg"
KLEIN_TOT = 48
# Chrome eerst: Edge schrijft op sommige pc's in headless-stand stilletjes geen schermafbeelding.
EDGE = [
    *([Path(os.environ["CHROME"])] if os.environ.get("CHROME") else []),
    Path(r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
    Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
    Path(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"),
]
MAAT = 1024


def render(bron: Path) -> Image.Image:
    edge = next((p for p in EDGE if p.exists()), None)
    if not edge:
        raise SystemExit("Chrome of Edge niet gevonden")
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        shutil.copy(bron, tmp / "atlas.svg")
        (tmp / "icoon.html").write_text(
            f'<!doctype html><html><body style="margin:0;background:transparent">'
            f'<img src="atlas.svg" width="{MAAT}" height="{MAAT}" style="display:block"></body></html>',
            encoding="utf-8",
        )
        uit = tmp / "icoon.png"
        subprocess.run(
            [str(edge), "--headless=new", *(["--no-sandbox"] if os.name != "nt" else []), "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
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


def bewaar_ico(pad: Path, beelden: list[Image.Image]):
    """Schrijft de lagen in de gegeven volgorde; Pillow sorteert ze zelf, en dan staat 16 pixels vooraan."""
    lagen = []
    for beeld in beelden:
        buffer = io.BytesIO()
        beeld.save(buffer, "PNG", optimize=True)
        lagen.append(buffer.getvalue())
    begin = 6 + 16 * len(lagen)
    kop, inhoud = struct.pack("<HHH", 0, 1, len(lagen)), b""
    for beeld, laag in zip(beelden, lagen):
        maat = beeld.width % 256  # 256 schrijf je in een ico als 0
        kop += struct.pack("<BBBBHHII", maat, maat, 0, 0, 1, 32, len(laag), begin + len(inhoud))
        inhoud += laag
    pad.write_bytes(kop + inhoud)


def main():
    vlak = render(BRON)
    web = REPO / "web" / "public"
    for naam, maat in (("icon-512.png", 512), ("icon-192.png", 192), ("apple-touch-icon.png", 180)):
        vlak.convert("RGB").resize((maat, maat), Image.LANCZOS).save(web / naam, optimize=True)

    shutil.copyfile(web / "apple-touch-icon.png", web / "atlas-grafiet-180.png")
    rond = afgerond(vlak)
    rond.save(REPO / "desktop" / "app-icon.png", optimize=True)
    iconen = REPO / "desktop" / "src-tauri" / "icons"
    rond_klein = afgerond(render(KLEIN))

    def op_maat(maat: int) -> Image.Image:
        return (rond_klein if maat <= KLEIN_TOT else rond).resize((maat, maat), Image.LANCZOS)

    for png in sorted(iconen.glob("*.png")):
        op_maat(Image.open(png).width).save(png, optimize=True)
    bewaar_ico(iconen / "icon.ico", [op_maat(m) for m in (32, 16, 20, 24, 40, 48, 64, 128, 256)])
    rond.save(iconen / "icon.icns")
    print("Klaar: web/public, desktop/app-icon.png en desktop/src-tauri/icons")


if __name__ == "__main__":
    main()
