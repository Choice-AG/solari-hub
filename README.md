# Solari eSports Hub

Web del equipo con los datos del Excel «Solari eSports»: partidos, rivales, tier de la LKK, campeones, meta, jugadores, soloQ, disponibilidad y replays.

- **El Excel sigue siendo donde se apuntan las cosas.** La web solo lo lee.
- **Se actualiza sola** cada 30 minutos, de 9:00 a 1:00. Si hace falta al momento, se puede lanzar a mano (paso 5).
- **Está protegida con una contraseña común para el equipo.** Los datos van cifrados dentro de la página. Sin la contraseña no se pueden leer, ni siquiera mirando el código. Cada dispositivo la pide una vez y la recuerda.
- **El Excel sigue siendo privado.** Solo lo lee una cuenta de servicio de Google con permiso de lector.

## Cómo funciona

```
Excel (Google Sheets)
   │  cada 30 min, GitHub Actions lo lee con la cuenta de servicio
   ▼
scripts/parse.mjs   → convierte cada pestaña en datos
scripts/build.mjs   → los cifra con la contraseña y genera dist/index.html
   ▼
GitHub Pages        → publica la web (solo si algo ha cambiado)
```

## Puesta en marcha (una sola vez)

El repositorio es público para poder usar GitHub Pages gratis. En él solo hay código: ni los datos del Excel ni su enlace se suben nunca. El identificador del Excel va como secreto, porque el Excel se puede abrir con el enlace. En la web, los datos van cifrados.

### 1. Cuenta de servicio de Google (para leer el Excel)

1. Entra en <https://console.cloud.google.com/> y crea un proyecto, por ejemplo `solari-hub`.
2. En **APIs y servicios → Biblioteca**, busca **Google Sheets API** y pulsa **Habilitar**.
3. En **IAM y administración → Cuentas de servicio**, pulsa **Crear cuenta de servicio**. Ponle un nombre como `lector-excel`. No le des ningún rol.
4. Entra en la cuenta creada, ve a **Claves → Agregar clave → Crear clave nueva → JSON**. Se descarga un archivo `.json`. **Es una clave: no la subas al repositorio ni la compartas.**
5. Copia el email de la cuenta de servicio (termina en `iam.gserviceaccount.com`).
6. Abre el Excel, pulsa **Compartir**, pega ese email y dale permiso de **Lector**.

### 2. Tres secretos en GitHub

Cada comando te pide el valor o lo lee del archivo. `SHEET_ID` es lo que va entre `/d/` y `/edit` en el enlace del Excel:

```powershell
gh secret set SHEET_ID -R Choice-AG/solari-hub
```

```powershell
gh secret set SITE_PASSWORD -R Choice-AG/solari-hub
```

```powershell
cmd /c "gh secret set GOOGLE_SERVICE_ACCOUNT -R Choice-AG/solari-hub < %USERPROFILE%\Downloads\NOMBRE-DE-LA-CLAVE.json"
```

Espera a ver `✓ Set Actions secret GOOGLE_SERVICE_ACCOUNT` antes de borrar el archivo. Comprueba que están los dos con `gh secret list -R Choice-AG/solari-hub`.

La contraseña: mínimo 12 caracteres; mejor 4 palabras al azar, por ejemplo `nube-tortilla-dragon-lunes`. Después, **borra el `.json` descargado**.

También se pueden poner a mano en **Settings → Secrets and variables → Actions**.

### 3. Primera publicación

En GitHub: **Actions → Publicar web → Run workflow**. Al terminar, la web está en <https://choice-ag.github.io/solari-hub/>.

Pasa al equipo el enlace y, **por separado**, la contraseña.

## Replays: pasar una partida al Excel

En la web, sección **Replays**:

