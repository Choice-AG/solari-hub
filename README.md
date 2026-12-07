# Solari eSports Hub

Web del equipo con los datos del Excel «Solari eSports», en seis apartados:

- **Inicio**: próximo partido, resultados por apuntar, cómo vamos, clasificación de la LKK, ACE y calendario.
- **Partidos**: todas las series y, en «Replays», las partidas guardadas con su resumen.
- **Rivales**: fichas de scouting (primero la del próximo rival) e historial contra cada equipo.
- **Jugadores**: fichas de cada uno, la LKK (mapa a mapa y comparativa con toda la liga) y SoloQ.
- **Campeones**: nuestros picks, bans, blind o counter y el meta.
- **Disponibilidad**: cuándo podemos todos y el horario de cada uno.

En el móvil los apartados van en una barra fija abajo.

- **El Excel sigue siendo donde se apuntan las cosas.** La web lo lee y no toca ninguna de sus pestañas.
- **Desde la web también se puede apuntar** (replays, resultados, disponibilidad y scouting). Eso se guarda aparte, en dos pestañas solo para la web: «Replays» y «Desde la web». Si el coach apunta lo mismo en sus pestañas, manda lo suyo.
- **Se actualiza sola** cada 30 minutos, de 9:00 a 1:00. Si hace falta al momento, se puede lanzar a mano (paso 5).
- **Está protegida con una contraseña común para el equipo.** Los datos van cifrados dentro de la página. Sin la contraseña no se pueden leer, ni siquiera mirando el código. Cada dispositivo la pide una vez y la recuerda.
- **El Excel sigue siendo privado.** Solo lo lee una cuenta de servicio de Google con permiso de lector.

## Cómo funciona

```
Excel (Google Sheets)
   │  cada 30 min, GitHub Actions lo lee con la cuenta de servicio
   │  (lo apuntado en la web lo escribe y lo lee al momento el puente: puente/puente.gs)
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

### 3. Puente para guardar desde la web (opcional)

Sin esto la web funciona igual, pero solo para leer. El puente es un pequeño script de Google (Apps Script) que se ejecuta con tu cuenta y **solo puede escribir en las pestañas «Replays» y «Desde la web»** (las crea si no existen). Nunca toca las demás.

1. Genera la clave del puente. Este comando la guarda como secreto en GitHub y la deja copiada en el portapapeles:

   ```powershell
   $b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); $t = -join ($b | % { $_.ToString('x2') }); gh secret set BRIDGE_TOKEN -R Choice-AG/solari-hub --body $t; Set-Clipboard $t; Remove-Variable t, b
   ```

2. Entra en <https://script.google.com/> con la cuenta que puede editar el Excel → **Nuevo proyecto**. Llámalo `solari-hub puente`, borra lo que haya y pega el contenido de [puente/puente.gs](puente/puente.gs).
3. **Configuración del proyecto** (rueda dentada) → **Propiedades del script** → añade:
   - `TOKEN`: pega la clave (Ctrl+V).
   - `SHEET_ID`: el identificador del Excel (el mismo que el secreto `SHEET_ID`).
4. **Implementar → Nueva implementación** → tipo **Aplicación web**. *Ejecutar como*: **Yo**. *Quién tiene acceso*: **Cualquier usuario**. Pulsa **Implementar** y acepta los permisos que pide Google.
5. Copia la **URL de la aplicación web** (termina en `/exec`) y guárdala:

   ```powershell
   gh secret set BRIDGE_URL -R Choice-AG/solari-hub
   ```

6. Lanza **Run workflow**. En la web aparecen los botones para guardar.

«Cualquier usuario» significa que cualquiera puede llamar a esa URL, pero sin la clave del puente no hace nada. La clave va dentro de los datos cifrados de la web: solo la tiene quien sabe la contraseña del equipo. Si cambias la contraseña porque alguien deja el equipo, cambia también la clave (paso 1 y propiedad `TOKEN`).

Si cambias el código del puente (por ejemplo, al actualizar este repositorio): abre el proyecto en <https://script.google.com/>, pega otra vez el contenido de [puente/puente.gs](puente/puente.gs), guarda y ve a **Implementar → Gestionar implementaciones → editar (lápiz) → Versión: Nueva versión → Implementar**. Así la URL no cambia y no hay que tocar los secretos.

La web comprueba la versión del puente: si para guardar replays hace falta uno más nuevo, lo dice al pulsar **Guardar en el Excel**.

#### Publicación automática cada media hora

Las ejecuciones programadas de GitHub no llegan a lanzarse, así que es el puente el que le pide a GitHub que publique, cada 30 minutos de 9:00 a 1:00 (hora de España).

1. En GitHub: **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**. Nombre `solari-hub publicar`, caducidad 1 año, **Only select repositories → Choice-AG/solari-hub**, y en **Permissions → Actions: Read and write** (nada más). Genera el token y cópialo.
2. En el proyecto del puente en <https://script.google.com/>: pega otra vez el contenido de [puente/puente.gs](puente/puente.gs) y guarda. Luego **Configuración del proyecto → Propiedades del script** → añade `GITHUB_TOKEN` y pega el token.
3. En el editor, elige la función `activarPublicacion` y pulsa **Ejecutar**. Acepta los permisos nuevos (conectarse a GitHub y ejecutarse sola). Lanza ya una publicación y deja el activador puesto; se ve en **Activadores** (el reloj).

No hace falta una implementación nueva. Si el token caduca o falla, Google te avisa por correo. Para quitarla, ejecuta `pararPublicacion`.

La web mira en GitHub cuándo salió bien la última publicación: si la última falla, o si en horario de publicación pasa más de hora y cuarto sin ninguna, lo avisa arriba en rojo. Abajo dice cuándo cambiaron los datos por última vez y cuándo se comprobaron.

### 4. SoloQ desde Riot (opcional)

Sin esto, **Jugadores → SoloQ** sale de la pestaña «Soloq» del Excel, rellenada a mano. Con esto, las partidas de la semana y la liga de cada uno salen solas de la API de Riot cada media hora.

1. Pide una clave en <https://developer.riotgames.com/>. La «Development API Key» caduca cada 24 horas: para que funcione siempre, registra un producto de tipo **Personal API Key** (tarda unos días en aprobarse) y usa esa. Guárdala como secreto:

   ```powershell
   gh secret set RIOT_API_KEY -R Choice-AG/solari-hub
   ```

2. Guarda el Riot ID (`Nombre#TAG`, el que sale en el cliente) de cada jugador. Los nombres son los de [config.json](config.json); quien juegue con varias cuentas pone una lista y cuenta la suma, con la liga de la mejor:

   ```powershell
   gh secret set RIOT_IDS -R Choice-AG/solari-hub
   ```

   y pega, por ejemplo, `{"Azazel": "Nombre#EUW", "Nico": "Otro#1234", "Sergi": ["Cuenta1#EUW", "Cuenta2#EUW"]}`. Quien no esté aparece con «Sin cuenta de Riot enlazada».

