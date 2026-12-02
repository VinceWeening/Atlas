# Automatische productie-updates

De host-updater controleert elke twee minuten de nieuwste geslaagde **push-build op main**. PR-builds en handmatige builds worden niet uitgerold. Hij haalt de image met de volledige commit-tag op, controleert ATLAS_VERSION en pint de image op zijn digest. Alleen de bestaande Compose-service `atlas` wordt gewijzigd. Atlas krijgt geen Docker-socket, SSH-sleutel of inkomende beheerpoort.

Vóór wisselen valideert Docker Compose dat uitsluitend de image verandert en dat de bestaande datamount behouden blijft. Na stoppen van Atlas maakt de updater een consistente gegevensback-up en start de nieuwe versie. De healthcheck moet de precieze verwachte commit melden. Bij mislukken worden de vorige compose en gegevens hersteld; de mislukte gegevens blijven in de back-upmap bewaard. Een transactiejournaal zorgt dat een afgebroken uitrol eerst wordt hersteld. Een mislukte commit blijft geblokkeerd tot er een andere geslaagde build is.

## Eenmalige installatie op ZimaOS

Installeer uit een gecontroleerde, vastgelegde repository-commit:

```sh
sudo install -m 755 deploy/atlas-updater.py /usr/local/lib/atlas-updater.py
sudo install -m 644 deploy/atlas-updater.service /etc/systemd/system/atlas-updater.service
sudo install -m 644 deploy/atlas-updater.timer /etc/systemd/system/atlas-updater.timer
sudo python3 /usr/local/lib/atlas-updater.py --configure
sudo systemctl daemon-reload
sudo systemctl enable --now atlas-updater.timer
sudo systemctl start atlas-updater.service
```

`--configure` ontdekt de bestaande compose en bindmount via `docker inspect atlas`, controleert dat de compose uitsluitend Atlas beheert en bewaart de configuratie root-only in `/etc/atlas-updater.json`. Er zijn geen externe Python-pakketten nodig. Herhaal configureren niet tijdens een lopende uitrol. De timer en units zijn voor systemd/Linux; tests kunnen ook lokaal op Windows draaien.

## Dagelijks gebruik

Wijziging goedkeuren en samenvoegen → geslaagde GitHub-build → binnen enkele minuten automatisch productie. In Atlas: **Instellingen → Koppelingen → Atlas bijwerken** toont de draaiende versie, laatste controle en laatste uitkomst. Status vernieuwen leest alleen de status en start geen update.

## Beheer en herstel

- Status: `systemctl status atlas-updater.timer atlas-updater.service`
- Log: `journalctl -u atlas-updater.service -n 50`
- Eenmalig controleren: `sudo systemctl start atlas-updater.service`
- Pauzeren: `sudo systemctl stop atlas-updater.timer` (een al lopende uitrol laten afronden).
- Uitschakelen na afronden: `sudo systemctl disable --now atlas-updater.timer`.
- Back-ups: `/DATA/atlas-update-backups/`, root-only; worden niet automatisch verwijderd.
- Journaal en geblokkeerde commit: `/var/lib/atlas-updater/`, root-only. Bij mislukte rollback blijft het journaal behouden; eerst opslag en gezondheid onderzoeken, geen blokkadebestanden blind wissen.
- Publieke status zonder configuratie of secrets: `<Atlas-datamap>/update-status.json`.

De updater beheert zijn eigen bron en systemd-units niet automatisch. Veranderingen aan deze hostcomponent vragen een aparte, gecontroleerde installatie. Gewone wijzigingen aan Atlas vereisen dat niet.

Verificatie: `python3 -m unittest discover -s deploy -p 'test_*.py' -v`.