1. Arrastra las replays (`.rofl`, están en `Documentos\League of Legends\Replays`) o pulsa para elegirlas. Se leen en el navegador: el archivo no se sube a ningún sitio.
2. Revisa la fecha, el rival y el tipo (se rellenan solos si ese día hay una serie en el Calendario). Si el lado está mal, pulsa **Cambiar de equipo**.
3. Pulsa **Copiar las 10 filas para el Excel** y pégalas en la primera celda vacía de la columna A de la pestaña **Replays** del Excel.

Cada partida son 10 filas: vuestros 5 jugadores y los 5 del rival. Si la pestaña no existe, créala y pega primero la cabecera (botón **Copiar cabecera**). La web lee esa pestaña en la siguiente actualización y muestra las partidas guardadas y las medias por jugador.

Para ver qué saca de una replay sin abrir la web: `node test/replay.mjs "ruta\a\la\partida.rofl"`.

## Cambiar la contraseña

Cambia el secreto `SITE_PASSWORD` y lanza **Run workflow**. Cada uno tendrá que poner la nueva una vez.

Hazlo si alguien deja el equipo o si crees que se ha filtrado. Ten en cuenta que quien tuviera la contraseña antigua pudo guardarse una copia de los datos de ese momento.

## Qué busca en cada pestaña

El script localiza los datos por sus títulos, no por celdas fijas. Se pueden añadir filas sin problema, pero **no cambies estos títulos**:

| Pestaña | Lo que busca |
|---|---|
| Calendario | Tabla `Fecha / Equipo / Formato / Resultado`, cuadro del mes (`DICIEMBRE`, filas `Sem 1 ( 1 - 6 )`) |
| LKK | Tablas `EQUIPO / GAMES JUG / WINS` bajo `GRUPO …` |
| Rival LKK, Rival ACE, Scrims | Ficha del rival con la disposición actual (Nombre, Elo Medio, Fecha, Hora, BANS, J1/J2…) |
| Datos Scrims, Datos Ligas | `Campeón / Posición / Nº Veces / Wins`, `Bans que nos hacen`, `Games` |
| Matchups | Bloques de campeón con `Partidas`, `1 Vez Pickeado` entre roles, `Campeones Únicos`, `MEJORES BLINDPICKS`, `MEJORES COUNTERPICKS` |
| Tier Players | `Equipo / Jugador / Posición …` |
| Karkup | Bloque `SOLARI ESPORTS` con `G1, G2…` y columnas `Kills, Deaths, Asists, KP%, Min, Cs, Dmg, Oro, Visión` |
| Soloq | Fila `rol / jugador` (p. ej. `TOP / AZA`), `PRINCIPALES` y `COUNTERS` encima, tabla `Games / Campeón / Resultado …` |
| Meta Comp | Bloques por tier (`Pick o Ban`, `Picks Muy Fuertes`…), `BLIND PICKS`, `Tier List …` |
| Replays | Cabecera `Partida / Fecha / Rival / Tipo / Lado / Resultado / Duración / Equipo / Jugador / Rol / Campeón / K / M / A / CS / Oro / Daño / Visión` (la copia la web) |
| Horarios semanales | Bloques por jugador (`Lunes … Domingo`, horas `16:00-17:00`). Se lee el **color** de cada celda: verde puede, rojo no puede, amarillo «no me viene bien» |

Si algo no se puede leer, la publicación sigue con el resto. El aviso aparece en el registro de la Action.

Los jugadores, sus abreviaturas (AZA, NICO…) y los nombres de equipo que hay que unificar (`Monst3rx` → `Monsterx`) están en [config.json](config.json).

## Probar en local

```powershell
$env:GOOGLE_SERVICE_ACCOUNT = Get-Content .\clave.json -Raw
$env:SITE_PASSWORD = 'la-contraseña'
node scripts/build.mjs --save .cache/excel.json   # lee el Excel y guarda una copia
node test/check.mjs                                # comprueba que todo se pinta bien
node scripts/serve.mjs                             # http://localhost:8787
```

Con la copia guardada se puede regenerar sin conexión: `node scripts/build.mjs --sheet .cache/excel.json`.