Qué sale de cada sitio:

- **De Riot**: las ranked solo/dúo de EUW desde el lunes a las 00:00 (hora de España), con campeón, K/M/A, CS y visión, y la liga y victorias de la temporada. También un enlace a op.gg de cada cuenta.
- **Del Excel** (pestaña «Soloq»): los campeones asignados y los counters, el objetivo de partidas y la nota del coach.

Lo ya leído se guarda en la caché de la Action (`.cache/riot.json`): cada ejecución solo pide a Riot las partidas nuevas y no se acerca al límite de la clave. Si Riot falla (clave caducada, Riot caído…), la web se publica igualmente con la pestaña «Soloq» y el motivo sale como aviso en el registro de la Action.

**Scouting de rivales.** Con la misma clave (no hace falta `RIOT_IDS`), cada ficha de **Rivales** se completa sola con el enlace de su celda «Opgg» del Excel (el multisearch de op.gg de sus cinco jugadores). De cada cuenta salen la liga actual, las ranked de los últimos 30 días (las 20 últimas) y sus campeones más jugados, y la ficha muestra el elo medio según Riot. Cada cuenta se pone en su línea por el nombre entre comillas del Excel (`DIAMANTE 3 "ADRIX8"`) y, si no, por la posición en la que más juega; las que no encajan salen aparte como «También en su op.gg», sin adivinar. Lo apuntado por el coach (campeones, bans, notas) sigue saliendo igual, debajo. La primera vez tarda unos minutos (lee hasta 10 partidas nuevas por cuenta y ejecución, y como mucho 6 minutos de partidas en cada ejecución: lo que falte, en la siguiente); después, solo las nuevas.

Los equipos que **no tienen ficha** pero sí enlace de op.gg en la pestaña **LKK** (la celda «opgg» a la izquierda de cada equipo) también salen en **Rivales**, con una ficha marcada «op.gg» que sale solo de Riot: elo medio, cada cuenta en la línea en la que más juega con su liga y campeones, y nuestro historial contra ellos. Si el coach les hace ficha, pasa a usarse la ficha.

### 5. Primera publicación

En GitHub: **Actions → Publicar web → Run workflow**. Al terminar, la web está en <https://choice-ag.github.io/solari-hub/>.

Pasa al equipo el enlace y, **por separado**, la contraseña.

## Cambiar datos desde la web

Lo que apunta el coach en sus pestañas del Excel es la base, y **la web no lo modifica nunca**. Lo que se cambia en la web se guarda aparte, en la pestaña «Desde la web» del mismo Excel, una fila por cambio (quién, cuándo, qué y el valor nuevo), y la web lo pone encima de lo del Excel. Si un dato se ha cambiado varias veces, vale lo último.

- Debajo del título de cada sección pone de dónde sale lo que se ve: **Excel** (y de qué pestañas, con la hora a la que se leyó), **Web** o **Riot**.
- Arriba se elige quién eres (se recuerda en ese dispositivo) y en **Cambios** está todo lo cambiado desde la web, con **Deshacer** en cada cambio: se quita su fila y vuelve lo que hubiera antes.
- Lo cambiado aparece con la etiqueta **web · nombre**. Al abrirlo, cada campo cambiado dice qué pone en el Excel, y **Volver a lo del Excel** quita todos sus cambios.
- Se ve al momento en la web de todos (al abrirse, la web lee las pestañas «Desde la web» y «Replays»).

| Dónde | Qué se puede cambiar |
|---|---|
| **Partidos** | Lápiz en cada serie: fecha, rival, tipo, formato, resultado y nota, o quitarla. **+ Apuntar una serie** para una nueva (si el coach la apunta también en el Calendario, se queda la suya). |
| **Inicio** | **Apuntar resultado** de un partido oficial que se quedó sin él. En el calendario, pulsar cualquier cosa para cambiar su fecha u hora o quitarla, y **+ Añadir** para entrenos, scrims, días que no podemos u otras cosas. |
| **Rivales** | En cada ficha, **Cambiar fecha, elo o bans** y **+ Apunte** (notas, bans o picks por rol, que se suman a la ficha). También apuntes de rivales que aún no tienen ficha. |
| **Jugadores → SoloQ** | Lápiz en cada jugador: campeones principales, counters y nota. Y el objetivo de partidas de la semana. |
| **Disponibilidad** | **Cambiar** en la tarjeta de cada uno y pulsar las horas: verde → rojo → vacío. Vale para la semana que marca el Excel. |
| **Partidos → Replays** | Arrastra las replays (`.rofl`, en `Documentos\League of Legends\Replays`), revisa fecha, rival y tipo y pulsa **Guardar en el Excel**. El archivo se lee en el navegador y no se sube. Van a la pestaña «Replays»: 12 filas por partida, una fila por equipo con lo común (fecha, rival, tipo, duración, lado, resultado en verde o rojo, objetivos y código de la partida) y debajo sus 5 jugadores, solo con lo suyo. Pulsando una partida guardada se ve su resumen. |

Las estadísticas (Datos Scrims y Ligas, Matchups, Karkup, Tier Players, Meta) se siguen cambiando en el Excel. Sin puente, la web solo muestra, y la sección Replays permite **copiar las filas** para pegarlas a mano.

En «Desde la web», cada fila es `ID / Cuándo / Quién / Tipo / Para / Fecha / Campo / Valor`. Tipos: `Serie` (cambio de una serie del Calendario: Para = rival y Fecha = fecha tal y como están en el Excel; Campo `Borrar` = quitada), `Resultado` (serie nueva; Campo = `formato | tipo`, por ejemplo `Fearless BO3 | Copa de Navidad`: el tipo y el formato son libres, y todo lo que no sea `Scrim` cuenta como competición), `Evento` (calendario), `Rival` (ficha), `Scouting` (apunte), `SoloQ` y `Disponibilidad`. Borrar una fila a mano en el Excel es lo mismo que deshacer ese cambio.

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
| Soloq | Fila `rol / jugador` (p. ej. `TOP / AZA`), `PRINCIPALES` y `COUNTERS` encima, tabla `Games / Campeón / Resultado …`. Con Riot conectado, solo se usan los campeones asignados, el objetivo y las notas |
| Meta Comp | Bloques por tier (`Pick o Ban`, `Picks Muy Fuertes`…), `BLIND PICKS`, `Tier List …` |
| Replays, Desde la web | Las crea y rellena el puente. Cabeceras: `Fecha / Rival / Tipo / Duración / Equipo / … / Objetos / Torres / … / Partida` (la lista exacta está en `puente/puente.gs`) y `ID / Cuándo / Quién / Tipo / Para / Fecha / Campo / Valor` |
| Horarios semanales | Bloques por jugador (`Lunes … Domingo`, horas `16:00-17:00`). Se lee el **color** de cada celda: verde puede, rojo no puede, amarillo «no me viene bien» |

Si algo no se puede leer, la publicación sigue con el resto. El aviso aparece en el registro de la Action.

Los jugadores, sus abreviaturas (AZA, NICO…) y los nombres de equipo que hay que unificar (`Monst3rx` → `Monsterx`) están en [config.json](config.json).

## Probar en local

```powershell
$env:GOOGLE_SERVICE_ACCOUNT = Get-Content .\clave.json -Raw
$env:SITE_PASSWORD = 'la-contraseña'
node scripts/build.mjs --save .cache/excel.json   # lee el Excel y guarda una copia
node test/check.mjs                                # comprueba que todo se pinta bien
node scripts/serve.mjs                             # http://localhost:8787 (con un puente de prueba en /puente)
```

Con la copia guardada se puede regenerar sin conexión: `node scripts/build.mjs --sheet .cache/excel.json`.

Para probar la parte de Riot sin clave: `node test/riot.mjs` comprueba la lógica con respuestas inventadas, y `node test/riot.mjs --build .cache/excel.json` genera la web con esas partidas de mentira.
